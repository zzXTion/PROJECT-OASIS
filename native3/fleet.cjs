'use strict';
// Node-only readback. The caller supplies independent builds. No installation,
// persistent output, or loading of an existing add-on registry takes place.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),{vise}=V;
const {previewRegistration,catalog}=require('./registration.cjs');
const {components,componentFile,geometryName}=require('./registration-components.cjs');
const {index}=require('./registration-source.cjs'),T=require('./registration-tables.cjs');
const {recipe,linkCatalogue}=require('./handling.cjs'),{readStock}=require('./handling-source.cjs');
const lod=['','_mid','_hi'];
const startupKinds=['vehicleinfostr','hullinfo','handlinginfo','vehicleinfo'];
const maxJobs=V.nativeCatalog.maxExtra; // Same limit as readIndex and the handling linker.
const dec=bytes=>JSON.parse(Buffer.from(bytes).toString('utf8'));

// Reserve both resource key spaces up front. For example, one model cannot
// take another model's high-detail name, geometry name or startup alias.
function plan(jobs){
  assert(Array.isArray(jobs)&&jobs.length>0&&jobs.length<=maxJobs,'fleet size must be 1–'+maxJobs);
  const names=new Set(),short=new Set(),long=new Set();
  const remember=(stem,authored)=>{
    const key=vise.metaKey(stem),hash=vise.hashBytes(Buffer.from(stem.toLowerCase()));
    if(authored)assert(!names.has(stem)&&!short.has(key)&&!long.has(hash)&&!/^0+$/.test(key)&&!/^0+$/.test(hash),
      'duplicate or reserved fleet resource '+stem);
    names.add(stem);short.add(key);long.add(hash);
  };
  for(const stem of ['common_vehicle','lights_and_vehicleinfo','vehiclehandling','car',
    ...Object.keys(index).map(x=>x.replace(/\.zmt$/,''))])remember(stem,false);
  for(const stock of V.stock.ids)for(const suffix of lod)remember(stock+suffix,false);
  const ids=[],lines=[];
  for(const job of jobs){
    const id=job?.summary?.id;
    assert(vise.validId(id)&&!vise.reservedId(id),'invalid or stock vehicle ID');
    assert(!Object.hasOwn(job,'aliases')&&!Object.hasOwn(job,'startup'),'fleet resolves its own startup aliases');
    for(const stem of [...lod.map(s=>id+s),geometryName(id),'vm'+vise.metaKey(id),id+'_engine'])remember(stem,true);
    ids.push(id);lines.push(vise.indexLine(id,job.displayName??id));
  }
  const menu=lines.join('\n')+'\n',read=vise.readIndex(menu);
  assert(read.ok&&read.rows.length===jobs.length);
  assert.deepEqual(read.rows.map(x=>x.id),ids);
  return {ids,menu,lines,addAlias:name=>remember(name,true)};
}
function tuning(job){
  const {summary:s,files}=job;
  assert(s.format==='vishva-standalone/1'&&s.installable===false&&s.inGameVerified===false&&s.donor===null,
    'expected an independent offline build');
  const spec={...s.handling.values,id:s.id};
  assert.deepEqual(recipe(spec),s.handling,'handling does not belong to this model');
  if(files['settings.json'])assert.deepEqual(recipe(dec(files['settings.json'])),s.handling,'changed handling settings');
  if(files['report.json'])assert.deepEqual(dec(files['report.json']),JSON.parse(JSON.stringify(s)),'changed build report');
  return spec;
}
function appendResources(files,rows,seen,source,r){
  const expected=[...lod.map(s=>r.id+s+'.zft'),geometryName(r.id)+'.zmt',
    ...startupKinds.map(k=>r.startup[k]+'.zmt')];
  const list=source['VehicleForge/resources.tsv'].toString('utf8').trimEnd().split('\n');
  assert.equal(list.length,expected.length);
  for(const [i,name] of expected.entries()){
    const stem=name.slice(0,-4),key=name.endsWith('.zft')?vise.hashId(stem):vise.metaKey(stem);
    assert.equal(list[i],name+'\t'+key);
    const file='addon/'+name;
    assert(!seen.has(key)&&!Object.hasOwn(files,file),'duplicate resource '+name);
    assert(Buffer.isBuffer(source[file])&&source[file].length>0);
    seen.add(key);rows.push(list[i]);files[file]=source[file];
  }
}
// components() checks each insertion against the preceding bytes. Re-read
// every owner through the final pointer list to also check earlier siblings.
function verifyClass(bytes,group){
  const t=T.parse(bytes),pool=tag=>t.blocks[t.tags[tag]].data;
  const pairs=pool('00000007'),heads=pool('06b510a2');
  assert.equal(heads.length,56*group.cars);
  assert.equal(pool('70a06c31').readBigUInt64LE(40),T.pair(pairs.length/8));
  for(const [j,id] of group.ids.entries()){
    const i=group.originalCars+j,at=i*16;
    const head=t.resolve(pairs.readBigUInt64LE(at),'06b510a2',56);
    const row=t.resolve(pairs.readBigUInt64LE(at+8),'35113883',176);
    assert.equal(pairs.readBigUInt64LE(at),T.addr(t.tags['06b510a2'],56*i));
    for(const block of [head,row])assert.equal(block.readBigUInt64LE(8),BigInt('0x'+vise.hashId(id)));
    assert.equal(T.hex(head.readUInt32LE(52)),vise.metaKey(geometryName(id)));
    const variant=t.resolve(row.readBigUInt64LE(24),'a73568b2',24);
    const models=t.resolve(variant.readBigUInt64LE(16),'0000004f',24);
    for(const [i,suffix] of ['_hi','_mid',''].entries())
      assert.equal(models.readBigUInt64LE(8*i),BigInt('0x'+vise.hashId(id+suffix)));
  }
}
async function previewFleet({game,jobs}){
  assert(typeof game==='string'&&game.length,'a local game directory is required');
  const {ids,menu,lines,addAlias}=plan(jobs),specs=jobs.map(tuning);
  const files={},classes=new Map(),models=[],startup=[],rows=[],seen=new Set(),warnings=new Set();
  for(const [i,job] of jobs.entries()){
    const {summary,lamps,displayName}=job,id=ids[i];
    // Keep single-car validation of ZFT, geometry, seat bindings and dictionaries.
    // Discard its per-car startup and handling tables in favour of a single merge.
    const {files:one,report:r}=await previewRegistration({game,files:job.files,summary,lamps,displayName});
    assert.equal(r.id,id);assert.equal(r.owner,vise.hashId(id));assert.equal(r.handlingKey,vise.metaKey(id));
    assert.equal(one['VehicleForge/addons.tsv'].toString('utf8'),lines[i]+'\n');
    for(const k of startupKinds){
      const name=r.startup[k];
      if(k==='vehicleinfo')assert.equal(name,'vm'+vise.metaKey(id));
      else{assert.equal(vise.metaKey(name),vise.metaKey(id+'/'+k));addAlias(name)}
      startup.push(name);
    }
    appendResources(files,rows,seen,one,r);
    const file=componentFile(summary);
    assert.equal(r.component.file,file);
    if(!classes.has(file))classes.set(file,{file,originalCars:r.component.originalCars,cars:r.component.originalCars,ids:[]});
    const group=classes.get(file);
    // The first row is already validated. Later cars in the same class must
    // append to the latest private copy, never to the initial game catalogue.
    const merged=group.ids.length?components(files[file],summary,lamps):{bytes:one[file],report:r.component};
    const component=merged.report;
    assert(component.originalRowsPreserved&&component.originalCars===group.cars&&component.cars===group.cars+1);
    assert.equal(component.geometryKey,r.component.geometryKey);
    files[file]=merged.bytes;group.ids.push(id);group.cars++;
    models.push({id,displayName:displayName??id,owner:r.owner,handlingKey:r.handlingKey,layoutKey:r.layoutKey,
      seatTables:r.seatTables,startup:r.startup,geometry:r.geometry,component});
    r.warnings.forEach(w=>warnings.add(w));
  }
  for(const [file,group] of classes)verifyClass(files[file],group);
  files['vehiclecontent.zmt']=catalog(game,ids,startup,[...classes.keys()]);
  const root=T.parse(files['vehiclecontent.zmt']).blocks[5].data;
  assert.equal(root.readBigUInt64LE(128),T.pair(2+4*ids.length));
  const handling=await linkCatalogue(readStock(game),specs);
  assert.equal(handling.report.total,handling.report.stockCount+ids.length);
  files['vehiclehandling.zmt']=Buffer.from(handling.bytes);
  files['VehicleForge/addons.tsv']=Buffer.from(menu);
  files['VehicleForge/resources.tsv']=Buffer.from(rows.join('\n')+'\n');
  assert.equal(rows.length,8*ids.length);
  assert.equal(Object.keys(files).length,8*ids.length+4+classes.size);
  const manifest={};
  for(const [name,b] of Object.entries(files))manifest[name]={bytes:b.length,sha256:await T.sha(b)};
  warnings.add('Offline batch only. Existing add-on installations and runtime loading are outside this check.');
  const mounts=require('./registration-mounts.cjs').planMounts(manifest,ids.length,classes.size);
  return {files,report:{ids,models,resources:rows.length,classes:[...classes.values()],startup,mounts,
    handling:handling.report,manifest,donor:null,installable:false,inGameVerified:false,warnings:[...warnings]}};
}
module.exports={previewFleet,maxJobs,plan};
