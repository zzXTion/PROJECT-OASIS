'use strict';
// A single action on one side has one budget. A second physical aperture
// shares that budget, independently of the number of triangles or UV seams.
// The units are relative surface output, not measured lumens or candela.
const {min,max,hypot,sqrt,PI}=Math;
const sum=a=>a.reduce((s,x)=>s+x,0);
const projected=c=>c.projectedArea>0?c.projectedArea:c.area;
function haloShares(rows){
  // Disc intersection relative to the smaller footprint, using the same
  // apparent diagonal for emitters of equal dimensions. Only the halo is
  // attenuated. Two fully overlapping spots share one halo contribution.
  const radius=c=>.5*hypot(c.size[0],c.size[2]);
  return rows.map((a,i)=>{
    if(!a.car)return a.share;
    let overlap=0;
    const r=radius(a);
    for(const [j,b] of rows.entries()){
      if(j===i)continue;
      const d=hypot(a.center[0]-b.center[0],a.center[2]-b.center[2]),s=radius(b);
      if(d>=r+s)continue;
      if(d<=Math.abs(r-s)){overlap++;continue}
      const acos=x=>Math.acos(max(-1,min(1,x)));
      const cap=r*r*acos((d*d+r*r-s*s)/(2*d*r))+s*s*acos((d*d+s*s-r*r)/(2*d*s))-
        .5*sqrt(max(0,(r+s-d)*(d+r-s)*(d-r+s)*(d+r+s)));
      overlap+=min(1,max(0,cap/(PI*min(r,s)**2)));
    }
    return a.share/(1+overlap);
  });
}
function allocate(target,matches,layout){
  if(!target.length||matches.length!==target.length)return [];
  const area=target.map(projected),total=sum(area);
  if(!area.every(x=>Number.isFinite(x)&&x>0))return [];
  // A matched native array contributes its own relative projected areas.
  // Geometric mean preserves identical arrays. Reusing a single projector
  // many times never multiplies its total flux. Leave unassigned cells alone.
  const weights=area.map((a,i)=>!matches[i]?0:layout?sqrt(a*projected(matches[i].cell)):a);
  const pool=sum(area.map((a,i)=>matches[i]?a:0)),norm=sum(weights);
  if(!(norm>0&&Number.isFinite(norm)))return [];
  const rows=target.map((t,i)=>{
    const m=matches[i],a=area[i],cell=m?.cell;
    const share=m?(pool/total)*(weights[i]/norm):a/total;
    const q={cell:i,center:t.center,size:t.size,area:a,share,gain:share*total/a,car:m?.car??null};
    if(cell){
      const focus=cell.focus?.every(x=>Number.isFinite(x)&&x>=0&&x<=1)?cell.focus:[.5,.5,.5];
      Object.assign(q,{source:m.source,score:m.score,donorIndex:cell.donorIndex,index:cell.index,
        n:cell.n,selectors:cell.selectors,focus:t.center.map((x,j)=>x+(focus[j]-.5)*t.size[j])});
    }
    return q;
  });
  const halo=haloShares(rows);
  for(let i=0;i<rows.length;i++)rows[i].halo=halo[i];
  return rows;
}
// Face membership comes from the target mesh, never from the donor.
// A single vertex cannot carry two optical properties. Ambiguous boundary
// vertices are not silently claimed by the later chamber.
function mapping(fill,target,rows){
  const ids=new Int32Array(fill.indices.length/3).fill(-1);
  const power=new Array(fill.positions.length/3);
  for(const [i,c] of target.entries())for(const f of c.faces){
    if(f<0||f>=ids.length||ids[f]!==-1)return;
    ids[f]=i;
    for(let j=0;j<3;j++){
      const v=fill.indices[f*3+j];
      if(power[v]&&power[v]!==rows[i])return;
      power[v]=rows[i];
    }
  }
  if(ids.includes(-1))return;
  return {cellIds:ids,cellPower:power};
}
module.exports={allocate,mapping,haloShares};
