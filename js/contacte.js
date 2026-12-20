/**
 * Formulari de contacte: envia el missatge a l'Apps Script (fulla "contactes").
 * Fa un POST "no-cors" (la resposta d'Apps Script no es pot llegir des d'un altre domini),
 * així que només podem saber si l'enviament s'ha pogut fer, no si s'ha desat;
 * per això el missatge d'èxit ho adverteix i demana tornar-ho a provar si no hi ha resposta.
 */
// Helper local per tallar peticions penjades (aquesta pàgina no carrega stations.js)
const timeoutSignal = (ms) => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);

document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('contactForm');
    const status = document.getElementById('cStatus');
    const send = document.getElementById('cSend');
    const say = (msg, ok) => { status.textContent = msg; status.style.color = ok ? '#15803d' : '#b91c1c'; };

    if (!CONFIG.api.url) {
        say('El formulari encara no està configurat (cal CONFIG.api.url a js/config.js).', false);
        send.disabled = true;
        return;
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
            action: 'contact',
            name: document.getElementById('cName').value.trim(),
            email: document.getElementById('cEmail').value.trim(),
            topic: document.getElementById('cTopic').value,
            message: document.getElementById('cMessage').value.trim(),
            website: document.getElementById('cWebsite').value,   // parany per a robots
        };
        if (!payload.name || !payload.message || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(payload.email)) {
            say('Omple el nom, un correu vàlid i el missatge.', false);
            return;
        }
        if (!document.getElementById('cConsent').checked) {
            say('Cal que acceptis l\'ús de les dades per poder respondre.', false);
            return;
        }
        send.disabled = true;
        say('Enviant…', true);
        try {
            await fetch(CONFIG.api.url, {
                method: 'POST',
                mode: 'no-cors',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify(payload),
                signal: timeoutSignal(15000),
            });
            form.reset();
            say('✅ Missatge enviat. El navegador no pot confirmar la resposta del servidor; si no reps resposta en uns dies, torna-ho a provar.', true);
        } catch (err) {
            say('No s\'ha pogut enviar el missatge. Torna-ho a provar més tard.', false);
        } finally {
            send.disabled = false;
        }
    });
});
