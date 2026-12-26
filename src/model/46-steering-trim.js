// Offer a reversible choice only for small, solid trim sharing the paint
// material of exterior panels. A whole steering mesh is never a candidate.
(()=>{
  'use strict';
  const M=globalThis.VW.model;
  M.steeringTrim=({allParts,bindings,groupOf})=>{
    const steering=[],paint=new Set();
    for(const p of allParts){
      const link=bindings[p.id]||groupOf.get(p.id);
      if(link==='steeringwheel'||link==='steering')steering.push(p);
      else if(Number.isInteger(p.materialIndex)&&M.isPaintable(p)&&
        !/^wheel_|^seat|^interior/.test(link||''))paint.add(p.materialIndex);
    }
    if(!paint.size||steering.length<2)return [];
    const size=p=>Math.hypot(...p.bounds.slice(0,3).map((x,i)=>p.bounds[i+3]-x));
    const support=steering.reduce((a,b)=>size(a)>size(b)?a:b);
    const width=size(support);
    return steering.filter(p=>p!==support&&paint.has(p.materialIndex)&&p.imageIndex==null&&
      !p.textures?.emission&&p.alphaMode==='OPAQUE'&&size(p)>0&&size(p)<.25*width&&
      [0,1,2].every(i=>Math.abs(p.bounds[i]+p.bounds[i+3]-support.bounds[i]-support.bounds[i+3])<width*.5));
  };
})();
