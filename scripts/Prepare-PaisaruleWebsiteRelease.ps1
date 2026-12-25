[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$SiteDirectory,

    [Parameter(Mandatory = $true)]
    [string]$RendererDirectory,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[A-Fa-f0-9]{64}$')]
    [string]$ExpectedEntrySha256,

    [switch]$VerifyOnly
)

$ErrorActionPreference = 'Stop'

function Assert-Release($condition, [string]$message) {
    if (-not $condition) {
        throw $message
    }
}

function Get-ReleaseSha([string]$path) {
    (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
}

$site = (Resolve-Path -LiteralPath $SiteDirectory).Path
$renderer = (Resolve-Path -LiteralPath $RendererDirectory).Path

Assert-Release (
    $site -ne $renderer
) 'RELEASE_AND_RENDERER_MUST_BE_SEPARATE'

$guard = Join-Path $PSScriptRoot `
    'Sync-PaisaruleWebsiteRoot.ps1'

Assert-Release (
    Test-Path -LiteralPath $guard -PathType Leaf
) 'WEBSITE_ROOT_GUARD_REQUIRED'

$entry = Join-Path $renderer 'index.paisarule-web.html'
$releaseEntry = Join-Path $site 'index.paisarule-web.html'
$headers = Join-Path $site '_headers'

Assert-Release (
    (Get-ReleaseSha $entry) -eq $ExpectedEntrySha256
) 'WEBSITE_RENDERER_ENTRY_HASH_MISMATCH'

Assert-Release (
    (Get-ReleaseSha $releaseEntry) -eq $ExpectedEntrySha256
) 'WEBSITE_RELEASE_ENTRY_HASH_MISMATCH'

Assert-Release (
    Test-Path -LiteralPath $headers -PathType Leaf
) 'WEBSITE_HEADERS_REQUIRED'

$originalHeaders = [IO.File]::ReadAllText($headers)
$updatedHeaders = $originalHeaders

foreach ($route in @(
    '/',
    '/index.html',
    '/index.paisarule-web.html'
)) {
    $routePattern = '(?m)^' +
        [regex]::Escape($route) +
        '[ \t]*\r?$'

    $routeCount = [regex]::Matches(
        $updatedHeaders,
        $routePattern
    ).Count

    $policyPattern = '(?im)^' +
        [regex]::Escape($route) +
        '[ \t]*\r?\n[ \t]+Cache-Control:[ \t]*no-cache[ \t]*\r?$'

    if ($routeCount -eq 0 -and
        -not $VerifyOnly -and
        $route -eq '/index.paisarule-web.html') {

        $updatedHeaders =
            $updatedHeaders.TrimEnd("`r", "`n") +
            "`r`n`r`n" +
            $route +
            "`r`n  Cache-Control: no-cache`r`n"
    }

    Assert-Release (
        [regex]::Matches(
            $updatedHeaders,
            $routePattern
        ).Count -eq 1 -and
        [regex]::Matches(
            $updatedHeaders,
            $policyPattern
        ).Count -eq 1
    ) "INVALID_ENTRY_CACHE_POLICY: $route"
}

Assert-Release (
    $updatedHeaders -match
    '(?im)^/assets/\*[ \t]*\r?\n[ \t]+Cache-Control:[ \t]*public,[ \t]*max-age=31536000,[ \t]*immutable[ \t]*\r?$'
) 'IMMUTABLE_ASSET_CACHE_POLICY_REQUIRED'

$headerBackup = $null
$headerTemp = $null

try {
    if ($updatedHeaders -cne $originalHeaders) {

        Assert-Release (
            -not $VerifyOnly
        ) 'VERIFY_ONLY_HEADER_CHANGE_DENIED'

        $headerTemp = Join-Path $site (
            '.headers-' +
            [Guid]::NewGuid().ToString('N') +
            '.tmp'
        )

        $headerBackup = Join-Path $site (
            '.headers-' +
            [Guid]::NewGuid().ToString('N') +
            '.bak'
        )

        $utf8 = New-Object Text.UTF8Encoding($false)

        [IO.File]::WriteAllText(
            $headerTemp,
            $updatedHeaders,
            $utf8
        )

        [IO.File]::Replace(
            $headerTemp,
            $headers,
            $headerBackup
        )
    }

    if (-not $VerifyOnly) {
        $sync = & $guard `
            -SiteDirectory $site `
            -RendererDirectory $renderer `
            -ExpectedEntrySha256 $ExpectedEntrySha256

        Assert-Release (
            $sync.result -ceq 'PASS'
        ) 'WEBSITE_ROOT_SYNC_FAILED'
    }

    $verified = & $guard `
        -SiteDirectory $site `
        -RendererDirectory $renderer `
        -ExpectedEntrySha256 $ExpectedEntrySha256 `
        -VerifyOnly

    Assert-Release (
        $verified.result -ceq 'PASS' -and
        $verified.rootParity -ceq 'PASS' -and
        $verified.nativeEntryExcluded -ceq 'PASS'
    ) 'WEBSITE_FINAL_ROOT_VERIFICATION_FAILED'

    [pscustomobject]@{
        result = 'PASS'
        siteDirectory = $site
        rendererDirectory = $renderer
        rootParity = 'PASS'
        entrySha256 = $verified.entrySha256
        module = $verified.module
        verifiedAssets = $verified.verifiedAssets
        cachePolicy = $verified.cachePolicy
        nativeEntryExcluded = 'PASS'
        verifyOnly = [bool]$VerifyOnly
    }
}
catch {
    if ($headerBackup -and
        (Test-Path -LiteralPath $headerBackup)) {

        [IO.File]::Copy(
            $headerBackup,
            $headers,
            $true
        )
    }

    throw
}
finally {
    foreach ($temporary in @(
        $headerTemp,
        $headerBackup
    )) {
        if ($temporary -and
            (Test-Path -LiteralPath $temporary)) {

            Remove-Item -LiteralPath $temporary -Force
        }
    }
}