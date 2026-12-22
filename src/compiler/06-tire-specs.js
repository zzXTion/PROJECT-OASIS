// Read-only 1.0.2.1 vehicle PSIN. The wheel table holds nominal tyre
// dimensions in metres. Rims, tread and deformation are separate resources.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler;
 const align=n=>Math.ceil(n/16)*16;
 const corners=['lf','rf','lr','rr'];
 function catalog(id){
   const index=C.lampIndex;
   if(typeof id!=='string'||!Object.hasOwn(C.coverage||{},id)||C.coverage[id]!=='verified'||
     !Object.hasOwn(V.stock?.hashes||{},id)||!index)return;
   // Caddy shares the utility catalog but has no indexed lamp groups.
   const row=Object.hasOwn(index.cars,id)?index.cars[id]:null;
   const group=row?.[0]??(id==='caddy'?'utility':null);
   if(!group||!Object.hasOwn(index.catalogs,group))return;
   return {row,info:index.catalogs[group],key:BigInt('0x'+V.stock.hashes[id])};
 }
 function checksum(buffer){
   const bytes=new Int8Array(buffer),n=bytes.length;
   let h=0x3fac7125;
   for(let i=0;i<n;i++){
     h=Math.imul(h+(i>=n-12&&i<n-4?0:bytes[i]),1025);
     h^=h>>>6;
   }
   h=Math.imul(h,9);
   return Math.imul(h^(h>>>11),32769)>>>0;
 }
 function specs(buffer,{row,info,key}){
   const size=buffer.byteLength,base=info[1];
   if(size<base||size>base+16*16384+272*16)return null;
   const d=new DataView(buffer),u=i=>d.getUint32(i,true),q=i=>d.getBigUint64(i,true);
   const end=d.getUint32(4);
   if(u(0)!==0x4e495350||end>size-24||u(end)!==0x4843534c||u(size-20)!==0x534b4843||
      d.getUint32(size-12)!==size||d.getUint32(size-8)!==checksum(buffer))return null;
   const blocks=new Map();
   let at=8;
   while(at+16<=end&&q(at+8)===0xaaaaaaaaaaaaaaaan){
     const tag=u(at),length=u(at+4);
     if(!length||blocks.has(tag)||blocks.size>=16)return null;
     blocks.set(tag,{index:blocks.size+1,length});at+=16;
   }
   at=align(at);
   for(const block of blocks.values()){
     block.start=at;at+=align(block.length);
     if(at>end)return null;
   }
   const meta=blocks.get(0x06b510a2),tires=blocks.get(0xfa7cf588),visual=blocks.get(0x35113883);
   if(at!==end||!meta||!tires||!visual||meta.length%56||tires.length%28||visual.length%176)return null;
   let model;
   for(let p=visual.start;p<visual.start+visual.length;p+=176)if(q(p+8)===key){
     if(model!==undefined)return null;
     model=p;
   }
   if(model===undefined||row&&(model!==row[1]||end!==row[4][1]+size-base))return null;
   // A resized catalog may only append the target's private light arrays.
   // Their offsets are outside the immutable vehicle and wheel tables.
   if(size!==base){
     if(!row?.[4])return null;
     const [,,pi,ps,ss,,,,banks]=row[4],count=u(model+112);
     if(!count||count>16384||count!==u(model+116)||banks!==u(model+160)||
        size-base!==16*count+272*banks||
        q(model+120)!==BigInt(ps*1048576+pi)||q(model+168)!==BigInt(ss*1048576+pi+1))return null;
   }
   // All stock metadata rows reference consecutive, non-overlapping slices.
   // A pointer to another car's valid four-wheel row must also be rejected.
   let offset=0,start,count;
   for(let p=meta.start;p<meta.start+meta.length;p+=56){
     const n=u(p+16);
     if(n!==u(p+20)||n>32||offset+28*n>tires.length||
       n&&q(p+24)!==BigInt(offset*1048576+tires.index))return null;
     if(q(p+8)===key){
       if(start!==undefined||n!==4&&n!==6)return null;
       start=tires.start+offset;count=n;
     }
     offset+=28*n;
   }
   if(offset!==tires.length||start===undefined)return null;
   const names=new Map(corners.map(k=>[parseInt(V.vise.metaKey('wheel_'+k),16),k]));
   const seen=new Set(),result={};
   for(let p=start;p<start+28*count;p+=28){
     const hash=u(p),corner=names.get(hash);
     if(!hash||seen.has(hash))return null;
     seen.add(hash);
     // +12 describes a related dimension, sometimes 5 mm different.
     // Never assume opposite sides of the same axle have identical widths.
     const width=d.getFloat32(p+4,true),radius=d.getFloat32(p+8,true);
     if(!(width>=.1&&width<=.8&&radius>=.15&&radius<=1.1&&Math.abs(d.getFloat32(p+12,true)-width)<.0051))return null;
     if(corner)result[corner]={radius,halfWidth:width/2};
   }
   return corners.every(k=>result[k])?result:null;
 }
 function decode(buffer,id){
   try{
     const target=catalog(id);
     return target&&buffer instanceof ArrayBuffer?specs(buffer,target):null;
   }catch{return null}
 }
 async function load(file,id){
   try{
     const target=catalog(id);
     if(!target||file?.size!==76155065056||file.name?.toLowerCase()!=='levels.rpf')return null;
     // Use only the same fixed page intervals as the existing desktop lamp
     // reader. Neither the project nor a PSIN pointer selects a file range.
     const [start,size,pages,sha]=target.info;
     if(!(size>0&&size<=2*1024*1024&&pages.length===Math.ceil(size/65536)))return null;
     const raw=new Uint8Array(size);
     let at=start,pos=0;
     for(const n of pages){
       const length=Math.abs(n),limit=Math.min(pos+65536,size);
       if(!Number.isSafeInteger(at)||at<0||!Number.isSafeInteger(n)||!length||length>65536||at+length>file.size)return null;
       const page=file.slice(at,at+length);
       const stream=n<0?page.stream():page.stream().pipeThrough(new DecompressionStream('deflate'));
       const reader=stream.getReader();
       for(;;){
         const {done,value}=await reader.read();
         if(done)break;
         if(pos+value.length>limit){await reader.cancel();return null}
         raw.set(value,pos);pos+=value.length;
       }
       if(pos!==limit)return null;
       at+=align(length);
     }
     if(pos!==size||await V.io.digest(raw)!==sha)return null;
     return specs(raw.buffer,target);
   }catch{return null}
 }
 C.tireSpecs={load,decode};
})();
