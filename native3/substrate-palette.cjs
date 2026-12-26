'use strict';
// Detect repeated neutral chips on a palette shared across cabin assemblies.
// Never infer metal from a white MR channel reused on unrelated objects.
function census(panels){
  const counts=new Map();
  for(const p of panels){
    if(!p.cabinFinish||!Number.isInteger(p.materialIndex)||!p.textures?.base?.uv||
      !p.textures.mr?.uv||p.cabinGraphic||p.cabinEdit?.color)continue;
    const k=p.materialIndex;
    counts.set(k,(counts.get(k)||0)+1);
  }
  return counts;
}
function palette(p,e,g,b,counts){
  if(!counts||b.kind!=='unknown'||b.reason!=='unverified-metal'||g.alpha!=='opaque'||
      g.protected||e.kind!=='unknown'||e.reason!=='ambiguous-metal-swatch'||e.missing?.length)return b;
  const n=counts.get(p.materialIndex)||0;
  if(n<4||g.area<.035||g.faces.length<8||g.texelSpan>3||!e.rgb||e.normalRMS>.004||
     e.evidence?.mrWhiteFraction<.99||e.evidence?.metalExplicit||e.roughnessSD>.005||
     Math.max(...e.rgb)>92||Math.max(...e.rgb)-Math.min(...e.rgb)>6||e.range>16)return b;
  const role=p.cabinOwnership?.reason;
  if(!role||p.cabinOwnership.confidence<.9)return b;
  // A single near-seat observation does not establish hide. Reserve the
  // upholstery prior for geometry that is grouped with a fitted seat.
  const seat=role==='seat-group';
  const kind=seat?'leather':'plastic';
  return {...b,kind,selector:seat?40:43,confidence:seat ? .72 : .66,source:'palette',supported:true,
    reason:seat?'seat-swatch':'cabin-swatch',palette:{owners:n,role,span:g.texelSpan}};
}
module.exports={census,palette};
