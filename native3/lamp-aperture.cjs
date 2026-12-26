'use strict';
// A shared amber emitter sits in front of the running light even when off.
// In the close and middle models turn just the overlapping portions into
// narrow facets. Keep the same joint, control atlas, winding and triangle
// budget. The distant model keeps its full signalling area.
const assert=require('node:assert/strict');
const at=(a,i)=>[a[i*3],a[i*3+1],a[i*3+2]];
const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const cross=(a,b,c)=>[0,1,2].map(i=>{
  const j=(i+1)%3,k=(i+2)%3;
  return (b[j]-a[j])*(c[k]-a[k])-(b[k]-a[k])*(c[j]-a[j]);
});
function eligible(l,s,k,day){
  return /^indicator_[lr]f$/.test(k)&&l.drlSurface==='led'&&l.drlIntensity!==undefined&&
    l.style==='surface'&&l.controlMode!=='single'&&l.ribbon?.[day]?.ledFloor&&!l.ribbon[k]&&
    l.sources[k]==='model'&&l.strips?.[k]&&l.parents[k]&&l.parents[k]===l.parents[day]&&
    l.surfaces[k]&&l.surfaces[k]===l.surfaces[day]&&!l.lenses?.[k]&&
    !s.lampSources?.[k]&&!s.lamps?.[k]&&!s.lampPaths?.[k]&&
    (s.turnCoverage?.[k]??'auto')==='auto';
}
// Probe along the viewing axis, in metres. Reject different islands,
// emitters behind the guide and surfaces outside the optical cavity.
function depthProbe(floor,depth){
  const {positions:p,indices:t}=floor,rows=[];
  for(let j=0;j<t.length;j+=3){
    const [x,y,z]=at(p,t[j]),[a,b,c]=at(p,t[j+1]),[d,e,f]=at(p,t[j+2]);
    const det=(a-x)*(f-z)-(d-x)*(c-z);
    if(Math.abs(det)<1e-13)continue;
    rows.push({x,y,z,x0:Math.min(x,a,d),x1:Math.max(x,a,d),z0:Math.min(z,c,f),z1:Math.max(z,c,f),
      ux:(f-z)/det,uz:(x-d)/det,vx:(z-c)/det,vz:(a-x)/det,dy:b-y,ey:e-y});
  }
  return ([x,y,z])=>{
    let front=-Infinity;
    for(const r of rows){
      if(x<r.x0||x>r.x1||z<r.z0||z>r.z1)continue;
      const u=(x-r.x)*r.ux+(z-r.z)*r.uz,v=(x-r.x)*r.vx+(z-r.z)*r.vz;
      if(u>=0&&v>=0&&u+v<=1)front=Math.max(front,r.y+u*r.dy+v*r.ey);
    }
    return y-front>.0001&&y-front<=depth;
  };
}
function fit(turn,floor,depthMm){
  const {indices:t,positions:p,points,stations}=turn;
  if(!points.length||!turn.lampUV||!turn.normals||t.length!==p.length/3||
      !t.every((id,i)=>id===i)||t.length>3*4096)return;
  const hit=depthProbe(floor,(depthMm+4)*.001);
  const anchors=Array.from(t,i=>length(at(p,i),points[stations[i]])<1e-6?stations[i]:-1);
  const count=points.map(()=>0);
  for(const k of anchors)if(k>=0)count[k]++;
  if(count.some(n=>!n))return;
  const out={...turn,positions:p.slice(),lampUV:turn.lampUV.slice(),normals:turn.normals.slice()};
  let changed=0,area=0;
  for(let j=0;j<t.length;j+=3){
    const q=[at(p,j),at(p,j+1),at(p,j+2)];
    const size=5e5*Math.hypot(...cross(...q));
    area+=size;
    if(size<.2)continue;
    const center=q[0].map((v,k)=>(v+q[1][k]+q[2][k])/3);
    const covered=Number(hit(center))+q.filter(a=>hit(a.map((v,k)=>.7*v+.3*center[k]))).length;
    if(covered<2)continue;
    // Keep a long illuminated edge. Prefer leaving physical station
    // witnesses untouched. Never consume a station's last exact corner.
    let move=-1,best=0;
    for(let k=0;k<3;k++){
      const id=anchors[j+k];
      if(id>=0&&count[id]<=1)continue;
      const score=length(q[(k+1)%3],q[(k+2)%3])*(id<0?2:1);
      if(score>best){best=score;move=k}
    }
    if(move<0)continue;
    const c=j+move,a=j+(move+1)%3,b=j+(move+2)%3;
    const fraction=.65*covered/4;
    for(const [field,width] of [['positions',3],['lampUV',2],['normals',3]]){
      const src=turn[field],dst=out[field];
      for(let k=0;k<width;k++)dst[c*width+k]=src[c*width+k]*(1-fraction)+
        (src[a*width+k]+src[b*width+k])*(fraction*.5);
    }
    const n=Math.hypot(...at(out.normals,c));
    for(let k=0;k<3;k++)out.normals[c*3+k]=n>.001?out.normals[c*3+k]/n:turn.normals[c*3+k];
    if(anchors[c]>=0)count[anchors[c]]--;
    area-=size*fraction;
    changed++;
  }
  if(!changed||Math.round(area)>=turn.areaMm2||area<4)return;
  out.areaMm2=Math.round(area);
  return {out,changed};
}
function apply(l,s){
  for(const side of ['lf','rf']){
    const k='indicator_'+side,day='drlight_'+side;
    if(!eligible(l,s,k,day))continue;
    const turn=l.fills[k],r=fit(turn,l.fills[day],l.ribbon[day].depthMm);
    if(!r)continue;
    turn.aperture=r.out;
    (l.apertures??={})[k]={changed:r.changed,areaMm2:r.out.areaMm2};
  }
}
function verify(l,s){
  if(l.apertures===undefined)return;
  assert(l.apertures&&Object.keys(l.apertures).length,'empty signal apertures');
  for(const [k,v] of Object.entries(l.apertures)){
    const day='drlight_'+k.slice(-2),meta=l.strips?.[k];
    assert(eligible(l,s,k,day)&&Number.isInteger(v.changed)&&v.changed>0&&v.changed<=meta.faces&&
      Number.isInteger(v.areaMm2)&&v.areaMm2>=Math.max(4,.35*meta.areaMm2-1)&&v.areaMm2<meta.areaMm2,
      'invalid shared signal aperture');
  }
}
module.exports={apply,verify};
