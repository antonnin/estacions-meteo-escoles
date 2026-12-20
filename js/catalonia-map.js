/**
 * ============================================
 * MAPA DE CATALUNYA AMB HEATMAP
 * ============================================
 * 
 * Component interactiu que mostra les escoles
 * sobre un mapa de Catalunya amb visualització
 * de dades meteorològiques.
 */

class CataloniaMap {
    // ------------------------------------------------------------
    // NAVEGACIÓ PEL MAPA (zoom i desplaçament)
    // ------------------------------------------------------------
    static get MIN_ZOOM() { return 1; }
    static get MAX_ZOOM() { return 8; }

    /** Punt de la pantalla (clientX/Y) → coordenades internes de l'SVG */
    svgPoint(clientX, clientY) {
        const svg = document.getElementById('catalonia-svg');
        const ctm = svg && svg.getScreenCTM();
        if (!ctm) return null;
        const pt = svg.createSVGPoint();
        pt.x = clientX;
        pt.y = clientY;
        return pt.matrixTransform(ctm.inverse());
    }

    /** Zona visible de l'SVG en coordenades internes (amb o sense viewBox) */
    visibleArea() {
        const svg = document.getElementById('catalonia-svg');
        const vb = svg.viewBox && svg.viewBox.baseVal;
        if (vb && vb.width > 0 && vb.height > 0) return { x: vb.x, y: vb.y, width: vb.width, height: vb.height };
        const ctm = svg.getScreenCTM();
        const r = svg.getBoundingClientRect();
        const sx = ctm ? ctm.a : 1, sy = ctm ? ctm.d : 1;
        return { x: 0, y: 0, width: r.width / sx, height: r.height / sy };
    }

    /** Centre de la zona visible (coordenades de l'SVG) */
    viewCenter() {
        const vb = this.visibleArea();
        return { x: vb.x + vb.width / 2, y: vb.y + vb.height / 2 };
    }

    /** Amplia/redueix mantenint fix el punt indicat (per defecte, el centre del mapa visible) */
    zoomAt(factor, anchor = null) {
        const p = anchor || this.viewCenter();
        const oldZoom = this.currentZoom;
        const newZoom = Math.max(CataloniaMap.MIN_ZOOM, Math.min(CataloniaMap.MAX_ZOOM, oldZoom * factor));
        if (newZoom === oldZoom) return;
        const r = newZoom / oldZoom;
        this.currentX = p.x - (p.x - this.currentX) * r;
        this.currentY = p.y - (p.y - this.currentY) * r;
        this.currentZoom = newZoom;
        this.clampPan();
        this.applyTransform();
        this.updateMarkerScales();
    }

    /** Evita que el mapa se'n vagi fora de la zona visible */
    clampPan() {
        const vb = this.visibleArea();
        const z = this.currentZoom;
        const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
        const x0 = vb.x, x1 = vb.x + vb.width, y0 = vb.y, y1 = vb.y + vb.height;
        this.currentX = clamp(this.currentX, x1 - z * x1, x0 - z * x0);
        this.currentY = clamp(this.currentY, y1 - z * y1, y0 - z * y0);
    }

    /** Compatibilitat: zoom(factor) des dels botons, o zoom(factor, {clientX, clientY}) */
    zoom(factor, mouse = null) {
        this.zoomAt(factor, mouse ? this.svgPoint(mouse.clientX, mouse.clientY) : null);
    }

    /** Desplaça el mapa en píxels de pantalla */
    panByPixels(dx, dy) {
        const svg = document.getElementById('catalonia-svg');
        const ctm = svg.getScreenCTM();
        if (!ctm) return;
        this.currentX += dx / ctm.a;
        this.currentY += dy / ctm.d;
        this.clampPan();
        this.applyTransform();
    }

    showHint(text) {
        const box = this.container.querySelector('#catalunya-svg-container') || this.container;
        let hint = box.querySelector('.map-hint');
        if (!hint) {
            hint = document.createElement('div');
            hint.className = 'map-hint';
            box.appendChild(hint);
        }
        hint.textContent = text;
        hint.classList.add('visible');
        clearTimeout(this._hintTimer);
        this._hintTimer = setTimeout(() => hint.classList.remove('visible'), 1400);
    }

    addKeyboardAndWheelControls(svg) {
        // Ctrl + roda (o pessic al trackpad, que el navegador envia com a Ctrl + roda) → zoom sobre el cursor.
        // Sense Ctrl la roda desplaça la pàgina, i ho indiquem amb un avís.
        svg.addEventListener('wheel', (e) => {
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                const factor = Math.exp(-e.deltaY * 0.0025);
                this.zoomAt(factor, this.svgPoint(e.clientX, e.clientY));
            } else if (e.deltaY !== 0 && this.currentZoom === 1) {
                this.showHint(navigator.platform.includes('Mac') ? 'Fes servir ⌘ + roda per ampliar el mapa' : 'Fes servir Ctrl + roda per ampliar el mapa');
            }
        }, { passive: false });

