/**
 * Pàgina d'alta d'estacions: perfils de placa, comprovador de canal i formulari.
 */
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Aquesta pàgina no carrega stations.js: helper local per tallar peticions penjades
const timeoutSignal = (ms) => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);

// ---- 1. Camps reconeguts (per nom)
function renderProfiles() {
    const box = document.getElementById('profiles');
    const known = Object.entries(FIELD_TYPES).filter(([k]) => k !== 'generic').map(([, t]) => `<li>${t.icon} ${esc(t.name)} (${esc(t.unit)})</li>`).join('');
    box.innerHTML = `<p style="margin:0 0 0.5rem;">No cal seguir cap ordre: la web llegeix els <strong>noms</strong> que posis als camps de ThingSpeak (fins a 8) i en deduïx la magnitud. Els camps sense nom s'ignoren.</p>
        <details class="guia-solucio"><summary>Magnituds que es reconeixen</summary>
        <ul style="columns:2;margin:0.5rem 0 0 1.2rem;">${known}</ul>
        <p style="margin:0.5rem 0 0;color:var(--gray-500);font-size:0.9rem;">Exemples de noms: <em>Temperatura (ºC)</em>, <em>Humitat (%)</em>, <em>Lluminositat (%)</em>, <em>Pressió (hPa)</em>, <em>Altitud (m)</em>, <em>Vent (km/h)</em>. Un nom no reconegut es mostra igualment amb el teu text, però no es compara amb altres estacions.</p></details>`;
}

// ---- 3. Comprovador de canal
function ageText(date) {
    const min = Math.round((Date.now() - date.getTime()) / 60000);
    if (min < 2) return 'fa un moment';
    if (min < 120) return `fa ${min} minuts`;
    if (min < 2880) return `fa ${Math.round(min / 60)} hores`;
    return `fa ${Math.round(min / 1440)} dies`;
}

async function checkChannel() {
    const out = document.getElementById('chResult');
    const id = document.getElementById('chId').value.trim();
    const key = document.getElementById('chKey').value.trim();
    if (!/^\d+$/.test(id)) { out.innerHTML = '<p>⚠️ El Channel ID són només xifres.</p>'; return; }
    out.innerHTML = '<p>Comprovant…</p>';
    const q = key ? `?api_key=${encodeURIComponent(key)}` : '';
    const lines = [];
    try {
        // feeds.json (results=1) porta l'objecte "channel" amb els noms dels camps i l'última lectura;
        // /channels/ID.json només dona un resum del canal, sense els noms dels camps.
        const infoRes = await fetch(`https://api.thingspeak.com/channels/${id}/feeds.json?results=1${key ? `&api_key=${encodeURIComponent(key)}` : ''}`, { signal: timeoutSignal(10000) });
        if (!infoRes.ok) {
            out.innerHTML = `<p>❌ No es pot llegir el canal (HTTP ${infoRes.status}). Comprova l'ID i que el canal sigui <strong>públic</strong> (o posa la Read API Key).</p>`;
            return;
        }
        const data = await infoRes.json();
        const info = data.channel || {};
        lines.push(`✅ Canal trobat: <strong>${esc(info.name || id)}</strong>`);
        lines.push(key ? '⚠️ Canal privat: la Read API Key quedarà visible a la web. És millor fer el canal públic.' : '✅ Canal públic (no cal cap clau).');

        const fields = [];
        for (let i = 1; i <= 8; i++) if (info[`field${i}`]) fields.push([`field${i}`, info[`field${i}`]]);
        if (!fields.length) lines.push('❌ El canal no té camps amb nom. Posa nom a cada camp (Temperatura, Humitat…).');
        else {
            const items = fields.map(([k, label]) => {
                const t = FIELD_TYPES[detectFieldType(label)];
                const generic = detectFieldType(label) === 'generic';
                return `<li><code>${k}</code> «${esc(label)}» → ${generic ? '📈 valor genèric (no es compara)' : `${t.icon} ${t.name}`}</li>`;
            }).join('');
            lines.push(`Així es mostraran els camps:<ul style="margin:0.25rem 0 0.5rem 1.2rem;">${items}</ul>`);
            if (fields.some(([, l]) => detectFieldType(l) === 'generic')) {
                lines.push('ℹ️ Els camps «no reconeguts» es mostraran amb el nom que has posat, sense icona i sense comparar-se amb altres estacions. Canvia-ne el nom si vols que es reconegui la magnitud.');
            }
        }

        const last = (data.feeds && data.feeds[0]) || null;
        if (!last || !last.created_at) lines.push('⚠️ El canal encara no té dades. Encén la placa i torna a comprovar.');
        else {
            const d = new Date(last.created_at);
            const fresh = Date.now() - d.getTime() < 3600 * 1000;
            lines.push(`${fresh ? '✅' : '⚠️'} Última lectura ${ageText(d)} (${d.toLocaleString('ca-ES')}).`);
            const windKey = fields.find(([, l]) => detectFieldType(l) === 'wind');
            if (windKey && Number(last[windKey[0]]) > 250) {
                lines.push('ℹ️ El vent té valors molt alts: comprova que el programa envia km/h (a la micro:bit, m/s × 3,6).');
            }
        }
    } catch (e) {
        lines.push(`❌ Error de xarxa: ${esc(e.message)}`);
    }
    out.innerHTML = lines.map(l => `<p style="margin:0.35rem 0;">${l}</p>`).join('');
}

// ---- 4. Formulari
function renderForm() {
    const box = document.getElementById('formBox');
    if (CONFIG.api.formUrl) {
        box.innerHTML = `<iframe src="${esc(CONFIG.api.formUrl)}" title="Formulari d'alta d'estació" style="width:100%;height:1200px;border:0;" loading="lazy">Carregant…</iframe>
            <p><a href="${esc(CONFIG.api.formUrl.replace('?embedded=true', ''))}" target="_blank" rel="noopener">Obre el formulari en una pestanya nova</a></p>`;
    } else {
        box.innerHTML = `<p>⚠️ El formulari encara no està configurat. Cal posar la seva URL a <code>CONFIG.api.formUrl</code> (<code>js/config.js</code>); vegeu <code>apps-script/README.md</code>.</p>`;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    renderProfiles();
    renderForm();
    document.getElementById('chCheck').addEventListener('click', checkChannel);
    document.getElementById('chId').addEventListener('keydown', e => { if (e.key === 'Enter') checkChannel(); });
});
