'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),mesh=V.compiler._drawable;
const effects=require('./effects.cjs');
const diode=require('./diode-strip.cjs');
const led=require('./lamp-led.cjs');
const glassShader=require('./glass-shader.cjs');
const paint=require('./paint.cjs');
const lamps=require('./lamps.cjs');
const lens=require('./lamp-lenses.cjs');
const optics=require('./lamp-optics-material.cjs');
const instrument=require('./interior-pane.cjs');
const surfaceTable=require('./lamp-surface-table.cjs');
// CPU declaration slot, GPU attribute, stride, GPU and CPU format.
const lanes=[
  [0,0,8,66,16],[4,2,4,33,41],[9,11,4,39,24],[20,8,2,0,57],
  [24,1,4,38,28],[25,12,4,38,28],[26,13,4,38,28],
  [28,3,4,40,38],[29,4,4,40,38],[30,14,4,40,38],[31,15,4,40,38],[33,17,8,66,16]
];
const initial=new DataView(new ArrayBuffer(256)),fields={};
initial.setUint32(92,512,true);
lanes.forEach(([,ch,width,format],i)=>{
  const offset=128+i*8;
  fields[ch]={offset,width,format};
  if(ch===12)initial.setUint32(offset,0x3f808000,true);
  if(ch===13)initial.setUint32(offset,0x0300ffff,true);
});
const vertexFormat={vb:{off:0,fields}};
const stripFormat={vb:{off:0,fields:Object.fromEntries(Object.entries(fields).filter(([ch])=>Object.hasOwn(diode.channels,ch)))}};
const paintFormat={vb:{off:0,fields:Object.fromEntries(Object.entries(fields).filter(([ch])=>ch!=='13'))}};
const trim=new DataView(initial.buffer.slice(0));
for(const [ch,value] of [[1,0xffffff3f],[12,2],[13,0x00808000]])trim.setUint32(fields[ch].offset,value,true);
function storage(a,bytes,isVertex){
  assert(bytes.length%4===0);
  const p=a.alloc(80),desc=a.alloc(32);
  a.dword(p+8,bytes.length/4);a.dword(p+12,isVertex?0x90004:0x80004);
  a.dword(p+16,isVertex?0x1601:0x1380);a.long(p+24,0x60000000+a.physicalData(bytes));
  a.link(p+40,desc);a.dword(desc+16,0xffff0214);a.dword(desc+20,0xffffffff);
  return p;
}
function drawItem(a,part,level,n,seen,layer,projections,cfg,surfaces,passes,atlasStart){
  const {index,effect:ordinary}=effects.material(part,level);
  const interior=require('./interior-plan.cjs'),materialKey=part.interiorKey,screen=materialKey===interior.displayKey;
  const pane=instrument.is(materialKey),effect=screen?led.effect:pane?instrument.effect:ordinary;
  const vb=mesh.vertices(part,effect===effects.types.trim?trim:initial,
    part.diodeStrip||screen?stripFormat:effect===effects.types.paint?paintFormat:vertexFormat);
  if(screen)require('./interior-display.cjs').applyVB(vb,part);
  else if(pane)instrument.applyVB(vb,part);
  else if(materialKey)require('./interior-render.cjs').apply(vb,part,cfg.appearance,cfg.level,layer);
  else if(part.badgeUV)require('./atlas-shader.cjs').applyUV(vb,part,cfg.appearance);
  if(part.pane)glassShader.apply(vb,part,projections);
  if(part.ledFloor)led.apply(vb,part);
  else if(part.diodeStrip)diode.apply(vb,part);
  else if(part.lampU)lamps.apply(vb,part,level,cfg.lamps?.ribbon?.[part.lampName]);
  else if(part.lampLens||part.lampHousing&&!part.badgeUV)lamps.applySurface(vb,part);
  if(part.tubeCover)optics.applyCover(vb,part);
  if(part.nativePaint)paint.apply(vb,part,cfg.paintFrame);
  if(surfaces)surfaceTable.collect(surfaces,part,vb,effect);
  const ib=mesh.bindClusters(mesh.meshlets(part),vb,effect,part.bone);
  const obj=a.alloc(80),decl=a.alloc(320),meta=a.alloc(32),vert=storage(a,vb.bytes,true);
  const joined=new Uint8Array(vb.bytes.length+ib.bytes.length);
  joined.set(vb.bytes);joined.set(ib.bytes,vb.bytes.length);
  let key=BigInt('0x'+V.vise.hashBytes(joined));
  while(seen.has(key))key=BigInt.asUintN(64,key+1n);
  seen.add(key);
  a.link(obj+8,vert);a.word(obj+44,n);a.long(obj+48,key);a.link(obj+64,meta);
  a.link(vert+64,decl);
  for(let i=0;i<52;i++)a.dword(decl+4*i,128);
  for(const lane of vb.lanes){
    const [slot,,width,,type]=lanes.find(x=>x[1]===lane.ch);
    assert.equal(lane.width,width);
    a.dword(decl+4*slot,lane.start);
    a.bytes[decl+208+slot]=width;a.bytes[decl+260+slot]=type;
  }
  const stride=vb.lanes.reduce((n,lane)=>n+lane.width,0);
  a.long(decl+312,vb.count*1024+1+4*stride);
  a.link(meta,storage(a,ib.bytes,false));
  a.word(meta+8,ib.clusters);a.word(meta+10,ib.faces);
  // GPU index blocks carry the per-cluster joint stream (bit 30).
  a.dword(meta+12,(0x80000080|(ib.refs<<8)|(ib.faces>>>16))>>>0);
  const {cover,ledIndex,dynamicIndex}=cfg.floorSlots;
  if(part.tubeCover)return {obj,index:cover};
  if(part.diodeStrip)return {obj,index:part.ledFloor?ledIndex:dynamicIndex};
  if(!part.badgeUV)return {obj,index};
  if(materialKey){
    const list=interior.passes(cfg.appearance,cfg.level),i=list.indexOf(materialKey);
    assert(i>=0,'unplanned cabin material');
    return {obj,index:atlasStart-interior.extra(cfg.appearance,cfg.level)+layer*list.length+i};
  }
  const pass=passes.indexOf(require('./cabin-native.cjs').material(cfg.appearance,mesh.surfaceSelector(part)));
  assert(pass>=0,'missing atlas material for this draw');
  return {obj,index:atlasStart+layer*passes.length+pass};
}
const asBox=(lo,hi)=>[...lo,0,...hi,0];
const groupBox=b=>[b[0],b[1],b[2],b[0],b[4],b[5],b[6],b[4]];
// Keep each rigid owner and surface selector separate. Do not emit a draw
// for every imported scene node sharing the same material and bone.
function groupKey(part){
    const {index}=effects.material(part,'hi');
    return part.pane?['pane',part.bone,part.pane,part.paneSide].join('/'):
      part.nativePaint?'paint/'+part.bone:part.sourceAtlas?'atlas/'+part.bone+'/'+(part.cabinFinish||'enamel')+'/'+(part.interiorKey||''):
      part.diodeStrip||part.lampU||part.lampLens||part.sourceLens||part.lampHousing||part.badgeUV||part.mirrorLens?Symbol():[part.bone,index,!!part.paintable].join('/');
}
function compactAtlasCorners(sections,refitted){
  const indices=new Map();
  const unstable=new Set();
  for(const part of refitted?.values()??[])if(part.sourceAtlas)unstable.add(groupKey(part));
  for(const part of sections)if(part.sourceAtlas){
    const key=groupKey(part);
    if(refitted?.has(part.id))unstable.add(key);
    indices.set(key,(indices.get(key)||0)+part.indices.length);
  }
  const {compact}=require('./atlas-corners.cjs');
  // Tangents are evaluated independently for each 16-bit index batch.
  // A group that can grow during cabin fitting cannot use this proof either.
  return sections.map(part=>{
    if(!part.sourceAtlas)return part;
    const key=groupKey(part);
    return !unstable.has(key)&&indices.get(key)<=65535?compact(part):part;
  });
}
// mesh.split uses 16-bit index batches, including when many GLB primitives share a bone.
function drawCount(sections){
  const groups=new Map();
  for(const part of sections){
    const key=groupKey(part);
    groups.set(key,(groups.get(key)||0)+part.indices.length);
  }
  return [...groups.values()].reduce((sum,n)=>sum+Math.ceil(n/65535),0);
}
function combine(sections){
  const groups=new Map();
  for(const part of sections){
    const key=groupKey(part);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(part);
  }
  const rows=[];
  for(const list of groups.values()){
    if(list.length===1){rows.push(list[0]);continue}
    const size=list.reduce((n,p)=>n+p.positions.length,0);
    const positions=new Float32Array(size),normals=new Float32Array(size);
    const indices=new Uint32Array(list.reduce((n,p)=>n+p.indices.length,0));
    const atlas=list[0].sourceAtlas?new Float32Array(size/3*2):null;
    // Track input spans without increasing draw count or changing geometry.
    const cabinRanges=list[0].cabinFinish?[]:null;
    let base=0,off=0;
    for(const p of list){
      assert(p.positions.length===p.normals.length&&p.positions.length%3===0);
      if(cabinRanges)cabinRanges.push({id:p.id,first:off,end:off+p.indices.length,...(p.cabinZone==null?{}:{zone:p.cabinZone})});
      if(atlas)atlas.set(p.badgeUV,base/3*2);
      positions.set(p.positions,base);normals.set(p.normals,base);
      for(const j of p.indices){assert(j>=0&&j<p.positions.length/3);indices[off++]=base/3+j}
      base+=p.positions.length;
    }
    rows.push({...list[0],positions,normals,indices,cabinRanges,...(atlas?{badgeUV:atlas}:{})});
  }
  return rows.sort((x,y)=>effects.material(x,'hi').index-effects.material(y,'hi').index);
}
function batch(a,cfg,sections,bind){
  const {draw,bones,level,bounds}=cfg,n=bones.length,layerCount=level==='mid'?2:1;
  const items=mesh.split(combine(sections),layerCount,n),count=items.length,seen=new Set();
  assert.equal(items.some(item=>item.diodeStrip),!!cfg.diodeStrip,'strip material and sections disagree');
  assert.equal(items.some(item=>item.ledFloor),cfg.floorSlots.led,'LED material and sections disagree');
  assert.equal(items.some(item=>item.tubeCover),!!cfg.tubeCover,'channel glazing and sections disagree');
  const passes=require('./atlas-shader.cjs').passes(cfg.appearance,cfg.parts,level);
  const atlasStart=cfg.floorSlots.cover+Number(!!cfg.tubeCover)+require('./interior-plan.cjs').extra(cfg.appearance,level);
  const projections=glassShader.projections(items);
  const surfaces=level!=='base'&&cfg.lamps?new Map():null;
  assert(n<=1152&&count>0&&count<=1024);
  let bound=0,rigid=0,vertices=0;
  for(const item of items){
    if(item.nativePaint)paint.partition(item,bones[item.bone].name,cfg.paintFrame);
    vertices+=item.positions.length/3;
    assert(vertices*layerCount<=1800000,'too many paint region vertices');
    if(!bind)continue;
    const p=item.positions;
    item.bind=new Uint16Array(4*p.length/3);
    for(let j=0;j<p.length;j+=3){
      const encoded=bind(item.bone,[p[j],p[j+1],p[j+2]]);
      assert(encoded.length===4&&encoded.every(x=>Number.isInteger(x)&&x>=0&&x<=65535));
      if(encoded[0]<32768)bound++;else rigid++;
      item.bind.set(encoded,j/3*4);
    }
  }
  const full=asBox(bounds.slice(0,3),bounds.slice(3));
  const st=a.alloc(112);a.link(draw+176,st);a.bytes[draw+184]=3;
  function list(i,len,width){
    const p=a.alloc(len*width),q=st+16*i;a.link(q,p);a.word(q+8,len);a.word(q+10,len);return p;
  }
  const total=count*layerCount,density=list(0,total*4,4),boxes=list(4,total,80);
  for(const [i,len,width] of [[1,layerCount,1],[2,layerCount,count],[3,total,1]]){
    const p=list(i,len,4);for(let j=0;j<len;j++){a.word(p+4*j,j*width);a.word(p+4*j+2,(j+1)*width)}
  }
  for(let layer=0;layer<layerCount;layer++){
    const lod=a.alloc(16),groups=a.alloc(8),group=a.alloc(64),objects=a.alloc(8*count),
      shaders=a.alloc(2*count),masks=a.alloc(144*count),bb=a.alloc(32*(1+count));
    a.link(draw+80+layer*8,lod);a.link(lod,groups);a.link(groups,group);
    a.word(lod+8,1);a.word(lod+10,1);
    a.link(group+8,objects);a.word(group+16,count);a.word(group+18,count);a.word(group+20,n);
    a.link(group+24,bb);a.link(group+32,shaders);a.link(group+40,masks);
    a.word(group+48,(layer?0x3900:0x3100)|(n&255));a.word(group+52,0x1ff);a.word(group+54,count);
    a.floats(bb,groupBox(full));
    let flags=0;
    for(const [i,item] of items.entries()){
      const {obj,index}=drawItem(a,item,layer?'base':level,n,seen,layer,projections,cfg,surfaces,passes,atlasStart),slot=layer*count+i;
      const ref=p=>a.view.getUint32(p,true)-0x50000000;
      const shader=ref(ref(ref(draw+16)+16)+index*8);
      flags|=a.view.getUint32(shader+60,true);
      a.link(objects+8*i,obj);a.word(shaders+2*i,index);
      a.bytes[masks+144*i]=1;a.bytes[masks+144*i+(item.bone>>>3)]|=1<<(item.bone&7);
      const b=asBox(item.lo,item.hi);a.floats(bb+32*(i+1),groupBox(b));
      a.floats(density+16*slot,[1,1,1,1]);
      a.floats(boxes+80*slot,[...b,1,0,0,0,0,1,0,0,0,0,1,0]);
    }
    a.dword(draw+128+layer*4,flags);
  }
  return {items,bound,rigid,surfaces};
}
function begin(a,cfg,rules){
  // Export and replacement must allocate exactly the same optical materials.
  const ribbons=Object.values(cfg.lamps?.ribbon??{});
  if(cfg.level!=='base'&&ribbons.some(r=>r.emitter==='diode'||diode.separateFloor(r)))cfg.diodeStrip=true;
  if(ribbons.some(r=>r.emitter==='tube'&&r.coverFaces))cfg.tubeCover=true;
  const {id,level,bounds:b}=cfg,draw=a.alloc(272);
  const label=id+({base:'',mid:'_mid',hi:'_hi'})[level];
  a.link(24,draw);a.link(168,a.string(label));a.link(draw+168,a.string(label+'.#ft'));
  a.dword(184,0x41010421);a.floats(192,[-1,-1,-1,1,.7]);a.word(216,65535);
  const center=[0,1,2].map(i=>(b[i]+b[i+3])/2);
  const radius=Math.hypot(...center.map((x,i)=>b[i+3]-x));
  a.floats(128,[...center,radius]);a.floats(draw+32,[...center,radius]);
  a.floats(draw+48,asBox(b.slice(0,3),b.slice(3)));
  a.floats(draw+112,[{base:9998,mid:30,hi:15}[level],9998,9998,9998]);
  a.dword(draw+200,1);
  a.word(draw+256,1);
  effects.emit(a,draw,rules,cfg);
  return {draw,label,floorSlots:diode.slotsFor(cfg)};
}
// Read back the final draw's effect and joint stream, not the GLB role
// guesses. This also protects registration of previously exported bundles.
function checkSurfaces({levels,gpu,buffer},bones,level,items,atlas=false,glassBones=[],paintFrame,lamps,appearance){
  assert.equal(levels.length,level==='mid'?2:1);
  const projections=items&&glassShader.projections(items);
  const required=new Set(glassBones);
  if(required.size)glassShader.verifyMaterial(buffer,gpu.byteOffset);
  return levels.map((draws,i)=>{
    const slots=diode.slotsIn(draws,lamps,level),tubeSlot=slots.cover;
    const isPane=d=>d.effect===instrument.effect&&instrument.is(require('./interior-render.cjs').binding(buffer,appearance,level,i,d.shader));
    const hasCover=draws.some(d=>d.effect===effects.types.trim&&d.shader===tubeSlot&&!isPane(d));
    if(hasCover)optics.verifyMaterial(buffer,gpu.byteOffset,tubeSlot,'trim');
    if((slots.dynamic||slots.led||lamps?.drlSurface==='switched')&&draws.some(d=>d.effect===effects.types.lamp))
      optics.verifyMaterial(buffer,gpu.byteOffset,2,'lamp');
    const wheelNames=new Set(),body=i===1||level==='base'?effects.types.low:effects.types.paint;
    const sides=new Map();
    let glass=0,opaque=0;
    if(items)assert.equal(draws.length,items.length);
    for(const [j,{effect,vb}] of draws.entries()){
      const joint=vb.fields[8],color=vb.fields[1];
      assert(vb.n>0&&joint.width===2&&color.width===4,'模型顶点通道不完整');
      const bone=gpu.getUint16(joint.offset,true),name=bones[bone]?.name;
      assert(name,'找不到绘制分组对应的骨骼');
      const pane=isPane(draws[j]),sourceLens=effect===effects.types.trim&&!bones[bone].lampLens&&!pane;
      if(items)assert.equal(pane,instrument.is(items[j].interiorKey),'wrong instrument glazing');
      if(pane)instrument.verifyDraw(gpu,draws[j],bones[bone]);
      if(sourceLens)assert(!/^wheel_(lf|rf|lr|rr)$/.test(name),'车轮不能使用灯罩透光材质');
      const screen=effect===led.effect&&require('./interior-render.cjs').screenShader(buffer,appearance,level,i,draws[j].shader);
      const strip=effect===diode.effect||effect===led.effect&&!screen;
      if(items)assert.equal(strip,!!items[j].diodeStrip,'wrong daytime strip effect');
      if(screen){
        assert(!bones[bone].lampLens&&!bones[bone].lampControl,'screen bound to an exterior lamp');
        require('./interior-display.cjs').verifyDraw(gpu,draws[j]);
      }else if(effect===led.effect){
        assert(level!=='base'&&/^drlight_[lr]f$/.test(name)&&draws[j].shader===slots.ledIndex&&
          (!items||items[j].ledFloor),'wrong emissive floor binding');
        led.verifyMaterial(buffer,gpu.byteOffset,draws[j].shader,lamps);
        led.verifyDraw(gpu,vb);
      }else if(strip){
        diode.verifyMaterial(buffer,gpu.byteOffset,draws[j].shader,level,hasCover,slots.led,slots.dynamicIndex,require('./interior-plan.cjs').extra(appearance,level));
        diode.verifyDraw(gpu,vb,name);
      }
      const tubeCover=effect===effects.types.trim&&draws[j].shader===tubeSlot&&!pane;
      if(items)assert.equal(tubeCover,!!items[j].tubeCover,'wrong tube cover assignment');
      if(tubeCover)optics.verifyCover(gpu,vb,bones[bone]);
      assert(effect===body||effect===effects.types.glass||sourceLens||pane||effect===effects.types.trim&&(draws[j].shader===3||tubeCover)||
        screen||strip||(body===effects.types.paint&&effect===effects.types.lamp),'请重新生成模型，检测到旧版的透光材质或无效材质');
      if(items)assert.equal(sourceLens,!!items[j].sourceLens,'wrong transparent lamp cover');
      if(sourceLens){
        lens.checkDraw(gpu,draws[j],bones[bone]);
        if(items)assert.equal(draws[j].shader,items[j].lensShader??3,'wrong lamp cover tint');
      }
      if(required.has(bone)){
        assert(effect===effects.types.glass&&draws[j].shader===4,'wrong glass shader');
        const bit=1<<glassShader.verifyPane(gpu,vb,name),seen=sides.get(bone)||0;
        assert(!(seen&bit),'duplicate glass side');
        sides.set(bone,seen|bit);
      }
      if(items){
        assert.equal(bone,items[j].bone);
        if(level==='hi'&&items[j].cellPower&&effect===effects.types.lamp)
          require('./lamp-radiance.cjs').verifyDraw(gpu,vb,items[j]);
        if(items[j].badgeUV&&!screen&&!pane)assert.equal(gpu.getUint8(color.offset+3),mesh.surfaceSelector(items[j]),'wrong atlas finish');
        if(items[j].nativePaint){
          assert.equal(draws[j].shader,body===effects.types.paint?0:1);
          paint.verify(gpu,vb,items[j],paintFrame);
        }
        assert.equal(effect===effects.types.glass,items[j].role==='玻璃','实心部件使用了玻璃材质');
        if(items[j].pane){
          assert.equal(draws[j].shader,effects.material(items[j],level).index,'glass shader index mismatch');
          glassShader.verify(gpu,vb,items[j],projections);
        }
      }
      const wheel=/^wheel_(lf|rf|lr|rr)$/.test(name);
      if(wheel){
        assert.equal(effect,body,'车轮缺少不透明材质');
        wheelNames.add(name);
      }
      for(let k=0;k<vb.n;k++){
        assert.equal(gpu.getUint16(joint.offset+k*2,true),bone,'一个分组包含不同骨骼');
        if(wheel)assert.equal(gpu.getUint8(color.offset+k*4+3),atlas?120:255,'车轮误用了车身喷漆通道');
      }
      if(effect===effects.types.glass)glass++;else opaque++;
    }
    for(const bone of required)assert.equal(sides.get(bone),3,'incomplete glass pair');
    assert.equal(wheelNames.size,4,'模型缺少完整的四轮绘制分组');
    return {layer:i,wheelGroups:wheelNames.size,opaque,glass};
  });
}
// Inspect the final indexed draws. A usable animation joint can exist even
// when all visible panels were assigned to the chassis. Only the base ZFT
// holds the deformation cells used by all four render layers.
function checkMotion({buffer,gpu,levels},assignments,cache={}){
  const C=V.compiler,rig=C.readRig(buffer),r=C.hinges.reader(buffer,rig.count);
  const {u,w,ref,vec}=r,{row}=C.hinges.math;
  const drawTag=w(ref(24,272)+258);
  if(u(160)){
    cache.groups=mesh.cage(buffer,rig).byBone;
    cache.damageTag=w(ref(232,208)+6);
  }
  if(cache.damageTag!=null)assert.equal(drawTag,cache.damageTag,'绘制模型与基础车身形变表的关联不一致。');
  const limits=new Map(),slots=new Map(),result={};
  const header=ref(ref(24,152)+144,56),n=u(header+40),ranges=ref(header+48,n*48);
  for(let i=0;i<n;i++){
    const p=ranges+48*i;
    limits.set(u(p+32),[vec(p),vec(p+16)]);
  }
  const parts=ref(32,8+112*w(52))+8;
  for(let i=0;i<w(52);i++){
    const p=parts+112*i;
    slots.set(w(p+8),w(p+20)-w(p+18));
  }
  for(const {name,index,parent,world} of rig.bones){
    const steering=name==='steeringwheel';
    if(!steering&&!/^door_[dp]side_[fr]$/.test(name))continue;
    const axis=steering?1:2,range=limits.get(u(r.bones+80*index+28))?.map(v=>v[axis])??null;
    assert(steering||range&&range[0]<=0&&range[1]>=0&&range[1]>range[0],'车门缺少有效的转动范围。');
    const parentName=rig.bones[parent].name;
    assert.equal(parentName,steering?'steeringcolumn':name.replace('door_','door_droop_'),'活动件的父关节不匹配。');
    result[name]={bone:index,parent:parentName,pivot:row(world,3),axis:row(world,axis),limitsRad:range,
      slots:slots.get(index)||0,sourceParts:assignments?.filter(p=>p.link===name).length??null,
      layers:levels.map(()=>({vertices:0,triangles:0,maxRadiusMm:0}))};
  }
  for(const [i,draws] of levels.entries())for(const draw of draws){
    const {vb}=draw,joint=vb.fields[8],bind=vb.fields[17],bone=gpu.getUint16(joint.offset,true);
    const name=rig.bones[bone]?.name;
    if(!Object.hasOwn(result,name))continue;
    const target=result[name];
    assert(bind?.width===8,'活动件顶点没有跟随对应关节。');
    mesh.verifyClusters(gpu,draw,bone);
    const layer=target.layers[i],indices=V.native.fragment.indices(gpu,draw);
    const q=V.native._preview.geometry(gpu,vb).positions,seen=new Uint8Array(vb.n);
    const [a,b,c]=target.axis,[px,py,pz]=target.pivot,group=cache.groups?.[bone];
    layer.triangles+=indices.length/3;
    for(const k of indices){
      if(seen[k])continue;
      seen[k]=1;
      const cell=gpu.getUint16(bind.offset+8*k,true);
      assert(gpu.getUint16(joint.offset+2*k,true)===bone&&
        (name==='steeringwheel'?cell===(0x8000|bone):
          group?cell>=group.first&&cell<group.first+group.cells.length:!cache.groups&&cell<0x8000),
        '活动件顶点没有跟随对应关节。');
      // Undo the preview's coordinate conversion. Points on the axis alone
      // cannot demonstrate visible movement even with a correct joint index.
      const x=q[3*k]-px,y=-q[3*k+2]-py,z=q[3*k+1]-pz;
      layer.maxRadiusMm=Math.max(layer.maxRadiusMm,1000*Math.hypot(y*c-z*b,z*a-x*c,x*b-y*a));
      layer.vertices++;
    }
  }
  for(const entry of Object.values(result)){
    entry.follows=entry.slots>0&&entry.layers.every(l=>l.vertices>=3&&l.triangles>0&&l.maxRadiusMm>0);
    if(entry.sourceParts>0)assert(entry.follows,'已绑定的活动件在减面后没有可转动的网格，请检查分件与绑定。');
  }
  return result;
}
module.exports={drawCount,begin,batch,checkSurfaces,checkMotion,compactAtlasCorners};
