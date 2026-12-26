'use strict';
// Stock material slots belong to one car's high-detail drawable. Only
// profile numbers from this local catalogue may select an output rule.
const assert=require('node:assert/strict');
const {cars,bindings,profiles}=require('./lamp-glazing.json');
const base=require('./effects.json');
const {trim}=require('./effects-common.cjs').applyCommon(base);
const scalars=new Map();
for(let i=2;i<trim.keys.length;i+=2){
  const info=trim.keys[i+1],offset=info>>>8&4095;
  if((info&255)===3&&info>>>20===4&&!(offset%4))scalars.set(trim.keys[i],offset/4);
}
const rules=profiles.map(({sampler,values})=>{
  const words=Uint32Array.from(trim.uniforms),floats=new Float32Array(words.buffer);
  for(const [key,value] of Object.entries(values)){
    const i=scalars.get(Number(key));
    assert(i<words.length&&Number.isFinite(value)&&Math.fround(value)===value,'Invalid glazing scalar');
    floats[i]=value;
  }
  const slots=trim.slots.slice();
  for(const [i,name,token] of bindings[sampler]){
    assert(slots[i]&&base.trim.slots[i][0]!==trim.slots[i][0]&&/^[0-9a-f]{16}$/.test(name)&&
      Number.isInteger(token)&&token>=0&&token<=0xffffffff,'Invalid glazing sampler');
    slots[i]=[name,token];
  }
  return {keys:trim.keys,uniforms:Array.from(words),slots};
});
function available(car,index){
  return typeof car==='string'&&Object.hasOwn(cars,car)&&Number.isInteger(index)&&index>=0&&
    Object.hasOwn(cars[car],index)&&!!rules[cars[car][index]];
}
function rule(profile){
  assert(Number.isInteger(profile)&&rules[profile],'Invalid glazing profile');
  return rules[profile];
}
// A preview can open a loose model without report.json. Match a complete
// known profile outside the user tint, then let lens-shader verify all
// constants and bindings. Never relax the check to a range of values.
function identify(word){
  const profile=rules.findIndex(r=>r.uniforms.every((v,i)=>i>=12&&i<16||word(i)===v));
  return profile<0?undefined:profile;
}
// One GLB sheet may cover several switches. Allow only one material on
// that sheet. An unresolved tie between different profiles keeps GLB trim.
function choices(lamps){
  const result=new Map();
  if(lamps?.coverReport?.mode==='off')return result;
  for(const group of Object.values(lamps?.match?.groups??{})){
    const layers=group.layers,s=layers?.shell;
    if(!s||group.state==='manual'||group.state==='off'||!available(s.car,s.index)||
      !Array.isArray(s.coverIds)||!Number.isFinite(s.score)||s.score<=0||s.score>100)continue;
    const profile=cars[s.car][s.index];
    for(const id of s.coverIds){
      const old=result.get(id);
      if(!old||s.score>old.score)result.set(id,{profile,score:s.score,layers:new Set([layers])});
      else if(s.score===old.score){
        if(profile!==old.profile)old.profile=undefined;
        old.layers.add(layers);
      }
    }
  }
  return result;
}
function report(lamps,selected,write){
  const used=new Set();
  for(const cover of lamps?.sourceLenses??[]){
    if(cover.glazing===undefined)continue;
    const match=selected.get(cover.id);
    assert(match?.profile===cover.glazing,'Unmatched glazing profile');
    for(const layers of match.layers)used.add(layers);
  }
  for(const {layers} of Object.values(lamps?.match?.groups??{})){
    if(!layers)continue;
    const applied=used.has(layers),marked=!!layers.effects?.includes('glazing');
    if(!write)assert(applied===marked,'Inconsistent glazing report');
    else if(applied&&!marked)(layers.effects??=[]).push('glazing');
    else if(!applied&&marked)layers.effects=layers.effects.filter(e=>e!=='glazing');
  }
}
module.exports={available,rule,identify,choices,report};
