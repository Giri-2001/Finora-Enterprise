$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

# This is a separate Electron process from the Owner App.
# Only this process receives the decrypted Admin capability.

$env:PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN = $null
$env:ELECTRON_RUN_AS_NODE = $null

$secret = Join-Path $env:LOCALAPPDATA `
  "PAISARULE-PG17-ISOLATED-TEST\schema-validation-secrets\registration-admin-local-token.dpapi"

if (-not (Test-Path -LiteralPath $secret)) {
    throw "LOCAL_ADMIN_TOKEN_FILE_MISSING"
}

Add-Type -AssemblyName System.Security

$entropy = [Text.Encoding]::UTF8.GetBytes(
    "PAISARULE-C5-LOCAL-REGISTRATION-ADMIN-V1"
)

$plain = [Security.Cryptography.ProtectedData]::Unprotect(
    [IO.File]::ReadAllBytes($secret),
    $entropy,
    [Security.Cryptography.DataProtectionScope]::CurrentUser
)

try {
    $token = [Text.Encoding]::UTF8.GetString($plain)
}
finally {
    [Array]::Clear($plain,0,$plain.Length)
}

if ($token -cnotmatch '^[A-Za-z0-9_-]{43,128}$') {
    throw "ADMIN_TOKEN_INVALID"
}

$wait = Join-Path $root "node_modules\.bin\wait-on.cmd"
$electron = Join-Path $root "node_modules\electron\dist\electron.exe"
$entry = Join-Path $root "dist-electron\developerControlCenterMain.js"

& $wait "tcp:5173"

if ($LASTEXITCODE -ne 0) {
    throw "CONTROL_VITE_NOT_READY"
}

if (-not (Test-Path -LiteralPath $entry)) {
    throw "CONTROL_ENTRY_NOT_COMPILED"
}

$healthOk = $false

try {
    $health = Invoke-WebRequest `
        -Uri "http://127.0.0.1:55440/db-health" `
        -UseBasicParsing `
        -TimeoutSec 3

    $healthOk = $health.StatusCode -eq 200
}
catch {
    $healthOk = $false
}

if (-not $healthOk) {
    Write-Host "WARNING: Local Admin API 55440 unavailable"
    Write-Host "Control Center will start; Pending API may fail."
}

Write-Host "PAISARULE CONTROL CENTER START"
Write-Host "Admin token: DPAPI loaded; value hidden"

# Give token only to this Electron child process.
$env:PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN = $token

try {
    # PAISARULE_R11_C4_DEV_DIRECT_ENTRY
# This flag is set only inside the dedicated Control Center
# development launcher. It is not a packaged-app feature.
$env:PAISARULE_DEV_CONTROL_DIRECT_ENTRY = "1"

& $electron $entry
    $exitCode = $LASTEXITCODE
}
finally {
    $env:PAISARULE_DEV_CONTROL_DIRECT_ENTRY = $null
    $env:PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN = $null
    Remove-Variable token -ErrorAction SilentlyContinue
}

exit $exitCode