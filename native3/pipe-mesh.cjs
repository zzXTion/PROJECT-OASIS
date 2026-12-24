'use strict';
// Only move whole, independent surface islands on the render copy. The
// original links remain authoritative for collision, paint and damage.
const V=require('./workshop.cjs');
const names=['chassis','exhaust_midsec_mesh','exhaust_tip_lr'];
const axes=[0,1,2];
const near=(b,o,range)=>axes.every(k=>b[k]<=o.position[k]+range&&b[k+3]>=o.position[k]-range);
function project(part,outlet){
  const {position:p,direction:[dx,dy,dz]}=outlet,v=part.positions;
  const n=Math.hypot(dx,dy),ux=n?-dy/n:1,uy=n?dx/n:0;
  const points=[];
  let front=Infinity,end=-Infinity,min=Infinity,max=0;
  for(let i=0;i<v.length;i+=3){
    const x=v[i]-p[0],y=v[i+1]-p[1],z=v[i+2]-p[2];
    const depth=-(x*dx+y*dy+z*dz),u=x*ux+y*uy,w=dz*(y*ux-x*uy)+n*z;
    const r=Math.hypot(u,w);
    if(depth<-.07||depth>.85||r>.32)return;
    front=Math.min(front,depth);end=Math.max(end,depth);
    min=Math.min(min,r);max=Math.max(max,r);
    const sector=Math.floor((Math.atan2(w,u)+Math.PI)*8/Math.PI)%16;
    points.push({depth,r,sector});
  }
  return {part,points,front,end,min,max};
}
// Require a hollow, near-circular mouth and a second complete ring behind
// it. A cap, grille, flat decal or a connected body panel fails this test.
function mouth(g,outlet){
  const {points,front,end,max}=g;
  if(front>.07||end-front<.08)return;
  const ring=new Set();
  let lo=Infinity,hi=0;
  for(const {depth,r,sector} of points)if(depth-front<=.07){
    ring.add(sector);lo=Math.min(lo,r);hi=Math.max(hi,r);
  }
  if(ring.size<14||lo<.015||hi>.115||lo<.67*hi)return;
  const radius=(lo+hi)/2;
  if(max>4.5*radius||end-front>14*radius)return;
  const inner=new Set();
  for(const {depth,r,sector} of points){
    if(depth-front<radius*1.5&&(r<.55*radius||r>1.55*radius))return;
    if(depth-front>=radius*1.5&&r>=.65*radius&&r<=1.4*radius)inner.add(sector);
  }
  if(inner.size<13)return;
  // A cap can be triangulated entirely from rim vertices. Check the bore
  // itself from just outside the frontmost face, even for a recessed tip.
  const [x,y,z]=outlet.direction;
  const point=outlet.position.map((p,k)=>p+(.012-front)*outlet.direction[k]);
  const reach=.012+1.5*radius;
  if(V.native.traceExhaust([g.part],{point,direction:[-x,z,-y]},reach).distance<reach)return;
  return radius;
}
function sleeve(g,tip,radius){
  if(g.front<radius*1.5||g.front>tip.end+.4*radius||g.end>tip.end+3*radius||
     g.end-g.front<radius||g.min<radius*.4||g.max>radius*1.5)return false;
  const first=new Set(),last=new Set();
  for(const {depth,r,sector} of g.points){
    if(depth-g.front<radius&&r>.65*radius)first.add(sector);
    if(depth-g.front>=radius*.6)last.add(sector);
  }
  return first.size>=13&&last.size>=10;
}
function split(part,picks,bones){
  const vertices=part.positions.length/3,mask=new Uint8Array(vertices);
  for(const {island,slot} of picks){
    if(island===part)mask.fill(slot);
    else for(const i of island._sourceVertices)mask[i]=slot;
  }
  const labels=new Uint8Array(part.indices.length/3);
  for(let i=0;i<labels.length;i++)labels[i]=mask[part.indices[3*i]];
  const chunks=V.model.partitionFaces({...part,_sourceVertices:null},labels,names.length);
  return chunks.flatMap((p,k)=>{
    if(!p.indices.length)return [];
    p.link=names[k];p.bone=bones.findIndex(b=>b.name===p.link);
    if(k)p.id=part.id+'@'+p.link;
    // partitionFaces compacts normals and model UVs. Compact the separate
    // texture atlas stream using exactly the same source indices.
    if(part.badgeUV)p.badgeUV=Float32Array.from({length:p.vertices*2},(_,i)=>
      part.badgeUV[2*p._sourceVertices[i>>1]+(i&1)]);
    return [p];
  });
}
function prepare(parts,bones,outlets){
  const active=outlets.items.filter(o=>!o.blocked),candidates=new Map(),pending=[];
  for(const part of parts){
    if(part.link!=='chassis'||part.sourceLink||part.pane||part.lampUV||part.nativePaint||
       part.emblem||part.sourceLens||part.lampDuplicate||part.rimPlane||
       !['车身','底盘'].includes(part.role)||!active.some(o=>near(part.bounds,o,.15)))continue;
    const islands=V.model.pieces({...part,vertices:part.positions.length/3,_sourceVertices:null});
    if(!islands)continue;
    const pieces=(islands.length?islands:[part]).filter(p=>p.indices.length>=96);
    for(const outlet of active){
      const groups=pieces.filter(p=>near(p.bounds,outlet,.65)).map(p=>project(p,outlet)).filter(Boolean);
      for(const tip of groups){
        const radius=mouth(tip,outlet);
        if(!radius)continue;
        const sleeves=groups.filter(g=>g!==tip&&sleeve(g,tip,radius));
        pending.push({part,outlet,tip:tip.part,sleeve:sleeves.length===1?sleeves[0].part:null});
      }
    }
  }
  const bindings=[];
  for(const p of pending){
    // Ignore ambiguous double walls and shared tips.
    if(pending.some(q=>q!==p&&(q.outlet===p.outlet||q.tip===p.tip)))continue;
    const picks=candidates.get(p.part)||[];
    candidates.set(p.part,picks);
    for(const [slot,island] of [[2,p.tip],[1,p.sleeve]]){
      if(!island||pending.some(q=>q!==p&&(q.tip===island||q.sleeve===island)))continue;
      picks.push({island,slot});
      bindings.push({part:p.part.id,socket:p.outlet.name,bone:names[slot],faces:island.indices.length/3});
    }
  }
  if(!bindings.length)return;
  outlets.rigBindings=bindings;
  return new Map([...candidates].map(([part,picks])=>[part,split(part,picks,bones)]));
}
module.exports={prepare};
