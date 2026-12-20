/**
 * ============================================================
 * METEO:BIT — BACKEND (Google Apps Script, vinculat al full de càlcul)
 * ============================================================
 *
 * Què fa:
 *  1. Rep les altes d'estacions del Google Form i les valida contra ThingSpeak
 *     (fulla "estacions", estat "pendent" fins que una persona les aprova).
 *  2. Cada hora copia al full de càlcul la MITJANA HORÀRIA de cada estació
 *     aprovada (una fulla "d_<id>" per estació) → històric independent de ThingSpeak.
 *  3. Rep els missatges del formulari de contacte de la web (POST → fulla "contactes").
 *  4. Avisa per correu (només les estacions aprovades) si no arriben dades, si els valors
 *     són dispars respecte a l'històric o si arriben valors no numèrics (fulla "avisos").
 *  5. Serveix a la web (aplicació web, GET):
 *       ?action=stations                       → registre d'estacions aprovades
 *       ?action=history&id=X&from=ISO&to=ISO   → històric d'una estació
 *
 * Instal·lació: vegeu apps-script/README.md
 */

// ---------- Constants ----------
var SHEET_STATIONS = 'estacions';
var SHEET_CONTACTS = 'contactes';
var SHEET_ALERTS = 'avisos';
var DATA_PREFIX = 'd_';
var ID_RE = /^[a-z0-9-]{1,60}$/;
var ALERT_COLS = ['id', 'tipus', 'actiu', 'data_inici', 'data_fi'];
var STATION_COLS = ['id', 'name', 'location', 'comarca', 'lat', 'lng', 'website', 'profile',
  'channelId', 'fields', 'estat', 'contacte', 'dataAlta', 'ultimaRecollida', 'notes', 'placa'];
var DATA_COLS = ['created_at', 'field1', 'field2', 'field3', 'field4', 'field5', 'field6', 'field7', 'field8'];
var TS_BASE = 'https://api.thingspeak.com';
var MAX_HISTORY_ROWS = 20000;
var RUN_BUDGET_MS = 4.5 * 60 * 1000; // l'script té 6 min; parem abans i continuem la propera hora
var STATUS = { PENDING: 'pendent', APPROVED: 'aprovada', REJECTED: 'rebutjada', INACTIVE: 'inactiva', ERROR: 'error' };
// Opcions exactes del select #cTopic de contacte.html (qualsevol altre valor es desa com a 'Altres')
var CONTACT_TOPICS = [
  'Dubte sobre l\'alta d\'una estació',
  'Problema tècnic amb una estació',
  'Proposta de col·laboració',
  'Altres'
];
var CONTACT_MAX_PER_HOUR = 5; // màxim de missatges per hora i per correu

// ============================================================
// INSTAL·LACIÓ I MENÚ
// ============================================================

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Estacions en xarxa')
    .addItem('1. Configuració inicial', 'setup')
    .addItem('Aprovar les files seleccionades', 'approveSelected')
    .addItem('Eliminar l\'estació seleccionada', 'deleteSelected')
    .addItem('Recollir dades ara', 'collectAll')
    .addItem('Buidar la memòria cau del web', 'clearCache_')
    .addToUi();
}

/** Crea les fulles i els activadors. Es pot executar més d'un cop sense efectes dolents. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_STATIONS) || ss.insertSheet(SHEET_STATIONS);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, STATION_COLS.length).setValues([STATION_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }

  var cs = ss.getSheetByName(SHEET_CONTACTS) || ss.insertSheet(SHEET_CONTACTS);
  if (cs.getLastRow() === 0) {
    cs.getRange(1, 1, 1, 6).setValues([['data', 'nom', 'correu', 'motiu', 'missatge', 'estat']]).setFontWeight('bold');
    cs.setFrozenRows(1);
  }

  alertsSheet_(); // fulla d'estat dels avisos per correu (id + tipus)

  // Activadors: recollida horària + procés del formulari
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var fn = t.getHandlerFunction();
    if (fn === 'collectAll' || fn === 'onFormSubmit') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('collectAll').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('onFormSubmit').forSpreadsheet(ss).onFormSubmit().create();

  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ARCHIVE_FROM')) props.setProperty('ARCHIVE_FROM', '2025-01-01T00:00:00Z');
  SpreadsheetApp.getUi().alert('Configuració feta.\n\nSegüents passos: desplega com a aplicació web (vegeu README) i,\nopcionalment, defineix la propietat ADMIN_EMAIL per rebre avisos d\'altes i d\'estacions.');
}

/** Marca com a aprovades les files seleccionades de la fulla "estacions" */
function approveSelected() {
  var sh = SpreadsheetApp.getActiveSheet();
  if (sh.getName() !== SHEET_STATIONS) {
    SpreadsheetApp.getUi().alert('Selecciona files de la fulla "' + SHEET_STATIONS + '".');
    return;
  }
  var col = STATION_COLS.indexOf('estat') + 1;
  var range = sh.getActiveRange();
  var first = Math.max(range.getRow(), 2);
  var last = range.getLastRow();
  for (var r = first; r <= last; r++) sh.getRange(r, col).setValue(STATUS.APPROVED);
  clearCache_();
}

/**
 * Elimina del tot UNA estació: la fila de "estacions" i la seva fulla "d_<id>" (històric).
 * Només si NO està aprovada (pendent, rebutjada, error o inactiva): una estació en servei
 * s'ha de passar primer a "inactiva". Demana confirmació.
 */
