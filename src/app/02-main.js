(() => {
 'use strict';
 const V=globalThis.VW,{$,toast,pick,busy}=V.ui;
 let ctx,dispose,pending;
 const dirty=()=>pending?.independentDirty||ctx&&(ctx.store.dirty||ctx.dirtyAssets||ctx.guide?.pending);
 const allowed=()=>!dirty()||confirm('有未保存的修改，确定离开当前工程吗？');
 function clear(){
   V.assistant?.leave();
   dispose?.();dispose=null;pending=null;
   ctx?.guide?.dispose();ctx?.viewer?.dispose();ctx?.background?.close?.();ctx=null;
   $('#notice').hidden=true;
   V.desktop?.dirty?.(false);
 }
 function home(){if(!allowed())return false;clear();dispose=V.shell.home();return true}
 function enter(data,tab){clear();V.i18n?.keep(data.p.name);ctx=V.session(data,tab);window.scrollTo(0,0)}
 async function open(file){
   if(!allowed())return false;
   if(file.size>420*V.io.MiB)throw Error('工程文件过大。');
   const data=await V.io.unpack(await file.arrayBuffer());
   enter(data);
   const notice=V.behavior?.reinstall(data.p);
   if(notice)toast(notice);
   else if(!data.model&&V.behavior?.plan(data.p))toast('已恢复独立设置。请用新版重新安装车辆包，随后进游戏检查上下车。');
   else toast('工程校验通过，已恢复 '+data.p.name);
   return true;
 }
 function openPackage(file){
   if(!V.desktop?.available)throw Error('请使用桌面版打开 .viCAR 车辆包。');
   return V.desktop.import(file);
 }
 function confirmRoute(route,showTargets=true){
   if(!pending)throw Error('请先选择汽车。');
   if(!allowed())return;
   const {file,source,model,digest}=pending;
   const p=V.project.create(route);
   V.discovery.identify(p,file.name);
   p.sourceName=file.name;p.sourceKey=digest;
   p.build.badgeArtwork=true;
   if(route==='addon'&&showTargets)p.donor='';
   enter({p,source,model:V.members.discover(p,model)},'vehicle');
   if(route==='addon'&&showTargets||route==='replace'&&!p.id)V.ui.gallery(ctx);
   else if(route==='addon'||p.id)ctx.startGuide();
   else toast('已载入 '+p.name+' · '+model.parts.length+' 个分件 · '+model.textureCount+' 张纹理');
 }
 // Embedded models take the existing single-read path. For external textures,
 // retry from the original bytes until the selection is complete or cancelled.
 async function readVehicle(file,selection){
   if(file.size>210*V.io.MiB)throw Error('模型上限 210 MiB。');
   const source=await file.arrayBuffer(),importer=V.api.get('importer','glb');
   try{return {file,source,model:importer.read(source)}}
   catch(e){if(e.code!=='GLB_IMAGE_REFERENCE')throw e}
   for(;;){
     const result=await V.texturePack.embed(source,selection);
     if(!result.issues){
       const model=importer.read(result.source);
       // The desktop garage keeps the File while .oasis saves the ArrayBuffer.
       // Both must contain exactly the bytes used for the project digest.
       const packed=new File([result.source],file.name,{type:'model/gltf-binary',lastModified:file.lastModified});
       return {file:packed,source:result.source,model,embedded:result.count};
     }
     selection=await V.ui.textureIssues(file,result.issues);
     if(!selection)return;
   }
 }
 async function importSource(file,route,again,project,garage){
   if(ctx&&!project&&!garage)return ctx.importFile(file,true);
   return openModel(file,{route,again,project,garage});
 }
 async function openModel(file,{route,again,project,garage,selection}){
   if(!allowed())return;
   const loaded=await readVehicle(file,selection);
   if(!loaded)return;
   const data={...loaded,digest:await V.io.digest(loaded.source),again,project,garage};
   clear();pending=data;
   if(!route||route==='addon'){
     if(!$('#start-main'))$('#app').innerHTML='<div class="workshop-start os-app"><main id="start-main"></main></div>';
     dispose=V.ui.independent(pending);
     if(loaded.embedded)V.ui.textureNotice(loaded.embedded);
     return true
   }
   return confirmRoute(route,false);
 }
 function discover(files){
   return V.ui.chooseVehicle(files,ctx?.store.data.route,(file,route,again,selection)=>
     ctx?ctx.importFile(file,true,selection):openModel(file,{route,again,selection}));
 }
 async function run(action,el){
   const [op,key]=action.split(':');
   if(op==='assistant')return V.assistant?.open();
   if(op==='home')return ctx?.tab==='guide'?ctx.guide.action('saveExit'):home();
   if(op==='drafts')return V.shell.drafts();
   if(op==='remove-draft'&&!ctx&&confirm('删除这份本机草稿？已下载的工程文件和车库安装不会改变。')){
     await V.guideData.drafts.remove(el.dataset.key);home();return V.shell.drafts();
   }
   if(op==='resume-guide'&&allowed())return busy(async()=>{
     const data=await V.guideData.drafts.load(el?.dataset.key);$('#dialog').close();enter(data,'guide');
   },'正在恢复上次制作的汽车…');
   if(op==='open')return pick('.viwork',open);
   if(op==='desktop')return V.desktop?.open(key);
   if(op==='open-package')return pick('.viCAR,.zip',openPackage);
   if(op==='close')return $('#dialog').close();
   if(op==='help')return V.shell.guide();
   if(op==='extra-tools')return V.shell.tools();
   if(op==='source-help')return V.shell.sourceHelp();
   if(op==='folder'){$('#dialog').close();return V.ui.folder(discover)}
   if(op==='import-vehicle')return V.ui.vehicleImport();
   if(op==='pick-model'){$('#dialog').close();return V.creation.open('vehicles')}
   if(op==='create')return V.creation.open(key);
   if(op==='oasis-project')return V.ui.oasisProjects.open();
   if(op==='oasis-demo')return busy(()=>V.ui.showroomDemo?.());
   if(op==='switch-car')return pending?.again();
   if(op==='standalone-back'&&pending){
     if(!allowed())return;
     dispose?.();
     dispose=V.shell.home({name:V.discovery.describe(pending.file.name).name,file:pending.file,model:pending.model,canSwitch:!!pending.again});
     return;
   }
   if(op==='route'&&key==='addon'&&pending){
     dispose?.();dispose=V.ui.independent(pending);return;
   }
   if(op==='legacy-addon')return confirmRoute('addon');
   if(op==='route')return confirmRoute(key);
   if(op==='reset-preview')return;
   if(!ctx&&(op==='new'||op==='demo'||op==='practice')){
     if(key!=='addon'&&!allowed())return;
     $('#dialog').close();
     const p=V.project.create(key);
     if(op==='new'&&key==='addon')return pick('.glb',file=>importSource(file,'addon'));
     if(op==='new')return enter({p});
     return V.demo.sample.open();
   }
   return ctx?.handle(action,el);
 }
 V.app={home,open,allowed,current:()=>ctx,editing:()=>!!ctx||!!$('#nv-form'),importSource,openPackage,
   readVehicle,openVehicle:(file,selection)=>openModel(file,{route:'addon',selection})};
 document.addEventListener('click',e=>{
   const el=e.target.closest('[data-do]');if(!el||el.disabled)return;
   run(el.dataset.do,el).catch(x=>toast(x.message,true));
 });
 document.addEventListener('keydown',e=>{
   if(!ctx||$('dialog[open]')||!$('#busy').hidden||!(e.ctrlKey||e.metaKey))return;
   const k=e.key.toLowerCase();
   if(!['s','y','z'].includes(k)||k!=='s'&&e.target.matches('input,textarea'))return;
   e.preventDefault();document.activeElement.blur();
   run(k==='s'?'save':k==='y'||e.shiftKey?'redo':'undo').catch(x=>toast(x.message,true));
 });
 document.addEventListener('dragover',e=>{
   e.preventDefault();
   if($('#vw-proof'))return;
   if(!$('dialog[open]')&&$('#busy').hidden)document.body.classList.add('drag');
 });
 document.addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('drag')});
 document.addEventListener('drop',e=>{
   e.preventDefault();document.body.classList.remove('drag');
   if($('#vw-proof'))return;
   if($('dialog[open]')||!$('#busy').hidden)return;
   const {files,entries,directory}=V.discovery.snapshot(e.dataTransfer);
   if(directory)return busy(async()=>discover(await V.discovery.walk(entries)),'正在查找车辆模型…');
   if(!files.length)return;
   if(files.length===1&&/\.oasis$/i.test(files[0].name))return busy(()=>V.ui.oasisProjects.read(files[0]));
   if(files.length===1&&/\.viwork$/i.test(files[0].name))return busy(()=>open(files[0]));
   if(files.length===1&&/\.vicar$/i.test(files[0].name))return busy(()=>openPackage(files[0]));
   if(ctx?.tab==='guide'&&files.length===1&&/\.(png|jpeg|jpg)$/i.test(files[0].name))return busy(()=>ctx.guide.texture(files[0]));
   if(!ctx&&files.length===1){const mod=V.creation.match(files[0]);if(mod)return busy(()=>mod.open(files[0]));}
   if(files.some(f=>V.discovery.glb(f.name))||!ctx||files.some(f=>/\.(obj|html|png|mtl)$/i.test(f.name)))return busy(()=>discover(files),'正在识别车辆模型…');
   busy(()=>ctx.fileDrop(files));
 });
 window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue=''}});
 // Optional local preview embeds a single author-supplied GLB, never present in the distribution.
 const favicon=document.createElement('link');favicon.rel='icon';favicon.href='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(V.ui.oasisMark());document.head.append(favicon);
 const local=$('#local-glb');
 if(!local)home();
 else busy(async()=>{
   try{
     const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(local.textContent):Uint8Array.from(atob(local.textContent),x=>x.charCodeAt(0));
     await importSource(new File([bytes],decodeURIComponent(local.dataset.name)),local.dataset.route);
   }catch(error){home();throw error}
   finally{local.remove()}
 },'正在打开本地车辆…');
})();
