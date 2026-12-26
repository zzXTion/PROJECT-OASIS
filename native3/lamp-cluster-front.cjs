'use strict';
// Nested projector arrays in vehicle metres, +Y towards the viewer. Coated
// covers, clear projectors and opaque bezels may use the very same atlas.
// Keep all segmentation local to detection. Never change a part's role.
const {model:M}=require('./workshop.cjs');
const {fit}=require('./lamp-aperture-fit.cjs');
const {compareSource}=require('./lamp-fitted.cjs');
const {min,max,abs,hypot,sqrt}=Math;
const span=(b,i)=>b[i+3]-b[i],mid=(b,i)=>(b[i+3]+b[i])*.5;
const contains=(b,x,z)=>b[0]<=x&&x<=b[3]&&b[2]<=z&&z<=b[5];
function boundsOf({positions:v,indices:t}){
  const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(const i of t)for(let j=0;j<3;j++){
    const x=v[3*i+j];b[j]=min(b[j],x);b[j+3]=max(b[j+3],x);
  }
  return b;
}
// Read opacity at the local triangle, not the average of the material.
// Missing maps cannot nominate a pane or supply reliable backing evidence.
function layers(p,context){
  const {indices:t,uv}=p,solid=[],clear=[];
  const mapped=Number.isInteger(p.imageIndex)&&p.imageIndex>=0;
  if(p.alphaMode==='OPAQUE'||p.alphaMode==='MASK'||!mapped&&(p.alpha??1)>=.96)return {solid:t};
  const tint=/^#[0-9a-f]{6}$/i.test(p.color)?[1,3,5].map(i=>parseInt(p.color.slice(i,i+2),16)/255):[1,1,1];
  for(let i=0;i<t.length;i+=3){
    const coord=k=>(uv[2*t[i]+k]+uv[2*t[i+1]+k]+uv[2*t[i+2]+k])/3;
    const tex=mapped?(uv&&context.sample(p,coord(0),coord(1))):[255,255,255,255];
    if(!tex)return {solid:t,unknown:true};
    const a=tex[3]*(p.alpha??1)/255;
    if(a>=.96)solid.push(t[i],t[i+1],t[i+2]);
    else if(a>.035&&a<.87){
      const r=tex[0]*tint[0],g=tex[1]*tint[1],b=tex[2]*tint[2];
      if(max(r,g,b)>25&&min(r,g,b)>.55*max(r,g,b))clear.push(t[i],t[i+1],t[i+2]);
    }
  }
  return {solid,clear};
}
function profile(piece){
  const {positions:v,indices:t}=piece;
  let out=0,back=0;
  for(let i=0;i<t.length;i+=3){
    const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
    const y=(v[b+2]-v[a+2])*(v[c]-v[a])-(v[b]-v[a])*(v[c+2]-v[a+2]);
    if(y>0)out+=y;else back-=y;
  }
  return out>=back*.65?out*.5:0;
}
function depth({positions:v,indices:t},x,z,budget){
  if((budget.left-=t.length)<0)return -Infinity;
  let best=-Infinity;
  for(let i=0;i<t.length;i+=3){
    const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
    const u=v[b]-v[a],w=v[b+2]-v[a+2],s=v[c]-v[a],r=v[c+2]-v[a+2],det=u*r-s*w;
    if(abs(det)<1e-12)continue;
    const dx=x-v[a],dz=z-v[a+2],h=(dx*r-dz*s)/det,k=(dz*u-dx*w)/det;
    if(h< -1e-6||k< -1e-6||h+k>1.000001)continue;
    best=max(best,v[a+1]+h*(v[b+1]-v[a+1])+k*(v[c+1]-v[a+1]));
  }
  return best;
}
function scene({parts,bounds},context){
  const width=span(bounds,0),height=span(bounds,2),cx=mid(bounds,0),front=mid(bounds,1)+.245*span(bounds,1);
  const pool={lf:[],rf:[]},records=[];
  let work=450000;
  for(const p of parts){
    if(!p.indices?.length||!p.positions?.length||p.edit?.hidden||p.alpha===0)continue;
    const box=p.bounds?.length===6?p.bounds:boundsOf(p);
    if(box[4]<front)continue;
    const link=context.owner(p),side=/^headlightcase_(lf|rf)$/.exec(link)?.[1];
    const neutral=(!link||link==='chassis')&&box[1]>front&&span(box,0)<.5*width;
    if(!side&&!neutral){
      if(!(p.alphaMode==='BLEND'&&p.alpha<.96))records.push({p,b:box});
      continue;
    }
    if((work-=p.indices.length)<0)return;
    const {solid,clear,unknown}=layers(p,context);
    if(solid.length){
      const mask=solid===p.indices?p:{...p,indices:Uint32Array.from(solid)};
      records.push({p:mask,b:box,support:!unknown&&(side||neutral)});
    }
    if(!clear?.length||p.coverRole==='exclude'||p.coverRole==='housing'||p.coverRole==='core'||
      p.skipCoverRecognition||p.fixedGlass||p.pane||p.mirrorLens||p.edit?.glassBinding||
      /fog(?:light|lamp)|indicator|turnsignal|marker|daytime|window|mirror|windscreen|decal|badge|雾灯|转向灯|日行|车窗|后视镜/i.test(context.label(p)))continue;
    const pane={...p,indices:Uint32Array.from(clear),vertices:p.positions.length/3};
    const pieces=pane.positions instanceof Float32Array&&clear.length>6?M.pieces(pane):null;
    if(pieces?.length>256)continue;
    for(const piece of pieces?.length?pieces:[pane]){
      const b=boundsOf(piece),x=mid(b,0),z=mid(b,2),w=span(b,0),h=span(b,2);
      const corner=x<cx?'lf':'rf',lateral=abs(x-cx)/width,vertical=(z-bounds[2])/height;
      if(side&&side!==corner||mid(b,1)<front||lateral<.13||lateral>.47||vertical<.17||vertical>.81||
        w<.009*width||w>.34*width||h<.012*height||h>.31*height||span(b,1)>2.5*max(w,h))continue;
      const area=profile(piece);
      if(area<.31*w*h||area>1.2*w*h)continue;
      pool[corner].push({p,piece,b,x,z,w,h,area,link,side,d:1,diameter:sqrt(w*h)});
      if(pool[corner].length>80)return;
    }
  }
  return {width,cx,records,pool};
}
// Opposite pairs cancel the tilt of a flat inset or decorative strip. The
// crown of a projector must protrude on at least two independent axes.
function convex(s,budget){
  const sample=(dx,dz)=>depth(s.piece,s.x+dx,s.z+dz,budget);
  const centre=sample(0,0);
  let arcs=0;
  for(let k=0;k<4;k++){
    const dx=.32*s.w*Math.cos(k*Math.PI/4),dz=.32*s.h*Math.sin(k*Math.PI/4);
    const sag=centre-.5*(sample(dx,dz)+sample(-dx,-dz));
    if(sag>.015*s.diameter&&sag<.55*s.diameter)arcs++;
  }
  return arcs>=2;
}
// A transparent island only qualifies inside a larger cover and in front
// of a physical lamp body. Demand backing in multiple quadrants, using the
// frontmost opaque layer, so a blocked centre or empty lens cannot suffice.
function backed(cell,cover,records,budget){
  const {x,z,w,h,diameter}=cell;
  let hits=0;
  for(const [u,v] of [[0,0],[-.2,-.2],[-.2,.2],[.2,-.2],[.2,.2]]){
    const a=x+u*w,c=z+v*h;
    const y=depth(cell.piece,a,c,budget),outer=depth(cover.piece,a,c,budget);
    if(!(outer-y>.004&&outer-y<max(.055,3.6*diameter)))continue;
    let base=-Infinity;
    for(const r of records)if(r.support&&(!cell.side||r.support===cell.side||r.support===true)&&
      contains(r.b,a,c)&&r.b[4]>y-2.5*diameter)base=max(base,depth(r.p,a,c,budget));
    if(y-base>.0005&&y-base<2.5*diameter)hits++;
  }
  return hits>=3&&budget.left>=0;
}
function arrays(lenses,state,budget){
  const groups=[];
  for(const cover of lenses){
    if(cover.w<.045*state.width||cover.area<.0015*state.width**2)continue;
    const cells=[];
    for(const s of lenses){
      if(s===cover||s.p.coverRole==='cover'||s.w/s.h<.5||s.w/s.h>2.1||
        s.area<.43*s.w*s.h||s.diameter>.65*cover.diameter||
        s.w>cover.w||s.h>cover.h||!contains(cover.b,s.x,s.z)||s.b[1]>=cover.b[4]||
        cells.some(q=>hypot(q.x-s.x,q.z-s.z)<.45*max(q.diameter,s.diameter)))continue;
      s.convex??=convex(s,budget);
      if(s.convex&&backed(s,cover,state.records,budget))cells.push({...s,lensPiece:cover.piece,lensBounds:cover.b});
      if(budget.left<0)return [];
    }
    if(cells.length<2||cells.length>12)continue;
    const sizes=cells.map(s=>s.diameter);
    if(min(...sizes)<.55*max(...sizes))continue;
    cells.sort((a,b)=>b.z-a.z||abs(b.x-state.cx)-abs(a.x-state.cx));
    groups.push({cover,cells,score:cells.reduce((sum,s)=>sum+s.area,0),y:mid(cover.b,1)});
  }
  return groups.sort((a,b)=>b.score-a.score||b.y-a.y);
}
function mirrored(a,b,state){
  if(a.cells.length!==b.cells.length)return false;
  const close=(s,t)=>min(s.diameter,t.diameter)>.74*max(s.diameter,t.diameter)&&
    hypot(s.x+t.x-2*state.cx,s.z-t.z)<max(.006*state.width,.22*s.diameter)&&
    abs(mid(s.b,1)-mid(t.b,1))<max(.012*state.width,.35*s.diameter);
  if(!close(a.cover,b.cover))return false;
  const remaining=b.cells.slice();
  for(const s of a.cells){
    const i=remaining.findIndex(t=>close(s,t));
    if(i<0)return false;
    remaining.splice(i,1);
  }
  return true;
}
function optic({cells,cover},state,budget){
  // A wrapped edge may project twice onto XZ. Keep the nearest optical
  // skin in that region, using the piece itself so its own shared edges
  // do not receive the safety margin used for independent opaque masks.
  const surfaces=cells.map(s=>({...s,p:s.piece}));
  const masks=state.records.concat(surfaces);
  const mesh=fit(surfaces,masks,()=>false,undefined,2000);
  const evidence=compareSource(mesh);
  if(!evidence||evidence.some(r=>r.visibleMm2<.55*r.targetMm2))return;
  const sites=[];
  for(const [i,s] of cells.entries()){
    const [x,y,z]=mesh.points[i],front=depth(cover.piece,x,z,budget);
    if(!(front>y&&abs(front+.0015)<=4))return;
    sites.push({id:s.p.id,link:cover.link||s.link||'chassis',lensId:cover.p.id,q:[x,front+.0015,z],diameter:s.diameter});
  }
  // Match lamp-fitted's single native control. Project the beam from the
  // glass directly in front of that same cell, never between projectors.
  const centre=[0,1,2].map(i=>mesh.points.reduce((n,p)=>n+p[i],0)/mesh.points.length);
  const distance=p=>hypot(...p.map((v,i)=>v-centre[i]));
  const anchor=mesh.points.reduce((a,b)=>distance(a)<=distance(b)?a:b);
  const result={...sites[mesh.points.indexOf(anchor)],sites,confidence:'high',reason:'cluster'};
  return Object.defineProperty(result,'fit',{value:mesh});
}
function detect(input,context){
  if(!input?.parts?.length||input.bounds?.length!==6||!context?.sample)return {};
  const state=scene(input,context);
  if(!state||state.pool.lf.length<3||state.pool.rf.length<3)return {};
  const budget={left:8000000};
  const left=arrays(state.pool.lf,state,budget),right=arrays(state.pool.rf,state,budget);
  for(const a of left)for(const b of right)if(mirrored(a,b,state)){
    const lf=optic(a,state,budget),rf=optic(b,state,budget);
    return lf&&rf?{lf,rf}:{};
  }
  return {};
}
module.exports={detect};
