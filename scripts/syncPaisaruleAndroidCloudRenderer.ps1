param(
    [Parameter(Mandatory=$true)]
    [string]$RendererDirectory,
    [Parameter(Mandatory=$true)]
    [string]$BridgeFile,
    [Parameter(Mandatory=$true)]
    [string]$Destination
)

$ErrorActionPreference = 'Stop'

if (Test-Path -LiteralPath $Destination) {
    throw 'Use a new staging directory'
}

Copy-Item -LiteralPath $RendererDirectory `
    -Destination $Destination -Recurse

$name = 'paisarule-android-bridge.R198V57S.js'

Copy-Item -LiteralPath $BridgeFile `
    -Destination (Join-Path $Destination $name)

$appearanceName = "paisarule-android-appearance.R198V57SKI.js"

$appearanceFile = Join-Path `
    (Split-Path -Parent $BridgeFile) `
    $appearanceName

if (-not (Test-Path -LiteralPath $appearanceFile)) {
    throw 'Original Android appearance adapter missing'
}

Copy-Item -LiteralPath $appearanceFile `
    -Destination (Join-Path $Destination $appearanceName)

$tag = '<script src="./paisarule-android-bridge.R198V57S.js"></script>' +
    "`r`n" +
    '<script src="./' + $appearanceName + '"></script>'
$anchor = '<script type="module"'
$utf8 = New-Object System.Text.UTF8Encoding($false)

foreach ($entry in @(
    'index.html',
    'index.paisarule-web.html'
)) {

    $file = Join-Path $Destination $entry
    $html = [IO.File]::ReadAllText($file)

    if ($html.Contains($name)) {
        throw "Duplicate Android adapter: $entry"
    }

    if ([regex]::Matches(
            $html,
            [regex]::Escape($anchor)
        ).Count -ne 1) {
        throw "Invalid module anchor: $entry"
    }

    [IO.File]::WriteAllText(
        $file,
        $html.Replace($anchor,($tag+"`r`n"+$anchor)),
        $utf8
    )
}