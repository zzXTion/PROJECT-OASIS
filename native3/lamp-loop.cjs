'use strict';
// Vehicle metres throughout. Position welding is for topology only. Leave the
// original floor's per-corner normals, UV seams and triangle list untouched.
const assert=require('node:assert/strict');
const eps=1e-5;
const dist2=(p,q)=>(p[0]-q[0])**2+(p[1]-q[1])**2+(p[2]-q[2])**2;
const mix=(p,q,t)=>p.map((x,k)=>x+(q[k]-x)*t);
const compare=(p,q)=>Math.abs(p[0])-Math.abs(q[0])||p[2]-q[2]||p[1]-q[1]||p[0]-q[0];
function connect(edges,a,b){
  const key=a<b?a+'/'+b:b+'/'+a;
  const edge=edges.get(key);
  if(!edge){edges.set(key,{a,b,count:1});return true}
  return ++edge.count===2;
}
// A centreline sample or clipped patch can split the edge of just one of
// two neighbours. Split the other edge at the same T junction before
// counting boundary incidence, or a shared diagonal becomes two false rims.
function boundary(vertices,edges,join){
  const free=[...edges.values()].filter(e=>e.count===1);
  const ends=new Set(free.flatMap(({a,b})=>[a,b]));
  const byAxis=[0,1,2].map(k=>[...ends].sort((i,j)=>vertices[i][k]-vertices[j][k]));
  const cleaned=new Map();
  let work=0;
  for(const {a,b} of free){
    const p=vertices[a],q=vertices[b],d=q.map((x,k)=>x-p[k]),length2=dist2(p,q);
    const k=d.map(Math.abs).indexOf(Math.max(...d.map(Math.abs))),list=byAxis[k];
    const min=Math.min(p[k],q[k])-eps,max=Math.max(p[k],q[k])+eps;
    let lo=0,hi=list.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(vertices[list[mid]][k]<min)lo=mid+1;
      else hi=mid;
    }
    const cuts=[[0,a],[1,b]];
    for(let i=lo;i<list.length&&vertices[list[i]][k]<=max;i++){
      if(++work>2e6)return;
      const j=list[i];
      if(j===a||j===b)continue;
      const r=vertices[j],t=d.reduce((s,x,l)=>s+(r[l]-p[l])*x,0)/length2;
      if(t<=0||t>=1||dist2(mix(p,q,t),r)>eps*eps)continue;
      cuts.push([t,j]);
    }
    cuts.sort((x,y)=>x[0]-y[0]);
    for(let i=1;i<cuts.length;i++){
      const x=cuts[i-1][1],y=cuts[i][1];
      if(!connect(cleaned,x,y))return;
      join(x,y);
    }
  }
  // A return lip can face away from the viewing plane. Surface selection
  // flips some of its triangles, so reconstruct undirected loops first.
  const adjacent=new Map();
  for(const {a,b,count} of cleaned.values())if(count===1){
    for(const [i,j] of [[a,b],[b,a]]){
      if(!adjacent.has(i))adjacent.set(i,[]);
      adjacent.get(i).push(j);
    }
  }
  const loops=[];
  for(const neighbours of adjacent.values())if(neighbours.length!==2)return;
  while(adjacent.size){
    const start=adjacent.keys().next().value,ring=[];
    let i=start,first=0,previous;
    do{
      if(!adjacent.has(i))return;
      if(ring.length&&compare(vertices[i],vertices[ring[first]])<0)first=ring.length;
      ring.push(i);
      const [a,b]=adjacent.get(i);adjacent.delete(i);
      const next=a===previous?b:a;
      previous=i;i=next;
    }while(i!==start);
    if(ring.length<3)return;
    const ordered=ring.slice(first).concat(ring.slice(0,first));
    loops.push(compare(vertices[ordered[1]],vertices[ordered.at(-1)])>0?
      [ordered[0],...ordered.slice(1).reverse()]:ordered);
  }
  return loops;
}
// Match the two boundaries by the least squared 3-D pairing cost. Two
// distant end caps of a long sleeve do not describe a narrow annular lamp.
function middle(a,b){
  const n=a.length;
  if(b.length!==n||n>1536)return;
  let cost=Infinity,paired;
  for(const sign of [1,-1])for(let offset=0;offset<n;offset++){
    let d=0;
    for(let i=0;i<n&&d<cost;i++)d+=dist2(a[i],b[(offset+sign*i+n)%n]);
    if(d<cost){cost=d;paired=a.map((_,i)=>b[(offset+sign*i+n)%n])}
  }
  if(!paired||a.some((p,i)=>dist2(p,paired[i])>.055**2))return;
  return {kind:'middle',loops:[a,paired],curve:a.map((p,i)=>mix(p,paired[i],.5))};
}
// At 100% the step is 10 mm. Keep at least two intervals at low density
// so the same seam still has a leading and a trailing side.
const intervals=(length,density)=>Math.max(2,Math.floor(length*density));
function sample(curve,density=100,limit=2048){
  if(curve.length<3||!Number.isInteger(density)||density<10||density>100)return;
  const arc=[0];
  for(let i=0;i<curve.length;i++){
    const d=Math.sqrt(dist2(curve[i],curve[(i+1)%curve.length]));
    if(!Number.isFinite(d)||d<1e-7)return;
    arc.push(arc.at(-1)+d);
  }
  const length=arc.at(-1),count=intervals(length,density)+1;
  if(length<.02||count>Math.min(limit,2048))return;
  const points=[];
  let edge=0;
  for(let j=0;j<count-1;j++){
    const s=j*length/(count-1);
    while(s>arc[edge+1])edge++;
    points.push(mix(curve[edge],curve[(edge+1)%curve.length],(s-arc[edge])/(arc[edge+1]-arc[edge])));
  }
  points.push(curve[0].slice());
  return {length,count,arc,points};
}
function controls(value={},vertices,paired){
  assert(value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).every(k=>k==='ring'||k==='seam'||k==='reverse'),'invalid lamp path setting');
  const {seam=0,reverse=false,ring='auto'}=value;
  assert(Number.isInteger(seam)&&seam>=0&&seam<vertices,'灯带接缝顶点已超出范围，请重新选择');
  assert(typeof reverse==='boolean'&&(ring==='auto'||paired&&(ring==='inner'||ring==='outer')),
    '灯带路径方向或双环选择无效');
  return {seam,reverse,ring};
}
// The norm of the vector area is invariant to axis swaps, reversed
// winding and mirrored imports.
function outside([a,b]){
  const vector=ring=>{
    const v=[0,0,0];
    for(let i=0;i<ring.length;i++){
      const p=ring[i],q=ring[(i+1)%ring.length];
      for(let j=0;j<3;j++)v[j]+=p[(j+1)%3]*q[(j+2)%3]-p[(j+2)%3]*q[(j+1)%3];
    }
    return v;
  };
  const va=vector(a),vb=vector(b);
  return Math.hypot(...va)>Math.hypot(...vb)?0:1;
}
function orient(path,settings){
  const vertices=path.curve.length,paired=path.loops.length===2;
  const {seam,reverse,ring}=controls(settings??{},vertices,paired);
  // Both walls follow the chosen parameterisation, including when only
  // one boundary provides the catalogue points. Keep the seam at both ends.
  const reorder=values=>values.map((_,i)=>values[(seam+(reverse?-i:i)+vertices)%vertices]);
  if(ring!=='auto'){
    const outer=outside(path.loops);
    path.curve=path.loops[ring==='outer'?outer:1-outer];
    path.kind='edge';
  }
  Object.assign(path,{seam,reverse,ring,vertices,paired,loops:path.loops.map(reorder),curve:reorder(path.curve)});
}
function fit(fill,density=100,limit=2048,settings=[],guide){
  const {indices,positions}=fill;
  if(!indices?.length||indices.length%3||!positions?.length||positions.length%3||
    !Number.isInteger(density)||density<10||density>100||!Number.isInteger(limit)||limit<3)return;
  const vertices=[],seen=new Map(),parents=[],ids=[],edges=new Map();
  function root(i){
    while(parents[i]!==i)i=parents[i]=parents[parents[i]];
    return i;
  }
  function join(a,b){parents[root(b)]=root(a)}
  for(let i=0;i<positions.length;i+=3){
    const p=[positions[i],positions[i+1],positions[i+2]];
    if(p.some(x=>!Number.isFinite(x)||Math.abs(x)>4))return;
    const key=p.map(x=>Math.round(x/eps)).join('/');
    if(!seen.has(key)){
      seen.set(key,vertices.length);parents.push(vertices.length);vertices.push(p);
    }
    ids.push(seen.get(key));
  }
  const used=new Set(),faces=new Set();
  for(let i=0;i<indices.length;i+=3){
    const a=ids[indices[i]],b=ids[indices[i+1]],c=ids[indices[i+2]];
    if(a===undefined||b===undefined||c===undefined||a===b||b===c||a===c)return;
    const face=[a,b,c].sort((x,y)=>x-y).join('/');
    if(faces.has(face))return;
    faces.add(face);
    if(!connect(edges,a,b)||!connect(edges,b,c)||!connect(edges,c,a))return;
    join(a,b);join(a,c);used.add(a);
  }
  const rings=boundary(vertices,edges,join);
  if(!rings?.length)return;
  const islands=new Map([...used].map(i=>[root(i),[]]));
  for(const ring of rings)islands.get(root(ring[0])).push(ring.map(i=>vertices[i]));
  const points=[],paths=[],owners=new Map();
  for(const [id,loops] of islands){
    if(!loops.length||loops.length>2)return;
    loops.sort((a,b)=>compare(a[0],b[0]));
    const path=loops.length===2?middle(...loops):{kind:'edge',loops,curve:loops[0]};
    if(!path)return;
    paths.push(path);owners.set(id,path);
  }
  // Deterministic seam and component order, independent of imported triangle
  // order. A duplicated terminal position must keep its own address.
  paths.sort((a,b)=>compare(a.curve[0],b.curve[0]));
  assert(Array.isArray(settings)&&settings.length<=paths.length,'灯带分段数量已变化，请重新选择路径');
  for(const [index,path] of paths.entries()){
    orient(path,settings[index]??guide?.(path.curve));
    const fit=sample(path.curve,density,Math.min(limit,2048)-points.length);
    if(!fit)return;
    Object.assign(path,{start:points.length,length:fit.length,arc:fit.arc,count:fit.count});
    points.push(...fit.points);
  }
  // Only the reduced floor needs UV15. Keep interpolation local even across
  // the middle of an extremely narrow folded strip, or at the return seam.
  const near=vertices.map((p,i)=>{
    const path=owners.get(root(i));
    if(!path)return 0;
    let pick=path.start;
    for(let j=pick+1;j<path.start+path.count-1;j++)if(dist2(p,points[j])<dist2(p,points[pick]))pick=j;
    return pick;
  });
  const stations=ids.map(i=>near[i]),assigned=new Set();
  for(let i=0;i<indices.length;i+=3){
    const tri=[indices[i],indices[i+1],indices[i+2]],local=tri.map(v=>near[ids[v]]);
    const {start,count}=owners.get(root(ids[tri[0]]));
    if(local.includes(start+count-2)&&!local.includes(start+1))
      for(let j=0;j<3;j++)if(local[j]===start)local[j]=start+count-1;
    if(Math.max(...local)-Math.min(...local)>1){
      const score=j=>tri.reduce((s,v)=>s+dist2(vertices[ids[v]],points[j]),0);
      local.fill(local.reduce((a,b)=>score(a)<=score(b)?a:b));
    }
    // Fitted meshes duplicate each corner. For an indexed source never
    // overwrite an address already used on another triangle.
    for(let j=0;j<3;j++)if(!assigned.has(tri[j])){
      assigned.add(tri[j]);stations[tri[j]]=local[j];
    }
  }
  return {paths,points,stations};
}
function verify(points,record,density=100,settings){
  assert(Array.isArray(record.paths)&&record.paths.length>0&&record.paths.length===record.islands,
    'missing lamp paths');
  assert(settings===undefined||Array.isArray(settings)&&settings.length<=record.paths.length,'invalid lamp path settings');
  let cursor=0;
  for(const [index,path] of record.paths.entries()){
    const {kind,start,count,length,vertices,paired,ring,seam,reverse}=path;
    assert(Number.isInteger(vertices)&&vertices>=3&&typeof paired==='boolean'&&
      kind===(paired&&ring==='auto'?'middle':'edge'),'invalid lamp path topology');
    const expected=controls(settings===undefined?{seam,reverse,ring}:settings[index]??{},vertices,paired);
    assert(ring===expected.ring&&seam===expected.seam&&reverse===expected.reverse,'changed lamp path settings');
    assert((kind==='edge'||kind==='middle')&&start===cursor&&Number.isFinite(length)&&length>=.02&&
      count===intervals(length,density)+1&&cursor+count<=points.length,'invalid lamp path range');
    const end=start+count-1;
    assert(dist2(points[start],points[end])<1e-16,'open lamp path seam');
    for(let j=start;j<end;j++)assert(dist2(points[j],points[j+1])<=(length/(count-1)+1e-6)**2,
      'lamp sample jumps across path');
    cursor+=count;
  }
  assert(cursor===points.length&&record.stations===cursor,'incomplete lamp path catalogue');
}
module.exports={fit,verify,sample,middle};
