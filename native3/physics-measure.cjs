'use strict';
const check=require('node:assert/strict');
const {fit,xyz,minus,union,fresh}=require('./physics-geometry.cjs');
// Project indexed triangles along the X axis at (y,z) cell centres. The
// silhouette volume spans first-to-last hits and therefore *includes* cabins,
// internal holes, etc. This deliberately does not estimate actual solid volume.
function shellVolume(owners,slots,spacing=.025){
  const limits=fresh();
  for(const o of owners)union(limits,o.bounds);
  const [lo,hi]=limits,[sx,sy,sz]=minus(hi,lo);
  const ny=Math.ceil(sy/spacing),nz=Math.ceil(sz/spacing),dy=sy/ny,dz=sz/nz;
  check(ny*nz<2e6&&ny>0&&nz>0&&sx>0);
  const min=new Float64Array(ny*nz).fill(Infinity),max=new Float64Array(ny*nz).fill(-Infinity);
  const index=(x,k)=>((x-lo[k])/(k===1?dy:dz))-.5;
  for(const o of owners)for(const {positions:v,indices:ix} of o.meshes){
    for(let i=0;i<ix.length;i+=3){
      const a=ix[i]*3,b=ix[i+1]*3,c=ix[i+2]*3;
      const ax=v[a],ay=v[a+1],az=v[a+2];
      const y0=Math.ceil(index(Math.min(ay,v[b+1],v[c+1]),1));
      const y1=Math.floor(index(Math.max(ay,v[b+1],v[c+1]),1));
      if(y1<y0)continue;
      const z0=Math.ceil(index(Math.min(az,v[b+2],v[c+2]),2));
      const z1=Math.floor(index(Math.max(az,v[b+2],v[c+2]),2));
      if(z1<z0)continue;
      const by=v[b+1]-ay,bz=v[b+2]-az,cy=v[c+1]-ay,cz=v[c+2]-az;
      const det=by*cz-bz*cy;
      if(Math.abs(det)<1e-15)continue;
      for(let j=y0;j<=y1;j++)for(let k=z0;k<=z1;k++){
        const y=lo[1]+(j+.5)*dy-ay,z=lo[2]+(k+.5)*dz-az;
        const u=(y*cz-z*cy)/det,t=(by*z-bz*y)/det;
        if(u<0||t<0||u+t>1)continue;
        const p=j*nz+k,x=ax+u*(v[b]-ax)+t*(v[c]-ax);
        min[p]=Math.min(min[p],x);max[p]=Math.max(max[p],x);
      }
    }
  }
  let covered=0,silhouette=0,occupied=0,missing=0;
  for(let j=0;j<ny;j++)for(let k=0;k<nz;k++){
    const y=lo[1]+(j+.5)*dy,z=lo[2]+(k+.5)*dz,p=j*nz+k;
    const spans=[];
    for(const s of slots){
      const [l,h]=s.box;
      if(l[1]>y||y>h[1]||l[2]>z||z>h[2])continue;
      if(s.core){
        const span=require('./physics-core.cjs').section(s,y,z);
        if(span)spans.push(span);
      }else if(s.taper){
        const k=s.taper.k,t=((k===1?y:z)-s.pos[k])/s.ext[k];
        spans.push(require('./physics-contour.cjs').section(s,t).map(x=>s.pos[0]+x));
      }else spans.push([l[0],h[0]]);
    }
    const target=Math.max(0,max[p]-min[p]);
    silhouette+=target;
    let end=-Infinity,overlap=0;
    for(const [a,b] of spans.sort(([x],[y])=>x-y)){
      const left=Math.max(a,end);
      occupied+=Math.max(0,b-left);
      overlap+=Math.max(0,Math.min(max[p],b)-Math.max(min[p],left));
      end=Math.max(end,b);
    }
    covered+=overlap;
    missing+=Math.max(0,target-overlap);
  }
  const area=dy*dz;
  return {samplePitchMm:[dy*1000,dz*1000],rays:ny*nz,
    singleBoxM3:sx*sy*sz,silhouetteM3:silhouette*area,boxesM3:occupied*area,
    outsideM3:(occupied-covered)*area,missedM3:missing*area,
    excessPct:occupied?100*(1-covered/occupied):null,
    boxReductionPct:100*(1-occupied*area/(sx*sy*sz))};
}
function assess(spec){
  const {order,slots}=fit(spec),wheels={};
  for(const {owner,pos,ext} of slots.filter(s=>s.owner.wheel)){
    let maxR=0;
    for(const {positions:v,indices} of owner.meshes)for(const i of indices)
      maxR=Math.max(maxR,Math.hypot(v[3*i+1]-pos[1],v[3*i+2]-pos[2]));
    wheels[owner.name]={center:pos,widthMm:2000*ext[0],radiusMm:1000*ext[1],
      maxRadialEscapeMm:1000*Math.max(0,maxR-ext[1]),groundMm:1000*(pos[2]-ext[1])};
  }
  return {wheels,chassis:shellVolume([order[0]],slots.filter(s=>!s.owner.index)),
    nonWheel:shellVolume(order.filter(o=>!o.wheel),slots.filter(s=>!s.owner.wheel))};
}
if(require.main===module){
  const {vehicle}=require('./vehicle.cjs');
  const sources=process.argv.slice(2);check(sources.length,'Specify one or more GLB or project paths');
  for(const source of sources){
    const v=vehicle(source,{id:'native_physics_measure'});
    console.log(JSON.stringify({file:require('path').basename(source),standard:assess(v),contour:assess({...v,physicsProfile:'contour'})},(k,x)=>typeof x==='number'?+x.toFixed(6):x,2));
  }
}
module.exports={assess,shellVolume};
