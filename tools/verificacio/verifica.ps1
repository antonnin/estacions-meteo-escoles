# Verificador del projecte (PowerShell, sense dependències)
# Comprova: JS (node --check si disponible), JSON, enllaços/assets locals, paritat bàsica, secrets.
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$errors = New-Object System.Collections.Generic.List[string]
$warns  = New-Object System.Collections.Generic.List[string]
function Add-Err($m) { $script:errors.Add($m); Write-Host "ERR  $m" -ForegroundColor Red }
function Add-Warn($m) { $script:warns.Add($m); Write-Host "WARN $m" -ForegroundColor Yellow }
function Add-Ok($m) { Write-Host "OK   $m" -ForegroundColor Green }

Write-Host "== Verificació Estacions Meteorològiques en Xarxa ==" -ForegroundColor Cyan
Write-Host "Root: $root"

# 1) JS syntax
$jsFiles = Get-ChildItem -Path (Join-Path $root 'js') -Filter *.js -File | Sort-Object Name
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  $nodeExe = "C:\Program Files\nodejs\node.exe"
  if (Test-Path $nodeExe) { $node = @{ Source = $nodeExe } }
}
if ($node) {
  foreach ($f in $jsFiles) {
    $out = & $node.Source --check $f.FullName 2>&1
    if ($LASTEXITCODE -ne 0) { Add-Err "JS syntax: $($f.Name): $out" } else { Add-Ok "JS syntax: $($f.Name)" }
  }
} else {
  Add-Warn "Node no trobat: s'omet la comprovació de sintaxi JS (instal·la Node o afegeix-lo al PATH)."
}

# 2) JSON
$jsonFiles = @('data/stations.json','data/recursos.json','data/congressos.json','package.json')
foreach ($rel in $jsonFiles) {
  $p = Join-Path $root $rel
  if (-not (Test-Path $p)) { Add-Err "JSON manca: $rel"; continue }
  try { Get-Content -Raw -Encoding UTF8 $p | ConvertFrom-Json | Out-Null; Add-Ok "JSON vàlid: $rel" }
  catch { Add-Err "JSON invàlid: $rel -> $($_.Exception.Message)" }
}

# 3) Referències locals en HTML/JS/JSON (src/href/url simples)
function Check-Ref($fromFile, $ref) {
  if (-not $ref) { return }
  if ($ref -match '^(https?:|mailto:|data:|#|javascript:)') { return }
  $clean = $ref.Split('#')[0].Split('?')[0]
  if (-not $clean) { return }
  $base = Split-Path $fromFile -Parent
  $candidate = Join-Path $base $clean
  if (-not (Test-Path $candidate)) {
    $candidate2 = Join-Path $root $clean
    if (-not (Test-Path $candidate2)) { Add-Err "Referència trencada: $([System.IO.Path]::GetFileName($fromFile)) -> $ref" }
  }
}

$htmlFiles = Get-ChildItem -Path $root -Filter *.html -File
foreach ($f in $htmlFiles) {
  $c = Get-Content -Raw -Encoding UTF8 $f.FullName
  $matches = [regex]::Matches($c, '(?:src|href)\s*=\s*"([^"]+)"')
  foreach ($m in $matches) { Check-Ref $f.FullName $m.Groups[1].Value }
}
Add-Ok "Referències HTML comprovades ($($htmlFiles.Count) fitxers)"

# 4) recursos.json i congressos.json: fitxers apuntats existeixen
try {
  $rec = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'data/recursos.json') | ConvertFrom-Json
  foreach ($g in $rec.guides) {
    foreach ($p in $g.parts) {
      if ($p.url -and $p.url -notmatch '^https?:') {
        $purl = Join-Path $root $p.url
        if (-not (Test-Path $purl)) { Add-Err "recursos.json: falta fitxer $($p.url) (guia $($g.id))" }
      }
    }
    foreach ($d in ($g.docs | ForEach-Object { $_ })) {
      # docs externs: només avis si semblen locals
      if ($d.url -and $d.url -notmatch '^https?:') { if (-not (Test-Path (Join-Path $root $d.url))) { Add-Err "recursos.json doc local no trobat: $($d.url)" } }
    }
  }
  Add-Ok "recursos.json: URLs locals comprovades"
} catch { Add-Warn "No s'ha pogut validar recursos.json en detall: $($_.Exception.Message)" }

try {
  $con = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'data/congressos.json') | ConvertFrom-Json
  foreach ($p in $con.posters) {
    foreach ($k in @('pdf','preview')) { if ($p.$k) { if (-not (Test-Path (Join-Path $root $p.$k))) { Add-Err "congressos.json: falta $($p.$k)" } } }
  }
  Add-Ok "congressos.json: assets comprovats"
} catch { Add-Warn "No s'ha pogut validar congressos.json: $($_.Exception.Message)" }

# 5) Paritat bàsica detectFieldType / detectType_
$boards = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'js/boards.js')
$codegs = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'apps-script/Code.gs')
$types = @('temperature','humidity','pressure','altitude','wind','rain','uv','battery','light','dust','signal')
foreach ($t in $types) {
  if ($boards -notmatch "'$t'") { Add-Warn "boards.js no conté tipus '$t'" }
  if ($codegs -notmatch "'$t'") { Add-Warn "Code.gs no conté tipus '$t'" }
}
Add-Ok "Paritat de tipus (comprovació bàsica)"

# 6) Secrets evidents
$secretPatterns = @('AIza[0-9A-Za-z\-_]{20,}', 'BEGIN PRIVATE KEY', 'xox[baprs]-', 'ghp_[A-Za-z0-9]{20,}')
$scanFiles = Get-ChildItem -Path $root -Recurse -File | Where-Object { $_.FullName -notmatch '\\.git\\' -and $_.Extension -in '.js','.html','.json','.gs','.md','.yml','.yaml' }
foreach ($f in $scanFiles) {
  $c = Get-Content -Raw -Encoding UTF8 $f.FullName -ErrorAction SilentlyContinue
  foreach ($p in $secretPatterns) { if ($c -match $p) { Add-Warn "Possible secret ($p) a $($f.FullName.Substring($root.Path.Length+1))" } }
}
Add-Ok "Escaneig bàsic de secrets"

# Resum
Write-Host "" 
Write-Host "== Resum ==" -ForegroundColor Cyan
Write-Host "Errors: $($errors.Count)  Avisos: $($warns.Count)"
if ($errors.Count -gt 0) { exit 1 } else { exit 0 }
