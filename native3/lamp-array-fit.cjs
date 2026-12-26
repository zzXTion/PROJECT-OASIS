'use strict';
// All coordinates are measured in the vehicle frame. No vehicle metadata
// enters the cost function. Source cells retain their native index even if
// a non-emitting optical insert or a degenerate projection is excluded.
const {measure}=require('./lamp-features.cjs');
const {cells,projectedArea}=require('./lamp-cells.cjs');
const {overlap}=require('./lamp-match.cjs');
const {min,max,abs,hypot,round}=Math;
const fraction=(a,b)=>min(a,b)/max(1e-12,a,b);
const usable=c=>c?.area>0&&c.projectedArea!==0&&c.size[0]>.0005&&c.size[2]>.0005&&c.mask?.some(Boolean);
const bounds=(a,d)=>[min(...a.map(c=>c.center[d]-.5*c.size[d])),max(...a.map(c=>c.center[d]+.5*c.size[d]))];
function normalize(a){
  if(!a.length)return [];
  const ext=[0,1,2].map(i=>bounds(a,i));
  const size=ext.map(([l,h])=>h-l);
  return a.map(c=>({...c,
    relative:c.center.map((x,i)=>size[i]>1e-7?(x-ext[i][0])/size[i]:.5),
    fraction:c.size.map((s,i)=>size[i]>1e-7?s/size[i]:1)}));
}
function sourceCells(group){
  return normalize((group.cells??[]).map((c,donorIndex)=>({...c,donorIndex})).filter(c=>
    usable(c)&&c.material!=='insert'&&c.material!=='trim'));
}
// Masking a lens creates disconnected slivers. Follow optical ownership
// across that cut. Never treat the single shared control as a single cell.
function extract(fill,optic){
  const {positions:p,indices:t,cellStations:s}=fill;
  if(!p?.length||!t?.length||t.length%3)return [];
  if(!optic){
    const found=cells(p,t,'xz',{faces:true});
    return found.every(usable)?found:[];
  }
  const rows=new Map();
  for(let i=0;i<t.length;i+=3){
    const j=s?s[t[i]]:0;
    if(!Number.isInteger(j)||j<0||s&&(s[t[i+1]]!==j||s[t[i+2]]!==j))return [];
    if(!rows.has(j))rows.set(j,{ix:[],faces:[]});
    const r=rows.get(j);
    r.ix.push(t[i],t[i+1],t[i+2]);r.faces.push(i/3);
  }
  if(rows.size!==optic.cells)return [];
  const out=[];
  for(const {ix,faces} of rows.values()){
    const c=measure(p,ix);
    if(!usable(c))return [];
    out.push({...c,faces,projectedArea:projectedArea(p,ix,'xz')});
  }
  return normalize(out);
}
// A small same-proportion emitter can be useful within a much larger
// housing. Shape is evaluated before size, without the whole-car position.
function similarity(a,b,shell=false){
  if(!usable(a)||!usable(b))return 0;
  const [w,d,h]=a.size,[x,y,z]=b.size;
  const shape=fraction(w*z,h*x),width=fraction(w,x),height=fraction(h,z);
  const mask=overlap(a.mask,b.mask);
  if(shape<.5||mask<.5||min(width,height)<(shell?.42:.18))return 0;
  let e=0,n=0;
  for(let i=0;i<a.curve.length;i++)if(a.curve[i]!=null&&b.curve[i]!=null){
    e+=abs(a.curve[i]-b.curve[i]);n++;
  }
  if(!n)return 0;
  const curve=1/(1+4*e/n);
  const thickness=fraction(.1+d/hypot(w,h),.1+y/hypot(x,z));
  const scale=Math.sqrt(width*height);
  const v=shell?38*mask+20*shape+20*scale+14*curve+8*thickness:
    38*mask+30*shape+14*scale+10*curve+8*thickness;
  // A matching box alone must not promote a half-occupied face into
  // a full rectangular emitter. Retain it only for compatible arrays.
  return min(mask<.65||shape<.6?74:100,round(v));
}
// Minimum-cost perfect bipartite assignment. Row order and the original
// indexing of disconnected triangles do not determine correspondence.
function assignment(matrix){
  const n=matrix.length;
  if(!n||matrix.some(r=>r.length!==n))return;
  const u=new Float64Array(n+1),v=u.slice(),p=new Int32Array(n+1),prev=p.slice();
  for(let i=1;i<=n;i++){
    p[0]=i;
    const seen=new Uint8Array(n+1),cost=new Float64Array(n+1).fill(Infinity);
    let k=0;
    do {
      seen[k]=1;
      const m=p[k];
      let delta=Infinity,next=0;
      for(let j=1;j<=n;j++)if(!seen[j]){
        const d=matrix[m-1][j-1]-u[m]-v[j];
        if(d<cost[j]){cost[j]=d;prev[j]=k}
        if(cost[j]<delta){delta=cost[j];next=j}
      }
      if(!Number.isFinite(delta))return;
      for(let j=0;j<=n;j++){
        if(seen[j]){u[p[j]]+=delta;v[j]-=delta}
        else cost[j]-=delta;
      }
      k=next;
    }while(p[k]);
    do {const j=prev[k];p[k]=p[j];k=j}while(k);
  }
  const match=[];
  for(let j=1;j<=n;j++)match[p[j]-1]=j-1;
  return match;
}
function arrangement(a,b){
  if(a.length<2||a.length!==b.length)return;
  const scores=a.map(t=>b.map(g=>{
    const shape=similarity(t,g);
    const offset=hypot(t.relative[0]-g.relative[0],t.relative[2]-g.relative[2]);
    const span=Math.sqrt(fraction(t.fraction[0],g.fraction[0])*fraction(t.fraction[2],g.fraction[2]));
    if(shape<60||offset>.24||span<.38)return 0;
    return .52*shape+30*max(0,1-offset*3)+18*span;
  }));
  const pick=assignment(scores.map(row=>row.map(x=>x>=60?100-x:Infinity)));
  if(!pick)return;
  const score=round(pick.reduce((s,j,i)=>s+scores[i][j],0)/a.length);
  // Pairwise offsets reject a different topology that still happens to
  // fit in the same bounding box. A common translation cancels here.
  for(let i=0;i<a.length;i++)for(let j=0;j<i;j++){
    const delta=d=>a[i].relative[d]-a[j].relative[d]-b[pick[i]].relative[d]+b[pick[j]].relative[d];
    if(hypot(delta(0),delta(2))>.31)return;
  }
  if(score>=75)return {score,pick,scores:pick.map((j,i)=>round(scores[i][j]))};
}
function layouts(target,refs){
  if(target.length<2)return [];
  const out=[];
  for(const item of refs){
    if(item.complete===false)continue;
    const fit=arrangement(target,item.cells);
    if(fit)out.push({...item,...fit});
  }
  return out.sort((a,b)=>b.score-a.score);
}
function singles(target,refs){
  const out=[];
  for(const {car,source,cells} of refs)for(const cell of cells){
    const score=similarity(target,cell);
    if(score>=75)out.push({car,source,cell,score});
  }
  return out.sort((a,b)=>b.score-a.score);
}
module.exports={extract,sourceCells,similarity,arrangement,layouts,singles,assignment,normalize};
