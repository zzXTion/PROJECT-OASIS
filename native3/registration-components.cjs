'use strict';
// Private in-memory PSIN candidate. Production GarageComponents requires a
// donor; here all appended fields and links originate in this model's input.
const assert=require('node:assert/strict');
const {vise:V}=require('./workshop.cjs');
const T=require('./registration-tables.cjs');
const tags=[null,'06b510a2','00000001','a73568b2','35113883','ccc5bbe5','0000005c','70a06c31','00000007','00000011','00000013','0000004f','fa7cf588','00000034','00000101'];
const classes=['compact','sedan','suv','coupe','muscle','sport-classic','sport','super'];
const corners=['lf','rf','lr','rr'],lod=['_hi','_mid',''];
const key=name=>parseInt(V.metaKey(name),16),owner=name=>BigInt('0x'+V.hashId(name));
const geometryName=id=>'vg'+V.metaKey(id);
const at=(t,i)=>t.blocks[t.tags[tags[i]]].data;
const {lampTypes,outputTypes,validate,estimate}=require('./lamps.cjs');
function lampList(bounds,spec) {
  if(spec!==undefined){
    validate(spec,true);
    return Object.entries(spec).filter(([,points])=>points.length);
  }
  return lampTypes.map(name=>[name,[estimate(bounds,name)]]);
}
// Some stock lamps interpolate UV15 without setting bit 2 at +14. Support
// that layout without changing station count, addresses or the emitter mesh.
// Preserve the exact flags of already installed siblings on a garage rebuild.
const retainedFlags=Symbol('registered lamp flags');
function controlFlag(summary,name,count){
  const l=summary.lamps;
  // Only a recovered sibling is replayed without a fresh lamp recipe.
  // A rebuild, even under an existing ID, follows the current output rules.
  if(!l&&summary[retainedFlags])return summary[retainedFlags][name]??0;
  if(l?.controlMode==='single'||l?.style==='dots')return 0;
  // A native strip controls the final, exported stations. The source mesh
  // may have many more samples. Older daytime surfaces have no such binding.
  const ribbon=l?.ribbon?.[name];
  if(ribbon?.mode==='strip'){
    assert.equal(ribbon.stations,count,'wrong lamp ribbon station count');
    // The locally interpolated, UV15-only DRLs use the ordinary directory
    // entry. Keep the earlier 1.1.0 convention for untagged archives.
    if(l.optics==='native'&&ribbon.emitter==='uv15')return 0;
    return count>1?4:0;
  }
  if(name==='drlight_lf'||name==='drlight_rf'||l?.controlMode==='plain')return 0;
  const meta=l?.areas?.[name]??l?.strips?.[name]??l?.sideIndicators?.[name];
  return l?.style==='surface'&&meta?.interpolated&&count>1&&count===meta.stations?4:0;
}
function lampRows(bounds,spec,summary) {
  const lamps=lampList(bounds,spec),banks=Buffer.alloc(2*272),slots=[0,0];
  const count=lamps.reduce((n,[,p])=>{
    assert(Array.isArray(p)&&p.length>0&&p.length<=2048);return n+p.length;
  },0);
  assert(count<=16384);
  for(let i=0;i<2;i++)banks.fill(128,i*272,i*272+16);
  const coords=Buffer.alloc(count*16);
  let cursor=0;
  for(const [name,list] of lamps){
    const k=key(name),bank=(k>>>7)&1,index=slots[bank]++,p=bank*272+16+16*index;
    assert(index<16,'lamp directory bucket full '+name);banks[bank*272+index]=k&127;
    const l=summary.lamps,r=l?.ribbon?.[name];
    if(r?.emitter==='tube'){
      assert.equal(controlFlag(summary,name,list.length),4,'missing continuous lamp flag '+name);
      require('./lamp-loop.cjs').verify(list,r,require('./lamp-match.cjs').density(l,name,name.startsWith('drlight_')?l.drlDensity:100));
      assert.deepEqual(list,l.points[name],'changed lamp path coordinates '+name);
    }
    banks.writeUInt32LE(k,p);banks.writeUInt16LE(cursor,p+8);banks.writeUInt16LE(list.length,p+10);
    banks.writeUInt16LE(controlFlag(summary,name,list.length),p+14);
    for(const [i,point] of list.entries()){
      assert(Array.isArray(point)&&point.length===3&&point.every(v=>Number.isFinite(v)&&Math.abs(v)<=4));
      for(const [j,v] of [...point,(i+.5)/list.length].entries())coords.writeFloatLE(v,16*cursor+j*4);
      cursor++;
    }
  }
  return {banks,coords,lamps,count};
}
// Decode from the two actual hash buckets, including the unused slots. A
// scan for only the expected keys would miss stale names and overlapping
// subarrays in a merged class. This is for workshop-owned rows only.
function decodeLamps(v,banks,coords){
  const n=v.readUInt32LE(112),count=v.readUInt32LE(164);
  assert(n<=16384&&v.readBigUInt64LE(112)===T.pair(n)&&v.readUInt32LE(160)===2&&
    (coords?.length??0)===16*n&&banks.length===544,'invalid lamp directory bounds');
  const keys=new Map(outputTypes.map(name=>[key(name),name])),controls=[],flags={};
  for(let bank=0;bank<2;bank++)for(let slot=0;slot<16;slot++){
    const marker=banks[bank*272+slot],p=bank*272+16+16*slot;
    if(marker===128){
      assert(banks.subarray(p,p+16).every(x=>x===0),'stale lamp directory slot');continue;
    }
    const k=banks.readUInt32LE(p),name=keys.get(k);
    assert(name&&((k>>>7)&1)===bank&&marker===(k&127),'unknown or duplicate lamp directory key');
    keys.delete(k);
    assert(!banks.readUInt32LE(p+4)&&!banks.readUInt16LE(p+12),'unexpected lamp metadata '+name);
    const index=banks.readUInt16LE(p+8),length=banks.readUInt16LE(p+10),flag=banks.readUInt16LE(p+14);
    assert(length>0&&length<=2048&&index+length<=n,'invalid lamp directory range '+name);
    assert(flag===0||flag===4&&length>1,'unsupported lamp control flag');
    if(flag)flags[name]=flag;
    controls.push({name,index,length});
  }
  assert.equal(controls.length,count,'wrong lamp group count');
  const lamps={};
  let cursor=0;
  for(const {name,index,length} of controls.sort((a,b)=>a.index-b.index)){
    assert.equal(index,cursor,'overlapping or missing lamp range '+name);
    lamps[name]=Array.from({length},(_,j)=>{
      const q=(index+j)*16;
      assert.equal(coords.readFloatLE(q+12),Math.fround((j+.5)/length),'wrong lamp position fraction '+name);
      return [0,4,8].map(k=>coords.readFloatLE(q+k));
    });
    cursor+=length;
  }
  assert.equal(cursor,n,'unclaimed lamp positions');
  validate(lamps,true);
  return {lamps,flags};
}
// LSCH fa7cf588 contains wheelBone followed by six independent floats.
// Keep the complete tyre envelope separate from the GLB rim. Old builds
// have no explicit rim pair and keep the original width and 70% radius.
// A recovered row retains the two rounded brake dimensions to avoid a
// one-ULP change when rebuilding a sibling from its float32 wheel radius.
const brakeValues=Symbol('prior brake dimensions');
function supportDimensions(wheel,measured){
  const {width:w,radius:r}=wheel;
  assert(Number.isFinite(w)&&w>0&&w<=2&&Number.isFinite(r)&&r>0&&r<1,'invalid wheel dimensions');
  const calibrated=Object.hasOwn(wheel,'rimWidth');
  assert(calibrated===Object.hasOwn(wheel,'rimRadius'),'incomplete rim dimensions');
  // Keep the historical ratio only for rows which predate explicit fitting.
  // A newly fitted wheel must carry the same bead and width all the way
  // through the merged class table, including multi-car garage rebuilds.
  if(measured?.fit)assert(calibrated&&wheel.rimRadius===measured.rimRadius&&w===measured.fit.width&&
    r===measured.outerRadius,'missing or inconsistent fitted rim dimensions');
  const rw=calibrated?wheel.rimWidth:w,rr=calibrated?wheel.rimRadius:.70*r;
  // Reading a saved row rounds each dimension independently.
  const eps=wheel[brakeValues]?2e-7:0;
  assert(Number.isFinite(rw)&&rw>=.5*w&&rw<=w&&Number.isFinite(rr)&&
    rr>=.5*r&&rr<r&&rr<=.9*r+eps,'invalid rim dimensions');
  const brakes=wheel[brakeValues]||[.09*r,.45*r];
  return [w,r,rw,rr,...brakes];
}
function verifyComponents(before,after,summary,lamps){
  const {id,wheels}=summary,slot=at(before,1).length/56,pointers=at(after,8);
  const read=(b,offset,k,n)=>{
    const ref=b.readBigUInt64LE(offset);
    assert.equal(ref,T.addr(after.tags[tags[k]],at(before,k).length),'new link must point to a private row');
    return after.resolve(ref,tags[k],n);
  };
  const h=read(pointers,16*slot,1,56),v=read(pointers,16*slot+8,4,176);
  for(const b of [h,v])assert.equal(b.readBigUInt64LE(8),owner(id));
  assert.equal(h.readUInt32LE(52),key(geometryName(id)));
  const supports=read(h,24,12,112),variant=read(v,24,3,24),models=read(variant,16,11,24);
  assert.equal(h.readBigUInt64LE(16),T.pair(4));assert.equal(h.readBigUInt64LE(32),T.pair(4));
  read(h,40,10,8);
  for(const [i,name] of corners.entries()){
    const p=28*i;
    assert.equal(supports.readUInt32LE(p),key('wheel_'+name));
    for(const [j,value] of supportDimensions(wheels[name],summary.tires?.corners?.[name]).entries())
      assert.equal(supports.readFloatLE(p+4*(j+1)),Math.fround(value),'wheel component mismatch');
  }
  const sizes=read(v,40,9,3),flags=read(v,56,6,48);
  let pos=at(before,2).length;
  for(const [i,suffix] of lod.entries()){
    assert.equal(models.readBigUInt64LE(8*i),owner(id+suffix));
    assert.equal(sizes[i],i===1?2:1);assert.equal(flags.readBigUInt64LE(16*i),T.pair(sizes[i]));
    const dest=flags.readBigUInt64LE(16*i+8);
    assert.equal(dest,T.addr(after.tags[tags[2]],pos));after.resolve(dest,tags[2],sizes[i]);pos+=sizes[i];
  }
  assert.equal(pos,at(after,2).length);
  const n=v.readUInt32LE(112),coords=n?read(v,120,13,n*16):null,banks=read(v,168,14,544);
  if(!n)assert.equal(v.readBigUInt64LE(120),0n);
  const decoded=decodeLamps(v,banks,coords);
  assert.deepEqual(Object.keys(decoded.lamps),lamps.map(([name])=>name),'wrong lamp directory order');
  for(const [name,points] of lamps){
    assert.equal(decoded.flags[name]??0,controlFlag(summary,name,points.length),'wrong lamp surface flag');
    assert.deepEqual(decoded.lamps[name],points.map(p=>p.map(Math.fround)),'wrong lamp coordinates '+name);
  }
  assert.equal(at(after,7).readBigUInt64LE(40),T.pair(pointers.length/8));
  // Undo only additions, byte-compare every original record and PSIN section.
  const restored=after.blocks.map((block,i)=>block&&Buffer.from(block.data.subarray(0,before.blocks[i].length)));
  restored[after.tags[tags[8]]]=Buffer.concat([pointers.subarray(0,16*slot),pointers.subarray(16*(slot+1))]);
  restored[after.tags[tags[7]]].writeBigUInt64LE(T.pair(pointers.length/8-2),40);
  assert(T.encode(after,restored).equals(before.data),'original table did not survive insertion');
}
function componentFile(summary){
  const cls=summary.definitions.vehicleClass;
  assert(Number.isInteger(cls)&&classes[cls],'no verified component pool for requested vehicle class');
  return 'vehicles_cars_'+classes[cls]+'.zmt';
}
function components(game,summary,spec=summary.lamps?.points) {
  const {bounds,wheels,id,definitions:{vehicleClass:cls}}=summary;
  assert(Array.isArray(bounds)&&bounds.length===6&&bounds.every(Number.isFinite)&&bounds.slice(0,3).every((x,j)=>x<bounds[j+3]));
  const file=componentFile(summary),t=T.parse(Buffer.isBuffer(game)?game:T.componentSource(game,file));
  for(let i=1;i<tags.length;i++)if(i!==5)assert(t.tags[tags[i]],'missing component pool');
  const heads=at(t,1),pointers=at(t,8),root=Buffer.from(at(t,7));
  const slot=heads.length/56;
  assert(Number.isInteger(slot)&&slot*16<=pointers.length);
  assert.equal(root.readBigUInt64LE(40),T.pair(pointers.length/8));
  for(let p=0;p<heads.length;p+=56)assert(heads.readBigUInt64LE(p+8)!==owner(id));
  const {banks,coords,lamps,count}=lampRows(bounds,spec,summary);
  const rows=[null,Buffer.alloc(56),Buffer.from([0,0,1,0]),Buffer.alloc(24),Buffer.alloc(176),null,
    Buffer.alloc(48),null,Buffer.alloc(16),Buffer.from([1,2,1]),Buffer.from('117e117e117ef87f','hex'),
    Buffer.alloc(24),Buffer.alloc(112),coords,banks];
  const field=(k,off,v)=>rows[k].writeBigUInt64LE(v,off);
  const link=(k,off,target,delta=0)=>field(k,off,T.addr(t.tags[tags[target]],at(t,target).length+delta));
  link(8,0,1);link(8,8,4);
  field(1,8,owner(id));field(1,16,T.pair(4));link(1,24,12);field(1,32,T.pair(4));link(1,40,10);
  rows[1].writeUInt32LE(cls===7?0:1,48);
  const geometryKey=key(geometryName(id));
  assert(geometryKey);
  for(let i=0;i<heads.length;i+=56)assert(heads.readUInt32LE(i+52)!==geometryKey);
  rows[1].writeUInt32LE(geometryKey,52);
  field(4,8,owner(id));field(4,16,1n);link(4,24,3);field(4,32,T.pair(3));link(4,40,9);
  field(4,48,T.pair(3));link(4,56,6);field(4,112,T.pair(count));if(count)link(4,120,13);
  rows[4].writeUInt32LE(2,160);rows[4].writeUInt32LE(lamps.length,164);link(4,168,14);
  bounds.forEach((v,i)=>rows[4].writeFloatLE(v,80+4*i+(i>=3?4:0)));
  field(3,8,T.pair(3));link(3,16,11);
  for(const [j,suffix] of lod.entries()){
    field(11,8*j,owner(id+suffix));field(6,16*j,T.pair(rows[9][j]));link(6,16*j+8,2,[0,1,3][j]);
  }
  for(const [j,corner] of corners.entries()){
    rows[12].writeUInt32LE(key('wheel_'+corner),28*j);
    supportDimensions(wheels[corner],summary.tires?.corners?.[corner]).forEach((x,i)=>rows[12].writeFloatLE(x,28*j+4*(i+1)));
  }
  const pools=t.blocks.map(b=>b?.data);
  for(let k=1;k<rows.length;k++)if(rows[k]&&k!==8)pools[t.tags[tags[k]]]=Buffer.concat([at(t,k),rows[k]]);
  root.writeBigUInt64LE(T.pair(pointers.length/8+2),40);pools[t.tags[tags[7]]]=root;
  pools[t.tags[tags[8]]]=Buffer.concat([pointers.subarray(0,16*slot),rows[8],pointers.subarray(16*slot)]);
  const bytes=T.encode(t,pools);
  verifyComponents(t,T.parse(bytes),summary,lamps);
  return {file,bytes,report:{file,originalCars:slot,cars:slot+1,originalRowsPreserved:true,
    wheels:4,lods:3,lampControls:lamps.length,lampPoints:count,
    lampSource:!count?'off':spec&&spec===summary.lamps?.points?'model-settings':spec?'explicit':'estimated',
    geometryKey:T.hex(geometryKey),
    unresolved:['06b510a2+48 interpretation','wheel support ratios','light control flags','shared LSNS extension']}};
}
// Recover the independently appended tail only. Replaying it against the
// original (possibly shared) class must reproduce every byte, including
// the order of custom lamp controls, before any row can be reused.
function readClassRows(base,merged,ids,file){
  const cls=classes.findIndex(c=>'vehicles_cars_'+c+'.zmt'===file);
  assert(cls>=0);
  const before=T.parse(base),t=T.parse(merged),heads=at(t,1),start=at(before,1).length/56;
  const end=heads.length/56,pointers=at(t,8);
  assert(Number.isInteger(start)&&Number.isInteger(end)&&end>start&&end<=start+ids.length);
  const owners=new Map(ids.map(id=>[owner(id),id])),rows=[];
  const link=(block,offset,pool,size)=>t.resolve(block.readBigUInt64LE(offset),tags[pool],size);
  let check=base;
  for(let slot=start;slot<end;slot++){
    const h=link(pointers,slot*16,1,56),v=link(pointers,slot*16+8,4,176);
    const id=owners.get(h.readBigUInt64LE(8));
    assert(id&&v.readBigUInt64LE(8)===owner(id));
    owners.delete(owner(id));
    const supports=link(h,24,12,112),wheels={};
    for(const [j,corner] of corners.entries()){
      const p=28*j,width=supports.readFloatLE(p+4),radius=supports.readFloatLE(p+8);
      const rimWidth=supports.readFloatLE(p+12),rimRadius=supports.readFloatLE(p+16);
      const exact=[.09,.45].map((f,i)=>{
        const x=supports.readFloatLE(p+20+4*i);
        assert(Math.abs(x-radius*f)<2e-7,'invalid brake dimensions');
        return x;
      });
      wheels[corner]={width,radius,rimWidth,rimRadius,[brakeValues]:exact};
    }
    const bounds=[80,84,88,96,100,104].map(k=>v.readFloatLE(k));
    const n=v.readUInt32LE(112);
    assert(n<=16384);
    if(!n)assert.equal(v.readBigUInt64LE(120),0n);
    const coords=n?link(v,120,13,n*16):null,banks=link(v,168,14,544);
    const {lamps,flags}=decodeLamps(v,banks,coords);
    const summary={id,bounds,wheels,definitions:{vehicleClass:cls}};
    if(Object.keys(flags).length)Object.defineProperty(summary,retainedFlags,{value:Object.freeze(flags)});
    check=components(check,summary,lamps).bytes;
    rows.push({summary,lamps});
  }
  assert(check.equals(merged));
  return rows;
}
module.exports={components,componentFile,verifyComponents,geometryName,readClassRows};
