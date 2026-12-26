'use strict';
// Local-only experiment. The output contains shared tables from this game
// installation and must stay on this machine. No launcher or install step.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{parseArgs}=require('node:util');
const {unzipSync}=require('../vendor/fflate-0.8.2.js');
const {loadBundle}=require('./independent.cjs');
const {previewFleet,maxJobs}=require('./fleet.cjs');
const {planMounts}=require('./registration-mounts.cjs');

const usage='node native3/trial-folder.cjs --game GAME --out NEW_DIRECTORY --input A.zip [--input B.zip ...]';
const stream='mods/stream/vi-workshop-addons/';
const handling='mods/rpf/platform/data/vehiclehandling.zmt';
const menus=['mods/VIWorkshop/addons.tsv','WorkshopSession/VehicleForge/addons.tsv'];
const reportFile='trial-report.json';
const info=b=>({bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')});
const stat=p=>fs.lstatSync(p,{throwIfNoEntry:false});
const protectedDir=/^(?:runner|garage|game|mods|workshopsession|vi-vehicle-workshop)$/i;
const device=/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;
const marker=['launcher-config.json','vehicles.json','data.rpf','levels.rpf',reportFile];
function local(value){
  assert(typeof value==='string'&&value.trim()&&!/^[\\/]{2}/.test(value),'Expected a local path');
  const full=path.resolve(value);
  assert(!/^[\\/]{2}/.test(full)&&!full.slice(path.parse(full).root.length).includes(':'),'Expected a local path');
  return full;
}
function safeName(s){
  assert(!device.test(s)&&!/[. ]$|[<>:"|?*\x00-\x1f]/.test(s),'Invalid local filename');
}
function destination(out,game){
  const root=local(out),parent=path.dirname(root),name=path.basename(root);
  safeName(name);
  assert(!stat(root),'Output already exists. Choose a new directory.');
  const real=fs.realpathSync.native(parent);
  assert(fs.statSync(real).isDirectory(),'Output parent must be a directory');
  const target=path.join(real,name),rel=path.relative(game,target);
  assert(rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel),'Output must be outside the game folder');
  for(const part of target.split(path.sep))assert(!protectedDir.test(part),'Protected game, Garage or Runner location');
  // Refuse redirected output ancestors, including Windows directory junctions.
  for(let p=parent;;p=path.dirname(p)){
    assert(!fs.lstatSync(p).isSymbolicLink(),'Output cannot pass through a symbolic link or junction');
    if(path.dirname(p)===p)break;
  }
  for(let p=real;;p=path.dirname(p)){
    assert(!marker.some(file=>stat(path.join(p,file))),'Protected game, Garage, Runner or prior trial folder');
    if(path.dirname(p)===p)break;
  }
  return target;
}
function readJob(input){
  const filename=local(input),s=stat(filename);
  assert(/\.zip$/i.test(filename)&&s?.isFile()&&s.size>0&&s.size<=512*1024*1024,'Expected an independent ZIP file');
  // loadBundle ignores entries that it does not need. For staging, account
  // for every member as well. Never extract member paths to the filesystem.
  const names=new Set();
  unzipSync(fs.readFileSync(filename),{filter:entry=>{
    const {name,originalSize}=entry;
    assert(names.size<16&&!names.has(name)&&originalSize>0,'Duplicate, empty or excessive ZIP entries');
    assert(/^(?:report|settings|workshop-settings|registration-readback|handling-readback)\.json$/.test(name)||
      /^badges\/[a-z0-9_]{1,48}\.(?:(?:color|normal)\.dgtex|vibadge)$/.test(name)||
      /^models\/[a-z0-9_]{1,52}\.zft$/.test(name)||
      /^definitions\/[a-z0-9_]{1,48}_(?:vehicleinfo|vehicleinfostr|geometry|handlinginfo|hullinfo)\.zmt$/.test(name),
      'Unexpected ZIP member');
    names.add(name);
    return false;
  }});
  assert(names.has('report.json')&&names.has('settings.json'),'Expected an independent workshop bundle');
  const job=loadBundle(filename);
  // Both are optional browser readbacks and are recomputed from the local tables.
  names.delete('registration-readback.json');
  names.delete('handling-readback.json');
  assert.deepEqual([...names].sort(),Object.keys(job.files).sort());
  return job;
}
function plan({files,report},jobs){
  const mounts=planMounts(report.manifest,report.ids.length,report.classes.length);
  const expected=[...mounts.addon,...mounts.shared,...mounts.indexes,mounts.handling.file];
  assert.deepEqual(expected.slice().sort(),Object.keys(files).sort());
  const items=new Map(),manifest={};
  function add(name,key){
    for(const part of name.split('/'))safeName(part);
    assert(!items.has(name));
    const bytes=files[key],entry=info(bytes);
    assert.deepEqual(entry,report.manifest[key],'Source SHA-256 or size mismatch for '+key);
    items.set(name,bytes);manifest[name]=entry;
  }
  for(const name of expected)add(stream+name,name);
  add(handling,mounts.handling.file);
  for(const name of menus)add(name,'VehicleForge/addons.tsv');
  const artwork=jobs.filter(j=>j.summary.appearance?.mode==='source');
  assert(artwork.length<=32,'Texture catalogue supports up to 32 cars');
  for(const {summary:s,files:assets} of artwork){
    for(const [i,file] of require('./appearance.cjs').inputs(s.id).entries()){
      const leaf=i===2?s.id+'.vibadge':s.appearance.keys[i]+'.dgtex';
      safeName(leaf);
      const name='mods/textures/VI-Workshop/'+leaf;
      assert(!items.has(name),'Duplicate artwork name');
      const bytes=assets[file],meta=info(bytes);
      assert.deepEqual(meta,s.resources[file],'Texture digest mismatch');
      items.set(name,bytes);manifest[name]=meta;
    }
  }
  const result={format:'vishva-local-trial/1',experimental:true,localOnly:true,
    texturedModels:artwork.map(j=>j.summary.id),
    notice:'本机临时试验目录。含本机共享表，请勿发行或分享。未安装，未启动游戏。',
    installable:false,inGameVerified:false,ids:report.ids,resources:report.resources,
    classes:report.classes.map(c=>c.file),handling:report.handling,
    fileCount:items.size,manifest};
  return {items,result};
}
function output(root,items,result){
  fs.mkdirSync(root,{mode:0o700}); // exclusive, even if another process just created it
  const dirs=new Set([root]);
  function write(name,bytes,digest){
    const filename=path.resolve(root,name);
    assert(filename.startsWith(root+path.sep),'Unexpected destination');
    let dir=root;
    for(const segment of name.split('/').slice(0,-1)){
      dir=path.join(dir,segment);
      if(!dirs.has(dir)){fs.mkdirSync(dir,{mode:0o700});dirs.add(dir)}
      assert(fs.lstatSync(dir).isDirectory()&&fs.realpathSync.native(dir)===dir,'Unexpected redirected directory');
    }
    fs.writeFileSync(filename,bytes,{flag:'wx',mode:0o600});
    assert.deepEqual(info(fs.readFileSync(filename)),digest,'Output SHA-256 or size mismatch for '+name);
  }
  // Only a verified set receives a report. Do not remove or overwrite a
  // partially written folder after an I/O error.
  for(const [name,data] of items)write(name,data,result.manifest[name]);
  const bytes=Buffer.from(JSON.stringify(result,null,2)+'\n');
  write(reportFile,bytes,info(bytes));
}
async function run(args){
  const {values,tokens}=parseArgs({args,tokens:true,allowPositionals:true,
    options:{game:{type:'string',multiple:true},out:{type:'string',multiple:true},input:{type:'string',multiple:true}}});
  const inputs=tokens.filter(t=>t.kind==='positional'||t.name==='input').map(t=>t.value);
  assert(values.game?.length===1&&values.out?.length===1&&inputs.length&&inputs.length<=maxJobs,usage);
  const game=fs.realpathSync.native(local(values.game[0]));
  assert(fs.statSync(game).isDirectory(),'Expected a local game directory');
  const root=destination(values.out[0],game);
  const jobs=inputs.map(readJob);
  const {items,result}=plan(await previewFleet({game,jobs}),jobs);
  assert.equal(destination(values.out[0],game),root,'Output parent changed');
  output(root,items,result);
  return {...result,output:root};
}
if(require.main===module)run(process.argv.slice(2)).then(r=>{
  console.log(r.notice);
  console.log(r.ids.join(', ')+' · '+r.fileCount+' 个文件已通过 SHA-256 复核');
  console.log(path.join(r.output,reportFile));
}).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={run};
