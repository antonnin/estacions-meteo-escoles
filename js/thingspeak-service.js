/**
 * ============================================
 * SERVEI DE CONNEXIÓ AMB THINGSPEAK
 * ============================================
 * 
 * Aquest mòdul gestiona totes les connexions amb l'API de ThingSpeak
 * per obtenir les dades de les estacions meteorològiques.
 */

class ThingSpeakService {
    constructor() {
        this.baseUrl = CONFIG.thingspeak.baseUrl;
        this.cache = new Map();
        // TTL curt: el dashboard s'actualitza cada minut i no ha de quedar-se amb dades velles
        this.cacheExpiry = CONFIG.thingspeak.cacheTtl || 30000;
        // Límit d'entrades perquè els refrescos automàtics (clau amb endDate = new Date())
        // no facin créixer la memòria sense límit (INC-034)
        this.cacheMaxEntries = 100;
    }

    /**
     * Obté les dades d'un canal de ThingSpeak amb suport per paginació
     * @param {string} schoolId - Identificador de l'escola
     * @param {Date} startDate - Data d'inici (opcional)
     * @param {Date} endDate - Data de fi (opcional)
     * @returns {Promise<Object>} - Dades del canal (combinades de múltiples requests si cal)
     */
    async fetchChannelData(schoolId, startDate = null, endDate = null) {
        const school = Stations.get(schoolId);
        if (!school) {
            throw new Error(`Estació no trobada: ${schoolId}`);
        }
        await Stations.ensureFields(school);

        // Comprovar cache primer
        const cacheKey = `${schoolId}_${startDate?.getTime()}_${endDate?.getTime()}`;
        const cached = this.getFromCache(cacheKey);
        if (cached) return cached;

        try {
            const allFeeds = await this._fetchAllChannelFeeds(school, startDate, endDate);
            const data = this.buildDataset(school, allFeeds.feeds || [], allFeeds.channel);
            data.truncated = !!allFeeds.truncated;
            this.saveToCache(cacheKey, data);
            return data;
        } catch (error) {
            console.error(`❌ Error obtenint dades de ${school.name}:`, error);
            throw error;
        }
    }

    /**
     * Construeix l'objecte de dades que consumeix el dashboard
     * a partir d'una llista d'entrades ja processades (processEntry).
     */
    buildDataset(school, feeds, channel = {}) {
        const fieldData = {};
        Object.keys(school.fields).forEach(fieldKey => {
            fieldData[fieldKey] = {
                ...school.fields[fieldKey],
                data: feeds
                    .map(feed => ({ timestamp: feed.timestamp, value: feed[fieldKey] }))
                    .filter(item => Number.isFinite(item.value))
            };
        });
        return {
            channel: channel || {},
            school: school,
            feeds: feeds,
            fieldData: fieldData,
            stats: this.calculateStats(feeds, school)
        };
    }

    /**
     * Decideix la mitjana (en minuts) segons l'interval demanat.
     * ThingSpeak torna màxim 8000 registres per petició; amb una estació
     * que escriu cada ~20 s això són uns 2 dies. Per a rangs llargs agregem
     * els feeds al client i evitem baixar centenars de milers de punts.
     * @returns {number|null} minuts de mitjana o null per dades crues
     */
    getAverageMinutes(startDate, endDate) {
        const end = endDate || new Date();
        const start = startDate || new Date(end.getTime() - 24 * 3600 * 1000);
        const hours = (end - start) / 3600000;
        const tiers = CONFIG.thingspeak.averageTiers || [];
        for (const tier of tiers) {
            if (hours <= tier.maxHours) return tier.average;
        }
        return null;
    }

