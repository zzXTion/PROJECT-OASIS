'use strict';
const assert=require('node:assert/strict');
const {compiler}=require('./workshop.cjs');
const seq=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
// Read the final triangle meshes in the closed, undeformed pose. The world
// transform and signed quantization both matter for tilted door assemblies.
function meshes(buffer){
  const rig=compiler.readRig(buffer);
  const {ref,w,u,vec,d}=compiler.hinges.reader(buffer,rig.count);
  const count=w(54),body=ref(32,8+112*w(52))+8,links=ref(40,80*count);
  const comp=ref(ref(16,208)+32,176),shapes=ref(comp+112,count*8),xf=ref(comp+120,count*64);
  const list=new Map();
  for(let slot=0;slot<count;slot++){
    const h=ref(shapes+8*slot,112);
    if(w(h+16)!==0x4304)continue;
    const bone=w(body+112*w(links+80*slot+72)+8),name=rig.bones[bone].name;
    const n=u(h+208),m=u(h+212),points=ref(h+176,n*6,2),faces=ref(h+136,m*16);
    const scale=vec(h+144),origin=vec(h+160),[a,b,c,t]=seq(4,k=>vec(xf+64*slot+16*k));
    const vertices=seq(n,i=>{
      const [x,y,z]=origin.map((o,k)=>o+d.getInt16(points+6*i+2*k,true)*scale[k]);
      return t.map((o,k)=>o+x*a[k]+y*b[k]+z*c[k]);
    });
    const ys=vertices.map(p=>p[1]),zs=vertices.map(p=>p[2]);
    const triangles=seq(m,i=>seq(3,k=>vertices[w(faces+16*i+4+2*k)]));
    list.set(slot,{name,slot,triangles,door:/^door_[dp]side_[fr]$/.test(name),
      y0:Math.min(...ys),y1:Math.max(...ys),z0:Math.min(...zs),z1:Math.max(...zs)});
  }
  return list;
}
// A side ray becomes a point in YZ. Interpolate the outermost signed X
// across the actual faces, so cutouts and tapered walls remain visible.
function depth(mesh,y,z,sign){
  if(y<mesh.y0||y>mesh.y1||z<mesh.z0||z>mesh.z1)return -Infinity;
  let best=-Infinity;
  for(const [a,b,c] of mesh.triangles){
    const by=b[1]-a[1],bz=b[2]-a[2],cy=c[1]-a[1],cz=c[2]-a[2];
    const det=by*cz-bz*cy;
    if(Math.abs(det)<1e-12)continue;
    const u=((y-a[1])*cz-(z-a[2])*cy)/det,v=(by*(z-a[2])-bz*(y-a[1]))/det;
    if(u>=-1e-8&&v>=-1e-8&&u+v<=1+1e-8)
      best=Math.max(best,sign*(a[0]+u*(b[0]-a[0])+v*(c[0]-a[0])));
  }
  return best;
}
function measure(list,{name,slot}){
  const pane=list.get(slot),sign=name.startsWith('window_l')?-1:1;
  assert(pane?.name===name,'glass access slot mismatch');
  const {y0,y1,z0,z1}=pane;
  const blockers=Array.from(list.values()).filter(m=>m!==pane&&m.y1>=y0&&m.y0<=y1&&m.z1>=z0&&m.z0<=z1);
  let samples=0,clear=0,doorBlocked=0;
  function sample(y,z){
    let closest=depth(pane,y,z,sign),hit=pane;
    if(closest===-Infinity)return;
    samples++;
    for(const m of blockers){
      const x=depth(m,y,z,sign);
      if(x>closest){closest=x;hit=m}
    }
    if(hit===pane)clear++;
    else if(hit.door)doorBlocked++;
  }
  // One centimetre for normal car windows. Bound work on oversize panels.
  const step=Math.max(.01,(y1-y0)/160,(z1-z0)/160);
  for(let y=y0+step/2;y<y1;y+=step)for(let z=z0+step/2;z<z1;z+=step)sample(y,z);
  // A slim quarter window may sit between grid points.
  if(!samples)for(const [a,b,c] of pane.triangles)sample((a[1]+b[1]+c[1])/3,(a[2]+b[2]+c[2])/3);
  return {name,slot,samples,clear,doorBlocked,otherBlocked:samples-clear-doorBlocked,
    clearPercent:samples?Math.round(clear*1000/samples)/10:0};
}
// Diagnostic only: this tests geometric visibility, not game hit filtering.
function checkAccess(buf,glassSlots=[]){
  const windows=glassSlots.filter(s=>/^window_[lr][fr]$/.test(s.name));
  if(!windows.length)return [];
  const list=meshes(ArrayBuffer.isView(buf)?buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength):buf);
  return windows.map(p=>measure(list,p));
}
module.exports={checkAccess};
