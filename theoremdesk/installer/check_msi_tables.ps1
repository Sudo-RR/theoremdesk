param([Parameter(Mandatory=$true)][string]$Msi,[Parameter(Mandatory=$true)][string]$WixDirectory)
$ErrorActionPreference = 'Stop'
Add-Type -Path (Join-Path $WixDirectory 'Microsoft.Deployment.WindowsInstaller.dll')
$file = (Get-Item -LiteralPath $Msi).FullName
$db = [Microsoft.Deployment.WindowsInstaller.Database]::new($file,[Microsoft.Deployment.WindowsInstaller.DatabaseOpenMode]::ReadOnly)
try {
 $info = $db.SummaryInfo
 try { $template = $info.Template } finally { $info.Dispose() }
 $tables = @{
  template = $template
  properties = @($db.ExecuteQuery('SELECT `Property`, `Value` FROM `Property`'))
  components = @($db.ExecuteQuery('SELECT `Component`, `ComponentId`, `Directory_`, `Attributes`, `Condition`, `KeyPath` FROM `Component`'))
  files = @($db.ExecuteQuery('SELECT `File`, `Component_`, `FileName`, `FileSize`, `Version`, `Language`, `Attributes`, `Sequence` FROM `File`'))
  registry = @($db.ExecuteQuery('SELECT `Registry`, `Root`, `Key`, `Name`, `Value`, `Component_` FROM `Registry`'))
  directories = @($db.ExecuteQuery('SELECT `Directory`, `Directory_Parent`, `DefaultDir` FROM `Directory`'))
  features = @($db.ExecuteQuery('SELECT `Feature` FROM `Feature`'))
  featureComponents = @($db.ExecuteQuery('SELECT `Feature_`, `Component_` FROM `FeatureComponents`'))
  media = @($db.ExecuteQuery('SELECT `DiskId`, `LastSequence`, `Cabinet` FROM `Media`'))
 }
} finally { $db.Dispose() }
$export = Join-Path (Split-Path -Parent $file) 'msi-tables.json'
$tables | ConvertTo-Json -Depth 4 -Compress | Set-Content -LiteralPath $export -Encoding utf8
$receipt = & node (Join-Path $PSScriptRoot 'msi_tables.js') $export
if ($LASTEXITCODE -ne 0) { throw 'MSI complete-dataset validation failed' }
$receipt | Set-Content -LiteralPath (Join-Path (Split-Path -Parent $file) 'table-verification.json') -Encoding utf8
foreach ($cabinet in ($receipt | ConvertFrom-Json).cabinets) {
 if (!(Test-Path -LiteralPath (Join-Path (Split-Path -Parent $file) $cabinet) -PathType Leaf)) { throw "Missing cabinet: $cabinet" }
}
Write-Output $receipt