    /**
     * Agrega feeds crus en finestres de `minutes` minuts: per a cada camp,
     * mitjana dels valors numèrics presents (ignora buits, nuls, NaN i INF).
     * Retorna una entrada per finestra amb algun valor numèric, amb
     * `created_at` = inici de la finestra ISO UTC i valors a 2 decimals.
     * @private
     */
    _aggregateFeeds(feeds, minutes) {
        const windowMs = minutes * 60000;
        const buckets = new Map();
        for (const feed of feeds || []) {
            const ts = new Date(feed && feed.created_at).getTime();
            if (!Number.isFinite(ts)) continue;
            const start = Math.floor(ts / windowMs) * windowMs;
            let bucket = buckets.get(start);
            if (!bucket) {
                bucket = {
                    sums: new Array(8).fill(0),
                    counts: new Array(8).fill(0),
                    any: false
                };
                buckets.set(start, bucket);
            }
            for (let i = 1; i <= 8; i++) {
                const raw = feed['field' + i];
                if (raw === null || raw === undefined || raw === '') continue;
                const value = parseFloat(raw);
                if (!Number.isFinite(value)) continue;
                bucket.sums[i - 1] += value;
                bucket.counts[i - 1]++;
                bucket.any = true;
            }
        }

        const result = [];
        for (const start of Array.from(buckets.keys()).sort((a, b) => a - b)) {
            const bucket = buckets.get(start);
            if (!bucket.any) continue;
            const entry = { created_at: new Date(start).toISOString() };
            for (let i = 1; i <= 8; i++) {
                const count = bucket.counts[i - 1];
                entry['field' + i] = count
                    ? Math.round((bucket.sums[i - 1] / count) * 100) / 100
                    : null;
            }
            result.push(entry);
        }
        return result;
    }

    /**
     * Obté les dades del canal. Si cal més d'una pàgina, pagina cap
     * endavant fent servir `start` = últim timestamp rebut.
     * (El paràmetre `offset` de ThingSpeak és un desplaçament horari, no
     * serveix per paginar.) Sempre demana feeds crus a ThingSpeak: si cal
     * mitjana, s'agrega aquí ignorant els valors buits/no numèrics (l'`average`
     * de ThingSpeak divideix entre totes les entrades i distorsiona els canals dispersos).
     * @private
     */
    async _fetchAllChannelFeeds(school, startDate, endDate, forceAverage = null) {
        const { channelId } = school.thingspeak;
        const baseUrl = `${this.baseUrl}/channels/${channelId}/feeds.json`;
        const pageSize = CONFIG.thingspeak.resultsPerRequest;
        const maxPages = CONFIG.thingspeak.maxPages || 10;
        const average = forceAverage || this.getAverageMinutes(startDate, endDate);

        const rawFeeds = [];
        let channel = {};
        let cursor = startDate;
        let truncated = false;
        const seen = new Set();

        for (let page = 0; page < maxPages; page++) {
            const params = new URLSearchParams();
            params.append('results', pageSize);
            if (cursor) params.append('start', this.formatDateForApi(cursor));
            if (endDate) params.append('end', this.formatDateForApi(endDate));

            const response = await this._fetchWithRetry(`${baseUrl}?${params.toString()}`, { timeoutMs: 15000 });
            if (!response.ok) {
                if (page === 0) throw new Error(`Error HTTP: ${response.status}`);
                console.warn(`⚠️ Error HTTP ${response.status} a la pàgina ${page}`);
                break;
            }

            const data = await response.json();
            if (page === 0) channel = data.channel || {};
            const feeds = data.feeds || [];
            if (feeds.length === 0) break;

            let added = 0;
            for (const feed of feeds) {
                const key = feed.entry_id ?? feed.created_at;
                if (seen.has(key)) continue;
                seen.add(key);
                rawFeeds.push(feed);
                added++;
            }

            // Última pàgina (o sense res nou): parem
            if (feeds.length < pageSize || added === 0) break;

            // S'ha arribat al límit de pàgines amb una pàgina plena: podria haver-hi més feeds
            if (page === maxPages - 1) {
                truncated = true;
                break;
            }

            // Següent pàgina: just després de l'últim registre rebut
            cursor = new Date(new Date(feeds[feeds.length - 1].created_at).getTime() + 1000);
            await new Promise(resolve => setTimeout(resolve, 100));
        }

        const sourceFeeds = average ? this._aggregateFeeds(rawFeeds, average) : rawFeeds;
        const allFeeds = sourceFeeds.map(feed => this.processEntry(feed, school));
        allFeeds.sort((a, b) => a.timestamp - b.timestamp);
        return { channel, feeds: allFeeds, average, truncated };
    }

