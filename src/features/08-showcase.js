// The model, paint and independent recipe share one source of truth. No game files here.
(()=>{
 'use strict';
 const V=globalThis.VW,t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
 const id='tushek_aeon_e',name='2025 Tushek AEON E',author='Ddiaz Design';
 const url='https://sketchfab.com/3d-models/2025-tushek-aeon-e-55526da30c4d40adbfbc0f17a66f4e10';
 let bytes,thumb;
 const file=()=>new File([source()],name+'.glb',{type:'model/gltf-binary'});
 const installable=()=>!!V.bundledSample?.built;
 async function prebuilt(){
   const built=V.bundledSample?.built;
   const bad=()=>Error(t('样车资源校验失败','Sample verification failed'));
   if(!built)throw bad();
   const archive=Uint8Array.fromBase64?Uint8Array.fromBase64(built.base64):Uint8Array.from(atob(built.base64),x=>x.charCodeAt(0));
   if(await V.io.digest(archive)!==built.digest)throw bad();
   const files=fflate.unzipSync(archive);
   const read=k=>JSON.parse(new TextDecoder().decode(files[k+'.json']));
   const summary=read('report'),saved=read('workshop-settings');
   if(summary.id!==id||summary.motion?.missing?.length!==0||saved.values?.id!==id||saved.source!==await V.io.digest(source()))throw bad();
   for(const [key,r] of Object.entries(summary.resources)){
     if(!files[key]||await V.io.digest(files[key])!==r.sha256)throw bad();
   }
   return {files,summary};
 }
 function source(){
   if(!bytes&&V.bundledSample?.model){
     const encoded=V.bundledSample.model;
     bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(encoded):Uint8Array.from(atob(encoded),x=>x.charCodeAt(0));
     delete V.bundledSample.model;
   }
   return bytes;
 }
 const available=()=>!!(bytes||V.bundledSample?.model);
 function choose(onReady){
   V.ui.pick('.glb,.oasis',async file=>{
     if(/\.oasis$/i.test(file.name))return V.ui.oasisProjects.read(file,async(f,p,module)=>{
       if(module!=='vehicles')throw Error(t('请选择车辆作品','Choose a vehicle project'));
       onReady?.();return V.app.importSource(f,'addon',undefined,p,{id,displayName:name});
     });
     V.model.parse(await file.arrayBuffer());
     onReady?.();return V.app.importSource(file,'addon',undefined,undefined,{id,displayName:name});
   });
 }
 function recipe(color){
   const p=structuredClone(V.bundledSample?.recipe);
   if(p&&color)p.values.paintMode='native';
   if(p&&color)p.oasisLook={front:[0,0,0],rear:[0,0,0],...p.oasisLook,color};
   return p;
 }
 async function open(onReady,color){
   if(!available())return choose(onReady);
   onReady?.();
   return V.app.importSource(file(),'addon',undefined,recipe(color),{id,displayName:name});
 }
 // The garage portrait reflects saved edits. The showroom uses the original GLB.
 // Preserve the original GLB in the project so an edit can always be undone.
 function preview(){
   const saved=V.bundledSample?.recipe,look=saved?.oasisLook;
   const raw=V.model.parse(source());
   const model=saved?.grouping?V.model.restoreGroups(raw,saved.splits??[],saved.grouping):raw;
   const omitted=new Set(look?.removed??[]);
   const parts=model.parts.filter(part=>!omitted.has(part.id));
   const paintIds=parts.filter(p=>saved?.paintParts?.[p.id]).map(p=>p.id);
   // _source is non-enumerable. Keep the parser's texture buffer on this
   // fresh preview instance when filtering deleted geometry.
   model.parts=parts;
   model.triangles=parts.reduce((n,p)=>n+p.indices.length/3,0);
   model.vertices=parts.reduce((n,p)=>n+p.positions.length/3,0);
   return {model,paintIds,front:saved?.values?.front||'+Z',color:look?.color||'#ffffff'};
 }
 async function thumbnail(){
   if(thumb||!available())return thumb;
   if(V.ui.foreground?.active===false)await V.ui.foreground.wait();
   const canvas=document.createElement('canvas');canvas.className='os-card-canvas';
   document.body.append(canvas);let view;
   try{
     const {model,color,paintIds}=preview();
     view=V.viewer.create(canvas);view.load(model);
     view.sync(Object.fromEntries(paintIds.map(id=>[id,{color}])));view.view('editor');
     await view.whenTextured();
     if(V.ui.foreground?.active===false)await V.ui.foreground.wait();
     thumb=view.thumbnail();return thumb;
   }finally{view?.dispose();canvas.remove()}
 }
 (V.demo??={}).sample=Object.freeze({id,name,author,url,available,open,choose,thumbnail,preview,recipe,source,file,installable,prebuilt});
})();
