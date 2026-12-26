'use strict';
// Isolated one-model linkage experiment. No installation or disk output.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),{vise}=V;
const T=require('./registration-tables.cjs'),{aliases}=require('./registration-alias.cjs');
const {components,componentFile,geometryName}=require('./registration-components.cjs');
const {geometry}=require('./definitions-geometry.cjs');
const tireEngine=require('./tires.cjs'),paint=require('./paint.cjs');
const lampEngine=require('./lamps.cjs');
const lampFinishes=require('./lamp-finishes.cjs');
const {inspectDefinitions}=require('./definitions.cjs'),{inspectBinding}=require('./definitions-handling.cjs');
const {linkCatalogue,readSharedHandling}=require('./handling.cjs'),{readStock}=require('./handling-source.cjs');
const {auditLayout,auditLayoutFile}=require('./rig-layout.cjs');
function validateAliases(id,input){
  const result={},order=['vehicleinfostr','hullinfo','handlinginfo','vehicleinfo'];
  assert(input&&Object.keys(input).length===order.length,'需要四个经过核验的启动短名。');
  for(const kind of order){
    assert(Object.hasOwn(input,kind));
    const name=input[kind];assert(typeof name==='string'&&/^[a-z0-9]{1,14}$/.test(name));
    if(kind==='vehicleinfo')assert.equal(name,'vm'+vise.metaKey(id));
    else{
      assert(/^vs[a-z0-9]{7}$/.test(name));
      assert.equal(vise.metaKey(name),vise.metaKey(id+'/'+kind),'启动短名与车型不一致。');
    }
    result[kind]=name;
  }
  return result;
}
function strings(t,root,off,n){
  assert.equal(root.readBigUInt64LE(off),T.pair(n));
  const b=t.resolve(root.readBigUInt64LE(off+8),'00000044',16*n);
  return Array.from({length:n},(_,i)=>{
    const p=16*i;
    if(b[p+15]&128){
      const len=b[p+15]&127;
      assert(len>0&&len<=14&&b.subarray(p+len,p+15).every(v=>v===0));
      return b.toString('ascii',p,p+len);
    }
    const len=b.readUInt16LE(p+8);assert.equal(b.readUInt16LE(p+10),len+1);
    assert.equal(b.readUInt32LE(p+12),1);
    const v=t.resolve(b.readBigUInt64LE(p),'00000010',len+1);
    assert.equal(v[len],0);return v.toString('ascii',0,len);
  });
}
function catalog(game,id,resources,component){
  const t=T.parse(Buffer.isBuffer(game)?game:T.vehicleContent(game)),orig=['common_vehicle','lights_and_vehicleinfo'];
  const root=t.blocks[5].data,models=strings(t,root,64,327),names=t.blocks[3].data;
  assert.deepEqual(strings(t,root,128,2),orig);
  assert.equal(root.readBigUInt64LE(136),T.addr(3,names.length-32));
  assert.deepEqual(models.slice().sort(),V.stock.ids.slice().sort());
  const ids=Array.isArray(id)?id:[id],components=Array.isArray(component)?component:[component];
  assert(ids.length&&components.length&&ids.every(s=>vise.validId(s)&&!vise.reservedId(s)));
  const existing=[...models,...orig,'vehiclecontent','vehiclehandling',...components.map(name=>name.slice(0,-4)),
    ...ids.flatMap(s=>[s,s+'_hi',s+'_mid',geometryName(s)])];
  // Shared catalogue names may include hyphens, unlike authored model IDs.
  const encoded=new TextEncoder(),reserved32=new Set(existing.map(vise.metaKey));
  const reserved64=new Set(existing.map(name=>vise.hashBytes(encoded.encode(name.toLowerCase()))));
  const extra=Buffer.alloc(resources.length*16);
  for(const [i,name] of resources.entries()){
    assert(/^[a-z0-9]{1,14}$/.test(name));
    const k=vise.metaKey(name),m=vise.hashId(name);
    assert(!reserved32.has(k)&&!reserved64.has(m),'duplicate startup resource');
    reserved32.add(k);reserved64.add(m);
    extra.write(name,i*16,'ascii');extra[16*i+15]=128+name.length;
  }
  const pools=t.blocks.map(b=>b?.data);
  pools[3]=Buffer.concat([names,extra]);pools[5]=Buffer.from(root);pools[5].writeBigUInt64LE(T.pair(2+resources.length),128);
  const out=T.encode(t,pools),after=T.parse(out);
  assert.deepEqual(strings(after,after.blocks[5].data,64,327),models);
  assert.deepEqual(strings(after,after.blocks[5].data,128,2+resources.length),orig.concat(resources));
  const restore=after.blocks.map(b=>b?.data);
  restore[3]=restore[3].subarray(0,names.length);restore[5]=Buffer.from(restore[5]);restore[5].writeBigUInt64LE(T.pair(2),128);
  assert(T.encode(after,restore).equals(t.data));
  return out;
}
// A renamed file can have a valid digest and the same skeleton as another
// build. Check both embedded names, including their terminating zero byte.
function checkModelNames(bytes,stem){
  assert(bytes.length>=256,'truncated ZFT '+stem);
  const length=bytes.readUInt32LE(8)&~15;
  assert(length>=240&&length<=bytes.length-16,'invalid ZFT CPU length '+stem);
  const cpu=bytes.subarray(16,16+length);
  function ptr(at,size){
    const p=Number(cpu.readBigUInt64LE(at)-0x50000000n);
    assert(p>=0&&p+size<=length,'model name pointer out of bounds '+stem);
    return p;
  }
  for(const [node,name] of [[0,stem],[ptr(24,176),stem+'.#ft']]){
    const p=ptr(node+168,name.length+1);
    assert(cpu.subarray(p,p+name.length+1).equals(Buffer.from(name+'\0')),'model name mismatch '+stem);
  }
}
async function previewRegistration({game,files,summary,lamps,displayName=summary.id}){
  const {id,bones,wheels,handling}=summary;
  assert.equal(summary.format,'vishva-standalone/1');
  assert.equal(summary.donor,null);assert.equal(summary.installable,false);assert.equal(summary.inGameVerified,false);
  assert(vise.validId(id)&&!vise.reservedId(id));
  const web=typeof game!=='string';
  if(web)assert(game?.levels&&game?.data&&game?.packs&&game?.aliases,'缺少原始共享表或启动名称。');
  const verified=web?validateAliases(id,game.aliases):null;
  const index=vise.indexLine(id,displayName)+'\n';
  const read=name=>{
    const b=files[name];assert(b instanceof Uint8Array&&b.length>0&&b.length<=192*1024*1024,'missing or oversized '+name);
    return Buffer.from(b);
  };
  if(summary.layers?.base?.lights||bones.some(b=>b.lampControl))assert(summary.lamps,'missing lamp settings');
  if(bones.some(b=>b.plateRole))assert(summary.plates,'missing plate settings');
  if((summary.lamps||summary.plates)&&files['settings.json']){
    const settings=JSON.parse(new TextDecoder().decode(read('settings.json')));
    if(summary.lamps){
      // Older fitted archives must replay their original optical choices.
      // Opening a GLB project for a new build still uses current defaults.
      const oldLayers=summary.tool==='1.2.1'&&summary.lamps.match;
      if(oldLayers){
        require('./lamp-match.cjs').validate(settings.lampMatch,lampEngine.inputTypes);
        assert(settings.lampMatch?.diodes===undefined&&settings.lampMatch?.transfer===undefined,
          'unexpected lighting modes on legacy archive');
      }
      lampEngine.verifySettings(summary.lamps,oldLayers?{...settings,
        lampMatch:{...settings.lampMatch,diodes:'off',transfer:'off'}}:settings);
      require('./lamp-style.cjs').verifyOutput(summary.lamps,settings);
    }
    if(summary.plates)require('./plates.cjs').verifySettings(summary.plates,settings);
  }
  const raw=Object.fromEntries(['vehicleinfo','hullinfo','vehicleinfostr','handlinginfo'].map(kind=>[kind,read('definitions/'+id+'_'+kind+'.zmt')]));
  const expected=['models/'+id+'.zft','models/'+id+'_mid.zft','models/'+id+'_hi.zft',
    ...[...Object.keys(raw),'geometry'].map(k=>'definitions/'+id+'_'+k+'.zmt')];
  const appearance=require('./appearance.cjs'),art=summary.appearance?.mode==='source';
  if(art)expected.push(...appearance.inputs(id));
  assert(summary.resources&&Object.keys(summary.resources).length===expected.length,'Missing resource manifest');
  for(const name of expected){
    const item=summary.resources[name],data=files[name];
    assert(item&&data instanceof Uint8Array&&item.bytes===data.length&&item.sha256===await V.io.digest(data),'Resource mismatch: '+name);
  }
  const definitions=inspectDefinitions({main:raw.vehicleinfo,hull:raw.hullinfo,stream:raw.vehicleinfostr},id,
    {lamps:summary.lamps,plates:summary.plates,bones,cabinNative:summary.appearance?.cabinNative,sourceCabin:['1.2.3','1.2.4','1.2.5','1.1.0','1.1.1'].includes(summary.tool)||!!summary.appearance?.cabinFidelity,requireLights:!!summary.definitions?.lighting});
  if(summary.lightOutput!==undefined)assert.deepEqual(summary.lightOutput,
    require('./lamp-output.cjs').report(summary.lamps,definitions.lighting),'effective lighting readback mismatch');
  assert.equal(!!definitions.gamePlates,!!summary.definitions.gamePlates,'native plate selection mismatch');
  assert.equal(definitions.turbo??0,summary.definitions.turbo??0,'turbo selection mismatch');
  assert.equal(definitions.exhaustEffect??'default',summary.definitions.exhaustEffect??'default','exhaust flame mismatch');
  require('./powertrain.cjs').validateEffects({engineType:handling.values.engineType,stockHandlingId:handling.values.stockHandlingId,audioName:summary.audioName,
    exhaustVfx:definitions.exhaustVfx,turbo:definitions.turbo,exhaustEffect:definitions.exhaustEffect});
  if(handling.values.engineType==='ev')assert.equal(summary.outlets?.items.length,0,'unexpected electric exhaust sockets');
  if(definitions.exhaustEffect&&definitions.exhaustEffect!=='default')assert(summary.outlets?.items.length>0,'missing exhaust outlet');
  if(summary.audioName!==undefined){
    assert.equal(definitions.exhaustVfx??'sports',summary.exhaustVfx,'exhaust effect set mismatch');
    const audio=summary.audioName;
    assert(audio===''||audio==='default_car'||V.stock.ids.includes(audio),'unknown engine audio');
    assert.equal(definitions.audioKey,audio?vise.metaKey(audio):'00000000','engine audio key mismatch');
    if(files['settings.json']){
      const spec=JSON.parse(new TextDecoder().decode(read('settings.json')));
      assert.equal(spec.turbo??0,definitions.turbo??0,'turbo level mismatch');
      assert.equal(spec.exhaustEffect??'default',definitions.exhaustEffect??'default','exhaust flame setting mismatch');
      assert.equal(spec.exhaustVfx??'sports',summary.exhaustVfx,'exhaust setting mismatch');
      assert.equal(spec.audioName??'',audio,'engine audio selection mismatch');
      assert.deepEqual(require('./handling.cjs').recipe(spec),handling,'powertrain settings mismatch');
    }
  }
  await appearance.validate(summary,files);
  require('./cabin-fidelity.cjs').validate(summary,files);
  require('./atlas-shader.cjs').validateFinishes(summary.appearance,definitions);
  const binding=inspectBinding(raw.handlinginfo,id);
  assert.equal(binding.handlingKey,definitions.handlingKey);assert.equal(binding.key,handling.key);
  assert.equal(handling.id,id);assert.equal(definitions.owner,binding.owner);
  for(const [field,value] of Object.entries(definitions))assert.deepEqual(summary.definitions[field],value);
  assert.equal(!!definitions.nativeTires,summary.tires?.mode==='native','native tyre selection mismatch');
  const [front,rear]=tireEngine.scales(wheels,summary.tires);
  assert.equal(Math.fround(front),definitions.wheelScale);
  assert.equal(Math.fround(rear),definitions.wheelScaleRear);
  const output={},rows=[];
  function add(name,bytes){
    const stem=name.slice(0,-4),key=name.endsWith('.zft')?vise.hashId(stem):vise.metaKey(stem);
    assert(!output['addon/'+name]&&!rows.some(row=>row.endsWith('\t'+key)));
    rows.push(name+'\t'+key);output['addon/'+name]=bytes;
  }
  let signature;
  const surfaces={},motion={},motionCache={},primaryHulls={},glass={},windowAccess={},finishUsage=new Map();
  assert.deepEqual(definitions.lampFinishSlots,summary.definitions.lampFinishSlots,'lamp finish report mismatch');
  const glassBones=summary.glassBones??[];
  assert(Array.isArray(glassBones)&&new Set(glassBones).size===glassBones.length);
  // Only old, tagged bundles contain the pre-0.11.7 sphere convention.
  const legacySphere=/^0\.11\.[0-6]$/.test(summary.tool);
  // The 0.11.7 material trial already uses the new role assignment.
  // Only a readback of a tagged old bundle can select the old convention.
  const legacyChassisMaterial=legacySphere||
    (summary.tool==='0.11.7'&&summary.trial?.purpose!=='chassis-detail-material-only');
  for(const [suffix,level] of [['','base'],['_mid','mid'],['_hi','hi']]){
    const name=id+suffix+'.zft',bytes=read('models/'+name);
    checkModelNames(bytes,id+suffix);
    const p=await vise.probeResource(new File([bytes],name));
    assert.equal(p.conflicts,0);assert.equal(p.levels,level==='mid'?2:1);
    assert(p.skeletonKey);if(signature)assert.equal(p.skeletonKey,signature);signature=p.skeletonKey;
    const buf=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
    const rig=require('./rig.cjs').verifyRig(buf,{bones,lamps:summary.lamps});
    if(summary.plates)require('./plates.cjs').verify(buf,summary.plates,definitions);
    const layout=V.native.fragment.layout(buf);
    if(summary.outlets){
      const paths=summary.layers[level].outletPaths;
      const checked=require('./outlets.cjs').verify(buf,summary.outlets,paths?layout:undefined);
      if(paths)assert.deepEqual(checked.paths,paths,'exhaust path report mismatch');
    }
    if(summary.lamps)assert.deepEqual(lampEngine.verify(layout,bones,summary.lamps,level,summary.appearance),
      summary.layers[level].lights,'lamp surface report mismatch');
    // Earlier projects have no surface extension in either tier. Once
    // present, require both tiers and validate against their own GPU draws.
    if(summary.lamps){
      if(definitions.lampFinishSlots)lampFinishes.scan(finishUsage,layout,bones);
      const required=!!(summary.layers.hi.lampSurfaces||summary.layers.mid.lampSurfaces);
      assert.deepEqual(require('./lamp-surface-table.cjs').verify(layout,bones,level,required),
        summary.layers[level].lampSurfaces,'lamp surface table report mismatch');
    }
    surfaces[level]=require('./drawing.cjs').checkSurfaces(layout,bones,level,undefined,art&&!summary.appearance.requested,glassBones,undefined,summary.lamps,summary.appearance);
    const exposure=tireEngine.checkDraws(layout,bones,wheels,summary.tires,summary.rightMount,level);
    if(summary.layers[level].rimExposure)assert.deepEqual(exposure,summary.layers[level].rimExposure,'wheel exposure mismatch');
    if(summary.appearance?.paint)assert.deepEqual(paint.checkDraws(layout,bones,level,summary),
      summary.layers[level].paintTriangles,'paint triangle report mismatch');
    if(summary.appearance?.emblems)assert.deepEqual(require('./emblem-verify.cjs').verifyEmblems(layout,bones,summary.appearance,summary.lamps,level),
      summary.layers[level].emblems,'emblem report mismatch');
    // Older reports have no motion fields. Recover the evidence from the
    // actual models, including the base cage referenced by the other tiers.
    motion[level]=require('./drawing.cjs').checkMotion(layout,summary.assignments,motionCache);
    if(summary.appearance?.doorEdges||summary.layers[level].doorEdges)
      assert.deepEqual(require('./door-edges.cjs').verify(layout,bones,level,summary.appearance,motion[level],summary.lamps),
        summary.layers[level].doorEdges,'车门补边回读记录不一致。');
    require('./lamp-damage.cjs').verify(layout,bones,motionCache.groups,summary.lamps);
    if(art){
      const bindings=V.compiler.badgeMaterials.surfaces(buf,layout,summary.appearance.keys,summary.appearance.cabinNative);
      require('./cabin-native.cjs').verify(layout,summary.appearance,level,bindings);
      require('./interior-render.cjs').verify(layout,summary.appearance,level,bindings,V.compiler.badgeTextures.keys(id,summary.appearance.revision));
      require('./cabin-fidelity.cjs').readback(summary.appearance,layout,level,null,bindings);
    }
    // Geometry coverage was measured during assembly. Re-check the physical
    // tree, mass, wheel count and crash links without loading the source mesh.
    const physics=require('./physics.cjs').verifyPhysics(buf,{
      bones,glassBones,massKg:handling.values.massKg,parts:[],legacySphere,legacyChassisMaterial,
      sourceVersion:summary.tool,legacyPanelBoxes:summary.tool==='0.13.0'
    },level);
    if(summary.damageParts||!/^0\.(?:11|12)\.\d+$/.test(summary.tool)){
      const recorded=summary.layers[level];
      if(bones.some(b=>b.suspensionRole)||!/^0\.(?:(?:11|12)\.\d+|13\.0)$/.test(summary.tool)){
        assert(rig.suspension?.corners===4&&physics.brakeDiscs===4,'incomplete wheel suspension');
        assert.deepEqual(rig.suspension,recorded.skeleton.suspension,'suspension report mismatch');
        assert.equal(physics.brakeDiscs,recorded.physics.brakeDiscs,'brake cylinder report mismatch');
      }
      assert.equal(physics.damageTag,recorded.physics.damageTag,'damage tag report mismatch');
      assert.deepEqual(physics.damageSolver,recorded.physics.damageSolver,'damage solver report mismatch');
      assert.deepEqual(physics.damageParts,recorded.physics.damageParts,'physical attachment report mismatch');
      const panels=require('./damage-readback.cjs').verify(layout,bones,summary.damageParts,physics,motionCache.groups,level);
      assert.deepEqual(panels,recorded.damageDraws,'visible panel report mismatch');
      if(summary.appearance?.paint?.ids.length)assert.deepEqual(paint.damageReport(layout),recorded.paintDamage,
        'paint damage channels mismatch');
    }
    const {glassProfile,verifyGlass}=require('./glass-break.cjs');
    glass[level]=verifyGlass(layout,bones,physics.glassSlots,glassProfile(summary.tool));
    windowAccess[level]=require('./glass-access.cjs').checkAccess(buf,physics.glassSlots);
    if(summary.layers[level].windowAccess||!/^0\.11\.\d+$/.test(summary.tool))
      assert.deepEqual(windowAccess[level],summary.layers[level].windowAccess??[],'side window access report mismatch');
    assert.deepEqual(windowAccess[level],windowAccess.base,'inconsistent side window access across tiers');
    assert.deepEqual(glass[level],summary.layers[level].glass??[],'glass break record mismatch');
    assert.equal(glass[level].length,glassBones.length);
    assert.deepEqual(physics.glassSlots,summary.layers[level].physics?.glassSlots??[],'glass collision report mismatch');
    assert.deepEqual(physics.glassSlots,summary.layers.base.physics?.glassSlots??[],'inconsistent glass collision across tiers');
    primaryHulls[level]=physics.primaryHull;
    if(!legacySphere)assert.deepEqual(physics.primaryHull,summary.layers[level].physics.primaryHull,'primary collision report mismatch');
    assert.deepEqual(physics.primaryHull,primaryHulls.base,'inconsistent primary collision hull across tiers');
    assert.equal(physics.tires,4);add(name,bytes);
  }
  if(definitions.lampFinishSlots)assert.deepEqual(lampFinishes.selected(finishUsage),definitions.lampFinishSlots,
    'lamp finish selection disagrees with rendered model');
  const cabin=web?await auditLayoutFile(game.packs,definitions.layoutKey,bones):auditLayout(game,definitions.layoutKey,bones);
  assert(cabin.globalTablesChecked&&cabin.bindingsOk,'unresolved seat or door');
  const component=components(await T.componentSource(game,componentFile(summary)),summary,lamps);
  const spatial=read('definitions/'+id+'_geometry.zmt');
  const support=geometry(raw.hullinfo,summary.bounds);
  assert(spatial.equals(support.bytes),'geometry resource does not match the model hull');
  const name=geometryName(id);
  assert.equal(component.report.geometryKey,vise.metaKey(name));
  // A direct-root spatial resource is referenced by the component catalogue.
  // Only dictionary roots are added to the startup bundle list.
  add(name+'.zmt',spatial);
  const startup=verified||validateAliases(id,aliases(id));
  output['vehiclecontent.zmt']=catalog(await T.vehicleContent(game),id,Object.values(startup),component.file);
  for(const [kind,name] of Object.entries(startup))add(name+'.zmt',raw[kind]);
  output[component.file]=component.bytes;
  const catalogue=await linkCatalogue(web?await readSharedHandling(game.data):readStock(game),[{id,...handling.values}]);
  output['vehiclehandling.zmt']=Buffer.from(catalogue.bytes);
  output['VehicleForge/addons.tsv']=Buffer.from(index);
  output['VehicleForge/resources.tsv']=Buffer.from(rows.join('\n')+'\n');
  assert.equal(rows.length,8);assert.equal(Object.keys(output).length,13);
  const manifest=Object.fromEntries(await Promise.all(Object.entries(output).map(async([path,b])=>[path,{bytes:b.length,sha256:await T.sha(b)}])));
  const mounts=require('./registration-mounts.cjs').planMounts(manifest,1,1);
  return {files:output,report:{id,startup,resources:rows.length,manifest,mounts,component:component.report,handling:catalogue.report,
    geometry:{file:name+'.zmt',...support.report},seatTables:cabin.globalTablesChecked,owner:definitions.owner,handlingKey:definitions.handlingKey,layoutKey:definitions.layoutKey,
    surfaces,motion,primaryHulls,glass,windowAccess,donor:null,installable:false,inGameVerified:false,warnings:[
      ...(legacyChassisMaterial?['This bundle uses the old chassis collision material. Rebuild from the original model and settings to update it.']:[]),
      'Startup acceptance of empty PRD0 LSNS lists and unchanged PSIN LSNS data is unverified.',
      'A streamed vehiclehandling.zmt alone does not establish a HANDLING_FILE redirect. Verify the platform mount for this session.',
      'Loading of the separate geometry file and lamp flags is untested. No external wheel or livery catalogue.',
      'Desktop 0.10.5 requires donor identity and blocks this handling path.'
    ]}};
}
function existingAliases(bytes){
  const t=T.parse(bytes),root=t.blocks[5].data,n=root.readUInt32LE(128);
  assert(n>=2&&n<=777);
  return strings(t,root,128,n).slice(2);
}
module.exports={previewRegistration,catalog,validateAliases,existingAliases};
