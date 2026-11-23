$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

# Owner process must never receive the local Admin token.
$env:PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN = $null
$env:ELECTRON_RUN_AS_NODE = $null

$wait = Join-Path $root "node_modules\.bin\wait-on.cmd"
$electron = Join-Path $root "node_modules\electron\dist\electron.exe"

& $wait "tcp:5173"

if ($LASTEXITCODE -ne 0) {
    throw "OWNER_VITE_NOT_READY"
}

Write-Host "PAISARULE OWNER APP START"

& $electron $root

exit $LASTEXITCODE