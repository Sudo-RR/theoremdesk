param([string]$Compiler)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (!$Compiler) { $Compiler = Join-Path $repo 'vscode/node_modules/innosetup/bin/ISCC.exe' }
if (!(Test-Path -LiteralPath $Compiler)) { throw 'Use the existing build compiler; this test does not install Inno Setup.' }
$root = Join-Path ([IO.Path]::GetTempPath()) ('td-cache-test-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root | Out-Null
$cacheRule = @(Get-Content -LiteralPath "$repo/theoremdesk/installer/theoremdesk.iss" | Where-Object { $_ -match '^Type: filesandordirs; Name: .*node-compile-cache"$' })
if ($cacheRule.Count -ne 1) { throw 'Expected one app-local cache uninstall rule.' }
Set-Content -LiteralPath "$root/payload.txt" -Value 'Synthetic installer test payload.'
$identity = 'TheoremDeskCacheTest-' + [guid]::NewGuid().ToString('N')
@"
#define VersionedResourcesFolder ""
[Setup]
AppId=$identity
AppName=TheoremDesk cache cleanup test
AppVersion=1.0
DefaultDirName=$root\install
PrivilegesRequired=lowest
CreateUninstallRegKey=no
DisableDirPage=yes
DisableProgramGroupPage=yes
OutputDir=$root
OutputBaseFilename=cache-fixture
[Files]
Source: "$root\payload.txt"; DestDir: "{app}"
[UninstallDelete]
$($cacheRule[0])
"@ | Set-Content -LiteralPath "$root/fixture.iss"
& $Compiler /Qp "$root/fixture.iss" > "$root/compile.log" 2>&1
if ($LASTEXITCODE -ne 0) { throw "Cache fixture compile failed: $root/compile.log" }
$installed = Start-Process -FilePath "$root/cache-fixture.exe" -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/SP-', '/NORESTART', "/LOG=`"$root/install.log`"") -WindowStyle Hidden -Wait -PassThru
if ($installed.ExitCode -ne 0) { throw "Cache fixture install failed: $root/install.log" }
$cache = Join-Path $root 'install/resources/app/node-compile-cache/extension-host'
New-Item -ItemType Directory -Path $cache -Force | Out-Null
Set-Content -LiteralPath "$cache/created-after-setup" -Value 'This file was not in the installer file list.'
$removed = Start-Process -FilePath "$root/install/unins000.exe" -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$root/uninstall.log`"") -WindowStyle Hidden -Wait -PassThru
if ($removed.ExitCode -ne 0 -or (Test-Path -LiteralPath "$cache/created-after-setup")) { throw "Runtime cache remained after uninstall: $root" }
[pscustomobject]@{ Passed = $true; RuntimeCacheRemoved = $true; TestRoot = $root } | ConvertTo-Json
