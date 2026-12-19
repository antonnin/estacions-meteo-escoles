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
const esc = (t) =>
  String(t ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const AUDIENCE = { docent: "Docent", alumnat: "Alumnat" };

let DATA = null;
let selectedBoard = "all";

function rowHtml(r) {
  const soon = r.status === "soon" || !r.url;
  const external = /^https?:/.test(r.url || "");
  const badges = (r.audience || [])
    .map(
      (a) =>
        `<span class="res-badge res-badge--${esc(a)}">${esc(AUDIENCE[a] || a)}</span>`,
    )
    .join("");
  const inner = `<span class="res-row-top"><strong>${esc(r.title)}</strong>${badges}</span>
        <span class="res-row-desc">${esc(r.description)}</span>
        <span class="res-action">${soon ? "Properament" : external ? "Obre ↗" : "Obre →"}</span>`;
  return soon
    ? `<div class="res-row res-row--soon" aria-disabled="true">${inner}</div>`
    : `<a class="res-row" href="${esc(r.url)}"${external ? ' target="_blank" rel="noopener"' : ""}>${inner}</a>`;
}

function docsHtml(docs) {
  if (!docs || !docs.length) return "";
  return `<p class="res-docs"><strong>Documentació externa:</strong> ${docs
    .map(
      (d) =>
        `<a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.title)} ↗</a>`,
    )
    .join(" · ")}</p>`;
}

function render() {
  const box = document.getElementById("recursosFases");
  const fases = DATA.fases || [];
  const html = fases
    .map((f) => {
      const guies = DATA.guides.filter(
        (g) =>
          g.fase === f.id &&
          (selectedBoard === "all" || !g.board || g.board === selectedBoard),
      );
      if (!guies.length) return "";
      const blocs = guies
        .map((g) => {
          const mostraTitol = guies.length > 1 || g.title !== f.title;
          return `<div class="res-guide">
                ${mostraTitol ? `<h4 class="res-guide-title">${esc(g.title)}</h4>` : ""}
                ${g.parts.map(rowHtml).join("")}
                ${docsHtml(g.docs)}
            </div>`;
        })
        .join("");
      const nPlaques = guies.filter((g) => g.board).length;
      const ampla = guies.length > 1 && nPlaques > 0;
      const ampla3 = ampla && nPlaques >= 3;
      return `<section class="res-col${ampla ? " res-col--wide" : ""}${ampla3 ? " res-col--wide3" : ""}" aria-labelledby="fase-${f.id}-titol">
            <h3 id="fase-${f.id}-titol"><span class="res-num">${f.id}</span>${esc(f.title)}</h3>
            <div class="res-col-guides">${blocs}</div>
        </section>`;
    })
    .join("");
  box.innerHTML = html
    ? `<div class="res-board${html.includes("res-col--wide3") ? " res-board--6" : ""}">${html}</div>`
    : "<p>No hi ha guies per a aquesta placa.</p>";
}

function renderFilter() {
  const box = document.getElementById("recursosFiltre");
  const chips = [{ id: "all", label: "Totes" }, ...DATA.boards];
  box.innerHTML =
    `<span class="res-filter-label" id="filtreEtiqueta">Placa:</span>` +
    chips
      .map(
        (c) =>
          `<button type="button" class="res-chip${c.id === selectedBoard ? " is-active" : ""}" data-board="${esc(c.id)}" aria-pressed="${c.id === selectedBoard}">${esc(c.label)}</button>`,
      )
      .join("");
  box.querySelectorAll(".res-chip").forEach((btn) =>
    btn.addEventListener("click", () => {
      selectedBoard = btn.dataset.board;
      renderFilter();
      render();
    }),
  );
}

/** Els enllaços #guia-… obren la guia ràpida corresponent (<details>) i hi fan scroll. */
function openGuideFromHash() {
  let id = location.hash.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch (_) {
    // Hash mal format (p. ex. %ZZ): es fa servir el text literal sense llançar URIError
  }
  const el = id && document.getElementById(id);
  if (el && el.tagName === "DETAILS") {
    el.open = true;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  const box = document.getElementById("recursosFases");
  try {
    const res = await fetch("data/recursos.json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    DATA = await res.json();
    renderFilter();
    render();
  } catch (e) {
    box.innerHTML =
      '<div class="chart-card"><p>No s\'han pogut carregar els recursos. Les guies ràpides són més avall.</p></div>';
    console.warn("No s'han pogut carregar els recursos", e);
  }
  window.addEventListener("hashchange", openGuideFromHash);
  openGuideFromHash();
});
