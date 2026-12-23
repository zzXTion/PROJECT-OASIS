// The native host owns detection and the list of supported actions.
// Only component keys or the confirmed profile id cross the bridge.
(() => {
 'use strict';
 const V=globalThis.VW,D=V.desktop,{esc,icon,toast}=V.ui;
 if(!D.available)return;
 const states={
   ready:['circle-check','已就绪'],missing:['triangle-alert','未检测到'],
   update:['arrow-right','可更新'],blocked:['info','待配置'],optional:['info','可选']
 };
 const methods={link:'profile.setupLink',download:'profile.setupDownload',install:'profile.setupInstall'};
 let panel,profile,error='',expanded=false,revision=0,pending;
 const menuItem=x=>x.key==='hook'||x.key==='menu';
 const needs=x=>['missing','blocked','update'].includes(x.status);
 const button=(op,text,glyph='',key='',extra='')=>
   `<button type="button" data-setup="${op}" data-key="${esc(key)}" ${extra}>${glyph?icon(glyph,15):''}${esc(text)}</button>`;
 function row(x,install){
   const [glyph,label]=states[x.status]||['info','未确认'];
   const version=({game:profile.gameVersion,runner:profile.launcherVersion,vise:profile.viseVersion})[x.key];
   const status=version&&(x.status==='ready'||x.key==='runner')?version:label;
   const path=x.key==='game'?profile.game:x.key==='runner'?profile.hostPath||(!D.directVise(profile)&&profile.runner)||'':x.key==='vise'&&D.directVise(profile)?profile.runner:'';
   const controls=[];
   if(install===x)controls.push(button('install',x.actionText||'安装 F4 菜单','package',x.key));
   // The bundled installer already supplies ViceHook. The separate upstream
   // package is available under details, but is unnecessary for F4.
   if(!D.directVise(profile)&&x.key!=='runner'&&(expanded||x.status!=='ready'&&!(x.key==='hook'&&install))){
     if(x.download)controls.push(button('download',x.cached?'打开下载目录':'下载',x.cached?'folder-open':'download',x.key));
     if(x.link)controls.push(button('link','官网','link-2',x.key));
   }
   const note=x.key==='runner'&&(profile.launcherIssue||profile.launcherNote);
   const info=[x.detail,note&&!x.detail?.includes(note)?note:'',path&&!x.detail?.includes(path)?path:''].filter(Boolean);
   return `<li class="setup-row ${esc(x.status)}">
     <div class="setup-name">${icon(glyph,16)}<span>${esc(x.key==='runner'?D.launcherName(profile):x.label)}</span></div>
     <span class="setup-state">${esc(status)}</span>
     ${expanded?`<p>${info.map(v=>v===path?'<span translate="no">'+esc(v)+'</span>':esc(v)).join('<br>')}</p>`:''}
     ${controls.length?`<div class="setup-actions">${controls.join('')}</div>`:''}
   </li>`;
 }
 function render(){
   if(!panel?.isConnected)return;
   const {items=[],busy}=profile?.setup||{};
   const count=items.filter(needs).length;
   const message=error||(!items.length?'正在检查本机…':count?count+' 项待处理':'已就绪');
   const requireMenu=items.some(x=>menuItem(x)&&needs(x));
   const target=items.find(x=>x.key==='menu'&&x.install)||items.find(x=>x.key==='hook'&&x.install);
   const confirmed=profile?.saved&&profile.isolated&&!profile.locked&&profile.id&&D.launcherPaired(profile);
   const install=confirmed&&!busy?target:null;
   const configure=profile&&!profile.saved;
   const prepare=D.canPrepareTrial(profile);
   const direct=D.directVise(profile);
   const prompt=direct?profile.streamIssue||profile.directIssue||(D.viseReady(profile)?
     '已选择 VISE 目录。安装后按原方式重启游戏，确认车辆是否加载。':'请检查游戏和 VISE 目录。'):
     D.canBootstrap(profile)?D.bootstrapNote:
     prepare?'先选择继承原存档或从新游戏开始，再准备独立车库。':
     items.some(x=>x.key==='runner'&&needs(x))?'打开「一键配置」，自动识别启动器和 VISE。也可以手动选择 VISE 目录。':
     configure?'打开「一键配置」，确认本机游戏和启动器目录。':
     requireMenu&&busy?'请先退出游戏和启动器，再重新检测。':
     requireMenu&&!confirmed?'打开「一键配置」，选择或创建独立试车配置并安装 F4 菜单。':
     install?'工坊已内置 F4 菜单和 ViceHook，可一起离线安装。':'';
   panel.classList.toggle('expanded',expanded);
   panel.classList.toggle('setup-first',!!configure);
   panel.classList.toggle('setup-extra',items.length>6);
   panel.classList.toggle('vise-direct',direct);
   panel.innerHTML=`<div class="setup-heading">
     <h2 id="setup-title">游戏环境</h2>
     <span role="status" class="setup-summary ${count||error?'attention':''}">${esc(message)}</span>
     <div class="setup-actions">
       ${direct?button('quick','一键配置','settings-2')+button('settings','VISE 配置','settings-2'):
         button(prepare?'fresh':'quick','一键配置','settings-2')+button('vise','使用已有 VISE','folder-open')+button('settings','启动配置','settings-2')}
       ${button('refresh','重新检测','refresh-cw')}
       ${items.length?button('details',expanded?'收起详情':'查看详情','chevron-down','','aria-expanded="'+expanded+'" aria-controls="setup-items"'):''}
     </div>
   </div>
   ${items.length?`<ul id="setup-items">${items.map(x=>row(x,install)).join('')}</ul>`:''}
   ${prompt?`<p class="setup-hint">${esc(prompt)}</p>`:''}`;
 }
 function fail(e){
   revision++;profile=null;error=e?.message||'无法读取本机配置，请重新检测。';render();
 }
 function update(p){
   if(!Array.isArray(p?.setup?.items)||!p.setup.items.length)return fail();
   revision++;profile=p;error='';render();
 }
 function refresh(){
   if(pending)return pending;
   const current=revision;
   pending=D.call('profile.current').then(p=>{
     if(current===revision){
       update(p);
       return D.refresh(true);
     }
   }).catch(e=>{
     if(current===revision)fail(e);
   }).finally(()=>{pending=null});
   return pending;
 }
 function click(e){
   const b=e.target.closest('button[data-setup]');
   if(!b||b.disabled)return;
   const {setup:op,key}=b.dataset;
   if(op==='settings')return D.open('settings');
   if(op==='vise')return D.open('chooseVise');
   if(op==='quick'||op==='fresh')return D.open('quickSetup');
   if(op==='details'){
     expanded=!expanded;render();
     panel.querySelector('[data-setup="details"]')?.focus({preventScroll:true});
     return;
   }
   if(op==='refresh')return D.work(refresh,'正在检查本机…');
   const item=profile?.setup.items.find(x=>x.key===key),method=methods[op];
   if(D.directVise(profile)||key==='runner'||!method||!item?.[op])return;
   const id=profile.id;
   if(op==='install'){
     if(!menuItem(item)||!profile.saved||!profile.isolated||profile.locked||!id||profile.setup.busy||!D.launcherPaired(profile))return;
     if(!confirm('在当前独立试车配置中安装或更新 F4 工坊菜单和 ViceHook？\n\n'+
       profile.runner+'\n\n这些插件会随游戏加载。工坊会备份旧版，保留现有 INI 设置。'))return;
   }
   const progress=op==='download'?(item.cached?'正在核验下载文件…':'正在下载并核验文件…'):
     op==='install'?'正在安装 F4 工坊菜单…':'正在打开官网…';
   return D.work(async()=>{
     const result=await D.call(method,op==='install'?{id}:{key});
     if(result?.message)toast(result.message);
     await refresh();
   },progress);
 }
 function mount(parent){
   panel=document.createElement('section');
   panel.className='setup-home';panel.setAttribute('aria-labelledby','setup-title');
   panel.addEventListener('click',click);
   parent.append(panel);render();
 }
 D.setup={mount,update,refresh,fail,get profile(){return profile}};
})();
