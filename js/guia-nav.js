/**
 * Navegació de les guies pas a pas:
 *  1. Índex lateral (generat a partir dels <h3> de cada guia, amb el pas actual ressaltat).
 *  2. Botó flotant "Guies pas a pas" per tornar al menú des de qualsevol subapartat.
 * Només cal incloure <script src="js/guia-nav.js"></script> després de layout.js.
 */
(function () {
    /* ---------- Botó "Guies pas a pas" ---------- */
    if (!document.querySelector('.guia-boto-guies')) {
        const b = document.createElement('a');
        b.className = 'guia-boto-guies';
        b.href = 'recursos.html';
        b.textContent = '← Guies pas a pas';
        document.body.appendChild(b);
    }

    const container = document.querySelector('.guia-migas')?.parentElement;
    if (!container) return;

    /* ---------- 1. Índex lateral ---------- */
    const passos = Array.from(document.querySelectorAll('.guia-passos > li'));
    const items = passos
        .map((li, i) => {
            const h = li.querySelector('h3');
            if (!h) return null;
            if (!li.id) li.id = 'pas-' + (i + 1);
            return { id: li.id, text: h.textContent.trim(), el: li };
        })
        .filter(Boolean);

    if (items.length > 2) {
        const nav = document.createElement('nav');
        nav.className = 'guia-index';
        nav.setAttribute('aria-label', 'Índex de la guia');
        nav.innerHTML =
            '<details><summary>Índex de la guia</summary><ol>' +
            items.map((it) => `<li><a href="#${it.id}">${it.text}</a></li>`).join('') +
            '</ol></details>';
        const llista = container.querySelector('.guia-passos');
        container.insertBefore(nav, llista);

        const details = nav.querySelector('details');
        const wide = window.matchMedia('(min-width: 1360px)');
        const syncOpen = () => { details.open = wide.matches; };
        syncOpen();
        wide.addEventListener('change', syncOpen);

        // Al tocar un enllaç en pantalla estreta, plega l'índex.
        nav.addEventListener('click', (e) => {
            if (e.target.closest('a') && !wide.matches) details.open = false;
        });

        // Ressalta el pas que es veu mentre es fa scroll.
        const links = new Map(items.map((it) => [it.id, nav.querySelector(`a[href="#${it.id}"]`)]));
        const marca = (id) => {
            links.forEach((a, k) => a.classList.toggle('actiu', k === id));
        };
        if ('IntersectionObserver' in window) {
            const visibles = new Set();
            const obs = new IntersectionObserver(
                (entrades) => {
                    entrades.forEach((en) => {
                        en.isIntersecting ? visibles.add(en.target.id) : visibles.delete(en.target.id);
                    });
                    const primer = items.find((it) => visibles.has(it.id));
                    if (primer) marca(primer.id);
                },
                { rootMargin: '-15% 0px -60% 0px' }
            );
            items.forEach((it) => obs.observe(it.el));
        }
    }

})();
