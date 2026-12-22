// Geometry is read from the compiled draw calls. A positive distance is a
// potential obstruction, not evidence that the runtime has emitted particles.
(() => {
 'use strict';
 const N=globalThis.VW.native;
 const toView=([x,y,z])=>[x,z,-y];
 function trace(parts,m,reach=.5){
   const [x,y,z]=m.point,[dx,dy,dz]=toView(m.direction);
   let distance=reach,hit=null;
   const end=[x+dx*reach,y+dy*reach,z+dz*reach];
   const min=end.map((v,i)=>Math.min(v,m.point[i])),max=end.map((v,i)=>Math.max(v,m.point[i]));
   for(const part of parts){
     const {positions:p,indices:ix,bounds:b}=part;
     if(b&&min.some((v,i)=>v>b[i+3]||max[i]<b[i]))continue;
     for(let i=0;i<ix.length;i+=3){
       const a=ix[i]*3,l=ix[i+1]*3,r=ix[i+2]*3;
       const u=p[l]-p[a],v=p[l+1]-p[a+1],w=p[l+2]-p[a+2];
       const j=p[r]-p[a],k=p[r+1]-p[a+1],n=p[r+2]-p[a+2];
       const hx=dy*n-dz*k,hy=dz*j-dx*n,hz=dx*k-dy*j,det=u*hx+v*hy+w*hz;
       if(Math.abs(det)<1e-11)continue;
       const ax=x-p[a],ay=y-p[a+1],az=z-p[a+2];
       const s=(ax*hx+ay*hy+az*hz)/det;
       if(s<0||s>1)continue;
       const qx=ay*w-az*v,qy=az*u-ax*w,qz=ax*v-ay*u;
       const t=(dx*qx+dy*qy+dz*qz)/det;
       if(t<0||s+t>1)continue;
       const len=(j*qx+k*qy+n*qz)/det;
       // Exclude the mounting face and the lip selected by the user.
       if(len>.008&&len<distance){distance=len;hit=part}
     }
   }
   return {distance,hit:hit?.id||null,plate:!!hit?.compiled?.plateBox,
     line:[m.point,[x+dx*distance,y+dy*distance,z+dz*distance],!!hit]};
 }
 N.traceExhaust=trace;
})();
