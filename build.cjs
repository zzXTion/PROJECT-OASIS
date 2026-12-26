// Build only. Output contains every runtime dependency and works under file://.
const fs = require('node:fs'), path = require('node:path');
process.chdir(__dirname);
const read = name => fs.readFileSync(name, 'utf8');
const ordered = (folder, ext) => fs.existsSync(folder) ? fs.readdirSync(folder)
  .filter(n => n.endsWith(ext)).sort().map(n => path.join(folder,n)) : [];
const folders = ['core','model','native','vise','handling','features','compiler','ui','screens','extensions','desktop','app'];
const sources = folders.flatMap(group => ordered('src/'+group,'.js'));
const dictionary=require('./tools/locale.cjs')();
// Release builds require a complete sample. A checkout can recover the already
// distributed sample from the static editor, without running the downloaded JS.
const version=read('src/core/00-kernel.js').match(/VW\.version='([^']+)'/)[1];
const published='docs/vehicles/index.html';
const sha=data=>require('node:crypto').createHash('sha256').update(data).digest('hex');
const samplePath='local/aeon/aeon.glb',recipePath='local/aeon/recipe.json';
let sample='';
let copy;
if(!fs.existsSync(samplePath)&&fs.existsSync(published)){
  const match=read(published).match(/^VW\.bundledSample=(.+);$/m);
  if(match){
    const data=JSON.parse(match[1]);
    if(data.built&&sha(Buffer.from(data.built.base64,'base64'))===data.built.digest)copy=data;
  }
}
if(copy||fs.existsSync(samplePath)){
  const glb=copy?Buffer.from(copy.model,'base64'):fs.readFileSync(samplePath);
  if(glb.readUInt32LE(0)!==0x46546c67||glb.length!==glb.readUInt32LE(8))throw Error('Invalid showroom GLB');
  const recipe=copy?copy.recipe:fs.existsSync(recipePath)?JSON.parse(read(recipePath)):null;
  if(recipe&&(recipe.values?.id!=='tushek_aeon_e'||recipe.source!==require('node:crypto').createHash('sha256').update(glb).digest('hex')))
    throw Error('Sample recipe does not match GLB');
  const archivePath='local/aeon/tushek_aeon_e-offline.zip';
  const archive=copy?Buffer.from(copy.built.base64,'base64'):recipe&&fs.existsSync(archivePath)?fs.readFileSync(archivePath):null;
  let built;
  if(archive){
    const files=require('./vendor/fflate-0.8.2.js').unzipSync(archive);
    const report=JSON.parse(Buffer.from(files['report.json']));
    if(report.id!=='tushek_aeon_e'||report.tool!==version)throw Error('Rebuild AEON E for '+version);
    if(JSON.stringify(JSON.parse(Buffer.from(files['workshop-settings.json'])))!==JSON.stringify(recipe))
      throw Error('Rebuild sample package after changing its recipe');
    built={base64:archive.toString('base64'),digest:require('node:crypto').createHash('sha256').update(archive).digest('hex')};
  }
  if(process.argv.includes('--release')&&!built)throw Error('Missing AEON E offline package');
  sample='VW.bundledSample='+JSON.stringify({model:glb.toString('base64'),recipe,built})+';';
}
if(process.argv.includes('--release')&&!sample)throw Error('Missing AEON E sample');
const script = [
  read('vendor/three-0.160.1.js'), read('vendor/fflate-0.8.2.js'),
  'globalThis.VW = {icons:'+read('vendor/icons.json')+'};',
  sample, 'VW.localeEntries='+JSON.stringify(dictionary)+';', read('src/locale/runtime.js'),
  ...sources.map(file=>'// '+file+'\n'+read(file)+(file.endsWith('01-catalog.js')&&file.includes('handling')?'\nVW.nativeCatalog=VW.handling._catalog;':'')),
  require('./native3/browser.cjs').bundle()
].join('\n;\n');
new (require('node:vm').Script)(script);
const licenses=ordered('vendor','.LICENSE').map(p=>path.basename(p)+'\n'+read(p)).join('\n');
const html=read('src/index.html')
  .replace('/*STYLE*/',()=>ordered('src/style','.css').map(read).join('\n'))
  .replace('/*CODE*/',()=>script.replace(/<\/script/gi,'<\\/script'))
  .replace('<!--LICENSES-->',()=>'<template id="licenses">'+licenses.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</template>');
fs.mkdirSync('dist',{recursive:true});
fs.writeFileSync('dist/PROJECT-OASIS.html',html);
console.log('Built '+sources.length+' modules, '+Buffer.byteLength(html)+' bytes');
