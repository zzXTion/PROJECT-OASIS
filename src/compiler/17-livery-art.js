// A livery uses the same verified two-texture vehicle material as the badges.
// The upper strip keeps the badge tiles, the rest is a single vehicle-wide
// print. A signature in the unused gutter distinguishes old badge-only files.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler;
 const size=2048,reserved=512,left=8,top=reserved+8,width=size-16,height=size-reserved-16;
 const marker=new Uint8Array([86,87,76,255,73,78,75,255,1,8,2,255,7,240,5,255]);
 const need=(ok,msg)=>{if(!ok)throw Error('涂装 · '+msg)};
 const partial='图案以 50% 透明度为边界裁切。半透明区域在成品中按实色或透明显示。';
 function hasInk(input){
   const rgba=input?.getContext?input.getContext('2d').getImageData(0,0,4,1).data:input;
   return !!rgba&&marker.every((v,i)=>rgba[i]===v);
 }
 function isInk(uv){
   if(!uv?.length||uv.length%2)return false;
   for(let i=0;i<uv.length;i+=2){
     if(!(uv[i]>=left/size&&uv[i]<=1-left/size&&uv[i+1]>=top/size&&uv[i+1]<=1-left/size))return false;
   }
   return true;
 }
 function raster(image){
   need(image?.width>0&&image?.height>0,'没有可以写入的图案。');
   if(image.width===width&&image.height===height){
     if(image.data instanceof Uint8Array||image.data instanceof Uint8ClampedArray){
       need(image.data.length===width*height*4,'图案像素长度不符。');
       return image.data;
     }
     if(image.getContext)return image.getContext('2d').getImageData(0,0,width,height).data;
   }
   const canvas=document.createElement('canvas');
   canvas.width=width;canvas.height=height;
   const ctx=canvas.getContext('2d');
   ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,width,height);
   return ctx.getImageData(0,0,width,height).data;
 }
 function blank(warnings){
   const color=new Uint8Array(size*size*4),normal=new Uint8Array(color.length);
   new Uint32Array(normal.buffer).fill(0xffff8080);
   return {byPart:new Map(),color,normal,warnings:[...warnings]};
 }
 // Extend the opaque colour into transparent texels only. The shader is
 // opaque, so without a gutter bilinear filtering would darken cut edges.
 // These texels are never considered part of the coverage mask.
 function bleed(color){
   const pixels=new Uint32Array(color.buffer);
   for(let radius=0;radius<3;radius++){
     for(let y=top-radius-1;y<top+height+radius+1;y++){
       const end=y*size+left+width+radius+1;
       for(let i=y*size+left-radius-1;i<end;i++){
         if(color[i*4+3])continue;
         const n=color[(i-1)*4+3]>=255-radius?i-1:color[(i+1)*4+3]>=255-radius?i+1:
           color[(i-size)*4+3]>=255-radius?i-size:color[(i+size)*4+3]>=255-radius?i+size:0;
         if(n)pixels[i]=pixels[n]&0xffffff|(254-radius)<<24;
       }
     }
   }
   for(let i=reserved*size*4+3;i<color.length;i+=4)if(color[i])color[i]=255;
 }
 async function prepare(p,badges,image){
   const src=raster(image);
   const atlas=badges?.awaitingInk?badges:badges?.byPart?.size?badges.retile(reserved):blank(badges?.warnings||[]);
   if(badges?.byPart?.size)need([...badges.byPart.keys()].every(k=>atlas.byPart.has(k)),
     '共用图集后车标的可见轮廓太细，请简化车标图案。');
   const {color,normal}=atlas;
   const stride=width+1,table=new Uint32Array(stride*(height+1));
   let translucent=false;
   for(let y=0;y<height;y++){
     let count=0;
     for(let x=0;x<width;x++){
       const i=4*(y*width+x),a=src[i+3];
       if(a>0&&a<255)translucent=true;
       if(a>=128){
         const k=4*((y+top)*size+x+left);
         color[k]=src[i];color[k+1]=src[i+1];color[k+2]=src[i+2];color[k+3]=255;
         count++;
       }
       const k=y*stride+x+1;
       table[k+stride]=table[k]+count;
     }
   }
   need(table.at(-1)>0,'图案全透明，请换一张有实色的图片或提高不透明度。');
   if(translucent)atlas.warnings.push(partial);
   bleed(color);
   color.set(marker);
   const fingerprint=(await V.io.digest(color)).slice(0,8)+(await V.io.digest(normal)).slice(0,8);
   atlas.keys=C.badgeTextures.keys(p.id,fingerprint);
   delete atlas.awaitingInk;
   atlas.ink={table,stride};
   return atlas;
 }
 C.liveryArt={size,width,height,left,top,reserved,prepare,isInk,hasInk,identify:(rgba,uv)=>hasInk(rgba)&&isInk(uv)};
})();
