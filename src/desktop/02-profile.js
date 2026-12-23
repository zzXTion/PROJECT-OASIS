(() => {
 'use strict';
 const V=globalThis.VW,D=V.desktop,{esc,$,icon,toast}=V.ui;
 if(!D.available)return;
 const {btn,tag,actions,pageView,call}=D;
 D.canSaveGameOnly=p=>!!(p?.id&&p.compatible&&!D.directVise(p)&&!D.launcherPaired(p));
 const line=(ok,name,value,op)=>`<div class="dw-row">
   <span class="dw-check ${ok?'yes':''}">${icon(ok?'circle-check':'info',20)}</span>
   <div><strong>${esc(name)}</strong><p${op&&value?' translate="no"':''}>${esc(value||'尚未找到')}</p></div>
   ${op?btn(op,'更改','folder-open','soft'):''}</div>`;
 async function settings(action='detect',args={},linked=null){
   const p=linked?D.selected:await call('profile.'+action,args);
   if(!p)return;
   if(p.requiresSelection)return D.reviewSetup(p);
   if(D.directVise(p))return D.viseSettings(p);
   const ok=p.hasGame&&D.launcherPaired(p);
   const launcherInfo=ok?p.launcherNote:p.launcherIssue;
   const cards=(p.choices||[]).map(c=>`<option value="${esc(c.id)}" ${c.id===p.id?'selected':''}>${esc(c.label+(c.directVise?'':(c.locked?' · 受保护':'')+' · '+(c.saveTime||'未找到存档')))}</option>`).join('');
   const trial=await D.trial.choices(p,linked);
   const initial=!p.saved;
   pageView('settings',initial?'欢迎使用 PROJECT OASIS':'游戏与启动设置',`
   <p class="dw-intro">${initial?'打开「一键配置」，自动识别启动器和 VISE。也可以手动选择 VISE 目录。':'切换启动配置后，工坊会加载对应的车库和游戏资源。'}</p>
   <div class="dw-columns"><div class="dw-card">
     <div class="dw-between"><h2>本机环境</h2><div>${btn('quickSelected','一键配置','settings-2','emphasis')}${btn('detect','重新检测','scan-line','muted')}</div></div>
     ${cards?`<label class="dw-label">选择启动配置<select id="dw-profile">${(p.choices||[]).some(c=>c.id===p.id)?'':'<option>手动选择</option>'}${cards}</select></label>`:''}
     ${line(p.hasGame,'GTA6'+(p.game&&D.gameSource(p)?' · '+D.gameSource(p):''),p.game,'chooseGame')}
     ${btn('chooseVise','使用已有 VISE','folder-open','wide emphasis')}
     ${line(ok,D.launcherLabel(p),p.hostPath||p.runner,'chooseRunner')}
     ${launcherInfo&&!p.warning?.includes(launcherInfo)?'<p class="dw-warn">'+esc(launcherInfo)+'</p>':''}
     ${line(p.hasVise&&!p.streamIssue,'VISE 车辆加载组件',p.streamIssue||(p.hasVise?p.viseVersion:'请在启动器内检查 VISE 和流式加载组件'))}
     ${line(p.compatible,'游戏版本 '+(p.gameVersion||p.version||''),p.compatible?'版本与三份游戏资源匹配，制作时将自动读取':'需要 1.0.2.1 及对应的游戏文件')}
     ${line(p.hasSave,'本地存档',p.hasSave?'最近写入 '+p.saveTime:'未检测到存档。首次游戏可能尚未保存。')}
     ${p.preferences?`<div class="dw-row"><div><strong>沿用个人设置</strong><p>${esc(p.preferences.message)}</p></div>
        ${p.preferences.canMerge?btn('mergePreferences','补齐原设置','settings-2','soft'):''}</div>`:''}
     ${ok?D.vicePanel(p.vice,p.id):''}
     ${p.warning?`<p class="dw-warn">${esc(p.warning)}</p>`:''}
     <div class="dw-controls">${D.canSaveGameOnly(p)?btn('gameOnly','仅保存游戏目录','folder-open','soft'):
       btn('save',p.locked?'仅用于制作':p.canIsolate?'只保存原启动配置':initial?'开始使用':'保存启动配置','arrow-right',p.locked||p.canIsolate?'soft':'primary',!p.hasGame||!!p.runner&&!ok)}
       ${btn('close',initial?'先试用编辑器':'取消','','muted')}</div></div>
     <aside>
       <div class="dw-card" id="dw-trial">${trial.html}</div>
       <div class="dw-card"><h2>快速访问</h2>
       <p>车库快捷方式会打开已选启动器，请在其中开始游戏。${p.canOriginal?'另建的「GTA6 - 原有配置」会打开原启动器并保留原有 MOD。':''}</p>
       ${btn('shortcut',p.shortcut?'更新车库快捷方式':'创建车库快捷方式','arrow-right','wide',!p.saved||!ok||p.locked)}
       ${p.locked?'<p>此配置有独立校验。请先创建工坊试车环境，再设置快捷方式。</p>':''}
       <p>双击 .viCAR 文件先查看车辆信息，确认后才安装。</p>
       ${btn('associate',p.associated?'已注册车辆包入口':'关联 .viCAR 文件','package','wide',p.associated)}
       </div>
     </aside></div>`,tag(p.running?'游戏运行中':p.hasGame?'本机读取':'等待配置'));
   D.selected=p;
   D.trialChoice=trial.t;
   D.trial.bind(p,trial.t);
 }
 async function commit(isolate,gameOnly=null,viseOnly=false,openHost=false){
   const target=D.selected;
   const linking=isolate&&D.trialChoice?.link;
   const menu=!viseOnly&&!gameOnly&&!isolate&&D.viseMenu(D.selected)?$('#dw-vise-auto'):null;
   const selection=gameOnly?{id:gameOnly.id,gameOnly:'yes'}:{id:D.selected?.id};
   if(viseOnly)selection.viseOnly='yes';
   if(menu)selection.autoMenu=menu.checked?'yes':'no';
   const p=isolate?await D.trial.applyTrial(D.selected,D.trialChoice):
     await call('profile.save',selection);
   if(!p)return;
   D.setup?.update(p);
   await D.refresh();
   const c=V.app.current();
   if(c){D.attachResources(c);c.draw()}
   toast(D.directVise(p)?'已保存 VISE 目录':isolate?'试车配置已就绪 · '+(p.saveTime?'存档 '+p.saveTime:'从新游戏开始'):p.locked?'可以开始制作。安装前请在设置中选择独立试车配置。':'已保存游戏位置');
   // A game-only selection provides editor assets. Never resume a pending
   // installation until the host has confirmed a usable destination.
   if(gameOnly||!D.garageReady(p))return D.close();
   if(linking)return settings('current');
   if(openHost){
     if(!D.hostSupported(p)||!p.hostPath||p.hostPath!==target.hostPath||p.runner!==target.runner)throw Error('启动器或车辆目录已改变，请重新确认。');
     return D.openHost(p);
   }
   if(D.importPending())return D.resumeImport();
   if(D.directVise(p)){D.pending=null;return D.garage()}
   await D.resume();
 }
 D.importPending=()=>!!(D.waitingFile||D.returnCandidate||D.pending==='package');
 D.resumeImport=()=>{
   if(D.waitingFile){const {file,context}=D.waitingFile;D.waitingFile=null;return D.send(file,context)}
   if(D.returnCandidate){const {context}=D.returnCandidate;D.returnCandidate=null;return D.inspect(context)}
   return D.resume();
 };
 async function extra(name){
   if(!confirm(name==='associate'?'为当前 Windows 用户注册工坊以打开 .viCAR 车辆包？':D.selected?.canOriginal?'在桌面创建「GTA6 - 我的车库」和「GTA6 - 原有配置」两个入口？':'为已保存的配置创建「GTA6 - 我的车库」桌面快捷方式？'))return;
   const r=await call('profile.'+name);
   await settings('current');toast(r.message);
 }
 D.saveGameOnly=p=>D.canSaveGameOnly(p)?commit(false,p):undefined;
 D.canPrepareTrial=p=>!!(p?.setup?.fresh&&p.canIsolate&&p.id&&(D.launcherPaired(p)||D.canBootstrap(p)));
 D.prepareTrial=async p=>{
   if(D.canPrepareTrial(p))return settings('current');
 };
 actions.trialSource=async()=>{
   const linked=await call('profile.chooseRunner',{forTrial:D.selected.id});
   if(linked)return settings('current',{},linked);
 };
 D.settings=settings;
 actions.mergePreferences=async()=>{
   const p=D.selected;
   if(!p?.preferences?.canMerge||!confirm(p.preferences.message+'\n\n将先备份当前设置。不会更换存档、缓存或车库。继续吗？'))return;
   const result=await call('profile.mergePreferences',{id:p.id});
   await settings('current');
   toast(result.message);
 };
 Object.assign(actions,{settings:()=>settings(),detect:()=>settings(),chooseGame:()=>settings('chooseGame'),chooseRunner:()=>settings('chooseRunner'),
   chooseVise:()=>settings('chooseVise'),
   viseSave:()=>D.viseReady(D.selected)&&commit(false),
   viseSaveOpen:()=>D.page==='quick'&&D.viseReady(D.selected)&&D.selected.hostPath&&commit(false,null,false,true),
   viseOnly:()=>D.directVise(D.selected)&&D.selected.id&&D.selected.hasVise&&D.selected.game&&!D.selected.streamIssue&&commit(false,null,true),
   viseRetry:()=>D.directVise(D.selected)&&D.selected.id&&settings('detect',{id:D.selected.id}),
   save:()=>commit(false),gameOnly:()=>D.saveGameOnly(D.selected),isolate:()=>commit(true),shortcut:()=>extra('shortcuts'),associate:()=>extra('associate')});
})();
