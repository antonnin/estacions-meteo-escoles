# 🌤️ Estacions Meteorològiques en Xarxa

**Convertim-nos en científics i científiques de dades!**

Web de [meteoescoles.cat](https://meteoescoles.cat) on es veuen en **temps real** les dades de les estacions meteorològiques que construeixen centres educatius de Catalunya amb micro:bit, ESP32 i altres plaques. Qualsevol centre pot **donar d'alta la seva estació** directament des de la web. Projecte de les Mentories 4.0.

- 🗺️ **Mapa de Catalunya** amb la magnitud que triïs: temperatura, humitat, llum, pressió, vent, pluja i pols.
- 📈 **Fitxa de cada estació** amb gràfiques, rangs de dates i exportació a CSV.
- ➕ **Alta d'estacions** sense intermediaris: comprovador de canal i formulari.
- 🗄️ **Històric** de totes les estacions desat en un full de càlcul de Google.
- 🔌 **Compatible amb qualsevol placa** que enviï les dades a [ThingSpeak](https://thingspeak.com/).

## Vull participar amb la meva placa

1. Munta la placa i programa-la perquè enviï dades a un canal públic de ThingSpeak (guies a [Recursos didàctics](https://meteoescoles.cat/recursos.html)).
2. Obre [Afegeix la teva placa](https://meteoescoles.cat/alta.html), tria el tipus de placa i comprova el canal.
3. Omple el formulari. Una persona responsable l'aprova i l'estació apareix al mapa.

Per a dubtes, escriu-nos des de [Contacte](https://meteoescoles.cat/contacte.html).

---

# Apartat tècnic

Aquesta part és per a qui manté la web o la vol duplicar per a una altra xarxa.

## Com funciona

```
Placa (micro:bit / ESP32 / …) ──► ThingSpeak ──► Web (temps real, directe des del navegador)
                                      │
                       Apps Script (cada hora, mitjana horària)
                                      ▼
                         Full de càlcul de Google ──► Web (històric)  +  gràfics propis
                                      ▲
         Google Form (alta) ──► fulla «estacions» ──► aprovació ──► mapa
```

- **Temps real** (fins a 36 h): el navegador llegeix ThingSpeak.
- **Històric** (rangs més llargs): el navegador llegeix el full de càlcul via Apps Script i completa l'últim tram amb ThingSpeak. Si l'Apps Script no respon, usa ThingSpeak amb mitjanes.
- **Sense backend propi**: web estàtica (HTML, CSS i JavaScript, desplegada a GitHub Pages) + Google (Form, Fulls de càlcul i Apps Script).

## Estructura

```
index.html              Portada: mapa + llistat únic d'estacions
estacio.html            Pàgina única d'estació (?id=<id>)
alta.html               Alta d'estacions: perfils, comprovador de canal i formulari
recursos.html           Recursos didàctics: alta, muntatge de la placa i connexió a ThingSpeak
congressos.html         Congressos i pòsters (dades a data/congressos.json)
contacte.html           Formulari de contacte (arriba a la fulla «contactes» del full de càlcul)
CNAME                   Domini personalitzat de GitHub Pages (meteoescoles.cat)
js/layout.js            Capçalera, menú i peu de pàgina compartits (s'edita en un sol lloc)
js/config.js            Paràmetres globals (URL de l'API, ThingSpeak, mitjanes, gràfiques)
js/boards.js            Tipus de magnitud i perfils de placa (capa de compatibilitat)
js/stations.js          Registre d'estacions (API → còpia local → data/stations.json)
js/thingspeak-service.js  Lectura de ThingSpeak (paginació, mitjanes, escales)
js/history-service.js   Lectura de l'històric (Apps Script)
js/data-source.js       Decideix temps real o històric segons el rang
js/dashboard.js, charts.js, catalonia-map.js, alta.js, congressos.js, demo-data.js, data-storage.js
apps-script/            Backend de Google: Code.gs, CrearFormulari.gs i guia d'instal·lació
data/stations.json      Estacions locals (mode local; buit per defecte)
data/recursos.json      Llista de recursos addicionals de la pàgina de recursos
data/congressos.json    Pòsters i esdeveniments de la pàgina «Congressos i pòsters»
data/catalunya-map.svg  Mapa base
assets/posters/         PDF i imatges dels pòsters
assets/logos/           Logos del peu de pàgina
tools/mapa/             Eines per generar el mapa (no es fan servir en execució)
```

## Posada en marxa

### 1. Web (GitHub Pages)
1. Puja aquest repositori a GitHub.
2. **Settings → Pages → Branch: `main`, carpeta `/ (root)`**.
3. La web de producció és a **https://meteoescoles.cat**: el fitxer `CNAME` fixa el domini i cal tenir marcat **Enforce HTTPS** a *Settings → Pages*. Si es copia el projecte, la web queda a `https://<usuari>.github.io/<repositori>/`.

Sense res més, funciona en **mode local**: llegeix `data/stations.json` i ThingSpeak, sense històric ni altes.

### 2. Backend de Google (altes + històric)
Segueix [`apps-script/README.md`](apps-script/README.md) (≈ 15 min). El formulari es pot crear sol executant `apps-script/CrearFormulari.gs`. Al final enganxes dues URL a `js/config.js`:

```javascript
api: {
    url: 'https://script.google.com/macros/s/…/exec',   // aplicació web d'Apps Script
    formUrl: 'https://docs.google.com/forms/d/e/…/viewform?embedded=true',
},
```

### 3. Desenvolupament local
```bash
npm run serve        # http://localhost:8000
npm run check        # comprova la sintaxi dels JS
```
Afegeix `?demo=true` a qualsevol URL per veure dades simulades (no cal cap canal).

## Duplicar el projecte per a una altra xarxa

1. Còpia o *fork* del repositori (la llicència [CC BY-NC-SA 4.0](#llicència-i-crèdits) ho permet, reconeixent l'autoria i compartint-ho amb la mateixa llicència).
2. Crea el teu propi backend de Google (formulari, full i Apps Script) i enganxa'n les URL a `js/config.js`.
3. Canvia el nom, el subtítol i el peu a `js/layout.js` i el domini al fitxer `CNAME` (o treu-lo).
4. Esborra els pòsters i esdeveniments de `data/congressos.json` i els recursos que no et serveixin a `data/recursos.json`.
5. Deixa `data/stations.json` buit: el registre d'estacions és el full de càlcul.

## Perfils de placa

| Perfil | Camps | Notes |
|---|---|---|
| `estandard` | field1–8: temperatura, humitat, llum (%), pressió, vent (km/h), pluja, pols, senyal Wi-Fi | Mateix mapa per a micro:bit, ESP32 i la resta de plaques. Un canal de ThingSpeak admet fins a 8 camps; els que no s'usen es deixen buits. |
| `microbit-iot`, `esp32` | = `estandard` | Identificadors antics, mantinguts perquè les estacions ja registrades continuïn funcionant. |
| `personalitzat` | Es dedueixen dels **noms** dels camps de ThingSpeak | P. ex. «Temperatura», «Humitat», «Pluja». |

**Afegir un perfil nou** (Arduino, Pico W…): afegeix-lo a `PROFILES` a `js/boards.js` (i al desplegable del formulari). Una magnitud nova va a `FIELD_TYPES`.

## Administració (aprovar i mantenir)

- Les altes arriben a la fulla **`estacions`** del full de càlcul amb estat `pendent`. Per publicar-les: canvia `estat` a `aprovada` o fes servir el menú **Estacions en xarxa → Aprovar les files seleccionades**.
- Per donar-ne de baixa: posa `rebutjada` (les dades arxivades es conserven).
- Les fulles `d_<id>` contenen l'històric (mitjana horària) i es poden graficar directament amb Fulls de càlcul.
- El correu de contacte **no** surt mai per l'API.
- Fes una còpia del full de càlcul de tant en tant: és l'únic arxiu de l'històric.

## Editar el contingut

- **Menú, títol, subtítol i peu de pàgina:** `js/layout.js` (un sol lloc per a totes les pàgines).
- **Afegir un recurs didàctic** (enllaç, PDF, vídeo): una entrada nova a `data/recursos.json`. Les guies de la pàgina de recursos són a `recursos.html`.
- **Afegir un pòster o un esdeveniment:** copia el PDF a `assets/posters/` i afegeix-lo a `data/congressos.json` (camps `pdf`, `preview` i, opcionalment, `canva`).

## Privadesa i seguretat

- Les estacions **no recullen dades personals**.
- Recomanat: canals de ThingSpeak **públics**; així no cal publicar cap clau. Les claus de **lectura** d'un canal privat són visibles per a qualsevol visitant. Les claus d'**escriptura** no han de passar mai per la web ni per aquest repositori.
- No pugis a git cap fitxer amb credencials de les plaques (`secrets.h`, `secrets.py`: ja són a `.gitignore`).

## Mode local i demo

`data/stations.json` està buit a propòsit. Per desenvolupar sense backend, hi pots afegir estacions amb el mateix format que l'API (`id, name, location, lat, lng, profile, channelId…`). Amb `?demo=true` i sense estacions, la web crea dues estacions de prova.

## Documentació relacionada

- [`apps-script/README.md`](apps-script/README.md): instal·lació del backend de Google.

## Llicència i crèdits

Autoria compartida d'**Anton Nin Nin** i **Paula Pacho**, publicada sota llicència [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.ca): pots copiar-la i adaptar-la reconeixent-ne l'autoria, sense ús comercial i compartint les obres derivades amb la mateixa llicència. El text és al fitxer [`LICENSE`](LICENSE).

Fet amb ❤️ per al Projecte mentoria 4.0 a Catalunya. Gràcies a l'alumnat i al professorat participant, a [micro:bit](https://microbit.org/), [ThingSpeak](https://thingspeak.com/) i [Chart.js](https://www.chartjs.org/).
