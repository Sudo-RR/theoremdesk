param(
 [Parameter(Mandatory=$true)][string]$AppRoot,
 [Parameter(Mandatory=$true)][string]$WixDirectory,
 [Parameter(Mandatory=$true)][string]$OutputDirectory,
 [string]$Version = '1.143.17939',
 [string]$CabinetCacheDirectory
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
& (Join-Path $wix 'light.exe') -nologo -v -ext WixUtilExtension -cc $cabinetCache -reusecab -b $output -out (Join-Path $output "TheoremDesk-x64-$Version.msi") (Join-Path $output 'TheoremDesk.wixobj')
if ($LASTEXITCODE -ne 0) { throw 'WiX linking failed' }
Get-ChildItem -LiteralPath $output -File | Where-Object { $_.Extension -in '.msi','.cab' } | ForEach-Object {
 $hash = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
 "$hash  $($_.Name)"
} | Set-Content -LiteralPath (Join-Path $output 'SHA256SUMS') -Encoding utf8