        // Doble clic: amplia sobre el punt
        svg.addEventListener('dblclick', (e) => {
            e.preventDefault();
            this.zoomAt(2, this.svgPoint(e.clientX, e.clientY));
        });

        // Fletxes i +/- quan el mapa té el focus
        svg.setAttribute('tabindex', '0');
        svg.addEventListener('keydown', (e) => {
            const step = 40;
            if (e.key === '+' || e.key === '=') this.zoomAt(1.4);
            else if (e.key === '-' || e.key === '_') this.zoomAt(1 / 1.4);
            else if (e.key === 'ArrowLeft') this.panByPixels(step, 0);
            else if (e.key === 'ArrowRight') this.panByPixels(-step, 0);
            else if (e.key === 'ArrowUp') this.panByPixels(0, step);
            else if (e.key === 'ArrowDown') this.panByPixels(0, -step);
            else return;
            e.preventDefault();
        });
    }

    addPinchZoomSupport(svg) {
        // Pessic amb dos dits (mòbil / tauleta)
        let lastDist = null;
        const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
        svg.addEventListener('touchstart', (e) => {
            if (e.touches.length === 2) lastDist = dist(e.touches);
        }, { passive: true });
        svg.addEventListener('touchmove', (e) => {
            if (e.touches.length === 2 && lastDist) {
                e.preventDefault();
                const d = dist(e.touches);
                const mid = this.svgPoint((e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2);
                this.zoomAt(d / lastDist, mid);
                lastDist = d;
            }
        }, { passive: false });
        svg.addEventListener('touchend', (e) => { if (e.touches.length < 2) lastDist = null; }, { passive: true });
    }

    constructor(containerId) {
        this.container = document.getElementById(containerId);
        if (!this.container) {
            console.error('Container not found:', containerId);
            return;
        }
        
        // Bounding box de Catalunya
        this.bounds = {
            minLat: 40.5,
            maxLat: 42.9,
            minLng: 0.15,
            maxLng: 3.35
        };
        
        this.currentSensor = 'temperature'; // Temperatura per defecte
        this.stationData = {};
        this.markers = [];
        
        // Escales de color per tipus de magnitud (nom, unitat i icona surten de FIELD_TYPES)
        const scales = {
            temperature: ['#3B82F6', '#10B981', '#FBBF24', '#F97316', '#EF4444'],
            humidity:    ['#EFF6FF', '#BFDBFE', '#93C5FD', '#3B82F6', '#1E40AF'],
            light:       ['#FFF9C4', '#FFF176', '#FFEB3B', '#FDD835', '#F9A825'],
            pressure:    ['#FCE7F3', '#F9A8D4', '#EC4899', '#BE185D', '#831843'],
            altitude:    ['#EFEBE9', '#D7CCC8', '#BCAAA4', '#8D6E63', '#4E342E'],
            wind:        ['#E0E7FF', '#A5B4FC', '#818CF8', '#6366F1', '#4338CA'],
            uv:          ['#4CAF50', '#FDD835', '#FB8C00', '#E53935', '#8E24AA'],
        };
        this.sensorConfig = {};
        for (const [type, colorScale] of Object.entries(scales)) {
            const t = FIELD_TYPES[type];
            this.sensorConfig[type] = { name: t.name, unit: t.unit, icon: t.icon, decimals: t.decimals, colorScale };
        }
        
        this.init();
    }
    
    init() {
        this.render();
        // El registre (amb còpia local si n'hi ha) i l'SVG es carreguen alhora; els marcadors
        // surten quan tots dos són llestes i van agafant color a mesura que arriben les lectures.
        this._carregant = true;
        this._registre = Stations.load({ fast: true });
        this._dades = this._registre
            .then(() => this.fetchData({ onProgress: () => this.scheduleRepaint() }))
            .catch(e => console.warn('No s\'han pogut carregar les dades:', e.message))
            .finally(() => { this._carregant = false; this.scheduleRepaint(); });
        // Si el registre s'actualitza en segon pla amb canvis (estació nova...), es torna a pintar
        document.addEventListener('stations-refreshed', () => this.loadData());
        this.loadCatalunyaMap();
    }

    /** Repinta marcadors i llistat com a màxim un cop cada 150 ms (les lectures arriben a ratxes) */
    scheduleRepaint() {
        if (this._repaintTimer) return;
        this._repaintTimer = setTimeout(() => {
            this._repaintTimer = null;
            this.updateMarkers();
        }, 150);
    }
    
    /** Analitza un SVG i el valida abans d'inserir-lo al DOM (retorna el node <svg>) */
    static parseSvgSegur(svgText) {
        const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
        const root = doc.documentElement;
        if (!root || root.localName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) {
            throw new Error('L\'SVG del mapa no és vàlid.');
        }
        if (doc.querySelector('script, foreignObject, image')) {
            throw new Error('L\'SVG del mapa conté elements no permesos.');
        }
        for (const el of doc.querySelectorAll('*')) {
            for (const attr of el.attributes) {
                if (/^on/i.test(attr.name)) {
                    throw new Error('L\'SVG del mapa conté atributs no permesos.');
                }
            }
        }
        return root;
    }

    async loadCatalunyaMap() {
        try {
            console.log('Loading Catalunya map...');
            const response = await fetch('./data/catalunya-map.svg');
            
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            
            const svgText = await response.text();
            console.log('SVG loaded, length:', svgText.length);
            
            const container = document.getElementById('catalunya-svg-container');
            if (!container) {
                console.error('Container not found!');
                return;
            }
            
            // Es valida abans d'inserir: només un <svg> sense scripts, foreignObject,
            // imatges ni atributs on* (si no, llança error i es mostra el missatge de fallback)
            const svgEl = CataloniaMap.parseSvgSegur(svgText);
            container.textContent = '';
            container.appendChild(document.importNode(svgEl, true));
            console.log('SVG inserted into container');
            
            // Get the SVG element and apply our styles
            const svg = container.querySelector('svg');
            if (svg) {
                console.log('SVG element found');
                svg.id = 'catalonia-svg';
                // L'SVG original té width/height fixos i cap viewBox: en pantalles estretes es retallava.
                // Amb viewBox (mateixes coordenades) l'SVG s'escala a l'amplada disponible.
                if (!svg.getAttribute('viewBox')) {
                    const w = parseFloat(svg.getAttribute('width')), h = parseFloat(svg.getAttribute('height'));
                    if (w > 0 && h > 0) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
                }
                svg.removeAttribute('width');
                svg.removeAttribute('height');
                svg.style.width = '100%';
                svg.style.maxWidth = '790px';
                svg.style.height = 'auto';
                
                // Create a wrapper for zoom/pan functionality
                // We need to wrap the existing layer1 group to not interfere with its original transform
                const originalGroup = svg.querySelector('g[id="layer1"]') || svg.querySelector('g');
                
                // Create a transform wrapper group
                const transformWrapper = document.createElementNS('http://www.w3.org/2000/svg', 'g');
                transformWrapper.id = 'transform-wrapper';
                
                // Store reference to the original group
                this.originalGroup = originalGroup;
                
                // Insert the wrapper before the original group, then move the original group inside
                if (originalGroup && originalGroup.parentNode) {
                    originalGroup.parentNode.insertBefore(transformWrapper, originalGroup);
                    transformWrapper.appendChild(originalGroup);
                }
                
                this.currentZoom = 1;
                this.currentX = 0;
                this.currentY = 0;
                
                // Style all paths - all are municipi borders, make them thin and black
                const paths = svg.querySelectorAll('path');
                console.log('Found', paths.length, 'paths');
                
                // L'aspecte dels camins (fons, contorn) el posa el CSS (.comarca-path)
                paths.forEach(path => path.classList.add('comarca-path'));

                // Style all text elements (comarca names) to black with consistent font
                const textElements = svg.querySelectorAll('text, tspan');
                console.log('Found', textElements.length, 'text elements');
                textElements.forEach(text => {
                    text.style.fill = '#1f2937';
                    text.style.fontFamily = 'var(--font-sans)';
                    text.style.fontWeight = '600';
                    text.style.fontSize = '10px';
                    text.style.pointerEvents = 'none';
                });
                
                // Add markers group INSIDE the original group so it uses the same coordinate system
                const markersGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
                markersGroup.id = 'markers-group';
                if (originalGroup) {
                    originalGroup.appendChild(markersGroup);
                } else {
                    svg.appendChild(markersGroup);
                }
                
                // Add Mediterranean Sea label
                const seaLabel = document.createElementNS('http://www.w3.org/2000/svg', 'text');
                seaLabel.setAttribute('x', '550');
                seaLabel.setAttribute('y', '700');
                seaLabel.setAttribute('class', 'sea-label');
                seaLabel.setAttribute('font-size', '16');
                seaLabel.setAttribute('font-style', 'italic');
                seaLabel.textContent = 'Mar Mediterrani';
                if (originalGroup) {
                    originalGroup.appendChild(seaLabel);
                } else {
                    svg.appendChild(seaLabel);
                }
                
                // Add zoom controls
                this.addZoomControls(container);
                
                // Add mouse pan/drag functionality
                this.addPanControls(svg);

                // Add keyboard and advanced wheel controls
                this.addKeyboardAndWheelControls(svg);

                // Add pinch-to-zoom for trackpad/touchscreen
                this.addPinchZoomSupport(svg);
                
                console.log('Map loaded successfully!');
                
                // L'SVG ja és al DOM: quan arribin les dades, pinta els marcadors
                this._registre.then(() => { this.createMarkers(); this.updateMarkers(); });
            } else {
                console.error('SVG element not found after insertion');
            }
        } catch (error) {
            console.error('Error loading Catalunya map:', error);
            // Show a fallback message
            const container = document.getElementById('catalunya-svg-container');
            if (container) {
                container.innerHTML = '<p class="st-muted" style="text-align: center; padding: 40px;">No s\'ha pogut carregar el mapa. Recarrega la pàgina.</p>';
            }
        }
    }
    
    // Format number with comma as decimal separator (European format)
    formatNumber(value, decimals = 1) {
        if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) return '--';
        return Number(value).toFixed(decimals).replace('.', ',');
    }
    
    // Get contrasting text color (black or white) based on background
    getContrastColor(hexColor) {
        let r, g, b;
        if (hexColor.startsWith('rgb')) {
            const match = hexColor.match(/(\d+),\s*(\d+),\s*(\d+)/);
            if (match) {
                r = parseInt(match[1]);
                g = parseInt(match[2]);
                b = parseInt(match[3]);
            } else {
                return '#333333';
            }
        } else {
            const hex = hexColor.replace('#', '');
            r = parseInt(hex.substr(0, 2), 16);
            g = parseInt(hex.substr(2, 2), 16);
            b = parseInt(hex.substr(4, 2), 16);
        }
        
        const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        return luminance > 0.5 ? '#1a1a1a' : '#ffffff';
    }
    
    render() {
        // Only render the map and controls, not the school list panel
        this.container.innerHTML = `
            <div class="catalonia-map-wrapper">
                <div class="map-header">
                    <h3>🗺️ Mapa de Catalunya</h3>
                    <p>Visualització en temps real de les estacions meteorològiques</p>
                </div>
                <div class="sensor-selector">
                    ${Object.entries(this.sensorConfig).map(([type, c]) => `
                    <button class="sensor-btn${type === this.currentSensor ? ' active' : ''}" data-sensor="${type}" title="${c.name}" aria-label="${c.name}" aria-pressed="${type === this.currentSensor ? 'true' : 'false'}"><span>${c.icon}</span><span class="sensor-btn-nom">${c.name}</span></button>`).join('')}
                </div>
                <p class="map-pista">👆 Clica una estació del mapa per veure'n les dades actuals. Des d'allà podràs obrir-ne l'històric i els gràfics.</p>
                <div class="map-container">
                    <div id="catalunya-svg-container"></div>
                    <div class="map-legend" id="map-legend">
                        <div class="legend-title">ESCALA</div>
                        <div class="legend-gradient" id="legend-gradient"></div>
                        <div class="legend-labels">
                            <span id="legend-min">--</span>
                            <span id="legend-max">--</span>
                        </div>
                    </div>
                </div>
                <dialog class="station-modal" id="map-info" aria-label="Dades de l'estació"></dialog>
            </div>
        `;
        this.bindEvents();
    }
    
    bindEvents() {
        const sensorBtns = this.container.querySelectorAll('.sensor-btn');
        sensorBtns.forEach(btn => {
            btn.addEventListener('click', (e) => {
                sensorBtns.forEach(b => {
                    b.classList.remove('active');
                    b.setAttribute('aria-pressed', 'false');
                });
                btn.classList.add('active');
                btn.setAttribute('aria-pressed', 'true');
                this.currentSensor = btn.dataset.sensor;
                this.updateMarkers();
            });
        });
    }
    
    /** Carrega el llistat d'estacions i les últimes lectures (no toca el mapa) */
    async fetchData({ onProgress } = {}) {
        await Stations.load();
        const stations = Stations.list();
        // Es conserven les lectures anteriors mentre en arriben de noves (sense parpelleig)
        const ids = new Set(stations.map(st => st.id));
        this.stationData = Object.fromEntries(
            Object.entries(this.stationData || {}).filter(([id]) => ids.has(id)));
        this.renderStationList(stations);

        // Una petició lleugera per estació, però amb una cua limitada (3 en paral·lel)
        // per no superar els límits de ThingSpeak; cada estació es pinta quan arriba
        // la seva resposta, sense esperar les altres.
        const queue = stations.slice();
        const concurrency = Math.min(3, queue.length);
        const worker = async () => {
            while (queue.length) {
                const station = queue.shift();
                try {
                    const feeds = await thingSpeakService.fetchRecentEntries(station.id, 200);
                    if (feeds.length) this.stationData[station.id] = { feeds };
                    else delete this.stationData[station.id];
                } catch (e) {
                    console.warn(`Sense dades de ${station.id}:`, e.message);
                    delete this.stationData[station.id];
                } finally {
                    if (onProgress) onProgress();
                }
            }
        };
        await Promise.all(Array.from({ length: concurrency }, worker));
    }

    /** Refresca dades i marcadors (refresc periòdic de la portada) */
    async loadData() {
        await this.fetchData({ onProgress: () => this.scheduleRepaint() });
        // Els marcadors només es tornen a crear si ha canviat el nombre d'estacions amb coordenades
        const n = Stations.list().filter(st => st.coordinates).length;
        if (this.markers.length !== n) this.createMarkers();
        this.updateMarkers();
    }

    /** Llista única d'estacions (substitueix les llistes duplicades de la portada) */
    renderStationList(stations) {
        const list = document.getElementById('school-list');
        if (!list) return;
        if (!stations.length) {
            list.innerHTML = '<li>Encara no hi ha cap estació. <a href="alta.html">Afegeix la primera →</a></li>';
            document.dispatchEvent(new CustomEvent('stations-rendered', { detail: { count: 0 } }));
            return;
        }
        const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        list.innerHTML = stations.map(st => `
            <li data-station-id="${esc(st.id)}">
                <div class="st-linia st-linia-nom"><a class="school-name" href="estacio.html?id=${encodeURIComponent(st.id)}">${esc(st.icon)} ${esc(st.name)}</a>${st.board ? ` <span class="board-badge">${esc(st.board)}</span>` : ''}</div>
                <div class="school-loc">${esc(st.location)}</div>
                <div class="school-status-value"></div>
            </li>`).join('');
        if (!list.dataset.modalLligat) {
            list.dataset.modalLligat = '1';
            list.addEventListener('click', (e) => {
                const a = e.target.closest('a.school-name');
                if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                const id = a.closest('li')?.dataset.stationId;
                if (!id) return;
                e.preventDefault();
                this.showStationInfo(id);
            });
        }
        document.dispatchEvent(new CustomEvent('stations-rendered', { detail: { count: stations.length } }));
    }
    
    addZoomControls(container) {
        const controlsDiv = document.createElement('div');
        controlsDiv.className = 'map-zoom-controls';
        controlsDiv.style.cssText = `
            position: absolute;
            top: 20px;
            right: 20px;
            display: flex;
            flex-direction: column;
            gap: 8px;
            z-index: 10;
        `;
        
        const zoomInBtn = this.createZoomButton('+', 'Amplia');
        const zoomOutBtn = this.createZoomButton('−', 'Redueix');
        const resetBtn = this.createZoomButton('⟲', 'Torna a la vista inicial');
        
        zoomInBtn.onclick = () => this.zoomAt(1.5);
        zoomOutBtn.onclick = () => this.zoomAt(1 / 1.5);
        resetBtn.onclick = () => this.resetZoom();
        
        controlsDiv.appendChild(zoomInBtn);
        controlsDiv.appendChild(zoomOutBtn);
        controlsDiv.appendChild(resetBtn);
        
        const mapContainer = container.querySelector('.map-container') || container;
        if (mapContainer.style.position !== 'absolute' && mapContainer.style.position !== 'relative') {
            mapContainer.style.position = 'relative';
        }
        mapContainer.appendChild(controlsDiv);
    }
    
    createZoomButton(text, title) {
        const btn = document.createElement('button');
        btn.textContent = text;
        btn.title = title;
        btn.style.cssText = `
            width: 40px;
            height: 40px;
            border: 1px solid rgba(15, 118, 110, 0.35);
            background: rgba(255, 253, 249, 0.92);
            color: #115E59;
            border-radius: 8px;
            cursor: pointer;
            font-size: 20px;
            font-weight: bold;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: all 0.3s ease;
            backdrop-filter: blur(10px);
        `;
        
        btn.onmouseenter = () => {
            btn.style.background = 'rgba(230, 244, 241, 0.96)';
            btn.style.borderColor = 'rgba(15, 118, 110, 0.55)';
            btn.style.transform = 'scale(1.05)';
        };
        
        btn.onmouseleave = () => {
            btn.style.background = 'rgba(255, 253, 249, 0.92)';
            btn.style.borderColor = 'rgba(15, 118, 110, 0.35)';
            btn.style.transform = 'scale(1)';
        };
        
        return btn;
    }
    
    updateMarkerScales() {
        // Keep marker size constant regardless of zoom
        const markersGroup = document.getElementById('markers-group');
        if (!markersGroup) return;
        const scale = 1 / this.currentZoom;
        markersGroup.childNodes.forEach(marker => {
            if (marker.nodeType === 1 && marker.hasAttribute('data-base-transform')) {
                marker.setAttribute('transform', marker.getAttribute('data-base-transform') + ` scale(${scale})`);
            }
        });
    }
    
    resetZoom() {
        this.currentZoom = 1;
        this.currentX = 0;
        this.currentY = 0;
        this.applyTransform();
        this.updateMarkerScales();
    }

    applyTransform() {
        const transformWrapper = document.getElementById('transform-wrapper');
        if (transformWrapper) {
            transformWrapper.setAttribute('transform',
                `translate(${this.currentX}, ${this.currentY}) scale(${this.currentZoom})`);
        }
    }

    addPanControls(svg) {
        // Arrossegar amb el ratolí / un dit. A mòbil només s'arrossega si el mapa està ampliat;
        // si no, el dit continua desplaçant la pàgina (el mapa no "atrapa" l'scroll).
        let panning = false, moved = false, lastX = 0, lastY = 0;
        this._dragged = false;

        svg.style.cursor = 'grab';
        svg.style.touchAction = 'pan-y';   // el navegador gestiona l'scroll vertical; nosaltres la resta

        svg.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            panning = true; moved = false;
            lastX = e.clientX; lastY = e.clientY;
        });

        svg.addEventListener('pointermove', (e) => {
            if (!panning) return;
            const dx = e.clientX - lastX, dy = e.clientY - lastY;
            if (!moved && Math.hypot(dx, dy) < 4) return;
            if (e.pointerType !== 'mouse' && this.currentZoom === 1) return;   // deixa que la pàgina faci scroll
            if (!moved) {
                moved = true;
                svg.setPointerCapture(e.pointerId);
                svg.style.cursor = 'grabbing';
                svg.style.touchAction = 'none';
            }
            this.panByPixels(dx, dy);
            lastX = e.clientX; lastY = e.clientY;
        });

        const end = (e) => {
            if (!panning) return;
            panning = false;
            this._dragged = moved;           // per no obrir una estació si només s'ha arrossegat
            setTimeout(() => { this._dragged = false; }, 0);
            svg.style.cursor = 'grab';
            svg.style.touchAction = 'pan-y';
        };
        svg.addEventListener('pointerup', end);
        svg.addEventListener('pointercancel', end);
    }

    latLngToXY(lat, lng) {
        // Calibratge del mapa SVG (coordenades de la capa «layer1»), 3-12-2026.
        // S'ha ajustat una transformació lineal x = a·lng + b, y = c·lat + d comparant els límits
        // municipals oficials (ICGC, tools/mapa/*.gpkg) amb els camins de data/catalunya-map.svg.
        // Error mitjà dels límits: ~1,7 unitats SVG (≈ 0,6 km). Substitueix el calibratge antic
        // fet amb els centres de les etiquetes de comarca i el «pegat» manual per a lat < 41,6.
        const x = 224.10457223772175 * lng - 193.4866012920636;
        const y = -300.71765091399504 * lat + 12752.33653434226;
        return { x, y };
    }
    
    createMarkers() {
        const markersGroup = document.getElementById('markers-group');
        if (!markersGroup) {
            console.error('Markers group not found!');
            return;
        }
        
        markersGroup.innerHTML = '';
        this.markers = [];
        const reducedMotion = typeof window !== 'undefined' && window.matchMedia &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        
        for (const station of Stations.list()) {
            if (!station.coordinates) continue;
            const { x, y } = this.latLngToXY(station.coordinates.lat, station.coordinates.lng);
            const marker = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            marker.setAttribute('class', 'map-marker');
            marker.setAttribute('data-station', station.id);
            marker.setAttribute('tabindex', '0');
            marker.setAttribute('role', 'button');
            marker.setAttribute('aria-label', 'Estació: ' + station.name);
            marker.setAttribute('focusable', 'true');
            marker.setAttribute('transform', `translate(${x}, ${y})`);
            marker.setAttribute('data-base-transform', `translate(${x}, ${y})`);
            const pulseHtml = reducedMotion ? '' : `
                    <circle class="marker-pulse" r="18" fill="none" stroke="currentColor" stroke-width="2" opacity="0.5">
                        <animate attributeName="r" values="14;22;14" dur="2s" repeatCount="indefinite"/>
                        <animate attributeName="opacity" values="0.5;0;0.5" dur="2s" repeatCount="indefinite"/>
                    </circle>`;
            marker.innerHTML = `
                <g class="marker-content">${pulseHtml}
                    <circle class="marker-bg" r="16" fill="currentColor" filter="url(#markerShadow)"/>
                    <circle class="marker-inner" r="13" fill="white"/>
                    <text class="marker-value" y="4" text-anchor="middle" font-size="10" font-weight="700" fill="#1f2937">--</text>
                    <text class="marker-label" y="32" text-anchor="middle" font-size="9" font-weight="600" fill="#1f2937"></text>
                </g>
            `;
            marker.querySelector('.marker-label').textContent = station.name;
            marker.addEventListener('click', () => this.showStationInfo(station.id));
            marker.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.showStationInfo(station.id);
                }
            });
            marker.style.cursor = 'pointer';
            markersGroup.appendChild(marker);
            this.markers.push({ element: marker, stationId: station.id });
        }
        this.updateMarkerScales();
    }
    
    /** Última lectura (≤ 24 h) d'un tipus de magnitud per a una estació (sobre les últimes 200 entrades) */
    latestValue(stationId, type) {
        const station = Stations.get(stationId);
        // Encara no sabem quins camps té (registre pendent o sense fields): hasField null
        if (!station || !station.fields || station.fieldsPending) {
            return { value: null, timestamp: null, hasField: null };
        }
        const feeds = this.stationData[stationId]?.feeds || [];
        const key = Stations.fieldKeyFor(station, type);
        if (!key) return { value: null, timestamp: null, hasField: false };
        const DAY_MS = 24 * 60 * 60 * 1000;
        for (let i = feeds.length - 1; i >= 0; i--) {
            const feed = feeds[i];
            const feedTime = feed.timestamp || feed.created_at;
            if (!feedTime) continue;
            const v = feed[key];
            // Ignorem nuls i valors no finits (NaN/Infinity): continuem buscant l'últim valor numèric vàlid
            if (Date.now() - new Date(feedTime).getTime() <= DAY_MS && Number.isFinite(v)) {
                return { value: v, timestamp: feedTime, hasField: true };
            }
        }
        return { value: null, timestamp: null, hasField: true };
    }

    updateMarkers() {
        const type = this.currentSensor;
        const config = this.sensorConfig[type];

        const values = this.markers.map(({ stationId }) => ({ stationId, ...this.latestValue(stationId, type) }));
        const validValues = values.filter(v => Number.isFinite(v.value));

        if (validValues.length === 0) {
            this.markers.forEach(({ element }) => { element.style.display = 'none'; });
        } else {
            const minVal = Math.min(...validValues.map(v => v.value));
            const maxVal = Math.max(...validValues.map(v => v.value));
            this.updateLegend(minVal, maxVal, config);
            this.markers.forEach(({ element, stationId }) => {
                const found = validValues.find(v => v.stationId === stationId);
                if (!found) {
                    element.style.display = 'none';
                    return;
                }
                element.style.display = '';
                const color = this.getColorForValue(found.value, minVal, maxVal, config.colorScale);
                const contrastColor = this.getContrastColor(color);
                const valueText = element.querySelector('.marker-value');
                if (valueText) {
                    valueText.textContent = this.formatNumber(found.value, config.decimals);
                    valueText.setAttribute('fill', contrastColor);
                }
                element.querySelector('.marker-bg')?.setAttribute('fill', color);
                element.querySelector('.marker-inner')?.setAttribute('fill', color);
                element.querySelector('.marker-pulse')?.setAttribute('stroke', color);
                element.style.color = color;
            });
        }

        // Llista d'estacions: valor actual o motiu per què no n'hi ha
        const listElem = document.getElementById('school-list');
        if (listElem) {
            // Indexem els estats pel data-station-id (evita querySelector amb IDs sense escapar)
            const statusEls = new Map();
            listElem.querySelectorAll('li[data-station-id]').forEach(li => {
                const span = li.querySelector('.school-status-value');
                if (span) statusEls.set(li.dataset.stationId, span);
            });
            values.concat(Stations.list().filter(st => !st.coordinates).map(st => ({ stationId: st.id, ...this.latestValue(st.id, type) })))
                .forEach(({ stationId, value, timestamp, hasField }) => {
                    const span = statusEls.get(stationId);
                    if (!span) return;
                    if (Number.isFinite(value)) {
                        const d = new Date(timestamp).toLocaleString('ca-ES', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
                        span.innerHTML = `<span class="st-val">${this.formatNumber(value, config.decimals)} ${escapeHtml(config.unit)}</span> <span class="st-date">(${d})</span>`;
                    } else if (this._carregant && !this.stationData[stationId]) {
                        span.innerHTML = '<span class="st-muted">carregant…</span>';
                    } else if (hasField === null || Stations.get(stationId)?.fieldsPending) {
                        span.innerHTML = '<span class="st-muted">carregant…</span>';
                    } else if (!hasField) {
                        span.innerHTML = '<span class="st-muted">no mesura aquesta magnitud</span>';
                    } else if (!this.stationData[stationId]) {
                        span.innerHTML = '<span class="st-off">fora de servei</span>';
                    } else {
                        span.innerHTML = '<span class="st-off">sense dades recents</span>';
                    }
                });
        }
    }
    
    getColorForValue(value, min, max, colorScale) {
        // Defensa: no ha de rebre mai valors no finits (trencarien tota l'escala de colors)
        if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max)) {
            return '#94A3B8';
        }
        if (max === min) return colorScale[Math.floor(colorScale.length / 2)];
        
        const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));
        const index = Math.min(Math.floor(ratio * (colorScale.length - 1)), colorScale.length - 2);
        const localRatio = (ratio * (colorScale.length - 1)) - index;
        
        const color1 = this.hexToRgb(colorScale[index]);
        const color2 = this.hexToRgb(colorScale[index + 1]);
        
        const r = Math.round(color1.r + (color2.r - color1.r) * localRatio);
        const g = Math.round(color1.g + (color2.g - color1.g) * localRatio);
        const b = Math.round(color1.b + (color2.b - color1.b) * localRatio);
        
        return `rgb(${r}, ${g}, ${b})`;
    }
    
    hexToRgb(hex) {
        const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return result ? {
            r: parseInt(result[1], 16),
            g: parseInt(result[2], 16),
            b: parseInt(result[3], 16)
        } : { r: 128, g: 128, b: 128 };
    }
    
    updateLegend(min, max, config) {
        const gradient = document.getElementById('legend-gradient');
        const minLabel = document.getElementById('legend-min');
        const maxLabel = document.getElementById('legend-max');
        
        if (gradient) {
            gradient.style.background = `linear-gradient(to right, ${config.colorScale.join(', ')})`;
        }
        
        const decimals = config.decimals ?? 1;
        const validRange = Number.isFinite(min) && Number.isFinite(max);
        if (minLabel) {
            minLabel.textContent = validRange ? `${this.formatNumber(min, decimals)}${config.unit}` : `--${config.unit}`;
        }
        if (maxLabel) {
            maxLabel.textContent = validRange ? `${this.formatNumber(max, decimals)}${config.unit}` : `--${config.unit}`;
        }
    }
    
    showStationInfo(stationId) {
        const station = Stations.get(stationId);
        const data = this.stationData[stationId];
        const infoBox = document.getElementById('map-info');
        if (!station || !infoBox) return;

        const formatTs = (ts) => ts
            ? new Date(ts).toLocaleString('ca-ES', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: '2-digit' })
            : '<span class="st-muted">no disponible</span>';

        // Una targeta per cada camp amb valor (mateix estil que la fitxa de l'estació)
        const feeds = data?.feeds || [];
        const cards = Object.entries(station.fields || {}).map(([key, f]) => {
            // Últim valor disponible d'aquest camp (la placa pot no enviar-los tots a cada lectura)
            const feed = [...feeds].reverse().find(x => Number.isFinite(x[key]));
            if (!feed) return '';
            return `
                <a class="weather-card weather-card--link" href="estacio.html?id=${encodeURIComponent(stationId)}&camp=${encodeURIComponent(key)}" title="Veure el gràfic de ${escapeHtml(f.name)}">
                    <div class="weather-card-icon ${escapeHtml(f.type || '')}">${escapeHtml(f.icon)}</div>
                    <div class="weather-card-content">
                        <h3>${escapeHtml(f.name)}</h3>
                        <div class="weather-card-value">${this.formatNumber(feed[key], f.decimals ?? 1)} <small>${escapeHtml(f.unit)}</small></div>
                        <div class="info-ts">${formatTs(feed.timestamp || feed.created_at)}</div>
                    </div>
                    <span class="weather-card-go" aria-hidden="true">→</span>
                </a>`;
        }).join('') || '<p class="info-empty">Sense dades recents d\'aquesta estació.</p>';

        infoBox.innerHTML = `
            <div class="station-info-panel">
                <button type="button" class="station-modal-tancar" aria-label="Tanca">✕</button>
                <div class="station-info-head">
                    <span class="school-icon"></span>
                    <div class="station-info-title">
                        <h4></h4>
                        <p></p>
                    </div>
                </div>
                <div class="current-weather station-info-cards">${cards}</div>
                <div class="station-info-foot">
                    <a href="estacio.html?id=${encodeURIComponent(stationId)}" class="view-data-btn">Veure gràfics i històric de <span class="station-info-nom"></span> →</a>
                </div>
            </div>
        `;
        // textContent per evitar HTML injectat des del registre
        infoBox.querySelector('.school-icon').textContent = station.icon;
        const title = infoBox.querySelector('h4');
        title.textContent = station.name;
        if (station.board) {
            const badge = document.createElement('span');
            badge.className = 'board-badge';
            badge.textContent = station.board;
            title.appendChild(badge);
        }
        infoBox.querySelector('.station-info-title p').textContent = station.location;
        infoBox.querySelector('.station-info-nom').textContent = station.name;

        // Modal: es tanca amb la creu, clicant fora o amb Esc (el <dialog> ja gestiona Esc i el focus)
        infoBox.querySelector('.station-modal-tancar').onclick = () => infoBox.close();
        infoBox.onclick = (e) => { if (e.target === infoBox) infoBox.close(); };
        if (!infoBox.open) infoBox.showModal();
    }

    updateStationData(stationId, sensorData) {
        this.stationData[stationId] = sensorData;
        this.updateMarkers();
    }
}

let cataloniaMap = null;

function initCataloniaMap() {
    const container = document.getElementById('catalonia-map');
    if (container) {
        cataloniaMap = new CataloniaMap('catalonia-map');
    }
}

if (typeof window !== 'undefined') {
    window.CataloniaMap = CataloniaMap;
    window.initCataloniaMap = initCataloniaMap;
}