function deleteSelected() {
  var ui = SpreadsheetApp.getUi();
  var sh = SpreadsheetApp.getActiveSheet();
  if (sh.getName() !== SHEET_STATIONS) {
    ui.alert('Selecciona una fila de la fulla "' + SHEET_STATIONS + '".');
    return;
  }
  var range = sh.getActiveRange();
  if (range.getNumRows() !== 1 || range.getRow() < 2) {
    ui.alert('Selecciona exactament una fila d\'estació (no la capçalera).');
    return;
  }
  var row = range.getRow();
  var vals = sh.getRange(row, 1, 1, STATION_COLS.length).getValues()[0];
  var id = String(vals[STATION_COLS.indexOf('id')]);
  var name = String(vals[STATION_COLS.indexOf('name')]);
  var estat = String(vals[STATION_COLS.indexOf('estat')]);
  if (!id) {
    ui.alert('La fila seleccionada no té identificador.');
    return;
  }
  if (estat === STATUS.APPROVED) {
    ui.alert('L\'estació "' + name + '" està aprovada (en servei).\n\nCanvia-li primer l\'estat a "inactiva" si realment vols eliminar-la.');
    return;
  }
  var dataSh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(DATA_PREFIX + id);
  var msg = 'Eliminar l\'estació "' + name + '" (' + id + ', estat: ' + estat + ')?\n\n' +
    '- S\'esborrarà la fila de "' + SHEET_STATIONS + '".\n' +
    (dataSh ? '- S\'esborrarà la fulla "' + DATA_PREFIX + id + '" amb tot el seu històric.\n' : '') +
    '\nAquesta acció no es pot desfer des de l\'script.';
  if (ui.alert('Eliminar estació', msg, ui.ButtonSet.YES_NO) !== ui.Button.YES) return;

  if (dataSh) SpreadsheetApp.getActiveSpreadsheet().deleteSheet(dataSh);
  deleteStationAlerts_(id);
  sh.deleteRow(row);
  clearCache_();
  ui.alert('Estació eliminada.\n\nSi vols, esborra també la seva resposta a la fulla del formulari (conté el correu de contacte).');
}

function clearCache_() {
  CacheService.getScriptCache().remove('stations');
}

// ============================================================
// 1. ALTA D'ESTACIONS (Google Form → fulla "estacions")
// ============================================================

/** Busca en les respostes la primera pregunta que contingui algun dels textos (sense accents/majúscules) */
function pick_(namedValues, needles) {
  // Les paraules clau es proven per ordre (de la més específica a la més general) i, per a cadascuna,
  // totes les preguntes. Així "nom de l'estació" guanya a "nom" (que també apareix, p. ex., a
  // "Nom del centre" o "Municipi").
  for (var i = 0; i < needles.length; i++) {
    var needle = norm_(needles[i]);
    for (var key in namedValues) {
      if (norm_(key).indexOf(needle) !== -1) {
        var v = namedValues[key];
        var text = String(Array.isArray(v) ? v[0] : v).trim();
        if (text) return text;
      }
    }
  }
  return '';
}

function norm_(t) {
  return String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function slug_(t) {
  return norm_(t).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').substring(0, 40);
}

function profileFromLabel_(label) {
  var l = norm_(label);
  if (l.indexOf('personalitz') !== -1) return 'personalitzat';
  // micro:bit, ESP32 i qualsevol placa que segueixi el mapa estàndard de camps
  return 'estandard';
}

/** Etiqueta curta de la placa, per mostrar-la a la web i fer estadística */
function boardFromLabel_(label) {
  var l = norm_(label);
  if (!l) return '';
  if (l.indexOf('micro') !== -1) return 'micro:bit';
  if (l.indexOf('esp32') !== -1) return 'ESP32';
  if (l.indexOf('personalitz') !== -1) return 'Personalitzada';
  return String(label).trim().substring(0, 30);
}

/** Mateixes regles que detectFieldType a js/boards.js */
function detectType_(name) {
  var n = norm_(name);
  var rules = [
    ['temperature', /\btemp(\b|erat)|celsius|degree/],
    ['humidity', /humit|humid|humedad/],
    ['pressure', /pressi|presion|pressure|hpa|baro/],
    ['altitude', /altitud|altitude|altura|elevaci/],
    ['wind', /vent\b|vento|viento|wind|anemo/],
    ['rain', /pluj|pluv|lluvia|rain|precip/],
    ['uv', /\buv\b|ultraviol/],
    ['battery', /bateri|battery|volt/],
    ['light', /llum|lumin|light|lux|solar|irradi/],
    ['dust', /pols|polvo|dust|pm ?2|pm ?10|particul/],
    ['signal', /senyal|signal|rssi|wifi|wi-fi/]
  ];
  for (var i = 0; i < rules.length; i++) if (rules[i][1].test(n)) return rules[i][0];
  return 'generic';
}

function tsUrl_(path, extra) {
  return TS_BASE + path + (extra ? '?' + extra : '');
}

/** Activador del formulari: valida el canal i afegeix la fila "pendent" */
function onFormSubmit(e) {
  var nv = e.namedValues;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_STATIONS);
  var existing = sh.getLastRow() > 1
    ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (r) { return r[0]; }) : [];

  var name = pick_(nv, ['nom de l\'estacio', 'nom estacio', 'nom']);
  // Base de l'id: màxim 36 caràcters (deixa lloc al sufix -2, -3…) i mínim 2
  var base = slug_(name).substring(0, 36).replace(/-+$/, '');
  if (base.length < 2) base = base ? 'estacio-' + base : 'estacio';
  var id = base, n = 2;
  while (existing.indexOf(id) !== -1) id = base + '-' + (n++);
  var idValid = ID_RE.test(id);

  var channelId = pick_(nv, ['channel id', 'id del canal']).replace(/\D/g, '');
  var placaLabel = pick_(nv, ['tipus de placa', 'placa']);
  var profile = profileFromLabel_(placaLabel);
  var placa = boardFromLabel_(placaLabel);
  var estat = STATUS.PENDING, notes = '', fields = '';

  // Validació contra ThingSpeak
  try {
    var res = UrlFetchApp.fetch(tsUrl_('/channels/' + channelId + '/feeds.json', 'results=1'), { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) {
      estat = 'error';
      notes = addNote_(notes, 'Canal no accessible (HTTP ' + res.getResponseCode() + '). Comprova l\'ID i que sigui públic.');
    } else {
      var info = JSON.parse(res.getContentText()).channel || {}; // feeds.json porta els noms dels camps a 'channel'
      // Sempre es desen els camps pel nom que tenen a ThingSpeak (sense mapa fix per posició)
      var spec = {};
      for (var i = 1; i <= 8; i++) {
        var label = info['field' + i];
        if (!label) continue;
        var type = detectType_(label);
        var own = String(label).replace(/\s*[\(\[].*[\)\]]\s*$/, '').trim() || label;
        var um = /[\(\[]\s*([^\)\]]+?)\s*[\)\]]\s*$/.exec(String(label));
        var def = { type: type, name: own };
        if (type === 'generic' && um) def.unit = um[1];
        spec['field' + i] = def;
      }
      if (Object.keys(spec).length) {
        fields = JSON.stringify(spec);
      } else {
        estat = STATUS.ERROR;
        notes = addNote_(notes, 'El canal no té camps amb nom: posa nom a cada camp a ThingSpeak.');
      }
    }
  } catch (err) {
    estat = 'error';
    notes = addNote_(notes, 'No s\'ha pogut validar el canal: ' + err);
  }

  var coords = parseCoords_(pick_(nv, ['coordenades', 'latitud']), pick_(nv, ['longitud']));
  var validCoords = typeof coords.lat === 'number' && isFinite(coords.lat) &&
    typeof coords.lng === 'number' && isFinite(coords.lng) &&
    coords.lat >= 40.5 && coords.lat <= 42.9 && coords.lng >= 0.1 && coords.lng <= 3.4;
  if (!validCoords) {
    estat = STATUS.ERROR;
    notes = addNote_(notes, 'Coordenades no vàlides: cal "latitud, longitud" dins de Catalunya (p. ex. 41.3416, 1.6356).');
    coords = { lat: '', lng: '' };
  }
  if (!idValid) {
    estat = STATUS.ERROR;
    notes = addNote_(notes, 'Identificador no vàlid: «' + id + '». Cal revisar el nom de l\'estació.');
  }

  var row = {
    id: id, name: name, location: pick_(nv, ['municipi', 'localitat']), comarca: pick_(nv, ['comarca']),
    lat: coords.lat, lng: coords.lng,
    website: pick_(nv, ['web']), profile: profile, channelId: channelId,
    fields: fields, estat: estat, contacte: pick_(nv, ['correu', 'contacte', 'email']),
    dataAlta: new Date(), ultimaRecollida: '', notes: notes, placa: placa
  };
  sh.appendRow(STATION_COLS.map(function (c) { return safe_(row[c]); }));

  var admin = PropertiesService.getScriptProperties().getProperty('ADMIN_EMAIL');
  if (admin) {
    MailApp.sendEmail(admin, 'Estacions en xarxa — nova estació: ' + name,
      'Estat: ' + estat + '\nId: ' + id + '\nCanal: ' + channelId + '\n' + notes +
      '\n\nObre el full i canvia "estat" a "aprovada" per publicar-la:\n' + ss.getUrl());
  }
  clearCache_();
}

