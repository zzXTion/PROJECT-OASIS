'use strict';
// Orthographic side view of a *single* wheel. No tyre shader or native
// deformation is simulated. Measure what a replacement sidewall could hide.
const N=64,half=N/2;
function view({center:[x,y,z],rimRadius},preview=false){
  const side=Math.sign(x),scale=half/rimRadius;
  const front=new Float32Array(N*N).fill(-Infinity),brake=new Uint8Array(N*N);
  function add(p,t,isBrake){
    // The decoded preview has Y up. Native build space has Z up.
    const u=preview?2:1,v=preview?1:2,s=preview?-1:1;
    for(let i=0;i<t.length;i+=3){
      const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
      const ax=(p[a+u]*s-y)*scale+half-.5,ay=(p[a+v]-z)*scale+half-.5;
      const bx=(p[b+u]-p[a+u])*s*scale,by=(p[b+v]-p[a+v])*scale;
      const cx=(p[c+u]-p[a+u])*s*scale,cy=(p[c+v]-p[a+v])*scale;
      const det=bx*cy-by*cx;
      if(Math.abs(det)<1e-9)continue;
      const left=Math.max(0,Math.ceil(ax+Math.min(0,bx,cx))),right=Math.min(N-1,Math.floor(ax+Math.max(0,bx,cx)));
      const top=Math.max(0,Math.ceil(ay+Math.min(0,by,cy))),bottom=Math.min(N-1,Math.floor(ay+Math.max(0,by,cy)));
      for(let j=top;j<=bottom;j++)for(let k=left;k<=right;k++){
        const f=((k-ax)*cy-(j-ay)*cx)/det,g=((j-ay)*bx-(k-ax)*by)/det;
        if(f< -1e-6||g< -1e-6||f+g>1.000001)continue;
        const depth=side*(p[a]-x+f*(p[b]-p[a])+g*(p[c]-p[a])),index=j*N+k;
        if(depth>front[index]){front[index]=depth;brake[index]=+isBrake}
      }
    }
  }
  function measure(){
    let samples=0,exposed=0,open=0;
    for(let i=0;i<front.length;i++){
      const r2=((i%N+.5-half)**2+(Math.floor(i/N)+.5-half)**2)/(half*half);
      // Ignore the centre cap, fasteners and the lip. Pixel coverage, unlike
      // vertex counts, is independent of the density of the mesh.
      if(r2<.35**2||r2>.88**2)continue;
      samples++;
      if(brake[i])exposed++;
      else if(front[i]===-Infinity)open++;
    }
    return {samples,exposed,open};
  }
  return {add,measure};
}
function inspect(parts,wheel,key){
  const projection=view(wheel);
  for(const p of parts){
    const brake=p.link==='caliper_'+key||p.link==='brakedisc_'+key;
    if(brake||p.link==='wheel_'+key)projection.add(p.positions,p.indices,brake);
  }
  return projection.measure();
}
// Require a broad opening, not bolt holes, subpixel cracks or drilled dots.
function atRisk({samples,exposed,open}){return exposed+open>=samples*.10}
module.exports={view,inspect,atRisk};
