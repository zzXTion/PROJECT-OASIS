'use strict';
// Convert the product of the independent builder into a *stock stream*
// overlay. No editing, loading or renaming the original game's files.
// Only the locally emitted arena layout is supported. Leave all five
// independent dictionaries, the startup list and shared tables untouched.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),C=V.compiler,{vise}=V;
const {Arena,align}=require('./arena.cjs'),drawing=require('./drawing.cjs');
const rules=require('./effects-common.cjs').applyCommon(require('./effects.json'));
const appearance=require('./appearance.cjs');
const {inspectDefinitions}=require('./definitions.cjs');
const {inspectBinding}=require('./definitions-handling.cjs');
const {geometry}=require('./definitions-geometry.cjs');
const {verifyRig}=require('./rig.cjs'),{verifyPhysics}=require('./physics.cjs');
const rearWheels=require('./wheel-replacement.cjs');
const {verifyGlass,glassProfile}=require('./glass-break.cjs');
const tiers=[['base',''],['mid','_mid'],['hi','_hi']];
const definitions=['vehicleinfo','hullinfo','vehicleinfostr','handlinginfo','geometry'];
const base=0x50000000,MiB=1024*1024;
const bytes=text=>new TextEncoder().encode(text);
const text=input=>new TextDecoder('utf-8',{fatal:true}).decode(input);
const asset=(data,name)=>new File([data],name,{type:'application/octet-stream',lastModified:0});
const keys=refs=>[refs.color.key,refs.normal.key].map(k=>k.toString(16));
const t=(zh,en)=>V.i18n?.locale==='en'?en:zh;

function validateTarget(target,occupied){
  assert(vise.isStockId(target)&&V.vehicles.get(target)?.type==='Car'&&
    V.targetStatus(target).available&&C.bodyIndex[target]?.length===8,
    t('请选择支持三档替换的原厂四轮汽车。','Select a supported four-wheel car with all three model tiers.'));
  assert(Array.isArray(occupied)&&occupied.every(x=>typeof x==='string'),
    t('请提供已占用的车型或资源名称。','Expected a list of occupied model IDs or file names.'));
  const names=new Set([target,...vise.required('replace',target),...V.badges.names(target)]);
  for(const [,suffix] of tiers){
    const hash=vise.hashId(target+suffix);
    names.add(target+suffix);
    for(const alias of [hash,'0x'+hash,'hash_'+hash]){
      names.add(alias);
      names.add(alias+'.zft');
    }
  }
  for(const item of occupied){
    const leaf=item.split(/[\\/]/).pop().toLowerCase();
    assert(!names.has(leaf),t('此原车已有替换资源。请先停用已有替换或选择另一款车。',
      'This slot is occupied. Disable its current replacement or select another car.'));
  }
}

async function checkSource(files,s){
  const id=s?.id;
  assert(files&&s?.format==='vishva-standalone/1'&&s.donor===null&&s.installable===false&&
    vise.validId(id)&&!vise.reservedId(id),t('请先用独立制作生成车辆。','Build an independent vehicle first.'));
  const art=s.appearance?.mode==='source';
  const def=kind=>'definitions/'+id+'_'+kind+'.zmt';
  const expected=[...tiers.map(([,k])=>'models/'+id+k+'.zft'),...definitions.map(def),
    ...(art?appearance.inputs(id):[])];
  assert(s.resources&&Object.keys(s.resources).length===expected.length,
    t('独立成品清单不完整，请重新生成。','The independent manifest is incomplete. Rebuild the vehicle.'));
  for(const path of expected){
    const item=s.resources[path],data=files[path];
    assert(data instanceof Uint8Array&&data.length>0&&data.length<=128*MiB&&data.length===item?.bytes&&
      await V.io.digest(data)===item.sha256,t('独立成品与生成记录不一致，请重新生成。',
        'A file differs from its build record. Rebuild the vehicle. ')+path);
  }
  const raw=Object.fromEntries(definitions.map(k=>[k,Buffer.from(files[def(k)])]));
  const defs=inspectDefinitions({main:raw.vehicleinfo,hull:raw.hullinfo,stream:raw.vehicleinfostr},id,
    {lamps:s.lamps,plates:s.plates,bones:s.bones,cabinNative:s.appearance?.cabinNative,
      sourceCabin:['1.2.4','1.2.5','1.1.0','1.1.1'].includes(s.tool),requireLights:!!s.definitions.lighting});
  const binding=inspectBinding(raw.handlinginfo,id);
  assert(defs.owner===defs.chassisOwner&&defs.owner===binding.owner&&defs.handlingKey===binding.handlingKey&&
    binding.key===s.handling.key&&s.handling.id===id,t('底盘或动力数据属于其他车辆。','Chassis or handling data belongs to another vehicle.'));
  for(const [key,value] of Object.entries(defs))assert.deepEqual(s.definitions[key],value,
    t('独立车型定义与成品不一致。','Vehicle definition mismatch.'));
  assert(raw.geometry.equals(geometry(raw.hullinfo,s.bounds).bytes),
    t('碰撞轮廓与车身定义不一致。','The collision hull differs from the body definition.'));
  assert.equal(!!defs.nativeTires,s.tires?.mode==='native',t('轮胎来源与成品不一致。','Tyre source mismatch.'));
  assert(Number.isFinite(s.wheelbase)&&s.wheelbase>0,t('请重新检查轮位。','Check the wheel positions.'));
  await appearance.validate(s,files);
  if(['1.1.0','1.1.1','1.2.5'].includes(s.tool))require('./cabin-fidelity.cjs').validate(s,files);
  require('./atlas-shader.cjs').validateFinishes(s.appearance,defs);
  return defs;
}