/** Evita que un text que comença per = + - @ s'interpreti com a fórmula al full (injecció de fórmules) */
function safe_(v) {
  return (typeof v === 'string' && /^[=+\-@]/.test(v)) ? "'" + v : v;
}

/** Concatena una nota a les existents sense sobreescriure-les */
function addNote_(notes, text) {
  return notes ? notes + ' ' + text : text;
}

/** Accepta "41.3416, 1.6356" (còpia directa de Google Maps) o, per compatibilitat, latitud i longitud separades */
function parseCoords_(first, second) {
  var nums = String(first).match(/-?\d+(?:[.,]\d+)?/g) || [];
  if (nums.length >= 2) {
    return {
      lat: parseFloat(nums[0].replace(',', '.')),
      lng: parseFloat(nums[1].replace(',', '.'))
    };
  }
  return { lat: toNumber_(first), lng: toNumber_(second) };
}

function toNumber_(t) {
  var v = parseFloat(String(t).replace(',', '.'));
  return isNaN(v) ? '' : v;
}

// ============================================================
// 2. ARXIU HORARI AL FULL DE CÀLCUL
// ============================================================

function readStations_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_STATIONS);
  if (!sh || sh.getLastRow() < 2) return [];
  var values = sh.getRange(2, 1, sh.getLastRow() - 1, STATION_COLS.length).getValues();
  return values.map(function (r, i) {
    var o = { _row: i + 2 };
    STATION_COLS.forEach(function (c, j) { o[c] = r[j]; });
    return o;
  }).filter(function (o) { return o.id; });
}

function isoUtc_(date) {
  return Utilities.formatDate(date, 'UTC', "yyyy-MM-dd'T'HH:mm:ss'Z'");
}

/** Inici de l'hora UTC (p. ex. 2026-12-19T14:00:00Z) */
function isoHourUtc_(date) {
  return Utilities.formatDate(date, 'UTC', "yyyy-MM-dd'T'HH:00:00'Z'");
}

/** Instant (ms) d'un valor de data del full; buit o no vàlid → 0 (van primer) */
function timestamp_(value) {
  if (value === '' || value === null || value === undefined) return 0;
  var t = new Date(value).getTime();
  return isNaN(t) ? 0 : t;
}

/**
 * Normalitza una cel·la de data de la columna A: si és un objecte Date (cel·la
 * sense format text) el converteix a ISO UTC; si és text, el retalla.
 */
function normalizeTimestampCell_(value) {
  if (value && Object.prototype.toString.call(value) === '[object Date]') {
    return isNaN(value.getTime()) ? '' : isoUtc_(value);
  }
  return (value === null || value === undefined) ? '' : String(value).trim();
}

