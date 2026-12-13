// Generate an independent WiX 3 package; never inherit VSCodium product codes.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { prepareOfflineTools } = require('./prepare_native');
const UPGRADE_CODE = '3020273D-09C4-4DDC-89D1-AF95FA1937CC';
const xml = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const id = value => 'td' + crypto.createHash('sha256').update(value).digest('hex').slice(0, 30);
function guid(value) {
 const hex = crypto.createHash('sha256').update('TheoremDesk MSI x64/' + value).digest('hex');
 return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
function excluded(name) {
 return ['__pycache__', 'node-compile-cache'].includes(name) || /\.(gguf|pyc|map)$/i.test(name);
}
function prepareMsi(app, output, version = '1.143.17939') {
 if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('MSI version must be three numeric fields');
 const fields = version.split('.').map(Number);
 if (fields[0] > 255 || fields[1] > 255 || fields[2] > 65535) throw Error('MSI version exceeds Windows Installer limits');
 app = fs.realpathSync(app); output = path.resolve(output);
 // macOS /var and /tmp, and Windows directory junctions, can alias a parent.
 const missing = []; let parent = output;
 while (!fs.existsSync(parent)) { missing.unshift(path.basename(parent)); parent = path.dirname(parent); }
 output = path.join(fs.realpathSync(parent), ...missing);
 const comparable = value => process.platform === 'win32' ? value.toLowerCase() : value;
 if (comparable(output) === comparable(app) || comparable(output).startsWith(comparable(app + path.sep))) throw Error('Output must be outside the input app');
 for (const file of ['TheoremDesk.exe', 'resources/tools/bundled.json', 'resources/app/extensions/theoremdesk.theoremdesk-core/out/tools.js']) {
  if (!fs.statSync(path.join(app, file)).isFile()) throw Error('Incomplete TheoremDesk app: ' + file);
 }
 const files = new Map();
 function scan(directory, relative = '') {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
   if (excluded(entry.name)) continue;
   const rel = relative ? relative + '/' + entry.name : entry.name, source = path.join(directory, entry.name);
   if (entry.isSymbolicLink()) throw Error('Refuse linked input: ' + rel);
   if (entry.isDirectory()) scan(source, rel);
   else if (entry.isFile()) {
    if (fs.statSync(source).size >= 2 ** 31) throw Error('File exceeds MSI limit: ' + rel);
    files.set(rel, source);
   }
  }
 }
 scan(app);
 fs.mkdirSync(output, { recursive: true });
 const support = path.join(output, 'support'); prepareOfflineTools(support);
 for (const name of fs.readdirSync(support)) files.set('resources/tools/' + name, path.join(support, name));
 const importer = path.join(output, 'Install-AI.ps1');
 fs.writeFileSync(importer, `param([string]$ModelPack = (Join-Path $PSScriptRoot 'TheoremDesk-AI'))
$ErrorActionPreference = 'Stop'
if (!(Test-Path -LiteralPath $ModelPack -PathType Container)) { throw 'Pass the TheoremDesk-AI folder to Install-AI.ps1.' }
function Quote-NativePath([string]$Value) {
 if ($Value.Contains('"')) { throw 'Invalid quote in file path' }
 $trimmed = $Value.TrimEnd('\\')
 '"' + $trimmed + ('\\' * (2 * ($Value.Length - $trimmed.Length))) + '"'
}
$start = New-Object Diagnostics.ProcessStartInfo
$start.FileName = Join-Path $PSScriptRoot 'TheoremDesk.exe'
$start.Arguments = (Quote-NativePath (Join-Path $PSScriptRoot 'resources/tools/install_ai_pack.js')) + ' ' + (Quote-NativePath (Resolve-Path -LiteralPath $ModelPack).Path)
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.RedirectStandardOutput = $true
$start.RedirectStandardError = $true
$start.EnvironmentVariables['ELECTRON_RUN_AS_NODE'] = '1'
$process = [Diagnostics.Process]::Start($start)
try {
 $stdout = $process.StandardOutput.ReadToEndAsync()
 $stderr = $process.StandardError.ReadToEndAsync()
 $process.WaitForExit()
 $text = $stdout.GetAwaiter().GetResult()
 $errorText = $stderr.GetAwaiter().GetResult()
 if ($text) { Write-Output $text.TrimEnd() }
 if ($errorText) { [Console]::Error.Write($errorText) }
 if ($process.ExitCode -ne 0) { throw 'The model pack did not pass verification.' }
} finally { $process.Dispose() }
`);
 files.set('Install-AI.ps1', importer);
 const batch = path.join(output, 'Install-AI.cmd');
 fs.writeFileSync(batch, String.raw`@echo off
setlocal DisableDelayedExpansion
set "ELECTRON_RUN_AS_NODE=1"
set "TD_MODEL_PACK=%~1"
if not defined TD_MODEL_PACK set "TD_MODEL_PACK=%~dp0TheoremDesk-AI"
if not exist "%TD_MODEL_PACK%\." (
  echo Usage: %~nx0 "C:\path\to\TheoremDesk-AI" 1>&2
  exit /b 2
)
"%~dp0TheoremDesk.exe" "%~dp0resources\tools\install_ai_pack.js" "%TD_MODEL_PACK%\."
exit /b %ERRORLEVEL%
`.replace(/\r?\n/g, '\r\n'));
 files.set('Install-AI.cmd', batch);
 // MSI's large-file-table schema supports 65,535 files. Exclude reproducible
 // bytecode/source maps, not source libraries, to remain within that limit.
 if (files.size > 65535) throw Error('Payload exceeds MSI file-table limit: ' + files.size);
 const tree = { dirs: new Map(), files: [] }, components = [];
 for (const [relative, source] of [...files].sort(([a], [b]) => a.localeCompare(b, 'en'))) {
  const parts = relative.split('/'); const name = parts.pop(); let dir = tree;
  for (const part of parts) { if (!dir.dirs.has(part)) dir.dirs.set(part, { dirs: new Map(), files: [] }); dir = dir.dirs.get(part); }
  dir.files.push({ relative, source, name });
 }
 function directory(tree, relative = '') {
  let result = '';
  for (const file of tree.files) {
   const component = id('component/' + file.relative), fileId = id('file/' + file.relative); components.push(component);
   const shortcut = file.relative === 'TheoremDesk.exe' ? '<Shortcut Id="LaunchTheoremDesk" Directory="TheoremDeskMenu" Name="TheoremDesk" Advertise="yes" WorkingDirectory="APPLICATIONFOLDER" />' : '';
   // Private app fonts are versioned by Windows but have no language resource.
   // Mark their metadata neutral; do not register these fonts system-wide.
   const language = /\.(ttf|otf|ttc)$/i.test(file.name) ? ' DefaultLanguage="0"' : '';
   result += `<Component Id="${component}" Guid="${guid(file.relative)}" Win64="yes"><File Id="${fileId}" Name="${xml(file.name)}" Source="${xml(file.source)}" KeyPath="yes"${language}>${shortcut}</File></Component>\n`;
  }
  for (const [name, child] of tree.dirs) {
   const rel = relative + '/' + name;
   result += `<Directory Id="${id('directory/' + rel)}" Name="${xml(name)}">${directory(child, rel)}</Directory>\n`;
  }
  return result;
 }
 const payload = directory(tree);
 const text = `<?xml version="1.0" encoding="utf-8"?>
<Wix xmlns="http://schemas.microsoft.com/wix/2006/wi" xmlns:util="http://schemas.microsoft.com/wix/UtilExtension">
 <Product Id="*" Name="TheoremDesk" Language="1033" Version="${version}" Manufacturer="TheoremDesk contributors" UpgradeCode="${UPGRADE_CODE}">
  <Package InstallerVersion="500" Compressed="yes" InstallScope="perMachine" Platform="x64" Description="TheoremDesk unsigned preview" />
  <MajorUpgrade DowngradeErrorMessage="A newer TheoremDesk MSI is already installed." />
  <MediaTemplate EmbedCab="no" CabinetTemplate="td{0}.cab" MaximumUncompressedMediaSize="250" CompressionLevel="high" />
  <Property Id="ARPCOMMENTS" Value="Unsigned preview. AI weights are installed separately for each account." />
  <Property Id="ARPURLINFOABOUT" Value="https://github.com/Sudo-RR/theoremdesk" />
  <Property Id="TD_INSTALL_PATH"><RegistrySearch Id="FindOwnedInstall" Root="HKLM" Key="Software\\TheoremDesk\\MSI" Name="InstallDir" Type="raw" Win64="yes" /></Property>
  <Directory Id="TARGETDIR" Name="SourceDir"><Directory Id="ProgramFiles64Folder"><Directory Id="APPLICATIONFOLDER" Name="TheoremDesk MSI">
   ${payload}
   <Component Id="OwnedInstallMetadata" Guid="${guid('owned-install-metadata')}" Win64="yes">
    <RegistryValue Root="HKLM" Key="Software\\TheoremDesk\\MSI" Name="InstallDir" Type="string" Value="[APPLICATIONFOLDER]" KeyPath="yes" />
    <util:RemoveFolderEx On="uninstall" Property="TD_INSTALL_PATH" />
    <RemoveFolder Id="RemoveMenu" Directory="TheoremDeskMenu" On="uninstall" />
   </Component>
  </Directory></Directory>
  <Directory Id="ProgramMenuFolder"><Directory Id="TheoremDeskMenu" Name="TheoremDesk (MSI)" /></Directory></Directory>
  <Feature Id="Complete" Title="TheoremDesk" Level="1">${components.map(c => `<ComponentRef Id="${c}" />`).join('')}<ComponentRef Id="OwnedInstallMetadata" /></Feature>
 </Product>
</Wix>`;
 fs.writeFileSync(path.join(output, 'TheoremDesk.wxs'), text);
 const receipt = { version, upgradeCode: UPGRADE_CODE, fileCount: files.size, sourceApp: app, separateModels: true, cabinets: 'external; keep beside MSI', signature: 'unsigned' };
 fs.writeFileSync(path.join(output, 'payload.json'), JSON.stringify(receipt, null, 2) + '\n');
 return receipt;
}
module.exports = { prepareMsi, excluded, UPGRADE_CODE };
if (require.main === module) { try { console.log(JSON.stringify(prepareMsi(...process.argv.slice(2)))); } catch (error) { console.error(error); process.exitCode = 1; } }