// Re-emit only the immutable shader group with the target's private texture
// keys. Using the old ID for this layout calculation keeps every reference to
// subsequent rig, collision, draw and GPU blocks at its original offset.
function shaders(s,level,artRefs){
  const arena=new Arena(512*1024+4096*require('./lens-shader.cjs').shades(s.lamps).length);
  const {draw,label}=drawing.begin(arena,{id:s.id,bounds:s.bounds,level,artRefs,appearance:s.appearance,lamps:s.lamps},rules);
  const first=arena.view.getUint32(draw+16,true)-base;
  return {draw,label,first,body:arena.bytes.subarray(first,arena.used)};
}

function mapTier(data,s,target,level,suffix,refs){
  const h=new DataView(data.buffer,data.byteOffset,data.length);
  const oldCpu=h.getUint32(8,true)&~15,gpu=h.getUint32(12,true)&~15;
  assert(h.getUint32(0,true)===0x38435352&&h.getUint32(4,true)===0x1f62&&
    oldCpu>0&&oldCpu<=16*MiB&&gpu>0&&oldCpu+gpu+16===data.length,
    t('模型头与独立生成器不一致。','Unexpected independent model header.'));
  const ptr=at=>{
    const p=Number(h.getBigUint64(16+at,true))-base;
    assert(Number.isSafeInteger(p)&&p>=0&&p<oldCpu,t('模型名称指针越界。','Model name offset out of bounds.'));
    return p;
  };
  const from=shaders(s,level,refs?.old),to=refs?shaders(s,level,refs.next):from;
  const {draw,label,first,body}=from,phys=ptr(16),map=ptr(8);
  const oldName=ptr(168),oldTitle=ptr(draw+168);
  assert(ptr(24)===draw&&ptr(draw+16)===first&&oldName===draw+272&&
    ptr(phys+24)===oldName&&oldTitle===oldName+label.length+1&&
    text(data.subarray(16+oldName,16+oldTitle+label.length+5))===label+'\0'+label+'.#ft\0',
    t('源车型内部名称与三档文件不匹配。','The three model tiers do not match the source identity.'));
  assert.equal(body.length,to.body.length);
  assert(data.subarray(16+first,16+first+body.length).length===body.length&&
    body.every((v,i)=>v===data[16+first+i]),t('材质布局与独立成品不匹配，请重新生成。',
      'The material layout has changed. Rebuild the vehicle.'));
  assert(phys>=first+body.length&&phys+32<=map&&map%16===0&&map+48<=oldCpu&&
    data[16+map+8]===1&&data[16+map+9]===1&&!data.subarray(16+map+48,16+oldCpu).some(Boolean),
    t('模型分页布局不匹配，请重新生成。','Model page layout mismatch. Rebuild the vehicle.'));

  // The root fragment and physical group must point to the very same string.
  // A longer target can use the unallocated tail after the arena's page map.
  // Grow the CPU segment by one aligned page only when the tail is full.
  const name=target+suffix,names=bytes(name+'\0'+name+'.#ft\0');
  const offset=oldName+names.length<=first?oldName:map+48;
  const cpu=Math.max(oldCpu,align(offset+names.length,65536)),length=16+cpu+gpu;
  assert(cpu<=16*MiB&&length<=128*MiB,t('目标模型超过车库允许的大小。','The target model exceeds the garage size limit.'));
  const result=new Uint8Array(length),out=new DataView(result.buffer);
  result.set(data.subarray(0,16+oldCpu));
  result.set(data.subarray(16+oldCpu),16+cpu);
  out.setUint32(8,cpu|6,true);
  result.fill(0,16+oldName,16+first);
  result.set(names,16+offset);
  for(const p of [168,phys+24])out.setBigUint64(16+p,BigInt(base+offset),true);
  out.setBigUint64(16+draw+168,BigInt(base+offset+name.length+1),true);
  if(refs)result.set(to.body,16+first);
  return result;
}

