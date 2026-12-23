(() => {
 'use strict';
 const V=globalThis.VW,D=V.desktop,{esc,$,icon,toast,download}=V.ui;
 if(!D.available)return;
 const {btn,tag,pageView,actions,call}=D;
 let list=[],packages=[],monitor=0,observe=true,independent=null,menuProfile;
 const garageCall=(action,id,extra={})=>call('garage.'+action,{id,...extra});
 const status={enabled:['已启用','green'],disabled:['已停用',''],changed:['文件有变动','amber'],staged:['待注册','amber']};
 function card(car,running,upgrade){
   const id=car.id,staged=car.status==='staged',changed=car.status==='changed';
   const op=(a,t,opt='',cls='')=>btn(a+':'+id,t,'',cls,opt);
   return `<article class="dw-card dw-entry dw-package-entry" data-package-id="${esc(id)}">
     <div class="dw-image"><div class="dw-portrait">${D.preview(car)}</div>${tag(...status[car.status])}</div>
     <h2 translate="no">${esc(car.displayName)}</h2><p>${esc(D.label(car))}</p>
     ${changed||staged?'<p class="dw-warn">'+esc(car.reason||'请检查游戏配置。')+'</p>':''}
     ${car.lamps?'<p>灯光文件 · '+esc(car.lamps)+'</p>':''}
     ${V.engineSound.installed(car)?'<p>声浪选择 · '+esc(V.engineSound.installed(car))+'</p>':''}
     ${car.menuStatus?'<p>'+esc(car.menuStatus)+'</p>':''}
     ${car.occupantOffset?'<p>独立乘员定位 · 请在游戏中验证上下车和坐高。</p>':''}
     ${car.entryPlan?'<p>人物进出使用原生入口。手动标记保留在工程中。</p>':''}
     ${car.badges?'<p>外观与内饰图集 · '+esc(car.badgeStatus||(car.enabled?'待试车':'随车辆停用'))+'</p>':''}
     ${car.enabled&&car.route==='addon'&&!car.menuStatus?'<p>'+(upgrade?'旧版缺少车型主定义，需修复注册。':'车型主定义、部件和车壳已安装，等待游戏确认。')+'</p>':''}
     <div class="dw-controls">
       ${!staged?op(car.enabled?'disable':'enable',car.enabled?'停用':'启用',running||changed,'emphasis'):''}
       ${op('edit',car.hasProject?'编辑':'编辑模型')}
       ${op('history','试车记录')}
     </div><details><summary>管理车辆</summary><div class="dw-controls">
       ${op('update','更新',running)}${op('export','导出分享')}${op('rollback','恢复上一版',!car.hasPrevious||running||changed)}
       ${op('uninstall','卸载',running||changed,'danger')}</div></details></article>`;
 }
 // Older hosts do not expose the independent registration API. Keep the
 // .viCAR list usable there without treating independent ZIPs as .viCARs.
 async function independentGroup(warn){
   try{
     const group=await call('garage.independent');
     return Array.isArray(group?.cars)?group:null;
   }catch(e){
     const message=String(e.message||e);
     if(!/未支持的工坊操作|^Unsupported\b|^Unknown (?:method|action|operation)\b/i.test(message))warn(message);
     return null;
   }
 }
 const t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
 const enabledCar=(car,group)=>group.enabled===true&&car.disabled!==true;
 const vehicleName=c=>c.displayName&&c.displayName!==c.id?c.displayName:
   c.id.replace(/^vi_/,'').replace(/_/g,' ').replace(/\b[a-z]/g,x=>x.toUpperCase());
 function independentCard(c,group){
   const active=enabledCar(c,group),locked=group.canChange!==true;
   const toggle=active?'ownDisable:':'ownEnable:';
   return `<article class="dw-card dw-entry dw-independent-entry" data-car-id="${esc(c.id)}">
     <div class="dw-image"><div class="dw-portrait">${icon('car',42)}</div>${tag(active?'已启用':'已停用',active?'green':'')}</div>
     <h2 translate="no">${esc(vehicleName(c))}</h2><p>独立新增 · <span translate="no">${esc(c.id)}</span></p>
     <p class="dw-saved-state">${t('编辑时请选择原模型或作品','Choose a model or project to edit')}</p>
     <div class="dw-controls dw-own-controls">
       ${btn(toggle+c.id,active?'停用':'启用','','dw-car-toggle',locked)}
       ${btn('ownEdit:'+c.id,'编辑')}${btn('ownNotes:'+c.id,'试车记录')}
       ${btn('ownDelete:'+c.id,'删除','','danger',locked)}
     </div>
     <div role="alert" class="dw-manage-error" hidden></div>
     <details><summary>管理车辆</summary>
       <p>${t('更新时请沿用这个车型编号。','Keep this vehicle ID when updating.')}</p>
       <div class="dw-controls">${btn('ownImport:'+c.id,'打开源文件')}${btn('ownSave:'+c.id,'导出作品','','dw-copy',true)}</div>
     </details></article>`;
 }
 const operations={ownEnable:'enable',ownDisable:'disable',ownDelete:'delete'};
 for(const [key,action] of Object.entries(operations))actions[key]=async(id,button)=>{
   let group=independent,car=group?.cars.find(c=>c.id===id);
   if(!car||group.canChange!==true)return;
   if(button?.classList.contains('dw-retry')){
     // Refresh the receipt before retrying. A profile switch or a replacement
     // under the same vehicle ID must never inherit this request.
     await garage();
     const latest=independent?.cars.find(c=>c.id===id);
     if(!latest||group.scope!==independent.scope||car.previewKey!==latest.previewKey)
       throw Error(t('车辆已变更，请核对当前车库。','Vehicle changed. Check the current garage.'));
     group=independent;car=latest;
   }
   if(group.canChange!==true||action!=='delete'&&enabledCar(car,group)===(action==='enable'))return;
   const name=vehicleName(car);
   if(action==='delete'&&!V.i18n.confirmNamed(name+' · '+car.id,t(
     '从车库删除这辆车？其他车辆、本机可编辑副本和试车记录会保留。再次使用需要重新入库。',
     'Delete this vehicle from the garage? Other cars, local editable copies and test notes will be kept. Reinstall it to use it again.')))return;
   const progress=text=>{const label=$('#busy span');if(label)label.textContent=text};
   try{
     await D.manageIndependent(action,car,group,progress);
   }catch(e){
     const row=Array.from(document.querySelectorAll('.dw-independent-entry')).find(node=>node.dataset.carId===id);
     const box=row?.querySelector('.dw-manage-error');
     if(!box)throw e;
     box.innerHTML=`<p>${esc(e.message||String(e))}</p><div class="dw-controls">
       ${btn(key+':'+id,t('重试','Retry'),'','dw-retry')}${btn('garage','刷新车库')}</div>`;
     box.hidden=false;box.querySelector('button').focus();
     return;
   }
   const message=action==='delete'?t('已从车库删除，本机作品和试车记录已保留。','Removed from the garage. Local projects and test notes were kept.'):
     action==='enable'?t('已启用','Enabled'):t('已停用','Disabled');
   if(action==='delete')D.garageSample?.removed(id);
   await garage((V.i18n?.keep?.(name)??name)+' · '+message);
 };
 function noProfile(cfg){
   const sample=D.garageSample?.view(cfg,[])||{};
   const setup=`<div class="dw-card dw-center"><h2>选择车辆安装位置</h2>
     <p>${esc(cfg.streamIssue||cfg.warning||'可以直接使用已有 VISE，也可以选择启动器配置。')}</p>
     ${btn('quickSetup','一键配置','settings-2','primary')}${btn('chooseVise','使用已有 VISE','folder-open','soft')}${btn('settings','选择游戏配置','settings-2')}</div>`;
   pageView('garage','我的车库',sample.html?`<div class="dw-grid">${sample.html}${setup}</div>`:setup,sample.restore||'');
   sample.mount?.();
 }
 function viseDock(p,busy){
   const sync=D.viseMenu(p);
   const host=D.hostSupported(p);
   if(sync&&!busy)menuProfile=p;
   return `<div><strong>${p.hostCopy?'独立车库 · ':''}VISE · ${D.viseAddons(p)?'可新增和替换':'仅替换原车'}</strong>
     <p class="qs-program" translate="no">${esc(p.runner)}</p>
     ${host&&p.hostPath?'<p class="qs-program" translate="no">'+esc(p.hostPath)+'</p>':''}
     <p>${sync?p.autoMenu?'已开启自动同步。重启游戏后按 F4 或 Insert 检查。':'新增、启停或删除车辆后，请重新同步菜单。重启游戏后按 F4 或 Insert 检查。':
       p.hostSession?'请从车库打开启动器，进入游戏后按 F4 检查新增载具。替换车请按原车名查找。':'按原方式重启游戏，确认车辆是否加载。替换车请按原车名查找。'}</p></div>
     ${p.hostCopy?btn('quickSetup','一键配置','settings-2','soft'):btn('settings','VISE 配置','settings-2','soft')}
     ${host?btn('chooseGarageHost',p.hostPath?'更改启动器':'选择启动器','folder-open','soft')+
       btn('openHost',D.launcherAction(p,p.hostOpen?'opened':'open'),'arrow-right','primary',busy||p.hostOpen||list.some(x=>x.status==='changed')):''}
     ${sync?btn('syncViseMenu',p.autoMenu||p.menuIssue?'重试同步':'同步 VISE 菜单','refresh-cw',p.autoMenu&&!p.menuIssue?'soft':'primary',busy):''}`;
 }
 actions.syncViseMenu=async()=>{
   const p=menuProfile;
   if(!p||D.page!=='garage')return;
   if(!V.i18n.confirmNamed(p.menuPath,'将已启用的新增车辆同步到当前 Windows 用户的 VISE 菜单？工坊会备份现有文件并保留其他条目。'))return;
   const result=await call('profile.syncViseMenu',{id:p.id});
   await garage(result.message);
 };
 async function garage(message=''){
   independent=null;list=[];menuProfile=null;
   const cfg=await call('profile.current');
   if(cfg.setup?.items?.length)D.setup?.update(cfg);
   const direct=D.directVise(cfg);
   if(direct)clearTimeout(monitor);
   if(!D.garageReady(cfg)||!direct&&!cfg.compatible)return noProfile(cfg);
   const r=await garageCall('list');list=r.items;
   let warning='';
   const roster=direct&&!D.viseAddons(cfg)?null:await independentGroup(s=>{warning=s});
   independent=roster?.cars.length?roster:null;
   const n=list.filter(x=>x.enabled).length;
   const open=!direct&&cfg.launcherOpen&&!r.running,busy=!!(r.running||open||direct&&(cfg.running||cfg.setup?.busy));
   if(independent&&busy)independent={...independent,canChange:false};
   const same=open&&(await call('profile.status')).launcherOpen;
   const originals=direct?null:await D.originals.forGarage(cfg,r.running);
   const originalCars=originals?.items||[],cars=independent?.cars||[];
   const sample=warning?{}:D.garageSample?.view(cfg,[...cars,...list,...originalCars],r,roster)||{};
   const active=cars.filter(c=>enabledCar(c,independent)).length;
   const total=list.length+cars.length+originalCars.length+(sample.html?1:0);
   const enabled=n+active+originalCars.filter(c=>c.active).length;
   const counts=V.i18n?.locale==='en'?enabled+' of '+total+(total===1?' vehicle':' vehicles')+' enabled':
     '共 '+total+' 辆，已启用 '+enabled+' 辆';
   const canObserve=direct?cfg.hostSession:cfg.isolated;
   const options=(direct?'':D.vicePanel(cfg.vice,cfg.id))+(canObserve&&enabled?
     '<label class="dw-observe-toggle"><input id="dw-observe" type="checkbox" '+(observe?'checked ':'')+(busy||cfg.hostOpen?'disabled':'')+'> 运行时观察 · 在本机记录坐姿、门轴与前灯位置</label>':'');
   pageView('garage',counts,`
      ${message?`<p class="dw-success">${esc(message)}</p>`:''}
      ${direct&&cfg.menuIssue?'<p role="alert" class="dw-warn">'+esc(cfg.menuIssue)+'</p>':''}
      ${direct&&cfg.directIssue?'<p class="dw-warn">'+esc(cfg.directIssue)+'</p>':''}
      ${direct&&!cfg.hasMenu&&!cfg.hostSession&&D.viseAddons(cfg)?'<p class="dw-warn">没有检测到 VISE 菜单。新增车辆可按车型编号在兼容菜单中查找。</p>':''}
      ${busy||originals?.blocked&&!originals.warning&&!originals.recover?
        direct?'<p class="dw-warn dw-busy-warning">请先退出游戏，再刷新车库。</p>':
          '<p class="dw-warn dw-busy-warning">请先退出游戏和启动器，再刷新车库即可更改车辆。</p>':''}
      ${open&&!same?'<p class="dw-warn">另一套启动器正在运行。请先退出它，刷新车库后再打开当前配置，以免使用错误的存档。</p>':''}
      ${independent&&!busy&&independent.canChange!==true?`<p class="dw-warn">${t('暂时无法更改车辆，请检查当前配置并刷新车库。','Vehicle changes are unavailable. Check the current profile and refresh the garage.')}</p>`:''}
      ${r.upgradeRegistration?`<div class="dw-warn dw-between"><span>旧版新增车缺少车型主定义。${r.running||open?'请退出游戏和启动器后刷新车库。':'可以立即补齐，或在下次从车库启动时自动修复。'}无需重新导入车包。</span>${btn('repairRegistration','修复新增载具注册','refresh-cw','primary',r.running||open||!r.viseReady||list.some(c=>c.status==='changed'))}</div>`:''}
      ${r.repairEntry?`<div class="dw-warn dw-between"><span>旧版乘员布局可能导致车辆无法上车。修复时保留坐高和门轴，使用游戏可识别的座位。${r.running||open?'请退出游戏和启动器后刷新车库。':'可以立即修复，或在下次从车库启动时自动修复。'}</span>${btn('repairRegistration','修复上车问题','refresh-cw','primary',r.running||open||!r.viseReady||list.some(c=>c.status==='changed'))}</div>`:r.refreshRegistration?`<div class="dw-warn dw-between"><span>刷新后，已启用的新增车会移除默认追踪器，使用自定义排气的车辆还会清理参考车尾管。无需重新导入车包。${r.running||open?'请退出游戏和启动器后刷新车库。':''}</span>${btn('repairRegistration','刷新部件绑定','refresh-cw','primary',r.running||open||!r.viseReady||list.some(c=>c.status==='changed'))}</div>`:''}
      ${!direct&&!cfg.hasMenu&&(active||list.some(c=>c.route==='addon'&&c.enabled))?'<p class="dw-warn">请退出游戏和启动器，在首页安装或升级 F4 工坊菜单。再从车库启动，按 F4 打开「新增载具」。</p>':''}
      ${!r.viseReady?`<div class="dw-warn dw-between"><span>${esc(r.viseMessage)}</span>${btn('settings',cfg.locked?'选择独立试车配置':'检查设置','settings-2')}</div>`:''}
      ${warning?`<p class="dw-warn">${esc(warning)}</p>`:''}
      ${originals?.warning||originals?.recover?`<div class="dw-warn dw-between"><span>${esc(originals.warning||'')}</span>
        ${originals.recover&&!busy?btn('recoverOriginal','恢复上次状态','undo-2','emphasis'):''}</div>`:''}
      ${total?`<div class="dw-grid">${cars.map(c=>independentCard(c,independent)).join('')}${list.map(c=>card(c,busy,r.upgradeRegistration)).join('')}${originals?.cards||''}${sample.html||''}</div>`:`
       <div class="dw-card dw-center">${icon('car',48)}<h2>还没有安装工坊车辆</h2>
       <p>选择模型制作一辆车，或导入别人分享的车辆包。这里只管理工坊安装的车辆。</p>
       ${btn('close',V.app.editing()?'继续制作':'选择汽车','arrow-left')}${btn('browse','导入车辆包','package','primary')}</div>`}
      ${options?`<details class="dw-garage-settings"><summary>${t('启动选项','Launch options')}</summary>${options}</details>`:''}
      <div class="dw-dock">
        ${direct?viseDock(cfg,busy||!r.viseReady):`<div><strong>${r.running?'游戏运行中':open?esc(D.launcherAction(cfg,'opened')):'请在启动器内手动开始游戏'}</strong>
        <p translate="no">${esc(cfg.runner)}</p></div>`}
        ${list.length?btn('restore',independent?'停用兼容车包':originals?'停用工坊车辆':'停用全部车辆','undo-2','soft',busy||!n):''}
        ${!direct&&cfg.isolated?btn('settings','预热与存档','settings-2','soft'):''}
        ${!direct||cfg.hostPath?btn('runstatus','运行日志','file-text','soft'):''}
        ${!direct&&!open?btn('launcher',D.launcherAction(cfg,'open'),'arrow-right','primary',r.running||cfg.locked||list.some(x=>x.status==='changed')):''}
      </div>`,`<div class="dw-garage-actions">${sample.restore||''}${btn('garage','刷新车库','refresh-cw','soft')}${btn('browse','导入车辆包','plus','primary')}</div>`);
   sample.mount?.();
   if(total)D.cards?.mount(independent,originalCars,cfg.id,list);
   const toggle=$('#dw-observe');
   if(toggle)toggle.onchange=()=>{observe=toggle.checked};
 }
 async function mutate(action,id){
   const car=list.find(x=>x.id===id);
   const question={restore:independent?'将停用全部兼容车包。独立车辆组可能需要重新合并。继续吗？':'将停用工坊安装的全部车辆。原配置车辆、其他 MOD 和存档不受影响。继续吗？',
      rollback:'切换到上一版本并保留当前版本？',uninstall:'将同时移除车库中的工程入口和试车记录。请先导出要保留的内容，确定卸载吗？'};
   if(question[action]&&!V.i18n.confirmNamed(car?.displayName,question[action]))return;
   const r=await garageCall(action,id);
   if(action==='uninstall')D.garageSample?.removed(id);
   await garage(r.message);
 }
 async function history(id){
   const c=list.find(x=>x.id===id),{records}=await garageCall('history',id);
   pageView('history',c.displayName,`<div class="dw-columns"><section class="dw-card"><h2>试车与变更记录</h2>
     ${records.map(item=>`<article class="dw-record"><small>${esc(item.time)}</small><p translate="no">${esc(item.note)}</p></article>`).join('')}</section>
     <aside class="dw-card"><h2>添加试车记录</h2><p>写下你在游戏中看到的结果，供下一次修改参考。</p>
     <textarea id="dw-note" rows="6" maxlength="800" placeholder="例如，右侧车门关上后与车身有缝隙"></textarea>
     ${btn('record:'+id,'保存记录','file-text','primary wide')}
     ${c.hasProject?btn('edit:'+id,'编辑这辆车','box','wide'):''}</aside></div>`,btn('garage','返回车库','arrow-left'));
 }
 function showStatus(r,id,profile=D.setup?.profile){
   const phase={idle:'尚未启动',waiting:'等待开始游戏',running:'试车中',ended:'本次试车已结束',timeout:'尚未检测到游戏'};
   if(r.launcherOpen)phase.idle=D.launcherAction(profile,'opened');
   const waiting=r.phase==='waiting'||(r.launcherOpen&&r.phase==='idle');
   pageView('run',phase[r.phase]||'运行记录',`
     <div class="dw-card"><h2>${esc(r.message)}</h2>
     ${r.workshopVersion?`<p translate="no">PROJECT OASIS ${esc(r.workshopVersion)}</p>`:''}
     <p>${waiting?'请切换到启动器窗口，手动点击「开始游戏」。':r.phase==='idle'?'请从「我的车库」打开启动器。':'游戏进程状态和游戏内车辆效果需要分别确认。'}</p>
     ${D.vicePanel(r.vice)}
     ${D.observation?.(r.observation)||''}
     ${D.originals.status(r.originals)}
     ${r.logTime?`<p>日志更新于 ${esc(r.logTime)}</p>`:''}
     ${r.viseLog?'<h3>VISE</h3><pre translate="no">'+esc(r.viseLog)+'</pre>':''}
     ${r.log?'<h3>'+esc(D.launcherName(profile))+'</h3><pre translate="no">'+esc(r.log)+'</pre>':''}
     ${!r.log&&!r.viseLog?'<p>本次还没有新日志。</p>':''}
     <div class="dw-controls">${btn(id?'runstatus:'+id:'runstatus','刷新','scan-line')}${id?btn('history:'+id,'记录试车结果','file-text'):''}</div></div>`,
     btn('garage','返回车库','arrow-left'));
 }
 async function runstatus(id){showStatus(await call('profile.status'),id)}
 // Recheck the installed files for every entry point, including shortcuts.
 D.openHost=async(p,message='')=>{
   if(!D.hostSupported(p)||!D.garageReady(p)||p.hostOpen||p.running||p.setup?.busy)return garage(message);
   const cars=await garageCall('list');
   if(cars.items.some(x=>x.status==='changed')){
     await garage(message);
     throw Error('车库安装文件已改变，请先在我的车库中检查。');
   }
   if(cars.running||!cars.viseReady)return garage(message);
   const result=await call('profile.openHost',{id:p.id,...(p.hostSession?{observe:observe?'on':'off'}:{})});
   if(result?.choose){
     if(message)toast(message);
     return D.reviewHost(result.profile);
   }
   const opened=result?.launcherOpen?D.launcherAction(p,'opened')+t('，请手动开始游戏。','. Press Play there.'):result?.message;
   return garage([message,opened].filter(Boolean).join(' '));
 };
 actions.openHost=(_,button)=>{
   const p=D.setup?.profile;
   // The editor may still show a finished build after switching garages.
   if(!button&&$('#nv-launch')?.dataset.profile!==p?.id)return garage();
   return D.openHost(p);
 };
 async function launch(id){
   const current=await call('profile.current');
   if(D.directVise(current))return id?garage():D.openHost(current);
   if(!current.saved||!current.compatible||!D.launcherPaired(current))return noProfile(current);
   const result=await garageCall('list');
   if(result.items.some(x=>x.status==='changed'))throw Error('车库安装文件已改变，请先在我的车库中检查。');
   list=result.items;
   if(current.locked)throw Error('这套配置有专用启动步骤。请从原入口进入，或在设置中创建独立试车配置。');
   let initial;
   if(current.launcherOpen||result.running){
     // A desktop shortcut may be clicked repeatedly. Reuse the status without
     // opening a duplicate launcher or resetting the current log baseline.
     initial=await call('profile.status');
     if(id||(!initial.launcherOpen&&!initial.running))return garage();
   }else{
     const label=$('#busy span');
     if(label)label.textContent=result.repairEntry?'正在核对驾驶位与车门入口…':result.upgradeRegistration?'正在补齐旧版车型主定义、部件和车壳…':'正在核对车辆资源和贴图库…';
     initial=await call('profile.launch',{observe:observe?'on':'off'});
   }
   clearTimeout(monitor);
   let phase='';
   async function poll(){
     if(D.directVise(D.setup?.profile))return;
     try{
       const r=await call('profile.status');
       if(r.phase!==phase){
         phase=r.phase;
         if(id&&['running','ended','timeout'].includes(phase))await garageCall('record',id,{note:r.message});
       }
       if(D.page==='run'&&!$('#desk').hidden)showStatus(r,id,current);
       if(['waiting','running'].includes(phase)||(phase==='idle'&&r.launcherOpen))monitor=setTimeout(poll,3000);
     }catch(e){D.fail(e)}
   }
   showStatus(initial,id,current);monitor=setTimeout(poll,1800);
 }
 function community(){
   pageView('community','社区车辆',`
    <p class="dw-intro">打开你下载的工坊车辆包。只读本机文件，安装前会逐项检查。</p>
    <div class="dw-card dw-center">${icon('package',45)}<h2>把 .viCAR 车辆包拖到这里</h2>
    <p>也可以选择含多个车辆包的目录。工坊不会执行包内脚本。</p>
    ${btn('browse','选择车辆包','package','primary')}${btn('folder','浏览下载目录','folder-open')}
    ${btn('associate','关联 .viCAR 文件','link-2','muted')}</div>
    ${packages.length?`<section class="dw-card">${packages.map((p,i)=>`<div class="dw-row"><div><strong translate="no">${esc(p.name)}</strong>
       <p>${(p.size/V.io.MiB).toFixed(1)} MiB</p></div>${btn('check:'+i,'检查并导入','arrow-right')}</div>`).join('')}</section>`:''}`,
       `<div class="dw-detail">${V.ui.fluxerLink()}${btn('garage','我的车库','car')}</div>`);
 }
 Object.assign(actions,{garage:()=>garage(),launcher:()=>launch(),runstatus,history,community,
   async record(id){
     const note=$('#dw-note').value.trim();if(!note)throw Error('请先填写试车结果。');
     await garageCall('record',id,{note});return history(id);
   },
   async edit(id){
     const car=list.find(item=>item.id===id);
     if(!car)throw Error('请刷新车库。');
     let file=await D.retrieve(car.hasProject?'project':'export',id),seatNotice='';
     if(!car.hasProject){
       // Only the validated, normalized, data-only export is opened here.
       const entries=fflate.unzipSync(new Uint8Array(await file.arrayBuffer()));
       const files=Object.entries(entries).filter(([k])=>/\.(zft|zmt|tsv|dgtex|vibadge)$/.test(k)).map(([k,v])=>new File([v],k.split('/').pop()));
       const p=V.project.create(car.route);
       const sound=await V.engineSound.readShare(entries);
       if(sound)p.sound=sound;
       p.id=car.id;p.name=car.displayName;if(car.route==='addon')p.donor=car.donor||'';
       const meta=JSON.parse(fflate.strFromU8(entries['workshop.json']));
       V.behavior.restore(p,meta.transport);
       if(meta.sharedBeams===true&&p.route==='replace')p.nativeBeams=p.id;
       if(meta.sourceExhaust===true&&p.route==='addon')p.nativeExhaust=p.donor;
       const lamp=V.compiler?.lamps?.filename(p.donor);
       if(p.route==='addon'&&lamp&&entries['bindings/lamps.zmt']){
         const index=files.findIndex(f=>f.name==='lamps.zmt');
         if(index>=0)files[index]=new File([entries['bindings/lamps.zmt']],lamp);
       }
       // Only work on the validated private copy. Leave the installed car
       // and the original share intact until the normal update is confirmed.
       if(p.build.seatMode!=='animation'){
         const en=V.i18n.locale==='en';
         try{
           await D.refresh();
           const fix=await V.compiler.seatAnchors.repairLegacy(files,p.donor||p.id,D.resources.levels);
           if(fix&&confirm(en?'The old seat bindings may reset after an impact. Repair the editor copy? The installed vehicle will stay unchanged.':
             '旧座椅绑定可能在碰撞后复位。要修复编辑副本吗？已安装的车辆保持不变。')){
             files.splice(0,files.length,...fix.files);
             seatNotice=en?'Seat bindings repaired in this copy. Export and update the same car to test.':
               '已修复副本中的座椅绑定。请导出车包并更新同一辆车。';
           }
         }catch{
           seatNotice=en?'Could not confirm the seat bindings. Opening the original data unchanged.':
             '无法确认座椅绑定，保留原车包数据。';
         }
       }
       file=new File([await V.io.pack({files,store:{data:p}})],id+'.viwork');
     }
     if(await V.app.open(file)){
       D.close();
       if(!car.hasProject){
         const c=V.app.current();c.tabTo('native');await c.preview(id+'_hi.zft');
         toast(seatNotice||'此车辆包没有源工程。可以检查三档原生模型并编辑纹理坐标。');
       }
     }
   },
   async export(id){
     if(!confirm('分享前请确认拥有分发权限。导出的分享包会移除可编辑工程和私人试车笔记。继续吗？'))return;
     const file=await D.retrieve('export',id);
     download({name:file.name,bytes:await file.arrayBuffer()});
   },
   update(id){
     const el=document.createElement('input');el.type='file';el.accept='.viCAR,.zip';
     el.onchange=()=>{if(el.files[0])D.work(async()=>{
       await D.upload(el.files[0]);const p=await garageCall('inspect');
       if(p.id!==id)throw Error('这个包属于其他车型，请选择 '+id+' 的更新包。');
       await D.inspect();
     })};el.click();
   },
   folder(){
     const el=document.createElement('input');el.type='file';el.webkitdirectory=true;
     el.onchange=()=>{packages=[...el.files].filter(f=>/\.vicar$/i.test(f.name));community();if(!packages.length)toast('当前目录没有 .viCAR 车辆包。')};el.click();
   },
   check:i=>D.send(packages[i])
 });
 for(const a of ['enable','disable','restore','rollback','uninstall','repairRegistration'])actions[a]=id=>mutate(a,id);
 D.garage=garage;D.launch=launch;
 D.logs=c=>V.ui.busy(async()=>{
   const r=await call('profile.status');
   if(!r.viseLog)throw Error('尚未读取到 VISE 记录。请从车库打开启动器，再手动点击「开始游戏」。');
   await c.importLog([new File([r.viseLog],'vise.log')]);
 });
 D.saveTrial=c=>V.ui.busy(async()=>{
   const p=c.store.data;
   const note=V.trials(p).filter(t=>p.trials[t.id]).map(t=>t.label+' '+({pass:'正常',fail:'异常',skip:'略过'})[p.trials[t.id]]).concat(p.notes||'').join('　').trim();
   if(!note)throw Error('请先填写实测结果。');
   await garageCall('record',p.id,{note:note.slice(0,800)});toast('已保存到车库的试车记录。');
 });
})();
