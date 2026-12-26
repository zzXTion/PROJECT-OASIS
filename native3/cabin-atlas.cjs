'use strict';
// Partition the game's fixed 2048² colour/normal pair. The exterior is
// allocated first at exactly its previous resolution. Search the remaining
// two-dimensional space for the largest cabin scale that fits, including
// small independent high-density crops inside a much larger source sheet.
const {inventory,raster,linear}=require('./source-colours.cjs');
const SIZE=2048,PAD=8,MAX=SIZE-2*PAD,REPEAT=10497;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const area=b=>(b[2]-b[0])*(b[3]-b[1]);
const union=(a,b)=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])];
function boxOf(p,w,h){
  if(p.cabinGrid)return [0,0,1,1];
  const a=[Infinity,Infinity,-Infinity,-Infinity];
  for(let j=0;j<p.uv.length;j++){
    const c=j&1;
    a[c]=Math.min(a[c],p.uv[j]);a[c+2]=Math.max(a[c+2],p.uv[j]);
  }
  if(!a.every(Number.isFinite))throw Error('Invalid cabin UV for '+p.id);
  for(let c=0;c<2;c++){
    const n=c?h:w;
    // Retain the nominal range of complete sheets. For small, isolated
    // islands leave one source texel to cover bilinear filtering.
    const inside=a[c]>=0&&a[c+2]<=1;
    const l=Math.floor(a[c]*n)-1,r=Math.ceil(a[c+2]*n)+1;
    a[c]=(inside?Math.max(0,l):l)/n;
    a[c+2]=(inside?Math.min(n,r):r)/n;
  }
  return a;
}
function matching(a,b){
  return a===b||a?.length===b?.length&&a?.every((v,i)=>Math.abs(v-b[i])<1e-6);
}
function describe(p,images,plan){
  const src=images.get(p.imageIndex),uv=p.cabinGrid?p.cabinSourceUV:p.uv;
  const image=src&&uv?src:null;
  const {cabinGrid:grid,cabinVertex:vertex,cabinAux:aux}=p;
  const base=p.textures?.base,e=p.textures?.emission;
  const s=p.wrapS??base?.wrapS??REPEAT,t=p.wrapT??base?.wrapT??REPEAT;
  const fallback=[1,3,5].map(i=>linear[parseInt((p.color??'#ffffff').slice(i,i+2),16)]);
  const raw=p.cabinBaseFactor&&!p.cabinGraphic?p.cabinBaseFactor:fallback;
  const factor=Array.from({length:3},(_,i)=>raw[i]*(vertex?.uniform?.[i]??1));
  const normal=typeof plan==='object'?plan:null;
  const own=grid||vertex&&!vertex.uniform||normal?.project||e?.uv&&!matching(e.uv,p.cabinAux?.uv??base?.uv);
  const signature=JSON.stringify([image?p.imageIndex:null,factor,s,t,normal?.key,p.art?.threshold??0,
    vertex?.uniform?.[3]??1,own?p.id:null,p.alphaMode==='BLEND'?p.alpha??1:null,
    e?.imageIndex,e?.wrapS,e?.wrapT,p.cabinPbr?.emissiveFactor,p.cabinPbr?.emissiveStrength,
    aux?.imageIndex,!!grid,!!p.cabinGraphic,p.alphaMode,p.cabinPbr?.unlit,
    // Dynamic display layers can repurpose a channel of the private sheet.
    // A print on another piece must never acquire the display's data.
    p.interiorDetail==='display'?p.id:null]);
  const cell=grid?(image?Math.min(256,Math.ceil(MAX/Math.max(grid.w,grid.h))):16):0;
  const w=grid?grid.w*cell:image?.width??images.get(aux?.imageIndex)?.width??normal?.width??256;
  const h=grid?grid.h*cell:image?.height??images.get(aux?.imageIndex)?.height??normal?.height??256;
  const box=image||aux||grid?boxOf(p,w,h):null;
  return {signature,image,factor,s,t,w,h,box,normal,grid,p};
}
function groupsFor(rows){
  if(rows.length<2||!rows[0].box)return [{rows,box:rows[0].box}];
  // A shared atlas may contain only a handful of pixels of lettering in
  // one corner. Allow small crops to recapture native density, even when
  // another part uses almost the whole sheet. Only merge compatible maps.
  const groups=[];
  rows.sort((a,b)=>area(b.box)-area(a.box));
  for(const r of rows){
    let best,box,score=Infinity;
    for(const g of groups){
      const b=union(g.box,r.box),a=area(b);
      const tiny=area(r.box)<.025*area(g.box)&&area(r.box)*r.w*r.h<65536;
      if(tiny||a>1.08*(area(g.box)+area(r.box)))continue;
      if(a-area(g.box)<score){best=g;box=b;score=a-area(g.box)}
    }
    if(!best&&groups.length>=64){
      best=groups[0];box=union(best.box,r.box);
    }
    if(best){best.box=box;best.rows.push(r)}
    else groups.push({rows:[r],box:r.box});
  }
  return groups;
}
function gather(parts,images,plans,baseline){
  const pool=new Map(),refs=new Map(),exterior=new Set(),badges=new Map();
  for(const p of parts){
    if(!p.cabinFinish){
      const item=baseline.refs.get(String(p.id));
      if(p.interiorDetail==='badge'&&item.src&&item.art){
        // Isolate the cockpit owner's artwork even when the same emblem
        // also occurs on the hood. Exterior placements retain their sizes.
        if(!badges.has(item))badges.set(item,{...item,detail:true,priority:5});
        refs.set(String(p.id),badges.get(item));continue;
      }
      exterior.add(item);refs.set(String(p.id),item);
      continue;
    }
    const r=describe(p,images,plans.get(p.id));
    const list=pool.get(r.signature)??[];
    list.push(r);pool.set(r.signature,list);
  }
  const items=[...exterior,...badges.values()];
  for(const rows of pool.values())for(const {rows:group,box} of groupsFor(rows)){
    const r=group[0],du=box?box[2]-box[0]:0,dv=box?box[3]-box[1]:0;
    const size=(n,k)=>box?clamp(Math.ceil(n*k-1e-8),1,MAX):4;
    const goalW=size(r.w,du),goalH=size(r.h,dv);
    const small=goalW*goalH<=65536;
    const boost=Math.max(...group.map(({p})=>({weave:4,legend:3.5,display:3.5,cutout:1.75}[p.interiorDetail]??1)));
    const priority=Math.max(boost,small?2.5:r.p.art?.threshold||r.p.cabinFinish==='display'?1.5:1);
    const item={job:r,box,goalW,goalH,priority,art:r.p.art,
      ids:group.map(g=>g.p.id)};
    // A monochrome material can carry a much denser independent normal.
    // Only use a directly aligned texture's dimensions here. Projected
    // normals live on an unrelated UV domain.
    const grain=group.find(g=>g.p.interiorGrain)?.p.interiorGrain;
    if(grain&&box&&r.normal&&!r.normal.project&&!r.grid)
      item.normalGoal=[Math.ceil(grain[0]*du),Math.ceil(grain[1]*dv)];
    item.protected=group.some(g=>g.p.role!=='内饰'||g.p.interiorDetail||g.p.art||g.p.cabinGraphic||g.p.cabinVertex||g.grid);
    for(const {p} of group)refs.set(String(p.id),item);
    items.push(item);
  }
  return {items,refs};
}
// Maximal free rectangles with deterministic ordering. All placement
// attempts are pure: a failed search cannot corrupt the baseline tiles.
function pack(items,scale,mode,sizes){
  const rects=items.map(item=>{
    if(sizes){
      const [w,h]=sizes.get(item);
      return {item,w,h,minW:w,minH:h};
    }
    const edge=(n,k,priority)=>Math.min(n,Math.max(4,k*6,Math.floor(n*scale*priority)))+2*PAD;
    if(!item.job&&!item.detail){
      const w=item.tile.width+2*PAD,h=item.tile.height+2*PAD;
      return {item,w,h,minW:w,minH:h};
    }
    const axis=(n,k,m,min)=>Math.max(min??0,edge(n,k??0,m));
    const mw=item.detail?item.tile.width+2*PAD:0,mh=item.detail?item.tile.height+2*PAD:0;
    const w=axis(item.goalW,item.job?.grid?.w,item.priority,mw),h=axis(item.goalH,item.job?.grid?.h,item.priority,mh);
    // The native-density boost of a thin detail stripe should never force
    // every large sheet to shrink. Place it after the main maps, at the
    // largest size the remaining free rectangles actually accept.
    const minW=mode===2?axis(item.goalW,item.job?.grid?.w,1,mw):w;
    const minH=mode===2?axis(item.goalH,item.job?.grid?.h,1,mh):h;
    return {item,w,h,minW,minH};
  });
  if(rects.reduce((n,r)=>n+r.minW*r.minH,0)>SIZE*SIZE)return;
  // Reserve mode prioritises large shared sheets ahead of new long cuts,
  // retaining their origin when possible to avoid UV round-off changes.
  const key=r=>mode===3?r.w+r.h+Math.min(r.w,r.h):mode===1?r.w*r.h:Math.max(r.minW,r.minH);
  rects.sort((a,b)=>key(b)-key(a)||b.h-a.h||b.w-a.w);
  let free=[{x:0,y:0,w:SIZE,h:SIZE}];
  for(const r of rects){
    let slot,best=Infinity;
    for(const f of free){
      const dx=f.w-r.w,dy=f.h-r.h;
      if(dx<0||dy<0)continue;
      const score=mode&&mode!==3?f.w*f.h-r.w*r.h:Math.min(dx,dy)*SIZE+Math.max(dx,dy);
      if(score<best){best=score;slot=f}
    }
    if(!slot&&mode===2&&(r.minW<r.w||r.minH<r.h)){
      let fit=0;
      for(const f of free){
        if(f.w<r.minW||f.h<r.minH)continue;
        const ratio=Math.min((f.w-2*PAD)/(r.w-2*PAD),(f.h-2*PAD)/(r.h-2*PAD));
        if(ratio>fit){fit=ratio;slot=f}
      }
      if(slot){
        r.w=Math.min(slot.w,Math.max(r.minW,Math.floor((r.w-2*PAD)*fit)+2*PAD));
        r.h=Math.min(slot.h,Math.max(r.minH,Math.floor((r.h-2*PAD)*fit)+2*PAD));
      }
    }
    if(!slot)return;
    const {x,y}=slot,end=x+r.w,bottom=y+r.h,next=[];
    r.x=x;r.y=y;
    for(const f of free){
      const right=f.x+f.w,low=f.y+f.h;
      if(end<=f.x||bottom<=f.y||x>=right||y>=low){next.push(f);continue}
      if(x>f.x+2*PAD)next.push({...f,w:x-f.x});
      if(y>f.y+2*PAD)next.push({...f,h:y-f.y});
      if(right>end+2*PAD)next.push({...f,x:end,w:right-end});
      if(low>bottom+2*PAD)next.push({...f,y:bottom,h:low-bottom});
    }
    if(next.length>768)return;
    free=next.filter((a,i)=>!next.some((b,j)=>i!==j&&a.x>=b.x&&a.y>=b.y&&a.x+a.w<=b.x+b.w&&
      a.y+a.h<=b.y+b.h&&(a.w!==b.w||a.h!==b.h||i>j)));
  }
  return rects;
}
function grainSpace(items,fit){
  // Trial layouts start from the actual adopted sizes, never just the
  // priority formula. A denser grain cannot shrink a badge, display,
  // independent print or exterior owner. Only ordinary cabin surfaces
  // may trade up to 6% per axis if spare rectangles are too fragmented.
  const rows=fit.filter(({item:t,w,h})=>t.normalGoal&&!t.protected&&
    Math.max(t.normalGoal[0]/(w-2*PAD),t.normalGoal[1]/(h-2*PAD))>1);
  if(!rows.length||items.length>768)return fit;
  const sizes=new Map();
  const retry=()=>pack(items,1,0,sizes)||pack(items,1,1,sizes)||pack(items,1,2,sizes);
  const cost=({item:t,w,h})=>Math.max(t.normalGoal[0]/5+2*PAD,w)*Math.max(t.normalGoal[1]/5+2*PAD,h)-w*h;
  rows.sort((a,b)=>cost(a)-cost(b));
  const target=({item:t,w,h},d)=>[Math.max(w,Math.ceil(t.normalGoal[0]/d)+2*PAD),
    Math.max(h,Math.ceil(t.normalGoal[1]/d)+2*PAD)];
  function improve(best,d,count){
    // Once a common density is guaranteed, spend only free space on the
    // least expensive additional refinements. Bound layout attempts.
    for(const r of rows.slice(0,Math.min(4,count))){
      for(let i=d-1;i>=1;i--){
        const prior=sizes.get(r.item),next=target(r,i);
        if(next[0]===prior[0]&&next[1]===prior[1])continue;
        sizes.set(r.item,next);
        const grown=retry();
        if(!grown){sizes.set(r.item,prior);break}
        best=grown;
      }
    }
    return best;
  }
  for(const shrink of [1,.97,.94]){
    for(const {item:t,w,h} of fit){
      const resize=t.job&&!t.protected&&!t.normalGoal&&Math.min(w,h)>64+2*PAD;
      const scaled=v=>resize?Math.ceil((v-2*PAD)*shrink)+2*PAD:v;
      sizes.set(t,[scaled(w),scaled(h)]);
    }
    for(const divisor of [1,2,3,4,5]){
      let added=0;
      for(const r of rows){
        const [w,h]=target(r,divisor);
        sizes.set(r.item,[w,h]);added+=w*h-r.w*r.h;
      }
      if(!added||added>SIZE*SIZE/6)continue;
      const grown=retry();
      if(grown)return improve(grown,divisor,rows.length);
    }
    // A very large or repeatedly tiled texture must not block all of the
    // remaining candidates. Try a bounded number of smaller groups.
    if(shrink===.94){
      for(let count=rows.length;count>1;){
        const n=Math.floor(count/2);
        for(const r of rows.slice(n,count))sizes.set(r.item,[r.w,r.h]);
        count=n;
        const grown=retry();
        if(grown)return improve(grown,5,n);
      }
    }
  }
  return fit;
}
function arrange(items){
  if(items.length>1800)return;
  let lo=0,hi=1,fit;
  for(let i=0;i<15;i++){
    const scale=i===0?1:i===1?0:(lo+hi)/2;
    const placed=pack(items,scale,0)||pack(items,scale,1)||pack(items,scale,2);
    if(placed){fit=placed;lo=scale;if(scale===1)break}
    else {hi=scale;if(!scale)return}
  }
  for(const {item,x,y,w,h} of grainSpace(items,fit)){
    const tile=item.tile={x:x+PAD,y:y+PAD,width:w-2*PAD,height:h-2*PAD};
    if(item.box)tile.box=item.box;
  }
  return lo;
}
function allocate(parts,images,full,plans,paint){
  const baseline=inventory(parts.map(p=>p.cabinOriginal??p),images);
  const layout=gather(parts,full,plans,baseline);
  const scale=arrange(layout.items);
  if(scale===undefined)return;
  if(parts.some(p=>p.cabinNormalDensity)){
    const candidates=parts.filter(p=>p.cabinNormalDensity&&p.cabinFinish)
      .map(p=>describe(p,full,plans.get(p.id)));
    require('./cabin-normal-density.cjs').reserve(layout,candidates,pack,SIZE,PAD);
  }
  const result=raster(layout,(color,normal,item)=>{
    if(!item.job)return false;
    paint(color,item);
    return true;
  });
  const jobs=layout.items.filter(i=>i.job);
  const pixels=list=>list.reduce((n,i)=>n+i.tile.width*i.tile.height,0);
  const report={size:SIZE,padding:PAD,scale,exteriorPixels:pixels(layout.items.filter(i=>!i.job)),
    cabinPixels:pixels(jobs),tiles:jobs.length,regions:jobs.map(({ids,tile,goalW,goalH,job,normalGoal,normalDensity})=>({
      ids,width:tile.width,height:tile.height,goalW,goalH,
      ...(normalDensity?{normalDensity}:{}),
      ...(normalGoal?{normalGoal}:{}),
      vertex:job.p.cabinVertex?.uniform?'uniform':job.grid?'cells':job.p.cabinVertex?'interpolated':undefined,
      source:job.image?[job.w,job.h]:undefined
    }))};
  return {...result,jobs,allocation:report};
}
module.exports={allocate};