function verifyTier(data,s,level,cache,refs){
  const {bones,glassBones}=s,record=s.layers[level],buf=data.buffer;
  const rig=verifyRig(buf,{bones,lamps:s.lamps});
  const layout=V.native.fragment.layout(buf);
  const motion=drawing.checkMotion(layout,s.assignments,cache);
  assert.deepEqual(motion,record.motion,t('替换模型的活动部件发生变化。','Moving parts changed during conversion.'));
  assert.deepEqual(rig.suspension,record.skeleton.suspension,t('替换模型的悬挂发生变化。','Suspension changed during conversion.'));
  const physics=verifyPhysics(buf,{bones,glassBones,massKg:s.handling.values.massKg,sourceVersion:s.tool,parts:[]},level);
  assert.equal(physics.tires,4);
  for(const key of ['primaryHull','damageTag','damageSolver','damageParts','glassSlots'])
    assert.deepEqual(physics[key],record.physics[key],t('替换模型物理回读失败。','Replacement physics check failed.'));
  if(physics.damageTag)assert.deepEqual(require('./damage-readback.cjs').verify(layout,bones,s.damageParts,physics,cache.groups,level),
    record.damageDraws,t('替换模型车身形变绑定发生变化。','Body deformation bindings changed during conversion.'));
  assert.deepEqual(verifyGlass(layout,bones,physics.glassSlots,glassProfile(s.tool)),record.glass,
    t('替换模型的玻璃关联发生变化。','Glass bindings changed during conversion.'));
  if(refs){
    const bindings=C.badgeMaterials.surfaces(buf,layout,keys(refs.next),s.appearance?.cabinNative);
    require('./cabin-native.cjs').verify(layout,s.appearance,level,bindings);
    require('./interior-render.cjs').verify(layout,s.appearance,level,bindings,refs.next);
    if(['1.1.0','1.1.1','1.2.5'].includes(s.tool))require('./cabin-fidelity.cjs').readback(s.appearance,layout,level,null,bindings);
  }
  if(s.lamps)assert.deepEqual(require('./lamps.cjs').verify(layout,bones,s.lamps,level,s.appearance),record.lights);
  if(s.plates)require('./plates.cjs').verify(buf,s.plates,s.definitions);
  if(s.outlets)require('./outlets.cjs').verify(buf,s.outlets,layout);
}