/** Activador horari: arxiva totes les estacions aprovades (amb límit de temps) */
function collectAll() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return; // ja hi ha una execució en curs
  var t0 = Date.now();
  try {
    var stations = readStations_().filter(function (s) { return s.estat === STATUS.APPROVED; });
    // Les que fa més temps que no es recullen, primer (així cap no es queda sense torn).
    // timestamp_ compara dates reals (no text) i posa les buides al davant.
    stations.sort(function (a, b) {
      var ta = timestamp_(a.ultimaRecollida), tb = timestamp_(b.ultimaRecollida);
      if (ta !== tb) return ta - tb;
      return String(a.id).localeCompare(String(b.id));
    });
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_STATIONS);
    var colLast = STATION_COLS.indexOf('ultimaRecollida') + 1;
    var colNotes = STATION_COLS.indexOf('notes') + 1;
    var alertCtx = readAlertState_();
    var alertHours = noDataHours_();
    for (var i = 0; i < stations.length; i++) {
      if (Date.now() - t0 > RUN_BUDGET_MS) { console.warn('Temps esgotat; la resta, a la propera execució'); break; }
      var st = stations[i];
      var collected = { rows: [], nonNumeric: {}, lastFeedMs: 0 };
      try {
        collected = collectStation_(st, t0);
        sh.getRange(st._row, colLast).setValue(new Date());
      } catch (err) {
        console.error(st.id + ': ' + err);
        var prev = sh.getRange(st._row, colNotes).getValue();
        sh.getRange(st._row, colNotes).setValue(addNote_(String(prev || ''), 'Última recollida fallida: ' + err));
      }
      if (Date.now() - t0 > RUN_BUDGET_MS) { console.warn('Temps esgotat; la resta, a la propera execució'); break; }
      try {
        checkStationAlerts_(st, collected, alertCtx, alertHours);
      } catch (err2) {
        console.error(st.id + ' (avisos): ' + err2);
      }
    }
  } finally {
    lock.releaseLock();
  }
}

function dataSheet_(id) {
  if (!ID_RE.test(id)) throw new Error('Identificador no vàlid: ' + id);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var name = DATA_PREFIX + id;
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, DATA_COLS.length).setValues([DATA_COLS]).setFontWeight('bold');
    sh.getRange('A:A').setNumberFormat('@'); // text pla: evita que Sheets converteixi les dates
    sh.setFrozenRows(1);
  }
  return sh;
}

/**
 * Descarrega els feeds crus (sense average) i calcula la mitjana horària pròpia:
 * per a cada camp, mitjana dels valors numèrics presents (ignora buits, nuls,
 * NaN i INF), de manera que les entrades disperses no dilueixen la mitjana.
 * Una fila per hora UTC; les cel·les sense cap valor numèric queden buides.
 */
function collectStation_(st, t0) {
  var sh = dataSheet_(st.id);
  var archiveFrom = PropertiesService.getScriptProperties().getProperty('ARCHIVE_FROM') || '2025-01-01T00:00:00Z';

  // Última hora ja arxivada → tornem a demanar des d'1 h abans (l'última mitjana podia ser parcial)
  var lastRow = sh.getLastRow();
  var start = archiveFrom;
  if (lastRow > 1) {
    var lastTs = sh.getRange(lastRow, 1).getValue();
    var d = new Date(String(lastTs));
    if (!isNaN(d)) start = isoUtc_(new Date(d.getTime() - 3600 * 1000));
    if (start < archiveFrom) start = archiveFrom;
  }

  var buckets = {};
  var nonNumeric = {}; // camps amb valor present però no numèric (p. ex. INF) → primer exemple
  var lastFeedMs = 0; // última marca de temps dels feeds descarregats (per estalviar feeds/last.json)
  var cursor = start;
  for (var page = 0; page < 20; page++) {
    if (Date.now() - t0 > RUN_BUDGET_MS) break;
    var url = tsUrl_('/channels/' + st.channelId + '/feeds.json',
      'results=8000&start=' + encodeURIComponent(cursor));
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('ThingSpeak HTTP ' + res.getResponseCode());
    var feeds = JSON.parse(res.getContentText()).feeds || [];
    if (!feeds.length) break;
    feeds.forEach(function (f) {
      var date = new Date(f.created_at);
      if (isNaN(date.getTime())) return;
      if (date.getTime() > lastFeedMs) lastFeedMs = date.getTime();
      var hour = isoHourUtc_(date);
      var b = buckets[hour];
      if (!b) {
        b = { sums: [0, 0, 0, 0, 0, 0, 0, 0], counts: [0, 0, 0, 0, 0, 0, 0, 0], any: false };
        buckets[hour] = b;
      }
      for (var i = 1; i <= 8; i++) {
        var fieldKey = 'field' + i;
        var v = f[fieldKey];
        if (v === null || v === undefined || String(v).trim() === '') continue;
        var num = parseFloat(v);
        if (!isFinite(num)) {
          if (!Object.prototype.hasOwnProperty.call(nonNumeric, fieldKey)) nonNumeric[fieldKey] = String(v);
          continue;
        }
        b.sums[i - 1] += num;
        b.counts[i - 1]++;
        b.any = true;
      }
    });
    if (feeds.length < 8000) break;
    cursor = isoUtc_(new Date(new Date(feeds[feeds.length - 1].created_at).getTime() + 1000));
  }

  var rows = [];
  Object.keys(buckets).sort().forEach(function (hour) {
    var b = buckets[hour];
    if (!b.any) return;
    var row = [hour];
    for (var i = 0; i < 8; i++) {
      row.push(b.counts[i] ? Math.round((b.sums[i] / b.counts[i]) * 100) / 100 : '');
    }
    rows.push(row);
  });
  if (!rows.length) return { rows: [], nonNumeric: nonNumeric, lastFeedMs: lastFeedMs };

  // Upsert: reconstruïm el bloc final (files anteriors a "start" + noves) i l'escrivim
  // abans d'esborrar res, perquè un error d'escriptura no faci perdre l'última hora.
  var existing = lastRow > 1
    ? sh.getRange(2, 1, lastRow - 1, DATA_COLS.length).getValues()
    : [];
  var firstDup = existing.length;
  for (var k = 0; k < existing.length; k++) {
    if (String(existing[k][0]) >= start) { firstDup = k; break; }
  }
  var combined = existing.slice(0, firstDup).concat(rows);

  // Ampliem la fulla si cal abans d'escriure (si no, quedaria a mitges per límit de files)
  var neededRows = combined.length + 1;
  if (sh.getMaxRows() < neededRows) sh.insertRowsAfter(sh.getMaxRows(), neededRows - sh.getMaxRows());

  sh.getRange(2, 1, combined.length, DATA_COLS.length).setValues(combined);

  // Només després d'escriure bé, esborrem les files antigues que sobren
  var extra = existing.length - combined.length;
  if (extra > 0) sh.deleteRows(2 + combined.length, extra);

  return { rows: rows, nonNumeric: nonNumeric, lastFeedMs: lastFeedMs };
}

