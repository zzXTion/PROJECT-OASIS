'use strict';
// Work in source space. A face label is local to one primitive and survives
// masking/reduction. Resolve it to a real vehicle selector only at draw split.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const R=require('./interior-regions.cjs');
const {measure}=require('./cabin-sample.cjs');
const allowed=new Set([7,9,40,43,54,57]);
const classes=new Set(['wood','lacquer','carbon','metal','leather','plastic','fabric','suede','rubber','graphic','display','unknown']);
const logical={wood:43,lacquer:43,carbon:7,metal:9,leather:40,plastic:43,fabric:54,suede:54,rubber:11,display:57};
const unit=x=>Number.isFinite(x)&&x>=0&&x<=1;
function decision(e,prior,protectedFace){
  const ambiguous=e.evidence?.risk==='unverified-metal'||e.reason==='ambiguous-metal-swatch';
  if(ambiguous&&(prior===7||prior===9))return 43;
  if(protectedFace||e.confidence<.55||e.kind==='unknown'||e.kind==='graphic')return prior;
  // 57 is a whole display with dedicated emission UVs. Never turn a region
  // of ordinary trim into a lamp or a screen based on its colour.
  if(e.kind==='display')return prior;
  // 11 shares a vehicle-wide definition with lamps. Do not replace it
  // with a rubber palette on a moving car. Retain rubber's source relief.
  if(e.kind==='rubber')return 43;
  return logical[e.kind]??prior;
}
// Physical appearance and the need to preserve a chart are independent.
// Allow a connected printed patch to inherit the seat/webbing surface, never
// let a guessed material turn a transparent section into an opaque one.
const flexible=new Set(['contrast','vertex-color']);
function substrateSelector(z){
  if(z.manual)return z.manual.selector;
  const b=z.base,legacy=decision(z.evidence,z.prior,z.protected);
  if(!b||b.kind==='unknown'||b.source==='prior'||b.confidence<.65||z.alpha!=='opaque'||
    z.protected&&!flexible.has(z.skip)||z.prior===57||z.evidence.kind==='display')return legacy;
  if(b.kind==='metal'&&z.evidence.evidence?.risk==='unverified-metal')return 43;
  return b.selector;
}
function route(p,row,sample,images,model,limit,census,choices){
  const original=row.selector;
  const mat=model?.document?.materials?.[p.materialIndex]??{};
  const fixed=sample?.decision==='manual'||p.cabinEdit?.color||p.cabinEdit?.cabinFinish&&p.cabinEdit.cabinFinish!=='auto';
  const trim=p.role!=='内饰'&&!p.cabinOwnership;
  const lock=trim?'trim':fixed?'manual':!sample?.available?'unavailable':
    (p.cabinGraphic||original===57||p.interiorDetail&&p.interiorDetail!=='cutout')?'artwork':null;
  if(lock){
    // Locked displays, overlays and hand edits can still be inspected.
    const evidence=sample?.available?require('./interior-classify.cjs').classify(p,images,model):null;
    return {id:p.id,selector:original,skip:lock,...(evidence?{evidence}:{})};
  }
  const {groups,faceGroups,coverage,islands}=R.partition(p,images,model);
  if(!groups.length)return {id:p.id,selector:original,skip:'empty'};
  const {classify}=require('./interior-classify.cjs');
  const zones=groups.map(g=>{
    const part=R.view(p,g);
    const prior=g.selector||original;
    part.cabinFinish=V.cabin.fromSelector(prior);
    if(p.cabinOwnership)part.role='内饰';
    const e=classify(part,images,model,g);
    const raw=require('./substrate.cjs').infer(part,e,prior,{model,zone:g,images,partRole:p.cabinOwnership?.reason});
    const base=require('./substrate-palette.cjs').palette(part,e,g,raw,census);
    const protect=g.protected||g.alpha!=='opaque';
    const selector=decision(e,prior,protect);
    const skip=protect?g.reason:e.kind==='unknown'?'uncertain':e.keepGraphic||e.protected?'authored-detail':
      e.kind==='rubber'?'shared-lamp-slot':
      e.kind==='graphic'||e.kind==='display'?'graphic':
      e.kind==='carbon'&&(e.evidence?.weave?.periodic||e.evidence?.weave?.twill||e.textureSD>2||e.normalRMS>.005)?'authored-weave':null;
    const normal=images.get(p.textures?.normal?.imageIndex);
    if(normal&&!skip&&['perforated','small-grain'].includes(e.detail))p.interiorGrain=[normal.width,normal.height];
    return {base,selector,prior,texelSpan:g.texelSpan,alpha:g.alpha,protected:protect,faces:g.faces.length,area:g.area,
      coverage:g.coverage,islands:g.islands,...(skip?{skip}:{}),evidence:e};
  });
  const resolved=require('./substrate-smoothing.cjs').smooth(p,faceGroups,zones);
  for(const [i,z] of zones.entries()){
    z.base=resolved[i];
    z.selector=substrateSelector(z);
    if(choices)require('./interior-choices.cjs').review(choices.requests,choices.list,p,z,i,groups[i].faces);
  }
  require('./cabin-normal-density.cjs').capture(p,zones,images);
  // Aggregate only the visible contribution of each final finish. A labelled
  // substrate can acquire per-face samples for the first time here.
  const selectors=[...new Set(zones.map(z=>z.selector))].sort((x,y)=>x-y);
  const bySelector=new Map(selectors.map(selector=>[selector,{selector,faces:0,area:0,roughness:0,metallic:0}]));
  for(const z of zones)bySelector.get(z.selector).faces+=z.faces;
  if(selectors.length>1){
    const current=measure(p,mat,images,(i,r,m,f0,coat,coatR,tr,sheen,opacity,w)=>{
      const a=bySelector.get(zones[faceGroups[i]].selector);
      a.area+=w;a.roughness+=w*r;a.metallic+=w*m;
    },limit);
    if(!current.available)return {id:p.id,selector:original,skip:'measurement-mismatch'};
    // Keep area, opacity, MR statistics and zones on exactly the same
    // quadrature points, including parts first read with the 3-point pass.
    Object.assign(sample,current);
    sample.regionSamples=[...bySelector.values()].filter(x=>x.area>0).map(x=>({
      selector:x.selector,area:x.area,roughness:Math.min(1,x.roughness/x.area),metallic:Math.min(1,x.metallic/x.area)}));
    row.regions=[...bySelector.values()].map(({selector,faces})=>({selector,faces}));
    row.selector=sample.regionSamples.slice().sort((x,y)=>y.area-x.area||x.selector-y.selector)[0].selector;
  }else{
    row.selector=selectors[0];delete row.regions;delete sample.regionSamples;
  }
  p.cabinFinish=V.cabin.fromSelector(row.selector);
  sample.selector=row.selector;
  const out={id:p.id,selector:row.selector,coverage,islands,zones};
  if(zones.length===1){
    delete p.cabinFaceSelectors;
    out.evidence=zones[0].evidence;
    if(zones[0].skip)out.skip=zones[0].skip;
  }else{
    p.cabinZoneSelectors=zones.map(z=>z.selector);
    p.cabinFaceSelectors=Uint8Array.from(faceGroups,i=>128+i);
  }
  return out;
}
function validate(row,p,version){
  if(!row.zones){assert(['trim','manual','unavailable','artwork','empty','measurement-mismatch'].includes(row.skip),'unexplained cabin exclusion');return}
  const counts=new Map();
  assert(row.zones.length>=1&&row.zones.length<=64);
  for(const z of row.zones){
    assert(allowed.has(z.selector)&&allowed.has(z.prior)&&Number.isSafeInteger(z.faces)&&z.faces>0);
    assert(z.area>=0&&Number.isFinite(z.area)&&['opaque','mask','blend','unknown'].includes(z.alpha));
    assert(typeof z.protected==='boolean'&&(z.alpha==='opaque'||z.protected)&&(!z.protected||typeof z.skip==='string'&&z.skip.length>0),'unprotected transparent zone');
    const e=z.evidence;
    assert(classes.has(e.kind)&&unit(e.confidence)&&typeof e.reason==='string','invalid surface features');
    if(version===3||z.base){
      const b=z.base;
      assert(b&&classes.has(b.kind)&&!['display','graphic'].includes(b.kind)&&unit(b.confidence)&&
        typeof b.source==='string'&&b.source.length&&typeof b.reason==='string'&&b.reason.length,'invalid physical material');
      assert.equal(b.selector,b.kind==='unknown'?z.prior:b.kind==='rubber'?43:logical[b.kind],'invalid material slot');
      assert(b.supported===(b.source!=='prior')&&['prior','material','node','partRole','ancestor','classifier',
        'geometry','palette','continuity','manual'].includes(b.source),'invalid substrate provenance');
      if(b.pattern){
        assert(typeof b.pattern.replaceable==='boolean'&&typeof b.pattern.kind==='string','invalid surface pattern');
        if(b.pattern.replaceable){
          const x=b.pattern,w=e.evidence?.weave,s=e.evidence?.spectrum?.base;
          assert(x.kind==='weave'&&b.kind==='carbon'&&b.supported&&z.alpha==='opaque'&&!z.protected&&
            !e.missing?.length&&w?.periodic>0&&w.plausible&&(w.twill||w.cross)&&
            s?.windows>=2&&s.support>=.5&&s.strength>=.07&&Number.isSafeInteger(x.texels)&&x.texels>=96&&
            unit(x.residual)&&x.residual<=.55&&x.max>=0&&x.max<=34&&x.span>=0&&x.span<=56&&
            x.chroma>=0&&x.chroma<=18&&x.sd>=.8&&x.offset?.length===2&&
            x.offset.every(n=>Number.isInteger(n)&&Math.abs(n)<=16)&&x.offset.some(Boolean),'missing weave evidence');
        }
      }
      if(b.source==='palette'){
        assert(b.palette?.owners>=4&&z.texelSpan===b.palette.span&&z.texelSpan<=3&&
          z.alpha==='opaque'&&!z.protected&&e.reason==='ambiguous-metal-swatch'&&
          e.evidence?.mrWhiteFraction>=.99&&!e.evidence?.metalExplicit,'invalid palette evidence');
      }
      if(b.source==='continuity'){
        const c=b.continuity;
        assert(c?.original?.kind==='unknown'&&c.donorZones.length&&Number.isInteger(c.sharedEdges)&&
          c.sharedEdges>=c.patches&&c.patches>0&&unit(c.minSupport)&&c.minSupport>.5&&
          c.donorZones.every(i=>Number.isInteger(i)&&row.zones[i]?.base?.kind===b.kind&&
            row.zones[i].base.source!=='continuity'&&row.zones[i].base.confidence>=b.confidence),'invalid material continuity');
      }
    }
    assert.equal(z.selector,substrateSelector(z),'surface classification mismatch');
    for(const q of [row.coverage,z.coverage]){
      assert(['unknown','invisible','partial','opaque'].every(k=>unit(q[k]))&&
        Math.abs(q.unknown+q.invisible+q.partial+q.opaque-1)<1e-5,'invalid alpha coverage');
    }
    counts.set(z.selector,(counts.get(z.selector)||0)+z.faces);
  }
  assert(counts.has(p.selector));
  if(p.regions)assert.deepEqual([...counts].sort(([x],[y])=>x-y),p.regions.map(x=>[x.selector,x.faces]));
  else assert.equal(counts.size,1);
  if(row.zones.length===1){
    assert.deepEqual(row.evidence,row.zones[0].evidence);
    assert.equal(row.skip,row.zones[0].skip);
  }
}
module.exports={route,validate,decision,substrateSelector};
