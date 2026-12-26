'use strict';
const {loadImages,dimensions}=require('./colour-input.cjs');
const {linear,reduceImage}=require('./source-colours.cjs');
const {allocate}=require('./cabin-atlas.cjs');
const {vertexColor,projectNormal,extend,encode}=require('./cabin-raster.cjs');
const V=require('./workshop.cjs');
const REPEAT=10497,MIRROR=33648,CLAMP=33071,EDGE=2048;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const dotAngle=(x,y,z,u,v,w)=>180/Math.PI*Math.acos(clamp((x*u+y*v+z*w)/(Math.sqrt((x*x+y*y+z*z)*(u*u+v*v+w*w))||1),-1,1));
function axis(start,end,n,size,mode){
 const out=[];let cost=0;
 for(let k=0;k<n;k++){
  const lo=(start+(end-start)*k/n)*size,hi=(start+(end-start)*(k+1)/n)*size;
  if(!Number.isFinite(lo+hi)||hi<=lo||Math.max(Math.abs(lo),Math.abs(hi))>2**30||hi-lo>8192)return;
  const indices=[],weights=[];
  for(let j=Math.floor(lo);j<hi;j++){
   const s=((j%size)+size)%size;
   indices.push(mode===CLAMP?clamp(j,0,size-1):mode===MIRROR&&(Math.floor(j/size)&1)?size-1-s:s);
   weights.push((Math.min(hi,j+1)-Math.max(lo,j))/(hi-lo));
   if(++cost>262144)return;
  }
  out.push({indices,weights});
 }
 return {out,cost};
}
// A chart crossing dozens of periods can cover billions of source samples.
// Build bounded anisotropic levels from *unit* vectors, not RGB or heights.
// Preserve the length of the mean through all levels and only normalise
// again when writing to the packed map. One cached level per source image.
function vectorLevel(src,sx,sy,scale){
 const {rgba,vectors,width:w,height:h}=src;
 const width=Math.ceil(w/sx),height=Math.ceil(h/sy);
 const out=new Int16Array(3*width*height);
 for(let j=0,k=0;j<h;j+=sy)for(let i=0;i<w;i+=sx,k+=3){
  let a=0,b=0,c=0,n=0;
  for(let y=j;y<Math.min(h,j+sy);y++)for(let x=i;x<Math.min(w,i+sx);x++){
   const p=y*w+x;n++;
   if(vectors){a+=vectors[3*p];b+=vectors[3*p+1];c+=vectors[3*p+2];continue}
   const q=4*p,r=(2*rgba[q]-255)*scale,g=(2*rgba[q+1]-255)*scale,l=2*rgba[q+2]-255;
   if(l<=0||(rgba[q]===128&&rgba[q+1]===128&&rgba[q+2]===255)){c+=32767;continue}
   const f=32767/Math.sqrt(r*r+g*g+l*l);
   a+=r*f;b+=g*f;c+=l*f;
  }
  out[k]=Math.round(a/n);out[k+1]=Math.round(b/n);out[k+2]=Math.round(c/n);
 }
 return {width,height,vectors:out};
}
// Read RGB as tangent-space data, top-down, +Y. Preserve authored normalScale
// before area-averaging the *unit* vectors. Unit-normalise again after filtering.
function writeNormal(dst,tile,image,plan,stats,cache,signal){
 const {x,y,width:w,height:h,box}=tile,{scale,s,t}=plan;
 if(!box||box[0]===box[2]||box[1]===box[3])return 'degenerate-chart';
 // Source normal texels per output texel, before any anisotropic reduction.
 // A tiny colour map and a large normal map can use the very same UV chart.
 signal.footprint=[image.width*(box[2]-box[0])/w,image.height*(box[3]-box[1])/h];
 let xs,ys;
 const budget=Math.min(160*1024*1024-stats.cost,131072+16*w*h);
 if(budget<w*h)return 'area-budget';
 while(true){
   const {width:u,height:v}=image;
   xs=u===1?axis(0,1,w,1,s):axis(box[0],box[2],w,u,s);
   ys=v===1?axis(0,1,h,1,t):axis(box[1],box[3],h,v,t);
   if(xs&&ys&&xs.cost*ys.cost<=budget)break;
   const dx=u*(box[2]-box[0])/w,dy=v*(box[3]-box[1])/h;
   const sx=u>1&&(dx>=dy/2||v===1)?2:1,sy=v>1&&(dy>=dx/2||u===1)?2:1;
   if(sx===1&&sy===1)return 'area-budget';
   const key=[u,v,sx,sy,scale].join('/');
   if(cache.key!==key){
     if((stats.vectorWork+=u*v)>192*1024*1024)return 'area-budget';
     cache.level=vectorLevel(image,sx,sy,scale);cache.key=key;
   }
   image=cache.level;
 }
 stats.cost+=xs.cost*ys.cost;
 const {rgba:data,vectors}=image;
 if(vectors)stats.filteredNormals++;
 for(let j=0;j<h;j++){
  const {indices:yy,weights:wy}=ys.out[j];
  for(let i=0;i<w;i++){
   const {indices:xx,weights:wx}=xs.out[i];
   let a=0,b=0,c=0;
   for(let v=0;v<yy.length;v++)for(let u=0;u<xx.length;u++){
    const idx=yy[v]*image.width+xx[u],q=4*idx,weight=wy[v]*wx[u];
    if(vectors){
     a+=vectors[3*idx]*weight;b+=vectors[3*idx+1]*weight;c+=vectors[3*idx+2]*weight;
     continue;
    }
    const r=(data[q]*2-255)*scale,g=(data[q+1]*2-255)*scale,l=data[q+2]*2-255;
    if(l<=0||(data[q]===128&&data[q+1]===128&&data[q+2]===255)){c+=weight;continue}
    const inv=weight/Math.sqrt(r*r+g*g+l*l);
    a+=r*inv;b+=g*inv;c+=l*inv;
   }
   const k=4*((y+j)*EDGE+x+i),len=Math.sqrt(a*a+b*b+c*c)||1;
   signal.filteredEnergy+=(a*a+b*b)/(len*len);
   const r=Math.round(a*127/len),g=Math.round(b*127/len),l=Math.round(c*127/len);
   dst[k]=r+128;dst[k+1]=g+128;dst[k+2]=l+128;
   const err=dotAngle(a,b,c,r,g,l);
   stats.max=Math.max(stats.max,err);stats.sum+=err;stats.texels++;
  }
 }
 extend(dst,tile);
}
// A successful decode and rasterisation need not create a representable
// tangent perturbation. Check the *packed* X/Y bytes, excluding gutters.
// Area filtering can cancel opposing normals, especially on repeating grain.
// Neither sharpen the result nor amplify the source to evade quantisation.
function measureSignal(dst,tile,signal){
 const {x,y,width:w,height:h}=tile;
 let active=0,energy=0;
 for(let j=0;j<h;j++){
   let at=4*((y+j)*EDGE+x);
   for(let i=0;i<w;i++,at+=4){
     const a=dst[at]-128,b=dst[at+1]-128;
     if(a||b){active++;energy+=a*a+b*b}
   }
 }
 const round=v=>Math.round(v*1e7)/1e7,texels=w*h;
 return {footprint:signal.footprint?.map(round)??null,texels,active,
   filteredRms:signal.footprint?round(Math.sqrt(signal.filteredEnergy/texels)):null,
   rms:round(Math.sqrt(energy/texels)/127)};
}
// Rotating a flat source through a different UV frame must not promote
// the half-byte bias of (128,128,255) into a one-byte tangent component.
function neutralSource(image){
 const {rgba}=image;
 for(let i=0;i<rgba.length;i+=4)
   if(rgba[i]!==128||rgba[i+1]!==128||rgba[i+2]!==255)return false;
 return true;
}
// Integrate the exact source area in linear light. For cutouts use alpha
// weights so that fully transparent texels cannot darken a visible label.
function paint(color,item,stats){
  const {tile,job,art}=item,{x,y,width:w,height:h,box}=tile;
  const {p,s,t,factor,grid}=job,alphaFactor=p.cabinVertex?.uniform?.[3]??1;
  let src=grid?null:job.image,xs,ys;
  if(src){
    while(true){
      xs=axis(box[0],box[2],w,src.width,s);ys=axis(box[1],box[3],h,src.height,t);
      if(xs&&ys&&xs.cost*ys.cost+stats.colorCost<128*1024*1024)break;
      if(src.width===1&&src.height===1){
        xs=axis(0,1,w,1,s);ys=axis(0,1,h,1,t);break;
      }
      if(!item.prefiltered){
        stats.prefiltered+=item.ids.length;item.prefiltered=true;
      }
      src=reduceImage(src,2,2,!!art?.threshold&&!p.cabinGraphic);
    }
    stats.colorCost+=xs.cost*ys.cost;
  }
  if(art?.threshold)item.alpha=new Uint8Array(w*h);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    let r=1,g=1,b=1,a=255;
    if(src){
      const {indices:xx,weights:wx}=xs.out[i],{indices:yy,weights:wy}=ys.out[j];
      const data=src.rgba;
      r=g=b=a=0;
      for(let v=0;v<yy.length;v++)for(let u=0;u<xx.length;u++){
        const q=4*(yy[v]*src.width+xx[u]),weight=wy[v]*wx[u];
        // glTF's emissiveTexture has RGB only, including when its design
        // is used as a static cabin graphic in an otherwise untextured draw.
        const alpha=p.cabinGraphic?255:data[q+3],k=weight*(item.alpha?alpha/255:1);
        r+=linear[data[q]]*k;g+=linear[data[q+1]]*k;b+=linear[data[q+2]]*k;
        a+=alpha*weight;
      }
      if(item.alpha&&a>0){r*=255/a;g*=255/a;b*=255/a}
    }
    const k=4*((y+j)*EDGE+x+i);
    color[k]=encode(r*factor[0]);color[k+1]=encode(g*factor[1]);color[k+2]=encode(b*factor[2]);color[k+3]=255;
    if(item.alpha)item.alpha[j*w+i]=Math.round(a*alphaFactor);
  }
  if(p.cabinVertex&&!p.cabinVertex.uniform)item.vertexError=vertexColor(color,item,stats);
  extend(color,tile);
}
function recipeFor(p){
  const n=p.textures?.normal;
  if(!n)return 'no-map';
  if(!n.uv||!p.uv||n.uv.length*3!==p.positions?.length*2||!p.indices?.length)return 'missing-uv';
  const s=n.wrapS??REPEAT,t=n.wrapT??REPEAT,scale=n.scale??1;
  if(![s,t].every(v=>[CLAMP,REPEAT,MIRROR].includes(v)))return 'incompatible-wrap';
  if(!Number.isFinite(scale)||Math.abs(scale)>1e6)return 'invalid-scale';
  if(!Number.isInteger(n.imageIndex)||n.imageIndex<0)return 'invalid-image';
  if(!scale)return 'zero-scale';
  const uv=p.cabinSourceUV??p.uv,base=p.cabinAux??p.textures?.base;
  const shifted=p.cabinChart&&!p.cabinGrid;
  const project=!!p.cabinGrid||n.uv!==uv&&(n.uv.length!==uv.length||
    !n.uv.every((v,i)=>Math.abs(v-uv[i])<1e-6))||
    !!shifted&&((p.wrapS??base?.wrapS??REPEAT)!==s||(p.wrapT??base?.wrapT??REPEAT)!==t);
  return {key:JSON.stringify([n.imageIndex,scale,s,t,project]),s,t,scale,i:n.imageIndex,project};
}
async function bake(parts,images,model,full=images,customDecode){
  const plans=new Map(),headers=new Map(),report={decisions:Object.create(null),signals:Object.create(null),
    accepted:0,projected:0,tiles:0,flat:0,
    stats:{cost:0,colorCost:0,rasterCost:0,prefiltered:0,vectorWork:0,filteredNormals:0,sum:0,max:0,texels:0}};
  for(const p of parts)if(p.cabinFinish){
    const plan=recipeFor(p);plans.set(p.id,plan);
    if(typeof plan==='string'){report.decisions[p.id]=plan;continue}
    // An untextured base can use the normal texture's own UVs and size.
    if(p.cabinAux&&!full.has(plan.i)&&!headers.has(plan.i)&&headers.size<128){
      try{
        const blob=V.model.image(model,plan.i);
        const [w,h]=dimensions(new Uint8Array(await blob.slice(0,65536).arrayBuffer()),blob.type);
        if(w>0&&h>0&&w<=4096&&h<=4096)headers.set(plan.i,{width:w,height:h});
      }catch{headers.set(plan.i,null)}
    }
    Object.assign(plan,headers.get(plan.i));
  }
  const atlas=allocate(parts,images,full,plans,(color,item)=>paint(color,item,report.stats));
  if(!atlas)return;
  const {jobs,allocation}=atlas,queue=new Map();
  allocation.vertexErrors=Object.create(null);
  for(const item of jobs){
    if(item.vertexError)for(const id of item.ids)allocation.vertexErrors[id]=item.vertexError;
    const plan=item.job.normal;
    if(!plan)continue;
    const list=queue.get(plan.i)??[];list.push(item);queue.set(plan.i,list);
  }
  const budget={bytes:0,pixels:0};
  async function decode(i){
    if(customDecode)return customDecode(i);
    const spec=model?.document?.images?.[i];
    const length=spec?.uri?Math.ceil(spec.uri.length*.75):model?.document?.bufferViews?.[spec?.bufferView]?.byteLength;
    if(!Number.isSafeInteger(length)||length<=0||budget.bytes+length>128*1024*1024||budget.pixels>128*1024*1024)return;
    budget.bytes+=length;
    const audit={},image=(await loadImages(model,[{imageIndex:i}],audit)).get(i);
    if(image)budget.pixels+=image.width*image.height;
    return !audit.resized&&image;
  }
  // Stream each auxiliary source separately. A failed normal decode is
  // local to its tiles, and cannot evict a base, emblem or lens source.
  let reads=0;
  for(const [i,list] of queue){
    const image=++reads<=128?await decode(i):null,cache={};
    const flatProjection=image&&list.some(item=>item.job.normal.project)&&neutralSource(image);
    for(const item of list){
      const plan=item.job.normal,signal={filteredEnergy:0};
      let reason;
      if(!image)reason='missing-normal';
      else if(!plan.project)reason=writeNormal(atlas.normal,item.tile,image,plan,report.stats,cache,signal);
      else if(!flatProjection)reason=projectNormal(atlas.normal,item,image,plan,report.stats);
      if(!reason){
        const info=measureSignal(atlas.normal,item.tile,signal);
        for(const id of item.ids)report.signals[id]=info;
        if(!info.active){reason='flat';report.flat+=item.ids.length}
      }
      for(const id of item.ids)report.decisions[id]=reason||'baked';
      if(!reason){
        report.accepted+=item.ids.length;report.tiles++;
        if(plan.project)report.projected+=item.ids.length;
      }
    }
  }
  if(report.stats.texels)report.stats.mean=report.stats.sum/report.stats.texels;
  delete atlas.jobs;
  return {...atlas,report};
}
module.exports={bake,axis};
