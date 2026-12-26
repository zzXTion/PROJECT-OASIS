'use strict';
// Small front-facing bulb on a fitted single-station projector. All distances
// are in vehicle metres. Keep the original surface and its station witness.
const sides=12,faces=5*sides;
const radial=Array.from({length:sides},(_,i)=>{
  const a=i*Math.PI*2/sides;
  return [Math.cos(a),-Math.sin(a)];
});
const at=(p,i)=>[p[3*i],p[3*i+1],p[3*i+2]];
function surface({positions:p,indices:t}){
  const triangles=[];
  let projected=0;
  for(let i=0;i<t.length;i+=3){
    const [x,y,z]=at(p,t[i]),[a,b,c]=at(p,t[i+1]),[d,e,f]=at(p,t[i+2]);
    const det=(a-x)*(f-z)-(d-x)*(c-z);
    if(Math.abs(det)<1e-13)continue;
    projected+=Math.abs(det)/2;
    triangles.push({x,y,z,x0:Math.min(x,a,d),x1:Math.max(x,a,d),z0:Math.min(z,c,f),z1:Math.max(z,c,f),
      ux:(f-z)/det,uz:(x-d)/det,vx:(z-c)/det,vz:(a-x)/det,dy:b-y,ey:e-y});
  }
  function depth(x,z){
    let front=-Infinity;
    for(const q of triangles){
      if(x<q.x0||x>q.x1||z<q.z0||z>q.z1)continue;
      const u=(x-q.x)*q.ux+(z-q.z)*q.uz,v=(x-q.x)*q.vx+(z-q.z)*q.vz;
      if(u>=-1e-7&&v>=-1e-7&&u+v<=1.0000001)front=Math.max(front,q.y+u*q.dy+v*q.ey);
    }
    return front;
  }
  return {depth,projected};
}
// The selected station may be a boundary vertex. Keep it under the cap
// while seeking a fully supported footprint, including on inclined panels.
function seat(fill,signals,centred){
  const {depth,projected}=surface(fill),[x,y,z]=fill.points[0];
  const masks=signals.filter(Boolean).map(({positions:p,indices:t})=>{
    const boxes=[];
    for(let i=0;i<t.length;i+=3){
      const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
      boxes.push([Math.min(p[a],p[b],p[c]),Math.max(p[a],p[b],p[c]),
        Math.min(p[a+2],p[b+2],p[c+2]),Math.max(p[a+2],p[b+2],p[c+2])]);
    }
    return boxes;
  }).flat();
  const limit=Math.min(.008,.47*Math.sqrt(projected/Math.PI));
  // Try corresponding inboard positions first on mirrored lamps.
  const inboard=x>0?-1:1;
  for(let r=limit;r>=.002;r*=.8){
    let best;
    for(const [dx,dz] of (centred?[[0,0]]:[[0,0],...radial])){
      const cx=x+inboard*.74*r*dx,cz=z+.74*r*dz;
      if(masks.some(([a,b,c,d])=>a<=cx+r&&b>=cx-r&&c<=cz+r&&d>=cz-r))continue;
      const mid=depth(cx,cz);
      if(!Number.isFinite(mid)||Math.abs(mid-y)>1.8*r)continue;
      const ring=radial.map(([u,v])=>depth(cx+r*u,cz+r*v));
      const inner=radial.map(([u,v])=>depth(cx+.5*r*u,cz+.5*r*v));
      const front=Math.max(y,mid,...ring,...inner),back=Math.min(mid,...ring,...inner);
      if(!Number.isFinite(back)||front-back>4*r||front+.6*r>4)continue;
      // Sink the skirt into the actual surface at every spoke. The cap
      // remains perpendicular to the vehicle's forward axis.
      const score=front+.6*Math.hypot(x-cx,z-cz);
      if(!best||score<best.score-1e-6)
        best={cx,cz,r,ring:ring.map(t=>Math.min(t-.00015,front-.14*r)),front,score};
      if(front-y<.4*r&&dx===0&&dz===0)break;
    }
    if(best)return best;
  }
}
function append(fill,seat){
  const {cx,cz,r,ring,front}=seat,base=fill.indices.length,n=base+3*faces;
  const positions=new Float32Array(n*3),normals=new Float32Array(n*3),lampUV=new Float32Array(n*2);
  positions.set(fill.positions);normals.set(fill.normals);lampUV.set(fill.lampUV);
  const indices=Uint32Array.from({length:n},(_,i)=>i),stations=Array.from(fill.stations);
  function vertex([x,y,z,nx,ny,nz,u,v]){
    const i=stations.length;
    positions.set([x,y,z],3*i);normals.set([nx,ny,nz],3*i);lampUV.set([u,v],2*i);
    stations.push(0);
  }
  const shoulder=front+.16*r,tip=front+.39*r,lip=.82*r;
  // Independent charts for the straight skirt, bevel, and front disc.
  // Keep a seam at the last spoke and duplicate the corners of each face.
  for(const bevel of [false,true]){
    const k=bevel?Math.hypot(r-lip,tip-shoulder):1;
    const ny=bevel?(r-lip)/k:0,scale=bevel?(tip-shoulder)/k:1;
    function spoke(i,top){
      const j=i%sides,[u,v]=radial[j],radius=bevel&&top?lip:r;
      const y=bevel?(top?tip:shoulder):(top?shoulder:ring[j]);
      const sv=bevel?(top ? .48206 : .48682):(top ? .48682 : .49829);
      return [cx+radius*u,y,cz+radius*v,u*scale,ny,v*scale,.07202+.15833*i/sides,sv];
    }
    for(let i=0;i<sides;i++){
      const a=spoke(i,false),b=spoke(i+1,false),c=spoke(i,true),d=spoke(i+1,true);
      for(const point of [a,b,c,c,b,d])vertex(point);
    }
  }
  const cap=([u,v])=>[cx+lip*u,tip,cz+lip*v,0,1,0,.78119+.01068*u,.65649-.01049*v];
  for(let i=0;i<sides;i++){
    vertex(cap([0,0]));vertex(cap(radial[i]));vertex(cap(radial[(i+1)%sides]));
  }
  let area=0;
  for(let i=0;i<n;i+=3){
    const a=at(positions,i),b=at(positions,i+1),c=at(positions,i+2);
    const [x,y,z]=b.map((v,k)=>v-a[k]),[u,v,w]=c.map((v,k)=>v-a[k]);
    area+=5e5*Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u);
  }
  return {...fill,positions,normals,lampUV,indices,stations,faces:n/3,areaMm2:Math.round(area)};
}
function signalFaces(lamps,side){
  const front='indicator_'+side+'f',flank='indicator_'+side+'m';
  const integrated=lamps.daytimeIndicators&&lamps.sideIndicators?.[flank]?.origin==='drlight_'+side+'f';
  return [lamps.fills[front],integrated?null:lamps.fills[flank]];
}
function enhance(lamps,spec,only){
  if(spec.drlSurface!=='switched'||!lamps?.separation)return;
  let total=Object.values(lamps.fills??{}).reduce((s,f)=>s+f.faces,0);
  for(const side of ['l','r']){
    if(only&&side!==only)continue;
    const low='headlight_'+side,day='drlight_'+side+'f',row=lamps.separation[side];
    const fill=lamps.fills?.[low],meta=lamps.strips?.[low],dayMeta=lamps.strips?.[day];
    if(row?.mode!=='split'||!row.automaticCore||row.recessMm||!meta||meta.projectorFaces||
      fill?.points.length!==1||fill.faces+faces>2048||total+faces>12000||
      fill.indices.length!==fill.positions.length/3||!fill.indices.every((v,i)=>v===i))continue;
    const fit=seat(fill,signalFaces(lamps,side),row.placement==='junction');
    if(!fit)continue;
    const next=append(fill,fit);
    if(dayMeta&&next.areaMm2>=dayMeta.areaMm2)continue;
    lamps.fills[low]=next;
    Object.assign(meta,{faces:next.faces,areaMm2:next.areaMm2,projectorFaces:faces});
    total+=faces;
  }
}
module.exports={enhance,signalFaces,surface};
