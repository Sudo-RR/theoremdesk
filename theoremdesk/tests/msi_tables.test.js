const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateTables } = require('../installer/msi_tables');
const { UPGRADE_CODE } = require('../installer/prepare_msi');
function fixture() { return {
 template: 'x64;1033', properties: ['ProductName','TheoremDesk','UpgradeCode',UPGRADE_CODE,'ALLUSERS','1'],
 directories: ['TARGETDIR',null,'SourceDir','PFiles','TARGETDIR','PFiles64','APPLICATIONFOLDER','PFiles','TheoremDesk MSI'],
 components: ['C1','00000001-0000-0000-0000-000000000000','APPLICATIONFOLDER',256,null,'F1','C2','00000002-0000-0000-0000-000000000000','APPLICATIONFOLDER',260,null,'R1'],
 files: ['F1','C1','private.ttf',64,'1.0.0.0','0',512,1],
 registry: ['R1',2,'Software\\TheoremDesk\\MSI','InstallDir','[APPLICATIONFOLDER]','C2'],
 features: ['Complete'], featureComponents: ['Complete','C1','Complete','C2'], media: [1,1,'td1.cab']
}; }
test('complete MSI dataset validation covers every component, file, registry key and cabinet', () => {
 const r = validateTables(fixture()); assert.equal(r.files,1); assert.equal(r.components,2); assert.deepEqual(r.cabinets,['td1.cab']);
});
test('MSI dataset rejects non-reciprocal file/registry key paths and duplicate GUIDs', () => {
 let t=fixture(); t.files[1]='C2'; assert.throws(()=>validateTables(t),/reciprocal/);
 t=fixture(); t.registry[5]='C1'; assert.throws(()=>validateTables(t),/reciprocal/);
 t=fixture(); t.components[7]=t.components[1]; assert.throws(()=>validateTables(t),/GUID/);
});
test('MSI dataset rejects directory cycles, foreign registration, orphan components and incomplete media', () => {
 let t=fixture(); t.directories[7]='APPLICATIONFOLDER'; assert.throws(()=>validateTables(t),/cycle/);
 t=fixture(); t.registry[2]='Software\\OtherEditor'; assert.throws(()=>validateTables(t),/owned/);
 t=fixture(); t.featureComponents=t.featureComponents.slice(0,2); assert.throws(()=>validateTables(t),/Orphan/);
 t=fixture(); t.media[1]=0; assert.throws(()=>validateTables(t),/media/);
 t=fixture(); t.files[5]=null; assert.throws(()=>validateTables(t),/neutral/);
});
test('MSI dataset validates more than 32767 file/component relationships without legacy per-row SQL scans', () => {
 const t=fixture(), count=40000;
 t.components=t.components.slice(6); t.files=[]; t.featureComponents=['Complete','C2'];
 for(let i=1;i<=count;i++) {
  const c='Payload'+i, f='File'+i;
  t.components.push(c, i.toString(16).padStart(8,'0')+'-0000-0000-0000-000000000001','APPLICATIONFOLDER',256,null,f);
  t.files.push(f,c,'payload-'+i+'.txt',1,null,null,512,i);
  t.featureComponents.push('Complete',c);
 }
 t.media=[1,count,'td1.cab'];
 const result=validateTables(t); assert.equal(result.files,count); assert.equal(result.components,count+1);
});
