# Backend d'Estacions Meteorològiques en Xarxa (Google Apps Script)

Aquest script converteix un **full de càlcul de Google** en el «cervell» de la xarxa:

| Funció | Com |
|---|---|
| Alta d'estacions | Un **Google Form** escriu a la fulla `estacions`; l'script valida el canal de ThingSpeak i deixa la fila en estat `pendent`. |
| Aprovació | Una persona responsable canvia `estat` a `aprovada` (o fa servir el menú **Estacions en xarxa → Aprovar les files seleccionades**). |
| Històric | Cada hora l'script copia la mitjana horària de cada estació aprovada a una fulla `d_<id>` (1 fila per hora UTC). La mitjana es calcula a partir dels feeds crus de ThingSpeak ignorant valors buits/no numèrics, tant per a canals multipublish com per als que envien un camp per actualització. Es pot graficar directament al full. |
| Contacte | El formulari de `contacte.html` envia el missatge a la fulla `contactes` i, si hi ha `ADMIN_EMAIL`, te'l reenvia per correu (pots respondre directament). |
| Avisos | Cada hora revisa les estacions aprovades i envia **un sol correu per episodi i tipus** si no arriben dades, si hi ha valors dispars o si arriben valors no numèrics (p. ex. `INF`). L'estat dels episodis es desa a la fulla `avisos`. |
| API per a la web | `?action=stations` (registre) i `?action=history` (històric). Mai exposa el correu de contacte. |

La web només **llegeix** d'aquí; les plaques continuen enviant a ThingSpeak (compatible amb micro:bit i ESP32).

## Instal·lació (≈ 15 minuts)

### 1. Crea el formulari i el full
1. Crea un **Google Form** amb aquestes preguntes (el títol ha de **contenir** el text en negreta; la resta és lliure):

   | Pregunta | Tipus | Obligatòria |
   |---|---|---|
   | **Nom de l'estació** | Text curt | Sí |
   | **Centre educatiu** | Text curt | Sí |
   | **Municipi** | Text curt | Sí |
   | **Comarca** | Text curt | No |
   | **Coordenades (latitud, longitud)** (p. ex. 41.3416, 1.6356) | Text curt | Sí |
   | **Web del centre** | Text curt | No |
   | **Tipus de placa** | Llista: `micro:bit amb kit IoT`, `ESP32`, `Personalitzada` | Sí |
   | **Channel ID** de ThingSpeak | Text curt | Sí |
   | **Correu de contacte** | Text curt | Sí |
   | Accepto que les dades siguin públiques i que l'estació no recull dades personals | Casella | Sí |

   > **Nota:** l'aplicació només admet canals **públics** de ThingSpeak (no s'admeten canals privats ni claus de lectura).

2. A la pestanya **Respostes** del formulari, prem **Enllaça amb Fulls de càlcul** i crea un full nou. Aquest és el full de càlcul del projecte.

### 2. Afegeix l'script
1. Al full de càlcul: **Extensions → Apps Script**.
2. Esborra el contingut i enganxa `apps-script/Code.gs`. Desa.
3. Recarrega el full: apareix el menú **Estacions en xarxa**.
4. Executa **Estacions en xarxa → 1. Configuració inicial** i accepta els permisos. Això crea les fulles `estacions`, `contactes` i `avisos`, i els activadors (recollida cada hora i procés del formulari).

### 3. Publica l'API
1. Apps Script → **Desplega → Nova implementació → Aplicació web**.
2. *Executa com*: **Jo**. *Qui hi té accés*: **Qualsevol persona**.
3. Copia la URL (acaba en `/exec`) a `js/config.js` → `CONFIG.api.url`.
4. A **Formulari → Envia → `< >` Incrusta**, copia la URL del formulari i posa-la a `CONFIG.api.formUrl` (afegeix `?embedded=true` si no hi és).

### 4. Prova-ho
- `https://…/exec?action=ping` ha de respondre `{"ok":true,…}`.
- Fes una alta de prova des de `alta.html`, canvia l'estat a `aprovada` i executa **Estacions en xarxa → Recollir dades ara**: apareixerà una fulla `d_<id>` amb dades.

