/**
 * ============================================
 * COMPONENT DE GRÀFIQUES
 * ============================================
 * 
 * Aquest mòdul gestiona la creació i actualització
 * de totes les gràfiques del dashboard.
 */

/**
 * Línia vertical que marca el moment seleccionat mentre es passa el cursor
 * per la gràfica (ajuda a llegir el valor sense haver de "cassar" el punt).
 */
const crosshairPlugin = {
    id: 'crosshair',
    afterDatasetsDraw(chart) {
        const active = chart.tooltip && chart.tooltip.getActiveElements();
        if (!active || !active.length) return;
        const x = active[0].element.x;
        const { top, bottom } = chart.chartArea;
        const ctx = chart.ctx;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.restore();
    }
};

class ChartManager {
    constructor() {
        this.charts = new Map();
        this.defaultOptions = CONFIG.charts.options;
    }

    /**
     * Crea una gràfica de línia per a un camp específic
     * @param {string} canvasId - ID del canvas HTML
     * @param {Object} fieldData - Dades del camp
     * @param {Object} fieldConfig - Configuració del camp
     * @returns {Chart} - Instància del Chart
     */
    createLineChart(canvasId, fieldData, fieldConfig) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) {
            console.error(`Canvas no trobat: ${canvasId}`);
            return null;
        }

        const points = this.withGaps(fieldData);
        const existing = this.charts.get(canvasId);

        // Si la gràfica ja existeix, només n'actualitzem les dades (sense parpelleig ni animació)
        if (existing) {
            existing.data.datasets[0].data = points;
            existing.update('none');
            return existing;
        }

        const ctx = canvas.getContext('2d');
        const data = {
            datasets: [{
                label: fieldConfig.name,
                data: points,
                borderColor: fieldConfig.color,
                backgroundColor: this.hexToRgba(fieldConfig.color, 0.1),
                borderWidth: 2,
                fill: true,
                // Interpolació que no s'inventa valors fora del rang de les dades
                // (una tensió alta podria dibuixar vent o pluja negatius)
                tension: 0.3,
                cubicInterpolationMode: 'monotone',
                spanGaps: false,
                pointRadius: 0,
                pointHoverRadius: 6,
                pointHitRadius: 20,
                pointHoverBackgroundColor: fieldConfig.color,
                pointHoverBorderColor: '#fff',
                pointHoverBorderWidth: 2
            }]
        };

        // Magnituds que no poden ser negatives: l'eix Y comença a zero
        const nonNegative = ['wind', 'rain', 'uv', 'light', 'dust'];
        const yScale = {
            ...this.defaultOptions.scales.y,
            title: {
                display: true,
                text: fieldConfig.unit,
                font: { size: 12, weight: 'bold' }
            }
        };
        if (nonNegative.includes(fieldConfig.type)) yScale.min = 0;

        const options = {
            ...this.defaultOptions,
            plugins: {
                ...this.defaultOptions.plugins,
                tooltip: {
                    ...this.defaultOptions.plugins.tooltip,
                    callbacks: {
                        label: (context) => {
                            const v = context.parsed.y;
                            if (v === null || v === undefined) return '';
                            return `${fieldConfig.name}: ${formatNumber(v, fieldConfig.decimals ?? 1)} ${fieldConfig.unit}`;
                        }
                    }
                }
            },
            scales: {
                ...this.defaultOptions.scales,
                y: yScale
            }
        };

        const chart = new Chart(ctx, { type: 'line', data, options, plugins: [crosshairPlugin] });
        this.charts.set(canvasId, chart);
        return chart;
    }

    /**
     * Converteix les lectures en punts {x, y} i hi intercala un punt nul on hi ha
     * un forat gran (estació apagada, sense Wi-Fi...), perquè la línia es talli
     * en lloc de dibuixar dades que no existeixen.
     * El forat es detecta com a 3 vegades l'interval habitual (mínim 15 minuts).
     */
    withGaps(fieldData) {
        // Defensa: ignorem qualsevol punt no finit (NaN/Infinity) o amb data invàlida
        const pts = (fieldData || [])
            .filter(d => Number.isFinite(d.value) && Number.isFinite(new Date(d.timestamp).getTime()))
            .map(d => ({ x: new Date(d.timestamp), y: d.value }));
        if (pts.length < 3) return pts;

        const diffs = [];
        for (let i = 1; i < pts.length; i++) diffs.push(pts[i].x - pts[i - 1].x);
        diffs.sort((a, b) => a - b);
        const median = diffs[Math.floor(diffs.length / 2)];
        const maxGap = Math.max(median * 3, 15 * 60 * 1000);

        const out = [pts[0]];
        for (let i = 1; i < pts.length; i++) {
            const gap = pts[i].x - pts[i - 1].x;
            if (gap > maxGap) out.push({ x: new Date(pts[i - 1].x.getTime() + gap / 2), y: null });
            out.push(pts[i]);
        }
        return out;
    }

    /**
     * Crea una gràfica combinada amb múltiples camps
     * @param {string} canvasId - ID del canvas HTML
     * @param {Array} fieldsData - Array de dades dels camps
     * @returns {Chart} - Instància del Chart
     */
    createMultiLineChart(canvasId, fieldsData) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) {
            console.error(`Canvas no trobat: ${canvasId}`);
            return null;
        }

        if (this.charts.has(canvasId)) {
            this.charts.get(canvasId).destroy();
        }

        const ctx = canvas.getContext('2d');
        
        const datasets = fieldsData.map((field, index) => ({
            label: field.config.name,
            data: (field.data || [])
                .filter(d => Number.isFinite(d.value) && Number.isFinite(new Date(d.timestamp).getTime()))
                .map(d => ({
                    x: new Date(d.timestamp),
                    y: d.value
                })),
            borderColor: field.config.color,
            backgroundColor: 'transparent',
            borderWidth: 2,
            tension: 0.4,
            pointRadius: 0,
            pointHoverRadius: 6
        }));

        const options = {
            ...this.defaultOptions,
            plugins: {
                ...this.defaultOptions.plugins,
                legend: {
                    display: true,
                    position: 'top',
                    labels: {
                        usePointStyle: true,
                        padding: 20
                    }
                }
            }
        };

        const chart = new Chart(ctx, {
            type: 'line',
            data: { datasets },
            options: options
        });

        this.charts.set(canvasId, chart);
        return chart;
    }

    /**
     * Crea una gràfica de barres
     * @param {string} canvasId - ID del canvas HTML
     * @param {Object} fieldData - Dades del camp
     * @param {Object} fieldConfig - Configuració del camp
     * @returns {Chart} - Instància del Chart
     */
    createBarChart(canvasId, fieldData, fieldConfig) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return null;

        if (this.charts.has(canvasId)) {
            this.charts.get(canvasId).destroy();
        }

        const ctx = canvas.getContext('2d');

        // Agrupar dades per hora
        const hourlyData = this.aggregateByHour(fieldData);

        const chart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: hourlyData.map(d => d.label),
                datasets: [{
                    label: fieldConfig.name,
                    data: hourlyData.map(d => d.avg),
                    backgroundColor: this.hexToRgba(fieldConfig.color, 0.7),
                    borderColor: fieldConfig.color,
                    borderWidth: 1,
                    borderRadius: 4
                }]
            },
            options: {
                ...this.defaultOptions,
                scales: {
                    x: {
                        grid: { display: false }
                    },
                    y: {
                        beginAtZero: true,
                        grid: { color: 'rgba(0, 0, 0, 0.05)' }
                    }
                }
            }
        });

        this.charts.set(canvasId, chart);
        return chart;
    }

    /**
     * Crea una gràfica tipus gauge/indicador
     * @param {string} canvasId - ID del canvas HTML
     * @param {number} value - Valor actual
     * @param {Object} config - Configuració
     * @returns {Chart} - Instància del Chart
     */
    createGaugeChart(canvasId, value, config) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return null;

        if (this.charts.has(canvasId)) {
            this.charts.get(canvasId).destroy();
        }

        const ctx = canvas.getContext('2d');
        const { min = 0, max = 100, color } = config;
        
        const percentage = ((value - min) / (max - min)) * 100;
        const remaining = 100 - percentage;

        const chart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                datasets: [{
                    data: [percentage, remaining],
                    backgroundColor: [color, '#E2E8F0'],
                    borderWidth: 0
                }]
            },
            options: {
                circumference: 180,
                rotation: -90,
                cutout: '75%',
                responsive: true,
                maintainAspectRatio: true,
                plugins: {
                    legend: { display: false },
                    tooltip: { enabled: false }
                }
            }
        });

        this.charts.set(canvasId, chart);
        return chart;
    }

    /**
     * Actualitza les dades d'una gràfica existent
     * @param {string} canvasId - ID del canvas
     * @param {Array} newData - Noves dades
     */
    updateChartData(canvasId, newData) {
        const chart = this.charts.get(canvasId);
        if (!chart) return;

        chart.data.datasets[0].data = newData.map(d => ({
            x: new Date(d.timestamp),
            y: d.value
        }));
        
        chart.update('none'); // Actualització sense animació
    }

    /**
     * Destrueix totes les gràfiques
     */
    destroyAll() {
        this.charts.forEach(chart => chart.destroy());
        this.charts.clear();
    }

    /**
     * Converteix color hex a rgba
     */
    hexToRgba(hex, alpha) {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
}

// Crear instància global
const chartManager = new ChartManager();
