// The bundled sample is a local starting point. It is never part of the
// installation receipt, shared tables or enabled vehicle list.
(()=>{
 'use strict';
 const V=globalThis.VW,D=V.desktop;
 if(!D.available)return;
 const {esc,icon}=V.ui,{actions,btn,tag}=D,t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
 const preferences=new Map();
 let current;
 function hidden(key){
   if(preferences.has(key))return preferences.get(key);
   try{return localStorage.getItem(key)==='1'}catch{return false}
 }
 function remember(hide){
   if(!current)return;
   const {key}=current;
   preferences.set(key,hide);
   try{
     if(hide)localStorage.setItem(key,'1');
     else localStorage.removeItem(key);
   }catch{/* Private sessions may only keep the preference in memory. */}
 }
 function block(cfg,list,group){
   const direct=D.directVise(cfg);
   if(direct&&!D.viseAddons(cfg))return cfg.directIssue||cfg.streamIssue||'请检查游戏和 VISE 目录。';
   if(direct&&cfg.directTextures===false)return '带贴图的车包需要 plugins 目录中的 vise-textures.asi。';
   if(cfg.running||(direct?cfg.setup?.busy:cfg.launcherOpen)||list?.running)
     return direct?'请先退出游戏，再刷新车库。':t('请先退出游戏和启动器，再刷新车库。','Close the game and launcher, then refresh the garage.');
   if(!cfg.id||!cfg.saved||!direct&&!cfg.isolated||!cfg.ready||cfg.locked||!list?.viseReady||!group||
      cfg.hasLevels===false||cfg.hasPacks===false||cfg.hasHandling===false)
     return t('请在设置中确认独立车库和游戏配置。','Check the independent garage and game profile in Settings.');
   // No group means there is nothing to manage yet. In that case the host
   // returns canChange=false even when adding the first car is allowed.
   if(group.cars.length>=32)return t('车库已有 32 辆独立车。','The garage already has 32 independent cars.');
   if(group.cars.length&&!group.canChange||list.items.some(c=>c.status==='changed'))
     return t('暂时无法更改车辆，请检查当前配置并刷新车库。','Vehicle changes are unavailable. Check the current profile and refresh the garage.');
   return '';
 }
 function view(cfg,cars,list,group){
   const sample=V.demo?.sample;
   if(!sample){current=null;return {}}
   const key='oasis.garage.sample/'+(cfg.id||'local')+'/'+sample.id;
   const installed=cars.some(c=>(c.id||c.key)===sample.id);
   current={key,id:sample.id,installed,profile:cfg.id,scope:group?.scope,receipt:group?.receipt,enabled:group?.enabled};
   if(installed)return {};
   if(hidden(key))return {restore:btn('sampleRestore',t('恢复样车','Restore sample'),'undo-2','soft')};
   const ready=sample.available();
   const built=ready&&sample.installable?.()&&typeof D.installIndependent==='function';
   const reason=built?block(cfg,list,group):'';
   current.canAdd=built&&!reason;
   const note=built?reason||t('启用后加入独立车库，并在本机保留可编辑副本。','Enabling adds the car to your garage and saves an editable copy.'):
     ready?t('编辑完成后，选「生成并加入车库」即可启用。','In the editor, select “Build and add to garage” to enable it.'):
     t('选择这辆样车的 GLB 文件，开始制作。','Choose the GLB for this sample to start editing.');
   const label=ready?t('编辑样车','Edit sample'):t('选择样车文件','Choose sample GLB');
   const html='<article class="dw-card dw-entry dw-sample-entry" data-sample-id="'+esc(sample.id)+'">'+
     '<div class="dw-image"><div class="dw-sample-picture">'+icon('car',42)+'</div>'+tag(t('未启用','Not enabled'))+'</div>'+
     '<h2 translate="no">'+esc(sample.name)+'</h2><p>'+t('新增样车','Add-on sample')+
     ' · <span translate="no">'+esc(sample.author||'Ddiaz Design')+'</span></p><p>'+esc(note)+'</p>'+
     '<div class="dw-controls">'+(built?btn('sampleEnable',t('启用','Enable'),'','dw-car-toggle',!!reason):'')+
     btn('sampleEdit',label,'',built?'':'dw-car-toggle')+btn('sampleRemove',t('移除','Remove'))+'</div></article>';
   async function mount(){
     const node=document.querySelector('#desk .dw-sample-picture');
     if(!node||!ready)return;
     try{
       const picture=await sample.thumbnail();
       if(!node.isConnected||!picture||!(/^(?:data:image\/(?:png|jpeg|webp);base64,|blob:)/i.test(picture)))return;
       const img=new Image();img.alt=sample.name;img.src=picture;
       await img.decode();
       if(node.isConnected)node.replaceChildren(img);
     }catch{/* A missing preview must not block editing the local model. */}
   }
   return {html,mount};
 }
 function edit(){
   const sample=V.demo?.sample;
   if(!sample)return;
   const ready=()=>D.close();
   return sample.available()?sample.open(ready):sample.choose(ready);
 }
 async function enable(){
   const sample=V.demo?.sample,card=current;
   if(!card?.canAdd||card.installed||card.id!==sample?.id||!sample.installable())return;
   const stale=()=>Error(t('车辆已变更，请核对当前车库。','Vehicle changed. Check the current garage.'));
   const check=async()=>{
     const cfg=await D.call('profile.current');
     if(card!==current||cfg.id!==card.profile||!cfg.saved)throw stale();
     const list=await D.call('garage.list'),group=await D.call('garage.independent');
     const reason=block(cfg,list,group);
     if(reason)throw Error(reason);
     if(group.scope!==card.scope||group.receipt!==card.receipt||group.enabled!==card.enabled||
        [...list.items,...group.cars].some(c=>c.id===card.id))throw stale();
   };
   await check();
   const result=await sample.prebuilt(),file=sample.file(),settings=sample.recipe();
   if(result?.summary?.id!==card.id||result.summary.motion?.missing?.length!==0||
      settings?.values?.id!==card.id||settings.source!==await V.io.digest(await file.arrayBuffer()))throw stale();
   const progress=text=>{const label=V.ui.$('#busy span');if(label)label.textContent=V.i18n.text(text)};
   const receipt=await D.installIndependent(result,sample.name,progress,{firstSample:check});
   if(!receipt?.enabled||receipt.id!==card.id||receipt.updated)throw stale();
   let message=t('已加入车库并启用','Added to garage and enabled');
   try{
     const mid=result.summary.resources?.['models/'+card.id+'_mid.zft'];
     if(!receipt.previewKey||receipt.previewKey!==mid?.sha256||!receipt.scope||card.scope&&card.scope!==receipt.scope)throw stale();
     const preview=document.querySelector('#desk .dw-sample-picture img')?.src;
     await D.cards.saved(receipt,{file,settings,preview});
     message+=' · '+t('已在本机保留可编辑副本。','Editable copy saved on this device.');
   }catch{
     message+=' · '+t('未能更新本机副本，请另存作品。','Could not update the local copy. Save your project separately.');
   }
   await D.garage(sample.name+' · '+message);
 }
 Object.assign(actions,{
   sampleEdit:edit,sampleEnable:enable,
   sampleRemove(){
     if(!current||current.installed)return;
     remember(true);
     return D.garage();
   },
   sampleRestore(){
     if(!current||current.installed)return;
     remember(false);
     return D.garage();
   }
 });
 D.garageSample={view,removed(id){if(current?.installed&&current.id===id)remember(true)}};
})();