// ============================================================
// 2b. AVISOS PER CORREU (només estacions aprovades)
// ============================================================

// Tipus d'episodi i etiquetes per al correu
var ALERT_TYPES = { NO_DATA: 'sense-dades', OUTLIER: 'valors-dispars', NON_NUMERIC: 'no-numerics' };
var ALERT_LABELS = {
  'sense-dades': 'Sense dades',
  'valors-dispars': 'Valors dispars',
  'no-numerics': 'Valors no numèrics'
};
var ALERT_NO_DATA_DEFAULT_HOURS = 6; // es pot sobreescriure amb la propietat ALERT_NO_DATA_HOURS
var ALERT_FRESH_MS = 3 * 3600 * 1000; // només valorem dispars si l'última fila és d'aquestes últimes 3 h
var ALERT_MEDIAN_WINDOW_MS = 24 * 3600 * 1000; // finestra per calcular la mediana
// Rangs físics i salt màxim respecte la mediana de les últimes 24 h (delta opcional; generic sense mediana)
var ALERT_LIMITS = {
  temperature: { label: 'Temperatura', unit: '°C', min: -40, max: 60, delta: 8 },
  humidity: { label: 'Humitat', unit: '%', min: 0, max: 100, delta: 30 },
  pressure: { label: 'Pressió', unit: 'hPa', min: 800, max: 1100, delta: 15 },
  wind: { label: 'Vent', unit: 'km/h', min: 0, max: 150 },
  rain: { label: 'Pluja', unit: 'mm', min: 0, max: 100 },
  light: { label: 'Lluminositat', unit: '%', min: 0, max: 100 },
  uv: { label: 'Índex UV', unit: '', min: 0, max: 20 },
  dust: { label: 'Pols', unit: 'µg/m³', min: 0, max: 2000 },
  altitude: { label: 'Altitud', unit: 'm', min: 0, max: 3000 },
  battery: { label: 'Bateria', unit: 'V', min: 0, max: 5 },
  signal: { label: 'Senyal Wi-Fi', unit: 'dBm', min: -120, max: 0 },
  generic: { label: 'Valor', unit: '' }
};

/** Retorna la fulla "avisos" i, si cal, la crea amb la capçalera */
function alertsSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_ALERTS) || ss.insertSheet(SHEET_ALERTS);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, ALERT_COLS.length).setValues([ALERT_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

/** Llegeix l'estat dels episodis per id + tipus (fulla "avisos") */
function readAlertState_() {
  var sh = alertsSheet_();
  var state = {};
  var last = sh.getLastRow();
  if (last >= 2) {
    var values = sh.getRange(2, 1, last - 1, ALERT_COLS.length).getValues();
    for (var i = 0; i < values.length; i++) {
      var id = String(values[i][0] || '').trim();
      var tipus = String(values[i][1] || '').trim();
      if (!id || !tipus) continue;
      if (!state[id]) state[id] = {};
      state[id][tipus] = {
        row: i + 2,
        actiu: isAlertActive_(values[i][2]),
        data_inici: values[i][3],
        data_fi: values[i][4]
      };
    }
  }
  return { sheet: sh, state: state };
}

function isAlertActive_(v) {
  if (v === true || v === 1) return true;
  var s = norm_(v === null || v === undefined ? '' : v);
  return s === 'true' || s === '1';
}

/** Obre un episodi nou (o reobre la fila existent) amb actiu = true i data_inici = ara */
function startAlert_(ctx, id, tipus) {
  var now = new Date();
  var current = ctx.state[id] && ctx.state[id][tipus];
  if (current && current.row) {
    ctx.sheet.getRange(current.row, 3, 1, 3).setValues([[true, now, '']]);
    current.actiu = true;
    current.data_inici = now;
    current.data_fi = '';
  } else {
    ctx.sheet.appendRow([id, tipus, true, now, '']);
    var row = ctx.sheet.getLastRow();
    if (!ctx.state[id]) ctx.state[id] = {};
    ctx.state[id][tipus] = { row: row, actiu: true, data_inici: now, data_fi: '' };
  }
}

/** Tanca silenciosament un episodi actiu amb data_fi = ara */
function closeAlert_(ctx, id, tipus) {
  var current = ctx.state[id] && ctx.state[id][tipus];
  if (!current || !current.row || !current.actiu) return;
  var now = new Date();
  ctx.sheet.getRange(current.row, 3).setValue(false);
  ctx.sheet.getRange(current.row, 5).setValue(now);
  current.actiu = false;
  current.data_fi = now;
}

/** Elimina les files d'avisos d'una estació esborrada */
function deleteStationAlerts_(id) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_ALERTS);
  if (!sh || sh.getLastRow() < 2) return;
  var values = sh.getRange(2, 1, sh.getLastRow() - 1, ALERT_COLS.length).getValues();
  var keep = [];
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]) !== String(id)) keep.push(values[i]);
  }
  if (keep.length === values.length) return;
  if (keep.length) sh.getRange(2, 1, keep.length, ALERT_COLS.length).setValues(keep);
  sh.deleteRows(2 + keep.length, values.length - keep.length);
}

/** Hores sense dades abans d'avisar (propietat ALERT_NO_DATA_HOURS o 6 per defecte) */
function noDataHours_() {
  var raw = PropertiesService.getScriptProperties().getProperty('ALERT_NO_DATA_HOURS');
  var h = parseFloat(String(raw === null || raw === undefined ? '' : raw).replace(',', '.'));
  return (isFinite(h) && h > 0) ? h : ALERT_NO_DATA_DEFAULT_HOURS;
}

/** Formata un número amb coma decimal per als correus */
function fmtNum_(v) {
  var n = Math.round(Number(v) * 100) / 100;
  return String(n).replace('.', ',');
}

