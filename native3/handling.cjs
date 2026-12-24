'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),defs=require('./profiles.json');
const powertrain=require('./powertrain.cjs');
const stockPower=require('./stock-power.cjs');
const components=['65','111','93','20','96','63','112','86'];
const fields={massKg:['65',8,100,25000,1500],brake:['86',180,.05,2,.4],steeringLock:['86',8,.1,1.2,.6],
  engineInertia:['93',24,.05,5,.25],suspensionRaise:['axles',156,-.2,.25,0]};
// Optional LSCH fields in the gearbox. Keep absent fields out of legacy
// reports and leave their native template bytes untouched.
// Gearbox field 0x138D6563 changes the upshift point under full throttle.
// Store the normalized setting, never a literal tachometer reading.
// https://github.com/0x000NULL/vicehook/blob/d36138a8c31ee5f8bd31d08be7590c94ad9d4d18/docs/compat/larp-20261220-w21-upshift.txt
// 0xCD3A36A5 is an experimental raw scalar. Its precise meaning is unknown.
const transmission={gearboxMaxSpeed:[156,1,250],upShiftDelay:[132,0,5],downShiftDelay:[136,0,5],
  upShiftRatio:[92,.6,1],downShiftCandidate:[84,.34,.70]};
const electricFlag=181;
// A legacy project may omit a calibration already stored in its garage
// record. An explicit 0.53 resets it to the template value.
function updateRecipe(existing,next){
  if(existing?.stockHandlingId!==undefined||next.stockHandlingId!==undefined)return next;
  if(existing?.id===next.id&&next.engineType!=='ev'&&
     existing.downShiftCandidate!==undefined&&next.downShiftCandidate===undefined)
    return {...next,downShiftCandidate:existing.downShiftCandidate};
  return next;
}
const addr=(p,at)=>BigInt(at)*1048576n+BigInt(p);
const meta=name=>parseInt(V.vise.metaKey(name),16);
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
function recipe(spec){
  const id=spec.id;assert(V.vise.validId(id)&&!V.vise.reservedId(id),'无效或已占用的车型 ID。');
  assert(meta(id)!==meta('car'),'车型 ID 与通用操控类冲突。');
  for(const k of ['donor','reference','template','stock'])assert(!Object.hasOwn(spec,k),'不接受参考车参数 '+k);
  if(spec.stockHandlingId!==undefined){
    for(const key of [...Object.keys(fields),...Object.keys(transmission),'powertrain'])
      assert(key==='massKg'||spec[key]===undefined,'原车继承与手动参数不能混用。');
    return {id,key:meta(id),...stockPower.inherit(spec)};
  }
  const values={};
  for(const [key,[,,min,max,d]] of Object.entries(fields)){
    const x=spec[key]??d;
    assert(Number.isFinite(x)&&x>=min&&x<=max,key+' 不在试验范围 '+min+' – '+max);
    values[key]=x;
  }
  if(spec.powertrain!==undefined)values.powertrain=powertrain.validate(spec.powertrain);
  assert(spec.engineType===undefined||spec.engineType==='ice'||spec.engineType==='ev','动力类型无效。');
  if(spec.engineType==='ev'){
    assert(values.powertrain?.gearRatios.length===1,'电动车需要单挡动力设置。');
    assert(Object.keys(transmission).every(name=>name==='gearboxMaxSpeed'||spec[name]===undefined),'电动车不支持换挡设置。');
    values.engineType='ev';
  }
  for(const [name,[,min,max]] of Object.entries(transmission)){
    const x=spec[name];
    if(x===undefined)continue;
    assert(Number.isFinite(x)&&x>=min&&x<=max,name+' 不在试验范围 '+min+' – '+max);
    values[name]=x||0;
  }
  return {id,key:meta(id),parent:meta('car'),values};
}
// Each model owns its own 72-byte profile. A stock selection inherits its
// original parent without overrides. Manual profiles own private components.
function checkParent(stock,key){
  const rows=view(stock.blocks[79]),parents=new Map(),seen=new Set();
  for(let i=0;i<stock.count;i++){
    const at=i*72,k=rows.getUint32(at+8,true);
    parents.set(k,parents.has(k)?null:rows.getUint32(at+12,true));
  }
  while(key){
    assert(!seen.has(key)&&parents.get(key)!=null,'原车操控继承链缺失、重复或循环。');
    seen.add(key);key=parents.get(key);
  }
}
function materialize(stock,specs){
  const n=specs.length;assert(n>0&&n<=256&&stock.count===1097);
  const blocks=stock.blocks.map(a=>Uint8Array.from(a)),starts=blocks.map(b=>b.length);
  const count=stock.count+n;
  const allocate=(pool,bytes)=>{const off=starts[pool];starts[pool]+=bytes;return {pool,off}};
  const records=specs.map(spec=>{
    const car=recipe(spec),slots={};
    if(car.values.stockHandlingId){
      checkParent(stock,car.parent);
      return {...car,profile:allocate(79,72)};
    }
    const lengths=powertrain.lengths(car.values.powertrain);
    for(const [name,d] of Object.entries(defs))slots[name]=allocate(d.pool,lengths[name]??d.bytes);
    return {...car,slots,profile:allocate(79,72),refs:allocate(7,64)};
  });
  const dir=allocate(7,8*count).off;
  blocks.forEach((b,i)=>{if(starts[i]>b.length){blocks[i]=new Uint8Array(starts[i]);blocks[i].set(b)}});
  const index=view(blocks[7]),head=view(blocks[62]),profiles=view(blocks[79]);
  const oldKeys=new Set();
  for(let i=0;i<stock.count;i++)oldKeys.add(profiles.getUint32(i*72+8,true));
  assert(oldKeys.has(meta('car'))&&head.getBigUint64(0,true)===7n);
  head.setBigUint64(0,addr(7,dir),true);head.setUint16(8,count,true);head.setUint16(10,count,true);
  blocks[7].set(stock.blocks[7].subarray(0,stock.count*8),dir);
  const link=(d,p,slot)=>d.setBigUint64(p,addr(slot.pool,slot.off),true);
  for(const [i,r] of records.entries()){
    assert(r.key&&!oldKeys.has(r.key),'独立操控名称发生冲突。');oldKeys.add(r.key);
    const {slots,refs,profile:{off}}=r;
    profiles.setUint32(off+8,r.key,true);profiles.setUint32(off+12,r.parent,true);
    link(index,dir+8*(i+stock.count),r.profile);
    if(r.values.stockHandlingId)continue;
    for(const j of [16,20])profiles.setUint32(off+j,components.length,true);
    link(profiles,off+24,refs);
    for(const [j,k] of components.entries())link(index,refs.off+8*j,slots[k]);
    for(const [k,src] of Object.entries(defs)){
      if(r.values.powertrain&&(k==='gears'||k==='curve'))continue;
      const {pool,off}=slots[k],d=view(blocks[pool]);
      for(const [pos,v] of Object.entries(src.words))d.setUint32(off+Number(pos),v,true);
      for(const [pos,target] of Object.entries(src.links))link(d,off+Number(pos),slots[target]);
      if(k==='engine')d.setUint32(off+8,meta(r.id+'_engine'),true);
    }
    if(r.values.powertrain)powertrain.write(blocks,slots,r.values.powertrain);
    const box=view(blocks[111]),at=slots[111].off;
    if(r.values.engineType==='ev')box.setUint8(at+electricFlag,1);
    for(const [name,[offset]] of Object.entries(transmission)){
      if(r.values[name]!==undefined)box.setFloat32(at+offset,r.values[name],true);
    }
    for(const [name,[k,pos]] of Object.entries(fields)){
      const {pool,off}=slots[k],d=view(blocks[pool]);
      d.setFloat32(off+pos,r.values[name],true);
      if(k==='axles')d.setFloat32(off+pos+240,r.values[name],true);
    }
  }
  return {...stock,blocks,count};
}
// Read the declared bucket and list counts independently of the profile
// generator. Rebuilding from the same profile cannot detect a short profile.
function verifyMaps(b,read,offsets){
  const dictionaries=[];
  for(const [parent,off,pool,width,items,name] of [
    [96,32,35,12,10,'surfaces'],[86,448,36,36,10,'traction'],[63,24,47,112,5,'pointMap']
  ]){
    const head=view(b[parent]),at=offsets[parent]+off;
    const banks=head.getUint32(at-8,true),count=head.getUint32(at-4,true);
    assert.equal(banks,2,'handling map bucket count');assert.equal(count,items,'handling map entry count');
    const stride=16+16*width,base=read(parent,at,pool,stride*banks);
    assert.equal(base,offsets[name]);assert.equal(defs[name].bytes,stride*banks,'short handling map');
    const bank=view(b[pool]),seen=new Set();
    for(let i=0;i<banks;i++){
      const start=base+i*stride;
      let vacant=false;
      for(let j=0;j<16;j++){
        const tag=b[pool][start+j],slot=start+16+j*width;
        if(tag===128){
          vacant=true;
          assert(b[pool].subarray(slot,slot+width).every(x=>!x),'occupied vacant slot');
          continue;
        }
        const key=bank.getUint32(slot,true);
        assert(!vacant&&tag<128&&key&&(key&255)===128*i+tag&&!seen.has(key),'bad handling map slot');
        seen.add(key);
        if(pool===47){
          assert(i===1&&j<5,'unexpected point list slot');
          const n=bank.getUint16(slot+32,true);
          assert.equal(n,j===2?4:1,'point list count');assert.equal(bank.getUint16(slot+34,true),n,'point list capacity');
          const child=read(pool,slot+24,6,80*n);
          assert.equal(child,offsets['pointList'+j]);assert.equal(80*n,defs['pointList'+j].bytes);
        }
      }
    }
    assert.equal(seen.size,count,'incomplete handling map');dictionaries.push([...seen]);
  }
  assert.deepEqual(dictionaries[0],dictionaries[1],'mismatched handling surfaces');
}
function verify(stock,parsed,specs){
  const {blocks:b,count}=parsed;
  assert.equal(count,stock.count+specs.length);
  const read=(pool,p,expected,len)=>{
    const a=view(b[pool]).getBigUint64(p,true),target=Number(a%1048576n),o=Number(a>>20n);
    assert.equal(target,expected);assert(o>=stock.blocks[target].length&&o+len<=b[target].length,'操控子记录越界或仍引用旧车。');return o;
  };
  const dir=read(62,0,7,8*count),owners=new Set();
  for(const [i,spec] of specs.entries()){
    const r=recipe(spec),p=read(7,dir+8*(stock.count+i),79,72);
    assert.equal(view(b[79]).getUint32(p+8,true),r.key);
    assert.equal(view(b[79]).getUint32(p+12,true),r.parent);
    if(r.values.stockHandlingId){
      assert(b[79].subarray(p+16,p+72).every(x=>x===0),'原车继承记录含有额外覆盖。');
      continue;
    }
    const refs=read(79,p+24,7,64);
    const offsets={},lengths=powertrain.lengths(r.values.powertrain);
    function walk(name,parent,at){
      const d=defs[name],off=read(parent,at,d.pool,lengths[name]??d.bytes),token=d.pool+'/'+off;
      assert(!owners.has(token),'操控记录意外共享。');owners.add(token);offsets[name]=off;
      for(const [pos,k] of Object.entries(d.links))walk(k,d.pool,off+Number(pos));
    }
    components.forEach((name,j)=>walk(name,7,refs+j*8));
    verifyMaps(b,read,offsets);
    if(r.values.powertrain)powertrain.verify(b,offsets,r.values.powertrain);
    const box=view(b[111]),at=offsets[111];
    assert.equal(box.getUint8(at+electricFlag),Number(r.values.engineType==='ev'));
    for(const [name,[offset]] of Object.entries(transmission)){
      if(r.values[name]!==undefined)assert.equal(box.getFloat32(at+offset,true),Math.fround(r.values[name]));
      else assert.equal(box.getUint32(at+offset,true),defs[111].words[offset]);
    }
    for(const [name,[k,pos]] of Object.entries(fields)){
      const d=view(b[defs[k].pool]);assert.equal(d.getFloat32(offsets[k]+pos,true),Math.fround(r.values[name]));
      if(k==='axles')assert.equal(d.getFloat32(offsets[k]+pos+240,true),Math.fround(r.values[name]));
    }
  }
  const expected=materialize(stock,specs);
  assert(expected.blocks.every((block,i)=>block.length===b[i].length&&block.every((x,j)=>x===b[i][j])),'操控表回读不一致。');
  return {stockCount:stock.count,total:count,privateComponents:owners.size};
}
async function linkCatalogue(stock,specs){
  const lib=V.nativeCatalog;
  const bytes=lib.encode(materialize(stock,specs)),readback=lib.parse(bytes);
  const report=verify(stock,readback,specs);
  assert.equal(await lib.digest(lib.encode(stock)),lib.stockDigest);
  return {bytes,report};
}
// Only read the shared catalogue ranges, never a model or a vehicle definition.
async function readSharedHandling(file){
  const sizes=require('./handling-pages.json'),base=473280512;
  assert(file.size===481544304,'需要匹配的 1.0.2.1 data.rpf。');
  const step=x=>Math.ceil(x/16)*16;
  const length=sizes.reduce((s,x)=>s+step(x),0);
  const input=new Uint8Array(await file.slice(base,base+length).arrayBuffer());
  assert.equal(input.length,length);
  const out=new Uint8Array(sizes.length*65536);
  let p=0,total=0;
  for(const n of sizes){
    const chunk=globalThis.fflate.unzlibSync(input.subarray(p,p+n),{out:new Uint8Array(65536)});
    out.set(chunk,total);total+=chunk.length;p+=step(n);
  }
  const bytes=out.subarray(0,total);
  const lib=V.nativeCatalog;
  assert.equal(await lib.digest(bytes),lib.stockDigest,'共享操控表与受支持的版本不符。');
  return lib.parse(bytes);
}
async function checkSharedHandling(file,specs){
  const {report}=await linkCatalogue(await readSharedHandling(file),specs);
  return report;
}
// A 0.11.2 garage contains the linked table, but no per-car settings.
// Recover every editable value, including variable-length gear and torque
// arrays, then prove the entire catalogue still matches a clean rebuild.
function readRecipes(stock,bytes,ids){
  const parsed=V.nativeCatalog.parse(bytes),next=stock.blocks.map(b=>b.length);
  assert.equal(parsed.count,stock.count+ids.length);
  const specs=ids.map(id=>{
    const at={},spec={id};
    const parent=view(parsed.blocks[79]).getUint32(next[79]+12,true);
    if(parent!==meta('car')){
      const c=stockPower.byParent(parent);
      assert(c,'原车操控来源不受支持。');
      next[79]+=72;
      return {id,...recipe({id,stockHandlingId:c.id}).values};
    }
    const lengths=powertrain.readLengths(parsed.blocks,next);
    for(const [name,d] of Object.entries(defs)){
      at[name]=next[d.pool];next[d.pool]+=lengths[name]??d.bytes;
    }
    next[79]+=72;next[7]+=64;
    for(const [key,[name,delta,min,max]] of Object.entries(fields)){
      const x=view(parsed.blocks[defs[name].pool]).getFloat32(at[name]+delta,true);
      // A slider endpoint may round just outside the decimal input range.
      spec[key]=x===Math.fround(min)?min:x===Math.fround(max)?max:x;
    }
    const p=powertrain.read(parsed.blocks,at);
    if(p)spec.powertrain=p;
    const box=view(parsed.blocks[111]);
    if(box.getUint8(at[111]+electricFlag))spec.engineType='ev';
    for(const [name,[offset]] of Object.entries(transmission)){
      if(box.getUint32(at[111]+offset,true)!==defs[111].words[offset])
        spec[name]=powertrain.recover(box.getFloat32(at[111]+offset,true));
    }
    return spec;
  });
  verify(stock,parsed,specs);
  assert(Buffer.from(V.nativeCatalog.encode(materialize(stock,specs))).equals(bytes));
  return specs;
}
module.exports={recipe,materialize,verify,linkCatalogue,readSharedHandling,checkSharedHandling,readRecipes,updateRecipe};
