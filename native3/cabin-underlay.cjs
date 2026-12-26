'use strict';
// Contact queries for the opaque atlas. Work in converted vehicle metres,
// before LOD or render-only UV splitting. Include other movers as blockers.
// A nearby surface through a door, an instrument cover or glass is not a
// reliable background even if its projection overlaps a label.
const EPS=1e-6;
function frame(p,j){
  const {positions:v,indices:f,normals:n}=p,a=f[j]*3,b=f[j+1]*3,c=f[j+2]*3;
  const ux=v[b]-v[a],uy=v[b+1]-v[a+1],uz=v[b+2]-v[a+2];
  const vx=v[c]-v[a],vy=v[c+1]-v[a+1],vz=v[c+2]-v[a+2];
  const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx,d=Math.hypot(x,y,z);
  if(!(d>1e-14))return null;
  // Double-sided signs and imported normals can have opposite winding.
  const flip=n&&x*(n[a]+n[b]+n[c])+y*(n[a+1]+n[b+1]+n[c+1])+z*(n[a+2]+n[b+2]+n[c+2])<0;
  const k=(flip?1:-1)/d;
  return {x:v[a],y:v[a+1],z:v[a+2],ux,uy,uz,vx,vy,vz,dx:x*k,dy:y*k,dz:z*k};
}
// Split a flat index list in place. Bound storage and traversal even for
// meshes with coincident triangles or adversarially clustered centroids.
function index(rows){
  let count=0;
  for(const {p} of rows)count+=p.indices.length/3;
  if(!count||count>1500000)return null;
  const owner=new Uint32Array(count),face=new Uint32Array(count),order=new Uint32Array(count);
  const bounds=new Float32Array(6*count);
  let at=0;
  for(let r=0;r<rows.length;r++){
    const {positions:v,indices:f}=rows[r].p;
    for(let j=0;j<f.length;j+=3,at++){
      owner[at]=r;face[at]=j;order[at]=at;
      const a=3*f[j],b=3*f[j+1],c=3*f[j+2];
      for(let k=0;k<3;k++){
        bounds[6*at+k]=Math.min(v[a+k],v[b+k],v[c+k]);
        bounds[6*at+k+3]=Math.max(v[a+k],v[b+k],v[c+k]);
      }
    }
  }
  function split(start,end,depth){
    const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
    for(let i=start;i<end;i++){
      const k=order[i]*6;
      for(let n=0;n<3;n++){
        box[n]=Math.min(box[n],bounds[k+n]);box[n+3]=Math.max(box[n+3],bounds[k+n+3]);
      }
    }
    if(end-start<=12)return {box,start,end};
    let axis=0;
    for(let n=1;n<3;n++)if(box[3+n]-box[n]>box[3+axis]-box[axis])axis=n;
    const center=box[axis]+box[axis+3];
    let mid=start;
    if(depth<24)for(let i=start;i<end;i++){
      const k=order[i]*6+axis;
      if(bounds[k]+bounds[k+3]<center){
        const t=order[mid];order[mid++]=order[i];order[i]=t;
      }
    }
    if(mid===start||mid===end)mid=(start+end)>>>1;
    return {box,left:split(start,mid,depth+1),right:split(mid,end,depth+1)};
  }
  const root=split(0,count,0),stack=[];
  function nearest(F,s,t,min,max,ignore,j0){
    const {dx,dy,dz}=F;
    const x=F.x+s*F.ux+t*F.vx,y=F.y+s*F.uy+t*F.vy,z=F.z+s*F.uz+t*F.vz;
    const lx=x+Math.min(max*dx,0)-EPS,hx=x+Math.max(max*dx,0)+EPS;
    const ly=y+Math.min(max*dy,0)-EPS,hy=y+Math.max(max*dy,0)+EPS;
    const lz=z+Math.min(max*dz,0)-EPS,hz=z+Math.max(max*dz,0)+EPS;
    let result=null,probes=0;
    stack.length=0;stack.push(root);
    while(stack.length){
      const node=stack.pop(),b=node.box;
      if(lx>b[3]||hx<b[0]||ly>b[4]||hy<b[1]||lz>b[5]||hz<b[2])continue;
      if(node.left){stack.push(node.right,node.left);continue}
      for(let i=node.start;i<node.end;i++){
        if(++probes>4096)return null;
        const id=order[i],k=id*6;
        if(lx>bounds[k+3]||hx<bounds[k]||ly>bounds[k+4]||hy<bounds[k+1]||lz>bounds[k+5]||hz<bounds[k+2])continue;
        const row=rows[owner[id]],j=face[id];
        if(row===ignore&&j===j0)continue;
        const {positions:v,indices:f}=row.p,a=3*f[j],b=3*f[j+1],c=3*f[j+2];
        const ux=v[b]-v[a],uy=v[b+1]-v[a+1],uz=v[b+2]-v[a+2];
        const vx=v[c]-v[a],vy=v[c+1]-v[a+1],vz=v[c+2]-v[a+2];
        const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
        const det=-(nx*dx+ny*dy+nz*dz);
        if(Math.abs(det)<1e-15)continue;
        const ax=x-v[a],ay=y-v[a+1],az=z-v[a+2];
        const distance=(ax*nx+ay*ny+az*nz)/det;
        if(!(distance>min&&distance<max))continue;
        const u=(ax*(dy*vz-dz*vy)+ay*(dz*vx-dx*vz)+az*(dx*vy-dy*vx))/det;
        if(u< -1e-6||u>1.000001)continue;
        const w=(dx*(ay*uz-az*uy)+dy*(az*ux-ax*uz)+dz*(ax*uy-ay*ux))/det;
        if(w< -1e-6||u+w>1.000001)continue;
        if(result&&Math.abs(result.distance-distance)<=EPS){
          // An ordinary shared edge is one continuous support. Two
          // overlaid surfaces with no depth order are not.
          const sharedEdge=Math.min(u,w,1-u-w)<1e-6&&Math.min(result.u,result.w,1-result.u-result.w)<1e-6;
          if(result.row!==row||!sharedEdge)result.ambiguous=true;
          continue;
        }
        max=Math.min(max,distance+EPS);
        result={row,j,u,w,distance,dot:det/Math.hypot(nx,ny,nz)};
      }
    }
    return result;
  }
  return nearest;
}
module.exports={frame,index};
