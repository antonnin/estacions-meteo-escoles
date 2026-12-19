# Verificador del projecte (PowerShell, sense dependències)
# Comprova: JS (node --check obligatori), JSON, enllaços/assets locals (HTML/CSS/JS), paritat de regles, secrets.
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
  $candidates = @("C:\Program Files\nodejs\node.exe")
  $localNodeDir = Join-Path $env:LOCALAPPDATA 'Programs\nodejs'
  if (Test-Path $localNodeDir) {
    $candidates += Get-ChildItem -Path $localNodeDir -Filter node.exe -Recurse -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | ForEach-Object { $_.FullName }
  }
  foreach ($cand in $candidates) { if (Test-Path $cand) { $node = @{ Source = $cand }; break } }
}
if ($node) {
  foreach ($f in $jsFiles) {
    $out = & $node.Source --check $f.FullName 2>&1
    if ($LASTEXITCODE -ne 0) { Add-Err "JS syntax: $($f.Name): $out" } else { Add-Ok "JS syntax: $($f.Name)" }
  }
} else {
  Add-Err "Node no trobat: no es pot comprovar la sintaxi JS (instal·la Node o afegeix-lo al PATH)."
}

# 2) JSON
$jsonFiles = @('data/stations.json','data/recursos.json','data/congressos.json','package.json')
foreach ($rel in $jsonFiles) {
  $p = Join-Path $root $rel
  if (-not (Test-Path $p)) { Add-Err "JSON manca: $rel"; continue }
  try { Get-Content -Raw -Encoding UTF8 $p | ConvertFrom-Json | Out-Null; Add-Ok "JSON vàlid: $rel" }
  catch { Add-Err "JSON invàlid: $rel -> $($_.Exception.Message)" }
}

# 3) Referències locals en HTML/CSS/JS (src/href/url/fetch simples)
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
  $matches = [regex]::Matches($c, '(?:src|href)\s*=\s*(?:"([^"]+)"|''([^'']+)'')')
  foreach ($m in $matches) {
    $ref = if ($m.Groups[1].Success) { $m.Groups[1].Value } else { $m.Groups[2].Value }
    Check-Ref $f.FullName $ref
  }
}
Add-Ok "Referències HTML comprovades ($($htmlFiles.Count) fitxers)"

$cssFiles = Get-ChildItem -Path (Join-Path $root 'css') -Filter *.css -File -ErrorAction SilentlyContinue | Sort-Object Name
foreach ($f in $cssFiles) {
  $c = Get-Content -Raw -Encoding UTF8 $f.FullName
  $matches = [regex]::Matches($c, 'url\(\s*(?:"([^"]*)"|''([^'']*)''|([^)''"\s]+))\s*\)')
  foreach ($m in $matches) {
    $ref = ($m.Groups[1].Value + $m.Groups[2].Value + $m.Groups[3].Value).Trim()
    if (-not $ref) { continue }
    if ($ref -match '^(https?:|data:|#|javascript:|mailto:)') { continue }
    $clean = $ref.Split('#')[0].Split('?')[0]
    if (-not $clean) { continue }
    if (-not (Test-Path (Join-Path $root $clean)) -and -not (Test-Path (Join-Path (Split-Path $f.FullName -Parent) $clean))) {
      Add-Err "Referència trencada: css/$($f.Name) -> url($ref)"
    }
  }
}
Add-Ok "Referències CSS comprovades ($($cssFiles.Count) fitxers)"

$fetchCount = 0
foreach ($f in $jsFiles) {
  $c = Get-Content -Raw -Encoding UTF8 $f.FullName
  $matches = [regex]::Matches($c, '\bfetch\(\s*([''"])([^''"]+)\1')
  foreach ($m in $matches) {
    $ref = $m.Groups[2].Value
    if ($ref -match '^(https?:|data:|blob:)') { continue }
    $clean = $ref.Split('#')[0].Split('?')[0]
    if (-not $clean) { continue }
    $fetchCount++
    if (-not (Test-Path (Join-Path $root $clean))) { Add-Err "Referència trencada: js/$($f.Name) -> fetch($ref)" }
  }
}
Add-Ok "Referències fetch locals comprovades ($fetchCount rutes)"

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

# 5) Paritat real de regles detectFieldType / detectType_ (INC-008)
$boards = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'js/boards.js')
$codegs = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'apps-script/Code.gs')
function Get-Rules($src, $label) {
  $bm = [regex]::Match($src, 'rules\s*=\s*\[([\s\S]*?)\];')
  if (-not $bm.Success) { Add-Err "Paritat: no s'han pogut extreure les regles de $label"; return $null }
  $list = New-Object System.Collections.Generic.List[string]
  foreach ($m in [regex]::Matches($bm.Groups[1].Value, '\[\s*''([^'']+)''\s*,\s*/(.+?)/([a-z]*)\s*\]')) {
    $list.Add("$($m.Groups[1].Value)|$($m.Groups[2].Value)|$($m.Groups[3].Value)")
  }
  if ($list.Count -eq 0) { Add-Err "Paritat: cap regla extreta de $label"; return $null }
  return ,$list
}
$rulesBoards = Get-Rules $boards 'js/boards.js (detectFieldType)'
$rulesCodegs = Get-Rules $codegs 'apps-script/Code.gs (detectType_)'
if ($null -ne $rulesBoards -and $null -ne $rulesCodegs) {
  $divergent = $false
  $max = [Math]::Max($rulesBoards.Count, $rulesCodegs.Count)
  for ($i = 0; $i -lt $max; $i++) {
    $a = if ($i -lt $rulesBoards.Count) { $rulesBoards[$i] } else { '(cap)' }
    $b = if ($i -lt $rulesCodegs.Count) { $rulesCodegs[$i] } else { '(cap)' }
    if ($a -ne $b) {
      Add-Err "Paritat regles: divergència a la posició $i (boards.js: $a; Code.gs: $b)"
      $divergent = $true
    }
  }
  if (-not $divergent) { Add-Ok "Paritat real de regles detectFieldType / detectType_ ($($rulesBoards.Count) regles)" }
}

# 6) Secrets evidents (INC-028, amb exclusions i fals positiu corregit)
$secretPatterns = @('AIza[0-9A-Za-z\-_]{20,}', 'BEGIN PRIVATE KEY', 'xox[baprs]-', 'ghp_[A-Za-z0-9]{20,}', 'api_key=[A-Za-z0-9]{16}\b')
$scanFiles = Get-ChildItem -Path $root -Recurse -File | Where-Object {
  $_.FullName -notmatch '\\(\.git|node_modules|\.opencode|docs\\seguiment|safata)\\' -and
  $_.FullName -notmatch '\\tools\\verificacio\\verifica\.(mjs|ps1)$' -and
  $_.Extension -in '.js','.html','.json','.gs','.md','.yml','.yaml','.ps1','.css'
}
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
