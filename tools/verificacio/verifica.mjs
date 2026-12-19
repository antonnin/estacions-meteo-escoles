#!/usr/bin/env node
// Verificador del projecte (Node). Executa: node tools/verificacio/verifica.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const errors = [];
const warns = [];
const ok = (m) => console.log(`OK   ${m}`);
const err = (m) => { errors.push(m); console.log(`ERR  ${m}`); };
const warn = (m) => { warns.push(m); console.log(`WARN ${m}`); };

console.log('== Verificació Estacions Meteorològiques en Xarxa ==');
console.log(`Root: ${root}`);

// 1) JS syntax
const jsDir = path.join(root, 'js');
for (const f of fs.readdirSync(jsDir).filter(x => x.endsWith('.js')).sort()) {
  try { execSync(`node --check "${path.join(jsDir, f)}"`, { stdio: 'pipe' }); ok(`JS syntax: ${f}`); }
  catch (e) { err(`JS syntax: ${f}: ${e.stderr?.toString().trim() || e.message}`); }
}

// 2) JSON
for (const rel of ['data/stations.json','data/recursos.json','data/congressos.json','package.json']) {
  const p = path.join(root, rel);
  try { JSON.parse(fs.readFileSync(p, 'utf8')); ok(`JSON vàlid: ${rel}`); }
  catch (e) { err(`JSON invàlid: ${rel}: ${e.message}`); }
}

// 3) HTML local refs
const htmlFiles = fs.readdirSync(root).filter(f => f.endsWith('.html'));
for (const f of htmlFiles) {
  const c = fs.readFileSync(path.join(root, f), 'utf8');
  for (const m of c.matchAll(/(?:src|href)\s*=\s*"([^"]+)"/g)) {
    const ref = m[1];
    if (/^(https?:|mailto:|data:|#|javascript:)/.test(ref)) continue;
    const clean = ref.split('#')[0].split('?')[0];
    if (!clean) continue;
    const p1 = path.join(root, clean);
    const p2 = path.join(root, path.dirname(f), clean);
    if (!fs.existsSync(p1) && !fs.existsSync(p2)) err(`Referència trencada: ${f} -> ${ref}`);
  }
}
ok(`Referències HTML comprovades (${htmlFiles.length} fitxers)`);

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

// 5) Paritat tipus
const boards = fs.readFileSync(path.join(root,'js/boards.js'),'utf8');
const codegs = fs.readFileSync(path.join(root,'apps-script/Code.gs'),'utf8');
for (const t of ['temperature','humidity','pressure','altitude','wind','rain','uv','battery','light','dust','signal']) {
  if (!boards.includes(`'${t}'`)) warn(`boards.js no conté tipus '${t}'`);
  if (!codegs.includes(`'${t}'`)) warn(`Code.gs no conté tipus '${t}'`);
}
ok('Paritat de tipus (comprovació bàsica)');

// 6) Secrets
const secretPatterns = [/AIza[0-9A-Za-z\-_]{20,}/, /BEGIN PRIVATE KEY/, /xox[baprs]-/, /ghp_[A-Za-z0-9]{20,}/];
function walk(dir) { for (const e of fs.readdirSync(dir,{withFileTypes:true})) { const p=path.join(dir,e.name); if(e.name==='.git'||e.name==='node_modules') continue; if(e.isDirectory()) walk(p); else if(['.js','.html','.json','.gs','.md','.yml','.yaml','.ps1'].includes(path.extname(e.name))) {
  const c = fs.readFileSync(p,'utf8'); for (const re of secretPatterns) if (re.test(c)) warn(`Possible secret (${re}) a ${path.relative(root,p)}`);
}}}
walk(root); ok('Escaneig bàsic de secrets');

console.log(`\n== Resum ==\nErrors: ${errors.length}  Avisos: ${warns.length}`);
process.exit(errors.length ? 1 : 0);
