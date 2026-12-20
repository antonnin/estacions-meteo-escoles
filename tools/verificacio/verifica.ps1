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

# 2) JSON (INC-048: també el fragment de la plantilla de guia si existeix)
$jsonFiles = @('data/stations.json','data/recursos.json','data/congressos.json','package.json')
$fragmentJson = 'docs/plantilla-guia/recursos-fragment.json'
if (Test-Path (Join-Path $root $fragmentJson)) { $jsonFiles += $fragmentJson }
foreach ($rel in $jsonFiles) {
  $p = Join-Path $root $rel
  if (-not (Test-Path $p)) { Add-Err "JSON manca: $rel"; continue }
  try { Get-Content -Raw -Encoding UTF8 $p | ConvertFrom-Json | Out-Null; Add-Ok "JSON vàlid: $rel" }
  catch { Add-Err "JSON invàlid: $rel -> $($_.Exception.Message)" }
}

# 3) Referències locals en HTML/CSS/JS (src/href/url/fetch simples)
function Check-Ref($fromFile, $ref) {
  if (-not $ref) { return }
  $ref = $ref.Trim()
  if ($ref -match '^javascript:') {
    Add-Err "Referència javascript: no permesa: $([System.IO.Path]::GetFileName($fromFile)) -> $ref"
    return
  }
  if ($ref -match '^(https?:|mailto:|data:|#)') { return }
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
    if ($ref -match '^javascript:') { Add-Err "Referència javascript: no permesa: css/$($f.Name) -> url($ref)"; continue }
    if ($ref -match '^(https?:|data:|#|mailto:)') { continue }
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

# 5b) Paritat CONTACT_TOPICS <-> contacte.html (INC-048)
function Get-JsStringArray($src, $name) {
  $bm = [regex]::Match($src, "$name\s*=\s*\[([\s\S]*?)\];")
  if (-not $bm.Success) { return $null }
  $list = New-Object System.Collections.Generic.List[string]
  foreach ($m in [regex]::Matches($bm.Groups[1].Value, "'((?:\\.|[^'\\])*)'")) {
    $val = $m.Groups[1].Value -replace "\\'", "'" -replace '\\\\', '\'
    $list.Add($val)
  }
  return ,$list
}
$topicsGs = Get-JsStringArray $codegs 'CONTACT_TOPICS'
$contact = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'contacte.html')
$sel = [regex]::Match($contact, "(?is)<select\b[^>]*\bid\s*=\s*[""']cTopic[""'][^>]*>([\s\S]*?)</select>")
if ($null -eq $topicsGs) {
  Add-Err "Paritat CONTACT_TOPICS: no s'han pogut extreure de apps-script/Code.gs"
} elseif (-not $sel.Success) {
  Add-Err "Paritat CONTACT_TOPICS: no s'ha trobat el select #cTopic a contacte.html"
} else {
  $topicsHtml = New-Object System.Collections.Generic.List[string]
  foreach ($m in [regex]::Matches($sel.Groups[1].Value, "(?is)<option\b([^>]*)>([\s\S]*?)</option>")) {
    $attrs = $m.Groups[1].Value
    $valM = [regex]::Match($attrs, "\bvalue\s*=\s*(?:""([^""]*)""|'([^']*)')")
    if ($valM.Success) {
      $opt = if ($valM.Groups[1].Success) { $valM.Groups[1].Value } else { $valM.Groups[2].Value }
    } else {
      $opt = [System.Net.WebUtility]::HtmlDecode(($m.Groups[2].Value -replace '<[^>]*>', '')).Trim()
    }
    $topicsHtml.Add($opt)
  }
  $topicsDiff = $topicsGs.Count -ne $topicsHtml.Count
  if (-not $topicsDiff) {
    for ($i = 0; $i -lt $topicsGs.Count; $i++) {
      if ($topicsGs[$i] -ne $topicsHtml[$i]) { $topicsDiff = $true; break }
    }
  }
  if ($topicsDiff) {
    Add-Err "Paritat CONTACT_TOPICS: Code.gs [$($topicsGs -join ' | ')] no coincideix amb contacte.html [$($topicsHtml -join ' | ')]"
  } else {
    Add-Ok "Paritat CONTACT_TOPICS <-> contacte.html ($($topicsGs.Count) opcions)"
  }
}

# 5c) Paritat ALERT_LIMITS <-> FIELD_TYPES (INC-048)
function Get-ObjectKeys($src, $name) {
  $bm = [regex]::Match($src, "(?:var|const|let)\s+$name\s*=\s*\{([\s\S]*?)\n\};")
  if (-not $bm.Success) { return $null }
  $list = New-Object System.Collections.Generic.List[string]
  foreach ($m in [regex]::Matches($bm.Groups[1].Value, '([a-z][a-z0-9_]*)\s*:\s*\{')) { $list.Add($m.Groups[1].Value) }
  return ,$list
}
$fieldTypeKeys = Get-ObjectKeys $boards 'FIELD_TYPES'
$alertLimitKeys = Get-ObjectKeys $codegs 'ALERT_LIMITS'
if ($null -eq $fieldTypeKeys -or $fieldTypeKeys.Count -eq 0) {
  Add-Err "Paritat ALERT_LIMITS: FIELD_TYPES buit o absent a js/boards.js"
} elseif ($null -eq $alertLimitKeys) {
  Add-Err "Paritat ALERT_LIMITS: no s'ha pogut extreure ALERT_LIMITS de apps-script/Code.gs"
} else {
  $alertDiff = $false
  foreach ($k in $fieldTypeKeys) { if ($alertLimitKeys -notcontains $k) { Add-Err "Paritat ALERT_LIMITS: falta '$k' (definit a FIELD_TYPES)"; $alertDiff = $true } }
  foreach ($k in $alertLimitKeys) { if ($fieldTypeKeys -notcontains $k) { Add-Err "Paritat ALERT_LIMITS: clau desconeguda '$k' (no és a FIELD_TYPES)"; $alertDiff = $true } }
  if (-not $alertDiff) { Add-Ok "Paritat ALERT_LIMITS <-> FIELD_TYPES ($($fieldTypeKeys.Count) tipus)" }
}

