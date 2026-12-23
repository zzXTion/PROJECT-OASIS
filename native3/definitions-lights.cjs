'use strict';
// Vehicle light registration for 1.0.2.1. A station in the streaming
// catalogue is only a texture address. The chassis also needs an actual
// control set (shared definitions, action combinations, and switches),
// and the specification carries world-space sources for the distant LOD.
// Only shared IDs go into the generator. No samples or game files are read.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),L=require('./lamps.cjs'),P=require('./plates.cjs');
const {u,q,array,floats,hex}=require('./definitions-prd.cjs');
const REG='da592d57',FAR='689f5ca3',HASH='0000004a';
const PROFILES={
  heads:0xd5f3c569,frontTurn:0xae7de710,rearTurn:0x251c2940,tail:0x2e0e0ec9,
  brake:0x75a1f609,sharedBrake:0x2c8e4080,reverse:0x9b80dbf4,plate:0xf7ba7320,combined:0x09e9d67c
};
const MIX=[0xcd04e3e6,0xd597f29d];
const projection=[0x2c9f9d6292f4c1acn,0x8857e9a0],tail=[0x4a467c56b1cfc52bn,0x31491b42],
  combined=[0xbcff8442b5719b70n,0x81cd25a3],plate=[0x7b5e14be7f549727n,0xf5bf305b];
