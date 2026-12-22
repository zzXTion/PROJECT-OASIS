'use strict';
const assert=require('node:assert/strict');
const {vise}=require('./workshop.cjs');
const {array,u,f,hex}=require('./definitions-prd.cjs');
const chassisSlot=parseInt(vise.metaKey('chassis'),16);
// Public 1.0.2.1 parts, resolved by the game's shared catalogue. All 161
// sampled variants with this tyre also selected both swaps. This pair
// occurred in 92, with multiple different rims. No rim goes in this set.
const tyres=[
  {field:'wall',slot:0x17937b6a,part:0xedc18756},
  {field:'tread',slot:0x892f1b11,part:0xbe61967d},
  {field:'part',slot:0x85be39be,part:0xe00aa295}
];
// The public 6671c8a4 spec already includes the b938651c plate set.
// Both of these parts target plate_r with alternate plate_f mounts.
// 320 stock variants select this pair. Their optional front selector
// sets 2aef799d, which activates both front mount rules in the set.
const plates=[
  {slot:0xa239ac32,part:0xf6f10845},
  {slot:0xe6190438,part:0x00d34c67},
  {field:'frontSelector',slot:parseInt(vise.metaKey('plate_front'),16),part:0xcca66195}
];
// The 0f5295ed induction group carries separate turbo and supercharger
// branches. The engine's boost slot is unrelated to this selection.
const inductionSlot=parseInt(vise.metaKey('induction'),16);
const turbos=[0xe80a248a,0xd8008477,0x03b0dbd7];
// Each effect is a shared part in group 3470da47, reached via the common
// 6671c8a4 spec. It has no mesh, so no external tailpipe covers the GLB.
const effectSlot=parseInt(vise.metaKey('exhaust_vfx'),16);
// PRD colour 0x15 is RGBA in memory (little-endian AABBGGRR).
const effects={sport:0x754630e6,blue:0x5760579b,red:0x8c94ad51,white:0xd680efa0};
function selections(chassis,nativeTires,plateType,turbo,exhaustEffect){
  assert(typeof nativeTires==='boolean','nativeTires must be boolean');
  assert(Number.isInteger(plateType)&&plateType>=0&&plateType<=3,'invalid plate type');
  assert(Number.isInteger(turbo)&&turbo>=0&&turbo<=turbos.length,'invalid turbo level');
  const list=[{slot:chassisSlot,part:chassis}];
  if(nativeTires)list.push(...tyres);
  // 0 = both, 1 = front, 2 = rear. The emitted sockets and plateType
  // decide which ends can host these shared parts.
  if(plateType!==3)list.push(...plates.slice(0,plateType===2?2:3));
  if(turbo)list.push({slot:inductionSlot,part:turbos[turbo-1]});
  if(exhaustEffect!=='default'){
    assert(typeof exhaustEffect==='string'&&Object.hasOwn(effects,exhaustEffect),'unknown exhaust flame effect');
    list.push({slot:effectSlot,part:effects[exhaustEffect]});
  }
  assert(!list.slice(1).some(item=>item.part===chassis),'private chassis conflicts with factory part');
  return list;
}
// Keep the per-slot selection deck and factory variant in agreement. Each
// slot has exactly one choice at weight 100, selected by local index zero.
function writePreset(d,preset,chassis,nativeTires,plateType=3,turbo=0,exhaustEffect='default'){
  const selected=selections(chassis,nativeTires,plateType,turbo,exhaustEffect),n=selected.length;
  const weights=d.add('6442e507',8*n),pick=d.add(0x11,n),deck=d.add('b4e27fcc',16*n),pool=d.add('3aace08d',64*n);
  for(const [i,{part,slot}] of selected.entries()){
    u(weights.b,8*i,part);f(weights.b,8*i+4,100);
    array(deck.b,16*i,1,pick.slot+i*0x100000);
    u(pool.b,64*i,slot);
    array(pool.b,64*i+8,1,weights.slot+8*i*0x100000);
    array(pool.b,64*i+24,1,deck.slot+16*i*0x100000);
  }
  array(preset,48,n,pool.slot);
  return selected.map(s=>s.part);
}
function readPreset(m,preset,variant,chassis,plateType=3){
  const pool=m.list(preset,48,false,'3aace08d'),ids=m.list(variant,32,false,'0000004a');
  // A GLB wheel plus three plate choices and a native wheel without
  // plates both have four entries. Identify the slot, not the length.
  const nativeTires=pool.length>=128&&pool.readUInt32LE(64)===tyres[0].slot;
  const n=1+(nativeTires?tyres.length:0);
  // Legacy 0.13.2 and older dictionaries have no plate choices even
  // when their type denotes a rear plate. Preserve them byte for byte.
  const gamePlates=pool.length>64*n&&pool.readUInt32LE(64*n)===plates[0].slot;
  assert(pool.length===ids.length*16&&ids.length>=4,'invalid factory selection');
  let end=ids.length/4;
  const hasEffect=pool.readUInt32LE(64*(end-1))===effectSlot;
  const exhaustEffect=hasEffect?Object.keys(effects).find(k=>effects[k]===ids.readUInt32LE(4*(end-1))):'default';
  assert(exhaustEffect,'unknown exhaust flame effect');
  if(hasEffect)end--;
  const induction=end>0&&pool.readUInt32LE(64*(end-1))===inductionSlot;
  const turbo=induction?turbos.indexOf(ids.readUInt32LE(4*(end-1)))+1:0;
  assert(!induction||turbo,'unknown induction part');
  const selected=selections(chassis,nativeTires,gamePlates?plateType:3,turbo,exhaustEffect);
  assert(ids.length===selected.length*4,'invalid factory selection');
  const tyre={},plateParts={};
  for(const [i,{part,slot,field}] of selected.entries()){
    assert.equal(pool.readUInt32LE(64*i),slot,'wrong factory slot');
    const weights=m.list(pool,64*i+8,false,'6442e507'),deck=m.list(pool,64*i+24,false,'b4e27fcc');
    assert(weights.length===8&&deck.length===16,'unexpected factory choices');
    const choice=m.list(deck,0,false,'00000011');
    assert(choice.length===1&&choice[0]===0,'invalid factory selection index');
    assert.equal(weights.readFloatLE(4),100);
    assert.equal(weights.readUInt32LE(0),part,'wrong factory part');
    const actual=ids.readUInt32LE(i*4);
    assert.equal(actual,part,'wrong variant part');
    if(i>=n&&slot!==inductionSlot&&slot!==effectSlot)plateParts[field??hex(slot)]=hex(actual);
    else if(field)tyre[field]=hex(actual);
  }
  return {...(nativeTires?{nativeTires,tyre}:{}),...(gamePlates?{gamePlates,plateParts}:{}),
    ...(turbo?{turbo,turboPart:hex(turbos[turbo-1])}:{}),
    ...(hasEffect?{exhaustEffect,exhaustPart:hex(effects[exhaustEffect])}:{})};
}
module.exports={writePreset,readPreset};
