'use strict';
// Compare the actual triangle surfaces, not their overlapping boxes. Sample
// by area so a dense bevel or a badge can't masquerade as a complete liner.
function sample({positions:v,indices:t},count=96){
  const cumulative=new Float64Array(t.length/3);
  let area=0;
  for(let j=0;j<t.length;j+=3){
    const a=t[j]*3,b=t[j+1]*3,c=t[j+2]*3;
    const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2];
    const u=v[c]-v[a],w=v[c+1]-v[a+1],h=v[c+2]-v[a+2];
    area+=.5*Math.hypot(y*h-z*w,z*u-x*h,x*w-y*u);
    cumulative[j/3]=area;
  }
  const points=[];
  for(let i=0,f=0;i<count&&area>0;i++){
    while(cumulative[f]<=(i+.5)*area/count)f++;
    const a=t[f*3]*3,b=t[f*3+1]*3,c=t[f*3+2]*3;
    const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2];
    const u=v[c]-v[a],w=v[c+1]-v[a+1],h=v[c+2]-v[a+2];
    const nx=y*h-z*w,ny=z*u-x*h,nz=x*w-y*u,r=Math.hypot(nx,ny,nz);
    // Cover a large triangle with distinct points even on a two-face sheet.
    const s=Math.sqrt((i+.5)*.754877666%1),p=s*((i+.5)*.569840291%1),q=s-p;
    points.push([v[a]+p*x+q*u,v[a+1]+p*y+q*w,v[a+2]+p*z+q*h,nx/r,ny/r,nz/r]);
  }
  return {area,points};
}
// Cast along the inward face normal. A valid return lies strictly behind
// the sampled sheet and faces it in the opposite direction. Parallel
// paint, decals, coplanar duplicated triangles and nearby sidewalls fail.
function backed([px,py,pz,nx,ny,nz],{positions:v,indices:t},depth){
  for(let j=0;j<t.length;j+=3){
    const a=t[j]*3,b=t[j+1]*3,c=t[j+2]*3;
    const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2];
    const u=v[c]-v[a],w=v[c+1]-v[a+1],h=v[c+2]-v[a+2];
    const i=y*h-z*w,k=z*u-x*h,l=x*w-y*u,d=i*nx+k*ny+l*nz;
    if(d>=0||d*d<.36*(i*i+k*k+l*l))continue;
    const X=px-v[a],Y=py-v[a+1],Z=pz-v[a+2],dist=(X*i+Y*k+Z*l)/d;
    if(dist<.0002||dist>depth)continue;
    const I=ny*Z-nz*Y,K=nz*X-nx*Z,L=nx*Y-ny*X;
    const s=(I*u+K*w+L*h)/d,r=-(I*x+K*y+L*z)/d;
    if(s>=-1e-6&&r>=-1e-6&&s+r<=1.000001)return true;
  }
  return false;
}
function coverage({points},panels,depth=.06){
  return points.filter(p=>panels.some(q=>backed(p,q,depth))).length/(points.length||1);
}
module.exports={sample,coverage};