function median_(values) {
  var a = values.slice().sort(function (x, y) { return x - y; });
  var n = a.length;
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
}

function stationFields_(st) {
  if (!st || !st.fields) return null;
  if (typeof st.fields === 'object') return st.fields;
  try {
    var parsed = JSON.parse(String(st.fields));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    return null;
  }
}

/**
 * Comprova si l'última lectura de ThingSpeak (feeds/last.json) té més de les hores
 * indicades. Si la consulta falla, fa servir l'última fila de la fulla d_<id>.
 * Si no hi ha cap referència (estació que no ha enviat mai dades), fa servir dataAlta.
 * Si freshFeedMs (de collectStation_) és fresc, evita la petició feeds/last.json.
 * Retorna el text del problema o null si tot va bé (o l'alta és recent).
 */
function detectNoData_(st, hours, freshFeedMs) {
  var cutoffMs = hours * 3600 * 1000;
  if (freshFeedMs && Date.now() - freshFeedMs <= cutoffMs) return null;
  var lastTs = 0;
  var fromSheet = false;
  try {
    var res = UrlFetchApp.fetch(tsUrl_('/channels/' + encodeURIComponent(String(st.channelId)) + '/feeds/last.json'), { muteHttpExceptions: true });
    if (res.getResponseCode() === 200) {
      var data = JSON.parse(res.getContentText());
      if (data && data.created_at) {
        var t = new Date(data.created_at).getTime();
        if (!isNaN(t)) lastTs = t;
      }
    }
  } catch (err) {
    // continuem amb l'alternativa de l'última fila del full
  }
  if (!lastTs) {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(DATA_PREFIX + st.id);
    if (sh && sh.getLastRow() > 1) {
      var ts = timestamp_(sh.getRange(sh.getLastRow(), 1).getValue());
      if (ts) { lastTs = ts; fromSheet = true; }
    }
  }
  if (!lastTs) {
    var altaTs = timestamp_(st && st.dataAlta);
    if (!altaTs) return null;
    var ageAlta = Date.now() - altaTs;
    if (ageAlta <= cutoffMs) return null;
    var horesAlta = Math.round(ageAlta / 3600000 * 10) / 10;
    return 'No ha enviat cap dada des de l\'alta (fa ' + fmtNum_(horesAlta) + ' hores; data d\'alta: ' +
      isoUtc_(new Date(altaTs)) + ').';
  }
  var age = Date.now() - lastTs;
  if (age <= cutoffMs) return null;
  var hores = Math.round(age / 3600000 * 10) / 10;
  return 'No arriben dades des de fa ' + fmtNum_(hores) + ' hores (última lectura: ' +
    isoUtc_(new Date(lastTs)) + (fromSheet ? ', segons l\'històric del full' : '') + ').';
}

/**
 * Llegeix les últimes 25 files de la fulla d_<id> i, si l'última és fresca (≤ 3 h),
 * detecta valors fora de rang físic o lluny de la mediana de les últimes 24 h.
 * Retorna una llista de textos llegibles (buida si no hi ha res estrany).
 */
function detectOutliers_(st) {
  var specs = stationFields_(st);
  if (!specs) return [];
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(DATA_PREFIX + st.id);
  if (!sh || sh.getLastRow() < 2) return [];
  var lastRowNum = sh.getLastRow();
  var startRow = Math.max(2, lastRowNum - 24);
  var count = lastRowNum - startRow + 1;
  var values = sh.getRange(startRow, 1, count, DATA_COLS.length).getValues();
  if (!values.length) return [];
  var last = values[values.length - 1];
  var lastTs = timestamp_(last[0]);
  if (!lastTs || Math.abs(Date.now() - lastTs) > ALERT_FRESH_MS) return [];

  var problems = [];
  for (var i = 1; i <= 8; i++) {
    var key = 'field' + i;
    var spec = specs[key];
    if (!spec) continue;
    var type = spec.type || 'generic';
    var limit = ALERT_LIMITS[type] || ALERT_LIMITS.generic;
    var rawValue = last[i];
    if (rawValue === '' || rawValue === null || rawValue === undefined) continue;
    var value = parseFloat(String(rawValue).replace(',', '.'));
    if (!isFinite(value)) continue;

    var outOfRange = (limit.min !== undefined && value < limit.min) ||
      (limit.max !== undefined && value > limit.max);
    var median = null;
    var farFromMedian = false;
    if (limit.delta !== undefined) {
      var history = [];
      for (var r = 0; r < values.length - 1; r++) {
        var rowTs = timestamp_(values[r][0]);
        if (!rowTs || lastTs - rowTs > ALERT_MEDIAN_WINDOW_MS) continue;
        var hv = values[r][i];
        if (hv === '' || hv === null || hv === undefined) continue;
        var num = parseFloat(String(hv).replace(',', '.'));
        if (isFinite(num)) history.push(num);
      }
      if (history.length >= 3) {
        median = median_(history);
        farFromMedian = Math.abs(value - median) > limit.delta;
      }
    }
    if (!outOfRange && !farFromMedian) continue;

    var label = spec.name ? String(spec.name) : limit.label;
    var unit = spec.unit || limit.unit || '';
    var unitTxt = unit ? ' ' + unit : '';
    var reasons = [];
    if (outOfRange) reasons.push('fora de rang físic (' + fmtNum_(limit.min) + '..' + fmtNum_(limit.max) + unitTxt + ')');
    if (farFromMedian && median !== null) reasons.push('lluny de la mediana de les últimes 24 h (' + fmtNum_(median) + unitTxt + ')');
    problems.push(label + ': ' + fmtNum_(value) + unitTxt + ' (' + reasons.join(' i ') + ')');
  }
  return problems;
}

/** Converteix els camps no numèrics detectats en textos llegibles */
function nonNumericProblems_(st, nonNumeric) {
  if (!nonNumeric) return [];
  var specs = stationFields_(st) || {};
  var out = [];
  for (var i = 1; i <= 8; i++) {
    var key = 'field' + i;
    if (!Object.prototype.hasOwnProperty.call(nonNumeric, key)) continue;
    var spec = specs[key];
    var label = spec && spec.name ? String(spec.name) + ' (' + key + ')' : key;
    out.push(label + ': valor no numèric «' + String(nonNumeric[key]) + '»');
  }
  return out;
}