## Fulla `estacions`

`id, name, location, comarca, lat, lng, website, profile, channelId, fields, estat, contacte, dataAlta, ultimaRecollida, notes, placa`

- `estat`: `pendent` → `aprovada` (visible a la web), `rebutjada` o `inactiva`. `error` = canal no validat (mira `notes`).
- `profile`: `estandard` o `personalitzat` (`microbit-iot` i `esp32` són identificadors antics equivalents a `estandard`) (vegeu `js/boards.js`).
- `placa`: etiqueta de la placa (`micro:bit`, `ESP32`, `Personalitzada`…) per mostrar-la a la web i fer estadística.
- `fields`: per a tots els perfils; JSON amb el tipus de cada camp detectat pels noms de ThingSpeak. Es pot editar a mà.
- `contacte` i `notes` **no** surten mai per l'API.

## Avisos per correu

Després de la recollida horària, l'script revisa les estacions **aprovades** i obre com a màxim un episodi de cada tipus. Els avisos només s'envien internament amb `MailApp`; l'API no exposa cap dada nova (ni el correu de contacte).

### Tipus d'avís

- **`sense-dades`**: no hi ha cap lectura nova a ThingSpeak (`feeds/last.json`) des de fa més de **6 hores**. Es pot canviar el llindar amb la propietat d'script `ALERT_NO_DATA_HOURS` (p. ex. `8` o `2,5`). Si la consulta a ThingSpeak falla, es fa servir l'última fila de la fulla `d_<id>`; si no hi ha cap referència, no s'avisa.
- **`valors-dispars`**: l'última fila de `d_<id>` (només si és de les últimes 3 h) té valors fora de rang físic o lluny de la mediana de les últimes 24 h. Sensibilitat estàndard:
  - temperatura: rang `-40..60 °C` i salt de `±8 °C` respecte la mediana;
  - humitat: rang `0..100 %` i salt de `±30 %`;
  - pressió: rang `800..1100 hPa` i salt de `±15 hPa`;
  - vent `>150 km/h`, pluja `>100 mm/h`, llum fora de `0..100`;
  - uv `0..20`, pols `0..2000`, altitud `0..3000 m`, bateria `0..5 V`, senyal `-120..0 dBm`;
  - `generic`: només es comprova si hi ha rang (no es fa salt per mediana).
  - La mediana només es calcula si hi ha **almenys 3 valors previs** dins les 24 h; si no n'hi ha prou, només es mira el rang físic.
- **`no-numerics`**: algun camp dels feeds crus llegits en aquesta hora té un valor present però no numèric (p. ex. `INF` o `NaN`).

### Fulla `avisos`

`id, tipus, actiu, data_inici, data_fi`

- Una fila per `id` + `tipus` (`sense-dades`, `valors-dispars`, `no-numerics`).
- `actiu` és `TRUE` mentre l'episodi continua i passa a `FALSE` (amb `data_fi`) quan la condició es normalitza. En un episodi nou es tornen a omplir `data_inici` i s'esborra `data_fi`.
- Es crea sola quan cal o executant **Configuració inicial**; no cal tocar-la a mà. En eliminar una estació també s'esborren les seves files d'avisos.
- Si l'enviament del correu falla, l'episodi **no** es marca com a actiu i es reintenta la propera hora.

### Destinataris i freqüència

