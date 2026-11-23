$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

Write-Host "PAISARULE DUAL DEV LAUNCH"
Write-Host "Owner App + Developer Control Center"

# Never propagate the Admin token from an interactive shell
# into npm, Vite, compilation or the Owner App.
$env:PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN = $null
$env:ELECTRON_RUN_AS_NODE = $null

$build = Join-Path $root "node_modules\.bin\tsc.cmd"
if (-not (Test-Path $build)) {
    throw "TYPESCRIPT_EXECUTABLE_MISSING"
}

Write-Host "STEP 1/2: Compiling Electron entries"

& npm.cmd run electron:build

if ($LASTEXITCODE -ne 0) {
    throw "ELECTRON_BUILD_FAILED"
}

foreach ($entry in @(
    "dist-electron\main.js",
    "dist-electron\developerControlCenterMain.js"
)) {
    if (-not (Test-Path $entry)) {
        throw ("COMPILED_ENTRY_MISSING: {0}" -f $entry)
    }
}

Write-Host "STEP 2/2: Launching Vite + both Electron apps"

$concurrent = Join-Path $root "node_modules\.bin\concurrently.cmd"

& $concurrent -k `
    "vite" `
    "powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/startPaisaruleOwnerDev.ps1" `
    "powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/startPaisaruleControlDev.ps1"

exit $LASTEXITCODE