/**
 * ============================================
 * REGISTRE D'ESTACIONS
 * ============================================
 *
 * Carrega la llista d'estacions de (per ordre):
 *   1. L'API d'Apps Script (CONFIG.api.url) → full de càlcul de registre
 *   2. La còpia local de l'última càrrega correcta (localStorage)
 *   3. data/stations.json (llavor local, per a desenvolupament / fora de línia)
 *
 * Ús:   await Stations.ready;   Stations.get('castellot');   Stations.list();
 */

const Stations = {
    map: {},
    ready: null,

    COLORS: ['#0F766E', '#DC2626', '#3B82F6', '#D97706', '#6366F1', '#DB2777', '#4D7C0F', '#78716C'],

    list({ includeInactive = false } = {}) {
        return Object.values(this.map).filter(s => includeInactive || s.active);
    },

    get(id) {
        return this.map[id] || null;
    },

    /**
     * Carrega el registre (una sola vegada).
     * Amb { fast: true } i una còpia local, es fa servir a l'instant i s'actualitza
     * en segon pla (esdeveniment 'stations-refreshed' si ha canviat). Sense fast,
     * es demana sempre a l'API primer (pàgines que necessiten el registre al dia).
     */
    load({ fast = false } = {}) {
        if (!this.ready) this.ready = this._load(fast);
        return this.ready;
    },

    async _load(fast = false) {
        let raw = null;
        if (CONFIG.api.url) {
            const cached = fast ? this._loadCache() : null;
            if (cached) {
                raw = cached;
                this._refreshInBackground(cached);
            } else {
                try {
                    raw = await this._fromApi();
                    this._saveCache(raw);
                } catch (e) {
                    console.warn('Registre: API no disponible, uso còpia local', e);
                    raw = this._loadCache();
                }
            }
        }
        if (!raw) raw = await this._fromSeed();

        this._apply(raw);
        return this.map;
    },

    _apply(raw) {
        this.map = {};
        raw.forEach((r, i) => {
            const st = this.build(r, i);
            if (st) this.map[st.id] = st;
        });
    },

    /** Actualitza el registre sense bloquejar la pàgina */
    _refreshInBackground(previous) {
        this._fromApi().then(fresh => {
            this._saveCache(fresh);
            if (JSON.stringify(fresh) === JSON.stringify(previous)) return;
            this._apply(fresh);
            document.dispatchEvent(new CustomEvent('stations-refreshed'));
        }).catch(e => console.warn('Registre: no s\'ha pogut actualitzar en segon pla', e.message));
    },

    async _fromApi() {
        const res = await fetch(`${CONFIG.api.url}?action=stations`, { signal: this._timeout(10000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!Array.isArray(json.stations)) throw new Error('Resposta sense estacions');
        return json.stations;
    },

    /** Senyal de cancel·lació per temps (undefined si el navegador no l'admet) */
    _timeout(ms) {
        return typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
    },

    async _fromSeed() {
        const res = await fetch('data/stations.json');
        if (!res.ok) throw new Error('No es pot carregar data/stations.json');
        return (await res.json()).stations || [];
    },

    _saveCache(stations) {
        try { localStorage.setItem('meteobit.stations', JSON.stringify({ ts: Date.now(), stations })); } catch (e) { /* mode privat */ }
    },

    _loadCache() {
        try {
            const c = JSON.parse(localStorage.getItem('meteobit.stations') || 'null');
            return c && Array.isArray(c.stations) ? c.stations : null;
        } catch (e) { return null; }
    },

    /** Converteix una fila del registre en l'objecte que fan servir la resta de mòduls */
    build(raw, index = 0) {
        if (!raw || !raw.id || !raw.channelId) return null;
        const color = raw.color || this.COLORS[index % this.COLORS.length];
        const profile = PROFILES[raw.profile] ? raw.profile : 'personalitzat';

        // Camps: explícits > perfil > (pendents de detectar pel nom del canal)
        let fieldsSpec = raw.fields;
        if (typeof fieldsSpec === 'string') {
            try { fieldsSpec = JSON.parse(fieldsSpec); } catch (e) { fieldsSpec = null; }
        }
        // Sense camps explícits al registre, es detecten pels noms del canal (ensureFields).
        // El perfil estàndard només és de reserva si el canal no es pot llegir.
        if (!fieldsSpec || !Object.keys(fieldsSpec).length) fieldsSpec = null;

        const lat = (raw.lat === '' || raw.lat == null) ? NaN : Number(raw.lat);
        const lng = (raw.lng === '' || raw.lng == null) ? NaN : Number(raw.lng);
        const station = {
            id: String(raw.id),
            name: raw.name || raw.id,
            location: raw.location || '',
            comarca: raw.comarca || '',
            description: [raw.location, raw.comarca && `(${raw.comarca})`].filter(Boolean).join(' '),
            website: raw.website || '',
            icon: raw.icon || '🌦️',
            color,
            gradient: `linear-gradient(135deg, ${color} 0%, ${this.shade(color)} 100%)`,
            coordinates: (Number.isFinite(lat) && Number.isFinite(lng)) ? { lat, lng } : null,
            profile,
            board: String(raw.board || ''),
            thingspeak: { channelId: String(raw.channelId) },
            active: raw.active !== false && raw.active !== 'FALSE' && raw.active !== 'no',
            fields: null,
            fieldsPending: false,
        };
        if (fieldsSpec) {
            station.fields = this.expandFields(fieldsSpec);
            // Només són vàlides les claus field1..8; si no en queda cap, es tracta com a pendent
            if (!Object.keys(station.fields).length) { station.fields = null; station.fieldsPending = true; }
        } else {
            station.fieldsPending = true;
        }
        return station;
    },

    expandFields(spec) {
        const out = {};
        for (const [key, def] of Object.entries(spec)) {
            if (def && /^field[1-8]$/.test(key)) out[key] = expandField(def);
        }
        return out;
    },

    /** Aclareix un color per al degradat de la targeta */
    shade(hex) {
        const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        if (!m) return hex;
        const c = [1, 2, 3].map(i => Math.max(0, Math.round(parseInt(m[i], 16) * 0.8)));
        return `#${c.map(v => v.toString(16).padStart(2, '0')).join('')}`;
    },

    /**
     * Perfil "personalitzat" sense camps al registre: els deduïm dels noms
     * que l'usuari ha posat als camps del canal de ThingSpeak.
     */
    async ensureFields(station) {
        if (!station || station.fields) return station;
        station.fieldsError = null;
        let info = {};
        try {
            info = await thingSpeakService.fetchChannelInfo(station.id);
        } catch (e) {
            // No amaguem l'error: el dashboard el mostra en lloc de dir que el canal no té noms
            station.fieldsError = (e && e.message) || String(e);
            info = {};
        }
        const spec = {};
        for (let i = 1; i <= 8; i++) {
            const label = info[`field${i}`];
            if (!label) continue;
            const type = detectFieldType(label);
            // Els tipus coneguts porten el seu nom, icona i unitat; el genèric conserva el nom del centre
            const own = label.replace(/\s*[\(\[].*[\)\]]\s*$/, '').trim() || label;
            const unit = (/[\(\[]\s*([^\)\]]+?)\s*[\)\]]\s*$/.exec(label) || [])[1];
            spec[`field${i}`] = type === 'generic'
                ? { type, name: own, ...(unit ? { unit } : {}) }
                : { type, name: own };
        }
        // Canal il·legible o sense noms: mapa estàndard antic com a reserva
        if (!Object.keys(spec).length && PROFILES[station.profile] && PROFILES[station.profile].fields) {
            station.fields = this.expandFields(PROFILES[station.profile].fields);
            station.fieldsPending = false;
            return station;
        }
        station.fields = this.expandFields(spec);
        station.fieldsPending = false;
        return station;
    },

    /** Camp (clau) d'un tipus donat: p. ex. fieldKeyFor(st,'temperature') → 'field3' */
    fieldKeyFor(station, type) {
        if (!station || !station.fields) return null;
        const hit = Object.entries(station.fields).find(([, f]) => f.type === type);
        return hit ? hit[0] : null;
    },
};
