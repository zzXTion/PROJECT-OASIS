'use strict';
// A record identifies vehicle-wide paint and layer controls. A preset also
// binds a measured draw, four renderer passes and a safe normal sampling area.
// Only presets are eligible for transfer. The wider index is evidence only.
const db=require('./interior-library.json');
const catalogue=require('./cabin-recipes.json');
const assert=require('node:assert/strict');
const index=new Map(),bySelector=new Map(),observed=new Map();
const rowKey=(owner,selector)=>owner*256+selector;
assert(db.version===1&&db.game===catalogue.game,'Unsupported interior catalogue');
for(const [owner,s,r,bits] of db.rows)if(bits&1)observed.set(rowKey(owner,s),db.records[r]);
// Shared references keep their separate provenance. A compatible draw
// never changes an exterior definition's isInterior bit.
for(const [owner,s,r,bits] of db.aux){
  const row=catalogue.slots[s].recipes[r];
  assert([7,9,11].includes(s)&&row.interior===0);
  if(bits&1)observed.set(rowKey(owner,s),row.record);
}
for(const s of db.sets){
  assert(!index.has(s.key));
  const rec=catalogue.slots[s.selector].recipes[s.recipe];
  assert(observed.get(rowKey(s.owner,s.selector))===rec.record,'Mismatched interior record');
  index.set(s.key,s);
  if(!bySelector.has(s.selector))bySelector.set(s.selector,[]);
  bySelector.get(s.selector).push(s);
}
assert(index.has(db.calibration));
const stats=db.stats;
function evidence(selector){
  const shared=[7,9,11].includes(selector);
  return (shared?db.aux:db.rows).filter(r=>r[1]===selector).map(([owner,s,r,bits])=>({
    source:db.owners[owner],selector:s,interior:shared?0:1,record:shared?catalogue.slots[s].recipes[r].record:db.records[r],
    families:db.families.filter((_,i)=>bits&(1<<i))
  }));
}
// A guide can be used even when no complete renderer tuple is transferable.
// Keep observations from companion shader ABIs separate from opaque draws.
function guidance(selector,recipe=0){
  if(!Number.isSafeInteger(selector)||!Number.isSafeInteger(recipe))return null;
  const slot=catalogue.slots[selector],r=slot?.recipes[recipe];
  if(!r||selector===120)return null;
  const ids=[r.paint,r.layerPaint];
  const observed=(row)=>row?{usedCars:row.usedCars,draws:row.draws,patterns:row.patterns.map(p=>({
    colour:p.color,normal:p.normal,white:p.white,controls:p.controls.slice(),cars:p.cars,
    matching:p.sameControlNear01,split:p.sameControlNear01Flat0White8
  }))}:null;
  const reference=(bySelector.get(selector)||[]).filter(s=>s.recipe===recipe);
  return {selector,recipe,finish:slot.finish,record:r.record,interior:r.interior,
    surface:r.surface,colours:ids.map(id=>db.paints[id]?{id,rgb:db.paints[id],field12:db.field12[id]}:null),
    layers:[r.first,r.second].map(id=>db.layers[id]?{id,values:db.layers[id].slice()}:null),
    primary:observed(r),related:Object.fromEntries(Object.entries(catalogue.related).map(([key,v])=>
      [key,observed(v.slots[selector]?.recipes.find(x=>x.record===r.record))])),
    presets:reference.length,lampCompatible:selector===11&&recipe===db.lampCompatible};
}
function presets(selector){
  return (bySelector.get(selector)||[]).map(s=>s.key);
}
function resolve(key){
  const s=index.get(key);
  assert(s,'Unknown interior preset');
  const [high,first,low,base]=s.passes.map(([i,idx,witness,ctrl])=>({idx,witness,ctrl,rule:db.rules[i]}));
  const {record,paint,surface,layerPaint,first:a,second,interior}=catalogue.slots[s.selector].recipes[s.recipe];
  const rec={record,paint,surface,layerPaint,first:a,second,interior};
  const src={id:db.owners[s.owner],draw:high.witness,shader:high.idx,selector:s.selector,recipe:s.recipe,
    uv4Density:s.density,uv:{3:s.primary.map(x=>[x,x])},slots:high.rule.slots,record:rec};
  return {src,rec,rules:{hi:[high],mid:[first,low],base:[base]},patch:db.patches[s.patch],useLow:s.useLow};
}
const valid=(x,limit=1)=>Number.isFinite(x)&&x>=0&&x<=limit;
const distance=(x,min,max)=>x===undefined?0:Math.max(0,min-x,x-max);
const clamp=x=>Math.max(0,Math.min(1,x));
const float=new DataView(new ArrayBuffer(4));
function frequency(s){
  // Measured detail tiling word and authored secondary UV density. A weak
  // tie-breaker only, since a map may cover several distinct UV islands.
  float.setUint32(0,db.rules[s.passes[0][0]].uniforms[82],true);
  return s.density*float.getFloat32(0,true);
}
function rank(s,q,metal,rough){
  const slot=catalogue.slots[s.selector],r=slot.recipes[s.recipe];
  // These measured scalars are interval proxies, not a shader equation.
  // Skip implicit/default layers until both can be resolved unambiguously.
  const a=db.layers[r.first],b=db.layers[r.second];
  if(!a||!b||!db.paints[r.paint]||!db.paints[r.layerPaint])return null;
  const miss=(x,i)=>Math.max(distance(x,a[i],a[i+1]),distance(x,b[i],b[i+1]));
  // Selector 9 denotes a metal finish. Its two overlay rows can both
  // carry a zero pair, even for a bright metal. Do not interpret that
  // pair as an instruction to discard metallic surfaces.
  const dm=s.selector===9?0:s.selector===7?distance(metal,0,.5):miss(metal,0);
  // Shared carbon and metal records mix a glossy layer with a matte
  // backing. Compare their RMS distance as in the vehicle-wide chooser.
  const dr=s.selector===7||s.selector===9?
    Math.hypot(distance(rough,a[2],a[3]),distance(rough,b[2],b[3]))/Math.SQRT2:miss(rough,2);
  if(dm>.32||dr>.31||a[0]>.5||b[0]>.5)return null;
  const tone=key=>parseInt(db.paints[key].slice(1,3),16);
  const swatch=(tone(r.paint)+tone(r.layerPaint))/2;
  const brightness=q.rgb.reduce((x,y)=>x+y,0)/3;
  const dt=Math.abs(brightness-swatch)/255;
  const hz=frequency(s),delta=q.cyclesPerM>0&&hz>0?clamp(Math.abs(Math.log2(q.cyclesPerM/hz))/3):0;
  const support=Math.log1p(r.usedCars)/Math.log1p(slot.usedCars);
  const area=clamp(s.area/.1),space=clamp(db.patches[s.patch].side/160);
  const score=clamp(1-.44*dr-.65*dm-.14*dt-.05*delta-.08*(1-support)-.03*(1-area)-
    .025*(1-space)-.09*(1-s.coverage)-.12*(1-(q.confidence??1))-(s.useLow?.025:0));
  if(score<.55)return null;
  return {key:s.key,selector:s.selector,recipe:s.recipe,score:Math.round(score*10000)/10000,
    source:db.owners[s.owner],record:r.record,kind:slot.finish};
}
function match(q){
  const list=bySelector.get(q?.selector);
  if(!list||q.keepGraphic||q.missing?.length||q.recipe!==undefined&&(!Number.isSafeInteger(q.recipe)||q.recipe<0)||
    q.samples!==undefined&&(!Number.isSafeInteger(q.samples)||q.samples<1)||
    q.confidence!==undefined&&(!valid(q.confidence)||q.confidence<.55)||
    !['fine','plain','perforated','small-grain'].includes(q.detail??'plain')||
    !Array.isArray(q.rgb)||q.rgb.length!==3||![...q.rgb].every(v=>valid(v,255)))return null;
  if(q.contrast!==undefined&&(!valid(q.contrast,255)||q.contrast>23&&!q.dots))return null;
  const upper=Math.max(...q.rgb),lower=Math.min(...q.rgb);
  // Both paint controls in transferable sets are dark neutrals. Tinting the
  // shared vehicle row would recolour other parts. Keep bright, coloured and
  // authored details in the source atlas. Input RGB already includes tint.
  if(upper>137||upper-lower>Math.max(4,upper*.12))return null;
  if(q.metallic!==undefined&&!valid(q.metallic)||q.roughness!==undefined&&!valid(q.roughness))return null;
  const metal=q.metallicKnown===false?undefined:q.metallic;
  const rough=q.roughnessKnown===false?undefined:q.roughness;
  if([7,9,11].includes(q.selector)){
    // Both colour samplers on these direct passes are linear control
    // textures. A coloured weave, an engraved legend, or authored relief
    // needs the original atlas. Do not bake it into a flat tint.
    if(q.detail!=='plain'||metal===undefined||rough===undefined||
       q.normalRMS>.005||q.textureSD>2||q.contrast>3||q.range>15||
       q.roughnessSD>.04||q.metallicSD>.04)return null;
    if(q.selector===11&&(q.lampCompatible!==true||q.recipe!==db.lampCompatible||metal>.2))return null;
    if(q.selector===7&&(metal>.5||rough<.15))return null;
    if(q.selector===9&&(metal<.45||rough<.12||rough>.72))return null;
  }
  let best=null;
  for(const s of list){
    if(q.recipe!==undefined&&s.recipe!==q.recipe)continue;
    const hit=rank(s,q,metal,rough);
    if(!hit)continue;
    // Preserve the in-game reference whenever it satisfies all constraints.
    // Perforations and grain can keep their own normal maps at the next stage.
    if(s.key===db.calibration)return hit;
    if(!best||hit.score>best.score||hit.score===best.score&&hit.key<best.key)best=hit;
  }
  return best;
}
// Match a physical substrate without using the albedo texture as an
// eligibility test. This step cannot authorize a chart replacement. In
// particular, white MR padding and coated weave are observations of the
// artwork, not reliable metal or roughness samples for a stock material.
function substrate(b,e,selector,recipe){
  // Dark non-metallic grip surfaces may use the polymer backing. Slot 11
  // cannot be remapped because its record also operates reduced lamps.
  const polymer=b?.kind==='rubber'&&selector===43&&e?.metallicKnown&&e.metallic<.2&&
    e.roughnessKnown&&e.evidence?.risk!=='unverified-metal'&&e.rgb?.length===3&&Math.max(...e.rgb)<104;
  if(!b||b.supported===false||b.selector!==selector||b.confidence<.65||!valid(b.confidence)||!Number.isSafeInteger(recipe)||
     (!polymer&&b.kind!==catalogue.slots[selector]?.finish)||![7,9,40,43].includes(selector)||
     !e?.samples||!Array.isArray(e.rgb)||e.rgb.length!==3||!e.rgb.every(x=>valid(x,255)))return null;
  const woven=b.kind==='carbon'&&b.pattern?.kind==='weave'&&b.pattern.replaceable===true;
  if(selector===7&&!woven||selector===9&&e.kind!=='metal')return null;
  const unreliable=woven||e.evidence?.risk==='unverified-metal'||e.reason==='ambiguous-metal-swatch';
  const metal=unreliable||!e.metallicKnown?undefined:e.metallic;
  const rough=unreliable||!e.roughnessKnown?undefined:e.roughness;
  if(metal!==undefined&&!valid(metal)||rough!==undefined&&!valid(rough))return null;
  if(selector===9&&(!(metal>=.45)||!(rough>=.12&&rough<=.72)))return null;
  let best=null;
  for(const s of bySelector.get(selector)||[]){
    if(s.recipe!==recipe)continue;
    const hit=rank(s,{...e,confidence:b.confidence},metal,rough);
    if(!hit)continue;
    if(s.key===db.calibration)return hit;
    if(!best||hit.score>best.score||hit.score===best.score&&hit.key<best.key)best=hit;
  }
  return best;
}
// A deliberate stock choice authorizes replacing the source colour. Rank
// only complete presets compatible with the registered vehicle record.
function manual(selector,recipe,e){
  if(![7,9,40,43].includes(selector))return null;
  const candidates=(bySelector.get(selector)||[]).filter(s=>s.recipe===recipe);
  const rgb=e?.rgb?.length===3?e.rgb:[64,64,64];
  const ranked=candidates.map(s=>rank(s,{rgb,cyclesPerM:e?.cyclesPerM},undefined,undefined)).filter(Boolean);
  return ranked.find(s=>s.key===db.calibration)??
    ranked.sort((a,b)=>b.score-a.score||(a.key<b.key?-1:a.key>b.key?1:0))[0]??null;
}
module.exports={manual,stats,match,resolve,evidence,presets,guidance,substrate};
