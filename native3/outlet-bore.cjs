'use strict';
// A rolled or bevelled mouth may have no sharp contour. Follow the connected
// walls from the open end of the bore, not a normal on the slash-cut face.
const delta=(p,q)=>p.map((x,i)=>x-q[i]);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const length=p=>Math.hypot(...p);

// Only a complete, unbranched ring advancing from the previous one counts.
// Do not turn a connected bumper, a spoke or a cap into a tube wall.
function nextRing(ring,seen,neighbors){
  const next=new Set();
  for(const i of ring){
    let joined=false;
    for(const j of neighbors[i]){
      if(seen.has(j))continue;
      joined=true;
      next.add(j);
      if(next.size>192)return;
    }
    if(!joined)return;
  }
  if(next.size<8)return;
  const start=next.values().next().value,path=[];
  let prior=-1,current=start;
  do {
    const adj=neighbors[current].filter(i=>next.has(i));
    if(adj.length!==2||path.length>=next.size)return;
    path.push(current);
    const k=adj[0]===prior?adj[1]:adj[0];
    prior=current;current=k;
  } while(current!==start);
  if(path.length===next.size)return path;
}
function section(points,indices,seed){
  const center=[0,0,0];
  let perimeter=0,prev=points[indices.at(-1)];
  for(const i of indices){
    const p=points[i],d=length(delta(p,prev));
    for(let k=0;k<3;k++)center[k]+=(prev[k]+p[k])*d*.5;
    perimeter+=d;prev=p;
  }
  for(let k=0;k<3;k++)center[k]/=perimeter;
  const offset=delta(center,seed.center),depth=length(offset);
  if(!(depth>0&&depth<Math.min(.6,16*seed.radius)))return;
  const direction=offset.map(x=>x/depth);
  if(dot(direction,seed.direction)<.92)return;
  // A sloped lip is elliptical in its own plane. Measure its minimum and
  // maximum radius perpendicular to the bore instead.
  const radii=indices.map(i=>{
    const v=delta(points[i],center),axial=dot(v,direction);
    return Math.sqrt(Math.max(0,dot(v,v)-axial*axial));
  });
  const lo=Math.min(...radii),hi=Math.max(...radii);
  if(lo<.68*seed.inner||hi>1.55*seed.radius||lo<.75*hi)return;
  return {center,direction,depth,radius:hi};
}
function profiles(points,edges,size){
  let neighbors,remaining=65536;
  return (seed,loop)=>{
    if(seed.inner<.77*seed.radius||remaining<=0||edges.size>300000)return;
    // Start at a boundary, not each of the many interior bevel contours.
    for(let j=0;j<loop.length;j++){
      const a=loop[j],b=loop[(j+1)%loop.length];
      if(edges.get(Math.min(a,b)*size+Math.max(a,b)).cosine!==undefined)return;
    }
    if(!neighbors){
      neighbors=Array.from({length:points.length},()=>[]);
      for(const {a,b} of edges.values()){neighbors[a].push(b);neighbors[b].push(a)}
    }
    const seen=new Set(loop);
    let ring=loop,best;
    for(let step=0;step<48;step++){
      if((remaining-=ring.length)<0)return;
      ring=nextRing(ring,seen,neighbors);
      if(!ring)return;
      for(const i of ring)seen.add(i);
      const cut=section(points,ring,seed);
      if(!cut)return;
      // A folded lip reaches its furthest section and turns back down the
      // outside. A shallow eyelet or an annular decal cannot establish depth.
      if(best&&best.depth-cut.depth>.32*seed.radius){
        if(best.depth>=1.5*seed.radius&&cut.radius>seed.inner*1.02)return best;
        return;
      }
      if(!best||cut.depth>best.depth)best=cut;
    }
  };
}
module.exports={profiles};
