'use strict';
// Vehicle-space orthographic estimate. For each x/z sample, compare the
// outermost point of the named light to covers and solid faces independently.
// The areas are unions, not sums of triangle areas. No lighting or shading
// equation is implied by either percentage.
const FRONT=/^(?:headlight|drlight|foglight|indicator_[lr][fm])/;
const BACK=/^(?:brakelight|taillight|reversinglight|indicator_[lr]r)/;
const EPS_GLASS=.0001,EPS_BODY=.0006,MAX_GAP=.35;
const MAX_GROUPS=32,MAX_FACES=8000000,MAX_CELLS=20000000;
const round=n=>Math.round(100*n)/100;
const indices=m=>m.indices?.length??Math.floor(m.positions.length/3);
const valid=m=>m?.positions?.length>=9&&indices(m)>=3;
function opaque(p){
  if(p.pane||p.mirrorLens||p.lampDuplicate||p.sourceLens||p.lampLens||p.lampCore||
     p.lampU||p.lampEmitter||p.role==='玻璃'||p.coverRole==='core'||p.coverRole==='cover')return false;
  // Without sampling textures an alpha mask cannot be assumed to be solid.
  if(p.alphaMode==='BLEND'||p.alphaMode==='MASK'||p.alphaMode!=='OPAQUE'&&Number.isFinite(p.alpha)&&p.alpha<1)return false;
  return !p.edit?.hidden;
}
function extent(mesh,out){
  const p=mesh.positions,t=mesh.indices,n=indices(mesh);
  for(let i=0;i<n;i++){
    const a=3*(t?t[i]:i);
    const x=p[a],y=p[a+1],z=p[a+2];
    if(!Number.isFinite(x+y+z))return false;
    if(x<out[0])out[0]=x;if(x>out[3])out[3]=x;
    if(y<out[1])out[1]=y;if(y>out[4])out[4]=y;
    if(z<out[2])out[2]=z;if(z>out[5])out[5]=z;
  }
  return true;
}
function depthPass(grid,mesh,kind,budget){
  const {x0,z0,x1,z1,w,h,dx,dz,near,far,sign,depth,mask}=grid;
  const bounds=mesh.bounds;
  if(bounds&&(bounds[0]>=x1||bounds[3]<=x0||bounds[2]>=z1||bounds[5]<=z0||
    sign*bounds[sign>0?4:1]<near||kind===1&&sign*bounds[sign>0?1:4]>far+MAX_GAP))return true;
  const p=mesh.positions,t=mesh.indices,n=indices(mesh);
  if((budget.faces-=n/3)<0)return false;
  for(let i=0;i+2<n;i+=3){
    const a=t?3*t[i]:3*i,b=t?3*t[i+1]:a+3,c=t?3*t[i+2]:a+6;
    const ay=sign*p[a+1],by=sign*p[b+1],cy=sign*p[c+1];
    if(Math.max(ay,by,cy)<near||kind===1&&Math.min(ay,by,cy)>far+MAX_GAP)continue;
    const ax=p[a],bx=p[b],cx=p[c],xmin=Math.min(ax,bx,cx),xmax=Math.max(ax,bx,cx);
    if(xmin>=x1||xmax<=x0)continue;
    const az=p[a+2],bz=p[b+2],cz=p[c+2],zmin=Math.min(az,bz,cz),zmax=Math.max(az,bz,cz);
    if(zmin>=z1||zmax<=z0)continue;
    const u=bx-ax,v=bz-az,s=cx-ax,r=cz-az,det=u*r-v*s;
    if(!(Math.abs(det)>1e-13))continue;
    const left=Math.max(0,Math.ceil((xmin-x0)/dx-.500001));
    const right=Math.min(w-1,Math.floor((xmax-x0)/dx-.499999));
    const bottom=Math.max(0,Math.ceil((zmin-z0)/dz-.500001));
    const top=Math.min(h-1,Math.floor((zmax-z0)/dz-.499999));
    if(left>right||bottom>top)continue;
    // Fitting a lamp panel often produces a fan of long, narrow triangles.
    // Their bounding boxes can each span the entire lamp. Intersect the
    // three barycentric half-planes with each row first, then visit only
    // the covered interval. Charge the budget for rows and actual cells.
    const x=x0+.5*dx-ax,dm=dx*r/det,dl=-dx*v/det,dn=-dm-dl;
    const db=by-ay,dc=cy-ay,increment=dm*db+dl*dc;
    if((budget.cells-=top+1-bottom)<0)return false;
    for(let j=bottom;j<=top;j++){
      const y=z0+(j+.5)*dz-az;
      const m=(x*r-y*s)/det,l=(y*u-x*v)/det,n=1-m-l;
      let start=left,end=right;
      if(dm>0)start=Math.max(start,Math.ceil((-1e-7-m)/dm));
      else if(dm<0)end=Math.min(end,Math.floor((-1e-7-m)/dm));
      else if(m< -1e-7)continue;
      if(dl>0)start=Math.max(start,Math.ceil((-1e-7-l)/dl));
      else if(dl<0)end=Math.min(end,Math.floor((-1e-7-l)/dl));
      else if(l< -1e-7)continue;
      if(dn>0)start=Math.max(start,Math.ceil((-1e-7-n)/dn));
      else if(dn<0)end=Math.min(end,Math.floor((-1e-7-n)/dn));
      else if(n< -1e-7)continue;
      if(start>end)continue;
      if((budget.cells-=end+1-start)<0)return false;
      const base=ay+m*db+l*dc;
      for(let k=start;k<=end;k++){
        const index=j*w+k;
        if(kind&&(depth[index]===-Infinity||mask[index]&kind))continue;
        const d=base+k*increment;
        if(!kind){if(d>depth[index])depth[index]=d;continue}
        const gap=d-depth[index];
        if(kind===1?gap>EPS_GLASS&&gap<=MAX_GAP:gap>EPS_BODY)mask[index]|=kind;
      }
    }
  }
  return true;
}
function measure(name,lights,covers,parts,budget){
  const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  const rec={coverage:null,obstruction:null,axis:FRONT.test(name)?'front':'rear',
    areaMm2:0,estimated:true,samples:0,limited:false};
  for(const p of lights){
    if(!valid(p))continue;
    if((budget.faces-=indices(p)/3)<0){rec.limited=true;return rec}
    if(!extent(p,b))return rec;
  }
  if(!FRONT.test(name)&&!BACK.test(name)&&b[1]+b[4]>=0)rec.axis='front';
  const width=b[3]-b[0],height=b[5]-b[2];
  if(!(width>1e-8&&height>1e-8))return rec;
  const sign=rec.axis==='front'?1:-1;
  // A quarter millimetre minimum pitch on ordinary lamps, with a strict
  // per-group memory ceiling on broad panels. Retain narrow strips and
  // sample odd-shaped single LEDs at a minimum of eight cells per axis.
  const pitch=Math.max(.00025,width/384,height/256,Math.sqrt(width*height/48000));
  const w=Math.max(8,Math.ceil(width/pitch)),h=Math.max(8,Math.ceil(height/pitch));
  const depth=new Float32Array(w*h).fill(-Infinity),mask=new Uint8Array(w*h);
  const grid={w,h,x0:b[0],z0:b[2],x1:b[3],z1:b[5],dx:width/w,dz:height/h,
    near:sign*b[sign>0?1:4],far:sign*b[sign>0?4:1],sign,depth,mask};
  for(const p of lights)if(valid(p)&&!depthPass(grid,p,0,budget)){rec.limited=true;return rec}
  for(const d of depth)if(d!==-Infinity)rec.samples++;
  if(!rec.samples)return rec;
  rec.areaMm2=round(rec.samples*grid.dx*grid.dz*1e6);
  const sources=new Set(lights.flatMap(p=>[p.sourceId,p.id]).filter(id=>id!=null));
  const buffers=new Set(lights.map(p=>p.positions));
  for(const [meshes,kind,key] of [[covers,1,'coverage'],[parts,2,'obstruction']]){
    for(const p of meshes){
      if(!valid(p)||buffers.has(p.positions))continue;
      if(kind===2&&(sources.has(p.id)||p.sourceLink&&sources.has(p.sourceId)||sources.has(p.originId)))continue;
      if(!depthPass(grid,p,kind,budget)){rec.limited=true;return rec}
    }
    let hits=0;
    for(const value of mask)if(value&kind)hits++;
    rec[key]=round(100*hits/rec.samples);
  }
  return rec;
}
function diagnose(emitters=[],covers=[],parts=[]){
  const groups=new Map(),budget={faces:MAX_FACES,cells:MAX_CELLS};
  for(const item of emitters){
    // The addressed side walls carry the station lookup. Only the luminous
    // aperture belongs in the denominator for coverage and occlusion.
    if(item?.wall)continue;
    const name=item?.name??item?.lampName;
    if(typeof name!=='string'||!/^[a-z][a-z0-9_]{0,63}$/.test(name))continue;
    if(!groups.has(name)){
      if(groups.size>=MAX_GROUPS)continue;
      groups.set(name,[]);
    }
    groups.get(name).push(item);
  }
  const bodies=parts.filter(p=>p&&opaque(p));
  return Object.fromEntries(Array.from(groups,([name,list])=>[name,measure(name,list,covers,bodies,budget)]));
}
module.exports={diagnose};
