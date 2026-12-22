'use strict';
// The imported GLB may already have manually reversed indices on a reflected
// instance. Only correct when both the tyre crown and vertex normals agree.
function reversedWheel(part,wheel){
  const {positions:p,normals:n,indices:ix}=part,[,y0,z0]=wheel.center;
  let matching=0,opposed=0,inside=0,outside=0,sectors=0;
  for(let j=0;j<ix.length;j+=3){
    const a=3*ix[j],b=3*ix[j+1],c=3*ix[j+2];
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
    const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
    const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u,len=Math.hypot(nx,ny,nz);
    if(len<1e-12)continue;
    const dot=nx*(n[a]+n[b]+n[c])+ny*(n[a+1]+n[b+1]+n[c+1])+nz*(n[a+2]+n[b+2]+n[c+2]);
    if(dot>len)matching++;
    else if(dot<-len)opposed++;
    const dy=(p[a+1]+p[b+1]+p[c+1])/3-y0,dz=(p[a+2]+p[b+2]+p[c+2])/3-z0;
    const r=Math.hypot(dy,dz);
    if(r<=.975*wheel.radius)continue;
    const radial=(ny*dy+nz*dz)/(len*r);
    if(radial>.8)outside++;
    else if(radial<-.8){
      inside++;
      sectors|=1<<(Math.floor((Math.atan2(dz,dy)+Math.PI)*4/Math.PI)&7);
    }
  }
  return sectors===255&&inside>=16&&inside>19*outside&&opposed>.95*ix.length/3&&opposed>19*matching;
}
function reverseIndices(indices){
  const ix=indices.slice();
  for(let i=0;i<ix.length;i+=3){
    const tmp=ix[i+1];ix[i+1]=ix[i+2];ix[i+2]=tmp;
  }
  return ix;
}
function wheelStatus(rows){
  return Object.fromEntries(Object.entries(rows).map(([key,{tread:t,sidewall:s}])=>{
    const band=t.inward+t.outward>=12?t:s;
    const n=band.inward+band.outward;
    return [key,n<12?'unknown':band.inward>.8*n?'inward':band.outward>.8*n?'outward':'mixed'];
  }));
}
module.exports={reversedWheel,reverseIndices,wheelStatus};