function isEmail_(e) {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || '').trim());
}

/** Destinataris: contacte com a to i ADMIN_EMAIL com a cc (si és diferent); si no, només admin */
function alertRecipients_(st) {
  var admin = String(PropertiesService.getScriptProperties().getProperty('ADMIN_EMAIL') || '').trim();
  var contact = String((st && st.contacte) || '').trim();
  var adminValid = isEmail_(admin) ? admin : '';
  var contactValid = isEmail_(contact) ? contact : '';
  if (contactValid) {
    var cc = (adminValid && adminValid.toLowerCase() !== contactValid.toLowerCase()) ? adminValid : '';
    return { to: contactValid, cc: cc, admin: adminValid };
  }
  if (adminValid) return { to: adminValid, cc: '', admin: adminValid };
  return null;
}

/** Cos del correu d'avís amb els problemes nous, l'enllaç a l'estació i recomanacions */
function alertEmailBody_(st, newTypes, details, admin) {
  var lines = [];
  lines.push('Hola,');
  lines.push('');
  lines.push('La vostra estació meteorològica «' + String(st.name || st.id) + '» (id: ' + st.id + ') ha detectat un o més problemes:');
  lines.push('');
  for (var i = 0; i < newTypes.length; i++) {
    var type = newTypes[i];
    lines.push('• ' + (ALERT_LABELS[type] || type) + ':');
    var items = details[type] || [];
    for (var j = 0; j < items.length; j++) lines.push('  - ' + items[j]);
  }
  lines.push('');
  lines.push('Podeu consultar l\'estació a:');
  lines.push('https://meteoescoles.cat/estacio.html?id=' + encodeURIComponent(String(st.id)));
  lines.push('');
  lines.push('Recomanació: comproveu l\'alimentació (pila o cable), la connexió Wi-Fi i que la placa estigui encesa i enviant dades correctament.');
  if (admin) {
    lines.push('Si el problema continua, podeu respondre a aquest correu o escriure a ' + admin + '.');
  } else {
    lines.push('Si el problema continua, podeu respondre a aquest correu.');
  }
  lines.push('');
  lines.push('Aquest avís s\'envia una sola vegada per episodi; no rebreu recordatoris mentre el problema continuï.');
  lines.push('');
  lines.push('Equip d\'Estacions Meteorològiques en Xarxa');
  return lines.join('\n');
}

/**
 * Avalua els 3 tipus d'avís per a una estació aprovada. Tanca els episodis que
 * s'han normalitzat i, si hi ha tipus nous, envia UN sol correu i els obre.
 * Si l'enviament falla (o no hi ha destinataris), no els marca actius per reintentar-ho.
 */
function checkStationAlerts_(st, collected, ctx, noDataHours) {
  var conditions = {};
  var details = {};

  var noData = detectNoData_(st, noDataHours, collected && collected.lastFeedMs);
  details[ALERT_TYPES.NO_DATA] = noData ? [noData] : [];
  conditions[ALERT_TYPES.NO_DATA] = !!noData;

  var outliers = detectOutliers_(st);
  details[ALERT_TYPES.OUTLIER] = outliers;
  conditions[ALERT_TYPES.OUTLIER] = outliers.length > 0;

  var nonNumeric = nonNumericProblems_(st, collected && collected.nonNumeric);
  details[ALERT_TYPES.NON_NUMERIC] = nonNumeric;
  conditions[ALERT_TYPES.NON_NUMERIC] = nonNumeric.length > 0;

  var types = [ALERT_TYPES.NO_DATA, ALERT_TYPES.OUTLIER, ALERT_TYPES.NON_NUMERIC];
  var newTypes = [];
  for (var i = 0; i < types.length; i++) {
    var type = types[i];
    var current = ctx.state[st.id] && ctx.state[st.id][type];
    var active = !!(current && current.actiu);
    if (conditions[type]) {
      if (!active) newTypes.push(type);
    } else if (active) {
      closeAlert_(ctx, st.id, type);
    }
  }

  if (!newTypes.length) return;
  var recipients = alertRecipients_(st);
  if (!recipients) {
    console.warn('Avís de ' + st.id + ' (' + newTypes.join(', ') + ') sense destinataris vàlids; no s\'envia.');
    return;
  }
  var subject = 'Estacions en xarxa — avís: ' + String(st.name || st.id) + ' (' + st.id + ')';
  var body = alertEmailBody_(st, newTypes, details, recipients.admin);
  var options = { to: recipients.to, subject: subject, body: body };
  if (recipients.cc) options.cc = recipients.cc;
  if (recipients.admin) options.replyTo = recipients.admin;
  try {
    MailApp.sendEmail(options);
    for (var k = 0; k < newTypes.length; k++) startAlert_(ctx, st.id, newTypes[k]);
  } catch (err) {
    console.error('No s\'ha pogut enviar l\'avís de ' + st.id + ': ' + err);
  }
}

// ============================================================
// 3. API PÚBLICA (aplicació web)
// ============================================================

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    var p = (e && e.parameter) || {};
    switch (p.action) {
      case 'stations': return json_(publicStations_());
      case 'history': return json_(history_(p.id, p.from, p.to));
      case 'ping': return json_({ ok: true, time: new Date().toISOString() });
      default: return json_({ error: 'Acció desconeguda. Usa stations, history o ping.' });
    }
  } catch (err) {
    return json_({ error: String(err) });
  }
}

function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents);
    if (d.action === 'contact') return json_(saveContact_(d));
    return json_({ error: 'Acció desconeguda' });
  } catch (err) {
    return json_({ error: String(err) });
  }
}

function clip_(t, n) {
  return String(t == null ? '' : t).trim().substring(0, n);
}

