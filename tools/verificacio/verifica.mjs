#!/usr/bin/env node
// Verificador del projecte (Node). Executa: node tools/verificacio/verifica.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const errors = [];
const warns = [];
const ok = (m) => console.log(`OK   ${m}`);
const err = (m) => { errors.push(m); console.log(`ERR  ${m}`); };
const warn = (m) => { warns.push(m); console.log(`WARN ${m}`); };

console.log('== Verificació Estacions Meteorològiques en Xarxa ==');
console.log(`Root: ${root}`);

// 1) JS syntax
const jsDir = path.join(root, 'js');
const jsFiles = fs.readdirSync(jsDir).filter(x => x.endsWith('.js')).sort();
for (const f of jsFiles) {
  try { execSync(`node --check "${path.join(jsDir, f)}"`, { stdio: 'pipe' }); ok(`JS syntax: ${f}`); }
  catch (e) { err(`JS syntax: ${f}: ${e.stderr?.toString().trim() || e.message}`); }
}

// 1b) GS syntax (compilació amb vm, sense executar)
for (const rel of ['apps-script/Code.gs', 'apps-script/CrearFormulari.gs']) {
  try {
    const code = fs.readFileSync(path.join(root, rel), 'utf8');
    new vm.Script(code, { filename: rel });
    ok(`GS syntax: ${rel}`);
  } catch (e) { err(`GS syntax: ${rel}: ${e.message}`); }
}

// 2) JSON (INC-048: també el fragment de la plantilla de guia si existeix)
const jsonFiles = ['data/stations.json','data/recursos.json','data/congressos.json','package.json'];
if (fs.existsSync(path.join(root, 'docs/plantilla-guia/recursos-fragment.json'))) {
  jsonFiles.push('docs/plantilla-guia/recursos-fragment.json');
}
for (const rel of jsonFiles) {
  const p = path.join(root, rel);
  try { JSON.parse(fs.readFileSync(p, 'utf8')); ok(`JSON vàlid: ${rel}`); }
  catch (e) { err(`JSON invàlid: ${rel}: ${e.message}`); }
}

