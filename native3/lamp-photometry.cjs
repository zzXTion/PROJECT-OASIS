'use strict';
// Presets are opaque references to native lighting. Intensity, radiometric
// units, halo radius, attenuation and throw are not encoded in the vehicle
// registration. Only the paired action and measured optical frame travel.
const assert=require('node:assert/strict');
const {cars,profiles}=require('./lamp-actions.json');
const sides=['l','r'],pair=(base,end='')=>sides.map(s=>base+'_'+s+end);
const low=pair('headlight'),high=pair('headlight_hi'),tail=pair('taillight'),brake=pair('brakelight');
const targets={heads:[...low,...high],sharedHeads:low,day:pair('drlight','f'),tail,
  frontTurn:pair('indicator','f'),rearTurn:pair('indicator','r'),reverse:pair('reversinglight'),brake,sharedBrake:tail};
const defaults={heads:0xd5f3c569,sharedHeads:0x4fcd970c,day:0xf7da74a0,tail:0x2e0e0ec9,
  frontTurn:0xae7de710,rearTurn:0x251c2940,brake:0x75a1f609,sharedBrake:0x2c8e4080,reverse:0x9b80dbf4};
const own=(obj,key)=>Object.hasOwn(obj??{},key);
const hex=x=>x.toString(16).padStart(8,'0');
const profile=n=>profiles[hex(n)];
const canonical=n=>defaults[profile(n)?.slot]??n;
function donor(r,name){
  if(!r||['manual','selected','off'].includes(r.state))return;
  if(['auto','partial'].includes(r.state)&&r.car)return r.car;
  // Cross-function cell matches can guide geometry but never lighting.
  const {layout,cells}=r.layers??{};
  if(layout?.source===name&&layout.car)return layout.car;
  if(cells?.length&&cells.every(c=>c.source===name&&c.car===cells[0].car))return cells[0].car;
}
function resolve(lamps,spec={}){
  const result={},groups=lamps.match?.groups;
  if(!groups||lamps.optics!=='native'||spec.lampMatch?.mode==='off'||spec.lampMatch?.layers==='off'||
    spec.lampStyle==='dots'||spec.lampOutput?.control==='single')return result;
  const extended=spec.lampMatch?.transfer!=='off';
  for(const [slot,names] of Object.entries(targets)){
    const head=slot==='heads'||slot==='sharedHeads',stop=slot==='brake'||slot==='sharedBrake';
    if(head&&(!!lamps.sharedHigh!==(slot==='sharedHeads')||spec.beamAim!==undefined||spec.beamCenters||
      lamps.beamCenters||spec.headlampCores!=null))continue;
    // The centre stop has no independent selector. Never silently change
    // its preset or remove its action for the sake of a side pair.
    if(stop&&(!!lamps.sharedBrake!==(slot==='sharedBrake')||lamps.centreStop||lamps.points.brakelight_m1?.length))continue;
    if(!names.every(k=>lamps.points[k]?.length&&lamps.parents?.[k]&&lamps.sources[k]==='model'))continue;
    const guards=slot==='sharedHeads'?high:slot==='sharedBrake'?brake:[];
    if([...names,...guards].some(k=>own(spec.lampMatch?.choices,k)||
      [spec.lamps,spec.lampSources,spec.lampAreas,spec.lampPaths,spec.extraJoints].some(s=>own(s,k))))continue;
    if(guards.some(k=>lamps.points[k]?.length||['manual','selected','off'].includes(groups[k]?.state)))continue;
    if(slot==='frontTurn'&&lamps.daytimeIndicators)continue;
    const accept=(src,id)=>profiles[id]?.slot===slot&&(!head||src.beamAim&&!src.pivot)&&
      (slot!=='day'||!lamps.daytimeIndicators||src.daytimeIndicators);
    const match=donor(groups[names[0]],names[0]);
    const src=own(cars,match)&&cars[match],direct=src?.profiles?.[slot];
    // A complete, compatible 1.2.1 selection remains authoritative unless
    // the GLB has separately verified optical rooms to match. If their
    // topology has no compatible donor, preserve that previous selection.
    const prior=direct&&accept(src,direct)&&names.every(k=>donor(groups[k],k)===match)?
      {car:match,id:direct}:undefined;
    let selected=prior;
    if(extended&&(!prior||names.some(k=>lamps.opticalFaces?.[k]?.perCell))&&
       ![...names,...guards].some(k=>require('./lamp-match.cjs').locked(spec,k))){
      // Validate native switches for the less certain alternate source.
      // Combined daytime-turn rows have no separate front-turn action.
      let turns;
      const compatible=(candidate,id)=>{
        if(!accept(candidate,id))return false;
        if(slot==='day'||slot==='frontTurn'||slot==='rearTurn'){
          turns??=require('./definitions-lights.cjs').turnModes(lamps);
          if(!sides.every(s=>turns[s]===candidate.turnMode))return false;
        }
        if(slot==='tail'&&candidate.sharedBrake!==!!lamps.sharedBrake)return false;
        return true;
      };
      selected=require('./lamp-transfer.cjs').search(lamps,slot,names,compatible)??prior;
    }
    if(!selected||selected.id===hex(defaults[slot]))continue;
    const {car,id,evidence}=selected,p=profiles[id];
    result[slot]={car,id,preset:p.preset,...(p.high?{high:p.high}:{}),...(p.secondary?{secondary:p.secondary}:{}),
      ...(evidence?{evidence}:{})};
  }
  return result;
}
function apply(lamps,spec={}){
  const hadHead=lamps.photometry?.heads||lamps.photometry?.sharedHeads;
  delete lamps.photometry;
  // Replaying a selection must not leave badges for a previous source.
  // Keep existing layers and the original group-level match untouched.
  for(const r of Object.values(lamps.match?.groups??{})){
    if(r.layers?.mode==='optics')delete r.layers;
    else if(r.layers?.effects?.includes('preset'))r.layers.effects=r.layers.effects.filter(k=>k!=='preset');
  }
  const chosen=resolve(lamps,spec);
  if(hadHead&&!chosen.heads&&!chosen.sharedHeads){
    const aim=require('./lamp-match.cjs').beamAim(lamps,spec);
    if(aim)lamps.beamAim=aim;else delete lamps.beamAim;
  }
  if(!Object.keys(chosen).length)return;
  lamps.photometry=chosen;
  // The actual head direction is already in the preset's local frame.
  // Applying the fitted optical angles again would rotate the beam twice.
  if(chosen.heads||chosen.sharedHeads)lamps.beamAim={pitch:0,yaw:0};
  for(const slot of Object.keys(chosen))for(const k of targets[slot]){
    const r=lamps.match.groups[k],container=r.layers??={mode:'optics',cells:[],effects:[]};
    const effects=container.effects??=[];
    if(!effects.includes('preset'))effects.push('preset');
  }
}
function verify(lamps,spec){
  const chosen=lamps?.photometry;
  if(chosen)assert(Object.keys(chosen).length,'empty optical selection');
  if(chosen)assert.deepEqual(chosen,resolve(lamps,spec),'inconsistent optical preset selection');
  const names=new Set(Object.keys(chosen??{}).flatMap(slot=>targets[slot]));
  for(const [name,r] of Object.entries(lamps.match?.groups??{})){
    const layer=r.layers,expected=names.has(name);
    assert.equal(!!layer?.effects?.includes('preset'),expected,'wrong optical selection '+name);
    if(layer?.mode==='optics')assert(expected&&!layer.cells.length&&layer.effects.length===1,'empty optical layer '+name);
  }
}
function formatsFor(formats,selected){
  const out={...formats};
  for(const id of selected){
    const p=profile(id);
    if(p?.frames&&id!==canonical(id))out[p.slot]=[formats[p.slot][0],parseInt(p.preset,16)];
  }
  return out;
}
module.exports={resolve,apply,verify,canonical,profile,formatsFor,targets,defaults};