/** Desa un missatge del formulari de contacte i avisa l'administrador (ADMIN_EMAIL) */
function saveContact_(d) {
  if (d.website) return { ok: true }; // camp parany: és un robot, ho ignorem sense avisar
  var name = clip_(d.name, 100), email = clip_(d.email, 150), msg = clip_(d.message, 3000);
  var topic = clip_(String(d.topic == null ? '' : d.topic).replace(/[\r\n]+/g, ' '), 80);
  if (CONTACT_TOPICS.indexOf(topic) === -1) topic = 'Altres';
  if (!name || !msg || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Dades incompletes');

  // Anti-spam per correu: màxim 5 missatges per hora per remitent
  var cache = CacheService.getScriptCache();
  var emailKey = 'contact_' + email.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 120);
  var n = parseInt(cache.get(emailKey) || '0', 10);
  if (n >= CONTACT_MAX_PER_HOUR) throw new Error('Massa missatges; torna-ho a provar més tard');
  cache.put(emailKey, String(n + 1), 3600);

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_CONTACTS) || ss.insertSheet(SHEET_CONTACTS);
  sh.appendRow([new Date(), safe_(name), safe_(email), safe_(topic), safe_(msg), 'nou']);

  var admin = PropertiesService.getScriptProperties().getProperty('ADMIN_EMAIL');
  if (admin) {
    MailApp.sendEmail({
      to: admin,
      replyTo: email,
      subject: 'Estacions en xarxa — contacte: ' + topic,
      body: 'De: ' + name + ' <' + email + '>\nMotiu: ' + topic + '\n\n' + msg
    });
  }
  return { ok: true };
}

/** Només estacions aprovades i només camps públics (mai el correu de contacte ni les notes) */
function publicStations_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('stations');
  if (hit) return JSON.parse(hit);

  var out = { stations: readStations_().filter(function (s) { return s.estat === STATUS.APPROVED; }).map(function (s) {
    var o = {
      id: s.id, name: s.name, location: s.location, comarca: s.comarca,
      lat: s.lat === '' ? null : s.lat, lng: s.lng === '' ? null : s.lng,
      website: s.website, profile: s.profile, channelId: String(s.channelId), board: s.placa || ''
    };
    if (s.fields) { try { o.fields = JSON.parse(s.fields); } catch (err) { /* ignora JSON mal format */ } }
    return o;
  }) };
  cache.put('stations', JSON.stringify(out), 300);
  return out;
}

/** Primera posició on timestamps[i] >= target (cerca binària; timestamps ordenats) */
function lowerBound_(timestamps, target) {
  var lo = 0, hi = timestamps.length;
  while (lo < hi) {
    var mid = (lo + hi) >> 1;
    if (timestamps[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Primera posició on timestamps[i] > target (cerca binària; timestamps ordenats) */
function upperBound_(timestamps, target) {
  var lo = 0, hi = timestamps.length;
  while (lo < hi) {
    var mid = (lo + hi) >> 1;
    if (timestamps[mid] <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function history_(id, from, to) {
  var st = readStations_().filter(function (s) { return s.id === id && s.estat === STATUS.APPROVED; })[0];
  if (!st) throw new Error('Estació desconeguda o no aprovada');
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(DATA_PREFIX + id);
  if (!sh || sh.getLastRow() < 2) return { id: id, rows: [], truncated: false };

  // El client envia ISO amb mil·lisegons i la fulla guarda segons: normalitzem per comparar text ISO
  var fromIso = String(from || '0000').replace(/\.\d+Z$/, 'Z');
  var toIso = String(to || '9999').replace(/\.\d+Z$/, 'Z');
  var isoRe = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

  // Normalitzem la columna A (Dates → ISO UTC, text → trim) i comprovem que sigui creixent i homogeni
  var rawTimestamps = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  var timestamps = rawTimestamps.map(function (r) { return normalizeTimestampCell_(r[0]); });
  var ordered = true;
  for (var i = 0; i < timestamps.length; i++) {
    if (!isoRe.test(timestamps[i]) || (i > 0 && timestamps[i] < timestamps[i - 1])) {
      ordered = false;
      break;
    }
  }

  var rows = [];
  var truncated = false;
  if (ordered) {
    // Files ordenades i ISO: cerca binària i llegim només el bloc del rang
    var startIdx = lowerBound_(timestamps, fromIso);
    var endIdx = upperBound_(timestamps, toIso);
    var count = endIdx - startIdx;
    if (count <= 0) return { id: id, rows: [], truncated: false };
    truncated = count > MAX_HISTORY_ROWS;
    if (truncated) {
      startIdx = endIdx - MAX_HISTORY_ROWS;
      count = MAX_HISTORY_ROWS;
    }
    var values = sh.getRange(2 + startIdx, 1, count, DATA_COLS.length).getValues();
    rows = values.map(function (row) {
      var o = { created_at: normalizeTimestampCell_(row[0]) };
      for (var j = 1; j <= 8; j++) {
        var v = row[j];
        o['field' + j] = (v === '' || v === null || v === undefined) ? null : v;
      }
      return o;
    });
  } else {
    // Files desordenades o amb formats no homogenis: passada lineal sobre tota la fulla
    var all = sh.getRange(2, 1, sh.getLastRow() - 1, DATA_COLS.length).getValues();
    var fromMs = new Date(fromIso).getTime();
    var toMs = new Date(toIso).getTime();
    for (var k = 0; k < all.length; k++) {
      var raw = all[k][0];
      var ts = normalizeTimestampCell_(raw);
      var include;
      if (isoRe.test(ts)) {
        include = ts >= fromIso && ts <= toIso;
      } else {
        var t = timestamp_(raw);
        if (!t) continue;
        include = (isNaN(fromMs) || t >= fromMs) && (isNaN(toMs) || t <= toMs);
      }
      if (!include) continue;
      var o = { created_at: ts };
      for (var j = 1; j <= 8; j++) {
        var v = all[k][j];
        o['field' + j] = (v === '' || v === null || v === undefined) ? null : v;
      }
      rows.push(o);
    }
    if (rows.length > MAX_HISTORY_ROWS) {
      rows = rows.slice(rows.length - MAX_HISTORY_ROWS);
      truncated = true;
    }
  }
  return { id: id, rows: rows, truncated: truncated };
}
