'use strict';
// Work in vehicle metres. A source picked on the model is lifted 2.5 mm.
// Allow a little more depth on lamp meshes than on unlabelled bodywork.
const lensRange=.012,skinRange=.004;
function boxDistance(q,b){
  const x=Math.max(0,b[0]-q[0],q[0]-b[3]),y=Math.max(0,b[1]-q[1],q[1]-b[4]),z=Math.max(0,b[2]-q[2],q[2]-b[5]);
  return x*x+y*y+z*z;
}
function edgeDistance(x,y,z,u,v,w){
  const t=Math.max(0,Math.min(1,(x*u+y*v+z*w)/(u*u+v*v+w*w)));
  return (x-t*u)**2+(y-t*v)**2+(z-t*w)**2;
}
// Distance to the triangle, including its three edges. Nearest-vertex
// searches miss wide lenses and snap to the wrong side of a corner.
function consider(hit,q,p,idx,i){
  const a=3*idx[i],b=3*idx[i+1],c=3*idx[i+2];
  const x=q[0]-p[a],y=q[1]-p[a+1],z=q[2]-p[a+2];
  const ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2];
  const vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2];
  const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
  const h=nx*nx+ny*ny,n=h+nz*nz;
  // Reject degenerate triangles and nearly horizontal shelves/lens rims.
  if(!(n>1e-20&&h>=n*.25))return;
  let d=(x*nx+y*ny+z*nz)**2/n;
  if(d>=hit.distance)return;
  const s=(y*vz-z*vy)*nx+(z*vx-x*vz)*ny+(x*vy-y*vx)*nz;
  const t=(uy*z-uz*y)*nx+(uz*x-ux*z)*ny+(ux*y-uy*x)*nz;
  if(s<0||t<0||s+t>n){
    d=Math.min(edgeDistance(x,y,z,ux,uy,uz),edgeDistance(x,y,z,vx,vy,vz),
      edgeDistance(x-ux,y-uy,z-uz,vx-ux,vy-uy,vz-uz));
  }
  if(d>=hit.distance)return;
  // Double-sided and mirrored GLB meshes can have either winding. Orient
  // a side-facing panel away from the centreline; otherwise use its end.
  const sign=Math.abs(nx)>Math.abs(ny)&&Math.abs(q[0])>.01?nx*q[0]:ny*hit.end;
  if(!sign)return;
  const scale=Math.sign(sign)/Math.sqrt(n);
  hit.distance=d;hit.normal=[nx*scale||0,ny*scale||0,nz*scale||0];
}

// Split only branches that a point actually reaches. Reuse them for every
// other source and preview edit, and keep the model's index order untouched.
function branch(mesh,begin,end){
  const {positions:p,indices:idx,order}=mesh;
  const bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(let j=begin;j<end;j++){
    const start=order[j];
    for(let i=start;i<start+3;i++){
      const k=3*idx[i];
      for(let a=0;a<3;a++){
        const v=p[k+a];
        if(v<bounds[a])bounds[a]=v;
        if(v>bounds[a+3])bounds[a+3]=v;
      }
    }
  }
  return {begin,end,bounds};
}
function split(mesh,node){
  const {positions:p,indices:idx,order}=mesh,{begin,end,bounds:b}=node;
  let axis=0;
  for(let i=1;i<3;i++)if(b[i+3]-b[i]>b[axis+3]-b[axis])axis=i;
  const mid=(b[axis]+b[axis+3])*1.5;
  let pivot=begin;
  for(let j=begin;j<end;j++){
    const i=order[j];
    if(p[idx[i]*3+axis]+p[idx[i+1]*3+axis]+p[idx[i+2]*3+axis]<mid){
      order[j]=order[pivot];order[pivot++]=i;
    }
  }
  if(Math.min(pivot-begin,end-pivot)<(end-begin)/8)pivot=(begin+end)>>>1;
  node.left=branch(mesh,begin,pivot);node.right=branch(mesh,pivot,end);
}
function visit(mesh,node,q,hit){
  if(boxDistance(q,node.bounds)>=hit.distance)return;
  const {begin,end}=node;
  if(end-begin<=24){
    for(let i=begin;i<end;i++)consider(hit,q,mesh.positions,mesh.indices,mesh.order[i]);
    return;
  }
  if(!node.left)split(mesh,node);
  const {left,right}=node;
  const first=boxDistance(q,left.bounds)<=boxDistance(q,right.bounds);
  visit(mesh,first?left:right,q,hit);visit(mesh,first?right:left,q,hit);
}
function normalLookup(parts){
  const lights=[],skin=[];
  for(const part of parts){
    const {positions,indices,bounds,role,link}=part;
    if(!indices?.length||part.lampDuplicate||part.coverRole==='exclude'||/^wheel_|^steering/.test(link))continue;
    const light=role==='车灯'||part.lampEmitter||part.lampCore||part.sourceLens;
    if(!light&&(part.pane||['车轮','内饰','排气','玻璃'].includes(role)))continue;
    (light?lights:skin).push({positions,indices,bounds});
  }
  function nearest(meshes,q,end,range){
    const hit={distance:range*range,end};
    for(const mesh of meshes){
      if(mesh.bounds&&boxDistance(q,mesh.bounds)>=hit.distance)continue;
      if(!mesh.root){
        const n=mesh.indices.length/3;
        mesh.order=new Uint32Array(n);
        for(let i=0;i<n;i++)mesh.order[i]=3*i;
        mesh.root=branch(mesh,0,n);
      }
      visit(mesh,mesh.root,q,hit);
    }
    return hit.normal;
  }
  return (name,q)=>{
    const end=/^(?:headlight|drlight|indicator_[lr]f)/.test(name)?1:-1;
    return nearest(lights,q,end,lensRange)??nearest(skin,q,end,skinRange);
  };
}
module.exports={normalLookup};
