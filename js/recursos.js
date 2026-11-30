/**
 * Recursos didàctics: cinc guies pas a pas, pintades a partir de data/recursos.json.
 *
 * Una guia ("guides") té num, title, description, board (identificador d'una placa
 * de "boards" o null si val per a totes) i "parts": les targetes que es mostren.
 * Una part té title, description, audience (["docent"], ["alumnat"] o totes dues),
 * url (pàgina, #àncora o enllaç extern) i status ("available" o "soon"; sense url
 * es mostra «Aviat»).
 * Una guia pot tenir "docs": [{title, url}], enllaços a documentació externa.
 * El filtre de placa deixa sempre visibles les guies amb board null.
 */
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const AUDIENCE = { docent: 'Docent', alumnat: 'Alumnat' };

let DATA = null;
let selectedBoard = 'all';

function cardHtml(r) {
    const soon = r.status === 'soon' || !r.url;
    const external = /^https?:/.test(r.url || '');
    const badges = (r.audience || []).map(a => `<span class="res-badge res-badge--${esc(a)}">${esc(AUDIENCE[a] || a)}</span>`).join('');
    const inner = `<div class="res-badges">${badges}</div>
        <h4>${esc(r.title)}</h4>
        <p>${esc(r.description)}</p>
        <span class="res-action">${soon ? 'Aviat' : (external ? 'Obre l\'enllaç ↗' : 'Obre →')}</span>`;
    return soon
        ? `<div class="res-card res-card--soon" aria-disabled="true">${inner}</div>`
        : `<a class="res-card" href="${esc(r.url)}"${external ? ' target="_blank" rel="noopener"' : ''}>${inner}</a>`;
}

function docsHtml(docs) {
    if (!docs || !docs.length) return '';
    return `<p class="res-docs"><strong>Documentació externa:</strong> ${docs.map(d =>
        `<a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.title)} ↗</a>`).join(' · ')}</p>`;
}

function render() {
    const box = document.getElementById('recursosFases');
    const boardsById = Object.fromEntries(DATA.boards.map(b => [b.id, b]));
    const html = DATA.guides
        .filter(g => selectedBoard === 'all' || !g.board || g.board === selectedBoard)
        .map(g => `<section class="res-phase" aria-labelledby="guia-${esc(g.id)}-titol">
            <h3 id="guia-${esc(g.id)}-titol"><span class="res-num">${esc(g.num)}</span>${esc(g.title)}</h3>
            <p class="res-phase-desc">${esc(g.description)}</p>
            <div class="res-grid">${g.parts.map(cardHtml).join('')}</div>
            ${docsHtml(g.docs)}
        </section>`).join('');
    box.innerHTML = html || '<p>No hi ha guies per a aquesta placa.</p>';
}

function renderFilter() {
    const box = document.getElementById('recursosFiltre');
    const chips = [{ id: 'all', label: 'Totes' }, ...DATA.boards];
    box.innerHTML = `<span class="res-filter-label" id="filtreEtiqueta">Placa:</span>` + chips.map(c =>
        `<button type="button" class="res-chip${c.id === selectedBoard ? ' is-active' : ''}" data-board="${esc(c.id)}" aria-pressed="${c.id === selectedBoard}">${esc(c.label)}</button>`
    ).join('');
    box.querySelectorAll('.res-chip').forEach(btn => btn.addEventListener('click', () => {
        selectedBoard = btn.dataset.board;
        renderFilter();
        render();
    }));
}

/** Els enllaços #guia-… obren la guia ràpida corresponent (<details>) i hi fan scroll. */
function openGuideFromHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    const el = id && document.getElementById(id);
    if (el && el.tagName === 'DETAILS') {
        el.open = true;
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    const box = document.getElementById('recursosFases');
    try {
        const res = await fetch('data/recursos.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        DATA = await res.json();
        renderFilter();
        render();
    } catch (e) {
        box.innerHTML = '<div class="chart-card"><p>No s\'han pogut carregar els recursos. Les guies ràpides són més avall.</p></div>';
        console.warn('No s\'han pogut carregar els recursos', e);
    }
    window.addEventListener('hashchange', openGuideFromHash);
    openGuideFromHash();
});
