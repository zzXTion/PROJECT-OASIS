'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),C=V.compiler;
const {Arena}=require('./arena.cjs'),D=require('./drawing.cjs'),R=require('./rig.cjs'),P=require('./physics.cjs');
const {vehicle,coordinates,inspectFixtures}=require('./vehicle.cjs');
const plates=require('./plates.cjs'),lamps=require('./lamps.cjs'),outlets=require('./outlets.cjs');
const glass=require('./glass-break.cjs');
const {verifySwing}=require('./door-fit.cjs');
const {complete}=require('./glass-panes.cjs');
const interior=require('./interior-plan.cjs'),interiorRenderer=require('./interior-render.cjs');
const appearanceEngine=require('./appearance.cjs');
const paint=require('./paint.cjs'),tireEngine=require('./tires.cjs');
const damageReadback=require('./damage-readback.cjs');
const shell=require('./damage-shell.cjs');
const doorEdges=require('./door-edges.cjs');
const {coverSections}=require('./wheel-covers.cjs');
const {mountedSections,previewTurns}=require('./wheel-mount.cjs');
const {readWheelFaces}=require('./wheel-readback.cjs'),{wheelStatus}=require('./wheel-orientation.cjs');
const effects=require('./effects-common.cjs').applyCommon(require('./effects.json'));
const {buildDefinitions}=require('./definitions.cjs'),{binding,inspectBinding}=require('./definitions-handling.cjs');
const {recipe,linkCatalogue,checkSharedHandling}=require('./handling.cjs');
const {geometry}=require('./definitions-geometry.cjs');
const {checkCommonLayout}=require('./rig-layout.cjs');
const surfaceTable=require('./lamp-surface-table.cjs');
const lampFinishes=require('./lamp-finishes.cjs');
const lodPanels=require('./lod-panels.cjs');
const budgets={base:[29000,54000],mid:[98000,175000],hi:[420000,740000]};
const utf8=s=>new TextEncoder().encode(s);
function measure(draws,layout){
  let error=0,triangles=0;
  C._drawable.verifyBindings(layout,draws.items);
  for(const group of layout.levels){
    for(const [i,draw] of group.entries()){
      const part=draws.items[i],ids=V.native.fragment.indices(layout.gpu,draw);
      const {positions:q}=V.native._preview.geometry(layout.gpu,draw.vb),p=part.positions;
      assert(ids.length===part.ids.length&&ids.every((v,j)=>v===part.ids[j]),'三角面顺序回读失败');
      assert.equal(q.length,p.length);
      for(let j=0;j<p.length;j+=3)error=Math.max(error,Math.abs(p[j]-q[j]),Math.abs(p[j+1]+q[j+2]),Math.abs(p[j+2]-q[j+1]));
      triangles+=ids.length/3;
    }
  }
  assert(error<=.00014,'成品顶点解码误差超过 0.14 mm。');
  return {maxVertexErrorMm:error*1000,triangles};
}
async function tier(m,level,motionCache={},finishUsage=new Map()){
  const a=new Arena(),cfg={...m,level};
  Object.assign(cfg,D.begin(a,cfg,effects));
  const rig=R.writeRig(a,cfg);assert(!rig.unaligned.length,'铰链轴不一致');
  const physical=m.originalParts?{...cfg,parts:m.physicalParts??m.originalParts}:cfg;
  const reserve=lamps.budget(m.lamps),limits=budgets[level].map((v,k)=>v-reserve[k]);
  const shape=P.writePhysics(a,physical),visible=lamps.visible(m.lamps,m.parts);
  const wheels=tireEngine.reductionParts(complete(visible).concat(m.covers||[]),m.wheels,m.tires);
  const pipes=level!=='base'&&m.pipeMeshes?wheels.flatMap(p=>m.pipeMeshes.get(p)||p):wheels;
  const raw=outlets.reductionParts(pipes,m.outlets);
  const cabinBudget=require('./cabin-budget.cjs');
  let plan=cabinBudget.plan(raw,m.cabinReference,m.shells,m.doorEdges);
  let lod,sections,ratio=1;
  // Include the cover and the offset LED sheet in the same tier budgets
  // as the original textured housing. Retry from the original UVs.
  for(let attempt=0;attempt<8;attempt++){
    lod=doorEdges.reduce(plan?.probe??raw,m.shells,m.doorEdges,...limits.map(n=>Math.floor(n*ratio)));
    sections=lamps.sections(m.lamps,m.bones,mountedSections(lod.sections,m.wheels,m.rightMount),cfg.diodeStrip);
    const count=sections.reduce((n,p)=>n+p.indices.length/3,0);
    const vertices=sections.reduce((n,p)=>n+p.positions.length/3,0);
    const scale=Math.min(budgets[level][0]/count,budgets[level][1]/vertices);
    if(scale>=1){
      const final=cabinBudget.fit(sections,plan,budgets[level],level);
      if(!final){
        // Extremely dense silhouettes may not fit their isolated share.
        // Recompute the joint grid using the actual render meshes.
        m.warnings.push('内饰遮罩超出分配空间，已在整车预算内重新减面 · '+level);
        plan=null;ratio=1;attempt=-1;continue;
      }
      sections=final;lod.triangles=final.reduce((n,p)=>n+p.indices.length/3,0);break;
    }
    assert(attempt<7,'lamp surfaces exceed tier budget');
    ratio*=.96*scale;
  }
  const cabinRegions={};
  sections=require('./atlas-shader.cjs').regionSections(sections,budgets[level][1],cabinRegions);
  if(cabinRegions.fallbacks)m.warnings.push(level+' 档有 '+cabinRegions.fallbacks+' 件内饰因模型预算使用了面积最大的材质。');
  // A small region can disappear under a tier's vertex budget. Re-allocate
  // its shader table before serializing, keeping the replacement ABI stable.
  const initialPasses=interior.passes(m.appearance,level);
  sections=interior.select(m.appearance,level,sections);
  const planNative=m.appearance?.cabinNative;
  if(planNative){
    const used=require('./cabin-native.cjs').planPasses(m.appearance,sections.filter(p=>p.badgeUV&&!p.interiorKey).map(C._drawable.surfaceSelector));
    const old=require('./atlas-shader.cjs').passes(m.appearance,null,level);
    const retry=old.join('/')!==used.join('/')||initialPasses.join('/')!==interior.passes(m.appearance,level).join('/');
    assert(!retry||!planNative.tiers[level],'unstable cabin material selection');
    planNative.tiers[level]=used;
    if(retry)return tier(m,level,motionCache,finishUsage);
  }
  // The normal reducer, generated surfaces and cabin pass decisions have
  // finished. An authored panel either fits here or the build stops.
  const authored=lodPanels.apply(m,level,raw,sections,budgets[level]);
  sections=authored.sections;
  if(authored.panels){
    lod.triangles=authored.triangles;
    lod.omittedSections=Math.max(0,lod.omittedSections-authored.restored);
  }
  const draws=D.batch(a,cfg,sections,(k,p)=>P.damageUV(shape,k,p));
  glass.writeGlass(a,cfg,draws.items,shape.glassSlots);
  if(draws.surfaces)surfaceTable.write(a,rig.sk,draws.surfaces);
  const buf=a.pack(),file=cfg.label+'.zft',probe=await V.vise.probeResource(new File([buf],file));
  assert.equal(probe.conflicts,0);assert.equal(probe.levels,level==='mid'?2:1);
  const skeleton=R.verifyRig(buf,cfg),physics=P.verifyPhysics(buf,physical,level);
  assert.equal(physics.tires,4);
  const layout=V.native.fragment.layout(buf),verified=measure(draws,layout);
  if(cabinRegions.mixed!==undefined)verified.cabinRegions=cabinRegions;
  if(m.plates)plates.verify(buf,m.plates);
  if(m.outlets){
    const paths=outlets.verify(buf,m.outlets,layout)?.paths;
    if(paths)verified.outletPaths=paths;
  }
  if(m.lamps){
    verified.lights=lamps.verify(layout,m.bones,m.lamps,level,m.appearance);
    lampFinishes.scan(finishUsage,layout,m.bones);
    const table=surfaceTable.verify(layout,m.bones,level);
    if(table)verified.lampSurfaces=table;
  }
  verified.glass=glass.verifyGlass(layout,m.bones,physics.glassSlots);
  verified.windowAccess=require('./glass-access.cjs').checkAccess(buf,physics.glassSlots);
  verified.surfaces=D.checkSurfaces(layout,m.bones,level,draws.items,!!m.artRefs&&!m.appearance?.requested,[],m.paintFrame,m.lamps,m.appearance);
  const rimExposure=tireEngine.checkDraws(layout,m.bones,m.wheels,m.tires,m.rightMount,level);
  if(rimExposure)verified.rimExposure=rimExposure;
  if(m.appearance?.paint)verified.paintTriangles=paint.checkDraws(layout,m.bones,level,{appearance:m.appearance,assignments:m.parts,outlets:m.outlets,lamps:m.lamps});
  if(m.appearance?.emblems)verified.emblems=require('./emblem-verify.cjs').verifyEmblems(layout,m.bones,m.appearance,m.lamps,level);
  if(m.appearance?.paint?.ids.length)verified.paintDamage=paint.damageReport(layout);
  verified.motion=D.checkMotion(layout,m.parts,motionCache);
  if(m.doorEdges)verified.doorEdges=doorEdges.verify(layout,m.bones,level,m.appearance,verified.motion,m.lamps);
  require('./lamp-damage.cjs').verify(layout,m.bones,motionCache.groups,m.lamps);
  const extras=require('./glass-panes.cjs').checkDoorExtras(layout,m.bones,sections,m.parts);
  if(extras)verified.doorExtras=extras;
  if(m.doorFit)verified.doorSwing=verifySwing(m,verified.motion);
  verified.damageDraws=damageReadback.verify(layout,m.bones,m.damageParts??[],physics,motionCache.groups,level);
  if(m.artRefs){
    const surfaces=C.badgeMaterials.surfaces(buf,layout,[m.artRefs.color.key.toString(16),m.artRefs.normal.key.toString(16)],m.appearance.cabinNative);
    require('./cabin-native.cjs').verify(layout,m.appearance,level,surfaces);
    interiorRenderer.verify(layout,m.appearance,level,surfaces,m.artRefs);
    require('./cabin-fidelity.cjs').readback(m.appearance,layout,level,draws.items,surfaces);
  }
  verified.wheelFaces=readWheelFaces(buf,m.bones,m.wheels,previewTurns(m));
  verified.coverTriangles=lod.sections.filter(p=>m.covers?.some(c=>c.id===p.id)).reduce((n,p)=>n+p.indices.length/3,0);
  assert.equal(verified.triangles,lod.triangles*probe.levels);
  return {level,file,data:new Uint8Array(buf),key:probe.skeletonKey,details:{layers:probe.levels,draws:probe.draws,
    trianglesPerLayer:lod.triangles,shells:lod.shells,verticesPerLayer:draws.items.reduce((n,p)=>n+p.positions.length/3,0),omitted:lod.omittedSections,...verified,
    skeleton,physics,center:shape.center,inertia:shape.inertia,damageCells:shape.damageCells,deformable:draws.bound,rigid:draws.rigid,
    ...(authored.panels?{authoredPanels:authored.panels}:{})}};
}
async function build(input,spec,update=()=>{}){
  await update('读取源模型与分件');
  const authored=await lodPanels.prepare(input,budgets);
  if(spec.stockHandlingId!==undefined){
    const stock=require('./stock-power.cjs');
    spec={...stock.settings(spec.stockHandlingId),...spec};
  }
  // Early projects stored hand-authored pivots. Refit all intermediate
  // joints and mesh ownership from this build's actual outlet poses.
  if(Object.hasOwn(spec,'exhaustRig')||Object.hasOwn(spec,'rigBindings')){
    spec={...spec};delete spec.exhaustRig;delete spec.rigBindings;
  }
  if(spec.engineType==='ev'){
    // Keep the ICE authoring state intact when switching modes. Disable auto
    // tailpipe detection and never emit flame sockets for this EV build.
    spec={...spec,outlets:[],exhaustVfx:spec.exhaustVfx??'electric'};
  }
  require('./powertrain.cjs').validateEffects(spec);
  const audioName=spec.audioName??'';
  assert(audioName===''||audioName==='default_car'||V.stock.ids.includes(audioName),'请选择原车目录中的声浪。');
  const tune=recipe(spec),m=vehicle(input,spec);
  if(authored)m.lodPanels=authored;
  // The stock Sport preset is the editor default. A car without sockets is
  // still valid. Record what was actually emitted in the installable settings.
  if(spec.exhaustEffect==='sport'&&!m.outlets?.items.length){
    spec={...spec,exhaustEffect:'default'};
    m.warnings.push('没有排气口，已跳过运动原色回火。请在排气设置中确认管口。');
  }
  const exhaustEffect=spec.exhaustEffect??'default';
  assert(exhaustEffect==='default'||m.outlets?.items.length>0,'启用回火火焰前，请至少设置一个排气口。');
  m.bones=R.orientHinges(m.bones);m.massKg=tune.values.massKg;
  m.physicsProfile=spec.physicsProfile||'standard';
  assert(['standard','contour'].includes(m.physicsProfile));
  const files={},layers={},motionCache={},finishUsage=new Map();let signature;
  const id=m.id;
  m.originalParts=m.parts;
  m.shells=shell.prepare(m);
  const tires=m.tires=tireEngine.prepare(m,spec);
  const appearance=m.appearance=await appearanceEngine.prepare(m,spec,files);
  if(spec.cabinProbe!==undefined)assert(appearance?.cabinNative,'没有可用的内饰分件');
  interior.prepare(appearance);
  require('./cabin-fidelity.cjs').begin(appearance,files,id);
  if(m.outlets?.rig)m.pipeMeshes=require('./pipe-mesh.cjs').prepare(m.parts,m.bones,m.outlets);
  m.covers=coverSections(m);
  for(const level of ['base','mid','hi']){
    await update('生成并回读 '+level+' 模型');
    const t=await tier(m,level,motionCache,finishUsage);
    if(signature)assert.equal(signature,t.key,'跨档骨架不一致');signature=t.key;
    files['models/'+t.file]=t.data;layers[level]=t.details;
  }
  for(const [level,tier] of Object.entries(appearance?.interior?.tiers??{}))
    if(tier.disabled)m.warnings.push(level+' 档为保留图集或满足绘制上限，原车饰面已回退到模型图集。');
  if(spec.cabinOverrides?.length){
    const measured=new Map(appearance?.cabinFidelity?.parts?.map(p=>[p.id,p.layers]));
    for(const level of ['base','mid','hi']){
      let absent=0;
      for(const p of appearance?.interiorFeatures??[])for(const [zone,z] of (p.zones??[]).entries()){
        if(!z.manual)continue;
        const layer=measured.get(p.id)?.[level];
        const draw=p.zones.length===1?layer:layer?.zones?.find(q=>q.zone===zone);
        if(!draw?.faces||z.manual.mode==='stock'&&!draw.binding?.startsWith('s:'))absent++;
      }
      if(absent)m.warnings.push(level+' 档有 '+absent+' 个手动内饰分区因减面或绘制预算未单独保留，请核对该档输出。');
    }
  }
  await update('核对车壳、车型定义与操控关联');
  const [front,rear]=tireEngine.scales(m.wheels,tires);
  const defs=buildDefinitions({id,audioName,turbo:spec.turbo??0,exhaustVfx:spec.exhaustVfx,exhaustEffect,lamps:m.lamps,plates:m.plates,bones:m.bones,nativeTires:tires.mode==='native',paintKey:appearance?.palette?.key,atlasSurface:!!m.artRefs,points:m.points,bounds:m.bounds,wheelScale:front,wheelScaleRear:rear,
    lampFinishSlots:lampFinishes.selected(finishUsage),
    bodyFinish:appearance?.bodyFinish,cabinFinishes:appearance?.cabinFinishes,cabinNative:appearance?.cabinNative,
    vehicleClass:spec.vehicleClass??({coupe:3,sedan:1,suv:2})[m.cabin],layoutKey:m.layoutKey});
  const controls=binding(id),proof=inspectBinding(controls,id);
  assert.equal(proof.handlingKey,defs.report.handlingKey);
  assert.equal(tune.key,parseInt(proof.handlingKey,16));
  for(const [kind,end] of [['main','vehicleinfo'],['hull','hullinfo'],['stream','vehicleinfostr']])
    files['definitions/'+id+'_'+end+'.zmt']=defs[kind];
  files['definitions/'+id+'_handlinginfo.zmt']=controls;
  const support=geometry(defs.hull,m.bounds);
  files['definitions/'+id+'_geometry.zmt']=support.bytes;
  const cabinCheck=checkCommonLayout(m.layoutKey,m.bones);
  if(Object.values(layers).some(level=>level.outletPaths?.some(p=>p.blocked)))
    m.warnings.push('成品排气路径有遮挡，请核对管口和喷射方向。');
  for(const row of layers.base.windowAccess){
    if(!row.clear)m.warnings.push(row.name+' 侧向检测未能直接命中玻璃，请检查车门、车身与窗框分件。');
  }
  const wheelDirections=wheelStatus(layers.hi.wheelFaces[0]);
  for(const [corner,status] of Object.entries(wheelDirections)){
    if(tires.mode==='source'&&(status==='inward'||status==='mixed'))m.warnings.push('wheel_'+corner+' 请检查胎面朝向，可拆分后按分件反转。');
  }
  const requiredMotion=['door_dside_f','door_pside_f','steeringwheel'];
  if(m.cabin==='sedan'||m.cabin==='suv')requiredMotion.push('door_dside_r','door_pside_r');
  const missing=requiredMotion.filter(name=>
    Object.values(layers).some(layer=>!layer.motion[name]?.follows));
  const summary={format:'vishva-standalone/1',tool:V.version,id,front:m.front,cabin:m.cabin,cabinCheck,motion:{missing},
    ...(appearance?{appearance}:{}),wheelDirections,repairedWheels:m.repairedWheels,rightMount:m.rightMount,
    ...(authored?{authoredLodSource:input.lodPanels.sourceSha256}:{}),
    wheelCovers:m.covers.map(p=>({id:p.id.slice(0,-6),link:p.link,triangles:p.indices.length/3})),
    installable:false,inGameVerified:false,donor:null,physicsProfile:m.physicsProfile,
    units:'metres',bounds:m.bounds,dimensions:m.dimensions,wheelbase:m.wheelbase,wheels:m.wheels,
    tires,sourceParts:m.sourceParts,sourceTriangles:m.originalParts.reduce((n,p)=>n+p.indices.length/3,0),
    bones:m.bones,glassBones:m.glassBones,damageParts:m.damageParts,shells:m.shells.report,
    outlets:m.outlets,lamps:m.lamps,plates:m.plates,seatFit:m.seatFit,doorFit:m.doorFit,audioName,exhaustVfx:spec.exhaustVfx??'sports',
    assignments:m.originalParts.map(({id,name,link,pane,paneSide,originId,sourceId,sourceLink})=>
      ({id,name,link,...(pane?{pane,paneSide}:{}),...(originId?{originId}:{}),...(sourceLink?{sourceLink,sourceId}:{})})),
    layers,definitions:defs.report,geometry:support.report,handling:tune,controls:proof,
    lightOutput:require('./lamp-output.cjs').report(m.lamps,defs.report.lighting),
    warnings:[...m.warnings,...cabinCheck.issues,...cabinCheck.warnings,'碰撞使用分块近似。未验证实时载荷、人物姿态、灯光、车损和实际材质。',
      '当前生成模型用于离线回读。未生成可安装的车库包，未写入游戏或存档。']};
  if(m.artRefs)files['badges/'+id+'.vibadge']=await appearanceEngine.directory(id,files);
  summary.resources={};
  for(const [name,bytes] of Object.entries(files)){
    summary.resources[name]={bytes:bytes.length,sha256:await V.io.digest(bytes)};
  }
  // Preserve authored selections. Record resolved build modes so reading an
  // archive never depends on the defaults of a newer editor.
  const saved={...spec,rearLampMode:m.lamps.rearLampMode};
  if(m.lamps.style==='surface'&&saved.lampOutput===undefined)
    saved.lampOutput={control:m.lamps.controlMode,uv:m.lamps.surfaceUV};
  if(typeof input!=='string'&&input.splits?.length&&!input.cuts?.length)saved.splits=input.splits;
  files['settings.json']=utf8(JSON.stringify(saved,null,2));
  files['report.json']=utf8(JSON.stringify(summary,null,2));
  return {files,summary};
}
module.exports={cabinLab:require('./cabin-lab.cjs'),build,tier,vehicle,recipe,linkCatalogue,checkSharedHandling,previewTurns,paint,
  lightChannel:require('./lamp-output.cjs').channel,
  turnModes:require('./definitions-lights.cjs').turnModes,
  coordinates,inspectFixtures,inspectDoors:require('./door-preview.cjs').inspectDoors,plateFrame:plates.frame,plateSize:plates.halfExtents,
  beamOrigin:lamps.originFor,beamDirection:lamps.direction,maxOutlets:outlets.MAX,powertrain:require('./powertrain.cjs'),lampAreas:require('./lamp-areas.cjs')};
