param([Parameter(Mandatory=$true)][string]$WixDirectory)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'Install this fixture only on an isolated hosted Windows runner.' }
$root = Join-Path $env:RUNNER_TEMP ('td-msi-fixture-' + [guid]::NewGuid().ToString('N'))
$app = Join-Path $root 'input'
foreach ($relative in 'TheoremDesk.exe','resources/tools/bundled.json','resources/app/extensions/theoremdesk.theoremdesk-core/out/tools.js') {
 $target = Join-Path $app $relative
 New-Item -ItemType Directory -Path (Split-Path -Parent $target) -Force | Out-Null
 Set-Content -LiteralPath $target -Value 'MSI lifecycle fixture, no app execution'
}
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$font = Get-ChildItem -LiteralPath "$env:WINDIR/Fonts" -Filter '*.ttf' -File | Select-Object -First 1
if (!$font) { throw 'Hosted Windows fixture requires a real private application font' }
New-Item -ItemType Directory -Path "$app/resources/fonts" -Force | Out-Null
Copy-Item -LiteralPath $font.FullName -Destination "$app/resources/fonts/private.ttf"
$installed = Join-Path $env:ProgramFiles ('TD MSI Fixture ' + [guid]::NewGuid().ToString('N'))
$ownerData = Join-Path $env:LOCALAPPDATA 'TheoremDesk/msi-fixture-owner.txt'
New-Item -ItemType Directory -Path (Split-Path -Parent $ownerData) -Force | Out-Null
Set-Content -LiteralPath $ownerData -Value 'Preserve user models and research'
function Msi([string[]]$Arguments, [int[]]$Expected = @(0)) {
 $process = Start-Process msiexec.exe -ArgumentList $Arguments -Wait -PassThru -WindowStyle Hidden
 if ($process.ExitCode -notin $Expected) { throw "MSI exit $($process.ExitCode): $Arguments" }
}
$packages = @()
foreach ($version in '1.0.1','1.0.2') {
 $out = Join-Path $root $version
 & "$repo/theoremdesk/installer/build_msi.ps1" -AppRoot $app -WixDirectory $WixDirectory -OutputDirectory $out -Version $version
 $msi = Join-Path $out "TheoremDesk-x64-$version.msi"; $packages += $msi
 Msi @('/i',"`"$msi`"",'/qn','/norestart',"APPLICATIONFOLDER=`"$installed`"",'/l*v',"`"$out/install.log`"")
 if (!(Test-Path -LiteralPath "$installed/TheoremDesk.exe")) { throw 'Installed fixture is missing' }
 if ($version -eq '1.0.1') {
  foreach ($cache in 'resources/app/node-compile-cache/test','resources/tools/python/__pycache__') {
   New-Item -ItemType Directory -Path (Join-Path $installed $cache) -Force | Out-Null
   Set-Content -LiteralPath (Join-Path $installed "$cache/runtime.txt") -Value 'Post-setup generated file'
  }
 }
}
# The second install must be an upgrade, retaining the exact same install root.
$registration = Get-ItemProperty -LiteralPath 'HKLM:/SOFTWARE/TheoremDesk/MSI'
if ($registration.InstallDir.TrimEnd('\') -ne $installed.TrimEnd('\')) { throw 'Unexpected registered install root' }
Msi @('/i',"`"$($packages[0])`"",'/qn','/norestart','/l*v',"`"$root/downgrade.log`"") @(1603,1638)
New-Item -ItemType Directory -Path "$installed/resources/app/node-compile-cache/after-upgrade" -Force | Out-Null
Set-Content -LiteralPath "$installed/resources/app/node-compile-cache/after-upgrade/runtime.txt" -Value 'Post-upgrade cache'
Msi @('/x',"`"$($packages[1])`"",'/qn','/norestart','/l*v',"`"$root/uninstall.log`"")
if (Test-Path -LiteralPath $installed) { throw 'MSI left app files or runtime caches behind' }
if (Test-Path -LiteralPath 'HKLM:/SOFTWARE/TheoremDesk/MSI') { throw 'MSI registration remains' }
if ((Get-Content -LiteralPath $ownerData -Raw).Trim() -ne 'Preserve user models and research') { throw 'User data changed' }
Write-Output "MSI install, major upgrade, downgrade rejection, runtime-cache uninstall and user-data preservation passed: $root"
