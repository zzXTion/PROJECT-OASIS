'use strict';
// Steady light is a separate surface. It has no UV15, vehicle switch or
// projector. Never colour a shared road, indicator or brake light material.
const assert=require('node:assert/strict');
const diode=require('./diode-strip.cjs');
// Workshop hashBytes tag for the key declaration (SHA-256 prefix cb28a24239112cca).
const effect=0x5a693bbe,signature=[328,424,8,64],abi='9fecc6fbf3fb6181';
const colors={neutral:[1,1,1],cool:[.78,.91,1],warm:[1,.82,.60]};
// For a neutral texture, the measured stock colour multiplier is white.
// A value of 30 is the upper common stock setting for this material.
function settings(spec){
  if(spec.drlSurface!=='led'){
    assert(spec.drlIntensity===undefined&&spec.drlTint===undefined,'灯底参数仅适用于自发光灯底');
    return {};
  }
  const {drlIntensity=30,drlTint='neutral'}=spec;
  assert(Number.isInteger(drlIntensity)&&drlIntensity>=1&&drlIntensity<=60,'灯底强度应为 1 至 60 的整数');
  assert(typeof drlTint==='string'&&Object.hasOwn(colors,drlTint),'无效的灯底光色');
  return {drlIntensity,drlTint};
}
// RAGE 9 numeric parameter descriptors hold type, buffer, byte offset
// and byte size. Resolve the two fields by name so a neighbouring constant
// (notably the stock 3000 value) can never become the brightness control.
function field(keys,name,count){
  const i=keys.findIndex((x,i)=>i>=2&&i%2===0&&x===name);
  const info=keys[i+1],start=info>>>8&4095;
  assert(i>=2&&(info&255)===3&&info>>>20===count*4&&start%4===0&&
    start+4*count<=signature[0]-8,'invalid LED numeric field');
  return start/4;
}

function parameters(){
  // Compose the parameter declaration from the existing shared layouts.
  // The 1.0.2.1 effect has 8 samplers, then 56 constant descriptors.
  const {low,trim}=require('./effects-common.cjs').applyCommon(require('./effects.json'));
  const d=diode.rule.keys,l=low.keys;
  const range=(row,first,last)=>Array.from({length:1+(last-first)/2},(_,i)=>row[first+2*i]);
  const samplers=[d[2],d[4],d[8],d[10],d[12],l[32],l[36],d[14]];
  const constants=[d[18],l[136],...range(d,20,54),...range(d,60,76),
    ...range(l,180,186),d[78],...range(l,84,90),l[94],l[96],l[92],
    d[80],d[82],...range(d,86,110)];
  const keys=[1|(samplers.length<<8),0x08000000|(samplers.length+constants.length)];
  samplers.forEach((key,i)=>keys.push(key,i*4));
  const widths={1:2,7:3,10:2,16:3,20:3,21:4,51:3,53:4};
  let offset=0;
  constants.forEach((key,i)=>{
    const bytes=(widths[i]??1)*4;
    if(offset%16+bytes>16)offset+=16-offset%16;
    keys.push(key,(bytes<<20)|(offset<<8)|3);
    offset+=bytes;
  });
  const values=new Float32Array((signature[0]-8)/4);
  // Byte offsets here are relative to the start of the constants.
  for(const at of [4,8,52,60,112,128,132,136,188,192,232,260,264,268])values[at/4]=1;
  for(const [at,v] of [[12,.2],[28,3000],[72,-.3],[76,1.5],[96,-1],[100,-.5],
    [144,.05],[248,2],[296,24],[300,24],[304,-1],[308,-1]])values[at/4]=v;
  values.fill(2.2,20,23);
  const [light,spec2,,,,bump]=diode.rule.slots;
  const slots=[light,spec2,null,trim.slots[5],bump,low.slots[15],low.slots[15],light];
  return {keys,uniforms:Array.from(new Uint32Array(values.buffer)),slots:slots.map(v=>v&&v.slice())};
}
const base=parameters(),strength=field(base.keys,0x5eebed48,1),tint=field(base.keys,0x7ab0fd74,3);
function calibrated(value,rgb){
  const bits=Uint32Array.from(base.uniforms),f=new Float32Array(bits.buffer);
  f[strength]=value;f.set(rgb,tint);
  return {...base,uniforms:Array.from(bits)};
}
const rule=calibrated(30,colors.neutral);
// Read-only compatibility for pre-calibration archives. New exports
// (including reopened old projects) always use the current selections.
const legacy=calibrated(10,[.537,1,.492]);
function ruleFor(lamps={}){
  const {drlIntensity,drlTint}=settings({drlSurface:'led',drlIntensity:lamps.drlIntensity,drlTint:lamps.drlTint});
  return calibrated(drlIntensity,colors[drlTint]);
}