// 3) HTML local refs (cometes dobles i simples)
const htmlFiles = fs.readdirSync(root).filter(f => f.endsWith('.html'));
for (const f of htmlFiles) {
  const c = fs.readFileSync(path.join(root, f), 'utf8');
  for (const m of c.matchAll(/(?:src|href)\s*=\s*(?:"([^"]+)"|'([^']+)')/g)) {
    const ref = (m[1] ?? m[2]).trim();
    if (/^javascript:/i.test(ref)) { err(`Referència javascript: no permesa: ${f} -> ${ref}`); continue; }
    if (/^(https?:|mailto:|data:|#)/.test(ref)) continue;
    const clean = ref.split('#')[0].split('?')[0];
    if (!clean) continue;
    const p1 = path.join(root, clean);
    const p2 = path.join(root, path.dirname(f), clean);
    if (!fs.existsSync(p1) && !fs.existsSync(p2)) err(`Referència trencada: ${f} -> ${ref}`);
  }
}
ok(`Referències HTML comprovades (${htmlFiles.length} fitxers)`);

// 3b) CSS local refs: url(...)
const cssDir = path.join(root, 'css');
if (fs.existsSync(cssDir)) {
  const cssFiles = fs.readdirSync(cssDir).filter(x => x.endsWith('.css')).sort();
  for (const f of cssFiles) {
    const c = fs.readFileSync(path.join(cssDir, f), 'utf8');
    for (const m of c.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)/g)) {
      const ref = (m[1] ?? m[2] ?? m[3] ?? '').trim();
      if (!ref) continue;
      if (/^javascript:/i.test(ref)) { err(`Referència javascript: no permesa: css/${f} -> url(${ref})`); continue; }
      if (/^(https?:|data:|#|mailto:)/.test(ref)) continue;
      const clean = ref.split('#')[0].split('?')[0];
      if (!clean) continue;
      if (!fs.existsSync(path.join(cssDir, clean)) && !fs.existsSync(path.join(root, clean))) {
        err(`Referència trencada: css/${f} -> url(${ref})`);
      }
    }
  }
  ok(`Referències CSS comprovades (${cssFiles.length} fitxers)`);
}

// 3c) JS local refs: fetch('...') / fetch("...") literals
let jsFetchChecked = 0;
for (const f of jsFiles) {
  const c = fs.readFileSync(path.join(jsDir, f), 'utf8');
  for (const m of c.matchAll(/\bfetch\(\s*(['"])([^'"]+)\1/g)) {
    const ref = m[2];
    if (/^(https?:|data:|blob:)/.test(ref)) continue;
    const clean = ref.split('#')[0].split('?')[0];
    if (!clean) continue;
    jsFetchChecked++;
    if (!fs.existsSync(path.join(root, clean))) {
      err(`Referència trencada: js/${f} -> fetch(${ref})`);
    }
  }
}
ok(`Referències fetch locals comprovades (${jsFetchChecked} rutes)`);

// 4) recursos/congressos assets
try {
  const rec = JSON.parse(fs.readFileSync(path.join(root,'data/recursos.json'),'utf8'));
  for (const g of rec.guides || []) for (const p of g.parts || []) {
    if (p.url && !/^https?:/.test(p.url) && !fs.existsSync(path.join(root,p.url))) err(`recursos.json: falta ${p.url} (${g.id})`);
  }
  ok('recursos.json: URLs locals comprovades');
} catch (e) { warn(`recursos.json: ${e.message}`); }
try {
  const con = JSON.parse(fs.readFileSync(path.join(root,'data/congressos.json'),'utf8'));
  for (const p of con.posters || []) for (const k of ['pdf','preview']) {
    if (p[k] && !fs.existsSync(path.join(root,p[k]))) err(`congressos.json: falta ${p[k]}`);
  }
  ok('congressos.json: assets comprovats');
} catch (e) { warn(`congressos.json: ${e.message}`); }

// 5) Paritat real boards.js <-> Code.gs (INC-008)
const boardsSrc = fs.readFileSync(path.join(root, 'js/boards.js'), 'utf8');
const codegsSrc = fs.readFileSync(path.join(root, 'apps-script/Code.gs'), 'utf8');

function extractRules(src, label) {
  const block = /rules\s*=\s*\[([\s\S]*?)\];/.exec(src);
  if (!block) { err(`Paritat: no s'han pogut extreure les regles de ${label}`); return null; }
  const entries = [];
  const entryRe = /\[\s*'([^']+)'\s*,\s*\/((?:\\.|\[(?:[^\]\\]|\\.)*\]|[^/\n\\])+)\/([a-z]*)\s*\]/g;
  for (const m of block[1].matchAll(entryRe)) entries.push({ type: m[1], source: m[2], flags: m[3] });
  if (!entries.length) { err(`Paritat: cap regla vàlida extreta de ${label}`); return null; }
  return entries;
}

const rulesBoards = extractRules(boardsSrc, 'js/boards.js (detectFieldType)');
const rulesCodegs = extractRules(codegsSrc, 'apps-script/Code.gs (detectType_)');
if (rulesBoards && rulesCodegs) {
  const max = Math.max(rulesBoards.length, rulesCodegs.length);
  let divergent = false;
  for (let i = 0; i < max; i++) {
    const a = rulesBoards[i];
    const b = rulesCodegs[i];
    if (!a || !b) {
      err(`Paritat regles: nombre de regles diferent (boards.js: ${rulesBoards.length}, Code.gs: ${rulesCodegs.length})`);
      divergent = true;
      break;
    }
    if (a.type !== b.type || a.source !== b.source || a.flags !== b.flags) {
      err(`Paritat regles: divergència a la posició ${i} (boards.js: ${a.type} /${a.source}/${a.flags}; Code.gs: ${b.type} /${b.source}/${b.flags})`);
      divergent = true;
    }
  }
  if (!divergent) ok(`Paritat de regles detectFieldType / detectType_ (${rulesBoards.length} regles)`);
}

// 5b) Paritat de comportament i perfils
let boardsMod = null;
let gsCtx = null;
try {
  boardsMod = createRequire(import.meta.url)(path.join(root, 'js/boards.js'));
} catch (e) { err(`Paritat: no s'ha pogut carregar js/boards.js: ${e.message}`); }
try {
  gsCtx = vm.createContext({});
  new vm.Script(codegsSrc, { filename: 'apps-script/Code.gs' }).runInContext(gsCtx);
  for (const fn of ['detectType_', 'profileFromLabel_', 'norm_']) {
    if (typeof gsCtx[fn] !== 'function') { err(`Paritat: Code.gs no defineix ${fn}()`); gsCtx = null; break; }
  }
} catch (e) { err(`Paritat: no s'ha pogut carregar apps-script/Code.gs en vm: ${e.message}`); gsCtx = null; }

if (boardsMod && gsCtx) {
  const { FIELD_TYPES, PROFILES, detectFieldType } = boardsMod;
  if (typeof detectFieldType !== 'function') {
    err('Paritat: js/boards.js no exporta detectFieldType()');
  } else {
    const corpus = [
      ['Temperatura (ºC)', 'temperature'],
      ['Humitat (%)', 'humidity'],
      ['Lluminositat (%)', 'light'],
      ['Pressió (hPa)', 'pressure'],
      ['Altitud (m)', 'altitude'],
      ['Vent (km/h)', 'wind'],
      ['Pluja (mm)', 'rain'],
      ['Índex UV', 'uv'],
      ['Bateria (V)', 'battery'],
      ['Pols (µg/m³)', 'dust'],
      ['Senyal Wi-Fi', 'signal'],
      ['TEMP', 'temperature'],
      ['Vent', 'wind'],
      ['valor rar', 'generic'],
      ['', 'generic'],
      [null, 'generic'],
      ['PM2.5', 'dust'],
      ['Humitat del sòl', 'humidity'],
    ];
    let mismatch = 0;
    for (const [name, expected] of corpus) {
      const a = detectFieldType(name);
      const b = gsCtx.detectType_(name);
      if (a !== b) {
        err(`Paritat comportament: detectFieldType(${JSON.stringify(name)})='${a}' ≠ detectType_='${b}'`);
        mismatch++;
      }
      if (a !== expected || b !== expected) {
        err(`Paritat comportament: ${JSON.stringify(name)} → esperat '${expected}', obtingut '${a}' / '${b}'`);
        mismatch++;
      }
    }
    if (!mismatch) ok(`Paritat de comportament detectFieldType / detectType_ (${corpus.length} casos)`);
  }

  const profileCases = [
    ['micro:bit amb kit IoT', 'estandard'],
    ['ESP32', 'estandard'],
    ['Personalitzada', 'personalitzat'],
    ['Marca desconeguda', 'estandard'],
  ];
  let profileErrors = 0;
  for (const [label, expected] of profileCases) {
    const got = gsCtx.profileFromLabel_(label);
    if (got !== expected) {
      err(`Paritat perfils: profileFromLabel_('${label}')='${got}', esperat '${expected}'`);
      profileErrors++;
    }
    if (!Object.prototype.hasOwnProperty.call(PROFILES, got)) {
      err(`Paritat perfils: profileFromLabel_('${label}') retorna '${got}' que no existeix a PROFILES`);
      profileErrors++;
    }
  }
  if (!PROFILES.estandard || !PROFILES.estandard.fields) {
    err('Paritat perfils: PROFILES.estandard.fields no existeix');
    profileErrors++;
  }
  if (!Object.prototype.hasOwnProperty.call(PROFILES, 'personalitzat') || PROFILES.personalitzat.fields !== null) {
    err("Paritat perfils: PROFILES.personalitzat.fields ha de ser null");
    profileErrors++;
  }
  for (const oldId of ['microbit-iot', 'esp32']) {
    if (!Object.prototype.hasOwnProperty.call(PROFILES, oldId)) {
      err(`Paritat perfils: falta l'identificador antic '${oldId}' a PROFILES`);
      profileErrors++;
    }
  }
  if (!FIELD_TYPES || !Object.keys(FIELD_TYPES).length) {
    err('Paritat: FIELD_TYPES buit o absent a js/boards.js');
    profileErrors++;
  }
  if (!profileErrors) ok('Paritat de perfils (Code.gs profileFromLabel_ ↔ boards.js PROFILES)');
}

// 5c) Paritat CONTACT_TOPICS ↔ contacte.html (INC-048)
function parseJsStringArray(src, name) {
  const m = new RegExp(`${name}\\s*=\\s*\\[([\\s\\S]*?)\\];`).exec(src);
  if (!m) return null;
  const out = [];
  for (const sm of m[1].matchAll(/'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"/g)) {
    const raw = sm[1] ?? sm[2];
    out.push(raw.replace(/\\(['"\\])/g, '$1').replace(/\\n/g, '\n').replace(/\\t/g, '\t'));
  }
  return out;
}
function decodeHtmlText(t) {
  return String(t)
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
    .trim();
}
const contactSrc = fs.readFileSync(path.join(root, 'contacte.html'), 'utf8');
const topicsGs = parseJsStringArray(codegsSrc, 'CONTACT_TOPICS');
const topicSelect = /<select\b[^>]*\bid\s*=\s*["']cTopic["'][^>]*>([\s\S]*?)<\/select>/i.exec(contactSrc);
const topicsHtml = topicSelect ? [...topicSelect[1].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)].map(m => {
  const valAttr = /\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[1]);
  return valAttr ? (valAttr[1] ?? valAttr[2]) : decodeHtmlText(m[2].replace(/<[^>]*>/g, ''));
}) : null;
if (!topicsGs) {
  err('Paritat CONTACT_TOPICS: no s\'ha pogut extreure de apps-script/Code.gs');
} else if (!topicsHtml) {
  err('Paritat CONTACT_TOPICS: no s\'ha trobat el select #cTopic a contacte.html');
} else if (topicsGs.length !== topicsHtml.length || topicsGs.some((t, i) => t !== topicsHtml[i])) {
  err(`Paritat CONTACT_TOPICS: Code.gs ${JSON.stringify(topicsGs)} ≠ contacte.html ${JSON.stringify(topicsHtml)}`);
} else {
  ok(`Paritat CONTACT_TOPICS ↔ contacte.html (${topicsGs.length} opcions)`);
}

// 5d) Paritat ALERT_LIMITS ↔ FIELD_TYPES (INC-048)
function extractObjectKeys(src, name) {
  const m = new RegExp(`(?:var|const|let)\\s+${name}\\s*=\\s*\\{([\\s\\S]*?)\\n\\};`).exec(src);
  if (!m) return null;
  const keys = [];
  for (const km of m[1].matchAll(/([a-z][a-z0-9_]*)\s*:\s*\{/g)) keys.push(km[1]);
  return keys;
}
const fieldTypeKeys = boardsMod && boardsMod.FIELD_TYPES ? Object.keys(boardsMod.FIELD_TYPES) : [];
const alertLimitKeys = extractObjectKeys(codegsSrc, 'ALERT_LIMITS');
if (!fieldTypeKeys.length) {
  err('Paritat ALERT_LIMITS: FIELD_TYPES buit o absent a js/boards.js');
} else if (!alertLimitKeys) {
  err('Paritat ALERT_LIMITS: no s\'ha pogut extreure ALERT_LIMITS de apps-script/Code.gs');
} else {
  let alertDiff = 0;
  for (const k of fieldTypeKeys) {
    if (!alertLimitKeys.includes(k)) { err(`Paritat ALERT_LIMITS: falta '${k}' (definit a FIELD_TYPES)`); alertDiff++; }
  }
  for (const k of alertLimitKeys) {
    if (!fieldTypeKeys.includes(k)) { err(`Paritat ALERT_LIMITS: clau desconeguda '${k}' (no és a FIELD_TYPES)`); alertDiff++; }
  }
  if (!alertDiff) ok(`Paritat ALERT_LIMITS ↔ FIELD_TYPES (${fieldTypeKeys.length} tipus)`);
}

// 5e) Accessibilitat HTML bàsica (INC-048)
const a11yFiles = [...htmlFiles];
if (fs.existsSync(path.join(root, 'docs/plantilla-guia/plantilla-guia.html'))) {
  a11yFiles.push('docs/plantilla-guia/plantilla-guia.html');
}
let a11yErrors = 0;
for (const rel of a11yFiles) {
  const c = fs.readFileSync(path.join(root, rel), 'utf8');
  const h1Count = (c.match(/<h1\b/gi) || []).length;
  if (h1Count !== 1) {
    err(`Accessibilitat: ${rel} ha de tenir exactament un <h1> (té ${h1Count})`);
    a11yErrors++;
  }
  for (const im of c.matchAll(/<img\b[^>]*>/gi)) {
    if (!/\balt\s*=/i.test(im[0])) {
      err(`Accessibilitat: ${rel} té un <img> sense alt: ${im[0].slice(0, 80)}`);
      a11yErrors++;
    }
  }
}
const layoutSrc = fs.readFileSync(path.join(root, 'js/layout.js'), 'utf8');
const menuBtn = /<button\b[^>]*mobile-menu-btn[^>]*>/i.exec(layoutSrc);
if (!menuBtn) {
  err('Accessibilitat: js/layout.js no genera el botó mobile-menu-btn');
  a11yErrors++;
} else {
  if (!/\baria-expanded\b/i.test(menuBtn[0])) { err('Accessibilitat: botó del menú a js/layout.js sense aria-expanded'); a11yErrors++; }
  if (!/\baria-controls\b/i.test(menuBtn[0])) { err('Accessibilitat: botó del menú a js/layout.js sense aria-controls'); a11yErrors++; }
}
const estacioSrc = fs.readFileSync(path.join(root, 'estacio.html'), 'utf8');
if (!/\brole\s*=\s*["']alert["']/i.test(estacioSrc) || !/\baria-live\s*=/i.test(estacioSrc)) {
  err('Accessibilitat: estacio.html ha de tenir role="alert" i aria-live en els estats');
  a11yErrors++;
}
if (!a11yErrors) ok(`Accessibilitat HTML comprovada (${a11yFiles.length} fitxers: h1/alt/menú/estats)`);

// 5f) Ordre de scripts a les pàgines principals (INC-048)
const expectedScripts = {
  'index.html': ['js/layout.js', 'js/config.js', 'js/boards.js', 'js/stations.js', 'js/thingspeak-service.js', 'js/catalonia-map.js'],
  'estacio.html': ['js/layout.js', 'js/config.js', 'js/boards.js', 'js/stations.js', 'js/thingspeak-service.js', 'js/history-service.js', 'js/data-source.js', 'js/data-storage.js', 'js/charts.js', 'js/dashboard.js'],
  'alta.html': ['js/layout.js', 'js/guia-nav.js', 'js/config.js', 'js/boards.js', 'js/alta.js'],
};
let scriptErrors = 0;
for (const [rel, expected] of Object.entries(expectedScripts)) {
  const c = fs.readFileSync(path.join(root, rel), 'utf8');
  const actual = [...c.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)]
    .map(m => m[1]).filter(s => s.startsWith('js/'));
  if (actual.join('|') !== expected.join('|')) {
    err(`Ordre de scripts: ${rel} té [${actual.join(', ')}], esperat [${expected.join(', ')}]`);
    scriptErrors++;
  }
}
if (!scriptErrors) ok('Ordre de scripts comprovat (index, estacio, alta)');

// 6) Secrets (INC-028, amb exclusions i fals positiu corregit)
const secretPatterns = [
  /AIza[0-9A-Za-z\-_]{20,}/,
  /BEGIN PRIVATE KEY/,
  /xox[baprs]-/,
  /ghp_[A-Za-z0-9]{20,}/,
  /api_key=[A-Za-z0-9]{16}\b/,
];
const SKIP_DIR_NAMES = new Set(['.git', 'node_modules', '.opencode']);
const SKIP_DIR_RELS = new Set(['docs/seguiment', 'safata']);
const SKIP_FILES = new Set(['tools/verificacio/verifica.mjs', 'tools/verificacio/verifica.ps1']);
const SCAN_EXTS = ['.js', '.html', '.json', '.gs', '.md', '.yml', '.yaml', '.ps1', '.css', '.txt', '.py'];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    const rel = path.relative(root, p).split(path.sep).join('/');
    if (e.isDirectory()) {
      if (SKIP_DIR_NAMES.has(e.name) || SKIP_DIR_RELS.has(rel)) continue;
      walk(p);
    } else if (!SKIP_FILES.has(rel) && SCAN_EXTS.includes(path.extname(e.name))) {
      const c = fs.readFileSync(p, 'utf8');
      for (const re of secretPatterns) {
        if (re.test(c)) warn(`Possible secret (${re}) a ${rel}`);
      }
    }
  }
}
walk(root);
ok('Escaneig bàsic de secrets');

console.log(`\n== Resum ==\nErrors: ${errors.length}  Avisos: ${warns.length}`);
process.exit(errors.length ? 1 : 0);