// Compare authored joint positions with the two existing stock indexes.
// Wheelbase and tracks follow tools/vehicle-dimensions.cjs. Cabin positions
// use the four-wheel midpoint in each rig as a common reference, so a
// different model origin does not masquerade as a seating error. A measured
// stock seat or hinge is not evidence about the target's animation records.
function compareStock(buffer,s,target){
  const {mounts,bones}=C.readRig(buffer),{lf,rf,lr,rr}=mounts;
  const ref=C.functionalIndex[target],dims=C.bodyIndex[target];
  const mm=x=>Math.round(1000*x);
  const delta=(a,b)=>a&&b?a.map((v,i)=>v-b[i]):null;
  const center=[0,1,2].map(i=>mm((lf[i]+rf[i]+lr[i]+rr[i])/4));
  const point=name=>bones.find(b=>b.name===name)?.world.slice(12,15).map(mm)??null;
  const side=p=>!p?'unknown':Math.abs(p[0])<10?'centre':p[0]<0?'left':'right';
  const dimension=(m,n)=>({builtMm:mm(m),stockMm:n,deltaMm:mm(m)-n});
  const wheelbase=dimension((lf[1]+rf[1]-lr[1]-rr[1])/2,dims[3]);
  assert(Math.abs(wheelbase.builtMm-mm(s.wheelbase))<=1,t('成品轴距与生成记录不一致。','Built wheelbase differs from its recorded value.'));
  const compare=(joint,p)=>{
    const builtMm=delta(point(joint),center),stockMm=delta(p,ref.mid);
    return {builtMm,stockMm,deltaMm:delta(builtMm,stockMm)};
  };
  const builtSide=side(point('seat_dside_f')),stockSide=side(ref.driver);
  const cabin={
    sourceLayout:s.cabinCheck?.layoutKey,sourceSeats:s.cabinCheck?.layoutSeatCount,
    sourceBindingsOk:s.cabinCheck?.bindingsOk===true,stockLayoutChecked:false,
    builtSide,stockSide,stockFrontDoors:ref.door.length,
    driver:compare('seat_dside_f',ref.driver),passenger:compare('seat_pside_f',ref.passenger),
    steering:compare('steeringwheel',ref.wheel)
  };
  const issues=[];
  if(stockSide!==builtSide||builtSide!=='left')
    issues.push(t('驾驶侧或上下车动画待核对','driving side and entry animations'));
  if(!cabin.sourceBindingsOk||!ref.passenger||ref.door.length!==2)
    issues.push(t('前排座位或门入口可能不匹配','front seats and door layout'));
  if(s.motion?.missing?.length)
    issues.push(t('有活动部件未绑定','unbound moving parts'));
  if(cabin.sourceSeats>2)
    issues.push(t('后排入口未验证','rear entry'));
  const activeWing=!!point('active_aero'),outlets=s.outlets?.items?.length??0;
  const review=[
    t('差值按作品减原车计算。座舱坐标以各自四轮中心的平均位置为原点，依次为右、前、上，单位毫米。',
      'Deltas are build minus stock. Cabin coordinates use each four-wheel midpoint as the origin, in millimetres right, forward and up.'),
    t('检查仅覆盖成品自身的三档骨架。原车的座位、车门入口、动画和后排布局表未随包迁移，需逐座上下车。',
      'Only the built tiers have matching rigs verified. Check entry and exit at each seat with the stock layout and animations.'),
    s.tires?.mode==='native'?
      t('游戏轮胎仍使用原车组件表，需检查胎壁与轮辋是否留缝或相交。','Stock tyre data remains active. Check for rim gaps or clipping.'):
      t('作品含模型整轮，需检查原车轮胎或附件是否重复显示。','The mesh includes complete wheels. Check for duplicate stock tyres or trim.'),
    t('替换会更新灯面，灯点和开关仍沿用原车配置。请检查车灯、排气、车牌和改装附件的位置与开关效果。',
      'Replacement changes the emitter mesh but keeps stock light points and switches. Check lights, exhaust, plates and accessories.'),
    t('组件表与车身空间定义未覆盖。请实测碰撞、破损、维修和远近切换。','The stock component and spatial tables remain. Test impacts, damage, repair and level transitions.')
  ];
  if(ref.wing&&!activeWing)review.push(t('原车有活动尾翼关节，作品缺少同名关节。请检查尾翼动作及原车配件。',
    'The stock car has an active rear-wing joint missing from the build. Check aero parts and animations.'));
  if(outlets!==ref.outlets.length)review.push(t('作品有 '+outlets+' 个排气出口，原车索引中有 '+ref.outlets.length+' 个排气挂点。需核对尾气和回火位置。',
    'The build has '+outlets+' outlets. The stock index lists '+ref.outlets.length+' exhaust sockets. Check exhaust and backfire positions.'));
  return {wheelbase,frontTrack:dimension(rf[0]-lf[0],dims[4]),rearTrack:dimension(rr[0]-lr[0],dims[5]),
    cabin,tyres:s.tires?.mode,stockTyreSpecChecked:false,stockComponentTablesChecked:false,
    activeWing:{built:activeWing,stock:ref.wing},outletCount:{built:outlets,stock:ref.outlets.length},
    unbound:s.motion?.missing??[],issues,review};
}