function apply(vb,part){
  const gpu=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.byteLength);
  const start=Object.fromEntries(vb.lanes.map(x=>[x.ch,x.start]));
  assert(vb.count===part.positions.length/3&&[1,3,4,12].every(k=>Number.isInteger(start[k]))&&
    start[15]===undefined,'invalid experimental LED channels');
  // Both samplers use the same shared white strip. Keep UV3 inside its
  // bright rows and provide a compact, independent UV4 on every island.
  for(const [i,{s,t,u,v}] of diode.tubeChart(part).entries()){
    gpu.setUint32(start[1]+4*i,0xffffffff,true);
    gpu.setUint32(start[12]+4*i,0xffffffff,true);
    gpu.setInt16(start[3]+4*i,Math.round(1100+5992*s),true);
    gpu.setInt16(start[3]+4*i+2,Math.round(4620+3080*t),true);
    gpu.setInt16(start[4]+4*i,Math.round(6900+u),true);
    gpu.setInt16(start[4]+4*i+2,Math.round(7100+v),true);
  }
}
function verifyMaterial(buffer,gpuOffset,slot,lamps){
  const b=new DataView(buffer,16,gpuOffset-16),u=p=>b.getUint32(p,true);
  function ref(p,size){
    const q=u(p)-0x50000000;
    assert(!u(p+4)&&q>=512&&q+size<=b.byteLength,'invalid LED material pointer');
    return q;
  }
  const group=ref(ref(24,24)+16,28),count=b.getUint16(group+24,true);
  assert(Number.isInteger(slot)&&slot>=0&&slot<count&&count===b.getUint16(group+26,true),
    'invalid LED material slot');
  const sh=ref(ref(group+16,8*count)+8*slot,64),data=ref(sh+8,signature[1]);
  const tex=ref(sh+16,rule.slots.length*8),keys=ref(sh+32,rule.keys.length*4);
  assert(u(sh)===effect&&u(sh+4)===0x6d657461&&!u(sh+24)&&u(sh+56)===(signature[1]<<16)&&
    u(sh+60)===0xff01&&ref(data,rule.uniforms.length*4)===data+8&&tex===data+signature[0],
    'invalid LED material layout');
  const old=lamps?.drlSurface==='led'&&lamps.drlIntensity===undefined&&lamps.drlTint===undefined;
  const expected=old?legacy:ruleFor(lamps);
  assert(expected.keys.every((v,i)=>v===u(keys+4*i))&&expected.uniforms.every((v,i)=>v===u(data+8+4*i)),
    'changed LED material parameters');
  for(const [i,v] of rule.slots.entries()){
    const p=tex+8*i;
    if(!v){assert(!u(p)&&!u(p+4),'unexpected LED texture');continue}
    const obj=ref(p,80),tag=ref(obj+48,16),prefix=ref(tag,11)-5;
    assert(prefix>=512&&u(obj+16)===0x980&&u(prefix)===6&&u(prefix+8)===v[1]&&
      b.getBigUint64(tag+8,true)===BigInt('0x'+v[0]),'changed LED texture binding');
  }
}
function verifyDraw(gpu,vb){
  const f=vb.fields,c=diode.channels;
  assert(vb.n>0&&Object.keys(f).length===Object.keys(c).length&&
    Object.entries(c).every(([k,[w,v]])=>f[k]?.width===w&&f[k].format===v),'invalid LED vertex format');
  for(let i=0;i<vb.n;i++){
    const a=f[3].offset+4*i,b=f[4].offset+4*i;
    const u=gpu.getInt16(a,true),v=gpu.getInt16(a+2,true);
    assert(gpu.getUint32(f[1].offset+4*i,true)===0xffffffff&&gpu.getUint32(f[12].offset+4*i,true)===0xffffffff&&
      u>=1100&&u<=7092&&v>=4620&&v<=7700&&Math.abs(gpu.getInt16(b,true)-6900)<=1024&&
      Math.abs(gpu.getInt16(b+2,true)-7100)<=1024,'invalid LED color or UV');
  }
}
module.exports={effect,signature,abi,rule,settings,ruleFor,apply,verifyMaterial,verifyDraw};