const key=id=>parseInt(V.vise.metaKey(id+'_lights'),16);
const mean=points=>[0,1,2].map(i=>points.reduce((s,p)=>s+p[i],0)/points.length);
const vec=(v,i)=>v.slice(i,i+3);
const dot=(x,y)=>x.reduce((s,v,i)=>s+v*y[i],0);
const unit=v=>Math.abs(dot(v,v)-1)<.0001;
const frame=v=>[...v,v[0]].map(x=>x===0?0:Math.fround(x));
const cache=(format,position,forward,up)=>({format,pose:[...frame(position),...frame(forward),...frame(up)]});
const active=(points,tag)=>points[tag]?.length>0;
function controls(selected){
  const has=name=>selected.includes(PROFILES[name]);
  const switches=[];
  // Native action lists address both sides. Disable a station by removing
  // its skeleton leaf and catalogue entry, not by inventing a one-sided ID.
  if(has('heads')||has('tail')||has('plate'))switches.push(0xe181fe9b);
  if(has('heads'))switches.push(0x128a4bda);
  if(has('frontTurn')||has('rearTurn'))switches.push(0x5923cf00,0xe2a609c8);
  if(has('brake')||has('tail'))switches.push(0xc1bdcf61);
  if(has('reverse'))switches.push(0x1aac4206);
  switches.push(0x070ce552,0x3838f077);
  if(has('heads')||has('tail')||has('plate'))switches.push(0xe6e3b7e7);
  switches.push(0x0b745b2d,0x9479d7a1);
  return {selected,mix:has('tail')?MIX:[],switches};
}
function plan(lamps,plates){
  if(!lamps)return null;
  const {points,beamAim}=lamps;
  L.validate(points);
  const on=tag=>active(points,tag),pair=prefix=>on(prefix+'l')||on(prefix+'r');
  const rear=plates?.rear?.mode==='game'?plates.rear:null;
  const flags={heads:pair('headlight_')||pair('headlight_hi_'),frontTurn:on('indicator_lf')||on('indicator_rf'),
    rearTurn:on('indicator_lr')||on('indicator_rr'),tail:pair('taillight_'),brake:pair('brakelight_'),
    sharedBrake:lamps.sharedBrake===true,reverse:pair('reversinglight_'),plate:!!rear,combined:pair('taillight_')};
  // The native brake action can target either pair of joints. Writing both
  // profiles would activate a second emitter on the same strip.
  assert(!flags.sharedBrake||flags.tail&&!flags.brake,'invalid shared brake targets');
  const selected=Object.keys(PROFILES).filter(k=>flags[k]).map(k=>PROFILES[k]);
  if(!selected.length)return null;
  const sources=[];
  // All 18 sampled cars using this headlight profile cache the low pair
  // only. High beams, brake, reverse and signals are switched at runtime.
  for(const side of ['l','r']){
    const name='headlight_'+side;
    if(!on(name))continue;
    const d=L.direction(beamAim,side),h=Math.hypot(d[0],d[1]);
    sources.push(cache(projection,mean(points[name]),d,[-d[0]*d[2]/h,-d[1]*d[2]/h,h]));
  }
  for(const format of [tail,combined])for(const side of ['l','r']){
    const name='taillight_'+side;
    if(on(name))sources.push(cache(format,mean(points[name]),[0,-1,0],[0,0,1]));
  }
  if(rear){
    const m=P.frame('rear',rear);
    const point=V.compiler.hinges.math.apply([0,.002,.083],m);
    sources.push(cache(plate,point,vec(m,8).map(v=>-v),vec(m,0)));
  }
  return {...controls(selected),sources};
}
function write(d,id,reg,part,spec,light,hashLists){
  if(!light)return;
  const link=key(id);
  assert(link&&link!==0xffffffff,'invalid light registration key');
  u(reg,8,link);
  hashLists.push([part,48,[link]],[reg,16,light.selected]);
  if(light.mix.length)hashLists.push([reg,32,light.mix]);
  hashLists.push([reg,48,light.switches]);
  const count=light.sources.length;
  if(!count)return;
  const pool=d.add(FAR,count*64);
  array(spec,192,count,pool.slot);
  for(const [j,{format:[kind,preset],pose}] of light.sources.entries()){
    const p=j*64;
    floats(pool.b,p,pose);q(pool.b,p+48,kind);u(pool.b,p+56,preset);
  }
}
function decode(m,id,part,spec,context){
  const reg=m.byTag[REG],count=spec.readUInt32LE(192);
  const expected=context?.lamps?plan(context.lamps,context.plates):null;
  if(!reg){
    assert(!count&&!m.byTag[FAR]&&!part.readUInt32LE(48),'missing light control set');
    assert(!context?.requireLights||!expected,'缺少原生灯组，请重新生成车辆。');
    return null;
  }
  const list=(b,at)=>{
    const values=m.list(b,at,false,HASH);
    return Array.from({length:values.length/4},(_,j)=>values.readUInt32LE(4*j));
  };
  assert(reg.length===80&&reg.readUInt32LE(8)===key(id),'wrong light key');
  assert.deepEqual(list(part,48),[key(id)],'light controls not linked to chassis');
  const selected=list(reg,16);
  assert(selected.length>0&&selected.includes(PROFILES.tail)===selected.includes(PROFILES.combined),
    'missing tail light combination');
  assert.deepEqual(selected,Object.values(PROFILES).filter(k=>selected.includes(k)),'unsupported light profile');
  assert(!selected.includes(PROFILES.sharedBrake)||selected.includes(PROFILES.tail)&&!selected.includes(PROFILES.brake),
    'invalid shared brake profile');
  const result={...controls(selected),sources:[]};
  assert.deepEqual(list(reg,32),result.mix,'wrong light combination');
  assert.deepEqual(list(reg,48),result.switches,'wrong light action list');
  assert(count<=7&&(m.byTag[FAR]?.length??0)===count*64,'invalid light source count');
  const row=m.list(spec,192,false,FAR);
  for(let i=0;i<count;i++){
    const p=64*i,pose=Array.from({length:12},(_,j)=>row.readFloatLE(p+j*4));
    const format=[projection,tail,combined,plate].find(([kind,preset])=>
      kind===row.readBigUInt64LE(p+48)&&preset===row.readUInt32LE(p+56));
    const d=vec(pose,4),up=vec(pose,8);
    assert(format&&row.readUInt32LE(p+60)===0,'wrong light source preset');
    assert(pose.every(x=>Number.isFinite(x)&&Math.abs(x)<4.2)&&[0,4,8].every(j=>pose[j]===pose[j+3])&&
      unit(d)&&unit(up)&&Math.abs(dot(d,up))<.0001,'invalid light source frame');
    result.sources.push({format,pose});
  }
  const number=kind=>result.sources.filter(s=>s.format===kind).length;
  const heads=number(projection),tails=number(tail);
  assert(heads<=2&&(!heads||selected.includes(PROFILES.heads))&&
    tails===number(combined)&&tails<=2&&!!tails===selected.includes(PROFILES.tail)&&
    number(plate)===Number(selected.includes(PROFILES.plate)),'light profiles disagree with cached sources');
  if(context?.lamps)assert.deepEqual(result,expected,'灯光动作或出光位置与车辆设置不一致。');
  return result;
}
function report(light){
  return {groups:light.selected.length,profiles:light.selected.map(hex),switches:light.switches.length,
    combinations:light.mix.length,sources:light.sources.length,
    projectors:light.sources.filter(x=>x.format===projection).length,
    plateLights:light.sources.filter(x=>x.format===plate).length};
}
module.exports={REG,FAR,plan,write,decode,report};
