param(
    [Parameter(Mandatory=$true)]
    [string]$Runtime,

    [Parameter(Mandatory=$true)]
    [string]$BaseConfig,

    [Parameter(Mandatory=$true)]
    [string]$Output
)

$ErrorActionPreference = 'Stop'

$repo = [IO.Path]::GetFullPath(
    (Join-Path $PSScriptRoot '..\..')
)

$utf8 = New-Object System.Text.UTF8Encoding($false)

$rootPackage = Get-Content -LiteralPath (
    Join-Path $repo 'package.json'
) -Raw | ConvertFrom-Json

$version = [string]$rootPackage.version

if ($version -notmatch '^\d+\.\d+\.\d+$') {
    throw 'Unsupported master release version'
}

$runtimePackage = Get-Content -LiteralPath (
    Join-Path $Runtime 'resources\app\package.json'
) -Raw | ConvertFrom-Json

$runtimeExe = Join-Path $Runtime 'PAISARULE.exe'

if ($runtimePackage.version -ne $version) {
    throw 'Runtime package version mismatch'
}

$runtimeInfo = [Diagnostics.FileVersionInfo]::GetVersionInfo(
    $runtimeExe
)

$expectedNumeric = [version]($version + '.0')

$actualFileNumeric = [version](
    '{0}.{1}.{2}.{3}' -f
        $runtimeInfo.FileMajorPart,
        $runtimeInfo.FileMinorPart,
        $runtimeInfo.FileBuildPart,
        $runtimeInfo.FilePrivatePart
)

$actualProductNumeric = [version](
    '{0}.{1}.{2}.{3}' -f
        $runtimeInfo.ProductMajorPart,
        $runtimeInfo.ProductMinorPart,
        $runtimeInfo.ProductBuildPart,
        $runtimeInfo.ProductPrivatePart
)

if (
    $runtimeInfo.FileVersion -cne $version -or
    $runtimeInfo.ProductVersion -cne $version
) {
    throw 'Runtime executable display version mismatch'
}

if (
    $actualFileNumeric -ne $expectedNumeric -or
    $actualProductNumeric -ne $expectedNumeric
) {
    throw 'Runtime executable numeric version mismatch'
}

Write-Host "RUNTIME_DISPLAY_VERSION=$version"
Write-Host "RUNTIME_NUMERIC_VERSION=$expectedNumeric"

$policyPath = Join-Path $PSScriptRoot `
    'nsis-release-policy.json'

$policy = Get-Content -LiteralPath `
    $policyPath -Raw | ConvertFrom-Json

$config = Get-Content -LiteralPath `
    $BaseConfig -Raw | ConvertFrom-Json

if (
    $policy.appId -ne 'com.paisarule.cloud' -or
    $policy.productName -ne 'PAISARULE' -or
    $policy.nsis.guid -ne
        '1143659f-4415-5aaf-8532-b922690ce3ce' -or
    $config.appId -ne $policy.appId -or
    $config.productName -ne $policy.productName -or
    $config.nsis.guid -ne $policy.nsis.guid
) {
    throw 'Installer identity mismatch'
}

$include = Join-Path $repo `
    $policy.nsis.include

$expectedInclude = Join-Path $PSScriptRoot `
    'update-confirmation.nsh'

if (
    [IO.Path]::GetFullPath($include) -ne
    [IO.Path]::GetFullPath($expectedInclude)
) {
    throw 'Permanent NSIS include mismatch'
}

$source = [IO.File]::ReadAllText($include)

if (
    -not $source.Contains('${VERSION}') -or
    -not $source.Contains('${VersionCompare}') -or
    -not $source.Contains('TaskDialogIndirect') -or
    $source -match 'version \d+\.\d+\.\d+'
) {
    throw 'Permanent version policy missing'
}

if (Test-Path -LiteralPath $Output) {

    if (@(
        Get-ChildItem -LiteralPath $Output -Force
    ).Count -gt 0) {
        throw 'Output directory must be empty'
    }
}
else {
    New-Item -ItemType Directory `
        -Path $Output | Out-Null
}

$config.nsis = $policy.nsis
$config.nsis.include = $include

$config.directories.output = $Output

if (-not $config.extraMetadata) {

    $config | Add-Member `
        -NotePropertyName extraMetadata `
        -NotePropertyValue ([pscustomobject]@{}) `
        -Force
}

$config.extraMetadata | Add-Member `
    -NotePropertyName version `
    -NotePropertyValue $version `
    -Force

$generatedConfig = Join-Path (
    Split-Path $Output -Parent
) "installer-config-$version.json"

[IO.File]::WriteAllText(
    $generatedConfig,
    ($config | ConvertTo-Json -Depth 30),
    $utf8
)

$builder = Join-Path $repo `
    'node_modules\electron-builder\cli.js'

$node = (Get-Command node.exe).Source

$oldLocation = Get-Location
$oldPreference = $ErrorActionPreference

try {

    Set-Location -LiteralPath $repo

    $ErrorActionPreference = 'Continue'

    & $node $builder `
        --win nsis `
        --x64 `
        --prepackaged $Runtime `
        --config $generatedConfig 2>&1 |
            ForEach-Object {
                $_.ToString()
            } |
            Write-Host

    $exit = $LASTEXITCODE
}
finally {

    $ErrorActionPreference = $oldPreference

    Set-Location $oldLocation
}

if ($exit -ne 0) {
    throw "NSIS packaging failed: $exit"
}

Write-Host "MASTER_VERSION=$version"
Write-Host "GENERATED_CONFIG=$generatedConfig"
Write-Host "PASS: Permanent packaging entry completed"