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

function Get-RootSha([string]$path) {
    return (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
}

function Assert-Root($condition, [string]$message) {
    if (-not $condition) {
        throw $message
    }
}

$site = (Resolve-Path -LiteralPath $SiteDirectory).Path
$renderer = (Resolve-Path -LiteralPath $RendererDirectory).Path

Assert-Root (
    (Get-Item -LiteralPath $site).PSIsContainer -and
    (Get-Item -LiteralPath $renderer).PSIsContainer
) 'WEBSITE_DIRECTORY_REQUIRED'

$source = Join-Path $renderer 'index.paisarule-web.html'
$entry = Join-Path $site 'index.paisarule-web.html'
$root = Join-Path $site 'index.html'

Assert-Root (
    Test-Path -LiteralPath $source -PathType Leaf
) 'WEBSITE_RENDERER_ENTRY_REQUIRED'

Assert-Root (
    Test-Path -LiteralPath $entry -PathType Leaf
) 'WEBSITE_RELEASE_ENTRY_REQUIRED'

Assert-Root (
    (Get-RootSha $source) -eq $ExpectedEntrySha256
) 'WEBSITE_RENDERER_HASH_MISMATCH'

Assert-Root (
    (Get-RootSha $entry) -eq $ExpectedEntrySha256
) 'WEBSITE_RELEASE_ENTRY_HASH_MISMATCH'

$html = [IO.File]::ReadAllText($source)

Assert-Root (
    $html -notmatch 'paisarule-android-bridge' -and
    $html -notmatch 'paisarule-android-appearance'
) 'NATIVE_ANDROID_ENTRY_DENIED'

$modulePattern = '(?is)<script\b(?=[^>]*\btype\s*=\s*["'']module["''])(?=[^>]*\bsrc\s*=\s*["'']([^"'']+)["''])[^>]*>'

$modules = [regex]::Matches($html, $modulePattern)

Assert-Root (
    $modules.Count -eq 1
) 'WEBSITE_MODULE_ENTRY_NOT_UNIQUE'

$module = $modules[0].Groups[1].Value

Assert-Root (
    $module -match '^(?:/|\./)?assets/[A-Za-z0-9_.-]+\.js$'
) 'INVALID_WEBSITE_MODULE_ENTRY'

$moduleRelative = $module -replace '^(?:/|\./)', ''

$references = @(
    [regex]::Matches(
        $html,
        '(?i)(?:src|href)\s*=\s*["'']((?:/|\./)?assets/[^"'']+)["'']'
    ) | ForEach-Object {
        $_.Groups[1].Value -replace '^(?:/|\./)', ''
    }
)

$references = @(
    ($references + $moduleRelative) |
        Sort-Object -Unique
)

foreach ($reference in $references) {

    Assert-Root (
        $reference -match '^assets/[A-Za-z0-9_.-]+$'
    ) "INVALID_WEBSITE_ASSET_REFERENCE: $reference"

    $rendererAsset = Join-Path $renderer $reference
    $releaseAsset = Join-Path $site $reference

    Assert-Root (
        Test-Path -LiteralPath $rendererAsset -PathType Leaf
    ) "RENDERER_ASSET_MISSING: $reference"

    Assert-Root (
        Test-Path -LiteralPath $releaseAsset -PathType Leaf
    ) "RELEASE_ASSET_MISSING: $reference"

    Assert-Root (
        (Get-RootSha $rendererAsset) -eq
        (Get-RootSha $releaseAsset)
    ) "RELEASE_ASSET_HASH_MISMATCH: $reference"
}

$headers = Join-Path $site '_headers'

Assert-Root (
    Test-Path -LiteralPath $headers -PathType Leaf
) 'WEBSITE_CACHE_HEADERS_REQUIRED'

$headerText = [IO.File]::ReadAllText($headers)

foreach ($route in @(
    '/',
    '/index.html',
    '/index.paisarule-web.html'
)) {
    $pattern = '(?im)^' +
        [regex]::Escape($route) +
        '[ \t]*\r?\n[ \t]+Cache-Control:[ \t]*no-cache[ \t]*\r?$'

    Assert-Root (
        [regex]::Matches($headerText, $pattern).Count -eq 1
    ) "WEBSITE_ENTRY_CACHE_POLICY_INVALID: $route"
}

$rootExists = Test-Path -LiteralPath $root -PathType Leaf

if ($VerifyOnly) {

    Assert-Root $rootExists 'WEBSITE_ROOT_ENTRY_MISSING'

    Assert-Root (
        (Get-RootSha $root) -eq $ExpectedEntrySha256
    ) 'WEBSITE_ROOT_ENTRY_STALE'
}
else {

    $needsSync = -not $rootExists

    if ($rootExists) {
        $needsSync = (
            (Get-RootSha $root) -ne $ExpectedEntrySha256
        )
    }

    if ($needsSync) {

        $temp = Join-Path $site (
            '.root-entry-' +
            [Guid]::NewGuid().ToString('N') +
            '.tmp'
        )

        try {
            [IO.File]::Copy($source, $temp, $false)

            Assert-Root (
                (Get-RootSha $temp) -eq $ExpectedEntrySha256
            ) 'WEBSITE_ROOT_CANDIDATE_HASH_MISMATCH'

            if ($rootExists) {
                $atomicBackup = Join-Path $site (
                    '.root-backup-' +
                    [Guid]::NewGuid().ToString('N') +
                    '.bak'
                )

                $previousRootSha = Get-RootSha $root

                [IO.File]::Replace(
                    $temp,
                    $root,
                    $atomicBackup
                )

                Assert-Root (
                    Test-Path -LiteralPath $atomicBackup -PathType Leaf
                ) 'WEBSITE_ATOMIC_BACKUP_MISSING'

                Assert-Root (
                    (Get-RootSha $atomicBackup) -eq
                    $previousRootSha
                ) 'WEBSITE_ATOMIC_BACKUP_HASH_MISMATCH'

                if (
                    (Get-RootSha $root) -ne
                    $ExpectedEntrySha256
                ) {
                    [IO.File]::Copy(
                        $atomicBackup,
                        $root,
                        $true
                    )

                    throw 'WEBSITE_ATOMIC_REPLACEMENT_HASH_MISMATCH'
                }

                Remove-Item -LiteralPath $atomicBackup -Force
            }
            else {
                [IO.File]::Move($temp, $root)
            }
        }
        finally {
            if (Test-Path -LiteralPath $temp) {
                Remove-Item -LiteralPath $temp -Force
            }
        }
    }
}

Assert-Root (
    (Get-RootSha $root) -eq $ExpectedEntrySha256
) 'WEBSITE_ROOT_FINAL_HASH_MISMATCH'

Assert-Root (
    (Get-RootSha $entry) -eq $ExpectedEntrySha256
) 'WEBSITE_ENTRY_FINAL_HASH_MISMATCH'

[pscustomobject]@{
    result = 'PASS'
    rootEntry = $root
    canonicalEntry = $entry
    entrySha256 = $ExpectedEntrySha256.ToUpperInvariant()
    module = $module
    verifiedAssets = $references.Count
    cachePolicy = 'NO_CACHE_ALL_THREE_ENTRY_ROUTES'
    rootParity = 'PASS'
    nativeEntryExcluded = 'PASS'
}