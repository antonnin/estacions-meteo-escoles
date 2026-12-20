/**
 * Capçalera i peu de pàgina compartits per totes les pàgines.
 * Cada pàgina posa <div id="site-header"></div> i <div id="site-footer"></div>
 * i indica la secció activa amb <body data-page="inici|recursos|alta|congressos|contacte">.
 */
const SITE = {
    title: 'Estacions Meteorològiques en Xarxa',
    tagline: 'Projecte mentoria 4.0',
    subtitle: 'Convertim-nos en científics i científiques de dades!',
    nav: [
        { id: 'inici',    label: 'Inici',                 href: 'index.html' },
        { id: 'recursos', label: 'Guies pas a pas',       href: 'recursos.html' },
        { id: 'alta',     label: 'Afegeix la teva placa', href: 'alta.html' },
        { id: 'congressos', label: 'Congressos i pòsters', href: 'congressos.html' },
        { id: 'contacte', label: 'Contacte',              href: 'contacte.html' },
    ],
};

/** Escapa text abans d'inserir-lo amb innerHTML (noms de camp i d'estació venen de fora). */
function escapeHtml(t) {
    return String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function toggleMenu(btn) {
    const nav = document.getElementById('mainNav');
    if (!nav) return;
    const open = nav.classList.toggle('open');
    const button = btn || document.querySelector('.mobile-menu-btn');
    if (button) button.setAttribute('aria-expanded', String(open));
}

(function renderLayout() {
    const page = document.body.dataset.page || '';

    const header = document.getElementById('site-header');
    if (header) {
        header.outerHTML = `
    <header class="header">
        <div class="container">
            <div class="header-content">
                <a href="index.html" class="logo">
                    <div class="logo-icon">🌦️</div>
                    <div class="logo-text">
                        ${SITE.title}
                        <span>${SITE.tagline}</span>
                    </div>
                </a>
                <button type="button" class="mobile-menu-btn" onclick="toggleMenu(this)" aria-label="Menú" aria-controls="mainNav" aria-expanded="false">☰</button>
                <nav class="nav" id="mainNav">
                    ${SITE.nav.map(n => `<a href="${n.href}" class="nav-link${n.id === page ? ' active' : ''}"${n.id === page ? ' aria-current="page"' : ''}>${n.label}</a>`).join('\n                    ')}
                </nav>
            </div>
        </div>
    </header>`;
    }

    const footer = document.getElementById('site-footer');
    if (footer) {
        footer.outerHTML = `
    <footer class="site-footer">
        <div class="footer-logos">
            <img class="footer-logos-financament" src="assets/logos/Logos-4.0.png" alt="Programa finançat pel Ministeri d’Educació, Formació Professional i Esports, amb el suport de la Generalitat de Catalunya">
            <img class="footer-logo-mentories" src="assets/logos/Logo-Mentories-4.0-1.png" alt="Logo Mentories 4.0">
        </div>
        <p>${SITE.title} és un projecte de les Mentories 4.0. </p>
        <p>Programat pels mentors/es <a href="https://github.com/antonnin/">Anton Nin Nin</a> i <a href="https://github.com/Paula-Pacho">Paula Pacho</a>, publicada sota llicència
        <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.ca" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a>.</p>
    </footer>`;
    }
})();
