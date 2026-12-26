'use strict';
// Retain dimensions and orientation only. Source images are decoded under a
// separate budget and must be released before the normal baking pass.
function capture(p,zones,images){
  delete p.cabinNormalDensity;
  const tex=p.textures?.normal,map=images?.get(tex?.imageIndex);
  if(!map||!tex?.uv||!p.indices?.length||p.alphaMode==='MASK'||p.cabinGraphic||p.emblem||p.cabinEdit?.color||
      p.cabinEdit?.cabinFinish&&p.cabinEdit.cabinFinish!=='auto')return;
  const votes=[0,0];let total=0,nonOpaque=0;
  for(const z of zones){
    const e=z.evidence,n=e?.evidence?.spectrum?.normal;
    total+=z.area;
    if(z.alpha!=='opaque'){nonOpaque+=z.area;continue}
    const kind=z.base?.kind??e?.kind;
    if(kind!=='fabric'&&kind!=='unknown'||z.base?.source==='manual')return;
    if(kind!=='fabric'||!(n?.windows>=3&&n.support>=.6&&n.high>=.7&&n.anisotropy>=.45&&
      n.pitchPx>=2&&n.pitchPx<=3.5&&e.normalRMS>=.2))continue;
    const slope=Math.abs(Math.cos(n.angle*Math.PI/180));
    if(slope>.95)votes[0]+=z.area;
    if(slope<.31)votes[1]+=z.area;
  }
  const axis=votes[1]>votes[0]?1:0;
  if(nonOpaque<=.02*total&&votes[axis]>.75*total)p.cabinNormalDensity={axis,width:map.width,height:map.height};
}
// A very fine, strongly directional weave may occupy a small portion of a
// much larger, shared colour sheet. Resolve the fastest axis at its native
// texel pitch in an independent crop. The transverse axis still uses the
// same weighted area filter. No previous tile may lose a single texel.
function reserve(layout,candidates,pack,size,pad){
  const {items,refs}=layout;
  if(items.length>400)return;
  const sizes=new Map(items.map(t=>[t,[t.tile.width+2*pad,t.tile.height+2*pad]]));
  let free=size*size;
  for(const [w,h] of sizes.values())free-=w*h;
  for(const job of candidates.slice(0,4)){
    const {p,box,normal}=job,{axis,width,height}=p.cabinNormalDensity;
    const original=refs.get(String(p.id));
    if(!box||!normal||normal.project||!job.image||job.grid||p.cabinVertex||p.cabinChart||
       p.textures?.emission||!original?.box||original.ids.length<2||original.job.p===p||
       job.w!==width||job.h!==height)continue;
    const span=[width,height].map((n,d)=>Math.round((box[d+2]-box[d])*n));
    const footprint=[width,height].map((n,d)=>n*(original.box[d+2]-original.box[d])/
      (d?original.tile.height:original.tile.width));
    const along=span[axis],across=span[1-axis];
    if(!(footprint[axis]>=2&&along>0&&along<=size-2*pad&&across>0))continue;
    const hi=Math.min(across,size-2*pad,Math.floor(free/(along+2*pad))-2*pad);
    // Preserve at least the old number of samples over this crop. Bound
    // anisotropy so one narrow cross-thread cannot blur an entire mark.
    const lo=Math.max(8,Math.ceil(across/Math.min(8,footprint[0]*footprint[1])));
    if(hi<lo)continue;
    const item={job,box,goalW:span[0],goalH:span[1],art:p.art,ids:[p.id],protected:true,
      normalDensity:{axis,previousFootprint:footprint}};
    const trial=[...items,item];
    let best,left=lo,right=hi;
    for(let k=0;k<12&&left<=right;k++){
      const n=k?Math.floor((left+right)/2):lo;
      sizes.set(item,axis?[n+2*pad,along+2*pad]:[along+2*pad,n+2*pad]);
      const fit=pack(trial,1,3,sizes)||pack(trial,1,0,sizes)||pack(trial,1,1,sizes);
      if(!fit){right=n-1;continue}
      best=fit;left=n+1;
    }
    if(!best)continue;
    for(const {item:t,x,y,w,h} of best){
      t.tile={x:x+pad,y:y+pad,width:w-2*pad,height:h-2*pad};
      if(t.box)t.tile.box=t.box;
      sizes.set(t,[w,h]);
      if(t===item)free-=w*h;
    }
    original.ids=original.ids.filter(id=>id!==p.id);
    refs.set(String(p.id),item);items.push(item);
  }
}
module.exports={capture,reserve};
