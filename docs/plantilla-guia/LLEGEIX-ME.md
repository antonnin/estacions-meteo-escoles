# Com afegir una guia pas a pas

Per a la guia del **Connector de STEAMakersBlocks** (enllaç de Microsoft Store per a Windows i enllaç de l'app web PWA per a la resta de sistemes, amb els tutorials de configuració). Serveix igual per a qualsevol altra guia.

## 1. On es desa cada cosa

| Què | On | Nom |
|---|---|---|
| Pàgina de la guia | arrel del projecte | `guia-connector.html` (còpia de `docs/plantilla-guia/plantilla-guia.html`) |
| Captures i imatges | `assets/guies/connector/` | `01-microsoft-store.png`, `02-pwa-instalacio.png`… |
| Targeta al menú de Guies | `data/recursos.json` | fragment de `docs/plantilla-guia/recursos-fragment.json` |

## 2. Passos

1. Copia `plantilla-guia.html` a l'arrel i canvia-li el nom a `guia-connector.html`.
2. Substitueix tot el que surt entre `[[dobles claudàtors]]`: títol, descripció, enllaços i passos. Esborra els blocs d'exemple que no facis servir.
3. Desa les captures a `assets/guies/connector/`, amb un número al davant perquè quedin ordenades. Escriu el mateix nom a l'etiqueta `<img src="assets/guies/connector/01-….png">`.
4. Obre `data/recursos.json`, afegeix el fragment dins de `"guides"` (separat amb una coma) i omple'l.
5. Prova-ho en local (Live Server): `guia-connector.html` i la targeta a `recursos.html`.
6. Fes un commit i envia'l.

## 3. Enllaços de la guia

Posa'ls sempre amb `target="_blank" rel="noopener"`.

- **Microsoft Store (Windows):** `[[ENLLAÇ_MICROSOFT_STORE]]`
- **App web PWA (macOS, Linux, Chromebook…):** `[[ENLLAÇ_PWA]]`
- **Tutorials de configuració:** enllaç al tutorial extern o, millor, passos propis amb captures dins d'un desplegable (`<details class="guia-solucio">`).

## 4. Captures

- Format **PNG** (o JPG per a fotos). Mida màxima d'uns **1400 px d'ample**; si cal, redueix-les abans de pujar-les.
- Nom en minúscules, sense accents ni espais, i amb número: `03-configuracio.png`.
- Retalla només la part útil de la finestra i marca amb **vermell** (requadre o fletxa) el que cal prémer.
- Escriu sempre l'**`alt`** de la imatge: explica què es veu, perquè la guia sigui accessible.
- No hi surtin dades personals, contrasenyes ni claus.

## 5. Estils disponibles

| Per a què | Codi |
|---|---|
| Pas numerat de la guia | `<ol class="guia-passos"><li>…</li></ol>` amb `<h3>` a dins |
| Llista de passos | `<ol class="guia-llista">` |
| Text literal (botons, ports, codi) | `<code>…</code>` |
| Imatge | `<figure class="guia-fig"><img … /></figure>` |
| Avís o error típic (rosa-vermell) | `<div class="guia-caixa guia-caixa--important"><p class="guia-caixa-titol">Important</p><p>…</p></div>` |
| Credencials, claus, contrasenyes (vermell fosc) | `guia-caixa--seguretat`, títol «Seguretat» |
| Què s'aconsegueix (verd) | `guia-caixa--objectiu`, títol «Objectiu» |
| Idea clau (mostassa; paràgraf o llista) | `guia-caixa--concepte`, títol «Concepte clau» o «Conceptes clau» |
| Repte (índigo) | `guia-caixa--repte`, títol «Repte · «Nom»» |
| Posem a prova / treballem amb les dades (blau) | `guia-caixa--practica` |
| Només per al docent (terracota) | `guia-caixa--docent` amb `data-audience="docent"`; el botó «Vista alumnat» l'amaga |
| Contingut «Properament» (gris) | `guia-caixa--pendent` |
| Contingut desplegable (solució, ajuda, extra) | `<details class="guia-solucio"><summary>…</summary>…</details>`; afegeix `data-audience="docent"` si només és per al docent |

Tots els tipus de caixa comparteixen la classe base `guia-caixa` i el títol `guia-caixa-titol`. El títol porta sempre la paraula clau del tipus.

Vegeu exemples complets a `guia-esp32-sensors.html`.

## 6. Seguretat

No publiquis mai contrasenyes, claus d'API de ThingSpeak, credencials MQTT ni contrasenyes de la Wi-Fi.

## 7. Indicació per a Claude o un altre assistent d'IA

> Tens la plantilla `plantilla-guia.html`. Omple-la amb aquest contingut, en català, per a alumnat de secundària: [enganxa aquí els enllaços i els passos]. Mantén les classes CSS tal com són, un `alt` descriptiu a cada imatge i les imatges a `assets/guies/connector/` amb el nom que et dic. No inventis passos ni enllaços: si falta una dada, deixa `[[PENDENT]]`.
