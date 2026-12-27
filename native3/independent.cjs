'use strict';
// Local authoring entry point. Registration is simulated in memory only.
// Shared game files may be checked, but never become part of a work bundle.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {parseArgs}=require('node:util'),{zipSync,unzipSync}=require('../vendor/fflate-0.8.2.js');
const {readInput}=require('./vehicle.cjs'),{build}=require('./assemble.cjs');
const text=x=>new TextEncoder().encode(JSON.stringify(x,null,2));
function loadConfig(filename){
  if(!filename)return {};
  assert(fs.statSync(filename).size<=8*1024*1024,'Settings exceed 8 MiB');
  const data=JSON.parse(fs.readFileSync(filename,'utf8').replace(/^\uFEFF/,''));
  assert(data&&typeof data==='object'&&!Array.isArray(data)&&!data.format,'Expected exported settings.json');
  return data;
}
function loadBundle(filename){
  assert(fs.statSync(filename).size<=512*1024*1024,'Bundle exceeds 512 MiB');
  const names=new Set();let size=0;
  const files=unzipSync(fs.readFileSync(filename),{filter:entry=>{
    const name=entry.name,model=/^models\/[a-z0-9_]{1,52}\.zft$/.test(name);
    const art=/^badges\/[a-z0-9_]{1,48}\.(?:(?:color|normal)\.dgtex|vibadge)$/.test(name);
    if(!model&&!art&&!/^definitions\/[a-z0-9_]{1,48}_(?:vehicleinfo|handlinginfo|vehicleinfostr|geometry|hullinfo)\.zmt$/.test(name)&&
      !['report.json','settings.json','workshop-settings.json'].includes(name))return false;
    const n=entry.originalSize;
    assert(!names.has(name)&&n>0&&n<=(model?192:art?17:16)*1024*1024&&(size+=n)<=512*1024*1024,'Invalid bundle entry');
    names.add(name);return true;
  }});
  const summary=JSON.parse(Buffer.from(files['report.json']).toString('utf8'));
  const required=['models/'+summary.id+'.zft','models/'+summary.id+'_mid.zft','models/'+summary.id+'_hi.zft',
    ...['vehicleinfo','handlinginfo','vehicleinfostr','geometry','hullinfo'].map(k=>'definitions/'+summary.id+'_'+k+'.zmt')];
  if(summary.appearance?.mode==='source')required.push(...require('./appearance.cjs').inputs(summary.id));
  assert(required.every(k=>files[k])&&Object.keys(files).filter(k=>k.includes('/')).length===required.length,'Unexpected resources');
  return {files,summary};
}
async function run(args){
  const {values:v}=parseArgs({args,options:Object.fromEntries(['input','out','game','id','config','lod-panels'].map(k=>[k,{type:'string'}]))});
  assert(v.input&&v.out&&/\.zip$/i.test(v.out),'Usage: node native3/independent.cjs --input source.glb --id new_id --out result.zip [--config settings.json] [--lod-panels panels.json] [--game game_dir]');
  const parent=fs.realpathSync(path.dirname(path.resolve(v.out)));
  if(v.game){
    const rel=path.relative(fs.realpathSync(v.game),parent);
    assert(rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel),'Choose an output outside the game folder');
  }
  assert(!fs.existsSync(v.out),'Output already exists. Choose a new ZIP name.');
  let job;
  if(/\.zip$/i.test(v.input)){
    assert(v.game&&!v.id&&!v.config&&!v['lod-panels'],'Check an existing bundle with --game and without authoring options');
    job=loadBundle(v.input);
  }else{
    const src=readInput(v.input),spec=loadConfig(v.config);
    if(v['lod-panels']){
      assert(fs.statSync(v['lod-panels']).size<=8*1024*1024,'LOD panel manifest exceeds 8 MiB');
      src.lodPanels=JSON.parse(fs.readFileSync(v['lod-panels'],'utf8').replace(/^\uFEFF/,''));
      assert(src.lodPanels!==null,'Invalid LOD panel manifest');
    }
    if(v.id)spec.id=v.id;
    if(spec.splits){
      assert(/\.glb$/i.test(v.input)&&Array.isArray(spec.splits),'Explicit splits need the original GLB');
      src.splits=spec.splits;
    }
    job=await build(src,spec,label=>console.error(label));
  }
  const {files,summary}=job;
  if(v.game){
    const {report}=await require('./registration.cjs').previewRegistration({game:v.game,files,summary});
    files['registration-readback.json']=text(report);
  }
  const bytes=zipSync(files,{level:1}),check=unzipSync(bytes);
  assert.deepEqual(Object.keys(check).sort(),Object.keys(files).sort());
  for(const [name,data] of Object.entries(check))assert.equal(Buffer.compare(data,files[name]),0);
  fs.writeFileSync(v.out,bytes,{flag:'wx'});
  return {id:summary.id,donor:null,models:3,definitions:5,registrationChecked:!!v.game,
    installable:false,inGameVerified:false,output:v.out};
}
if(require.main===module)run(process.argv.slice(2)).then(console.log).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={run,loadConfig,loadBundle};
