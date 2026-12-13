// Linear checks for the complete generated MSI dataset. ICE02's per-component
// queries scale poorly with the 61K-file toolchain payload. Small lifecycle
// fixtures still run all ICEs; large previews use these explicit invariants.
const fs = require('node:fs');
const { UPGRADE_CODE } = require('./prepare_msi');
function rows(flat, width) {
 if (!Array.isArray(flat) || flat.length % width) throw Error('Invalid MSI table export');
 const result = [];
 for (let i = 0; i < flat.length; i += width) result.push(flat.slice(i, i + width));
 return result;
}
function index(values, label) {
 const result = new Map();
 for (const row of values) { if (!row[0] || result.has(row[0])) throw Error('Duplicate/empty ' + label); result.set(row[0], row); }
 return result;
}
function validateTables(t) {
 const props = new Map(rows(t.properties, 2));
 const cleanGuid = value => String(value || '').replace(/[{}]/g, '').toUpperCase();
 if (props.get('ProductName') !== 'TheoremDesk' || cleanGuid(props.get('UpgradeCode')) !== UPGRADE_CODE || String(props.get('ALLUSERS')) !== '1' || !String(t.template).startsWith('x64;')) throw Error('Not the TheoremDesk machine-wide x64 MSI');
 const components = index(rows(t.components, 6), 'component');
 const files = index(rows(t.files, 8), 'file');
 const registry = index(rows(t.registry, 6), 'registry entry');
 const directories = index(rows(t.directories, 3), 'directory');
 const features = new Set(t.features);
 const referenced = new Set(), guids = new Set(), targets = new Set(), sequences = new Set();
 const resolved = new Map(), active = new Set();
 function directory(id) {
  if (resolved.has(id)) return resolved.get(id);
  if (active.has(id)) throw Error('Directory cycle: ' + id);
  const d = directories.get(id); if (!d) throw Error('Missing directory: ' + id);
  active.add(id);
  const name = String(d[2]).split(':')[0].split('|').at(-1);
  if (name === '..' || /[/\\]/.test(name)) throw Error('Unsafe directory name');
  const parent = d[1] ? directory(d[1]) : '';
  const result = name === '.' ? parent : parent + '/' + name;
  active.delete(id); resolved.set(id, result); return result;
 }
 for (const id of directories.keys()) directory(id);
 const app = directory('APPLICATIONFOLDER').toLowerCase();
 for (const [id, c] of components) {
  const guid = cleanGuid(c[1]);
  if (!/^[A-F0-9]{8}(?:-[A-F0-9]{4}){3}-[A-F0-9]{12}$/.test(guid) || guids.has(guid)) throw Error('Duplicate/invalid component GUID');
  guids.add(guid);
  const location = directory(c[2]).toLowerCase();
  if (location !== app && !location.startsWith(app + '/')) throw Error('Component outside owned installation');
  const flags = Number(c[3]);
  if (!Number.isInteger(flags) || !(flags & 256) || (flags & ~(256 | 4)) || c[4]) throw Error('Unsupported component flags/condition');
  if (!c[5]) throw Error('Generated components must have a key path');
  const owner = flags & 4 ? registry.get(c[5])?.[5] : files.get(c[5])?.[1];
  if (owner !== id) throw Error('Non-reciprocal component key path: ' + id);
 }
 for (const [id, f] of files) {
  const component = components.get(f[1]); if (!component) throw Error('File has no component: ' + id);
  const name = String(f[2]).split('|').at(-1);
  if (!name || name === '.' || name === '..' || /[/\\:]/.test(name)) throw Error('Unsafe file target');
  const target = (directory(component[2]) + '/' + name).toLowerCase();
  if (targets.has(target)) throw Error('Duplicate installation target: ' + target);
  targets.add(target);
  if (!Number.isSafeInteger(Number(f[3])) || Number(f[3]) < 0 || Number(f[3]) >= 2 ** 31) throw Error('Invalid file size');
  if (f[4] && !/^\d+(?:\.\d+){1,3}$/.test(String(f[4]))) throw Error('Unsupported companion/version field');
  if (f[5] !== null && f[5] !== '' && !/^\d+(?:,\d+)*$/.test(String(f[5]))) throw Error('Invalid file language');
  if (f[4] && /\.(ttf|otf|ttc)$/i.test(name) && String(f[5]) !== '0') throw Error('Private font must have neutral language');
  const sequence = Number(f[7]);
  if (!Number.isSafeInteger(sequence) || sequence <= 0 || sequences.has(sequence)) throw Error('Invalid/duplicate file sequence');
  sequences.add(sequence);
 }
 for (const r of registry.values()) {
  if (Number(r[1]) !== 2 || String(r[2]).toLowerCase() !== 'software\\theoremdesk\\msi' || !components.has(r[5])) throw Error('Registry entry outside owned machine registration');
 }
 const installDir = [...registry.values()].find(r => r[3] === 'InstallDir');
 if (!installDir || installDir[4] !== '[APPLICATIONFOLDER]') throw Error('Missing owned install-directory registration');
 for (const [feature, component] of rows(t.featureComponents, 2)) {
  if (!features.has(feature) || !components.has(component)) throw Error('Invalid feature/component reference');
  referenced.add(component);
 }
 if (referenced.size !== components.size) throw Error('Orphan component');
 let last = 0, disk = 0;
 const cabinets = [];
 for (const m of rows(t.media, 3).sort((a, b) => Number(a[0]) - Number(b[0]))) {
  if (Number(m[0]) !== ++disk || !Number.isSafeInteger(Number(m[1])) || Number(m[1]) <= last || !/^td\d+\.cab$/.test(m[2])) throw Error('Invalid media layout');
  last = Number(m[1]); cabinets.push(m[2]);
 }
 if (!files.size || last !== Math.max(...sequences) || sequences.size !== last) throw Error('Media does not cover the file sequences');
 return { files: files.size, components: components.size, directories: directories.size, registry: registry.size, cabinets, validation: 'linear complete-dataset ownership, key paths, GUIDs, target paths, features, font metadata and media checks' };
}
module.exports = { validateTables };
if (require.main === module) { try { console.log(JSON.stringify(validateTables(JSON.parse(fs.readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, ''))))); } catch (error) { console.error(error); process.exitCode = 1; } }
