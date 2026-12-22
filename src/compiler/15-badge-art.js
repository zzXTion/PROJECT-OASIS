// One source of pixels for the proof and the game atlas. Never use a logo by car ID.
(() => {
 'use strict';
 const V=globalThis.VW,B=V.badges||={},cache=new WeakMap();
 const size=2048;
 const need=(ok,msg)=>{if(!ok)throw Error('车标 · '+msg)};
 function canvas(w,h){
   const el=document.createElement('canvas');el.width=w;el.height=h;return el;
 }
 const pixels=el=>el.getContext('2d',{willReadFrequently:true}).getImageData(0,0,el.width,el.height);
 const draw=(el,img)=>el.getContext('2d',{willReadFrequently:true}).drawImage(img,0,0,el.width,el.height);
 function bounds(uv){
   const r=[Infinity,Infinity,-Infinity,-Infinity];
   if(!uv)return r;
   for(let j=0;j<uv.length;j++){
     const k=j%2;r[k]=Math.min(r[k],uv[j]);r[k+2]=Math.max(r[k+2],uv[j]);
   }
   return r;
 }
 function wrap(q,mode){
   if(mode===33071)return Math.max(0,Math.min(.99999999,q));
   const f=Math.floor(q),t=q-f;
   return mode===33648&&f%2?Math.min(.99999999,1-t):t;
 }
 const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
 function eligible(part){
   const uv=part.uv||part.textures?.normal?.uv;
   if(!uv||!part.textures||!Object.values(part.textures).some(x=>x?.uv))return false;
   const [u,v,x,y]=bounds(uv);
   return x-u>.0001&&y-v>.0001&&x-u<=4&&y-v<=4&&Math.max(Math.abs(u),Math.abs(v))<32;
 }
 function match(uv,slot){
   return !slot||slot.uv===uv||slot.uv&&slot.uv.length===uv.length&&slot.uv.every((v,i)=>Math.abs(uv[i]-v)<.00001);
 }
 async function artwork(model,part,edit){
   const uv=part.uv||part.textures.normal.uv, maps=part.textures;
   const src={},compatible={},warnings=[];
   let image,normal,mr;
   try{
     for(const [k,item] of Object.entries(maps)){
       if(!match(uv,item)){
         if(k==='base')return null;
         warnings.push((k==='mr'?'粗糙度':'法线')+'坐标不同，未混入图案');continue;
       }
       const blob=V.model.image(model,item.imageIndex);
       need(blob,part.name+' 缺少内嵌贴图，请更换图片。');
       const bmp=src[k]=await createImageBitmap(blob,{premultiplyAlpha:'none',colorSpaceConversion:'none'});
       need(bmp.width*bmp.height<=33554432,'图片尺寸过大，请使用不超过 3200 万像素的图案。');
       compatible[k]=item;
     }
     const sample=src.base||src.mr||src.normal;
     if(!sample)return null;
     const scale=Math.min(1,1024/Math.max(sample.width,sample.height));
     const w=Math.max(1,Math.round(sample.width*scale)),h=Math.max(1,Math.round(sample.height*scale));
     image=canvas(w,h);
     if(src.base)draw(image,src.base);
     else {const ctx=image.getContext('2d',{willReadFrequently:true});ctx.fillStyle='white';ctx.fillRect(0,0,w,h)}
     if(src.normal){normal=canvas(w,h);draw(normal,src.normal)}
     if(src.mr){mr=canvas(w,h);draw(mr,src.mr)}
   }finally{for(const bmp of Object.values(src))bmp.close()}
   const output=pixels(image),c=output.data,m=mr&&pixels(mr).data,n=normal&&pixels(normal);
   const factor=rgb(edit?.color||part.color||'#ffffff');
   const opaque=part.alphaMode==='OPAQUE',threshold=part.alphaMode==='MASK'?part.alphaCutoff:.5;
   let low=255,high=0,samples=0;
   const bins=new Uint32Array(256);
   for(let i=0;i<c.length;i+=4){
     if(opaque)c[i+3]=255;
     if(c[i+3]<threshold*255)continue;
     low=Math.min(low,c[i],c[i+1],c[i+2]);high=Math.max(high,c[i],c[i+1],c[i+2]);samples++;
     if(m)bins[m[i+1]]++;
   }
   if(!samples)return null;
   function percentile(f){
     let k=0;for(let i=0;i<bins.length;i++)if((k+=bins[i])>=samples*f)return i;
   }
   const a=percentile(.02),b=percentile(.98);
   // Some logos encode all the lettering as the difference between polished
   // and matt surfaces. Convert this contrast to enamel only for uniform masks.
   const relief=!!m&&high-low<=5&&b-a>48&&part.roughness>.08;
   const reverse=percentile(.5)>(a+b)/2;
   const bright=Math.max(...factor)<145;
   const scale=compatible.normal?.scale??1;
   for(let i=0;i<c.length;i+=4){
     let ink=0;
     if(relief){
       const t=Math.min(1,Math.max(0,(m[i+1]-a)/(b-a)));
       ink=reverse?1-t:t;
     }
     for(let j=0;j<3;j++)c[i+j]=(1-ink)*c[i+j]*factor[j]/255+ink*(bright?225:36);
     if(n&&scale!==1){
       const v=n.data,x=(v[i]-128)*scale,y=(v[i+1]-128)*scale,z=v[i+2]-128;
       const d=127/(Math.hypot(x,y,z)||127);
       v[i]=128+x*d;v[i+1]=128+y*d;v[i+2]=128+z*d;v[i+3]=255;
     }
   }
   image.getContext('2d').putImageData(output,0,0);
   if(n)normal.getContext('2d').putImageData(n,0,0);
   const custom=!!model.document?.materials?.[part.materialIndex]?.extras?.vwBadgeArtwork;
   const note=custom?'使用换入的图片':relief?'底色没有文字，已按粗糙度还原明暗图案':normal?'底色与凹凸细节':'使用底色图案';
   return {image,normal,mr,uv,relief,note:[note,...warnings].join('。'),warnings,custom,threshold,
      sampler:compatible.base||compatible.normal||compatible.mr,normalSampler:compatible.normal};
 }
 function preview(model,part,edit){
   if(!eligible(part))return Promise.resolve(null);
   let row=cache.get(part),key=edit?.color||part.color;
   if(row?.key!==key||!row){row={key,value:artwork(model,part,edit)};cache.set(part,row)}
   return row.value;
 }
 // Use the actual UV extent with a gutter, including mirrored or tiled coordinates.
 // Native UVs have one atlas, while the source material can share images.
 function tile(art,entry,count,limit){
   const grid=Math.min(count,Math.ceil(Math.sqrt(count*size/limit))),cell=Math.floor(size/grid);
   const rows=limit===size?grid:Math.ceil(count/grid),rowHeight=Math.floor(limit/rows);
   const [u,v,x,y]=bounds(art.uv),du=x-u,dv=y-v;
   const scale=Math.min(1,(cell-16)/(art.image.width*du),(rowHeight-16)/(art.image.height*dv));
   const width=Math.max(2,Math.round(art.image.width*du*scale)),height=Math.max(2,Math.round(art.image.height*dv*scale));
   const left=entry%grid*cell+8,top=Math.floor(entry/grid)*rowHeight+8;
   const uv=art.uv.map((q,i)=>i%2?(top+(q-v)/dv*height)/size:(left+(q-u)/du*width)/size);
   return {left,top,width,height,uv,u,v,du,dv};
 }
 function renderAtlas(atlas,el,sampler,t,alpha){
   if(!el)return;
   const tex=pixels(el).data,{left,top,width:w,height:h}=t;
   for(let j=-6;j<h+6;j++)for(let i=-6;i<w+6;i++){
     const x=Math.max(0,Math.min(w-1,i)),y=Math.max(0,Math.min(h-1,j));
     const u=wrap(t.u+(x+.5)/w*t.du,sampler.wrapS),v=wrap(t.v+(y+.5)/h*t.dv,sampler.wrapT);
     const a=4*(Math.floor(v*el.height)*el.width+Math.floor(u*el.width)),b=4*((j+top)*size+left+i);
     atlas[b]=tex[a];atlas[b+1]=tex[a+1];atlas[b+2]=tex[a+2];atlas[b+3]=255;
     if(alpha&&i===x&&j===y)alpha[y*w+x]=tex[a+3];
   }
 }
 async function prepare(model,p,progress=()=>{},forLivery=false){
   if(!p.build.badgeArtwork&&!p.build.cabinMaterials)return null;
   const parts=[],warnings=new Set();
   if(p.build.badgeArtwork)progress('正在合成车标图案、透明轮廓和法线…');
   for(const part of p.build.badgeArtwork?model.parts:[]){
     const e=p.edits[part.id];
     if(e?.hidden||e?.noPlate||V.members.role(part,e)!=='车标'||!p.build.includeWheels&&V.guideFit?.wheel(part,p))continue;
     if(!eligible(part)){
       if(model.document?.materials?.[part.materialIndex]?.extras?.vwBadgeArtwork)
         throw Error('车标「'+part.name+'」没有可用的图案坐标，请换一个有展开面的分件。');
       if(part.imageIndex!=null)warnings.add('部分车标底座或装饰件没有独立的图案坐标，仅保留几何。');
       continue;
     }
     need(parts.length<64,'一辆车最多支持 64 个独立图案分件。');
     const art=await preview(model,part,e);
     if(!art){warnings.add('车标「'+part.name+'」没有可见图案，请检查底色或透明度。');continue}
     parts.push({part,art});
     for(const w of art.warnings)warnings.add(part.name+' · '+w);
   }
   if(!parts.length&&p.build.badgeArtwork)warnings.add('未找到可写入的车标图案，仅保留模型几何。');
   const cabin=p.build.cabinMaterials?await V.cabin.prepare(model,p,progress,warnings):null;
   if(!parts.length&&!cabin)return {empty:true,warnings:[...warnings]};
   const retile=limit=>compose(parts,new Set(warnings),limit,cabin);
   // In a combined build the content keys are computed once, after both
   // images are complete. Avoid allocating and hashing a second full atlas.
   if(forLivery)return {...retile(V.compiler.liveryArt.reserved),awaitingInk:true};
   const result=retile(size);
   const fingerprint=(await V.io.digest(result.color)).slice(0,8)+(await V.io.digest(result.normal)).slice(0,8);
   // Repack from the original rasters when sharing a sheet with the livery.
   // Preserve each badge's aspect ratio and compute the new alpha cut at
   // its final texture resolution, including custom replacement art.
   return {...result,keys:V.compiler.badgeTextures.keys(p.id,fingerprint),retile};
 }
 function compose(parts,warnings,limit,cabin){
   const byPart=new Map();
   const color=new Uint8Array(size*size*4),normal=new Uint8Array(color.length);
   new Uint32Array(normal.buffer).fill(0xffff8080);
   // Preserve the old layout byte for byte for a badge-only sheet. With
   // interior trim, put both above the optional livery's reserved boundary.
   const strip=!parts.length?0:!cabin?limit:Math.floor(limit*.375);
   for(const [i,{art,part}] of parts.entries()){
     const t=tile(art,i,parts.length,strip),alpha=new Uint8Array(t.width*t.height);
     renderAtlas(color,art.image,art.sampler,t,alpha);
     renderAtlas(normal,art.normal,art.normalSampler,t);
     const coverage=alpha.some(x=>x<art.threshold*255)?alpha:null;
     if(coverage&&!alpha.some(x=>x>=art.threshold*255)){
       if(art.custom)throw Error('新车标图案落在零件的透明区域外，请检查图片。');
       warnings.add('「'+part.name+'」图案区域全透明，仅保留几何。');continue;
     }
     byPart.set(part.id,{...t,alpha:coverage,threshold:art.threshold,relief:art.relief});
   }
   need(!parts.length||byPart.size,'所有车标都在透明区域之外。请检查图片或关闭车标写入。');
   const atlas={byPart,color,normal,badgeCount:byPart.size};
   if(cabin)cabin(atlas,strip,limit,warnings);
   return {...atlas,warnings:[...warnings]};
 }
 Object.assign(B,{preview,prepare,eligible,size,bounds,wrap,rgb});
})();
