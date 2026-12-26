'use strict';
// Local preparation only. Never install or mutate the selected garage here.
// The only writable destination is a fresh subdirectory of local/native3.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {parseArgs}=require('node:util'),{createHash}=require('node:crypto');
const {unzipSync}=require('../vendor/fflate-0.8.2.js');
const {loadBundle}=require('./independent.cjs');
const {previewFleet,maxJobs}=require('./fleet.cjs');
const T=require('./registration-tables.cjs'),{catalog}=require('./registration.cjs');
const {vise}=require('./workshop.cjs'),{inputs}=require('./appearance.cjs');
const base=path.resolve(__dirname,'../local/native3');
const stream='mods/stream/',privateDir=stream+'vi-workshop-independent/';
const originalDir=stream+'vi-workshop-addons/',content=originalDir+'vehiclecontent.zmt';
const handling='mods/rpf/platform/data/vehiclehandling.zmt',textures='mods/textures/VI-Workshop/';
const menus=['mods/VIWorkshop/addons.tsv','WorkshopSession/VehicleForge/addons.tsv'];
// Same length/digest pairs as desktop/ProfileTexturePools.cs. These are the
// original 1.0.2.1 pool and the legacy pool with 14 extra texture entries.
const textureIndices=new Map([
  [195418624,'02add8dc1c4f8f485ef8abc5b4480b746e24fa4a546eb488ec37ff1b4d3c4e34'],
  [206642944,'15cb86cc5a5a25fef21ad3c65b04b7688205758e5afaf813c099aef040544fe0']
]);
const hash=b=>createHash('sha256').update(b).digest('hex');
const stat=p=>fs.lstatSync(p,{throwIfNoEntry:false});
const same=(x,y)=>path.relative(x,y)==='';
const rooted=(root,leaf)=>{const r=path.relative(root,leaf);return !path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep)};
const usage='node native3/garage-group.cjs --game GAME --runner RUNNER --input PACKAGE.zip --out local/native3/NEW_FOLDER [--name DISPLAY]';
function local(p){
  assert(typeof p==='string'&&p.trim()&&!/^[\\/]{2}/.test(p),'Expected a local path');
  p=path.resolve(p);
  assert(!/^[\\/]{2}/.test(p)&&!p.slice(path.parse(p).root.length).includes(':'),'Unsupported path');
  for(let q=p;;q=path.dirname(q)){
    assert(!stat(q)?.isSymbolicLink(),'Redirected path: '+q);
    if(q===path.dirname(q))break;
  }
  return p;
}
function filename(s){
  assert(/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(s)&&!s.endsWith('.')&&
    !/^(?:con|aux|nul|prn|com[0-9]|lpt[0-9])(?:\.|$)/i.test(s),'Unsafe filename '+s);
}
function destination(out,game,runner){
  const dest=local(out);
  filename(path.basename(dest));
  assert(same(path.dirname(dest),base)&&fs.lstatSync(base).isDirectory()&&!stat(dest)&&
    !rooted(game,dest)&&!rooted(runner,dest),'Output must be a new direct child of '+base);
  return dest;
}
function read(p,limit=1024*1024){
  const file=local(p),s=stat(file);
  assert(s?.isFile()&&s.size<=limit,'Missing or oversized file '+file);
  return fs.readFileSync(file);
}
const json=p=>JSON.parse(read(p).toString('utf8').replace(/^\uFEFF/,''));
function checkTextureIndex(root){
  const file=local(path.join(root,'data/ttdb/vehicles/ttdb_vehicles.ttpf'));
  assert(stat(file)?.isFile(),'Missing vehicle texture index: '+file);
  const fd=fs.openSync(file,'r');
  try{
    const {size}=fs.fstatSync(fd),expected=textureIndices.get(size);
    assert(expected,'Unsupported vehicle texture index length: '+size+' bytes at '+file);
    const sha=createHash('sha256'),chunk=Buffer.allocUnsafe(1024*1024);
    for(let at=0;at<size;){
      const n=fs.readSync(fd,chunk,0,Math.min(chunk.length,size-at),at);
      assert(n>0,'Incomplete vehicle texture index: '+file);
      sha.update(chunk.subarray(0,n));at+=n;
    }
    assert(fs.fstatSync(fd).size===size&&sha.digest('hex')===expected,'Unexpected vehicle texture index digest: '+file);
  }finally{fs.closeSync(fd)}
}
// Same boundary as Profile.Originals.RequireStandalone. Legacy ownership
// records are stop signs only. Ordinary add-on tables can still be merged.
function checkStandalone(runner,textured=false){
  const file=name=>local(path.join(runner,name));
  const message='Legacy garage is active or incomplete. Resolve it in its original workshop first.';
  assert(!stat(file('WorkshopVehicles/joint.json'))&&!stat(file('workshop-originals-pending.json')),message);
  const record=file('workshop-originals-v1.json');
  if(stat(record)){
    const state=json(record);
    assert(state&&typeof state==='object'&&!Array.isArray(state)&&!Object.values(state).includes('enabled'),message);
  }
  if(textured){
    assert(!stat(file('plugins/workshop-combined.asi'))&&!stat(file('plugins/roma-deps.asi')),
      'Legacy texture component present. Preserve it and use a separate garage.');
    assert.equal(hash(read(file('plugins/workshop-badges.asi'))),
      'fa9093d721291fa73fc0a3a545fbac57920aaef91b0de99b286295b5e1015f7d','Expected the active garage texture component');
  }
}
function checkRunner(runner,game,textured){
  checkStandalone(runner,textured);
  const home=path.dirname(path.dirname(runner));
  assert(path.basename(home).toLowerCase()==='vi-vehicle-workshop'&&
    path.basename(path.dirname(runner)).toLowerCase()==='drives'&&/\.vi$/i.test(runner),'Expected the saved garage');
  const saved=json(path.join(home,'workshop-profile-v1.json')),p=json(path.join(runner,'launcher-config.json')).paths;
  const v=json(path.join(runner,'vise-bundle.json'));
  assert(v.version==='0.9.0'&&v.target_build==='1.0.2.1'&&json(path.join(runner,'workshop-profile.json')).version===1);
  assert(same(saved.runner,runner)&&same(saved.game,game)&&same(p.gameDir,game)&&
    same(p.modsDir,path.join(runner,'mods'))&&same(p.dataDir,saved.data)&&same(p.cacheDir,saved.cache),
    'Garage profile or active launcher paths have changed');
}
// Same entry whitelist as trial-folder. Only the local resource readers supply
// shared data, never an index, script or table picked from a ZIP.
function loadJob(input,displayName){
  const file=local(input),s=stat(file);
  assert(/\.zip$/i.test(file)&&s?.isFile()&&s.size>0&&s.size<=512*1024*1024,'Expected an independent ZIP');
  const entries=new Set();
  unzipSync(fs.readFileSync(file),{filter:({name,originalSize})=>{
    assert(entries.size<16&&!entries.has(name)&&originalSize>0,'Duplicate, empty or excessive ZIP entries');
    assert(/^(?:report|settings|workshop-settings|registration-readback|handling-readback)\.json$/.test(name)||
      /^models\/[a-z0-9_]{1,52}\.zft$/.test(name)||
      /^badges\/[a-z0-9_]{1,48}\.(?:(?:color|normal)\.dgtex|vibadge)$/.test(name)||
      /^definitions\/[a-z0-9_]{1,48}_(?:vehicleinfo|vehicleinfostr|geometry|handlinginfo|hullinfo)\.zmt$/.test(name),
      'Unexpected ZIP member');
    entries.add(name);return false;
  }});
  assert(entries.has('settings.json')&&entries.has('report.json'),'Missing independent bundle metadata');
  const job=loadBundle(file);
  entries.delete('registration-readback.json');entries.delete('handling-readback.json');
  assert.deepEqual([...entries].sort(),Object.keys(job.files).sort());
  if(displayName!==undefined)job.displayName=displayName;
  return job;
}
function previousAliases(bytes){
  const table=T.parse(bytes),root=table.blocks[5].data,count=root.readUInt32LE(128);
  assert(count>2&&count<=777&&root.readBigUInt64LE(128)===T.pair(count),'Unexpected startup count');
  const names=table.resolve(root.readBigUInt64LE(136),'00000044',count*16);
  const aliases=[];
  for(let offset=32;offset<names.length;offset+=16){
    const n=names[offset+15]-128;
    assert(n>=1&&n<=14,'Invalid startup alias');
    const name=names.toString('ascii',offset,offset+n);
    assert(/^[a-z0-9]{1,14}$/.test(name));aliases.push(name);
  }
  return aliases;
}
function mergeCatalog(game,old,report){
  const aliases=previousAliases(old),components=report.classes.map(c=>c.file);
  const create=names=>catalog(game,report.ids,names,components);
  assert(create(aliases).equals(old),'Saved startup catalogue cannot be reproduced exactly');
  const all=aliases.concat(report.startup);
  assert(all.length<=775,'Too many startup aliases');
  const next=create(all);
  assert.deepEqual(previousAliases(next),all);
  return next;
}
function mergeMenu(old,fresh){
  assert(old.length&&old.at(-1)===10&&fresh.length&&fresh.at(-1)===10,'Incomplete menu');
  const merged=Buffer.concat([old,fresh]);
  assert(merged.length<=192*1024,'Menu exceeds supported size');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(merged),result=vise.readIndex(text);
  assert(result.ok&&result.rows.length===text.split('\n').length-1,'Invalid or duplicate menu ID');
  const models=new Set(),keys=new Set();
  for(const {id,hash:key} of result.rows){
    const short=vise.metaKey(id);
    assert(!models.has(key)&&!keys.has(short),'Conflicting vehicle key');
    models.add(key);keys.add(short);
  }
  return merged;
}
function streamFiles(runner){
  const found=new Map(),dirs=[path.join(runner,stream)];
  while(dirs.length){
    const dir=local(dirs.pop());
    for(const f of fs.readdirSync(dir,{withFileTypes:true})){
      const source=path.join(dir,f.name);
      assert(!f.isSymbolicLink(),'Linked stream entry '+source);
      if(f.isDirectory()){dirs.push(source);continue}
      assert(f.isFile(),'Unsupported stream entry');
      const name=f.name.toLowerCase(),ext=name.slice(-4),stem=name.slice(0,-4);
      if(!['.zft','.zmt'].includes(ext))continue;
      const key=ext==='.zmt'?vise.metaKey(stem):vise.hashBytes(Buffer.from(stem));
      for(const k of [name,name.replace(/^0x/,''),key+ext])found.set(k,source);
    }
  }
  return found;
}
function checkStream(existing,leaf){
  const name=path.basename(leaf),id=name.slice(0,-4),ext=name.slice(-4);
  const key=ext==='.zft'?vise.hashId(id):vise.metaKey(id);
  assert(!existing.has(name)&&!existing.has(key+ext),'Existing stream resource or class table conflicts with '+name);
}
function group(runner,game,jobs,{files,report}){
  const live=p=>path.join(runner,p);
  const payload=new Map(),backup=new Map(),Files=[];
  const Cars=report.models.map(m=>({Id:m.id,DisplayName:m.displayName,Key:m.owner}));
  const put=(Path,bytes,old=null)=>{
    for(const segment of Path.split('/'))filename(segment);
    assert(!payload.has(Path)&&bytes.length,'Empty or duplicate resource');
    if(old===null)assert(!stat(local(live(Path))),'Existing file '+Path);
    else backup.set(Path,old);
    payload.set(Path,bytes);
    Files.push({Path,Before:old===null?null:hash(old),After:hash(bytes)});
  };
  const existing=streamFiles(runner);
  assert(!stat(local(live(privateDir))),'Independent stream directory already occupied');
  for(const [file,info] of Object.entries(report.manifest))
    assert(files[file].length===info.bytes&&hash(files[file])===info.sha256,'Bad fleet resource '+file);
  for(const file of [...report.mounts.addon,...report.classes.map(c=>c.file),'vehiclehandling.zmt']){
    checkStream(existing,file);put(privateDir+file,files[file]);
  }
  put(handling,files['vehiclehandling.zmt']);
  const art=jobs.filter(j=>j.summary.appearance?.mode==='source');
  if(art.length){
    const folder=local(live(textures)),installed=fs.readdirSync(folder,{withFileTypes:true});
    assert(installed.every(f=>f.isFile())&&installed.filter(f=>/\.vibadge$/i.test(f.name)).length+art.length<=32,
      'Unsupported texture directory or too many cars');
    checkTextureIndex(runner);
    for(const {summary:s,files:assets} of art)for(const [i,file] of inputs(s.id).entries()){
      const leaf=i===2?s.id+'.vibadge':s.appearance.keys[i]+'.dgtex';
      assert.equal(hash(assets[file]),s.resources[file].sha256);
      put(textures+leaf,assets[file]);
    }
  }
  const old=read(live(content));
  put(content,mergeCatalog(game,old,report),old);
  const index=read(live(menus[0]),192*1024);
  assert(read(live(menus[1]),192*1024).equals(index),'Garage menus differ');
  const extra=Buffer.from(Cars.map(c=>vise.indexLine(c.Id,c.DisplayName)+'\n').join(''));
  assert(extra.equals(files['VehicleForge/addons.tsv']));
  const next=mergeMenu(index,extra);
  for(const menu of menus)put(menu,next,index);
  return {manifest:{Format:1,Cars,Files},payload,backup};
}
function output(root,{manifest,payload,backup}){
  fs.mkdirSync(root,{mode:0o700});
  const created=new Set();
  function write(name,bytes,digest){
    let dir=root;
    for(const segment of name.split('/').slice(0,-1)){
      dir=path.join(dir,segment);
      if(!created.has(dir)){fs.mkdirSync(dir,{mode:0o700});created.add(dir)}
      assert(fs.lstatSync(dir).isDirectory()&&same(fs.realpathSync.native(dir),dir),'Output redirected');
    }
    const file=local(path.join(root,name));
    assert(rooted(root,file));
    fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600});
    assert.equal(hash(read(file,bytes.length)),digest,'Candidate readback failed '+name);
  }
  for(const {Path,Before,After} of manifest.Files){
    write('payload/'+Path,payload.get(Path),After);
    if(Before!==null)write('original/'+Path,backup.get(Path),Before);
  }
  const bytes=Buffer.from(JSON.stringify(manifest,null,2)+'\n');
  write('group.json',bytes,hash(bytes));
  return {directory:root,sha256:hash(bytes),cars:manifest.Cars,files:payload.size,originals:backup.size};
}
async function run(args){
  const {values:v}=parseArgs({args,options:Object.fromEntries(['game','runner','out','input','name'].map(k=>[k,{type:'string',multiple:true}]))});
  assert(['game','runner','out'].every(k=>v[k]?.length===1)&&v.input?.length&&v.input.length<=maxJobs&&
    (!v.name||v.name.length===v.input.length),usage);
  const game=local(v.game[0]),runner=local(v.runner[0]),root=destination(v.out[0],game,runner);
  checkRunner(runner,game);
  const jobs=v.input.map((input,i)=>loadJob(input,v.name?.[i]));
  const textured=jobs.some(j=>j.summary.appearance?.mode==='source');
  if(textured)checkStandalone(runner,true);
  // previewFleet calls previewRegistration for every car before merging any
  // common table. Nothing from a submitted registration readback is trusted.
  const result=group(runner,game,jobs,await previewFleet({game,jobs}));
  checkRunner(runner,game,textured);
  assert.equal(destination(v.out[0],game,runner),root);
  return output(root,result);
}
if(require.main===module)run(process.argv.slice(2)).then(r=>console.log(JSON.stringify(r))).catch(e=>{
  console.error(e.message);process.exitCode=1;
});
module.exports={run,mergeCatalog,mergeMenu,checkStream,checkTextureIndex,checkStandalone,destination,loadJob,previousAliases};