- El correu de contacte de l'estació (`contacte`) és el destinatari principal (`to`).
- Si hi ha la propietat d'script `ADMIN_EMAIL` i és diferent del contacte, s'afegeix com a `cc` (mai duplicat).
- Si el contacte no hi és o no és un correu vàlid, l'avís s'envia només a `ADMIN_EMAIL` si existeix. Si no hi ha cap destinatari vàlid, no s'envia res i es registra a la consola.
- **Un sol correu per episodi i tipus, sense recordatoris.** Si en una mateixa comprovació hi ha diversos tipus nous per a una estació, s'envia **un sol correu** amb tots els problemes i es marquen tots els episodis com a actius. Quan la condició es normalitza, l'episodi es tanca silenciosament i un futur episodi tornarà a avisar.
- El correu és en català, inclou el nom i l'id de l'estació, l'enllaç `https://meteoescoles.cat/estacio.html?id=<id>`, els motius i valors detectats, una recomanació breu (revisar alimentació, Wi-Fi i placa) i com respondre a `ADMIN_EMAIL` si cal.

## Donar de baixa una estació inoperativa

No s'esborra mai la fila. Només cal canviar `estat` a `inactiva` a la fulla `estacions`:

- L'estació **desapareix del mapa i de la llista** de la web (l'API només publica les `aprovada`).
- La recollida horària **deixa d'afegir dades** a la seva fulla `d_<id>`.
- La fulla `d_<id>` **es conserva** amb tot l'històric ja arxivat, però la web ja no el mostra mentre l'estació sigui `inactiva`.
- Per reactivar-la, torna a posar `estat` a `aprovada`. La recollida continuarà des de l'última hora arxivada.

No cal tocar ni redesplegar l'script. Abans de donar-la de baixa, comprova que l'avaria no és temporal (p. ex. vacances escolars o una pila gastada).

## Eliminar estacions de test

Per esborrar del tot una estació (p. ex. una alta de prova): a la fulla `estacions`, selecciona-ne la fila i tria **Estacions en xarxa → Eliminar l'estació seleccionada**.

- Demana confirmació i esborra la fila, la fulla `d_<id>` (l'històric) i les files d'avisos de l'estació a `avisos`.
- Només funciona amb estacions que **no** són `aprovada`. Si és en servei, passa-la primer a `inactiva`.
- Admet una sola fila cada cop.
- Queda pendent, a mà, la resposta original a la fulla del formulari (conté el correu de contacte).
- Cal tornar a copiar `Code.gs` a Apps Script i redesplegar com a nova versió perquè el menú nou aparegui.

## Dades i límits

- Una fulla per estació amb la mitjana horària: unes 8.800 files/any (el límit d'un full és de 10 milions de cel·les).
- La mitjana horària es calcula amb els feeds crus de ThingSpeak (no s'usa `average=60`, que divideix entre totes les entrades incloses les buides): per a cada camp es fa la mitjana només dels valors numèrics presents a l'hora, ignorant buits, nuls, `NaN` i `INF`; si un camp no té cap valor numèric, la cel·la queda buida. Sempre es desa **1 fila per hora** (hora UTC) i l'última hora parcial es refà a cada recollida amb l'upsert atòmic.
- `ARCHIVE_FROM` (Propietats de l'script) fixa des de quan s'arxiva en donar d'alta una estació (per defecte `2025-01-01`).
- `ADMIN_EMAIL` (Propietats de l'script, opcional): rep un correu a cada alta i a cada missatge de contacte, i és el destinatari alternatiu (o `cc`) dels avisos d'estacions.
- `ALERT_NO_DATA_HOURS` (Propietats de l'script, opcional): hores sense dades abans d'avisar (per defecte `6`).
- Formulari de contacte: màxim 5 missatges per hora i per correu; el motiu es valida contra les opcions del formulari (`Altres` si no coincideix) i es netegen els salts de línia.
- L'script s'atura als 4,5 min i continua l'hora següent; amb centenars d'estacions caldria partir-lo.
- Si canvies el codi i fas servir el formulari de contacte, **redesplega** com a nova versió (la URL no canvia).
- Cap clau d'**escriptura** passa mai per aquí. L'aplicació només admet canals públics i no demana cap clau de lectura.

## Mantenir-lo
- Si canvies `Code.gs`, **Desplega → Gestiona implementacions → Edita → Nova versió** (la URL no canvia).
- Fes còpia del full de càlcul de tant en tant (**Fitxer → Fes una còpia**): és l'únic arxiu de l'històric.
