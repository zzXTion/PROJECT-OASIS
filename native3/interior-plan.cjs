'use strict';
// Measure while GLB channels and per-corner UVs still refer to the source.
// Do not keep the model, decoded image data or raw vertices in the build report.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
async function capture(a,panels,images,model,overrides){
  if(!a?.cabinParts?.length)return;
  const owners=new Map(panels.map(p=>[p.id,p])),audit={};
  const requests=panels.filter(p=>p.cabinFinish).flatMap(p=>[p.textures?.mr,p.textures?.normal])
    .filter(m=>m?.uv&&!images.has(m.imageIndex));
  const maps=requests.length&&model?.document?await require('./colour-input.cjs').loadImages(model,requests,audit,
    new Set(requests.map(t=>t.imageIndex))):new Map();
  for(const [k,img] of audit.cabinSources??[])maps.set(k,img);
  for(const [k,img] of images)maps.set(k,img);
  const study=a.cabinMaterialStudy,rows=study.samples;
  const faces=a.cabinParts.reduce((sum,r)=>sum+owners.get(r.id).indices.length/3,0);
  const limit=faces>2000000?3:faces>1000000?9:faces>500000?21:39;
  const census=require('./substrate-palette.cjs').census(panels);
  const choices={requests:require('./interior-choices.cjs').index(overrides),list:[]};
  a.interiorFeatures=a.cabinParts.map((p,i)=>{
    assert.equal(rows[i].id,p.id);
    return require('./interior-routing.cjs').route(owners.get(p.id),p,rows[i],maps,model,limit,census,choices);
  });
  a.cabinChoices=choices.list;
  study.mixed=a.cabinParts.filter(p=>p.regions).length;
  study.refined=rows.filter(r=>r.original!==r.selector).length;
  a.cabinFinishes=[...new Set(a.cabinParts.flatMap(p=>p.regions?.map(r=>r.selector)??[p.selector]))].sort((a,b)=>a-b);
}
const displayKey='@display';
const choices=new WeakMap();
function assignments(a,version){
  const library=require('./interior-library.cjs');
  const protective=new Set((a.interiorDetail?.parts||[]).filter(r=>r.kind!=='perforated'&&
     !(version>=2&&r.kind==='cutout')).map(p=>p.id));
  const slots=new Map(a.cabinNative.profiles.map(r=>[r.selector,r]));
  function legacy(id,row){
    const {selector,evidence:e}=row,profile=slots.get(selector);
    const fallback=reason=>({id,selector,path:'atlas',reason});
    if(row.skip||!e||!profile||e.keepGraphic||protective.has(id))
      return fallback(row.skip||'authored-detail');
    // A selector is shared by every mesh using the same vehicle colour row.
    const hit=(version>=2||selector===40||selector===43)&&library.match({...e,selector,recipe:profile.recipe});
    if(!hit||hit.selector!==selector||hit.recipe!==profile.recipe)return fallback('no-compatible-record');
    const ref=library.resolve(hit.key);
    assert(ref.rec.record===require('./cabin-recipes.json').slots[selector].recipes[profile.recipe].record);
    const normal=['perforated','small-grain'].includes(e.detail)&&a.cabinNormals?.decisions?.[id]==='baked'&&
      ref.rules.hi[0].rule.slots[0]?.[0]==='791610a0630895eb'&&ref.rules.hi[0].rule.slots[8]?.[0]==='e2a94fec5fcbceb5';
    return {id,selector,path:normal?'stock-normal':'stock',material:hit.key,detail:e.detail||'plain',
      score:hit.score,source:ref.src.id,draw:ref.src.draw};
  }
  function assign(id,z){
    const previous=legacy(id,z);
    return version<3?previous:require('./interior-layers.cjs').assign(a,id,z,slots.get(z.selector),protective.has(id),previous);
  }
  return a.interiorFeatures.map(row=>{
    const {id,selector,zones}=row;
    if(version===1||!zones||zones.length===1)return assign(id,version===3&&zones?zones[0]:row);
    const decisions=zones.map(z=>assign(id,z));
    const first=decisions[0],one=decisions.every(d=>d.path===first.path&&d.material===first.material&&d.selector===first.selector);
    return {...(one?first:{id,selector,path:'mixed'}),zones:decisions};
  });
}
// A colour record can be used with the authored chart even when there is
// no transferable four-pass donor. Report the two kinds of support separately.
function catalogue(a){
  const lib=require('./interior-library.cjs');
  const all=a.interiorFeatures.flatMap(r=>r.zones??[r]);
  return a.cabinNative.profiles.map(p=>{
    const g=lib.guidance(p.selector,p.recipe);
    assert(g&&g.surface===p.surface,'missing native surface evidence');
    const regions=all.filter(z=>z.selector===p.selector);
    const risks=regions.filter(z=>z.evidence?.evidence?.risk);
    return {selector:p.selector,recipe:p.recipe,interior:g.interior,draws:g.primary.draws,
      compatible:g.presets,regions:regions.length,guarded:risks.length};
  });
}
function prepare(a){
  if(!a?.interiorFeatures||a.cabinNative?.group!=='auto')return;
  const version=a.interiorFeatures.some(r=>r.zones?.some(z=>z.base))?3:2;
  a.interior={version,catalogue:catalogue(a),parts:assignments(a,version),tiers:{},runtimeVerified:false};
}
const owner=(id,zone)=>zone==null?id:id+'\u0000'+zone;
function keys(a,level){
  if(!a?.interior)return new Map();
  if(!choices.has(a))choices.set(a,{});
  const cache=choices.get(a);
  if(cache[level])return cache[level];
  const screens=new Set(require('./interior-display.cjs').plan(a,level));
  const panes=new Set(a.interiorPanes?.parts.map(r=>r.id));
  const map=new Map();
  function bind(p,k){
    if(p.material)map.set(k,(p.path==='stock-normal'&&level!=='base'?'r:':'s:')+p.material);
  }
  for(const p of a.interior.parts){
    if(screens.has(p.id)&&p.selector===57)map.set(p.id,displayKey);
    else if(panes.has(p.id)&&p.selector===43&&!p.zones&&p.path==='atlas')map.set(p.id,require('./interior-pane.cjs').key(p.id));
    else if(p.zones)p.zones.forEach((z,i)=>bind(z,owner(p.id,i)));
    else bind(p,p.id);
  }
  return cache[level]=map;
}
function validate(summary){
  const a=summary.appearance;
  require('./interior-pane.cjs').validate(a);
  if(!['1.1.0','1.1.1','1.2.5'].includes(summary.tool)||a?.cabinNative?.group!=='auto'){
    assert(!a?.interior,'Unexpected native interior');return;
  }
  assert([1,2,3].includes(a.interior?.version)&&a.interior.runtimeVerified===false&&Array.isArray(a.interiorFeatures));
  const version=a.interior.version;
  assert.deepEqual(a.interiorFeatures.map(p=>[p.id,p.selector]),a.cabinParts.map(p=>[p.id,p.selector]));
  if(version>=2){
    const owners=a.cabinOwnership??[],ids=new Set(a.cabinParts.map(p=>p.id));
    assert(Array.isArray(owners)&&owners.every(p=>ids.delete(p.id)&&
      ['seat-group','seat-zone','cockpit-zone','door-lining','cabin-group','cabin-shell'].includes(p.reason)&&
      Number.isFinite(p.confidence)&&p.confidence>=.9&&p.confidence<=1),'invalid interior owner');
    a.interiorFeatures.forEach((r,i)=>require('./interior-routing.cjs').validate(r,a.cabinParts[i],version));
    assert.deepEqual(a.interior.catalogue,catalogue(a),'interior catalogue mismatch');
  }
  else assert(a.interiorFeatures.every(r=>!r.zones),'legacy plan contains region evidence');
  assert.deepEqual(a.interior.parts,assignments(a,version),'Interior material evidence mismatch');
  assert.deepEqual(Object.keys(a.interior.tiers).sort(),['base','hi','mid']);
  for(const level of ['base','mid','hi']){
    const {passes,disabled}=a.interior.tiers[level];
    assert(Array.isArray(passes)&&passes.length<=32&&typeof disabled==='boolean');
    const allowed=new Set(keys(a,level).values());
    assert.deepEqual(passes,[...new Set(passes)].sort());
    assert(passes.every(k=>allowed.has(k))&&(!disabled||passes.every(k=>k===displayKey)));
  }
}
function select(a,level,sections){
  if(!a?.interior)return sections;
  sections=require('./interior-choices.cjs').paint(a,sections);
  const map=keys(a,level),used=new Set();
  let atlas=0;
  const tagged=sections.map(p=>{
    if(!p.badgeUV)return p;
    const key=p.cabinFinish&&map.get(owner(p.id,p.cabinZone));
    if(!key){atlas++;return p}
    used.add(key);return {...p,interiorKey:key};
  });
  // A package needs at least one conventional atlas owner. Never discard the
  // last protected chart or overflow the drawable by splitting mixed groups.
  const {drawCount}=require('./drawing.cjs');
  const disabled=!atlas||used.size>32||drawCount(tagged)>1024;
  const passes=[...used].filter(k=>!disabled||k===displayKey).sort();
  a.interior.tiers[level]={passes,disabled};
  if(!disabled)return tagged;
  // A screen's linear RGB rectangle may never feed an ordinary normal sampler.
  const retained=tagged.map((p,i)=>p.interiorKey===displayKey?p:sections[i]);
  assert(!passes.length||retained.some(p=>p.badgeUV&&!p.interiorKey),'该精度层只剩显示屏，缺少基础材质，请保留其他内饰面。');
  return retained;
}
const passes=(a,level)=>a?.interior?.tiers[level]?.passes||[];
const extra=(a,level)=>passes(a,level).length*(level==='mid'?2:1);
const reference=key=>require('./interior-library.cjs').resolve(key.slice(2));
module.exports={capture,prepare,select,validate,keys,passes,extra,reference,displayKey,owner};
