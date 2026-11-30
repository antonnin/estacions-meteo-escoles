/**
 * Recursos didàctics: es pinten per fases a partir de data/recursos.json.
 *
 * Com afegir un recurs: afegeix una entrada a "resources" amb
 *   phase     identificador d'una fase ("phases")
 *   title, description
 *   audience  ["docent"], ["alumnat"] o totes dues
 *   board     identificador d'una placa ("boards") o null si val per a totes
 *   url       pàgina, PDF, #àncora d'una guia ràpida o enllaç extern
 *   status    "available" o "soon" (sense url: es mostra com a «Aviat»)
 *   note      etiqueta opcional (p. ex. "Guia ràpida")
 * Com afegir una placa: afegeix-la a "boards" i posa-la als recursos que li toquin.
 * El filtre de placa deixa sempre visibles els recursos amb board null.
 */
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const AUDIENCE = { docent: 'Docent', alumnat: 'Alumnat' };

let DATA = null;
let selectedBoard = 'all';

function cardHtml(r, boardsById) {
    const soon = r.status === 'soon' || !r.url;
    const external = /^https?:/.test(r.url || '');
    const badges = [
        ...(r.audience || []).map(a => `<span class="res-badge res-badge--${esc(a)}">${esc(AUDIENCE[a] || a)}</span>`),
        r.board && boardsById[r.board] ? `<span class="res-badge res-badge--board">${esc(boardsById[r.board].label)}</span>` : '',
        r.note ? `<span class="res-badge">${esc(r.note)}</span>` : '',
        external ? '<span class="res-badge">Enllaç extern</span>' : '',
    ].join('');
    const inner = `<div class="res-badges">${badges}</div>
        <h4>${esc(r.title)}</h4>
        <p>${esc(r.description)}</p>
        <span class="res-action">${soon ? 'Aviat' : (external ? 'Obre l\'enllaç ↗' : 'Obre →')}</span>`;
    return soon
        ? `<div class="res-card res-card--soon" aria-disabled="true">${inner}</div>`
        : `<a class="res-card" href="${esc(r.url)}"${external ? ' target="_blank" rel="noopener"' : ''}>${inner}</a>`;
}

function render() {
    const box = document.getElementById('recursosFases');
    const boardsById = Object.fromEntries(DATA.boards.map(b => [b.id, b]));
    const visible = DATA.resources.filter(r => selectedBoard === 'all' || !r.board || r.board === selectedBoard);
    const html = DATA.phases.map(ph => {
        const items = visible.filter(r => r.phase === ph.id);
        if (!items.length) return '';
        return `<section class="res-phase" aria-labelledby="fase-${esc(ph.id)}">
            <h3 id="fase-${esc(ph.id)}">${ph.num ? `<span class="res-num">${esc(ph.num)}</span>` : ''}${esc(ph.title)}</h3>
            <p class="res-phase-desc">${esc(ph.description)}</p>
            <div class="res-grid">${items.map(r => cardHtml(r, boardsById)).join('')}</div>
        </section>`;
    }).join('');
    box.innerHTML = html || '<p>No hi ha recursos per a aquesta placa.</p>';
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
