// The host supplies profile IDs and single-use trial tokens. Never send paths
// from the page to the installer or infer write permission from a file name.
(()=>{
 'use strict';
 const V=globalThis.VW,D=V.desktop;
 if(!D.available)return;
 const {esc,icon,$}=V.ui,{actions,btn,call,tag}=D;
 let offer,selection,opening=false;
 const item=(p,key)=>p.setup?.items?.find(x=>x.key===key);
 const busy=p=>p.running||p.launcherOpen||p.setup?.busy;
 const paired=D.launcherPaired;
 const noTarget=p=>p.quick&&!p.runner&&!p.hasLauncher;
 const supported=p=>p.hasGame&&p.compatible&&(paired(p)||D.canBootstrap(p));
 const writable=p=>paired(p)&&p.hasGame&&p.compatible&&p.saved&&p.isolated&&p.ready&&!p.locked&&!!p.id;
 // Older hosts listed D3D only when D3D12Core.dll was missing.
 const d3dReady=p=>p.hasD3D12??(item(p,'d3d')?item(p,'d3d').status==='ready':!!(p.hasLauncher&&p.runner&&item(p,'vise')));
 const components=p=>item(p,'vise')?.status==='ready'&&d3dReady(p);
 const canInstall=p=>writable(p)&&!busy(p)&&components(p)&&item(p,'menu')?.install===true;
 const complete=p=>writable(p)&&components(p)&&item(p,'menu')?.status==='ready'&&item(p,'hook')?.status==='ready';
 const change=(action)=>btn(action,'更改','folder-open','soft');
 const choice=(action,name)=>btn(action,name,'folder-open','primary wide');
 const path=s=>s?'<span translate="no">'+esc(s)+'</span>':'';
 const t=(zh,en)=>V.i18n.locale==='en'?en:zh;
 let copyOffer=null;
 const olderMenu=p=>p?.hostCopy&&p.saved&&p.hostSession&&p.hostMenuUpgrade;
 function trialTools(p){
   if(!p.hostTools)return !p.runner?btn('chooseRunner','选择启动器或运行程序目录','folder-open','wide soft'):'';
   return (olderMenu(p)?'<p>'+t('此副本仍用旧版 F4 菜单。新版只显示清单内的新增车辆，保留自定义名称。升级前请关闭游戏和启动器。','This copy has an older F4 menu. The update lists only registered add-ons and preserves custom names. Close the game and launcher before updating.')+'</p>'+
     btn('hostMenuUpgrade',t('升级此副本的 F4 菜单','Update F4 menu in this copy'),'refresh-cw','wide soft',busy(p)):'')+
     (p.hostMenuBackup?'<p>'+t('F4 菜单已升级。旧版备份位于 ','F4 menu updated. Previous version saved at ')+path(p.hostMenuBackup)+'</p>':'')+
     (p.hostCopy&&p.saved?btn('hostMerge',t('补齐副本的游戏设置','Fill missing game settings'),'settings-2','wide soft'):'')+
     btn('hostTrial',p.hostCopy?t('创建另一套独立车库','Create another garage'):t('创建独立车库','Create separate garage'),'folder-plus','wide soft',busy(p))+
     (busy(p)?'<p>'+t('创建副本前请先关闭游戏和启动器。','Close the game and launcher before creating a copy.')+'</p>':'');
 }
 function copyView(p,offer,previous={}){
   if(!offer)return;
   copyOffer={p,offer};
   const programs=offer.programs||[];
   const select=programs.length>1;
   const yes=b=>b?'checked':'';
   const opt=(key,title,checked)=>'<label class="qs-cache"><input type="checkbox" id="hc-'+key+'" '+yes(checked)+'>'+esc(title)+'</label>';
   const folder=(key,label,where)=>'<div class="dw-row"><div><strong>'+esc(label)+'</strong><p>'+ (path(where)||t('未识别','Not detected'))+'</p></div>'+change('hostSource:'+key)+'</div>';
   D.pageView('quick',t('创建独立车库','Create separate garage'),'<div class="dw-columns dw-vise"><section class="dw-card"><h2>'+esc(D.launcherName(p))+'</h2>'+
     '<p>'+t('运行程序','Runner')+'</p>'+
     (select?'<select id="hc-program"><option value="">'+t('请选择运行程序','Choose a runner')+'</option>'+
       programs.map((name,i)=>'<option translate="no" value="'+i+'">'+esc(name)+'</option>').join('')+'</select>':'<p>'+path(programs[0])+'</p>')+
     folder('data',t('数据与存档','Data and saves'),offer.data)+folder('cache',t('预热缓存','Shader cache'),offer.cache)+
     (offer.sourceSave?'<label class="dw-label">'+t('游戏存档','Game saves')+'<select id="hc-save"><option value="">'+t('请选择存档方式','Choose how to start')+'</option><option value="inherit">'+
       t('复制原进度','Copy existing progress')+' · '+esc(offer.sourceSave)+'</option><option value="fresh">'+t('从新游戏开始','Start a new game')+'</option></select></label>':
       '<p>'+t('未找到可复制的存档。副本数据目录将不含游戏进度。','No compatible save found. The new data folder will contain no saved progress.')+'</p>')+
     (offer.hasWarm?opt('warm',t('复制兼容的预热缓存，可能需要数 GB 空间','Copy compatible caches. This may take several GB.'),previous.warm):'')+
     '</section><aside class="dw-card qs-next"><h2>'+t('仅写入新副本','New copy only')+'</h2><p>'+
     t('复制所选运行程序，核验并补齐 VISE 0.9.0。缺少的组件会从上游下载。保留原配置、存档和模组。','Copy the selected runner and verify VISE 0.9.0. Missing components will be downloaded from upstream. Your original settings, saves and mods stay intact.')+'</p>'+
     opt('d3d',t('准备 Direct3D 12','Prepare Direct3D 12'),previous.d3d??offer.hasD3D)+
     opt('menu',t('安装工坊 F4 菜单和 ViceHook，需要支持原生模组','Install the workshop F4 menu and ViceHook. Requires native mod support.'),previous.menu??offer.hasMenu)+
     '<p>'+t('请在启动器中确认使用副本的运行程序、数据和缓存目录。启动器无法自动关联时，需要手动选择副本。','Confirm the copied runner, data and cache paths in your launcher. If automatic linking is unavailable, select the copy manually.')+'</p>'+
     btn('hostApply',t('创建并检查副本','Create and check copy'),'folder-plus','primary wide')+btn('hostBack','取消','','wide soft')+'</aside></div>');
   const check=()=>{$('[data-work="hostApply"]').disabled=!!((select&&!$('#hc-program').value)||(offer.sourceSave&&!$('#hc-save').value))};
   for(const id of ['#hc-program','#hc-save'])if($(id))$(id).onchange=check;
   check();
 }
 actions.hostTrial=async()=>{
   const p=D.selected;
   if(!p?.hostTools||!p.id||D.page!=='quick')return;
   copyView(p,await call('profile.hostTrial',{id:p.id}));
 };
 actions.hostSource=async kind=>{
   if(!copyOffer||!['data','cache'].includes(kind))return;
   const {p,offer}=copyOffer;
   const next=await call('profile.hostSource',{id:p.id,token:offer.token,kind});
   if(next)copyView(p,next,{d3d:$('#hc-d3d').checked,menu:$('#hc-menu').checked});
 };
 actions.hostBack=()=>copyOffer&&show(copyOffer.p);
 actions.hostApply=async()=>{
   if(!copyOffer||D.page!=='quick')return;
   const {p,offer}=copyOffer;
   const args={id:p.id,token:offer.token,program:$('#hc-program')?.value??'0',save:$('#hc-save')?.value??'fresh',
     warm:$('#hc-warm')?.checked?'inherit':'fresh',menu:$('#hc-menu').checked?'yes':'no',d3d:$('#hc-d3d').checked?'yes':'no'};
   if(!args.save||!args.program)return;
   $('#busy span').textContent=t('正在核验组件和创建副本…','Verifying components and preparing the copy…');
   try{await load('hostCopy',args)}catch(e){await show(p);throw e}
 };
 actions.hostMerge=async()=>{
   const p=D.selected;
   if(!p?.hostCopy||!p.saved||!confirm(t('仅补齐副本缺少的游戏设置，保留已有值。继续吗？','Fill in missing game settings in the copy and keep existing values?')))return;
   const result=await call('profile.hostMerge',{id:p.id});
   V.ui.toast(result.changed?t('已补齐副本设置','Missing settings copied'):t('没有缺少的设置','No missing settings'));
 };
 actions.hostMenuUpgrade=async()=>{
   const p=D.selected;
   if(D.page!=='quick'||!olderMenu(p)||busy(p)||!p.id)return;
   if(!confirm(t('仅升级下方独立副本的 F4 菜单？工坊将备份旧版，并保留菜单设置、车辆、存档和录音。','Update only the F4 menu in this copy? The old menu will be backed up. Settings, vehicles, saves and recordings will stay in place.')+'\n\n'+p.runner))return;
   const result=await call('profile.hostMenuUpgrade',{id:p.id,confirm:'yes'});
   if(D.selected!==p||D.page!=='quick')return;
   const auto=$('#dw-vise-auto')?.checked??p.autoMenu;
   D.viseSettings({...p,hostMenuUpgrade:false,hostMenuBackup:result.backup},auto,!!$('.qs-vise-menu [role="status"]'),opening);
 };
 function line(ok,label,detail,control=''){
   return `<div class="dw-row"><span class="dw-check ${ok?'yes':''}">${icon(ok?'circle-check':'info',18)}</span>
     <div><strong>${esc(label)}</strong><p>${detail}</p></div>${control}</div>`;
 }
 const evidence=p=>({running:'正在使用',log:'最近运行记录',saved:'已保存配置',layout:'目录匹配'})[p.evidence]||'';
 const origin=p=>[evidence(p),p.lastUsed].filter(Boolean).map(esc).join(' · ');
 function pickProfile(p,open){
   offer=null;D.selected=null;D.trialChoice=null;
   const choices=(p.choices||[]).filter(c=>c.id&&c.runner);
   selection={choices,open,p};
   D.pageView('quick','一键配置',`<div class="dw-columns dw-vise">
     <section class="dw-card qs-targets">
       <div class="dw-between"><h2>${open?'选择启动器':'选择启动器和车辆安装位置'}</h2>${btn('quickSetup','重新检测','refresh-cw','muted')}</div>
       ${choices.map((c,i)=>`<div class="dw-row"><div>
         <strong>${path(c.hostPath||c.hostName?D.launcherLabel(c):c.label)||'VISE'}</strong>
         ${c.locked?tag('受保护','amber'):c.directVise&&!c.ready?tag('待配置','amber'):''}
         ${origin(c)?'<p>'+origin(c)+'</p>':''}
         ${c.hostPath?'<p>启动器 · '+path(c.hostPath)+'</p>':''}
         <p>${c.directVise?'VISE':c.isolated?'独立车库':esc(D.launcherName(c))} · ${path(c.runner)}</p>
         ${c.game?'<p>GTA6 · '+path(c.game)+'</p>':''}
       </div>${btn('pickProfile:'+i,'选择','arrow-right','emphasis')}</div>`).join('')}
     </section>
     <aside class="dw-card qs-next"><h2>确认使用的配置</h2>
       <p>请核对启动器和 VISE 目录。选择后可以先检查，再保存。</p>
       ${open&&D.hostSupported(p)&&p.id?choice('pickHostFile','手动选择启动器'):
         choice('findLauncher','手动选择启动器')+btn('chooseVise','使用已有 VISE','folder-open','soft wide')+btn('chooseRunner','配置独立车库','folder-open','soft wide')}
       ${btn('close','取消','','muted wide')}
     </aside></div>`);
 }
 actions.pickProfile=index=>{
   const c=selection?.choices[index];
   if(D.page==='quick'&&c?.id)return load('detect',{id:c.id,quick:'yes'},selection.open);
 };
 actions.findLauncher=()=>{
   const p=selection?.p||offer?.p;
   if(D.page==='quick'&&p?.id)return load('chooseHost',{id:p.id,discover:'yes'});
 };
 // A VISE profile never requests a managed trial or component installation.
 D.viseSettings=(p,autoMenu=!p.saved&&!p.menuKnown||p.autoMenu,changed=false,open=false)=>{
   copyOffer=offer=selection=null;opening=open;
   D.selected=p;D.trialChoice=null;
   const ready=D.viseReady(p),saved=ready&&p.saved,game=p.hasGame&&p.compatible;
   const pending=D.importPending(),menu=D.viseAddons(p)&&p.hasMenu;
   const options=p.choices||[];
   const profiles=options.length>1?`<label class="dw-label">切换配置<select id="${p.quick?'qs-profile':'dw-profile'}">
     ${options.some(c=>c.id===p.id)?'':'<option value="">手动选择</option>'}
     ${options.map(c=>`<option value="${esc(c.id)}" ${c.id===p.id?'selected':''}>${esc([c.label,c.hostPath||c.runner].filter(Boolean).join(' · '))}</option>`).join('')}</select></label>`:'';
   const host=D.hostSupported(p);
   const hostLine=host?line(!!p.hostPath,p.hostPath?D.launcherLabel(p):'启动器 · 可选',
     (p.hostPath?path(p.hostPath):'未选择启动器，仍可安装车辆。')+
     (p.hostOpen?'<br>启动器已打开':''),
     `<div class="qs-host-tools">${p.hostPath?change('chooseHost')+btn('clearHost','取消关联','','muted'):btn('chooseHost','选择','folder-open','soft')}</div>`):'';
   const status=!ready?'待配置':D.viseAddons(p)?'可新增和替换':'仅替换原车';
   const next=p.game&&!game?'选择游戏目录':!ready?'检查 VISE 目录':open?'确认启动器':saved?'已保存 VISE 目录':'确认车辆安装位置';
   D.pageView('quick',p.quick||open?'一键配置':'使用已有 VISE',`<div class="dw-columns dw-vise">
     <section class="dw-card">
       <div class="dw-between"><h2>本机环境</h2><div>
         ${!p.quick?btn('quickSetup','一键配置','settings-2','emphasis'):''}
         ${btn(p.quick?'quickSetup':'viseRetry','重新检测','refresh-cw','muted')}
       </div></div>
     ${origin(p)?'<p class="qs-origin">'+origin(p)+'</p>':''}
     ${p.hostPath&&!/^vodka-launcher$/i.test(p.hostName||'')?'<p class="dw-warn">此启动器未经实机测试，请在游戏内确认车辆能否加载。</p>':''}
       ${profiles}
       ${line(game,'GTA6 · '+(p.gameVersion||'1.0.2.1'),p.game||p.gameSource==='conflict'||p.gameChoices?.length?gameLocation(p):'普通模型替换可跳过',change('chooseGame'))}
       ${gamePicker(p)}
       ${line(p.hasVise&&!p.streamIssue,'VISE · '+(p.viseVersion||'版本未确认'),path(p.runner)||'尚未找到',change('chooseVise'))}
       ${hostLine}
       ${line(ready,'替换原车',esc(p.streamIssue||(!ready?'待配置':'流式加载已开启')))}
       ${line(D.viseAddons(p),'独立新增',esc(p.directIssue||(!D.viseAddons(p)?'待配置':'可登记独立车辆')))}
       ${line(p.directTextures,'vise-textures · 可选',esc(item(p,'textures')?.detail||(p.directTextures?'已就绪':'未检测到')))}
       ${line(p.hasMenu,'VISE 菜单 · 可选',p.hasMenu?'已检测到菜单文件':'未检测到菜单文件，不影响安装车辆。')}
       ${p.warning&&!([p.streamIssue,p.directIssue].includes(p.warning))?'<p class="dw-warn">'+esc(p.warning)+'</p>':''}
     </section>
     <aside class="dw-card qs-next ${saved?'complete':''}">
       <h2>${next}</h2>
       ${p.hostCopy?'<p>'+t('独立车库。请核对下方运行目录对应的启动器、数据和缓存路径，确认后保存。','Separate garage. Confirm its runner, launcher, data and cache paths before saving.')+'</p>':''}
       ${!game?'<p>普通模型替换只需 VISE。独立新增和贴图需要完整的 1.0.2.1 游戏目录。</p>':''}
       ${!ready?'<p>选择包含 vise_core.dll 和 plugins/vise-vfs.asi 的 VISE 根目录。</p>':''}
       <p>保存后，车辆将安装到所选目录。工坊不会配置启动器、存档或缓存。</p>
       ${menu?`<div class="qs-vise-menu">
         <label class="qs-cache"><input type="checkbox" id="dw-vise-auto" aria-describedby="dw-vise-target" ${autoMenu?'checked':''} ${p.menuPath?'':'disabled'}>自动同步 VISE 菜单</label>
         <p id="dw-vise-target">保存配置及新增、启停或删除车辆时更新菜单。工坊会备份现有文件并保留其他条目。<br>${path(p.menuPath)||'尚未找到'}</p>
         <div class="qs-menu-tools">
           ${btn('chooseViseMenu','更改目录','folder-open','soft')}
           ${p.customMenu?btn('resetViseMenu',V.i18n.locale==='en'?'Restore default':'恢复默认','','muted'):''}
         </div>
         ${changed?'<p role="status">保存后更改菜单目录。</p>':''}
       </div>`:''}
       ${p.menuIssue?'<p class="dw-warn">'+esc(p.menuIssue)+'</p>':''}
       <p>${p.hostPath?'启动时沿用原有设置，请在启动器内手动开始游戏。':'安装后按原方式重启游戏，确认车辆是否加载。'}</p>
       ${/^AmericasLauncher$/i.test(p.hostName||'')?'<p>请在 AmericasLauncher 中选择上方 VISE 目录对应的运行程序。</p>':''}
       ${!ready?p.game&&!game?choice('chooseGame','选择游戏目录'):choice('chooseVise','选择 VISE 目录'):
         open&&!p.hostPath?choice('chooseHost','选择启动器'):
         open&&!p.running&&!p.hostOpen?btn('viseSaveOpen',D.launcherAction(p,'save'),'arrow-right','primary wide'):
         saved&&!pending&&!menu?btn('garage','我的车库','car','primary wide'):
           btn('viseSave',pending?'保存并继续导入':'保存并打开车库','arrow-right','primary wide')}
       ${p.game&&p.hasVise&&!p.streamIssue?btn('viseOnly','仅保存 VISE 目录','folder-open','wide soft'):''}
       ${trialTools(p)}
       ${btn('close','取消','','muted wide')}
     </aside>
   </div>`,tag(status,D.viseAddons(p)?'green':'amber'));
   if(p.quick||p.gameChoices?.length)bindProfiles(p.quick,open);
 };
 async function chooseHost(p,clear=false,open=false){
   if(!D.hostSupported(p)||!p.id)return;
   const auto=$('#dw-vise-auto')?.checked??p.autoMenu;
   const changed=!!$('.qs-vise-menu [role="status"]');
   const allowMatch=D.page==='quick'&&!clear&&!open&&!p.hostCopy;
   const next=await call(clear?'profile.clearHost':'profile.chooseHost',{id:p.id,...(allowMatch?{match:'yes'}:{})});
   if(!next)return;
   if(next.requiresSelection||next.runner!==p.runner||next.menuPath!==p.menuPath)return show(next,'',open&&!clear);
   if(D.directVise(next))D.viseSettings(next,auto,changed,open&&!clear);
 }
 actions.chooseHost=()=>D.page==='quick'&&chooseHost(D.selected,false,opening);
 actions.pickHostFile=()=>D.page==='quick'&&selection?.open&&chooseHost(selection.p,false,true);
 actions.clearHost=()=>D.page==='quick'&&chooseHost(D.selected,true);
 actions.chooseGarageHost=()=>D.page==='garage'&&chooseHost(D.setup?.profile);
 D.reviewHost=p=>show(p,'',true);
 D.reviewSetup=p=>show(p);
 async function menuFolder(reset){
   const p=D.selected,toggle=$('#dw-vise-auto');
   if(D.page!=='quick'||!toggle||!D.viseAddons(p)||!p.hasMenu||reset&&!p.customMenu)return;
   // The host owns the draft. Preserve consent until the user saves it.
   const selected=await call(reset?'profile.resetViseMenu':'profile.chooseViseMenu',{id:p.id});
   if(!selected||!D.directVise(selected))return;
   if(selected.menuPath===p.menuPath&&selected.customMenu===p.customMenu&&selected.id===p.id)return;
   D.viseSettings(selected,toggle.checked,true,opening);
   $('#dw-vise-target')?.scrollIntoView({block:'nearest'});
 }
 actions.chooseViseMenu=()=>menuFolder(false);
 actions.resetViseMenu=()=>menuFolder(true);
 function gameLocation(p){
   if(!p.game&&p.gameSource==='conflict')return '启动器中的游戏路径无效或不一致，请手动选择游戏目录。';
   if(!p.game)return p.gameChoices?.length?'请从已检测到的游戏目录中选择':'尚未找到';
   const source=D.gameSource(p);
   return path(p.game)+(source?'<br>'+esc(source):'');
 }
 function gamePicker(p){
   const games=(p.gameChoices||[]).filter(c=>c.id&&c.game);
   return games.length?`<label class="dw-label">本机游戏目录<select id="qs-game"><option value="">请选择游戏目录</option>
     ${games.map(c=>`<option value="${esc(c.id)}" translate="no">${esc(c.game)}</option>`).join('')}</select></label>`:'';
 }
 function launcherLocation(p){
   const note=p.launcherIssue||(paired(p)?p.launcherNote:p.hasLauncher&&p.hasGame&&!p.matched?'启动器尚未关联此游戏目录。':'');
   return (path(p.runner)||'尚未找到')+(note?'<br>'+esc(note):'');
 }
 function componentRows(p,t){
   const vise=item(p,'vise'),d3d=item(p,'d3d');
   const loaded=vise?.status==='ready',graphics=d3dReady(p);
   return line(loaded,'VISE'+(p.viseVersion?' · '+p.viseVersion:''),
     loaded?'已就绪':t?.packages?'将自动补齐':esc(p.streamIssue||vise?.detail||'待配置'))+
     line(graphics,'Direct3D 12',graphics&&t?.needD3D===true?'已检测到本机文件，独立车库将另行下载兼容版本。':
       graphics?'已就绪':t?.packages&&t.needD3D!==false?'将自动补齐':esc(d3d?.detail||'待配置'));
 }
 const askSave=t=>!!(t&&!t.trialSave&&(t.hasSave||t.garageSave||t.garageSkipped));
 function panel(p,t){
   const menu=item(p,'menu');
   if(noTarget(p))return ['未自动识别 VISE',
     '<p>选择常用的启动器程序，自动查找对应的 VISE 和游戏目录。</p>'+
     choice('findLauncher','手动选择启动器')+
     '<p>选择包含 vise_core.dll 和 plugins/vise-vfs.asi 的 VISE 根目录。</p>'+
     btn('chooseVise','选择 VISE 目录','folder-open','soft wide')+
     '<p>创建独立车库前，请先选择启动器或 VISE 目录。</p>'+
     btn('quickRunner','配置独立车库','folder-open','soft wide')+
     (D.canSaveGameOnly(p)?btn('quickGameOnly','仅保存游戏目录','folder-open','soft wide'):'')];
   if(!p.hasGame||!p.compatible){
     const games=gamePicker(p);
     return ['选择游戏目录',
       (p.hasLauncher?'<p>已找到启动器，无需重新选择启动器目录。</p>':'')+
       (games?games+btn('quickGame','手动选择','folder-open','soft wide'):
         '<p>选择包含 levels.rpf 的 Game 文件夹。需要完整的 1.0.2.1 游戏资源。</p>'+choice('quickGame','选择游戏目录'))+
       (p.hasLauncher?btn('quickRetry','重新检测','refresh-cw','soft wide'):'')];
   }
   const gameOnly=D.canSaveGameOnly(p)?'<p>只制作车辆时，可以稍后配置试车。</p>'+btn('quickGameOnly','仅保存游戏目录','folder-open','soft wide'):'';
   if(!paired(p)&&!D.canBootstrap(p)&&p.hasLauncher)return ['核对启动器设置',
     '<p>已找到游戏和启动器。</p>'+
     (!p.matched&&!p.launcherIssue?'<p>请在启动器中保存上方游戏目录，退出启动器后重新检测。</p>':
       '<p>请核对启动器设置，关闭启动器后重新检测。</p>')+
     btn('quickRetry','重新检测','refresh-cw','primary wide')+gameOnly];
   if(!paired(p)&&!D.canBootstrap(p))return ['选择已有启动器',
     '<p>选择常用的启动器程序，自动查找对应的 VISE 和游戏目录。</p>'+
     choice('findLauncher','手动选择启动器')+btn('quickRunner','选择启动器目录','folder-open','soft wide')+gameOnly];
   if(complete(p)&&!askSave(t))return [p.vice?.status==='loaded'?'本次已加载':'配置已完成',
     '<p>在「我的车库」启用车辆并启动试车，在启动器中点击 Play。</p>'+
     '<p>进入游戏后按 <strong translate="no">'+esc(p.setup.menuKey||'F4')+'</strong> → 新增载具。</p>'+
     btn('garage','我的车库','car','primary wide')+btn('close','返回首页','','muted wide')];
   if(busy(p))return ['请先关闭游戏和启动器','<p>请先退出游戏和启动器，再重新检测。</p>'+btn('quickRetry','重新检测','refresh-cw','primary wide')];
   if(t?.token){
     const save=(askSave(t)?D.trial.garageInfo(t)+D.trial.savePicker(t,true):
       t.existing?'<p>使用已创建的独立车库，保留当前进度、缓存和已有菜单设置。</p>':
         '<p>没有检测到可复制的存档。将从新游戏开始。</p>')+
       (!t.existing&&t.hasWarm?'<label class="qs-cache"><input type="checkbox" id="qs-warm">复制已有预热缓存（可能占用数 GB）</label>':'');
     return [t.existing?'使用已有车库':'创建独立车库',
       (D.canBootstrap(p)?'<p>'+D.bootstrapNote+'</p>':'')+
       save+(!t.existing?'<p>将复制本机启动器运行文件，在独立副本中启用原生模组。原目录和存档保持不变。</p>':'')+
       (t.packages?t.needD3D===false?'<p>将下载并核验 VISE 0.9.0，沿用本机的 Direct3D 12。</p>':'<p>将下载并校验 VISE 0.9.0 和 Direct3D 12。</p>':'')+
       '<p>自动检查并按需安装内置 ViceHook 和 F4 工坊菜单。插件会随游戏加载。</p>'+
       btn('quickApply','开始配置','settings-2','primary wide',askSave(t))];
   }
   if(canInstall(p))return ['安装工坊菜单','<p>仅在当前独立车库安装内置 ViceHook 和 F4 工坊菜单。保留个人设置，插件会随游戏加载。</p>'+
     btn('quickApply','开始配置','settings-2','primary wide')];
   const reason=item(p,'vise')?.status!=='ready'?item(p,'vise')?.detail:!d3dReady(p)?item(p,'d3d')?.detail:menu?.detail;
   return ['需要手动确认','<p>'+esc(p.warning||reason||'请核对启动配置。')+'</p>'+
     '<p>不会覆盖已有模组或更改受保护的配置。</p>'+btn('quickAdvanced','启动配置','settings-2','primary wide')];
 }
 function bindProfiles(quick,open){
   const games=$('#qs-game');
   if(games)games.onchange=()=>{
     const id=games.value;
     if(id)D.work(()=>load('detect',{id,quick:'yes'},open),'正在检查配置…');
   };
   const select=$('#qs-profile');
   if(select)select.onchange=()=>{
     const id=select.value;
     if(id)D.work(()=>load('detect',quick?{id,quick:'yes'}:{id},open),'正在检查配置…');
   };
 }
 async function show(p,error='',open=false,applied=false){
   if(p.requiresSelection&&p.choices?.length)return pickProfile(p,open);
   if(D.directVise(p))return D.viseSettings(p,undefined,false,open);
   offer=selection=null;
   let t;
   if(!applied&&supported(p)&&!busy(p)&&p.id&&(p.canIsolate||((!p.saved||p.hasSave===false)&&p.isolated&&p.ready&&!p.locked))){
     try{t=await call('profile.trial')}catch(e){error=error||e.message}
   }
   const [title,body]=panel(p,t),ready=complete(p)&&!askSave(t),menu=item(p,'menu');
   const options=p.choices||[];
   const profiles=options.length>1?`<label class="dw-label">选择启动配置<select id="qs-profile">
     ${options.some(c=>c.id===p.id)?'':'<option value="">手动选择</option>'}
     ${options.map(c=>`<option value="${esc(c.id)}" ${c.id===p.id?'selected':''}>${esc(c.label+(c.saveTime?' · '+c.saveTime:''))}</option>`).join('')}</select></label>`:'';
   const status=ready?'已就绪':busy(p)?'待配置':t?.token||canInstall(p)?'可以配置':'待配置';
   D.pageView('quick','一键配置',`<div class="dw-columns">
     <section class="dw-card"><div class="dw-between"><h2>本机环境</h2>${btn('quickSetup','重新检测','refresh-cw','muted')}</div>
     ${profiles}
     ${line(p.hasGame&&p.compatible,'GTA6 · '+(p.gameVersion||'1.0.2.1'),gameLocation(p),change('quickGame'))}
     ${noTarget(p)?line(false,'VISE','尚未找到')+
       '<p>普通模型替换只需 VISE。独立新增和贴图需要完整的 1.0.2.1 游戏目录。</p>':`
     ${line(paired(p),D.launcherLabel(p),launcherLocation(p),change('quickRunner'))}
     ${componentRows(p,t)}
     ${line(writable(p),'独立车库',writable(p)?'已就绪':t?.existing?'使用已有车库':t?.token?'创建独立车库':'待配置')}
     ${line(ready,'ViceHook · '+(p.setup?.menuKey||'F4'),ready?esc(p.vice?.message||'已安装，待游戏验证'):t?.token||canInstall(p)?'将自动检查并按需安装':esc(menu?.detail||'待配置'))}
     ${p.hasLauncher?btn('findLauncher','手动选择启动器','folder-open','wide soft'):''}
     ${btn('chooseVise','使用已有 VISE','folder-open','wide emphasis')}`}
     </section><aside class="dw-card qs-next ${ready?'complete':''}"><h2>${esc(title)}</h2>${body}</aside></div>`,
     tag(status,ready?'green':'amber'));
   bindProfiles(p.quick,false);
   const save=$('#qs-save');
   if(save)save.onchange=()=>{$('[data-work="quickApply"]').disabled=!save.value};
   if(error)D.fail(Error(error));
   offer={p,t};
 }
 async function load(action,args,open=false){
   const p=await call('profile.'+action,args);
   if(p)await show(p,'',open);
 }
 actions.quickSetup=actions.quickSelected=()=>load('detect',{quick:'yes'});
 actions.quickGame=()=>load('chooseGame');
 actions.quickRunner=()=>load('chooseRunner');
 actions.quickGameOnly=()=>D.page==='quick'&&D.saveGameOnly(offer?.p);
 actions.quickRetry=()=>load('detect',offer?.p.id?{id:offer.p.id,...(offer.p.quick?{quick:'yes'}:{})}:{});
 actions.quickAdvanced=()=>D.settings('detect',{id:offer?.p.id});
 actions.quickApply=async()=>{
   if(D.page!=='quick'||!offer)return;
   const {p,t}=offer;
   if(!supported(p)||busy(p)||!p.id||(!t?.token&&!canInstall(p)))return;
   const save=askSave(t)?$('#qs-save')?.value:t?.existing?'keep':'fresh';
   if(askSave(t)&&!(save==='garage'&&t.garageSave||save==='inherit'&&t.hasSave||
       save==='fresh'&&!t.existing||save==='keep'&&t.existing))throw Error('请选择存档方式。');
   const warm=t?.existing?'keep':t?.hasWarm&&$('#qs-warm')?.checked?'inherit':'fresh';
   offer=null;
   let current=p,stage='正在准备独立车库…',failure='';
   try{
     if(t){
       $('#busy span').textContent=t.packages?'正在核验 VISE 和 Direct3D 12，准备独立试车环境…':stage;
       current=await call('profile.isolate',{token:t.token,save,warm,setupMenu:'yes'});
     }
     if(canInstall(current)){
       stage='正在安装 F4 工坊菜单…';$('#busy span').textContent=stage;
       await call('profile.setupInstall',{id:current.id});
     }
   }catch(e){failure=e.message||stage}
   $('#busy span').textContent='正在检查配置…';
   // Creation can succeed before menu installation fails. Re-read the saved
   // profile instead of using an old token or creating another garage.
   const checked=await call('profile.current');
   D.setup?.update(checked);
   await show(checked,failure,false,!failure);
   if(checked.saved&&checked.hasGame){
     await D.refresh(true);
     const ctx=V.app.current();if(ctx){D.attachResources(ctx);ctx.draw()}
     if(!failure&&complete(checked)&&D.importPending())await D.resumeImport();
   }
 };
})();