    /**
     * Obté l'última lectura d'un canal
     * @param {string} schoolId - Identificador de l'escola
     * @returns {Promise<Object>} - Última lectura
     */
    async fetchLastEntry(schoolId) {
        const school = Stations.get(schoolId);
        if (!school) {
            throw new Error(`Estació no trobada: ${schoolId}`);
        }

        await Stations.ensureFields(school);

        const { channelId } = school.thingspeak;
        const url = `${this.baseUrl}/channels/${channelId}/feeds/last.json`;

        try {
            const response = await fetch(url, { signal: Stations._timeout(10000) });
            if (!response.ok) {
                throw new Error(`Error HTTP: ${response.status}`);
            }
            
            const data = await response.json();
            return this.processEntry(data, school);
        } catch (error) {
            console.error(`❌ Error obtenint última entrada de ${school.name}:`, error);
            throw error;
        }
    }

    /**
     * Últimes N lectures (més recent al final). Serveix perquè cada magnitud
     * trobi el seu últim valor encara que la placa no envii tots els camps a cada escriptura.
     * Per defecte 200 entrades: en una placa que publica cada ~20 s cobreix més d'1 h,
     * i el mapa filtra igualment els valors per la finestra de 24 h (latestValue).
     */
    async fetchRecentEntries(schoolId, count = 200) {
        const school = Stations.get(schoolId);
        if (!school) throw new Error(`Estació no trobada: ${schoolId}`);
        await Stations.ensureFields(school);

        // Caché curta (compartida amb la resta de peticions) per no repetir peticions seguides
        const cacheKey = `recent_${schoolId}_${count}`;
        const cached = this.getFromCache(cacheKey);
        if (cached) return cached;

        const { channelId } = school.thingspeak;
        const url = `${this.baseUrl}/channels/${channelId}/feeds.json?results=${count}`;
        const response = await this._fetchWithRetry(url);
        if (!response.ok) throw new Error(`Error HTTP: ${response.status}`);
        const data = await response.json();
        const entries = (data.feeds || []).map(f => this.processEntry(f, school));
        this.saveToCache(cacheKey, entries);
        return entries;
    }

