'use strict';
// The library builder and the GLB matcher use exactly the same projection.
// Coordinates are vehicle metres (+X right, +Y forward, +Z up). No mirroring.
const {min,max,floor,ceil,hypot,round}=Math;
function areaOf(a,b,c){
  const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2];
  const u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2];
  return .5*hypot(y*w-z*v,z*u-x*w,x*v-y*u);
}
function cut(poly,axis,limit,sign){
  if(!poly.length)return poly;
  const out=[];
  let a=poly[poly.length-1],inside=sign*(a[axis]-limit)>=0;
  for(const b of poly){
    const next=sign*(b[axis]-limit)>=0;
    if(next!==inside){
      const f=(limit-a[axis])/(b[axis]-a[axis]);
      out.push([a[0]+f*(b[0]-a[0]),a[1]+f*(b[1]-a[1]),a[2]+f*(b[2]-a[2])]);
    }
    if(next)out.push(b);
    inside=next;a=b;
  }
  return out;
}
function measure(positions,indices,plane='xz'){
  if(!['xz','yz'].includes(plane)||!positions?.length||positions.length%3||
     !indices?.length||indices.length%3)return null;
  const horizontal=plane==='xz'?0:1,depth=1-horizontal;
  const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
  const faces=[],cache=new Map(),joined=new Map(),parents=[];
  let area=0,segments=0;
  function root(id){
    while(parents[id]!==id){parents[id]=parents[parents[id]];id=parents[id]}
    return id;
  }
  function vertex(i){
    if(!Number.isInteger(i)||i<0||i>=positions.length/3)return null;
    if(cache.has(i))return cache.get(i);
    const p=[positions[3*i],positions[3*i+1],positions[3*i+2]];
    if(!p.every(Number.isFinite))return null;
    cache.set(i,p);
    return p;
  }
  for(let i=0;i<indices.length;i+=3){
    const a=vertex(indices[i]),b=vertex(indices[i+1]),c=vertex(indices[i+2]);
    if(!a||!b||!c)return null;
    const size=areaOf(a,b,c);
    if(size<=1e-14)continue;
    const tri=[a,b,c];
    area+=size;faces.push(tri);
    let target;
    for(const p of tri){
      // Weld UV seams and duplicate corners between draws at 0.05 mm.
      if(p.id===undefined){
        const key=round(p[0]*20000)+','+round(p[1]*20000)+','+round(p[2]*20000);
        if(!joined.has(key)){joined.set(key,parents.length);parents.push(parents.length);segments++}
        p.id=joined.get(key);
        for(let j=0;j<3;j++){low[j]=min(low[j],p[j]);high[j]=max(high[j],p[j])}
      }
      const id=root(p.id);
      if(target===undefined)target=id;
      else if(target!==id){parents[id]=target;segments--}
    }
  }
  if(!area||!Number.isFinite(area))return null;
  const center=low.map((v,i)=>(v+high[i])/2),size=low.map((v,i)=>high[i]-v);
  const width=size[horizontal],height=size[2];
  if(width<=1e-8||height<=1e-8)return null;
  const mask=Array(8).fill(0),sum=Array(6).fill(0),weight=Array(6).fill(0);
  const left=x=>min(11,max(0,floor((x-low[horizontal])*12/width+1e-7)));
  const right=x=>min(11,max(0,ceil((x-low[horizontal])*12/width-1e-7)-1));
  // Clip before projecting. Only occupied columns are visited, so rings,
  // gaps between emitters and diagonal light guides survive downsampling.
  for(const tri of faces){
    const x=tri.map(p=>p[horizontal]),start=left(min(...x)),end=max(start,right(max(...x)));
    for(let col=start;col<=end;col++){
      let poly=tri;
      if(col>start)poly=cut(poly,horizontal,low[horizontal]+col*width/12,1);
      if(col<end)poly=cut(poly,horizontal,low[horizontal]+(col+1)*width/12,-1);
      if(poly.length<3)continue;
      const band=col>>1,z=poly.map(p=>(p[2]-low[2])*8/height);
      const first=min(7,max(0,floor(min(...z)+1e-6))),last=max(first,min(7,ceil(max(...z)-1e-6)-1));
      for(let row=first;row<=last;row++)mask[row]|=1<<col;
      for(let t=2;t<poly.length;t++){
        const a=poly[0],b=poly[t-1],c=poly[t],s=areaOf(a,b,c);
        sum[band]+=s*((a[depth]+b[depth]+c[depth])/3-center[depth]);
        weight[band]+=s;
      }
    }
  }
  // Relative depth profile, independent of triangle density and absolute
  // dimensions. Null represents a gap, whereas zero represents a flat band.
  const curve=sum.map((value,i)=>weight[i]>1e-14?value/weight[i]/width:null);
  return {center,size,mask,curve,segments,area};
}
module.exports={measure};
