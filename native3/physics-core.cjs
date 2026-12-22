'use strict';
// A low, continuous hull under the detailed surface. The same 32 body
// stations are extracted from the clipped triangles on both quality levels.
const axes=[0,1,2],f=Math.fround;
const seq=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
const quantile=(a,t)=>a.slice().sort((x,y)=>x-y)[Math.floor((a.length-1)*t)];
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));

// Bottom and roof share a counterclockwise footprint. An affine roof keeps
// all six top corners on one plane, including the two bumper tips.
function triangles(){
  const faces=[];
  for(let i=1;i<5;i++)faces.push([0,i+1,i],[6,6+i,7+i]);
  for(let i=0;i<6;i++){
    const j=(i+1)%6;
    faces.push([i,j,6+j],[i,6+j,6+i]);
  }
  return faces;
}
function inset(ring,margin){
  // Each edge's inward unit normal gives the distance to that side.
  const normals=ring.map(([x,y],i)=>{
    const [a,b]=ring[(i+1)%6],len=Math.hypot(a-x,b-y);
    return [(y-b)/len,(a-x)/len];
  });
  return ring.map(([x,y],i)=>{
    const [a,b]=normals[(i+5)%6],[c,d]=normals[i];
    const scale=margin/(1+a*c+b*d);
    return [x+scale*(a+c),y+scale*(b+d)];
  });
}
// Integrate the closed shell as signed tetrahedra about its local origin.
// Use central rather than origin moments for each child of the composite.
function moments({outer,faces}){
  let volume=0;
  const mean=[0,0,0],square=[0,0,0];
  for(const face of faces){
    const [a,b,c]=face.map(i=>outer[i]);
    const v=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+
      a[2]*(b[0]*c[1]-b[1]*c[0]))/6;
    volume+=v;
    for(const k of axes){
      const sum=a[k]+b[k]+c[k];
      mean[k]+=v*sum/4;
      square[k]+=v*(sum*sum+a[k]**2+b[k]**2+c[k]**2)/20;
    }
  }
  const centroid=mean.map(x=>x/volume);
  const variance=square.map((x,k)=>x/volume-centroid[k]**2);
  const inertia=axes.map(k=>variance[(k+1)%3]+variance[(k+2)%3]);
  return {volume,centroid,inertia};
}
function fitCore(owner,cells,ny,nz,ground){
  const [lo,hi]=owner.bounds,height=hi[2]-lo[2],length=hi[1]-lo[1];
  // A sheet, line, or disconnected collection of props has no useful
  // load-bearing interior. It retains its original collision primitives.
  if(height<.06||length<.3||hi[0]-lo[0]<.1)return null;
  const rows=seq(32,()=>({left:Infinity,right:-Infinity,rear:Infinity,front:-Infinity,
    bottom:Infinity,top:-Infinity}));
  for(const {box:[a,b],y,z} of cells){
    // The lower nine of sixteen bands exclude roof, mirrors and high wings.
    if(z*16>=nz*9)continue;
    const r=rows[Math.floor(y*32/ny)];
    r.left=Math.min(r.left,a[0]);r.right=Math.max(r.right,b[0]);
    r.rear=Math.min(r.rear,a[1]);r.front=Math.max(r.front,b[1]);
    r.bottom=Math.min(r.bottom,a[2]);r.top=Math.max(r.top,b[2]);
  }
  const belt=rows.filter(r=>r.right>r.left);
  if(belt.length<24)return null;
  const rear=belt[0].rear,front=belt[belt.length-1].front,span=front-rear;
  if(span<.85*length)return null;
  const middle=belt.slice(3,-3);
  const x=quantile(middle.map(r=>(r.left+r.right)/2),.5);
  const width=quantile(middle.map(r=>Math.min(x-r.left,r.right-x)),.2)*.98;
  if(width<.04)return null;
  // The end that narrows more gets a longer bevel. Prefer an inscribed
  // shoulder to projecting the full body width onto a splitter or a wing.
  function shoulder(rows,frontEnd){
    let depth=span*.02;
    for(const r of rows.slice(0,7)){
      const visible=Math.min(x-r.left,r.right-x);
      if(visible>=width)break;
      const distance=frontEnd?front-r.rear:r.front-rear;
      depth=Math.max(depth,distance*width/Math.max(.1*width,visible));
    }
    return Math.min(depth,.24*span);
  }
  const nose=belt[belt.length-1],tail=belt[0];
  const fy=front-shoulder(belt.slice().reverse(),true),ry=rear+shoulder(belt,false);
  const floor=Math.max(lo[2],Math.min(nose.bottom,lo[2]+height*.08),
    quantile(middle.map(r=>r.bottom),.5),ground+Math.min(.035,.07*height));
  const cap=r=>clamp(r.top,floor+.22*height,lo[2]+.56*height);
  const topF=cap(nose),topR=cap(tail),slope=(topF-topR)/span;
  const depth=Math.min(topF,topR)-floor;
  if(depth<.025)return null;
  const center=[x,(rear+front)/2,(floor+Math.max(topF,topR))/2];
  const local=center.map((t,k)=>f(t-owner.position[k])),pos=local.map((t,k)=>f(t+owner.position[k]));
  const ring=[[x,front],[x-width,fy],[x-width,ry],[x,rear],[x+width,ry],[x+width,fy]];
  const margin=Math.min(.04,.18*depth,.15*width,.05*span);
  const levels=(polygon,m)=>[0,1].flatMap(upper=>polygon.map(([a,b])=>[
    a-pos[0],b-pos[1],(upper?topR+slope*(b-rear)-m*Math.hypot(1,slope):floor+m)-pos[2]
  ]));
  const core={outer:levels(ring,0),inner:levels(inset(ring,margin),margin),faces:triangles(),margin};
  const ext=axes.map(k=>f(Math.max(...core.outer.map(p=>Math.abs(p[k])))));
  const box=[-1,1].map(sign=>pos.map((t,k)=>t+sign*ext[k]));
  const props=moments(core),com=props.centroid.map((t,k)=>t+pos[k]);
  return {slot:0,owner,type:0x4304,pos,local,ext,box,core,...props,com};
}

