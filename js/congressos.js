/**
 * Congressos i pòsters: es llegeix de data/congressos.json.
 * Per afegir un pòster: copia el PDF a assets/posters/ i afegeix una entrada a "posters"
 * (pdf, preview opcional, canva opcional). Per afegir un esdeveniment: afegeix-lo a "events"
 * i posa a "posters" els identificadors dels pòsters presentats.
 */
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

document.addEventListener('DOMContentLoaded', async () => {
    const postersBox = document.getElementById('posters');
    const eventsBox = document.getElementById('events');
    try {
        const res = await fetch('data/congressos.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const { posters, events } = await res.json();
        const byId = Object.fromEntries(posters.map(p => [p.id, p]));

        postersBox.innerHTML = `<div class="chart-card" style="margin-bottom:1.5rem;">
            <h3>Pòsters</h3>
            ${posters.map(p => {
                const preview = p.preview
                    ? `<a href="${esc(p.pdf || '#')}" target="_blank" rel="noopener"><img src="${esc(p.preview)}" alt="Vista prèvia del pòster ${esc(p.title)}" loading="lazy" style="width:100%;max-width:220px;border-radius:8px;border:1px solid var(--border-color);"></a>`
                    : '';
                const actions = [
                    p.pdf ? `<a class="btn btn-primary" style="text-decoration:none;display:inline-block;" href="${esc(p.pdf)}" download>📄 Descarrega el PDF${p.format ? ' (' + esc(p.format) + ')' : ''}</a>` : '',
                    p.canva ? `<a class="btn btn-secondary" style="text-decoration:none;display:inline-block;" href="${esc(p.canva)}" target="_blank" rel="noopener">Veure'l en línia</a>` : '',
                ].filter(Boolean).join(' ');
                return `<div style="display:flex;gap:1.25rem;flex-wrap:wrap;align-items:flex-start;margin:1rem 0;">
                    ${preview}
                    <div style="flex:1;min-width:220px;">
                        <h4 style="margin:0 0 .25rem;">${esc(p.title)}</h4>
                        <p style="margin:0 0 .75rem;">${esc(p.description)}</p>
                        ${actions || '<p style="color:var(--text-tertiary);">Pòster disponible aviat.</p>'}
                    </div>
                </div>`;
            }).join('')}
        </div>`;

        eventsBox.innerHTML = `<div class="chart-card">
            <h3>Esdeveniments</h3>
            <ul style="list-style:none;padding:0;margin:0;">
            ${events.map(e => `<li style="padding:1rem 0;border-top:1px solid var(--border-color);">
                <h4 style="margin:0 0 .25rem;">${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.name)}</a>` : esc(e.name)}</h4>
                <p style="margin:0 0 .5rem;color:var(--text-tertiary);">📅 ${esc(e.dateLabel)} · 📍 ${esc(e.place)}</p>
                <p style="margin:0 0 .5rem;">${esc(e.description)}</p>
                ${(e.posters || []).map(id => byId[id]).filter(Boolean).map(p => `<p style="margin:0;"><strong>Hi vam presentar:</strong> ${esc(p.title)}</p>`).join('')}
            </li>`).join('')}
            </ul>
        </div>`;
    } catch (err) {
        postersBox.innerHTML = '';
        eventsBox.innerHTML = '<div class="chart-card"><p>No s\'ha pogut carregar la informació dels congressos.</p></div>';
        console.warn('Error carregant congressos', err);
    }
});
