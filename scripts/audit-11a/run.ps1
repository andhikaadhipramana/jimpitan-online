[CmdletBinding(DefaultParameterSetName='Start')]
param(
    [Parameter(Mandatory,ParameterSetName='Start')][ValidateSet('pagination-43','cache-107')][string]$Fixture,
    [Parameter(ParameterSetName='Start')][string]$JavaBin,
    [Parameter(Mandatory,ParameterSetName='Stop')][string]$StopSession
)
$ErrorActionPreference = 'Stop'
if ($PSCmdlet.ParameterSetName -eq 'Stop') {
    $session = (Resolve-Path -LiteralPath $StopSession).Path
    if ((Split-Path -Parent $session) -ne [IO.Path]::GetTempPath().TrimEnd('\') -or
        (Split-Path -Leaf $session) -notmatch '^jimpitan-audit-11a-[0-9a-f-]{36}$' -or
        !(Test-Path -LiteralPath "$session\ready.json" -PathType Leaf)) {
        throw 'Gunakan direktori sesi 11A yang tercetak pada saat start (setelah READY).'
    }
    New-Item -ItemType File -Path "$session\stop.request" -Force | Out-Null
    Write-Host 'Permintaan berhenti dibuat untuk launcher sesi ini. Tunggu pesan STOPPED di terminal start.'
    return
}
if ($JavaBin) { $env:Path = "$(Resolve-Path -LiteralPath $JavaBin);$env:Path" }
Get-Command java, node -ErrorAction Stop | Out-Null
node "$PSScriptRoot\launcher.js" $Fixture
if ($LASTEXITCODE) { exit $LASTEXITCODE }