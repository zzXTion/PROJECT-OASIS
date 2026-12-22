'use strict';
// GLB double-sided sheets can be authored facing into the rim. The opaque
// vehicle pass culls the reverse side. Keep the original and add only missing
// outer-facing cap triangles in their own reduction island. Sharing a grid
// with the opposite-facing normals would cancel them during simplification.
function outerSheet(part,wheel){
  const {positions:p,normals:n,indices:ix}=part;
  const {center:[x0,y0,z0],width,radius}=wheel,side=Math.sign(x0);
  if(!side||!(width>0&&radius>0))return;
  const back=new Map(),front=new Set();
  const point=i=>p[i]+','+p[i+1]+','+p[i+2];
  for(let j=0;j<ix.length;j+=3){
    const a=3*ix[j],b=3*ix[j+1],c=3*ix[j+2];
    const x=side*((p[a]+p[b]+p[c])/3-x0);
    if(x<width*.35)continue;
    const y=(p[a+1]+p[b+1]+p[c+1])/3-y0,z=(p[a+2]+p[b+2]+p[c+2])/3-z0;
    if(y*y+z*z>(radius*.9)**2)continue;
    const u=p[b]-p[a],v=p[b+1]-p[a+1],w=p[b+2]-p[a+2];
    const r=p[c]-p[a],s=p[c+1]-p[a+1],t=p[c+2]-p[a+2];
    const axial=(v*t-w*s)*side,len=Math.hypot(axial,w*r-u*t,u*s-v*r);
    if(len<1e-12||Math.abs(axial)<.85*len)continue;
    const key=[point(a),point(b),point(c)].sort().join('/');
    if(axial>0)front.add(key);
    else if(!back.has(key))back.set(key,j);
  }
  for(const key of front)back.delete(key);
  if(!back.size)return;
  const remap=new Map(),indices=new Uint32Array(3*back.size);
  let end=0;
  for(const j of back.values())for(const k of [ix[j],ix[j+2],ix[j+1]]){
    if(!remap.has(k))remap.set(k,remap.size);
    indices[end++]=remap.get(k);
  }
  const positions=new Float32Array(remap.size*3),normals=new Float32Array(positions.length);
  const extra={};
  for(const key of ['uv','badgeUV'])if(part[key])extra[key]=new Float32Array(2*remap.size);
  for(const [src,dst] of remap){
    const sign=n[3*src]*side>0?1:-1;
    for(let k=0;k<3;k++){
      positions[3*dst+k]=p[3*src+k];
      normals[3*dst+k]=sign*n[3*src+k];
    }
    for(const key of Object.keys(extra)){
      extra[key][2*dst]=part[key][2*src];extra[key][2*dst+1]=part[key][2*src+1];
    }
  }
  return {...part,...extra,id:part.id+'#outer',positions,normals,indices,keep:true,coverCandidate:false};
}
function coverSections(m){
  const covers=[];
  for(const p of m.parts){
    if(!p.coverCandidate)continue;
    const sheet=outerSheet(p,m.wheels[p.link.slice(6)]);
    if(sheet)covers.push(sheet);
  }
  return covers;
}
module.exports={outerSheet,coverSections};