// Advance through adjacent Y slabs while the patch fits their union.
// Allow a 5 mm height discontinuity between consecutive splitter sections,
// without changing the car's lowest point, width or front/back limits.
function covered(a,b,regions,core,start,sign,size,limit){
  const seam=.005;
  const rows=[];
  for(const t of regions){
    if(t[0][2]>=b[2]||t[1][2]<=a[2])continue;
    const walls=t.profile?.sides;
    if((walls?Math.max(...walls[0]):t[0][0])>a[0]+1e-6||
      (walls?Math.min(...walls[1]):t[1][0])<b[0]-1e-6)continue;
    const from=sign*(t[sign<0?1:0][1]-start),to=sign*(t[sign<0?0:1][1]-start);
    if(from<limit&&to>size)rows.push({from,to,lo:t[0][2],hi:t[1][2]});
  }
  rows.sort((a,b)=>a.lo-b.lo);
  const stops=rows.flatMap(r=>[r.from,r.to]).filter(v=>v>size&&v<limit);
  stops.push(limit);
  let reach=size;
  for(const to of stops.sort((a,b)=>a-b)){
    if(to<=reach+1e-6)continue;
    let z=a[2];
    for(const row of rows){
      if(row.lo>z+seam)break;
      if(row.from<=reach+1e-6&&row.to>=to-1e-6)z=Math.max(z,row.hi);
    }
    // The convex core can bridge a seam if all eight corners are inside.
    if((z===a[2]||z<b[2]-seam)&&![reach,to].every(t=>[a[2],b[2]].every(h=>{
      const span=section(core,start+sign*t,h);
      return span&&span[0]<=a[0]&&span[1]>=b[0];
    })))break;
    reach=to;
  }
  return reach;
}
// Extend a short bumper patch into the body. Keep sharp tapers intact.
// A shallow longitudinal bevel can be squared off within its existing
// bounding box, never extending that box sideways, vertically or forward.
function overlapEnds(regions,core,maxFraction=.3){
  const rear=core.box[0][1],front=core.box[1][1],length=front-rear;
  return regions.map(box=>{
    const [a,b]=box,size=b[1]-a[1];
    if(size<=.008||size>=length*.18)return box;
    const alongY=box.profile?.k===1;
    if(alongY&&box.profile.sides.some(([l,h])=>Math.abs(l-h)>.040001))return box;
    const forward=b[1]>front-length*.12;
    if(!forward&&a[1]>=rear+length*.12)return box;
    const end=forward?0:1,sign=forward?-1:1;
    const start=box[1-end][1];
    const reach=covered(a,b,regions,core,start,sign,size,maxFraction*length);
    if(reach<=size+1e-5)return box;
    const extended=[a.slice(),b.slice()];
    extended[end][1]=start+sign*reach;
    if(!alongY)extended.profile=box.profile;
    const width=alongY?box.profile.sides.reduce((d,[l,h],i)=>d+(i?1:-1)*(l+h)/2,0):b[0]-a[0];
    extended.originalLength=alongY?size*width/(b[0]-a[0]):size;
    return extended;
  });
}

// World-space section for the independent silhouette measurement.
function section(s,y,z){
  const p=s.core.outer,t=y-s.pos[1],u=z-s.pos[2];
  if(t<p[3][1]||t>p[0][1]||u<p[0][2])return null;
  const roof=p[9][2]+(p[6][2]-p[9][2])*(t-p[3][1])/(p[0][1]-p[3][1]);
  if(u>roof)return null;
  const fraction=Math.min(1,(p[0][1]-t)/(p[0][1]-p[1][1]),(t-p[3][1])/(p[2][1]-p[3][1]));
  return [1,5].map(i=>s.pos[0]+p[0][0]+(p[i][0]-p[0][0])*fraction);
}
module.exports={fitCore,overlapEnds,section,moments};
