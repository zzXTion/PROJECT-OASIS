'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const V=require('../native3/workshop.cjs');
const exposure=require('../native3/lamp-output.cjs');
const matcher=require('../native3/lamp-match.cjs'),{inputTypes}=require('../native3/lamps.cjs');
const {targets,defaults}=require('../native3/lamp-photometry.cjs');
const action=require('../native3/lamp-actions.json');
V.ui={esc:s=>String(s).replaceAll('<','&lt;')};V.native3engine=require('../native3/assemble.cjs');
V.i18n={locale:'en'};
require('../src/ui/10-lamp-match.js');
require('../src/ui/10-adaptive-lights.js');
const ui=V.ui.lampMatch;
test('stored switches survive per-light choices, validation and resetting',()=>{
 for(const diodes of ['off','auto'])for(const transfer of ['auto','off']){
  const options={mode:'auto',transfer,diodes};
  const pinned=ui.choice(options,'headlight_l','off');
  const after=ui.choice(pinned,'headlight_l',null);
  assert.deepEqual(after,options);
  matcher.validate(after,inputTypes);
  V.ui.adaptiveLights.validate({lampMatch:after});
  assert.equal(ui.layerMode(after,'auto','diodes').transfer,transfer);
  assert.equal(ui.layerMode(after,'off','transfer').diodes,diodes);
 }
 for(const k of ['diodes','transfer'])for(const v of [null,0,false,'on',{},['off']]){
   assert.throws(()=>matcher.validate({[k]:v},inputTypes));
   assert.throws(()=>V.ui.adaptiveLights.validate({lampMatch:{[k]:v}}));
 }
});
function fixture(slot){
 const name=targets[slot][0],id=Object.keys(action.profiles).find(k=>action.profiles[k].slot===slot&&parseInt(k,16)!==defaults[slot]);
 const layers={mode:'individual',effects:['cells','preset'],cells:[0,1].map(cell=>({cell,car:'geometry',score:86}))};
 const g={state:'auto',car:'assembly',layers};
 const ref={id,car:'optical',evidence:{method:'topology',score:83}};
 const lamps={points:{[name]:[[1,1,1],[1.1,1.1,1]]},parents:{[name]:'chassis'},optics:'native',sources:{[name]:'model'},
  opticalFaces:{[name]:{perCell:true,addresses:[{u:2048},{u:6144}]}},match:{groups:{[name]:g}},sharedHigh:slot==='sharedHeads',
  sharedBrake:slot==='sharedBrake',photometry:{[slot]:ref}};
 return {name,lamps,g,ref};
}
test('UI attributes the switch to the chosen optical donor, preserving distinct geometry',()=>{
 const {name,lamps,g,ref}=fixture('sharedHeads');
 const output=exposure.channel(lamps,name);
 assert.deepEqual(output.addresses,[2048,6144]);assert.equal(output.groups.length,1);
 for(const lang of ['zh','en']){
  V.i18n.locale=lang;
  const html=ui.layerReport(g.layers,{},g,output);
  for(const key of ['geometry','optical',ref.id,action.profiles[ref.id].preset,action.profiles[ref.id].high,'83%'])assert(html.includes(key));
  assert(!html.includes('assembly'));
  assert.match(html,lang==='en'?/one shared road beam/:/共用一束道路光/);
 }
 const row={profiles:[ref.id],projectors:1};
 assert.deepEqual(exposure.report(lamps,row).channels[name],output);
 assert.throws(()=>exposure.report(lamps,{profiles:[]}),/unregistered/);
 lamps.opticalFaces[name].addresses[1].u=2048;
 assert.throws(()=>exposure.report(lamps,row),/address/);
});
test('every optical slot reports native preset identifiers, never radiometric numbers',()=>{
 for(const slot of Object.keys(targets)){
  const {name,lamps}=fixture(slot);
  const fallback=exposure.channel({...lamps,photometry:{}},name).groups.find(g=>g.slot===slot);
  assert(fallback,slot);assert.equal(parseInt(fallback.id,16),defaults[slot]);
  assert.equal(fallback.method,'default');
  for(const [id,p] of Object.entries(action.profiles))if(p.slot===slot){
   const model={...lamps,photometry:{[slot]:{car:'source',id}}};
   const record=exposure.channel(model,name).groups.find(g=>g.slot===slot);
   for(const k of ['preset','high','secondary'])assert.equal(record[k],p[k]);
   assert.equal(record.method,'direct');assert(!('intensity' in record||'range' in record));
  }
 }
});
test('unregistered lamps have no measured point declaration',()=>{
 const {name,lamps}=fixture('heads');
 assert.equal(exposure.channel({...lamps,sources:{[name]:'estimated'}},name),undefined);
 assert.equal(exposure.channel({...lamps,points:{[name]:[]}},name),undefined);
 assert.equal(exposure.channel({...lamps,parents:{}},name),undefined);
});
