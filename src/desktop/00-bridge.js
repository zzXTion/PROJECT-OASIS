(() => {
 'use strict';
 const V=globalThis.VW, host=globalThis.chrome?.webview, available=!!host&&location.origin==='https://vi.workshop.invalid';
 const pending=new Map();
 let serial=0,lastDirty=false;
 if(available)host.addEventListener('message',e=>{
   const r=JSON.parse(e.data);
   if(typeof r.foreground==='boolean'){V.ui.foreground.setHost(r.foreground);return}
   if(r.mcp||r.mcpCancel){V.assistant?.receive(r);return}
   if(Number.isInteger(r.updateProgress)){V.ui.releases.progress(r.updateProgress);return}
   if(Number.isInteger(r.warmProgress)){
     const note=document.querySelector('#busy span');
     if(note)note.textContent=r.warmProgress<100?'正在复制并核对预热缓存 '+r.warmProgress+'%':'正在复查缓存和存档清单…';
     return;
   }
   const slot=pending.get(r.id);if(!slot)return;
   pending.delete(r.id);if(r.ok)slot.resolve(r.value);else slot.reject(Error(r.error));
 });
 function call(method,args={}){
   if(!available)return Promise.reject(Error('此操作需要 Windows 版 PROJECT OASIS。'));
   const id=++serial;
   return new Promise((resolve,reject)=>{
     pending.set(id,{resolve,reject});
     try{
       const raw=JSON.stringify({id,method,args});
       if(raw.length>2*768*1024)throw Error('Request too large');
       host.postMessage(raw);
     }catch(e){pending.delete(id);reject(e)}
   });
 }
 const from64=s=>Uint8Array.fromBase64?Uint8Array.fromBase64(s):Uint8Array.from(atob(s),x=>x.charCodeAt(0));
 function to64(bytes){
   if(bytes.toBase64)return bytes.toBase64();
   const parts=[];for(let i=0;i<bytes.length;i+=24576)parts.push(String.fromCharCode(...bytes.subarray(i,i+24576)));
   return btoa(parts.join(''));
 }
 const chunk=768*1024;
 async function upload(file,progress){
   const total=file.size??file.byteLength,block=await call('transfer.begin',{size:total});
   for(let i=0;i<total;i+=block){
     const part=file instanceof Blob?new Uint8Array(await file.slice(i,i+block).arrayBuffer()):file.subarray(i,i+block);
     await call('transfer.write',{offset:i,bytes:to64(part)});
     progress?.(Math.round(Math.min(i+block,total)*100/total));
   }
 }
 function read(method,start,end,key,stamp){
    let at=start;
    return new ReadableStream({async pull(controller){
      if(at===end)return controller.close();
      const size=Math.min(end-at,chunk);
      const data=from64(await call(method,{offset:at,size,key,stamp}));
      if(data.length!==size)throw Error('本机文件读取不完整。');
      at+=size;controller.enqueue(data);
    }});
 }
 async function chooseGlb(){
   const selected=await call('model.choose');
   if(!selected)return;
   const {key,name,size}=selected;
   try{
     if(!/^[a-f0-9]{32}$/.test(key)||typeof name!=='string'||!/^[^/\\\x00-\x1f]+\.glb$/i.test(name)||
       !Number.isSafeInteger(size)||size<24||size>210*V.io.MiB)
       throw Error(V.i18n.locale==='en'?'Choose a GLB model up to 210 MiB.':'请选择不超过 210 MiB 的 GLB 模型。');
     const blob=await new Response(read('model.read',0,size,key)).blob();
     return new File([blob],name,{type:'model/gltf-binary'});
   }finally{await call('model.finish',{key})}
 }
 // The desktop exposes one readback slot. Complete a thumbnail before
 // opening a package stream, including when leaving the garage mid-read.
 let tail=Promise.resolve();
 function exclusive(fn){
   const work=tail.then(fn);tail=work.catch(()=>{});return work;
 }
 function retrieve(action,id){return exclusive(async()=>{
   const {size}=await call('garage.'+action,{id});
   try{
     const blob=await new Response(read('transfer.read',0,size)).blob();
     return new File([blob],id+(action==='project'?'.viwork':'.viCAR'));
   }finally{await call('transfer.clear')}
 })}
 function garageAsset(method,args,alive=()=>true,expected){
   return exclusive(async()=>{
     if(!alive())return;
     const size=await call('garage.'+method,args);
     if(size===0&&!expected)return;
     try{
       if(!Number.isSafeInteger(size)||size<1||size>192*1024*1024)throw Error('无效的模型大小');
       const bytes=new Uint8Array(size);
       for(let offset=0;offset<size;offset+=chunk){
         if(!alive())return;
         const count=Math.min(chunk,size-offset);
         const block=from64(await call('transfer.read',{offset,size:count}));
         if(block.length!==count)throw Error('本机文件读取不完整。');
         bytes.set(block,offset);
       }
       if(expected&&await V.io.digest(bytes.buffer)!==expected)throw Error('预览模型与车辆不匹配');
       return bytes.buffer;
     }finally{await call('transfer.finish')}
   });
 }
 const independentModel=({id,previewKey,detailKey},alive)=>garageAsset('independentPreview',{id,previewKey,detailKey},alive,detailKey||previewKey);
 const packageModel=({id,previewKey,modelKey},alive)=>garageAsset('packagePreview',{id,previewKey,kind:'model'},alive,modelKey);
 const packageAtlas=({id,previewKey,badges},alive)=>badges?garageAsset('packagePreview',{id,previewKey,kind:'atlas'},alive):undefined;
 const independentAtlas=({id,previewKey},alive)=>
   garageAsset('independentAtlas',{id,previewKey},alive);
 const independentPaint=({id,previewKey},alive)=>garageAsset('independentPaint',{id,previewKey},alive);
 function resource(key,size,stamp){
   return Object.freeze({name:key==='ui'?'ttdb_ui.ttpf':key+'.rpf',size,stamp,desktop:true,slice(start,end){
     if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>size)throw Error('游戏资源范围不正确。');
     const stream=()=>read('resource.read',start,end,key,stamp);
     return {stream,size:end-start,arrayBuffer:()=>new Response(stream()).arrayBuffer()};
   }});
 }
 const D=V.desktop={available,call,from64,to64,upload,retrieve,chooseGlb,independentModel,independentAtlas,independentPaint,packageModel,packageAtlas,resources:{},
   async geometry(sha256,context){
     const candidate=D.candidate;
     const receive=badge=>exclusive(async()=>{
       const size=await call('transfer.preview',badge?{sha256,badge}:{sha256});
       try{
         if(badge&&(!Number.isSafeInteger(size)||size<=0||(badge==='catalog'?size>4096:size!==16777728)))
           throw Error('车辆包车标资源长度异常。');
         return await new Response(read('transfer.read',0,size)).arrayBuffer();
       }finally{await call('transfer.finish')}
     });
     const buffer=await receive(),result=V.api.get('importer','zft').read(buffer,0);
     if(context?.files)await V.native.badgePreview(buffer,result,context.store.data.id,context.files);
     else if(candidate?.badges===true){
       const id=candidate.id,files=[];
       for(const badge of ['catalog','color','normal']){
         const name=id+(badge==='catalog'?'.vibadge':'.'+badge+'.dgtex');
         files.push(new File([await receive(badge)],name));
       }
       await V.native.badgePreview(buffer,result,id,files,{packageView:true});
     }
     V.native.hingePreview?.(buffer,result);
     result.model.tireData=await V.native.stockTires(buffer,context);
     return result.model;
   },
   dirty(value){if(available&&value!==lastDirty){lastDirty=value;call('app.dirty',{dirty:value}).catch(console.error)}},
   async refresh(retryPictures=false){
     const {gallery,...index}=await call('resource.index',{gallery:true});
     D.resources=Object.fromEntries(Object.entries(index).map(([key,size])=>[key,resource(key,size)]));
     if(gallery&&V.thumbnails){
       const files=Object.fromEntries(Object.entries(gallery).map(([key,f])=>[key,resource(key,f.size,f.stamp)]));
       V.thumbnails.load(files,{retry:retryPictures===true});
     }
   },
   attachResources(ctx){
     ctx.inputs||={};
     for(const name of ['levels','packs','data']){
       if(!ctx.inputs[name]||ctx.inputs[name].desktop){
          if(D.resources[name])ctx.inputs[name]=D.resources[name];else delete ctx.inputs[name];
       }
     }
   },
   file(key,next){return D.resources[key]?V.ui.busy(()=>next(D.resources[key])):V.ui.pick('.rpf',next)}
 };
})();
