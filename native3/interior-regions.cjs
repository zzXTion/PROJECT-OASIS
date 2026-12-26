'use strict';
// Region analysis runs before atlas packing. A BLEND or MASK declaration
// describes a whole primitive, often an atlas shared by quite different
// objects. Only release a triangle to a stock surface when its own filtered
// alpha footprint is opaque. Never change the GLB or its face order here.
const {sampler,wrap}=require('./cabin-sample.cjs');
const {linear}=require('./source-colours.cjs');
const {encode}=require('./cabin-raster.cjs');
const unit=x=>Number.isFinite(x)&&x>=0&&x<=1;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const reasons=['surface','blend','mask','missing-alpha','zero-area','vertex-color','artwork',
  'contrast','missing-texture','transmission','manual','capacity'];
const types=['opaque','blend','mask','unknown'];
const kind=code=>types[code%16]??'opaque';
const channels=7;
const sampleWeights=[[1/6,1/6],[2/3,1/6],[1/6,2/3]];
function address(i,n,mode){
  if(i>=0&&i<n)return i;
  if(mode===33071)return clamp(i,0,n-1);
  const q=((i%n)+n)%n;
  return mode===33648&&(Math.floor(i/n)&1)?n-1-q:q;
}
function extremes(){
  return {lo:255,hi:0,r:255,g:255,b:255,R:0,G:0,B:0,jump:0,expanded:false};
}
function include(e,d,k){
  const r=d[k],g=d[k+1],b=d[k+2],a=d[k+3];
  e.lo=Math.min(e.lo,a);e.hi=Math.max(e.hi,a);
  e.r=Math.min(e.r,r);e.g=Math.min(e.g,g);e.b=Math.min(e.b,b);
  e.R=Math.max(e.R,r);e.G=Math.max(e.G,g);e.B=Math.max(e.B,b);
}
// A giant UV range cannot multiply the work by the number of repeats.
// Use a conservative image bound when the per-panel budget is exhausted.
function whole(map){
  if(map.extrema)return map.extrema;
  const {img}=map;
  const e=extremes(),stride=4*img.width,d=img.rgba;
  for(let k=0;k<d.length;k+=4){
    include(e,d,k);
    if(e.jump>=72)continue;
    if(k%stride)e.jump=Math.max(e.jump,step(d,k,k-4));
    if(k>=stride)e.jump=Math.max(e.jump,step(d,k,k-stride));
  }
  e.expanded=true;
  map.extrema=e;
  return e;
}
function step(d,i,j){
  return Math.max(Math.abs(d[i]-d[j]),Math.abs(d[i+1]-d[j+1]),Math.abs(d[i+2]-d[j+2]));
}
// Tileable fabric can have the same channel range as a printed label. If
// the chart actually repeats AND strong edges occur throughout the map,
// leave that question to the pattern classifier. A sparse stitch or logo
// does not pass the density test. This never changes the alpha decision.
function repeatedGrain(map){
  const {img:{width:w,height:h,rgba:d},spec:{uv,wrapS,wrapT}}=map;
  let x=Infinity,y=Infinity,X=-Infinity,Y=-Infinity;
  for(let k=0;k<uv.length;k+=2){
    x=Math.min(x,uv[k]);X=Math.max(X,uv[k]);y=Math.min(y,uv[k+1]);Y=Math.max(Y,uv[k+1]);
  }
  if(!(wrapS!==33071&&X-x>2||wrapT!==33071&&Y-y>2))return false;
  // A repeat seam can have an abrupt colour jump absent inside the
  // source image. It is not an inscription and needs no per-face scan.
  const e=whole(map);
  if(e.jump<72||Math.max(e.R-e.r,e.G-e.g,e.B-e.b)<100)return true;
  const samples=Math.min(4096,w*h);
  let high=0;
  for(let k=0;k<samples;k++){
    const i=samples===w*h?k:Math.floor(((k+.5)*Math.SQRT2%1)*w*h);
    const j=i%w===0?i:i-1,l=i<w?i:i-w;
    if(Math.max(step(d,4*i,4*j),step(d,4*i,4*l))>=80)high++;
  }
  return high>samples*.15;
}
// Scan only rows touching the UV triangle. Intersect each row's filter
// footprint with its three edges; linear filtering widens each side by
// half a texel. This catches a single transparent pixel or a one-pixel
// inscription that fixed barycentric probes alone can miss.
function footprint(map,a,b,c,work,opaque){
  const {spec:{uv,magFilter,wrapS:s,wrapT:t},img}=map,{width:w,height:h,rgba}=img;
  const linearFilter=magFilter!==9728,margin=linearFilter ? .5 : 0;
  const x=uv[2*a]*w,y=uv[2*a+1]*h,u=uv[2*b]*w,v=uv[2*b+1]*h,m=uv[2*c]*w,n=uv[2*c+1]*h;
  const X=Math.min(x,u,m),Y=Math.min(y,v,n),W=Math.max(x,u,m),H=Math.max(y,v,n);
  // At an exact MIRRORED_REPEAT boundary nearest sampling wraps the
  // coordinate before taking its floor. For a collapsed UV dimension the
  // entire triangle can sit precisely on that boundary.
  const fixedX=!linearFilter&&X===W?Math.min(w-1,Math.floor(w*wrap(uv[2*a],s))):null;
  const fixedY=!linearFilter&&Y===H?Math.min(h-1,Math.floor(h*wrap(uv[2*a+1],t))):null;
  const top=Math.floor(Y-margin),bottom=linearFilter?Math.ceil(H-.5):H===Y?Math.floor(H):Math.ceil(H)-1;
  if(opaque&&(W-X>1.5*w||H-Y>1.5*h))return whole(map);
  // Keep a small allowance per face. One unusually large UV island must
  // not exhaust the global budget and shadow subsequent tiny triangles.
  const rows=Math.max(0,bottom-top+1-4);
  if(work.rows<rows||bottom-top>8192||W-X>16384||
    Math.max(Math.abs(X),Math.abs(Y),Math.abs(W),Math.abs(H))>1e12)return whole(map);
  work.rows-=rows;
  let scanned=0;
  const e=extremes();
  let lo,hi,prevStart=Infinity,prevEnd=-Infinity,prevOffset;
  function edge(x0,y0,x1,y1,L,R){
    if(y1<y0){const tx=x0,ty=y0;x0=x1;y0=y1;x1=tx;y1=ty}
    if(y1<L||y0>R)return;
    const d=y1-y0;
    const a=y0>=L||!d?x0:x0+(x1-x0)*(L-y0)/d;
    const b=y1<=R||!d?x1:x0+(x1-x0)*(R-y0)/d;
    lo=Math.min(lo,a,b);hi=Math.max(hi,a,b);
  }
  for(let j=top;j<=bottom;j++){
    const L=j-margin,R=j+1+margin;
    if(L<=Y&&H<=R){lo=X;hi=W}
    else{
      lo=Infinity;hi=-Infinity;
      edge(x,y,u,v,L,R);edge(u,v,m,n,L,R);edge(m,n,x,y,L,R);
    }
    if(lo>hi)continue;
    const first=Math.floor(lo-margin),last=linearFilter?Math.ceil(hi-.5):lo===hi?Math.floor(hi):Math.ceil(hi)-1;
    scanned+=last-first+1;
    if(scanned>12+work.pixels){work.pixels=0;return whole(map)}
    const offset=(fixedY??address(j,h,t))*w;
    let prev;
    for(let i=first;i<=last;i++){
      const col=fixedX??address(i,w,s),k=4*(offset+col);
      include(e,rgba,k);
      if(e.jump<72&&!map.tiled){
        if(i!==first)e.jump=Math.max(e.jump,step(rgba,k,prev));
        if(i>=prevStart&&i<=prevEnd)e.jump=Math.max(e.jump,step(rgba,k,4*(prevOffset+col)));
      }
      prev=k;
    }
    prevStart=first;prevEnd=last;prevOffset=offset;
  }
  work.pixels-=Math.max(0,scanned-12);
  return e.lo<=e.hi?e:whole(map);
}
function setup(p,images,model){
  const index=p.materialIndex??model?.parts?.find(q=>q.id===p.id||q.id===p.sourceId)?.materialIndex;
  const mat=model?.document?.materials?.[index]??{},src=mat.pbrMetallicRoughness??{},ext=mat.extensions||{};
  const mode=mat.alphaMode??p.alphaMode??'OPAQUE',cut=mat.alphaCutoff??p.alphaCutoff??.5;
  const factor=p.cabinBaseFactor??src.baseColorFactor??[1,1,1,p.alpha??1];
  const alpha=factor[3]??p.alpha??1,vc=p.cabinVertexColor,n=p.positions.length/3;
  const refs={base:src.baseColorTexture,mr:src.metallicRoughnessTexture,normal:mat.normalTexture};
  const maps={},missing=[];
  for(const key of Object.keys(refs)){
    const spec=p.textures?.[key]??(key==='base'&&!p.cabinGraphic&&p.imageIndex!=null?p:null);
    if(!spec&&!refs[key])continue;
    const img=images.get(spec?.imageIndex),s=sampler(spec,img,n);
    if(!s){missing.push(key);continue}
    maps[key]={spec,img,s};
  }
  if(maps.base)maps.base.tiled=repeatedGrain(maps.base);
  const validVertex=!vc||vc.length===4*n&&vc.every(unit);
  if(!validVertex)missing.push('vertex');
  if(!unit(alpha)||!Number.isFinite(cut)||cut<0||!['OPAQUE','BLEND','MASK'].includes(mode))missing.push('alpha');
  const opaque=mode==='OPAQUE'||mode==='MASK'&&cut===0;
  const unresolved=!opaque&&(missing.includes('base')||missing.includes('vertex')||missing.includes('alpha'));
  const source=mode==='OPAQUE'?'opaque-mode':refs.base||p.textures?.base||maps.base?
    vc?'texture+vertex':'texture':vc?'vertex':'constant';
  const edit=p.cabinEdit??p.edit;
  const emission=(p.cabinPbr?.emissiveFactor??mat.emissiveFactor)?.some(v=>v>0)&&
    (p.cabinPbr?.emissiveStrength??ext.KHR_materials_emissive_strength?.emissiveStrength??1)>0;
  const fixed=edit?.color||edit?.cabinFinish&&edit.cabinFinish!=='auto'?10:
    p.cabinGraphic||p.cabinFinish==='display'||p.role==='车标'||p.emblem||emission||p.cabinPbr?.unlit||
    ext.KHR_materials_unlit||p.interiorDetail&&p.interiorDetail!=='cutout'?6:
    (p.cabinPbr?.transmissionFactor??ext.KHR_materials_transmission?.transmissionFactor??0)>0?9:
    missing.length?8:0;
  return {mode,opaque,unresolved,alpha,cut,vc:validVertex?vc:null,maps,factor,fixed,source,missing,
    rough:src.roughnessFactor??p.roughness??1,metal:src.metallicFactor??p.metalness??1};
}
function area(q,a,b,c){
  const x=q[3*b]-q[3*a],y=q[3*b+1]-q[3*a+1],z=q[3*b+2]-q[3*a+2];
  const u=q[3*c]-q[3*a],v=q[3*c+1]-q[3*a+1],w=q[3*c+2]-q[3*a+2];
  return Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)/2;
}
function measure(p,ctx,state){
  const {indices:ix,positions:q,cabinFaceSelectors:tags}=p;
  const {mode,opaque,unresolved,alpha,cut,vc,maps:{base,mr,normal},factor,fixed,rough,metal}=ctx;
  const {mass,values,features,codes,work}=state;
  for(let i=0;i<codes.length;i++){
    const a=ix[3*i],b=ix[3*i+1],c=ix[3*i+2],f=i*channels,v=i*4;
    const w=area(q,a,b,c);
    if(!Number.isFinite(w))throw Error('Invalid cabin region positions or indices');
    mass[i]=w;
    const tag=tags?.[i]??0;
    if(!(w>0)){codes[i]=16*tag+4;continue}
    let reason=fixed,min=1,max=1,visible=0,partial=0;
    const uv=base?.spec.uv;
    const constant=uv&&uv[2*a]===uv[2*b]&&uv[2*a]===uv[2*c]&&uv[2*a+1]===uv[2*b+1]&&uv[2*a+1]===uv[2*c+1];
    const e=base&&!constant&&(!(fixed||base.tiled)||!opaque)?footprint(base,a,b,c,work,opaque):null;
    if(e?.expanded)work.expanded++;
    // Absolute bound over filtered UV footprints, independent of sampled
    // luminance. A small emblem between measurement points invalidates a
    // palette chip. Adjacent chips can still have different colours.
    state.changes[i]=!base||constant?0:!e||e.expanded?255:Math.max(e.R-e.r,e.G-e.g,e.B-e.b);
    if(unresolved){reason=3;min=0}
    else if(!opaque){
      const A=vc?vc[4*a+3]:1,B=vc?vc[4*b+3]:1,C=vc?vc[4*c+3]:1;
      // Constant UVs fetch one filtered swatch. Its neighbours' separate
      // alpha extrema can straddle the cutoff despite a solid result.
      if(constant)base.s.move(a,b,c);
      const point=constant?base.s.read(3):1;
      min=alpha*Math.min(A,B,C)*(e?e.lo/255:point);
      max=alpha*Math.max(A,B,C)*(e?e.hi/255:point);
      if(mode==='MASK'?min<cut:min<1)reason=mode==='MASK'?2:1;
    }
    if(!reason&&vc)for(let k=0;k<3;k++){
      if(vc[4*a+k]!==1||vc[4*b+k]!==1||vc[4*c+k]!==1){reason=5;break}
    }
    // A narrow high-contrast printed detail can occupy much less than
    // one barycentric sample. Preserve it even in anonymous materials.
    const contrast=e&&!base.tiled&&e.jump>=72&&Math.max(e.R-e.r,e.G-e.g,e.B-e.b);
    let red=0,green=0,blue=0,R=0,M=0,N=0,r0=1,r1=0,m0=1,m1=0;
    for(const [s,t] of sampleWeights){
      const u=1-s-t;
      if(base)base.s.move(a,b,c,s,t);
      if(mr)mr.s.move(a,b,c,s,t);
      if(normal)normal.s.move(a,b,c,s,t);
      if(!unresolved){
        const vAlpha=vc?vc[4*a+3]*u+vc[4*b+3]*s+vc[4*c+3]*t:1;
        const z=opaque?1:alpha*vAlpha*(base?base.s.read(3):1);
        if(opaque||(mode==='MASK'?z>=cut:z>=1-1e-10))visible++;
        else if(mode==='BLEND'&&z>0)partial++;
      }
      const r=vc?vc[4*a]*u+vc[4*b]*s+vc[4*c]*t:1;
      const g=vc?vc[4*a+1]*u+vc[4*b+1]*s+vc[4*c+1]*t:1;
      const b0=vc?vc[4*a+2]*u+vc[4*b+2]*s+vc[4*c+2]*t:1;
      red+=r*(base?base.s.read(0,linear):1);
      green+=g*(base?base.s.read(1,linear):1);
      blue+=b0*(base?base.s.read(2,linear):1);
      const gR=mr?mr.s.read(1):1,bM=mr?mr.s.read(2):1;
      R+=gR;M+=bM;
      r0=Math.min(r0,gR);r1=Math.max(r1,gR);m0=Math.min(m0,bM);m1=Math.max(m1,bM);
      if(normal)N+=Math.hypot(normal.s.read(0)-.5,normal.s.read(1)-.5);
    }
    values[v]=min;values[v+1]=max;values[v+2]=visible;values[v+3]=partial;
    features[f]=encode(red*factor[0]/3);features[f+1]=encode(green*factor[1]/3);
    features[f+2]=encode(blue*factor[2]/3);features[f+3]=Math.round(R*rough*85);
    features[f+4]=Math.round(M*metal*85);features[f+5]=Math.min(255,Math.round(N*170));
    features[f+6]=Math.round(255*Math.max(rough*(r1-r0),metal*(m1-m0)));
    if(!reason&&contrast>=100&&(!mr||features[f+6]<55))reason=7;
    codes[i]=16*tag+reason;
  }
}
// Positions alone weld unrelated charts. Require matching endpoints in all
// contributing texture spaces, including a different normal or MR UV set.
function welded(p,ctx){
  const pos=p.positions,n=pos.length/3;
  if(n>2000000)return null;
  const maps=[...new Set([p.uv,...Object.values(ctx.maps).map(m=>m.spec.uv)].filter(uv=>uv?.length===2*n))];
  const table=new Int32Array(2**Math.ceil(Math.log2(Math.min(2097152,2*n+2)))),mask=table.length-1;
  const ids=new Uint32Array(n);
  const vc=ctx.vc;
  const equal=(a,b)=>pos[a*3]===pos[b*3]&&pos[a*3+1]===pos[b*3+1]&&pos[a*3+2]===pos[b*3+2]&&
    maps.every(u=>u[a*2]===u[b*2]&&u[2*a+1]===u[2*b+1])&&
    (!vc||vc[4*a]===vc[4*b]&&vc[4*a+1]===vc[4*b+1]&&vc[4*a+2]===vc[4*b+2]&&vc[4*a+3]===vc[4*b+3]);
  for(let i=0;i<n;i++){
    let h=0;
    for(let k=0;k<3;k++)h=Math.imul(h,31)^Math.round(pos[i*3+k]*1e6);
    for(const u of maps)h=Math.imul(h,31)^Math.round(u[i*2]*1e6)^Math.imul(Math.round(u[2*i+1]*1e6),769);
    let j=Math.imul(h^(h>>>16),0x9e3779b1)&mask;
    ids[i]=i;
    for(let q=0;q<48;q++,j=(j+1)&mask){
      const k=table[j]-1;
      if(k<0){table[j]=i+1;break}
      if(equal(i,k)){ids[i]=k;break}
    }
  }
  return ids;
}
function distance(f,a,b){
  a*=channels;b*=channels;
  // A woven or anodised surface may alternate between dielectric and
  // metallic pixels *within* a triangle. Do not split the same weave at
  // each fluctuation. A clean step between uniform neighbours still cuts.
  const scale=Math.max(f[a+6],f[b+6])>55 ? .29 : .8;
  return Math.max(Math.abs(f[a]-f[b]),Math.abs(f[a+1]-f[b+1]),Math.abs(f[a+2]-f[b+2]),
    Math.abs(f[a+3]-f[b+3])*scale,Math.abs(f[a+4]-f[b+4])*scale,Math.abs(f[a+5]-f[b+5]));
}
function root(parent,i){
  let j=i;
  while(parent[j]>=0)j=parent[j];
  while(i!==j){const next=parent[i];parent[i]=j;i=next}
  return j;
}
function connect(p,ctx,state){
  const {codes,features,parent}=state,ix=p.indices,n=codes.length;
  const ids=welded(p,ctx),corner=i=>ids?ids[ix[i]]:ix[i];
  // Chained buckets store one integer per source edge. Both endpoints can
  // be recovered from its original offset. Keep all buckets live so large
  // panels do not acquire artificial seams at chunk boundaries.
  const edges=new Uint32Array(2**Math.ceil(Math.log2(Math.max(8,Math.min(n*2,1048576)))));
  const next=new Uint32Array(3*n);
  const mask=edges.length-1;
  for(let i=0;i<n;i++){
    if(codes[i]%16===4)continue;
    for(let k=0;k<3;k++){
      const e=3*i+k,a=corner(e),b=corner(3*i+(k+1)%3);
      if(a===b)continue;
      const h=Math.imul(Math.min(a,b),0x9e3779b1)^Math.imul(Math.max(a,b),0x85ebca77);
      const j=(h^(h>>>16))&mask;
      let joined=false;
      for(let step=0,f=edges[j]-1;step<48&&f>=0;step++,f=next[f]-1){
        const u=corner(f),v=corner(f%3===2?f-2:f+1);
        if(!(a===u&&b===v||b===u&&a===v))continue;
        const q=Math.floor(f/3);
        if(codes[i]!==codes[q]||distance(features,i,q)>42)continue;
        let x=root(parent,i),y=root(parent,q);
        if(x!==y){
          if(parent[x]>parent[y])[x,y]=[y,x];
          parent[x]+=parent[y];parent[y]=x;
        }
        joined=true;break;
      }
      if(!joined){next[e]=edges[j];edges[j]=e+1}
    }
  }
}
function reduce(state,cap){
  const {mass,codes,features,parent}=state,n=mass.length;
  const areaByRoot=new Float64Array(n);
  let count=0;
  for(let i=0;i<n;i++){
    const r=root(parent,i);
    areaByRoot[r]+=mass[i];
    if(r===i&&mass[i])count++;
  }
  const representatives=[],bin=new Int32Array(n).fill(-1);
  const add=(i,reason=codes[i])=>{
    representatives.push({i,code:reason,islands:0,n:0,area:0});
    return representatives.length-1;
  };
  let overflow=-1,degenerate=-1;
  function fallback(i){
    if(overflow<0){
      if(representatives.length===cap){
        overflow=cap-1;
        representatives[overflow].code=11;
      }else overflow=add(i,11);
    }
    return overflow;
  }
  // Process large islands before isolated screws or slivers. Complexity is
  // bounded by the configured group count, not the number of islands.
  const compact=count>Math.min(cap,6);
  const peaks=[];
  if(compact)for(let i=0;i<n;i++)if(areaByRoot[i]){
    let j=peaks.length;
    while(j&&areaByRoot[peaks[j-1]]<areaByRoot[i])j--;
    if(j<cap){peaks.splice(j,0,i);if(peaks.length>cap)peaks.pop()}
  }
  function assign(i){
    if(bin[i]!==-1)return;
    let selected=-1,best=Infinity;
    if(compact)for(let j=0;j<representatives.length;j++){
      const r=representatives[j];
      if(r.code!==codes[i])continue;
      const d=codes[i]%16?0:distance(features,i,r.i);
      if(d<best){best=d;selected=j}
    }
    const full=compact&&representatives.length>=Math.max(1,cap-(count>cap?1:0));
    if(!compact||best>(full?40:20))selected=full?fallback(i):add(i);
    bin[i]=selected;representatives[selected].islands++;
  }
  for(const i of peaks)assign(i);
  for(let i=0;i<n;i++)if(areaByRoot[i])assign(i);
  for(let i=0;i<n;i++){
    if(!mass[i]){
      if(degenerate<0)degenerate=representatives.length<cap?add(i,4):
        overflow>=0?overflow:0;
      bin[i]=degenerate;
    }
    const j=bin[root(parent,i)];
    bin[i]=j;
    representatives[j].n++;representatives[j].area+=mass[i];
  }
  return {bin,representatives,count};
}
function stats(ctx){
  return {source:ctx.source,missing:ctx.missing.slice(),opaque:0,partial:0,invisible:0,unknown:0,min:1,max:0};
}
function accumulate(q,mass,values,i,code){
  if(!mass)return;
  q.min=Math.min(q.min,values[4*i]);q.max=Math.max(q.max,values[4*i+1]);
  if(code%16===3){q.unknown+=mass;return}
  const a=values[4*i+2],b=values[4*i+3];
  q.opaque+=mass*a/3;q.partial+=mass*b/3;q.invisible+=mass*(3-a-b)/3;
}
function finish(q,area){
  if(!area){q.min=0;q.unknown=1;return}
  for(const k of ['opaque','partial','invisible','unknown'])q[k]=clamp(q[k]/area,0,1);
}
function partition(p,images=new Map(),model,{maxGroups=24}={}){
  const n=p.indices?.length/3;
  if(!Number.isInteger(n)||!p.positions||p.positions.length%3||p.cabinFaceSelectors&&p.cabinFaceSelectors.length!==n)
    throw Error('Invalid source mesh for cabin regions');
  const cap=Number.isInteger(maxGroups)?clamp(maxGroups,1,64):24;
  const ctx=setup(p,images,model);
  const work={pixels:16*1024*1024,rows:2*1024*1024,expanded:0};
  const state={changes:new Uint8Array(n),codes:new Uint16Array(n),features:new Uint8Array(n*channels),mass:new Float64Array(n),
    values:new Float32Array(n*4),parent:new Int32Array(n).fill(-1),work};
  measure(p,ctx,state);connect(p,ctx,state);
  const {bin,representatives,count}=reduce(state,cap),coverage=stats(ctx);
  const groups=representatives.map(({code,n,area,islands})=>({
    faces:new Uint32Array(n),area,islands,selector:Math.floor(code/16)||undefined,
    alpha:code%16===11||code%16===4?'unknown':kind(code),protected:code%16!==0,
    reason:reasons[code%16],coverage:stats(ctx)
  }));
  const cursor=new Uint32Array(groups.length),faceGroups=new Uint32Array(bin.buffer);
  let total=0;
  for(let i=0;i<n;i++){
    const j=faceGroups[i],g=groups[j],w=state.mass[i];
    g.faces[cursor[j]++]=i;total+=w;
    g.texelSpan=Math.max(g.texelSpan||0,state.changes[i]);
    accumulate(g.coverage,w,state.values,i,state.codes[i]);
    accumulate(coverage,w,state.values,i,state.codes[i]);
  }
  for(const g of groups)finish(g.coverage,g.area);
  finish(coverage,total);
  return {groups,faceGroups,coverage,islands:count,expandedFaces:work.expanded,area:total};
}
function view(p,group){
  const {faces}=group,indices=new Uint32Array(faces.length*3);
  const tags=p.cabinFaceSelectors&&new Uint8Array(faces.length);
  for(let i=0;i<faces.length;i++){
    const j=3*faces[i];
    if(j+2>=p.indices.length)throw Error('Invalid source face number');
    indices[3*i]=p.indices[j];indices[3*i+1]=p.indices[j+1];indices[3*i+2]=p.indices[j+2];
    if(tags)tags[i]=p.cabinFaceSelectors[faces[i]];
  }
  const out={...p,indices,interiorRegion:group,...(tags?{cabinFaceSelectors:tags}:{})};
  if(group.alpha==='opaque'){
    out.alphaMode='OPAQUE';out.alpha=1;
    if(out.interiorDetail==='cutout')delete out.interiorDetail;
  }
  return out;
}
module.exports={partition,view};