async function oasisReplace({files,summary:s,target,occupied=[]}){
  validateTarget(target,occupied);
  const defs=await checkSource(files,s),source=s.id,art=s.appearance?.mode==='source';
  const refs=art?{old:C.badgeTextures.keys(source,s.appearance.revision),
    next:C.badgeTextures.keys(target,s.appearance.revision)}:null;
  if(refs){
    const taken=new Set([...keys(refs.old),...occupied.map(x=>x.split(/[\\/]/).pop().toLowerCase().replace(/\.dgtex$/,''))]);
    assert(!keys(refs.next).some(k=>taken.has(k)),t('目标图集编号已被占用。请检查现有车辆贴图。',
      'An atlas key is occupied. Check existing vehicle textures.'));
  }
  const resources=[],entries={},hashes={},mappings=[],cache={};
  const rearFit=rearWheels.plan(s,target),model=rearFit?{...s,bones:rearFit.bones}:s;
  async function add(from,path,data){
    const name=path.split('/').pop();
    assert(!Object.hasOwn(entries,path));
    entries[path]=data;hashes[path]=await V.io.digest(data);
    resources.push(asset(data,name));
    mappings.push({from,to:path,bytes:data.length,sha256:hashes[path]});
  }
  for(const [level,suffix] of tiers){
    const from='models/'+source+suffix+'.zft',name=target+suffix+'.zft';
    const data=mapTier(files[from],s,target,level,suffix,refs);
    if(rearFit)rearWheels.apply(data,s,rearFit,level);
    verifyTier(data,model,level,cache,refs);
    await add(from,'mods/stream/'+target+'/'+name,data);
  }
  if(art){
    const [color,normal,dir]=appearance.inputs(source);
    const catalog=await C.badgeTextures.catalog(target,resources);
    for(const [kind,from] of [['color',color],['normal',normal]]){
      const data=new Uint8Array(files[from]);
      new DataView(data.buffer).setBigUint64(16,refs.next[kind].key,true);
      assert.equal(C.badgeTextures.inspect(data).key,refs.next[kind].key);
      await add(from,'badges/'+target+'.'+kind+'.dgtex',data);
    }
    await add(dir,'badges/'+target+'.vibadge',catalog);
  }
  const checked=await vise.inspect({route:'replace',id:target,files:resources});
  if(!checked.ok)throw Error(checked.checks.filter(c=>c.level==='error').map(c=>c.title+' '+c.detail).join('\n'));
  assert.equal(checked.resources.length,3);
  const fit=compareStock(entries['mods/stream/'+target+'/'+target+'_hi.zft'].buffer,s,target);
  if(rearFit){
    fit.rearCamber={basis:rearFit.mode,verifiedTiers:tiers.length};
    fit.review.push(t('已匹配原车后轮外倾关节的局部轴向。请在静止、慢行和通过起伏路面时检查两侧轮面。',
      'Matched the stock rear camber axes. Check both rear wheel faces at rest, at low speed and over bumps.'));
  }
  const wheelbaseDeltaMm=fit.wheelbase.deltaMm;
  const frontTrackDeltaMm=fit.frontTrack.deltaMm,rearTrackDeltaMm=fit.rearTrack.deltaMm;
  const front=Math.abs(frontTrackDeltaMm),rear=Math.abs(rearTrackDeltaMm);
  const warnings=[
    t('保留原车身份、操控和配件表。前轮距相差 '+front+' 毫米，后轮距相差 '+rear+' 毫米。请检查轮胎与轮毂。',
      'Uses the stock model ID, handling and components. Track differences are '+front+' mm front and '+rear+' mm rear. Check tyres and rims.'),
    fit.issues.length?t('请留意','Check ')+fit.issues.join(t('、',', '))+t('。','.'):
      t('原车座舱动画未验证，请试开车门并逐座上下车。','Test each door and seat. Stock entry animations remain unverified.'),
    t((art?'完整贴图包需桌面车库导入。':'')+'请先检查车库冲突，试车时暂避改装店。',
      (art?'Import the complete texture package in the desktop garage. ':'')+'Check garage conflicts and avoid modification shops during testing.')
  ];
  const report={format:'oasis-stock-stream/1',source,target,sourceModel:defs.owner,targetModel:vise.hashId(target),
    build:V.stock.build,mappings,wheelbaseDeltaMm,frontTrackDeltaMm,rearTrackDeltaMm,fit,textureKeys:refs?keys(refs.next):[],
    independentDefinitions:definitions.map(kind=>'definitions/'+source+'_'+kind+'.zmt'),
    sourceHandling:defs.handlingKey,sharedTablesChanged:false,handling:'stock',identity:'stock',
    checkedOccupants:occupied.length,garageConflictCheckRequired:true,inGameVerified:false,warnings};
  const manifest={version:1,route:'replace',id:target,displayName:source+' → '+V.vehicles.get(target).name,
    sourceEditsApplied:true,compiler:'oasis-stock-stream-v1',hashes,oasis:report};
  entries['workshop.json']=V.io.json(manifest);
  entries['说明.txt']=bytes(['PROJECT OASIS · '+t('实验替换','Experimental replacement'),source+' → '+target,...warnings,...fit.review,
    t('停用本替换可恢复原车。独立作品及其他车辆保持原样。',
      'Disable this replacement to restore the stock model. Other vehicles and the independent build stay in place.')].join('\r\n'));
  return {name:source+'-to-'+target+'-vise-replace.zip',bytes:V.io.archive(entries),report,files:resources};
}
module.exports={oasisReplace};
