'use strict';
// Work entirely in vehicle metres on the fitted, visible surface. Each island
// has its own perimeter, even if the game addresses them through a single node.
const loop=require('./lamp-loop.cjs');
const axes=[0,1,2],sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const unit=a=>{const n=Math.hypot(...a);return n>1e-10?a.map(v=>v/n):null};
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const key=p=>p.map(x=>Math.round(x*1e6)).join('/');
const at=(a,i)=>[a[3*i],a[3*i+1],a[3*i+2]];
const clamp=x=>Math.max(0,Math.min(1,x));
function area(loop,axis){
  const origin=loop[0];
  return loop.reduce((n,p,i)=>n+dot(cross(sub(p,origin),sub(loop[(i+1)%loop.length],origin)),axis),0)/2;
}
// Split at both the original corners and the arc-length stations. A station
// on the final edge must keep its terminal U, not wrap back to the first U.
function sides(paths,axis,depth,flare){
  const positions=[],normals=[],indices=[],lampUV=[],stations=[];
  const lip=new Map();
  function vertex(v,n,u,h,j){
    positions.push(...v);normals.push(...n);lampUV.push(u,h);stations.push(j);
  }
  for(const {loops,arc,count,start,length} of paths){
    const areas=loops.map(r=>area(r,axis)),step=length/(count-1);
    for(const [index,ring] of loops.entries()){
      if(Math.abs(areas[index])<1e-9)return;
      const inner=loops.length===2&&Math.abs(areas[index])<Math.abs(areas[1-index]);
      const reverse=inner!==(areas[index]<0);
      // Open the cavity on the viewing plane. The same bisector is used on
      // both sides of a corner, including the seam. An island with a hole
      // expands its outer rim and contracts the rim around the hole.
      const outward=ring.map((p,i)=>{
        const normal=unit(cross(axis,sub(ring[(i+1)%ring.length],p)));
        return normal?.map(v=>reverse?v:-v);
      });
      if(outward.some(v=>!v))return;
      const top=ring.map((p,i)=>{
        const prev=outward.at(i-1),next=outward[i];
        const bisector=unit(mix(prev,next,.5))??[0,0,0];
        // Bounded mitres keep very sharp ends from becoming spikes.
        const reach=flare/Math.max(.8,dot(bisector,next));
        const q=p.map((x,k)=>x+depth*axis[k]+reach*bisector[k]);
        lip.set(key(p),q);
        return q;
      });
      for(let i=0;i<ring.length;i++){
        const a=ring[i],b=ring[(i+1)%ring.length],dir=sub(b,a);
        const lo=top[i],hi=top[(i+1)%ring.length];
        const normal=unit(cross(mix(sub(lo,a),sub(hi,b),.5),dir));
        if(!normal)return;
        const n=reverse?normal.map(x=>-x):normal;
        let last;
        function add(s){
          const t=clamp((s-arc[i])/(arc[i+1]-arc[i])),j=start+Math.round(s/step);
          const k=positions.length/3;
          vertex(mix(a,b,t),n,s/length,0,j);vertex(mix(lo,hi,t),n,s/length,1,j);
          if(last!==undefined){
            if(reverse)indices.push(last,k,last+1,k,k+1,last+1);
            else indices.push(last,last+1,k,k,last+1,k+1);
          }
          last=k;
        }
        add(arc[i]);
        for(let j=Math.floor(arc[i]/step)+1;j<count-1&&j*step<arc[i+1]-1e-9;j++){
          if(j*step>arc[i]+1e-9)add(j*step);
        }
        add(arc[i+1]);
      }
    }
  }
  return {lip,walls:{positions:Float32Array.from(positions),normals:Float32Array.from(normals),
    indices:Uint32Array.from(indices),lampUV:Float32Array.from(lampUV),stations}};
}
// Distance to the real lip in 3D, including openings. Bow only the interior
// of the cover. Every perimeter point stays at the exact height of its wall.
function canopy(fill,paths,axis,lip,depth,width){
  const edges=[];
  for(const {loops} of paths)for(const ring of loops)for(const [i,a] of ring.entries()){
    const b=ring[(i+1)%ring.length],d=sub(b,a);
    edges.push({a,d,len2:dot(d,d),da:sub(lip.get(key(a)),a),db:sub(lip.get(key(b)),b),
      ring:loops.length===1?ring:null});
  }
  const points=[],map=new Map(),uv=[],ids=[],rim=[],normals=[];
  const {positions:v,indices:t,lampUV:src}=fill;
  let work=0;
  function node(p){
    const k=key(p);
    if(map.has(k))return map.get(k);
    const i=points.length;
    points.push(p);map.set(k,i);normals.push([0,0,0]);
    return i;
  }
  // Extend the rim displacement continuously over the lens. Project onto
  // full edge segments so that midpoint refinement cannot open the seam.
  function displacement(p){
    let best=Infinity,total=0,ring;
    const delta=[0,0,0];
    for(const edge of edges){
      const {a,d,len2,da,db}=edge;
      const x=p[0]-a[0],y=p[1]-a[1],z=p[2]-a[2],w=clamp((x*d[0]+y*d[1]+z*d[2])/len2);
      const e=(x-w*d[0])**2+(y-w*d[1])**2+(z-w*d[2])**2;
      if(e<1e-14)return {distance:0,delta:mix(da,db,w)};
      if(e<best){best=e;ring=edge.ring}
      const weight=1/(e*e);
      for(const k of axes)delta[k]+=weight*(da[k]+(db[k]-da[k])*w);
      total+=weight;
    }
    // A single enclosing ring admits mean value coordinates on the
    // viewing plane, avoiding creases across long, narrow triangles.
    // For an annular or singular projection retain the 3D edge weights.
    const distance=Math.sqrt(best);
    if(ring){
      const projected=ring.map(q=>{
        const d=sub(q,p),h=dot(d,axis);
        return d.map((x,k)=>x-h*axis[k]);
      });
      const lengths=projected.map(d=>Math.hypot(...d));
      const halves=projected.map((d,i)=>{
        const j=(i+1)%ring.length;
        return dot(cross(d,projected[j]),axis)/(lengths[i]*lengths[j]+dot(d,projected[j]));
      });
      let sum=0;
      const shift=[0,0,0];
      for(const [i,q] of ring.entries()){
        const weight=(halves.at(i-1)+halves[i])/lengths[i],outer=lip.get(key(q));
        sum+=weight;
        for(const k of axes)shift[k]+=weight*(outer[k]-q[k]);
      }
      const smooth=shift.map(x=>x/sum);
      if(Math.hypot(...smooth)<depth*1.5)return {distance,delta:smooth};
    }
    return {distance,delta:delta.map(x=>x/total)};
  }
  const raw=Array.from(t,j=>node(at(v,j)));
  if((work=points.length*edges.length)>4e6)return;
  for(const p of points)rim.push(displacement(p));
  // Simple imported strips may consist entirely of rim vertices. Introduce
  // shared edge midpoints in that case, keeping UV seams on separate corners.
  const refine=!rim.some(d=>d.distance>.0002)&&t.length<=3*1800;
  const cache=new Map();
  function corner(id,u,w){
    const k=id+'/'+u+'/'+w;
    if(cache.has(k))return cache.get(k);
    const i=uv.length/2;
    cache.set(k,i);ids.push(id);uv.push(u,w);
    return i;
  }
  const indices=[];
  for(let i=0;i<t.length;i+=3){
    const tri=axes.map(j=>corner(raw[i+j],src[2*t[i+j]],src[2*t[i+j]+1]));
    if(!refine){indices.push(...tri);continue}
    const [a,b,c]=tri,[ab,bc,ca]=tri.map((x,j)=>{
      const y=tri[(j+1)%3],m=node(mix(points[ids[x]],points[ids[y]],.5));
      return corner(m,(uv[2*x]+uv[2*y])/2,(uv[2*x+1]+uv[2*y+1])/2);
    });
    indices.push(a,ab,ca,ab,b,bc,ca,bc,c,ab,bc,ca);
  }
  if(work+(points.length-rim.length)*edges.length>4e6)return;
  while(rim.length<points.length)rim.push(displacement(points[rim.length]));
  const outer=points.map((p,i)=>{
    const {delta,distance}=rim[i],t=clamp((distance-.00001)/(width*.5));
    const rise=Math.min(.00095,depth*.16)*t*(2-t);
    return p.map((x,k)=>x+delta[k]+rise*axis[k]);
  });
  // Very thin triangles around inserted stations can invert when their
  // endpoints move different distances. Project the signed-area constraint
  // back into the viewing plane, never moving a rim or changing the depth.
  const constraints=[];
  for(let i=0;i<indices.length;i+=3){
    const group=axes.map(k=>ids[indices[i+k]]),[a,b,c]=group.map(j=>points[j]);
    const signed=dot(cross(sub(b,a),sub(c,a)),axis);
    if(signed<0)group.reverse();
    if(group.some(j=>rim[j].distance>.00001))constraints.push([group,Math.abs(signed)*.12]);
  }
  for(let pass=0;pass<32;pass++){
    let changes=0;
    for(const [group,min] of constraints){
      const [a,b,c]=group.map(j=>outer[j]),deficit=min-dot(cross(sub(b,a),sub(c,a)),axis);
      if(deficit<=1e-12)continue;
      const grad=group.map((id,k)=>rim[id].distance>.00001?
        cross(sub(outer[group[(k+1)%3]],outer[group[(k+2)%3]]),axis):[0,0,0]);
      const norm=grad.reduce((s,v)=>s+dot(v,v),0);
      if(norm<1e-14)continue;
      const step=Math.min(deficit/norm,.0005/Math.sqrt(norm));
      for(const k of axes)for(const j of axes)outer[group[k]][j]+=step*grad[k][j];
      changes++;
    }
    if(!changes)break;
  }
  // Accumulate area-weighted normals across UV splits without overwriting
  // the independent normals of the two vertical faces sharing a corner.
  for(let i=0;i<indices.length;i+=3){
    const group=axes.map(k=>ids[indices[i+k]]),[a,b,c]=group.map(j=>outer[j]);
    const n=cross(sub(b,a),sub(c,a));
    if(dot(n,axis)<0){
      [indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
      for(const k of axes)n[k]*=-1;
    }
    for(const j of group)for(const k of axes)normals[j][k]+=n[k];
  }
  return {positions:Float32Array.from(ids.flatMap(j=>outer[j])),
    normals:Float32Array.from(ids.flatMap(j=>unit(normals[j])??axis)),
    indices:Uint32Array.from(indices),lampUV:Float32Array.from(uv)};
}
function fit(fill,name,density,limit,force=false,settings=[],guide){
  if(!fill?.lampUV||!fill.normals||!fill.faces||fill.faces>4096||
    !Number.isFinite(fill.areaMm2)||fill.areaMm2<=0)return;
  const plan=loop.fit(fill,density,limit,settings,guide);
  if(!plan)return;
  const {paths,points,stations}=plan;
  const length=paths.reduce((s,p)=>s+p.loops.reduce((sum,ring)=>sum+
    ring.reduce((v,q,i)=>v+Math.hypot(...sub(q,ring[(i+1)%ring.length])),0),0),0);
  const width=2*fill.areaMm2*1e-6/length;
  // Wide panels, isolated pixels and tiny bevels need their original pass.
  if(!force&&(width<.001||width>.04||length<.09||length<width*6||paths.length>32))return;
  const axis=unit(fill.coverDirection??[0,/^(drlight|indicator_[lr]f)/.test(name)?1:-1,0]);
  if(!axis)return;
  // The reference narrow channel is about as deep as it is wide. Bound
  // extrapolation to keep a broad aftermarket strip inside its housing.
  const depth=Math.max(.0025,Math.min(.0058,width));
  // Measured reference: ~4 mm of lateral opening per edge on a 5.6 mm
  // floor. Limit both the slope and the extension for narrow aftermarket LEDs.
  const flare=Math.min(.004,width*.70,depth*.62);
  const section=sides(paths,axis,depth,flare);
  if(!section)return;
  const {walls,lip}=section;
  const cover=canopy(fill,paths,axis,lip,depth,width);
  if(!cover||[walls,cover].some(p=>!p.positions.every(x=>Math.abs(x)<4)))return;
  const tube={walls,cover},result={...fill,points,stations,tube};
  delete result.visible;
  const report={mode:'strip',emitter:'tube',islands:paths.length,sourceStations:fill.points.length,
    stations:points.length,maxSpan:1,depthMm:depth*1000,openingAxis:axis,flareMm:flare*1000,
    wallFaces:walls.indices.length/3,coverFaces:0,
    paths:paths.map(({kind,start,count,length,vertices,paired,ring,seam,reverse})=>
      ({kind,start,count,length,vertices,paired,ring,seam,reverse}))};
  return {fill:result,report};
}
module.exports={fit};
