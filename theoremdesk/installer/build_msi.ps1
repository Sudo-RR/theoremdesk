param(
 [Parameter(Mandatory=$true)][string]$AppRoot,
 [Parameter(Mandatory=$true)][string]$WixDirectory,
 [Parameter(Mandatory=$true)][string]$OutputDirectory,
 [string]$Version = '1.143.17939',
 [string]$CabinetCacheDirectory,
 [switch]$FullValidation
)
$ErrorActionPreference = 'Stop'
$wix = (Get-Item -LiteralPath $WixDirectory).FullName
foreach ($tool in 'candle.exe','light.exe') { if (!(Test-Path -LiteralPath (Join-Path $wix $tool))) { throw "Missing portable WiX tool: $tool" } }
& node (Join-Path $PSScriptRoot 'prepare_msi.js') $AppRoot $OutputDirectory $Version
if ($LASTEXITCODE -ne 0) { throw 'MSI preparation failed' }
$output = (Get-Item -LiteralPath $OutputDirectory).FullName
if (!$CabinetCacheDirectory) { $CabinetCacheDirectory = Join-Path $output 'cab-cache' }
New-Item -ItemType Directory -Path $CabinetCacheDirectory -Force | Out-Null
$cabinetCache = (Get-Item -LiteralPath $CabinetCacheDirectory).FullName
& (Join-Path $wix 'candle.exe') -nologo -arch x64 -ext WixUtilExtension -out (Join-Path $output 'TheoremDesk.wixobj') (Join-Path $output 'TheoremDesk.wxs')
if ($LASTEXITCODE -ne 0) { throw 'WiX compilation failed' }
# WiX widens file sequence columns automatically for large file tables.
$payload = Get-Content -LiteralPath (Join-Path $output 'payload.json') -Raw | ConvertFrom-Json
$validationFlags = @()
# The legacy ICE02/03 SQL scans are extremely slow on this 61K-file payload.
# Keep all ICEs on small lifecycle fixtures and provide an explicit full mode;
# always check the complete final dataset independently below.
if ($payload.fileCount -gt 32767 -and !$FullValidation) { $validationFlags += '-sval' }
& (Join-Path $wix 'light.exe') -nologo -v -ext WixUtilExtension -cc $cabinetCache -reusecab @validationFlags -b $output -out (Join-Path $output "TheoremDesk-x64-$Version.msi") (Join-Path $output 'TheoremDesk.wixobj')
if ($LASTEXITCODE -ne 0) { throw 'WiX linking failed' }
& (Join-Path $PSScriptRoot 'check_msi_tables.ps1') -Msi (Join-Path $output "TheoremDesk-x64-$Version.msi") -WixDirectory $wix
Get-ChildItem -LiteralPath $output -File | Where-Object { $_.Extension -in '.msi','.cab' } | ForEach-Object {
 $hash = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
 "$hash  $($_.Name)"
} | Set-Content -LiteralPath (Join-Path $output 'SHA256SUMS') -Encoding utf8
