'use strict';
// A detached panel is one closed solid. Clip two concentric convex bounds
// against the same set of support planes. Keep the bevel radius independent
// of the broad-phase sphere and reject cuts which collapse the inset.
const {moments}=require('./physics-core.cjs');
const xyz=[0,1,2],f=Math.fround;
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
const unit=a=>{const h=Math.hypot(...a);return a.map(x=>x/h)};
const interpolate=(p,q,t)=>p.map((x,k)=>x+(q[k]-x)*t);
function supports(o,pos){
  const dirs=[],points=[],normals=new Map();
  for(let x=-2;x<=2;x++)for(let y=-2;y<=2;y++)for(let z=-2;z<=2;z++){
    if(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))===2&&x*x+y*y+z*z>4)dirs.push(unit([x,y,z]));
  }
  // Include actual slopes. Quantise only the bin key, never the plane.
  for(const {positions:v,indices} of o.meshes){
    const used=new Map();
    function at(i){
      if(!used.has(i)){
        const p=xyz.map(k=>v[3*i+k]-pos[k]);
        used.set(i,p);points.push(p);
      }
      return used.get(i);
    }
    for(let i=0;i<indices.length;i+=3){
      const a=at(indices[i]),b=at(indices[i+1]),c=at(indices[i+2]);
      const n=cross(sub(b,a),sub(c,a)),area=Math.hypot(...n);
      if(area<1e-9)continue;
      const dir=n.map(x=>x/area),key=dir.map(x=>Math.round(6*x)).join(',');
      const old=normals.get(key);
      if(old)old.area+=area;else normals.set(key,{dir,area});
    }
  }
  for(const {dir} of [...normals.values()].sort((a,b)=>b.area-a.area).slice(0,18))dirs.push(dir,dir.map(x=>-x));
  return dirs.map(n=>{
    let min=Infinity,max=-Infinity;
    for(const p of points){const d=dot(n,p);min=Math.min(min,d);max=Math.max(max,d)}
    // Leave a physical wall on single-sided or exactly planar GLB skins.
    return {n,d:max+Math.max(.0009,.005-(max-min)/2)};
  });
}
function cube(ext,margin){
  const vertices=Array.from({length:8},(_,i)=>{
    const p=m=>ext.map((x,k)=>(i&(1<<k)?1:-1)*(x-m));
    return {outer:p(0),inner:p(margin)};
  });
  const rings=[];
  for(const k of xyz){
    const u=1<<((k+1)%3),v=1<<((k+2)%3),a=1<<k;
    rings.push([0,v,v|u,u],[a,a|u,a|u|v,a|v]);
  }
  return {vertices,rings};
}
function clip({vertices,rings},{n,d},margin){
  // A chamfer through two original corners can cut the inset but miss
  // the outer sheet. Move the plane out to keep both layers on the same
  // side. This is common on exactly planar, oblique sheets and wedges.
  const guard=.0004,limit=d+2*margin;
  const stops=vertices.map(p=>{
    const a=dot(p.outer,n),b=dot(p.inner,n)+margin;
    return [Math.min(a,b)-guard,Math.max(a,b)+guard];
  }).sort((a,b)=>a[0]-b[0]);
  for(const [a,b] of stops)if(a<=d&&b>d)d=b;
  if(d>limit)return;
  const dist=vertices.map(p=>dot(p.outer,n)-d),inside=vertices.map(p=>dot(p.inner,n)-d+margin);
  if(!dist.some(x=>x>0)||dist.some((x,i)=>x*inside[i]<=0))return;
  const next=[],faces=[],indices=new Map(),cap=[];
  function edge(a,b){
    const key=Math.min(a,b)*128+Math.max(a,b);
    if(!indices.has(key)){
      const point=a===b?vertices[a]:{
        outer:interpolate(vertices[a].outer,vertices[b].outer,dist[a]/(dist[a]-dist[b])),
        inner:interpolate(vertices[a].inner,vertices[b].inner,inside[a]/(inside[a]-inside[b]))};
      if(a!==b)cap.push(next.length);
      indices.set(key,next.length);next.push(point);
    }
    return indices.get(key);
  }
  for(const ring of rings){
    const face=[];
    let a=ring.at(-1);
    for(const b of ring){
      if((dist[a]<0)!==(dist[b]<0))face.push(edge(a,b));
      if(dist[b]<0)face.push(edge(b,b));
      a=b;
    }
    if(face.length>=3)faces.push(face);
  }
  if(cap.length<3||next.length>64)return;
  const center=xyz.map(k=>cap.reduce((s,i)=>s+next[i].outer[k],0)/cap.length);
  const u=unit(sub(next[cap[0]].outer,center)),v=cross(n,u);
  const angle=i=>{const q=sub(next[i].outer,center);return Math.atan2(dot(v,q),dot(u,q))};
  cap.sort((a,b)=>angle(a)-angle(b));faces.push(cap);
  return {vertices:next,rings:faces};
}
// Select the best-conditioned fan on each polygon after int16 packing.
// Both layers use the same adjacency and are checked for convexity.
function pack({vertices,rings},step,margin){
  const decode=key=>vertices.map(v=>v[key].map((x,k)=>Math.round(x/step[k])*step[k]));
  const outer=decode('outer'),inner=decode('inner'),faces=[];
  const tolerance=Math.max(...step)*3;
  for(const ring of rings){
    let best=null,score=0;
    for(let j=0;j<ring.length;j++){
      const ids=ring.slice(j).concat(ring.slice(0,j)),fan=[];
      let quality=Infinity;
      for(let i=2;i<ids.length&&quality>score;i++){
        const tri=[ids[0],ids[i-1],ids[i]];
        fan.push(tri);
        for(const pts of [outer,inner]){
          const [a,b,c]=tri.map(k=>pts[k]),u=sub(b,a),v=sub(c,a);
          const n=cross(u,v),area=Math.hypot(...n);
          const height=area/Math.max(Math.hypot(...u),Math.hypot(...v),Math.hypot(...sub(c,b)));
          if(!(height>Math.max(.00015,score))){quality=0;break}
          const d=dot(a,n);
          if(pts.some(q=>dot(q,n)>d+tolerance*area)||
            pts===outer&&inner.some(q=>dot(q,n)>d-.45*margin*area)){quality=0;break}
          quality=Math.min(quality,height);
        }
      }
      if(quality>score){best=fan;score=quality}
    }
    if(!best)return;
    faces.push(...best);
  }
  if(faces.length!==2*outer.length-4)return;
  return {outer,inner,faces,margin};
}
function fitPanelHull(owner,slot){
  const [lo,hi]=owner.bounds;
  const local=xyz.map(k=>f(.5*(lo[k]+hi[k])-owner.position[k])),pos=local.map((x,k)=>f(x+owner.position[k]));
  const ext=xyz.map(k=>f(Math.max(.005,.0009+Math.max(hi[k]-pos[k],pos[k]-lo[k]))));
  const step=ext.map(x=>f(x/32767)),planes=supports(owner,pos);
  const margin=f(Math.min(.004,.3*Math.min(...ext)));
  let shape=cube(ext,margin),panel=pack(shape,step,margin);
  // Resolve the biggest unsupported corners first. Don't let noisy bevels
  // push a small mirror to the same cost as a full-width bumper.
  const limit=['mirror','lamp'].includes(owner.damageRole)?24:52;
  while(shape.vertices.length<limit){
    let best=-1,max=.002;
    for(const [i,{n,d}] of planes.entries()){
      for(const {outer} of shape.vertices){
        const excess=dot(outer,n)-d;
        if(excess>max){max=excess;best=i}
      }
    }
    if(best<0)break;
    const next=clip(shape,planes.splice(best,1)[0],margin);
    if(!next||next.vertices.length>limit)continue;
    const p=pack(next,step,margin);
    if(p){panel=p;shape=next}
  }
  const props=moments(panel),com=props.centroid.map((x,k)=>pos[k]+x);
  const box=[-1,1].map(sign=>pos.map((x,k)=>x+sign*ext[k]));
  return {owner,slot,local,pos,box,ext,type:0x4304,panel,...props,com,weight:props.volume};
}
module.exports={fitPanelHull};
