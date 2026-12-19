/**
 * ============================================
 * UTILITATS DE DADES (filtre, estadístiques, exportació)
 * ============================================
 */

class DataStorage {
    /**
     * Filtra les dades per rang de dates
     * @param {Object} data - Dades completes
     * @param {Date} startDate - Data d'inici
     * @param {Date} endDate - Data de fi
     * @returns {Object} - Dades filtrades
     */
    filterByDateRange(data, startDate, endDate) {
        if (!data || !data.feeds) return data;

        const start = startDate ? new Date(startDate) : new Date(0);
        const end = endDate ? new Date(endDate) : new Date();

        const filteredFeeds = data.feeds.filter(feed => {
            const timestamp = new Date(feed.timestamp);
            return timestamp >= start && timestamp <= end;
        });

        // Recalcular fieldData
        const fieldData = {};
        const school = data.school;
        
        if (school && school.fields) {
            Object.keys(school.fields).forEach(fieldKey => {
                fieldData[fieldKey] = {
                    ...school.fields[fieldKey],
                    data: filteredFeeds.map(feed => ({
                        timestamp: feed.timestamp,
                        value: feed[fieldKey]
                    })).filter(item => item.value !== null && item.value !== undefined)
                };
            });
        }

        return {
            ...data,
            feeds: filteredFeeds,
            fieldData: fieldData,
            stats: this.recalculateStats(filteredFeeds, school)
        };
    }

    /**
     * Recalcula estadístiques per a un conjunt de dades
     */
    recalculateStats(feeds, school) {
        if (!school || !school.fields) return {};
        
        const stats = {};
        
        Object.keys(school.fields).forEach(fieldKey => {
            const values = feeds
                .map(f => f[fieldKey])
                .filter(v => v !== null && v !== undefined && !isNaN(v));
            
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

    /**
     * Exporta les dades a JSON (per descarregar)
     * @param {Object} data - Dades a exportar
     * @param {string} filename - Nom del fitxer
     */
    exportToJson(data, filename = 'weather_data.json') {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    /**
     * Escapa una cel·la CSV segons RFC 4180 (cometes dobles si conté , " o salts de línia)
     * @param {*} value - Valor de la cel·la
     * @returns {string}
     */
    escapeCsvCell(value) {
        const text = value === null || value === undefined ? '' : String(value);
        return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }

    /**
     * Exporta les dades a CSV (UTF-8 amb BOM i salts CRLF per a Excel)
     * @param {Object} data - Dades a exportar
     * @param {string} filename - Nom del fitxer
     */
    exportToCsv(data, filename = 'weather_data.csv') {
        if (!data || !data.feeds || data.feeds.length === 0) {
            console.warn('No hi ha dades per exportar');
            return;
        }

        const school = data.school;
        const headers = ['Timestamp'];
        const fieldKeys = Object.keys(school.fields);
        
        fieldKeys.forEach(key => {
            headers.push(school.fields[key].name);
        });

        let csv = '\uFEFF' + headers.map(h => this.escapeCsvCell(h)).join(',') + '\r\n';

        data.feeds.forEach(feed => {
            const row = [feed.timestamp.toISOString()];
            fieldKeys.forEach(key => {
                row.push(feed[key] !== null && feed[key] !== undefined ? feed[key] : '');
            });
            csv += row.map(v => this.escapeCsvCell(v)).join(',') + '\r\n';
        });

        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
}

// Crear instància global
const dataStorage = new DataStorage();
