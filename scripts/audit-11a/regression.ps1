param([string]$JavaBin, [ValidateSet('all','rules','payments','audit')][string]$Suite = 'all')
$ErrorActionPreference = 'Stop'
if ($JavaBin) { $env:Path = "$(Resolve-Path -LiteralPath $JavaBin);$env:Path" }
Get-Command java, node -ErrorAction Stop | Out-Null
$ports = @(18080,19099,14400,14500,19150)
foreach ($port in $ports) {
    if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { throw "Port regresi $port sedang dipakai." }
}
foreach ($key in 'GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT','FIREBASE_PROJECT','FIREBASE_CONFIG','FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST','FIREBASE_EMULATOR_HUB') {
    if (Test-Path "Env:$key") { throw "Hapus $key di terminal baru sebelum menjalankan regresi." }
}
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$sandbox = Join-Path ([IO.Path]::GetTempPath()) ('jimpitan-11a-regression-' + [guid]::NewGuid())
New-Item -ItemType Directory $sandbox | Out-Null
Copy-Item "$root\firestore.rules","$root\firestore.indexes.json" -Destination $sandbox
$config = Get-Content -Raw "$root\firebase.audit-test.json" | ConvertFrom-Json
$config.emulators | Add-Member NoteProperty auth @{host='127.0.0.1';port=19099}
$config | ConvertTo-Json -Depth 10 | Set-Content -Encoding ASCII "$sandbox\firebase.json"
$env:TEMP = $env:TMP = $sandbox
$env:CI = 'true'
$env:FIREBASE_CLI_DISABLE_USAGE_REPORTING = 'true'
$env:FIREBASE_TOKEN = ''
$cli = "$root\node_modules\firebase-tools\lib\bin\firebase.js"
Write-Host "Log regresi: $sandbox"
Push-Location $sandbox
try {
    $env:NODE_TEST_REPORTER = 'tap'
    if ($Suite -eq 'all') {
        npm.cmd --prefix "$root" test > unit.log
        if ($LASTEXITCODE) { throw 'Suite unit gagal.' }
    }
    foreach ($entry in @(
        @{Name='rules'; Only='firestore'; Tests=@('firestore.test.js')},
        @{Name='payments'; Only='auth,firestore'; Tests=@('payment.integration.test.js','payment.retry.test.js')},
        @{Name='audit'; Only='firestore'; Tests=@('audit.integration.test.js')}
    )) {
        if ($Suite -ne 'all' -and $Suite -ne $entry.Name) { continue }
        $cmd = 'node --test --test-reporter=tap ' + (($entry.Tests | ForEach-Object { '"' + "$root\tests\$_" + '"' }) -join ' ')
        node $cli emulators:exec --non-interactive --config firebase.json --project demo-jimpitan-audit-test --only $entry.Only $cmd > "$($entry.Name).log"
        if ($LASTEXITCODE) { throw "Suite $($entry.Name) gagal. Lihat $sandbox\$($entry.Name).log" }
    }
    Select-String -Path *.log -Pattern '^# (tests|pass|fail|skipped) '
} finally { Pop-Location }