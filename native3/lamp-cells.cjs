'use strict';
// Shared stock and GLB analysis. Input is the selected emitting geometry,
// in vehicle metres. Do not add an outer housing or cover to this buffer.
const {measure}=require('./lamp-features.cjs');
const {min,max,abs,hypot,round}=Math;
const axes=[0,1,2];
// Approximate the union of triangle projections in square metres. A bowl,
// its insert and the back of a two-sided LED must not multiply the apparent
// aperture. Integrate merged horizontal intervals. Include exact vertex
// heights when there are few enough, preserving thin disconnected rows.
function projectedArea(positions,indices,plane='xz'){
  if(!positions?.length||!indices?.length||positions.length%3||indices.length%3||
      indices.length>450000||!['xz','yz'].includes(plane))return 0;
  const h=plane==='xz'?0:1,rows=new Set(),triangles=[];
  let bottom=Infinity,top=-Infinity,total=0;
  for(let i=0;i<indices.length;i+=3){
    const t=[];
    for(let j=i;j<i+3;j++){
      const v=indices[j],x=positions[3*v+h],z=positions[3*v+2];
      if(!Number.isInteger(v)||v<0||!Number.isFinite(x)||!Number.isFinite(z))return 0;
      t.push([x,z]);
    }
    const [a,b,c]=t.sort((l,r)=>l[1]-r[1]);
    const area=abs((b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]))*.5;
    if(!(area>0))continue;
    if(rows.size<512){rows.add(a[1]);rows.add(b[1]);rows.add(c[1])}
    bottom=min(bottom,a[1]);top=max(top,c[1]);
    total+=area;triangles.push(t);
  }
  if(!triangles.length||!Number.isFinite(total))return 0;
  const bins=min(192,max(8,Math.floor(1600000/triangles.length)));
  const cuts=Array.from({length:bins+1},(_,i)=>bottom+(top-bottom)*i/bins);
  if(rows.size<512&&rows.size*triangles.length<500000){
    cuts.push(...rows);cuts.sort((a,b)=>a-b);
  }
  const sweep=[...new Set(cuts)],intervals=sweep.map(()=>[]);
  const along=(a,b,z)=>a[0]+(b[0]-a[0])*(z-a[1])/(b[1]-a[1]);
  for(const [a,b,c] of triangles){
    let i=0,r=sweep.length-1;
    while(i<r){const m=(i+r)>>1;if((sweep[m]+sweep[m+1])*.5<a[1])i=m+1;else r=m}
    for(;i<sweep.length-1;i++){
      const z=(sweep[i]+sweep[i+1])*.5;
      if(z>=c[1])break;
      const left=along(a,c,z),right=z<b[1]?along(a,b,z):along(b,c,z);
      intervals[i].push([min(left,right),max(left,right)]);
    }
  }
  let union=0;
  for(let i=0;i<sweep.length-1;i++){
    let end=-Infinity,width=0;
    for(const [l,r] of intervals[i].sort((a,b)=>a[0]-b[0])){
      width+=max(0,r-max(l,end));end=max(end,r);
    }
    union+=width*(sweep[i+1]-sweep[i]);
  }
  return min(union,total);
}
function roots(n){
  const parent=Int32Array.from({length:n},(_,i)=>i);
  function find(i){
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
    return i;
  }
  function join(a,b){a=find(a);b=find(b);if(a!==b)parent[b]=a}
  return {find,join};
}
function bounds(p,ix,faces){
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const face of faces)for(let k=face*3;k<face*3+3;k++){
    const v=3*ix[k];
    for(let j=0;j<3;j++){
      const x=p[v+j];
      lo[j]=min(lo[j],x);hi[j]=max(hi[j],x);
    }
  }
  return {center:lo.map((v,j)=>(v+hi[j])*.5),size:lo.map((v,j)=>hi[j]-v)};
}
// Shared edges, not touching tips, connect an optical island. Repeated
// vertices on UV seams and across draw calls resolve to the same edge.
function islands(p,ix){
  const welded=new Map(),vertices=new Map(),edgeOwner=new Map();
  const {find,join}=roots(ix.length/3),valid=[];
  function vertex(i){
    if(!Number.isInteger(i)||i<0||i>=p.length/3)return -1;
    if(vertices.has(i))return vertices.get(i);
    const a=3*i,x=p[a],y=p[a+1],z=p[a+2];
    if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z))return -1;
    const key=round(x*20000)+','+round(y*20000)+','+round(z*20000);
    if(!welded.has(key))welded.set(key,welded.size);
    const id=welded.get(key);
    vertices.set(i,id);
    return id;
  }
  function edge(a,b,face){
    const key=min(a,b)*ix.length+max(a,b);
    if(edgeOwner.has(key))join(face,edgeOwner.get(key));
    else edgeOwner.set(key,face);
  }
  for(let k=0;k<ix.length;k+=3){
    const a=vertex(ix[k]),b=vertex(ix[k+1]),c=vertex(ix[k+2]);
    if(min(a,b,c)<0)return [];
    const i=ix[k]*3,j=ix[k+1]*3,l=ix[k+2]*3;
    const x=p[j]-p[i],y=p[j+1]-p[i+1],z=p[j+2]-p[i+2];
    const u=p[l]-p[i],v=p[l+1]-p[i+1],w=p[l+2]-p[i+2];
    if(hypot(y*w-z*v,z*u-x*w,x*v-y*u)<=2e-14)continue;
    const f=k/3;
    if(a!==b)edge(a,b,f);
    if(b!==c)edge(b,c,f);
    if(c!==a)edge(c,a,f);
    valid.push(f);
  }
  const rows=new Map();
  for(const face of valid){
    const id=find(face);
    if(!rows.has(id))rows.set(id,[]);
    rows.get(id).push(face);
  }
  return [...rows.values()];
}
// Separate material layers on the same projector are common. Require
// near-concentric projected boxes and a short depth gap. A large shared
// lens spanning several adjacent emitters is never their connecting edge.
function layered(a,b,h){
  const d=1-h;
  const gap=abs(a.center[d]-b.center[d])-(a.size[d]+b.size[d])*.5;
  // The small optical insert in the middle of a bowl sometimes consists
  // of four independent, edge-on vanes. Its projected thickness can be
  // zero. Keep these triangles with their enclosing optical chamber.
  const vane=b.faces.length<=12&&max(b.size[h],b.size[2])<=.012;
  if(gap<.005&&[h,2].every(k=>{
    const distance=abs(a.center[k]-b.center[k]);
    return distance+b.size[k]*.5<=a.size[k]*.5+.0005&&
      (vane||distance<=a.size[k]*.16+.0001);
  }))return true;
  for(const k of [h,2]){
    const small=min(a.size[k],b.size[k]),large=max(a.size[k],b.size[k]);
    if(small<large*.23||abs(a.center[k]-b.center[k])>small*.26+.0001)return false;
  }
  return gap<=min(.028,.35*min(hypot(a.size[h],a.size[2]),hypot(b.size[h],b.size[2])));
}
function cells(positions,indices,plane='xz',options={}){
  if(!positions?.length||!indices?.length||positions.length%3||indices.length%3||
      indices.length>450000||!['xz','yz'].includes(plane))return [];
  const parts=islands(positions,indices),h=plane==='xz'?0:1;
  // Excessive fragmentation is weak evidence. Never return a partial set
  // of face indices if there is no bounded way to analyse the selection.
  if(!parts.length||parts.length>512)return [];
  const groups=parts.map(faces=>({...bounds(positions,indices,faces),faces}));
  groups.sort((a,b)=>b.size[h]*b.size[2]-a.size[h]*a.size[2]);
  const chambers=[];
  for(const part of groups){
    // Compare with the largest original island in the chamber. Don't grow
    // the matching box after each merge, which would join staggered LEDs.
    const target=options.layers===false?null:chambers.find(c=>layered(c,part,h));
    if(target)for(const f of part.faces)target.faces.push(f);
    else chambers.push(part);
  }
  const out=[],lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  let area=0;
  for(const {faces} of chambers){
    const ix=[];
    for(const f of faces){const i=f*3;ix.push(indices[i],indices[i+1],indices[i+2])}
    const s=measure(positions,ix,plane);
    if(!s)return [];
    s.projectedArea=projectedArea(positions,ix,plane);
    for(const i of axes){
      lo[i]=min(lo[i],s.center[i]-.5*s.size[i]);hi[i]=max(hi[i],s.center[i]+.5*s.size[i]);
    }
    if(options.faces)s.faces=faces.sort((a,b)=>a-b);
    out.push(s);area+=s.area;
  }
  const extent=hi.map((v,i)=>v-lo[i]);
  for(const c of out){
    c.relative=axes.map(i=>extent[i]>1e-8?(c.center[i]-lo[i])/extent[i]:.5);
    c.fraction=axes.map(i=>extent[i]>1e-8?c.size[i]/extent[i]:1);
    c.share=c.area/area;
  }
  return out.sort((a,b)=>a.center[h]-b.center[h]||a.center[2]-b.center[2]||
    a.center[1-h]-b.center[1-h]||b.area-a.area);
}
module.exports={cells,projectedArea};
