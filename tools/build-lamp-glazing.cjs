'use strict';
// Offline, after build-lamp-library.cjs. Keep only the numeric differences
// from the shared trim and shared sampler references. No texture contents,
// vertices, UVs, material buffers, archive locations or private maps.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {levelsFile,readTier}=require('./build-lamp-library.cjs');
const V=require('../native3/workshop.cjs'),{types}=require('../native3/effects.cjs');
const cells=require('../native3/lamp-cells.json');
const base=require('../native3/effects.json');
const {trim}=require('../native3/effects-common.cjs').applyCommon(base);
const destination=path.resolve(__dirname,'../native3/lamp-glazing.json');
const same=(a,b)=>a===b||a?.[0]===b?.[0]&&a?.[1]===b?.[1];
const fields=new Map();
for(let i=2;i<trim.keys.length;i+=2){
  const info=trim.keys[i+1],at=(info>>>8)&4095;
  if((info&255)===3&&info>>>20===4&&!(at%4))fields.set(at/4,trim.keys[i]);
}
function sample(buffer,indices){
  const {gpu,levels}=V.native.fragment.layout(buffer);
  const used=new Set(levels[0].filter(d=>d.effect===types.trim).map(d=>d.shader));
  const b=Buffer.from(buffer,16,gpu.byteOffset-16),u=p=>b.readUInt32LE(p);
  function ref(p){
    const v=u(p)-0x50000000;
    assert(!u(p+4)&&v>=0&&v<b.length,'invalid stock cover pointer');
    return v;
  }
  const group=ref(ref(24)+16),table=ref(group+16),result=[];
  for(const index of indices){
    assert(used.has(index)&&index<b.readUInt16LE(group+24),'stale high-detail cover slot');
    const sh=ref(table+index*8),info=ref(sh+32),data=ref(sh+8),slots=ref(sh+16);
    assert(u(sh)===types.trim&&u(sh+4)===0x6d657461&&!u(sh+24)&&u(sh+56)===0x2180100&&
      u(sh+60)===0xff02&&ref(data)===data+8&&slots===data+8+4*trim.uniforms.length&&
      trim.keys.every((v,i)=>u(info+4*i)===v),'stock cover layout changed');
    const bindings=[];
    const compatible=trim.slots.every((expected,i)=>{
      const p=slots+8*i;
      if(!expected)return !u(p)&&!u(p+4);
      if(!u(p))return false;
      const tag=ref(ref(p)+48),prefix=ref(tag)-5;
      assert.equal(u(prefix),6);
      const pair=[b.readBigUInt64LE(tag+8).toString(16).padStart(16,'0'),u(prefix+8)];
      if(same(expected,pair))return true;
      // Only positions already variable in the shared trim are eligible.
      if(same(expected,base.trim.slots[i]))return false;
      bindings.push([i,...pair]);
      return true;
    });
    if(!compatible)continue;
    const values={};
    for(const [i,word] of trim.uniforms.entries()){
      const at=data+8+4*i;
      if(u(at)===word)continue;
      // No changes to vectors (including tintoverride), padding or links.
      const key=fields.get(i),value=b.readFloatLE(at);
      assert(key!==undefined&&Number.isFinite(value),'unrecognised cover constant');
      values[key]=value;
    }
    result.push({index,bindings,values});
  }
  return result;
}
function build(game){
  const ids=Object.keys(cells.cars).sort(),cars={},families=new Map(),rows=[];
  assert.deepEqual(ids,Object.keys(V.compiler.lampIndex.cars).sort());
  const file=levelsFile(game);
  try{
    for(const car of ids){
      cars[car]={};
      const lenses=Object.values(cells.cars[car].groups).map(g=>g.lens).filter(Boolean);
      const indices=[...new Set(lenses.map(l=>l.index))].sort((a,b)=>a-b);
      for(const row of sample(readTier(file,car,2),indices)){
        const key=JSON.stringify(row.bindings);
        if(!families.has(key))families.set(key,{bindings:row.bindings,cars:new Set()});
        const family=families.get(key);
        family.cars.add(car);
        rows.push({car,index:row.index,values:row.values,family});
      }
    }
  }finally{file.close()}
  // An entire sampler combination must be shared across independent cars.
  const shared=[...families.values()].filter(f=>f.cars.size>1);
  const bindings=shared.map(f=>f.bindings),profiles=[],lookup=new Map();
  for(const {car,index,values,family} of rows){
    const sampler=shared.indexOf(family);
    if(sampler<0)continue;
    const profile={sampler,values},key=JSON.stringify(profile);
    if(!lookup.has(key))lookup.set(key,profiles.push(profile)-1);
    cars[car][index]=lookup.get(key);
  }
  assert(profiles.length,'no compatible lamp covers');
  return {version:1,bindings,profiles,cars};
}
if(require.main===module){
  const args=process.argv.slice(2),check=args.includes('--check'),folders=args.filter(a=>a!=='--check');
  assert(folders.length<=1&&!folders[0]?.startsWith('-'),'Usage: node tools/build-lamp-glazing.cjs [game directory] [--check]');
  const db=build(folders[0]||process.env.VW_GAME);
  if(check)assert.deepEqual(db,JSON.parse(fs.readFileSync(destination,'utf8')));
  else fs.writeFileSync(destination,JSON.stringify(db)+'\n');
  const rows=Object.values(db.cars);
  console.log(check?'Verified':'Built',rows.length,'cars,',rows.flatMap(Object.keys).length,'compatible slots,',
    db.profiles.length,'profiles,',db.bindings.length,'shared sampler sets');
}
module.exports={build,sample};
