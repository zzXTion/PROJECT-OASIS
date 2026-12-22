'use strict';
// Keep the authoring pins separate from the game addresses. A continuous
// surface can share one address at a vertex between many triangles.
const assert=require('node:assert/strict');
const dist=(p,q)=>(p[0]-q[0])**2+(p[1]-q[1])**2+(p[2]-q[2])**2;
function styleOf(value='surface'){
  assert(value==='surface'||value==='dots','未知车灯效果');
  return value;
}
function nearest(points,q,skip){
  let best=Infinity,pick=-1;
  for(let j=0;j<points.length;j++){
    if(skip?.[j])continue;
    const d=dist(points[j],q);
    if(d<best){best=d;pick=j}
  }
  return pick;
}
// Give nearby controls nearby texture addresses, starting from one end.
// Preserve the source triangles, including holes and disconnected LEDs.
function continuous(fill){
  const {points,positions}=fill;
  const used=new Uint8Array(points.length),ordered=[];
  let next=0;
  for(let i=1;i<points.length;i++)if(points[i][0]<points[next][0])next=i;
  while(next>=0){
    used[next]=1;
    ordered.push(points[next]);
    next=nearest(points,points[next],used);
  }
  const stations=[],shared=new Map();
  for(let i=0;i<positions.length;i+=3){
    const q=[positions[i],positions[i+1],positions[i+2]],key=q.join('/');
    if(!shared.has(key))shared.set(key,nearest(ordered,q));
    stations.push(shared.get(key));
  }
  return {...fill,points:ordered,stations};
}
// Small individual emitters for dot mode. A free pin with no fitted
// surface gets a wider lens in surface mode. No line spans an empty gap.
function bulbs(name,points,style,steps,fill){
  const dir=/^(?:headlight|indicator_[lr]f)/.test(name)?1:-1;
  const positions=[],normals=[],indices=[],stations=[],lampUV=[];
  const radius=style==='dots'?.00165:.012;
  const at=new Map();
  if(fill)for(let i=0;i<fill.positions.length;i+=3){
    const q=fill.positions.subarray(i,i+3);
    if(dist(q,points[fill.stations[i/3]])<1e-12)at.set(fill.stations[i/3],i);
  }
  function vertex(q,n,j){
    indices.push(indices.length);positions.push(...q);normals.push(...n);
    stations.push(j);lampUV.push(.5+q[0]/9,.5-q[2]/9);
  }
  for(const [j,q] of points.entries()){
    const idx=at.get(j);
    const n=idx===undefined?[0,dir,0]:Array.from(fill.normals.subarray(idx,idx+3));
    const u=Math.abs(n[0])<.9?[0,n[2],-n[1]]:[-n[2],0,n[0]];
    const scale=radius/Math.hypot(...u);
    const v=[n[1]*u[2]-n[2]*u[1],n[2]*u[0]-n[0]*u[2],n[0]*u[1]-n[1]*u[0]];
    const edge=t=>q.map((x,k)=>x+scale*(Math.cos(t)*u[k]+Math.sin(t)*v[k]));
    for(let i=0;i<steps;i++){
      const theta=2*Math.PI/Math.max(steps,3);
      vertex(q,n,j);vertex(edge(i*theta),n,j);vertex(edge((i+1)*theta),n,j);
    }
  }
  return {points,positions:Float32Array.from(positions),normals:Float32Array.from(normals),
    indices:Uint32Array.from(indices),stations,lampUV:Float32Array.from(lampUV),
    faces:indices.length/3,areaMm2:Math.round(indices.length/3*5e5*radius**2*Math.sin(2*Math.PI/Math.max(steps,3)))};
}
function preview(name,anchors,fill,style){
  if(styleOf(style)==='dots')return {points:fill?.points??anchors};
  return {positions:fill?.positions??bulbs(name,anchors,style,8).positions,points:[]};
}
function attach(lamps,style){
  lamps.style=styleOf(style);
  const dots=lamps.style==='dots',groups=Object.keys(lamps.points).filter(k=>
    lamps.parents[k]&&lamps.sources[k]!=='estimated'&&lamps.points[k].length);
  const free=k=>!lamps.surfaces[k]&&!lamps.fills?.[k];
  const total=groups.reduce((s,k)=>s+(dots||free(k)?lamps.points[k].length:0),0);
  // Respect the base LOD budget even for legacy hand-painted arrays.
  const steps=total<=1000?(dots?6:8):total<=2000?3:1;
  for(const k of groups){
    const fill=lamps.fills?.[k];
    if(!dots&&!fill&&!free(k))continue;
    const data=dots||!fill?bulbs(k,lamps.points[k],lamps.style,steps,fill):continuous(fill);
    if(!lamps.fills)Object.defineProperty(lamps,'fills',{value:{}});
    lamps.fills[k]=data;
    lamps.points[k]=data.points;
    if(lamps.lenses)delete lamps.lenses[k];
    const meta=lamps.areas?.[k]??lamps.strips?.[k];
    if(meta){
      const s=data.stations;
      const interpolated=s.some((v,i)=>i%3&&s[i-1]!==v);
      Object.assign(meta,{stations:data.points.length,areaMm2:data.areaMm2,faces:data.faces,interpolated});
    }
    else (lamps.bulbs??={})[k]={faces:data.faces};
  }
}
module.exports={attach,preview,styleOf,continuous};
