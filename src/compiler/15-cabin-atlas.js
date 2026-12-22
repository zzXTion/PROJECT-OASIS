// Bake the actual transformed glTF UV domain, including repeated leather,
// mirrored stitching and normal-only materials. Solids need just one swatch.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.cabin,B=V.badges;
 const {size,wrap,bounds,rgb}=B;
 const fail=msg=>{throw Error('内饰 · '+msg)};
 const slotKey=map=>map&&[map.imageIndex,map.wrapS,map.wrapT,map.scale];
 // Some exporters keep the same upholstery chart but repeat its normal
 // grain more frequently. Prove an axis-wise affine map on every vertex
 // before treating two independent accessors as one chart.
 function normalTransform(uv,normal){
   if(uv===normal)return [1,0,1,0];
   if(uv.length!==normal.length)return null;
   const map=[];
   for(let axis=0;axis<2;axis++){
     let lo=axis,hi=axis;
     for(let i=axis;i<uv.length;i+=2){
       if(uv[i]<uv[lo])lo=i;
       if(uv[i]>uv[hi])hi=i;
     }
     const scale=uv[hi]===uv[lo]?1:(normal[hi]-normal[lo])/(uv[hi]-uv[lo]);
     const offset=normal[lo]-scale*uv[lo];
     if(!Number.isFinite(scale)||!Number.isFinite(offset))return null;
     for(let i=axis;i<uv.length;i+=2)
       if(Math.abs(uv[i]*scale+offset-normal[i])>Math.max(.00001,Math.abs(normal[i])*2e-7))return null;
     map.push(scale,offset);
   }
   return map;
 }
 // Repeating trim can occupy many copies of a small atlas. Shift every
 // corner of a triangle by the same integer period. Wrapping each vertex
 // independently would reverse the interpolation on triangles crossing a
 // seam. Split only the corners that need different periods in adjacent faces.
 function compact(part,uv,box,base,normal,transform){
   const idx=part.indices;
   if(!base||!idx?.length||idx.length>1500000)return;
   const periodic=['wrapS','wrapT'].map((wrap,i)=>{
     if(box[i+2]-box[i]<1.5||(base[wrap]??10497)!==10497)return false;
     if(normal&&((normal[wrap]??10497)!==10497||!Number.isInteger(transform[i*2])))return false;
     let lo=Infinity,hi=-Infinity;
     for(let j=0;j<idx.length;j+=3){
       const a=uv[2*idx[j]+i],b=uv[2*idx[j+1]+i],c=uv[2*idx[j+2]+i];
       const shift=Math.floor((a+b+c)/3);
       lo=Math.min(lo,a-shift,b-shift,c-shift);hi=Math.max(hi,a-shift,b-shift,c-shift);
     }
     return hi-lo<(box[i+2]-box[i])*.85;
   });
   if(!periodic.some(Boolean))return;
   const mapped=[],source=[],indices=new Uint32Array(idx.length),lookup=new Map();
   for(let j=0;j<idx.length;j+=3){
     const a=2*idx[j],b=2*idx[j+1],c=2*idx[j+2];
     const u=periodic[0]?Math.floor((uv[a]+uv[b]+uv[c])/3):0;
     const v=periodic[1]?Math.floor((uv[a+1]+uv[b+1]+uv[c+1])/3):0;
     for(let k=j;k<j+3;k++){
       const i=idx[k],key=i+'|'+u+'|'+v;
       if(!lookup.has(key)){
         lookup.set(key,source.length);source.push(i);
         mapped.push(uv[2*i]-u,uv[2*i+1]-v);
       }
       indices[k]=lookup.get(key);
     }
   }
   return {uv:new Float32Array(mapped),source:new Uint32Array(source),indices};
 }
 function describe(part,edit,warnings){
   const maps=part.textures||{},finish=C.finish(part,edit);
   const base=maps.base?.uv?maps.base:null;
   let normal=maps.normal?.uv?maps.normal:null;
   const uv=base?.uv||normal?.uv;
   if(maps.base&&!base||maps.normal&&!normal)warnings.add('部分内饰缺少对应的纹理坐标，已保留可用贴图和底色。');
   const transform=normal&&normalTransform(uv,normal.uv);
   if(normal&&!transform){
     warnings.add('部分内饰的底色与法线使用不同坐标，仅写入底色图。');normal=null;
   }
   const color=edit?.color||part.color||'#ffffff';
   const alpha=base&&part.alphaMode==='MASK'?(part.alphaCutoff??.5)/Math.max(1e-6,part.alpha??1):
     base&&part.alphaMode==='BLEND'?.5:0;
   let box=uv?bounds(uv):[0,0,1,1];
   if(!box.every(Number.isFinite)||uv&&uv.length*3!==part.positions.length*2)
     fail('「'+part.name+'」的纹理坐标无效。');
   const remap=compact(part,uv,box,base,normal,transform);
   if(remap)box=bounds(remap.uv);
   // Nominal 0..1 islands of the same material can share a tile. Avoid
   // reserving an entire atlas cell for a tiny label within a larger sheet.
   if(!alpha&&box[0]>=0&&box[1]>=0&&box[2]<=1&&box[3]<=1&&box[2]-box[0]>.5&&box[3]-box[1]>.5)
     box.splice(0,4,0,0,1,1);
   const lift=edit?.color||V.members.role(part,edit)==='玻璃'?0:
     ({carbon:54,fabric:42,leather:42,plastic:40,rubber:24,metal:32,display:22})[finish];
   const key=JSON.stringify([slotKey(base),slotKey(normal),transform,box,color,alpha,finish,lift]);
   return {key,part,finish,uv,box,base,normal,transform,color,alpha,lift,remap};
 }
 async function raster(model,index,limit){
   const blob=V.model.image(model,index);
   if(!blob)return null;
   let bmp;
   try{
     bmp=await createImageBitmap(blob,{premultiplyAlpha:'none',colorSpaceConversion:'none'});
     if(bmp.width*bmp.height>33554432)return null;
     const k=Math.min(1,limit/Math.max(bmp.width,bmp.height));
     const w=Math.max(1,Math.round(k*bmp.width)),h=Math.max(1,Math.round(k*bmp.height));
     const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
     const ctx=canvas.getContext('2d',{willReadFrequently:true});
     ctx.imageSmoothingQuality='high';ctx.drawImage(bmp,0,0,w,h);
     return ctx.getImageData(0,0,w,h);
   }finally{bmp?.close()}
 }
 // Largest squares first, small constant colours last. Search for the
 // highest density that fits even when a livery uses the lower 1536 rows.
 function layout(tiles,top,bottom){
   const ordered=[...tiles].sort((a,b)=>b.weight-a.weight);
   function pack(scale){
     let x=0,y=top,row=0;
     for(const t of ordered){
       const width=t.weight?Math.max(4,Math.floor(scale*t.weight)):2;
       const cell=width+12;
       if(x+cell>size){x=0;y+=row;row=0}
       if(y+cell>bottom||cell>size)return false;
       Object.assign(t,{left:x+6,top:y+6,width,height:width});
       x+=cell;row=Math.max(row,cell);
     }
     return true;
   }
   let lo=0,hi=1025;
   while(hi-lo>1){
     const mid=(lo+hi)>>1;
     if(pack(mid))lo=mid;else hi=mid;
   }
   if(!pack(lo))fail('图集空间不足，请减少独立内饰材质。');
 }
 function sample(image,map,u,v){
   return 4*(Math.floor(wrap(v,map.wrapT)*image.height)*image.width+Math.floor(wrap(u,map.wrapS)*image.width));
 }
 // Average in texture space before repeating a chart. One atlas pixel can
 // span several full repeats on a pillar. Keep normal components signed
 // about 128 until renormalization and reuse each reduced image.
 const reduced=new WeakMap();
 function filter(img,du,dv,w,h){
   if(!img)return;
   const x=img.width>1&&Math.abs(du)*img.width>w*1.5;
   const y=img.height>1&&Math.abs(dv)*img.height>h*1.5;
   if(!x&&!y)return img;
   const id=Number(x)+2*Number(y);
   if(!reduced.has(img))reduced.set(img,[]);
   const cache=reduced.get(img);
   if(!cache[id]){
     const width=x?Math.ceil(img.width/2):img.width,height=y?Math.ceil(img.height/2):img.height;
     const data=new Uint8ClampedArray(4*width*height),p=img.data;
     for(let j=0;j<height;j++)for(let i=0;i<width;i++){
       const a=(y?2*j:j)*img.width+(x?2*i:i);
       const b=x&&2*i+1<img.width?1:0,c=y&&2*j+1<img.height?img.width:0;
       for(let k=0;k<4;k++)data[4*(j*width+i)+k]=(p[4*a+k]+p[4*(a+b)+k]+p[4*(a+c)+k]+p[4*(a+b+c)+k])*.25;
     }
     cache[id]={width,height,data};
   }
   return filter(cache[id],du,dv,w,h);
 }
 function paint({color,normal},t,warnings){
   const {left,top,width:w,height:h,base,normal:bump,box}=t;
   const tint=rgb(t.color),[u,v,x,y]=box,du=x-u,dv=y-v;
   const [sx,ox,sy,oy]=t.transform||[1,0,1,0],scale=bump?.scale??1;
   const nrm=filter(t.nrm,sx*du,sy*dv,w,h),src=t.alpha?t.src:filter(t.src,du,dv,w,h);
   const alpha=t.alpha&&src?new Uint8Array(w*h):null;
   const c=src?.data,n=nrm?.data;
   const nxScale=sx<0?-scale:scale,nyScale=sy<0?-scale:scale;
   const cap=({fabric:13,carbon:16,leather:24,plastic:27,rubber:24,metal:20,display:9})[t.finish];
   for(let j=-5;j<h+5;j++)for(let i=-5;i<w+5;i++){
     const px=Math.min(w-1,Math.max(0,i)),py=Math.min(h-1,Math.max(0,j));
     const s=u+(px+.5)*du/w,r=v+(py+.5)*dv/h;
     const at=4*((top+j)*size+left+i),b=src?sample(src,base,s,r):0;
     // Canvas stores transparent pixels premultiplied. Use the original
     // base tint at a clear texel to avoid black seams after binary clipping.
     for(let k=0;k<3;k++)color[at+k]=c&&c[b+3]?Math.round(c[b+k]*tint[k]/255):tint[k];
     // Compress only the toe of the source curve. Keep genuine black
     // window seals, hand-picked colours and bright labels unchanged.
     const peak=Math.max(color[at],color[at+1],color[at+2]);
     if(t.lift&&peak<152){
       const lift=Math.round(t.lift*(1-peak/152)**2);
       for(let k=0;k<3;k++)color[at+k]+=lift;
     }
     color[at+3]=255;
     if(alpha&&i===px&&j===py)alpha[j*w+i]=c[b+3];
     if(n){
       const m=sample(nrm,bump,s*sx+ox,r*sy+oy);
       const nx=(n[m]-128)*nxScale,ny=(n[m+1]-128)*nyScale,nz=n[m+2]-128;
       const slope=Math.hypot(nx,ny);
       if(slope&&n[m+3]){
         const f=Math.min(127/Math.hypot(slope,Math.max(0,nz)),cap/slope);
         normal[at]=Math.round(128+nx*f);
         normal[at+1]=Math.round(128+ny*f);
         normal[at+2]=Math.round(128+Math.sqrt(127**2-(slope*f)**2));
       }
     }
   }
   const coverage=alpha?.some(a=>a<t.alpha*255)?alpha:null;
   if(coverage&&!coverage.some(a=>a>=t.alpha*255)){
     warnings.add('部分内饰的透明细节小于图集像素，已按底色保留。');return null;
   }
   return coverage;
 }
 function coords({uv,part,remap},tile){
   if(remap)uv=remap.uv;
   const {left,top,width,height,box:[u,v,x,y]}=tile;
   const out=new Float32Array(uv?.length??part.positions.length/3*2);
   for(let i=0;i<out.length;i+=2){
     out[i]=(left+.5+(x===u||!uv?(width-1)/2:(uv[i]-u)/(x-u)*(width-1)))/size;
     out[i+1]=(top+.5+(y===v||!uv?(height-1)/2:(uv[i+1]-v)/(y-v)*(height-1)))/size;
   }
   return out;
 }
 // A shared sheet may contain both clear and opaque regions. Test only
 // UVs actually used by this component, including repeated texture islands.
 function opaqueIsland({part,uv,base},image){
   if(!image)return false;
   const idx=part.indices;
   let opaque=0,total=0;
   for(let i=0;i<idx.length;i+=3){
     const a=2*idx[i],b=2*idx[i+1],c=2*idx[i+2];
     const u=(uv[a]+uv[b]+uv[c])/3,v=(uv[a+1]+uv[b+1]+uv[c+1])/3;
     if(image.data[sample(image,base,u,v)+3]>=235)opaque++;
     total++;
   }
   return total>0&&opaque/total>=.85;
 }
 C.prepare=async function prepare(model,p,progress,warnings){
   const tiles=new Map(),images=new Map();
   let count=0;
   for(const part of model.parts){
     const edit=p.edits[part.id];
     if(!C.eligible(part,edit)||!p.build.includeWheels&&V.guideFit?.wheel(part,p))continue;
     const t=describe(part,edit,warnings);
     for(const map of [t.base,t.normal])if(map)images.set(map.imageIndex,null);
     if(!tiles.has(t.key))tiles.set(t.key,{...t,parts:[]});
     tiles.get(t.key).parts.push(t);count++;
   }
   if(!count){warnings.add('没有可写入的非半透明内饰分件。');return null}
   progress('正在读取 '+count+' 件内饰的底色、法线和表面类型…');
   // Bound the working set independently of the number of source images.
   const limit=Math.min(1024,Math.floor(Math.sqrt(16777216/images.size)));
   for(const index of images.keys()){
     let img;
     try{img=await raster(model,index,limit)}catch{}
     if(!img)warnings.add('部分内饰图片缺失、过大或无法解码，已保留该材质的可用贴图和底色。');
     images.set(index,img);
   }
   for(const t of tiles.values()){
     t.src=images.get(t.base?.imageIndex);t.nrm=images.get(t.normal?.imageIndex);
     t.parts=t.parts.filter(item=>{
       if(item.part.alphaMode!=='BLEND'||opaqueIsland(item,t.src))return true;
       count--;
       warnings.add('半透明内饰或缺少底图的混合材质已跳过，请检查玻璃分类。');
       return false;
     });
     if(!t.parts.length){tiles.delete(t.key);continue}
     if(t.parts.some(item=>item.part.alphaMode==='BLEND'))
       warnings.add('已按内饰实际用到的贴图区域恢复底色和法线，透明细节按轮廓裁切。');
     t.weight=t.src?t.finish==='display'?2:t.alpha?1.2:1:t.nrm?0.85:0;
   }
   if(!count)return null;
   return (atlas,start,end,notes)=>{
     layout(tiles.values(),start,end);
     atlas.cabinCount=count;atlas.cabinTextures=0;atlas.cabinNormals=0;
     for(const t of tiles.values()){
       const alpha=paint(atlas,t,notes);
       for(const item of t.parts){
         const {left,top,width,height}=t;
         atlas.byPart.set(item.part.id,{left,top,width,height,alpha,threshold:t.alpha,
           cabinFinish:item.finish,uv:coords(item,t),remap:item.remap,base:!!t.src,normal:!!t.nrm});
         if(t.src||t.nrm)atlas.cabinTextures++;
         if(t.nrm)atlas.cabinNormals++;
       }
     }
   };
 };
})();
