// Per-car editor data is private to the local WebView. It does not modify
// registration, shared tables or the game's files. A new model invalidates
// the previous picture and recipe. Test notes follow the vehicle ID.
(()=>{
 'use strict';
 const V=globalThis.VW,D=V.desktop;
 if(!D.available)return;
 const {esc,$,icon}=V.ui,{btn,pageView,actions}=D,t=(zh,en)=>V.i18n.locale==='en'?en:zh;
 let opening,group;
 const originalPictures=new Map();
 // Invalidate old geometry-only and simplified-wheel thumbnails without
 // invalidating the user's project or notes when the render changes.
 const renderId=c=>'studio3/'+(c.renderKey||c.detailKey||c.previewKey);
 function db(){
   if(!opening)opening=new Promise((resolve,reject)=>{
     const req=indexedDB.open('oasis-garage',1);
     req.onupgradeneeded=()=>req.result.createObjectStore('cars');
     req.onerror=()=>reject(req.error);
     req.onsuccess=()=>resolve(req.result);
   });
   return opening;
 }
 async function store(key,value){
   const connection=await db();
   return new Promise((resolve,reject)=>{
     const write=value!==undefined,tx=connection.transaction('cars',write?'readwrite':'readonly'),s=tx.objectStore('cars');
     const request=!write?s.get(key):value===null?s.delete(key):s.put(value,key);
     tx.oncomplete=()=>resolve(request.result);tx.onabort=()=>reject(tx.error);
   });
 }
 const identity=(scope,id)=>{
   if(!scope||!id)throw Error(t('车库标识不可用，请刷新车库。','Garage identity unavailable. Refresh the garage.'));
   return scope+'/'+id;
 };
 const key=c=>identity(group?.scope,c.id);
 function item(id){
   const c=group?.cars.find(c=>c.id===id);
   if(!c)throw Error(t('请刷新车库。','Refresh the garage.'));
   return c;
 }
 async function saved({id,scope,previewKey},copy){
   const k=identity(scope,id);
   if(!previewKey)throw Error('Missing preview identity');
   const picture=copy?.preview;
   const tx=(await db()).transaction('cars','readwrite'),s=tx.objectStore('cars');
   if(copy)s.put({file:copy.file,settings:copy.settings,previewKey},k+'/project');else s.delete(k+'/project');
   s.put({previewKey,editable:!!copy,picture:picture||null},k+'/index');
   return new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});
 }
 async function record(c){
   const project=await store(key(c)+'/project');
   if(project&&c.previewKey&&project.previewKey===c.previewKey)return project;
 }
 // Only keep one off-screen renderer, and release it on leaving the garage.
 function mount(data,originals=[],profileId='',packages=[]){
   group=data;
   const queue=[...(data?.cars||[]),...packages.filter(c=>c.previewKey&&c.modelKey).map(c=>({...c,compatible:true})),
     ...originals.map(item=>({id:item.key,original:true}))];
   const articles=[...document.querySelectorAll('#desk .dw-grid>.dw-entry')];
   let live=true,renderer,canvas;
   const alive=()=>live&&D.page==='garage';
   const close=()=>{renderer?.dispose();canvas?.remove();renderer=canvas=null};
   D.onLeave=()=>{live=false;close()};
   function image(node,picture){
     if(!picture?.startsWith('data:image/png;base64,'))return false;
     const img=new Image();img.alt=node.closest('article').querySelector('h2').textContent;img.src=picture;
     node.replaceChildren(img);node.title=t('车辆预览 · 车漆与光照以游戏为准','Vehicle preview · Paint and lighting may vary in game');return true;
   }
   async function load(c,card){
     const node=card.querySelector('.dw-portrait');
     try{
       let k,editable;
       if(c.original){
         k=identity(profileId,c.id);
         if(image(node,originalPictures.get(k)))return;
       }else if(c.compatible){
         k='compat/'+identity(profileId,c.id);
         const index=await store(k).catch(()=>null);
         if(!alive()||index?.renderId===renderId(c)&&image(node,index.picture))return;
       }else{
         if(!c.previewKey||!data.scope)throw Error();
         k=identity(data.scope,c.id)+'/index';
         const index=await store(k).catch(()=>null);
         if(!alive())return;
         const current=index?.previewKey===c.previewKey;
         editable=current&&index.editable;
         card.querySelector('.dw-copy').disabled=!editable;
         card.querySelector('.dw-saved-state').textContent=editable?t('本机有可编辑副本','Editable copy on this device'):t('编辑时请选择原模型或作品','Choose a model or project to edit');
         if(current&&index.renderId===renderId(c)&&image(node,index.picture))return;
         if(editable)image(node,index.picture);
       }
       if(V.ui.foreground?.active===false)await V.ui.foreground.wait();
       if(!alive())return;
       const bytes=c.original?await D.originalPreview(c.id,alive):c.compatible?await D.packageModel(c,alive):await D.independentModel(c,alive);
       if(!alive()||!bytes)return;
       const view=D.renderGarageModel?await D.renderGarageModel(bytes,c,alive):V.api.get('importer','zft').read(bytes,0);
       if(V.ui.foreground?.active===false)await V.ui.foreground.wait();
       if(!alive()||!view)return;
       if(!renderer){
         canvas=document.createElement('canvas');canvas.className='os-card-canvas';
         document.body.append(canvas);renderer=V.viewer.create(canvas);
       }
       renderer.load(view.model,'native');renderer.sync();
       if(view.tires)renderer.tires(view.tires);
       await renderer.whenTextured();
       if(V.ui.foreground?.active===false)await V.ui.foreground.wait();
       if(!alive())return;
       const picture=renderer.thumbnail();
       if(image(node,picture)){
         if(c.original)originalPictures.set(k,picture);
         else await store(k,{previewKey:c.previewKey,editable,picture,renderId:renderId(c)}).catch(()=>{});
       }
     }catch{
       if(alive()&&!c.compatible&&!node.querySelector('img'))node.innerHTML=icon('car',42)+'<small>'+t('暂无模型预览','Model preview unavailable')+'</small>';
     }
   }
   (async()=>{
     try{for(const c of queue){
       if(!alive())break;
       const key=c.original?'originalId':c.compatible?'packageId':'carId';
       const card=articles.find(a=>a.dataset[key]===c.id);
       if(card)await load(c,card);
     }}finally{close()}
   })().catch(()=>{});
 }
 function choose(id){
   const c=item(id);
   const sample=V.demo?.sample;
   const restart=sample?.id===id&&sample.available()?btn('sampleEdit',t('从原版样车重新制作','Start from the original sample')):'';
   pageView('history',c.displayName||id,`<div class="dw-card"><h2>选择可编辑文件</h2>
     <p>可以打开已保存的作品继续制作，或用原始模型重新制作。将沿用当前车型编号，只有重新入库才会更新已安装的车辆。</p>
     <div class="dw-controls">${btn('ownSource:'+id,'打开作品或模型','folder-open','primary')}${restart}${btn('garage','返回车库')}</div></div>`);
 }
 async function edit(c,file,settings){
   if(!file||settings&&(settings.format!=='vishva-settings/1'||settings.source!==await V.io.digest(await file.arrayBuffer())))
     throw Error(t('工程与源文件不匹配','Source file does not match this project'));
   if(await V.app.importSource(file,'addon',undefined,settings,c))D.close();
 }
 async function notes(id){
   const c=item(id),rows=await store(key(c)+'/notes')||[];
   pageView('history',c.displayName||id,`<div class="dw-columns"><section class="dw-card"><h2>试车与变更记录</h2>
     ${rows.length?rows.map(r=>'<article class="dw-record"><small>'+esc(r.time)+'</small><p translate="no">'+esc(r.note)+'</p></article>').join(''):'<p>还没有试车记录。</p>'}</section>
     <aside class="dw-card"><h2>添加试车记录</h2>
     <textarea id="dw-own-note" rows="6" maxlength="800" placeholder="例如，右侧车门关上后与车身有缝隙"></textarea>
     ${btn('ownRecord:'+id,'保存记录','file-text','primary wide')}
     ${btn('ownEdit:'+id,'编辑这辆车','box','wide')}</aside></div>`,btn('garage','返回车库','arrow-left'));
 }
 Object.assign(actions,{
   ownNotes:notes,ownImport:choose,
   async ownEdit(id){
     const c=item(id),p=await record(c).catch(()=>null);
     if(!p)return choose(id);
     return edit(c,p.file,p.settings);
   },
   ownSource(id){
     const c=item(id);
     V.ui.pick('.oasis,.glb',async file=>{
       if(/\.glb$/i.test(file.name))return edit(c,file);
       return V.ui.oasisProjects.read(file,(source,settings,module)=>{
         if(module!=='vehicles')throw Error(t('请选择车辆作品。','Choose a vehicle project.'));
         if(settings.values.id!==id&&!confirm(t('作品的车型编号不同，继续编辑时使用当前车辆编号吗？','Different project ID. Use the current vehicle ID for editing?')))return;
         return edit(c,source,settings);
       });
     });
   },
   async ownSave(id){
     const p=await record(item(id));
     if(!p)return choose(id);
     V.ui.oasisProjects.save(p.file,await p.file.arrayBuffer(),p.settings);
   },
   async ownRecord(id){
     const note=$('#dw-own-note').value.trim();
     if(!note)throw Error(t('请先填写试车结果。','Enter your test notes first.'));
     const k=key(item(id))+'/notes',rows=await store(k)||[];
     rows.unshift({time:new Date().toLocaleString(),note:note.slice(0,800)});
     await store(k,rows);return notes(id);
   }
 });
 D.cards={mount,saved};
})();
