'use strict';
// Keep the authoring pins separate from the game addresses. A continuous
// surface can share one address at a vertex between many triangles.
const assert=require('node:assert/strict');
const dist=(p,q)=>(p[0]-q[0])**2+(p[1]-q[1])**2+(p[2]-q[2])**2;
function styleOf(value='surface'){
  assert(value==='surface'||value==='dots','未知车灯效果');
  return value;
}
// Old archives without explicit output controls must still verify against
// their original GPU channels and catalogue. Apply defaults only on build.
const surfaceDefault=Object.freeze({control:'plain',uv:'mapped'});
function outputOf(style,options={}){
  assert(options&&typeof options==='object'&&!Array.isArray(options)&&
    Object.keys(options).every(k=>k==='uv'||k==='control'),'未知灯光输出选项');
  const {uv,control}=options;
  assert(uv===undefined||uv==='mapped','无效的灯面纹理坐标模式');
  assert(control===undefined||control==='plain'||control==='single','无效的灯面控制方式');
  assert(styleOf(style)==='surface'||(!uv&&!control),'灯面输出选项不适用于点阵灯');
  return {uv,control};
}
function verifyOutput(lamps,spec){
  const {uv,control}=outputOf(spec.lampStyle,spec.lampOutput);
  assert.equal(lamps.surfaceUV,uv,'changed secondary lamp UV mode');
  assert.equal(lamps.controlMode,control,'changed lamp control mode');
  if(control==='single')for(const group of [lamps.areas,lamps.strips]){
    for(const m of Object.values(group??{}))
      assert(m.stations===1&&!m.interpolated,'single-address lamp did not retain its surface binding');
  }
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
// One uniform address across the original lens. Use a real accepted station
// near the centre so its position can still be recovered from the GPU mesh.
// No vertex, face, normal, outline or source texture coordinate is removed.
function singleStation(fill){
  const centre=[0,0,0];
  for(const q of fill.points)for(let i=0;i<3;i++)centre[i]+=q[i]/fill.points.length;
  const selected=nearest(fill.points,centre);
  assert(selected>=0,'灯面缺少有效控制点');
  return {...fill,points:[fill.points[selected]],stations:Array(fill.positions.length/3).fill(0)};
}
// Small individual emitters for dot mode. A free pin with no fitted
// surface gets a wider lens in surface mode. No line spans an empty gap.
function bulbs(name,points,style,steps,fill,normalAt){
  const dir=/^(?:headlight|drlight|indicator_[lr]f)/.test(name)?1:-1;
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
    // Preserve the fitted panel's own normals. Free points stay at their
    // authored XYZ, rotating only the little disc around its centre.
    const n=idx===undefined?(normalAt?.(name,q)??[0,dir,0]):Array.from(fill.normals.subarray(idx,idx+3));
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
function preview(name,anchors,fill,style,normalAt){
  if(styleOf(style)==='dots')return {points:fill?.points??anchors};
  return {positions:fill?.positions??bulbs(name,anchors,style,8,undefined,normalAt).positions,points:[]};
}
function attach(lamps,style,options,normalAt){
  lamps.style=styleOf(style);
  const {uv,control}=outputOf(style,options===undefined&&lamps.style==='surface'?surfaceDefault:options);
  if(uv)lamps.surfaceUV=uv;
  if(control)lamps.controlMode=control;
  const dots=lamps.style==='dots',groups=Object.keys(lamps.points).filter(k=>
    lamps.parents[k]&&lamps.sources[k]!=='estimated'&&lamps.points[k].length);
  const free=k=>!lamps.surfaces[k]&&!lamps.fills?.[k];
  const total=groups.reduce((s,k)=>s+(dots||free(k)?lamps.points[k].length:0),0);
  // Respect the base LOD budget even for legacy hand-painted arrays.
  const steps=total<=1000?(dots?6:8):total<=2000?3:1;
  for(const k of groups){
    const fill=lamps.fills?.[k];
    if(!dots&&!fill&&!free(k))continue;
    const data=dots||!fill?bulbs(k,lamps.points[k],lamps.style,steps,fill,normalAt):
      control==='single'?singleStation(fill):continuous(fill);
    if(!lamps.fills)Object.defineProperty(lamps,'fills',{value:{}});
    lamps.fills[k]=data;
    lamps.points[k]=data.points;
    if(lamps.lenses&&(dots||!lamps.strips?.[k]))delete lamps.lenses[k];
    const meta=lamps.areas?.[k]??lamps.strips?.[k];
    if(meta){
      const s=data.stations;
      const interpolated=s.some((v,i)=>i%3&&s[i-1]!==v);
      Object.assign(meta,{stations:data.points.length,areaMm2:data.areaMm2,faces:data.faces,interpolated});
    }
    else (lamps.bulbs??={})[k]={faces:data.faces};
  }
}
module.exports={attach,preview,styleOf,continuous,bulbs,verifyOutput};
