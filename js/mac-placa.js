/* Lectura de l'adreça MAC d'una ESP32 des del navegador (Web Serial + esptool-js).
   Tot passa a l'ordinador de l'usuari: no s'envia res enlloc. */
(function () {
    const ESPTOOL_URL = 'https://cdn.jsdelivr.net/npm/esptool-js@0.6.0/+esm';
    const MAC_RE = /([0-9a-f]{2}(?::[0-9a-f]{2}){5})/i;

    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const $ = (id) => document.getElementById(id);
    const btn = $('macLlegeix');
    const out = $('macResultat');
    const estat = $('macEstat');
    if (!btn) return;

    if (!('serial' in navigator)) {
        btn.disabled = true;
        out.innerHTML = '<div class="guia-caixa guia-caixa--important"><p class="guia-caixa-titol">Navegador no compatible</p>' +
            '<p>Aquesta eina necessita Google Chrome o Microsoft Edge en un ordinador (no funciona a Firefox, Safari ni al mòbil).</p></div>';
        return;
    }

    function mostra(mac, xip) {
        const m = String(mac ?? '').toUpperCase();
        out.innerHTML =
            '<div class="guia-caixa guia-caixa--objectiu"><p class="guia-caixa-titol">Adreça MAC trobada</p>' +
            '<p class="mac-valor"><code id="macValor">' + esc(m) + '</code></p>' +
            '<p><button type="button" class="btn btn-primary" id="macCopia">Copia l\'adreça</button></p>' +
            '<p class="guia-caixa-sub">Xip detectat: ' + esc(xip || 'ESP32') + '. Apunta-la a la fila d\'aquesta placa al full de càlcul d\'ATOM (columna «Host @MAC»).</p></div>';
        $('macCopia').addEventListener('click', async (e) => {
            try { await navigator.clipboard.writeText(m); e.target.textContent = 'Copiada ✓'; }
            catch (_) { e.target.textContent = 'Selecciona-la i copia-la manualment'; }
        });
    }

    function error(msg) {
        out.innerHTML = '<div class="guia-caixa guia-caixa--important"><p class="guia-caixa-titol">No s\'ha pogut llegir</p><p>' + msg + '</p></div>';
    }

    btn.addEventListener('click', async () => {
        out.innerHTML = '';
        let transport = null;
        let fase = 'cdn';
        try {
            estat.textContent = 'Carregant l\'eina…';
            btn.disabled = true;
            const { ESPLoader, Transport } = await import(ESPTOOL_URL);
            fase = 'port';

            estat.textContent = 'Tria el port de la placa a la finestra del navegador…';
            const port = await navigator.serial.requestPort();
            transport = new Transport(port, true);

            let log = '';
            const terminal = {
                clean() { log = ''; },
                writeLine(d) { log += d + '\n'; },
                write(d) { log += d; },
            };
            const loader = new ESPLoader({ transport, baudrate: 115200, terminal });

            estat.textContent = 'Connectant… (si triga, mantén premut el botó BOOT de la placa)';
            const xip = await loader.main();

            let mac = '';
            try {
                if (loader.chip && typeof loader.chip.readMac === 'function') {
                    mac = String(await loader.chip.readMac(loader));
                }
            } catch (_) { /* es prova amb el registre */ }
            if (!MAC_RE.test(mac)) {
                const m = log.match(/MAC:\s*([0-9a-f:]{17})/i);
                mac = m ? m[1] : '';
            }
            const trobada = mac.match(MAC_RE);
            if (!trobada) throw new Error('La placa ha respost però no s\'ha pogut extreure l\'adreça.');

            mostra(trobada[1], xip);
            estat.textContent = '';
        } catch (e) {
            estat.textContent = '';
            if (fase === 'cdn') {
                error('No s\'ha pogut carregar l\'eina de lectura des del CDN. Comprova la connexió a Internet i torna-ho a provar.');
            } else if (e && e.name === 'NotFoundError') {
                error('No has triat cap port. Torna-ho a provar i selecciona el dispositiu de la placa.');
            } else {
                error('Comprova que el cable transmet dades (no només corrent), que la placa és una ESP32 i que no hi ha cap altre programa (monitor sèrie, MakeCode…) fent servir el port. ' +
                    'Si no connecta, mantén premut el botó <strong>BOOT</strong> de la placa mentre prems de nou «Llegeix la MAC». <small>(' + esc(e && e.message ? e.message : e) + ')</small>');
            }
        } finally {
            try { if (transport) await transport.disconnect(); } catch (_) {}
            btn.disabled = false;
        }
    });
})();
