(() => {
 'use strict';
 const V=globalThis.VW,D=V.desktop,{esc,icon,$,toast}=V.ui;
 if(!D.available)return;
 const t=(zh,en)=>V.i18n.locale==='en'?en:zh;
 // The native host checks both executables and the active launcher config.
 // Old hosts only knew the original 0.7.7 layout.
 D.directVise=p=>p?.directVise===true;
 // Only report the selected front end. VISE and the runner have their own versions.
 D.launcherName=p=>{
   const name=String(p?.hostName||String(p?.hostPath||'').split(/[\\/]/).pop()||'').replace(/\.exe$/i,'').trim();
   const known=/^larp[ -]?launcher$/i.test(name)?'LARP Launcher':
     /^vodka-launcher$/i.test(name)?'VODKA':/^americaslauncher$/i.test(name)?'AmericasLauncher':name;
   return known?V.i18n.keep(known):V.i18n.locale==='en'?'Launcher':'启动器';
 };
 D.launcherLabel=p=>[D.launcherName(p),(p?.hostName||p?.hostPath||p?.hasLauncher)&&p?.launcherVersion].filter(Boolean).join(' · ');
 D.launcherAction=(p,action='open')=>{
   const n=D.launcherName(p);
   if(V.i18n.locale==='en'){
     const label=n==='Launcher'?'launcher':n;
     return action==='opened'?n+' is open':(action==='save'?'Save and open ':action==='install'?'Install and open ':'Open ')+label;
   }
   return action==='opened'?n+'已打开':(action==='save'?'保存并打开':action==='install'?'安装并打开':'打开')+n;
 };
 D.launcherPaired=p=>!!(!D.directVise(p)&&p?.hasLauncher&&p.matched&&
   (p.launcherCompatible===true||(p.launcherCompatible===undefined&&p.launcherVersion==='0.7.7')));
 // Only a native trial token may configure an unpaired source in a new copy.
 D.canBootstrap=p=>!!(p?.canBootstrap===true&&!D.directVise(p)&&p.canIsolate&&p.id&&p.hasLauncher&&
   !p.matched&&!p.isolated&&!p.locked&&p.hasGame&&p.compatible);
 D.bootstrapNote='已检测到启动器，尚未保存启动设置。工坊只在独立车库中配置，原启动器保持不变。';
 D.gameSource=p=>({configured:'来自启动器设置',saved:'工坊已保存的目录',nearby:'在启动器附近找到',detected:'在本机找到',manual:'手动选择'})[p.gameSource]||
   (p.inferredGame?'在本机找到':'');
 // Vehicle access is independent of the optional launcher chosen by the user.
 D.hostSupported=p=>D.directVise(p)&&Object.hasOwn(p,'hostPath');
 D.viseReady=p=>!!(D.directVise(p)&&p.id&&p.runner&&p.hasVise&&p.ready&&!p.locked&&!p.streamIssue);
 D.viseAddons=p=>!!(D.viseReady(p)&&p.hasGame&&p.compatible&&!p.directIssue);
 D.viseMenu=p=>!!(D.viseAddons(p)&&p.hasMenu&&p.menuPath);
 D.garageReady=p=>!!(p?.saved&&(D.viseReady(p)||D.launcherPaired(p)));
 const btn=(act,name,glyph='',cls='',disabled=false)=>`<button type="button" data-work="${esc(act)}" class="dw-button ${cls}" ${disabled?'disabled':''}>${glyph?icon(glyph):''}${esc(name)}</button>`;
 const tag=(label,cls='')=>`<span class="dw-tag ${cls}">${esc(label)}</span>`;
 let root,lock=false,focus,prev;
 function end(){
   D.onLeave?.();D.onLeave=null;
 }
 function close(){
   end();D.pending=null;D.waitingFile=null;D.returnCandidate=null;
   root.hidden=true;root.innerHTML='';$('#app').inert=false;
   if(prev?.isConnected)prev.focus();
 }
 function page(id,title,body,lead=''){
   end();
   if(root.hidden)prev=document.activeElement;
   D.page=id;
   root.hidden=false;$('#app').inert=true;
   if(id==='garage'&&D.nativeGlb)lead=btn('chooseGlb',t('打开 GLB','Open GLB'),'folder-open','soft')+lead;
   root.innerHTML=`<header class="dw-top"><div class="dw-brand">${V.shell.brand}</div>
     <nav>${['garage','community','settings'].map((x,i)=>btn(x,['我的车库','社区车辆','设置'][i],'',id===x?'active':'nav')).join('')}</nav>
     ${btn('close',V.app.editing()?'返回制作':'返回首页','arrow-left','back')}</header>
     <section class="dw-body ${id}"><div class="dw-head"><h1 tabindex="-1"${id==='history'?' translate="no"':''}>${esc(title)}</h1>${lead}</div>
     <div role="alert" id="dw-alert" hidden></div>${body}</section>`;
   focus=root.querySelector('h1');focus.focus();root.scrollTop=0;
 }
 function fail(e){
   const box=$('#dw-alert');
   if(!root.hidden&&box){box.hidden=false;box.textContent=e.message||String(e);root.scrollTop=0}
   else toast(e.message||String(e),true);
 }
 async function work(fn,label='请稍候…'){
   if(lock)return;
   lock=true;
   const b=$('#busy');const owns=b.hidden;
   if(owns){b.hidden=false;$('#busy span').textContent=label}
   try{await new Promise(r=>setTimeout(r,20));return await fn()}
   catch(e){fail(e)}
   finally{if(owns)b.hidden=true;lock=false}
 }
 async function openVehicle(file,selection){
   if(file&&await V.app.openVehicle(file,selection))close();
 }
 const actions={close,async chooseGlb(){
   if(D.nativeGlb)return openVehicle(await D.chooseGlb());
 }};
 document.addEventListener('DOMContentLoaded',()=>{
   root=document.createElement('div');root.id='desk';root.hidden=true;
   document.body.append(root);
   root.addEventListener('click',e=>{
     const a=e.target.closest('[data-work]');if(!a||a.disabled||lock)return;
     const [op,id]=a.dataset.work.split(':');
     work(()=>actions[op]?.(id,a),a.textContent+'…');
   });
   root.addEventListener('change',e=>{
     if(e.target.id==='dw-profile')work(()=>D.settings('detect',{id:e.target.value}),'正在检查配置…');
   });
   window.addEventListener('keydown',e=>{
     if(!root.hidden){
       if(e.key==='Escape'&&!lock){e.preventDefault();close()}
       if(e.ctrlKey||e.metaKey)e.stopImmediatePropagation();
     }
   },true);
   window.addEventListener('drop',e=>{
     if(root.hidden)return;
     e.preventDefault();e.stopImmediatePropagation();document.body.classList.remove('drag');
     if(lock||!$('#busy').hidden||$('dialog[open]'))return;
     const files=e.dataTransfer.files,f=files.length===1&&files[0];
     if(f&&/\.glb$/i.test(f.name))return work(()=>openVehicle(f),t('正在打开 GLB 模型…','Opening a GLB model…'));
     if(f&&/\.(vicar|zip)$/i.test(f.name))return D.import(f);
     const drop=V.discovery?.snapshot(e.dataTransfer);
     if(drop&&(drop.directory||drop.files.filter(item=>V.discovery.glb(item.name)).length===1&&
       drop.files.every(item=>/\.(glb|png|jpe?g|webp)$/i.test(item.name)))){
       return work(async()=>V.ui.chooseVehicle(drop.directory?await V.discovery.walk(drop.entries):drop.files,
         'addon',(file,route,again,selection)=>openVehicle(file,selection)),t('正在查找模型和贴图…','Looking for models and textures…'));
     }
     fail(Error(t('请拖入 GLB 和贴图、车辆文件夹，或一个 .viCAR、.zip 车辆包。','Drop a GLB with its textures, a vehicle folder or one .viCAR or .zip package.')));
   },true);
   work(async()=>{
     const {mode,updates,nativeGlb,elevated}=await D.call('app.start',{ready:!!$('#os-bulletin')});
     D.nativeGlb=nativeGlb===true;
     D.elevated=elevated===true;
     if(D.nativeGlb&&D.elevated){
       D.glbHint=t('管理员模式下请点「导入车辆」选择 GLB','In administrator mode, use Import vehicle for GLB files.');
       const hint=$('.os-copy small');
       if(hint&&$('.os-copy [data-do="import-vehicle"]'))hint.textContent=D.glbHint;
     }
     if(updates)V.ui.releases.start();
     let profile;
     try{profile=await D.call('profile.current');D.setup?.update(profile)}
     catch(e){D.setup?.fail(e);throw e}
     D.pending=mode;
     if(profile.hasGame)await D.refresh();
     if(!D.garageReady(profile)||!profile.hasGame&&!D.directVise(profile)){
       if(mode==='home')return;
       return mode==='package'&&D.actions.quickSetup?D.actions.quickSetup():D.settings('current');
     }
     await D.resume();
   },'正在确认本机配置…');
 });
 Object.assign(D,{btn,tag,actions,close,pageView:page,work,fail,open:id=>work(()=>actions[id]?.(),'正在读取…'),
   async resume(){
     if(D.pending==='package'){await D.call('transfer.pending');D.pending=null;return D.inspect()}
     if(D.pending==='garage'){D.pending=null;return D.launch()}
     if(D.pending==='open-garage'){D.pending=null;return D.garage()}
     D.pending=null;if(!root.hidden)close();
   }
 });
})();