    /**
     * Fetch amb timeout per intent i reintents davant de 429 (respecta Retry-After).
     * Els reintents tenen una espera màxima per no bloquejar la interfície.
     */
    async _fetchWithRetry(url, { timeoutMs = 10000, retries = 2, baseDelayMs = 1000, maxDelayMs = 8000 } = {}) {
        for (let attempt = 0; ; attempt++) {
            const response = await fetch(url, { signal: Stations._timeout(timeoutMs) });
            if (response.status !== 429 || attempt >= retries) return response;
            const retryAfter = this._retryAfterMs(response.headers.get('Retry-After'));
            const delay = retryAfter !== null
                ? Math.min(retryAfter, maxDelayMs)
                : Math.min(baseDelayMs * Math.pow(2, attempt), maxDelayMs);
            console.warn(`⚠️ ThingSpeak 429; reintent en ${delay} ms (${attempt + 1}/${retries})`);
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }

    /** Converteix Retry-After (segons o data HTTP) a mil·lisegons; null si no és vàlid */
    _retryAfterMs(value) {
        if (!value) return null;
        const seconds = Number(value);
        if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
        const date = Date.parse(value);
        return isNaN(date) ? null : Math.max(0, date - Date.now());
    }

    /**
     * Obté informació del canal (metadades)
     * @param {string} schoolId - Identificador de l'escola
     * @returns {Promise<Object>} - Informació del canal
     */
    async fetchChannelInfo(schoolId) {
        const school = Stations.get(schoolId);
        if (!school) {
            throw new Error(`Estació no trobada: ${schoolId}`);
        }

        const { channelId } = school.thingspeak;
        // /channels/ID.json no porta els noms dels camps; feeds.json?results=1 els dona dins de "channel"
        const url = `${this.baseUrl}/channels/${channelId}/feeds.json?results=1`;

        try {
            const response = await fetch(url, { signal: Stations._timeout(10000) });
            if (!response.ok) {
                throw new Error(`Error HTTP: ${response.status}`);
            }
            
            const data = await response.json();
            return data.channel || {};
        } catch (error) {
            console.error(`❌ Error obtenint info del canal de ${school.name}:`, error);
            throw error;
        }
    }

    /**
     * Processa una entrada individual
     */
    processEntry(entry, school) {
        const processed = {
            entry_id: entry.entry_id,
            timestamp: new Date(entry.created_at),
            created_at: entry.created_at
        };

        // Processar cada camp
        Object.keys(school.fields).forEach(fieldKey => {
            const value = entry[fieldKey];
            let parsed = value !== null && value !== undefined && value !== '' 
                ? parseFloat(value) 
                : null;
            
            // Escala configurable per camp (p. ex. un sensor que enviï cm/h → scale 0.01)
            const scale = this.getFieldScale(school.fields[fieldKey]);
            if (parsed !== null && Number.isFinite(parsed) && Number.isFinite(scale)) {
                parsed = parsed * scale;
            } else {
                parsed = null;
            }
            // Valors no finits (INF de ThingSpeak, escala invàlida...) → null
            if (parsed !== null && !Number.isFinite(parsed)) parsed = null;

            processed[fieldKey] = parsed;
        });

        return processed;
    }

    /** Factor d'escala d'un camp (p. ex. un sensor que enviï cm/h → 0.01). Per defecte 1. */
    getFieldScale(field) {
        return field && typeof field.scale === 'number' ? field.scale : 1;
    }

    /**
     * Calcula estadístiques per a les dades
     */
    calculateStats(feeds, school) {
        const stats = {};
        
        Object.keys(school.fields).forEach(fieldKey => {
            const values = feeds
                .map(f => f[fieldKey])
                .filter(v => Number.isFinite(v));
            
            if (values.length > 0) {
                // Bucle en lloc de Math.min/max(...values): el spread pot desbordar la pila amb 80.000 valors
                let min = Infinity;
                let max = -Infinity;
                let sum = 0;
                for (const v of values) {
                    if (v < min) min = v;
                    if (v > max) max = v;
                    sum += v;
                }
                stats[fieldKey] = {
                    min,
                    max,
                    avg: sum / values.length,
                    count: values.length,
                    current: values[values.length - 1]
                };
            } else {
                stats[fieldKey] = null;
            }
        });

        return stats;
    }

    /** Un canal està configurat si té un channelId real */
    isConfigured(schoolId) {
        const ts = Stations.get(schoolId)?.thingspeak;
        return !!ts && !!ts.channelId && !String(ts.channelId).startsWith('YOUR_');
    }

    /**
     * Formata una data per l'API de ThingSpeak
     */
    formatDateForApi(date) {
        return date.toISOString();
    }

    /**
     * Gestió del cache
     */
    getFromCache(key) {
        const cached = this.cache.get(key);
        if (!cached) return null;
        if (Date.now() - cached.timestamp < this.cacheExpiry) {
            return cached.data;
        }
        // Entrada caducada: s'esborra per no acumular memòria
        this.cache.delete(key);
        return null;
    }

    /**
     * Elimina les entrades caducades i retalla les més antigues (ordre d'inserció)
     * quan se supera el límit `cacheMaxEntries`.
     * Nota: la clau amb `endDate` (que el dashboard posa a `new Date()` a cada
     * refresc) genera una entrada nova cada minut; gràcies a aquesta poda la
     * memòria es manté acotada.
     */
    _pruneCache() {
        const now = Date.now();
        for (const [key, entry] of this.cache) {
            if (now - entry.timestamp >= this.cacheExpiry) {
                this.cache.delete(key);
            }
        }
        while (this.cache.size > this.cacheMaxEntries) {
            const oldestKey = this.cache.keys().next().value;
            this.cache.delete(oldestKey);
        }
    }

    saveToCache(key, data) {
        // Es reinserta perquè la clau renovada passi al final de l'ordre d'inserció
        this.cache.delete(key);
        this.cache.set(key, {
            data: data,
            timestamp: Date.now()
        });
        this._pruneCache();
    }

    clearCache() {
        this.cache.clear();
    }

    /**
     * Comprova si el canal està actiu (ha enviat dades recentment)
     */
    async checkChannelStatus(schoolId, maxMinutesInactive = 30) {
        try {
            const lastEntry = await this.fetchLastEntry(schoolId);
            const now = new Date();
            const diff = (now - lastEntry.timestamp) / 1000 / 60; // minuts
            
            return {
                online: diff < maxMinutesInactive,
                lastUpdate: lastEntry.timestamp,
                minutesSinceUpdate: Math.round(diff)
            };
        } catch (error) {
            return {
                online: false,
                lastUpdate: null,
                error: error.message
            };
        }
    }
}

// Crear instància global
const thingSpeakService = new ThingSpeakService();