# 5d) Accessibilitat HTML bàsica (INC-048)
$a11yFiles = @(Get-ChildItem -Path $root -Filter *.html -File)
$plantilla = Join-Path $root 'docs/plantilla-guia/plantilla-guia.html'
if (Test-Path $plantilla) { $a11yFiles += Get-Item $plantilla }
$a11yErr = $false
foreach ($f in $a11yFiles) {
  $rel = $f.FullName.Substring($root.Path.Length + 1)
  $c = Get-Content -Raw -Encoding UTF8 $f.FullName
  $h1Count = [regex]::Matches($c, '(?i)<h1\b').Count
  if ($h1Count -ne 1) { Add-Err "Accessibilitat: $rel ha de tenir exactament un <h1> (té $h1Count)"; $a11yErr = $true }
  foreach ($im in [regex]::Matches($c, '(?is)<img\b[^>]*>')) {
    if ($im.Value -notmatch '(?i)\balt\s*=') {
      $snippet = $im.Value.Substring(0, [Math]::Min(80, $im.Value.Length))
      Add-Err "Accessibilitat: $rel té un <img> sense alt: $snippet"
      $a11yErr = $true
    }
  }
}
$layout = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'js/layout.js')
$menuBtn = [regex]::Match($layout, '(?is)<button\b[^>]*mobile-menu-btn[^>]*>')
if (-not $menuBtn.Success) {
  Add-Err "Accessibilitat: js/layout.js no genera el botó mobile-menu-btn"
  $a11yErr = $true
} else {
  if ($menuBtn.Value -notmatch '(?i)\baria-expanded\b') { Add-Err "Accessibilitat: botó del menú a js/layout.js sense aria-expanded"; $a11yErr = $true }
  if ($menuBtn.Value -notmatch '(?i)\baria-controls\b') { Add-Err "Accessibilitat: botó del menú a js/layout.js sense aria-controls"; $a11yErr = $true }
}
$estacio = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'estacio.html')
if (($estacio -notmatch '(?i)\brole\s*=\s*["'']alert["'']') -or ($estacio -notmatch '(?i)\baria-live\s*=')) {
  Add-Err 'Accessibilitat: estacio.html ha de tenir role="alert" i aria-live en els estats'
  $a11yErr = $true
}
if (-not $a11yErr) { Add-Ok "Accessibilitat HTML comprovada ($($a11yFiles.Count) fitxers: h1/alt/menú/estats)" }

# 5e) Ordre de scripts a les pàgines principals (INC-048)
$expectedScripts = @{
  'index.html' = @('js/layout.js','js/config.js','js/boards.js','js/stations.js','js/thingspeak-service.js','js/catalonia-map.js')
  'estacio.html' = @('js/layout.js','js/config.js','js/boards.js','js/stations.js','js/thingspeak-service.js','js/history-service.js','js/data-source.js','js/data-storage.js','js/charts.js','js/dashboard.js')
  'alta.html' = @('js/layout.js','js/guia-nav.js','js/config.js','js/boards.js','js/alta.js')
}
$scriptErr = $false
foreach ($rel in @('index.html','estacio.html','alta.html')) {
  $c = Get-Content -Raw -Encoding UTF8 (Join-Path $root $rel)
  $actual = @()
  foreach ($m in [regex]::Matches($c, '(?is)<script\b[^>]*\bsrc\s*=\s*["'']([^"'']+)["''][^>]*>')) {
    $src = $m.Groups[1].Value
    if ($src -like 'js/*') { $actual += $src }
  }
  $expected = $expectedScripts[$rel]
  if (($actual -join '|') -ne ($expected -join '|')) {
    Add-Err "Ordre de scripts: $rel té [$($actual -join ', ')], esperat [$($expected -join ', ')]"
    $scriptErr = $true
  }
}
if (-not $scriptErr) { Add-Ok 'Ordre de scripts comprovat (index, estacio, alta)' }

# 6) Secrets evidents (INC-028, amb exclusions i fals positiu corregit)
$secretPatterns = @('AIza[0-9A-Za-z\-_]{20,}', 'BEGIN PRIVATE KEY', 'xox[baprs]-', 'ghp_[A-Za-z0-9]{20,}', 'api_key=[A-Za-z0-9]{16}\b')
$scanFiles = Get-ChildItem -Path $root -Recurse -File | Where-Object {
  $_.FullName -notmatch '\\(\.git|node_modules|\.opencode|docs\\seguiment|safata)\\' -and
  $_.FullName -notmatch '\\tools\\verificacio\\verifica\.(mjs|ps1)$' -and
  $_.Extension -in '.js','.html','.json','.gs','.md','.yml','.yaml','.ps1','.css','.txt','.py'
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
