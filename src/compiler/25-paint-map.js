// Fit the unreduced shell once per vehicle. Every LOD, the 3D editor and
// custom ink use the same map in calibrated vehicle coordinates.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,cache=new WeakMap();
 const width=2032,height=1520,aspect=width/height;
 const defaults=(pattern='stripe')=>({pattern,color:'#ffffff',x:.5,y:.5,scale:1,angle:0,warps:[]});
 const custom=l=>!!l&&l.pattern!=='native';
 function fitted(model,edits,frame){
   const {axes,scale,origin}=frame;
   const parts=[];
   const signature=[...axes,...scale,...origin];
   for(const p of model.parts){
     const e=edits[p.id]||{},role=e.role||p.role;
     if(e.hidden||e.noPlate||!['车身','前盖','后盖','车门','后视镜'].includes(role))continue;
     const offset=e.offset||[0,0,0],paintable=V.model.isPaintable(p,e);
     parts.push({p,role,offset,paintable});
     signature.push(p.id,role,paintable,...offset);
   }
   const key=signature.join(':'),entry=cache.get(model);
   if(entry?.key===key)return entry.map;
   const shell=parts.map(({p,role,offset,paintable})=>{
     const pos=p.positions,out=new Float32Array(pos.length);
     for(let n=0;n<pos.length;n+=3)for(let i=0;i<3;i++){
       const a=axes[i],j=Math.abs(a)-1;
       out[n+i]=origin[i]+Math.sign(a)*scale[i]*(pos[n+j]+offset[j]);
     }
     return {name:p.name,positions:out,indices:p.indices,role,paintable};
   });
   const map=C.surfaceMap.fit(shell);
   cache.set(model,{key,map});return map;
 }
 // Local surface edits are smooth inverse displacements. Bound the slope
 // below one, so a correction cannot turn the map inside out.
 function move(layer,start,end,radius,ratio=aspect){
   if(!start||!end)return layer;
   const metric=Math.max(.1,Math.min(10,ratio));
   const dx=end[0]-start[0],dy=end[1]-start[1],length=Math.hypot(dx*metric,dy);
   if(length<1e-6||layer.warps.length>=24)return layer;
   const k=Math.min(1,.60*radius/length,.3/Math.max(Math.abs(dx),Math.abs(dy)));
   const entry=[start[0]+dx*k,start[1]+dy*k,dx*k,dy*k,radius,metric];
   return {...layer,warps:[...layer.warps,entry]};
 }
 function corrected(raw,warps){
   if(!warps?.length)return raw;
   const uv=raw.slice();
   for(let j=warps.length-1;j>=0;j--){
     const [x,y,du,dv,r,metric=aspect]=warps[j],rr=r*r;
     for(let i=0;i<uv.length;i+=2){
       const a=(uv[i]-x)*metric,b=uv[i+1]-y,t=(a*a+b*b)/rr;
       if(t>=1)continue;
       const w=(1-t)*(1-t);
       uv[i]-=du*w;uv[i+1]-=dv*w;
     }
   }
   return uv;
 }
 function projection(model,p,frame){
   const edits={...p.edits},layer=p.build.livery;
   for(const x of model.parts){
     const e=p.edits[x.id]||{},role=e.member?V.members.role(x,e):e.role||x.role;
     const offset=(p.build.bodyOffset||[0,0,0]).map((n,i)=>n+(e.offset?.[i]||0));
     edits[x.id]={...e,role,offset};
   }
   const map=fitted(model,edits,frame);
   if(!map)throw Error('没有可展开的车身表面，请先指定漆面。');
   return {map,layer,uv:part=>corrected(C.surfaceMap.uv(map,part.positions),layer?.warps)};
 }
 const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 // Imported pixels alone are retained. Bound the embedded PNG so a project
 // and its rebuild key together stay below the desktop JSON limit.
 async function importImage(file){
   if(file.size>24*1024*1024)throw Error('请选择小于 24 MB 的 PNG、JPEG 或 WebP。');
   const bytes=new Uint8Array(await file.slice(0,16).arrayBuffer());
   if(!(bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71||bytes[0]===255&&bytes[1]===216||
     String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP'))
     throw Error('请使用 PNG、JPEG 或 WebP 图片。');
   const img=await createImageBitmap(file);
   try{
     if(!img.width||!img.height||img.width*img.height>48000000)throw Error('涂装图片过大，请先缩小到 4800 万像素以内。');
     let k=Math.min(1,2048/Math.max(img.width,img.height));
     for(let n=0;n<10;n++,k*=.82){
       const out=canvas(Math.max(1,Math.round(k*img.width)),Math.max(1,Math.round(k*img.height)));
       const g=out.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(img,0,0,out.width,out.height);
       const data=out.toDataURL('image/png');
       if(data.length<=2350000){
         const pixels=g.getImageData(0,0,out.width,out.height).data;
         if(!pixels.some((v,i)=>i%4===3&&v>=128))throw Error('图案是透明的。请使用不透明度至少为 50% 的图案。');
         return {data,w:out.width,h:out.height,reduced:k<1};
       }
     }
     throw Error('图片太大，请缩小后重试。');
   }finally{img.close()}
 }
 let latest;
 function bitmap(data){
   if(latest?.data===data)return latest.task;
   const task=(async()=>{
     const bin=atob(data.slice(22));
     const bytes=Uint8Array.from(bin,c=>c.charCodeAt(0));
     if(bytes.byteLength<33)throw Error('涂装图片数据不完整。');
     const size=new DataView(bytes.buffer);
     if(size.getUint32(16)>2048||size.getUint32(20)>2048)throw Error('工程内的涂装图片尺寸超出范围。');
     return createImageBitmap(new Blob([bytes],{type:'image/png'}));
   })();
   latest={data,task};return task;
 }
 // The same canvas goes to the game texture packer and to the preview.
 // The two diagnostic patterns never enter the texture packer.
 async function render(layer,proof='',quick=false,map=null){
   const image=layer.pattern==='image'&&!proof?await bitmap(layer.image):null;
   const factor=quick?.5:1;
   const out=canvas(width*factor,height*factor),g=out.getContext('2d');
   g.scale(factor,factor);
   const span=height*(map?.width&&map?.length?map.width/map.length:aspect);
   g.translate(width*layer.x,height*layer.y);
   g.scale(width/span,1);g.rotate(layer.angle*Math.PI/180);
   g.scale(layer.scale,layer.scale);
   g.fillStyle=layer.color;
   if(proof==='grid'){
     const size=80;
     for(let j=-22;j<22;j++)for(let i=-26;i<26;i++){
       g.fillStyle=(i+j)&1?'#f2f6f9':'#334858';g.fillRect(i*size,j*size,size,size);
     }
     g.fillStyle='#f36a25';g.fillRect(-4,-1800,8,3600);g.fillRect(-2100,-4,4200,8);
   }else if(proof==='lines'){
     g.fillStyle='#ffffff';
     for(let i=-24;i<=24;i++){
       g.fillRect(i*105-5,-2400,10,4800);g.fillRect(-2600,i*105-5,5200,10);
     }
   }else if(image){
     const k=layer.fill?Math.max(span/image.width,height/image.height):Math.min(span/image.width,height/image.height);
     g.imageSmoothingQuality='high';
     g.drawImage(image,-image.width*k/2,-image.height*k/2,image.width*k,image.height*k);
   }else if(layer.pattern==='stripe'){
     for(const sign of [-1,1]){
       g.save();g.scale(sign,1);
       g.fillRect(7,-height,42,2*height);g.fillRect(57,-height,6,2*height);
       g.restore();
     }
   }else if(layer.pattern==='sides'){
     for(const sign of [-1,1]){
       g.save();g.scale(sign,1);
       g.transform(1,-.28,0,1,0,0);
       g.fillRect(.20*span,60,span,85);g.fillRect(.20*span,163,span,14);g.restore();
     }
   }
   return out;
 }
 C.coating={width,height,aspect,defaults,custom,fitted,move,corrected,projection,importImage,render};
})();
