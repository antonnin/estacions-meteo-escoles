/**
 * ============================================
 * FONT DE DADES ÚNICA
 * ============================================
 *
 * Decideix d'on surten les dades segons el rang demanat:
 *  - Rang curt (≤ CONFIG.history.minHours)  → ThingSpeak, temps real.
 *  - Rang llarg → històric del full de càlcul + últim tram de ThingSpeak.
 *    Si l'històric falla o no està configurat, es fa servir ThingSpeak amb mitjanes.
 */

class DataSource {
    async fetch(stationId, startDate, endDate) {
        const station = Stations.get(stationId);
        if (!station) throw new Error(`Estació no trobada: ${stationId}`);

        const end = endDate || new Date();
        const start = startDate || new Date(end.getTime() - 24 * 3600 * 1000);
        const hours = (end - start) / 3600000;

        if (!historyService.enabled || hours <= CONFIG.history.minHours) {
            return thingSpeakService.fetchChannelData(stationId, start, end);
        }

        try {
            await Stations.ensureFields(station);
            const history = await historyService.fetch(stationId, start, end);
            const rows = history.rows || [];
            let truncated = !!history.truncated;
            const feeds = rows.map(r => thingSpeakService.processEntry(r, station));
            feeds.sort((a, b) => a.timestamp - b.timestamp);

            // Omplim el forat entre l'última hora arxivada i ara amb ThingSpeak (mitjanes horàries)
            const lastArchived = feeds.length ? feeds[feeds.length - 1].timestamp : start;
            const lastArchivedMs = lastArchived.getTime();
            if (end - lastArchived > 2 * 3600 * 1000) {
                try {
                    // Comencem a l'hora següent de lastArchived: _aggregateFeeds arrodoneix a
                    // l'inici de la finestra de 60 min i, si no, generaria un punt duplicat
                    // amb el mateix created_at que l'última fila arxivada (INC-035).
                    const nextHour = new Date(Math.floor(lastArchivedMs / 3600000) * 3600000 + 3600000);
                    const recent = await thingSpeakService._fetchAllChannelFeeds(station, nextHour, end, 60);
                    truncated = truncated || !!recent.truncated;
                    // Deduplicació per timestamp: res anterior o igual a l'últim arxivat ni repetit
                    const seen = new Set();
                    for (const f of feeds) {
                        const t = f.timestamp instanceof Date ? f.timestamp.getTime() : new Date(f.timestamp).getTime();
                        if (Number.isFinite(t)) seen.add(t);
                    }
                    for (const f of recent.feeds || []) {
                        const t = f.timestamp instanceof Date ? f.timestamp.getTime() : new Date(f.timestamp).getTime();
                        if (!Number.isFinite(t) || t <= lastArchivedMs || seen.has(t)) continue;
                        seen.add(t);
                        feeds.push(f);
                    }
                    feeds.sort((a, b) => a.timestamp - b.timestamp);
                } catch (e) {
                    console.warn('No s\'ha pogut completar l\'últim tram amb ThingSpeak', e);
                }
            }
            if (!feeds.length) return thingSpeakService.fetchChannelData(stationId, start, end);
            const dataset = thingSpeakService.buildDataset(station, feeds, {});
            dataset.truncated = truncated;
            return dataset;
        } catch (e) {
            console.warn('Històric no disponible, uso ThingSpeak', e);
            return thingSpeakService.fetchChannelData(stationId, start, end);
        }
    }
}

const dataSource = new DataSource();
