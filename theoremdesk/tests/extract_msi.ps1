param(
 [Parameter(Mandatory=$true)][string]$Msi,
 [Parameter(Mandatory=$true)][string]$WixDirectory,
 [Parameter(Mandatory=$true)][string]$SourceApp,
 [Parameter(Mandatory=$true)][string]$OutputDirectory
)
# Portable DTF reads MSI/CAB files directly. This never starts msiexec, installs
# a product, runs a custom action or writes product registration.
$ErrorActionPreference = 'Stop'
$msiFile = (Get-Item -LiteralPath $Msi).FullName
$build = Split-Path -Parent $msiFile
foreach ($line in Get-Content -LiteralPath (Join-Path $build 'SHA256SUMS')) {
 if ($line -notmatch '^([a-fA-F0-9]{64})  ([\w.-]+)$') { throw 'Invalid MSI checksum receipt' }
 $expected = $Matches[1]; $file = Join-Path $build $Matches[2]
 if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) { throw "Artifact hash mismatch: $file" }
}
if (Test-Path -LiteralPath $OutputDirectory) { throw 'Extraction requires a fresh output directory' }
$extract = [IO.Path]::GetFullPath($OutputDirectory)
foreach ($assembly in 'Microsoft.Deployment.WindowsInstaller.dll','Microsoft.Deployment.Compression.dll','Microsoft.Deployment.Compression.Cab.dll','Microsoft.Deployment.WindowsInstaller.Package.dll') {
 Add-Type -Path (Join-Path $WixDirectory $assembly)
}
$package = [Microsoft.Deployment.WindowsInstaller.Package.InstallPackage]::new($msiFile, [Microsoft.Deployment.WindowsInstaller.DatabaseOpenMode]::ReadOnly)
try {
 $package.SourceDirectory = $build
 $package.WorkingDirectory = $extract
 $package.ExtractFiles()
} finally { $package.Dispose() }
$app = Join-Path $extract 'TheoremDesk MSI'
if (!(Test-Path -LiteralPath "$app/TheoremDesk.exe")) { throw 'Extracted MSI app is missing' }
& node (Join-Path $PSScriptRoot '../installer/verify_msi_payload.js') $SourceApp $build $app | Tee-Object -FilePath (Join-Path $extract 'payload-verification.json')
if ($LASTEXITCODE -ne 0) { throw 'Extracted MSI payload verification failed' }
Write-Output "Extracted app: $app"
