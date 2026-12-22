// The only persistent payloads are small WebPs created on this device.
// A change to either source invalidates just that part of the gallery.
(()=>{
 'use strict';
 const V=globalThis.VW;
 const images=new Map(),sources={menu:'ui',model:'levels'},sizes={ui:845115648,levels:76155065056};
 const format='gallery-v1',dbName='OASIS-vehicle-previews';
 let current,dbPromise,timer;
 const idle=()=>new Promise(resolve=>{
   if(globalThis.requestIdleCallback)requestIdleCallback(resolve,{timeout:70});
   else setTimeout(resolve,5);
 });
 const active=()=>V.ui?.foreground?.active!==false;
 const status=()=>({phase:current?.phase||'waiting',ready:images.size,total:V.stock.ids.length,
   menu:current?.menu||0,model:current?.model||0,stored:current?.stored||0,
   failed:current?.failed||0,fromCache:current?.fromCache||0,
   persistent:current?.persistent!==false,hasMenu:!!current?.files.ui,hasModels:!!current?.files.levels});
 function announce(immediate=false){
   if(timer&&!immediate)return;
   clearTimeout(timer);
   const send=()=>{timer=0;window.dispatchEvent(new Event('oasis-thumbnails'))};
   if(immediate)send();else timer=setTimeout(send,100);
 }
 function open(){
   if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
     const req=indexedDB.open(dbName,1);
     req.onupgradeneeded=()=>req.result.createObjectStore('images',{keyPath:'id'});
     req.onerror=()=>reject(req.error);
     req.onblocked=()=>reject(Error('Preview storage unavailable'));
     req.onsuccess=()=>{
       const db=req.result;
       db.onversionchange=()=>{db.close();dbPromise=null};
       resolve(db);
     };
   });
   return dbPromise;
 }
 async function transact(write){
   const db=await open();
   return new Promise((resolve,reject)=>{
     const tx=db.transaction('images',write?'readwrite':'readonly'),store=tx.objectStore('images');
     const op=write?store.put(write):store.getAll();
     tx.oncomplete=()=>resolve(op.result);
     tx.onabort=()=>reject(tx.error);
   });
 }
 function entryValid(data){
   if(!(data instanceof ArrayBuffer)||data.byteLength<40||data.byteLength>1024*1024)return false;
   const v=new DataView(data),u32=i=>v.getUint32(i,true);
   if(u32(0)!==0x46464952||u32(4)+8!==v.byteLength||u32(8)!==0x50424557)return false;
   // Lossy VP8, extended WebP with alpha, or lossless VP8L.
   if(u32(12)===0x58385056)return (u32(24)&0xffffff)===511&&(u32(27)&0xffffff)===255;
   if(u32(12)===0x20385056)return (u32(26)&0x3fff)===512&&(u32(28)&0x3fff)===256;
   return u32(12)===0x4c385056&&v.getUint8(20)===47&&(u32(21)&0x0fffffff)===(511|(255<<14));
 }
 function include(job,row){
   if(current!==job||images.has(row.id))return;
   const url=URL.createObjectURL(new Blob([row.data],{type:'image/webp'}));
   images.set(row.id,{url,kind:row.kind,stamp:row.stamp});
   job[row.kind]++;
 }
 function sourceStamp(f){
   return f?[f.size,f.stamp||f.lastModified||0].join('-'):'';
 }
 async function cache(job,row){
   if(!job.persistent||current!==job)return;
   try{await transact(row);if(row.id!=='@sources')job.stored++}
   catch{job.persistent=false}
 }
 async function restore(job){
   let rows=[];
   try{rows=await transact()}catch{job.persistent=false}
   if(job!==current)return;
   const stamp=job.stamp,previous=rows.find(row=>row.id==='@sources');
   if(job.offline&&previous?.version===format)Object.assign(stamp,previous.stamp);
   // Browser reloads can reuse their last gallery without retaining folder
   // permissions or any path. Native starts always check the saved profile.
   if(!job.offline&&job.web)await cache(job,{id:'@sources',version:format,stamp});
   if(job!==current)return;
   const hits=rows.filter(r=>job.kinds.get(r.id)===r.kind&&r.kind&&r.stamp&&r.stamp===stamp[r.kind]&&
     r.version===format&&entryValid(r.data));
   for(let i=0;i<hits.length&&job===current;i+=32){
     await Promise.all(hits.slice(i,i+32).map(async r=>{
       if(await V.io.digest(r.data)!==r.digest||job!==current)return;
       include(job,r);job.fromCache++;job.stored++;
     }));
   }
 }
 function next(job){
   for(const id of job.priority)if(job.pending.delete(id))return id;
   const id=job.pending.values().next().value;
   job.pending.delete(id);
   return id;
 }
 async function run(job){
   await restore(job);
   if(job!==current)return;
   for(const [id,kind] of job.kinds){
     if(!images.has(id)&&job.files[sources[kind]])job.pending.add(id);
   }
   if(job.pending.size){
     job.phase='generating';announce(true);
   }
   while(job===current&&job.pending.size){
     if(!active()){
       job.phase='paused';announce(true);
       await V.ui.foreground.wait();
       if(job!==current)return;
       job.phase='generating';announce(true);continue;
     }
     await idle();
     if(job!==current||!active())continue;
     const id=next(job),kind=job.kinds.get(id);
     try{
       const worker=kind==='menu'?V.stockMenu:V.stockModel;
       const blob=await worker.render(id,job.files);
       if(job!==current)return;
       const data=await blob.arrayBuffer();
       if(blob.type!=='image/webp'||!entryValid(data))throw Error('Invalid preview');
       const row={id,kind,stamp:job.stamp[kind],version:format,data,digest:await V.io.digest(data)};
       include(job,row);
       await cache(job,row);
     }catch(e){
       if(job!==current)return;
       if(!job.failed)console.warn('Local vehicle preview unavailable',id,e?.message);
       job.failed++;
       if(kind==='model'&&/webgl|web gl/i.test(e?.message||'')){
         for(const k of job.pending)if(job.kinds.get(k)===kind){job.pending.delete(k);job.failed++}
       }
     }
     if(job===current)announce();
   }
   if(job!==current)return;
   V.stockModel?.dispose();
   job.phase=images.size===V.stock.ids.length?'ready':images.size||job.failed?'partial':'waiting';
   announce(true);
 }
 function load(input={},options={}){
   const files={};
   for(const [key,n] of Object.entries(sizes))if(input[key]?.size===n)files[key]=input[key];
   const stamp={menu:sourceStamp(files.ui),model:sourceStamp(files.levels)};
   const key=JSON.stringify([stamp,!!options.offline]);
   if(current?.key===key&&(!options.retry||['loading','generating','paused','ready'].includes(current.phase)))return current.done;
   const kinds=new Map();
   for(const id of V.stockMenu?.ids||[])kinds.set(id,'menu');
   for(const id of V.stockModel?.ids||[])kinds.set(id,'model');
   const job={key,files,stamp,kinds,offline:!!options.offline,web:!!options.web,phase:'loading',menu:0,model:0,
     pending:new Set(),priority:current?.priority||[],persistent:true,fromCache:0,failed:0,stored:0};
   current=job;
   V.stockModel?.dispose();
   for(const pic of images.values())URL.revokeObjectURL(pic.url);
   images.clear();
   job.done=run(job).catch(e=>{
     if(current!==job)return;
     V.stockModel?.dispose();job.phase='partial';announce(true);
     console.warn('Preview generation interrupted',e?.message);
   });
   announce(true);
   return job.done;
 }
 V.thumbnailKind=id=>images.get(id)?.kind||'';
 V.thumbnailURL=id=>images.get(id)?.url||'';
 V.thumbnails=Object.freeze({load,status,
   prioritize(ids){if(current)current.priority=[...new Set(ids)].filter(id=>current.kinds.has(id))},
   restoreWeb(){if(!current)return load({},{web:true,offline:true})},
   retryWeb(){return load(current?.files,{web:true,retry:true})}
 });
})();
