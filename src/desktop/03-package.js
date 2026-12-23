(() => {
 'use strict';
 const V=globalThis.VW,D=V.desktop,{esc,$,busy,download,toast}=V.ui;
 const label=p=>p.route==='addon'?'独立新增 · '+p.id:'替换 '+(V.vehicles.get(p.id)?.name||p.id);
 async function pack(c,editable,author=''){
   const image=c.viewer?.thumbnail?.();
   const preview=image?D.from64(image.split(',')[1]):null;
   return V.api.get('exporter','vicar').build({...c,packageOptions:{editable,author,preview}});
 }
 D.share=c=>busy(async()=>{
   const author=prompt('车辆作者（可留空）。分享包只包含车辆资源和预览图，不包含编辑工程。请先确认拥有分发权限。','');
   if(author===null)return;
   const result=await pack(c,false,author.trim().slice(0,60));
   download(result);toast('已请求保存 '+result.name);
 },'正在检查分享包…');
 if(!D.available)return;
 const {actions,work,call,pageView,tag,btn}=D;
 function preview(p){
   return p.preview?`<img src="${esc(p.preview)}" alt="${esc(p.displayName)} 车辆包预览">`:`<div class="dw-blank">${V.ui.icon('car',44)}<p>未附预览图</p></div>`;
 }
 let viewer,originalModel,packageModel,direct,host,hostSession;
 async function show3D(source){
   const p=D.candidate;
   const model=source?originalModel?.model:packageModel||await D.geometry(p.sha256,originalModel);
   if(!model||!$('#dw-view')||p!==D.candidate)return;
   if(!source)packageModel=model;
   if(!viewer){
     $('#dw-view').innerHTML='<canvas aria-label="车辆包模型"></canvas>';
     viewer=V.viewer.create($('#dw-view canvas'),()=>{});
   }
   viewer.load(model,source?'replace':'native');
   if(!source)viewer.tires(model.tireData);
   viewer.sync(source?V.guideFit.offsets(originalModel.model,originalModel.store.data):{},null,null,0,source&&originalModel.store.data.build.badgeArtwork===true);
   const locate=$('[data-work="viewbadge"]');
   if(locate)locate.hidden=!packageModel?.badgeAtlas?.choices.length;
   const panel=$('#dw-axes');
   panel.hidden=source||!model.hingeAxes?.length;
   panel.innerHTML=panel.hidden?'':V.native.axisControls(model.hingeAxes,'dw');
   if(!panel.hidden)V.native.wireAxes(viewer,model.hingeAxes,'dw');
   $('#dw-view-note').textContent=source?'源模型 · 拖动旋转，滚轮缩放。请切回安装包模型核对车标。':
     model.badgeAtlas?.livery?.length?'已回读车身涂装 · '+model.badgeAtlas.livery.length+' 组'+(model.badgeAtlas.choices.length?'，包含车标图案':'')+'。基础车漆为示意色，光照和反射请试车确认。':
     model.badgeAtlas?'安装包中的高精度模型 · 已读到 '+model.badgeAtlas.choices.length+' 组车标图案和 '+(model.badgeAtlas.cabin?.length||0)+' 组内饰表面。实际光照请试车核对。':
       '安装包中的高精度模型 · 仅核对真实几何。材质和灯光效果需实机查看。';
   if(!source&&model.tireData)$('#dw-view-note').textContent+=' 轮胎按成品静态位置与尺寸显示，轮毂造型为示意。';
 }
 async function inspect(context){
   const result=await call('garage.inspect');
   const profile=await call('profile.current');
   D.candidate=result;
   direct=D.directVise(profile);
   host=D.hostSupported(profile)&&D.garageReady(profile)?profile:null;
   hostSession=profile.hostSession===true;
   const needsSoundSetup=result.soundVolume&&(direct?!hostSession:!profile.isolated||!profile.hasMenu||
     !['installed','loaded'].includes(profile.vice?.status));
   const a=result.route==='addon',eligible=result.canInstall&&!(direct&&needsSoundSetup);
   const locked=result.profileLocked;
   const alerts=new Set(result.issues||[]);
   if(direct&&needsSoundSetup)alerts.add('自定义录音需要支持工坊菜单的试车配置。请检查配置，或移除录音后重新导出车包。');
   if(result.staleDamage)alerts.add('此车包的车损数据与静止位置不符。碰撞后座椅或车门可能移位。'+
     (result.hasProject?'请从可编辑工程重新制作后再试车。':'请向作者索取重新制作的车包。'));
   if(!result.viseReady&&result.viseMessage)alerts.add(result.viseMessage);
   const reason=locked?'原配置受保护':result.running?'等待游戏退出':result.streamChanged?'加载目录已变更':
     !result.viseReady?'请先检查 VISE':'请处理下方冲突';
   pageView('inspect',eligible&&!result.staleDamage?'车辆已准备就绪':'检查车辆包',`
    <div class="dw-columns delivery"><article class="dw-card dw-car">
     <div class="dw-image" id="dw-view">${preview(result)}</div>
     <h2 translate="no">${esc(result.displayName)}</h2><p>${esc(label(result))}　·　${result.author?'<span translate="no">'+esc(result.author)+'</span>':'未署名'}</p>
     <p id="dw-view-note">车辆包预览图仅供识别，最终外观需进入游戏确认。</p>
     <div id="dw-axes" hidden></div>
     <div class="dw-controls">${context?.model?btn('viewsource','源模型','box'):''}${btn('viewnative','查看安装包模型','layers')}
     ${result.badges===true||context?.files?.some(f=>V.badges?.extra?.(f.name))?btn('viewbadge','定位成品车标','focus'):''}
     ${context?btn('share','导出分享','download'):''}</div>
    </article><section class="dw-card"><h2>安装前检查</h2>
     <div class="dw-detail">车辆数据与文件清单 ${tag('检查通过','green')}</div>
     <div class="dw-detail">游戏状态 ${tag(result.running?'请先关闭游戏':'未检测到游戏进程',result.running?'amber':'green')}</div>
     <div class="dw-detail">VISE 加载设置 ${tag(result.viseReady?'流式加载已开启':'加载未就绪',result.viseReady?'green':'amber')}</div>
     ${direct?'<div class="dw-detail">安装位置 '+tag('VISE')+'</div><p translate="no">'+esc(profile.runner)+'</p>':
       '<div class="dw-detail">启动配置 '+tag(D.launcherLabel(profile),locked?'amber':'')+'</div>'}
     <div class="dw-detail">安装检查 ${tag(eligible?'未发现阻止安装的冲突':reason,eligible?'green':'amber')}</div>
     <div class="dw-detail">游戏内测试 ${tag('待试车')}</div>
     ${V.engineSound.installed(result)?'<div class="dw-detail">声浪选择 '+tag(V.engineSound.installed(result),needsSoundSetup?'amber':'green')+'</div>':''}
     ${result.soundVolume&&!needsSoundSetup?'<p>自定义录音将叠加在游戏原声上。请从工坊打开启动器，并保持工坊运行。</p>':''}
     ${!direct&&needsSoundSetup&&!locked?'<p class="dw-warn">自定义录音需要独立试车配置和已启用的工坊菜单。</p>'+btn('fixprofile','检查设置','settings-2','wide'):''}
     ${result.lamps?'<div class="dw-detail">灯光文件 '+tag(esc(result.lamps),'green')+'</div><p>使用同一份灯光文件的车包只能同时启用一份。切换前请先停用原车包。</p>':''}
     ${result.badges?'<div class="dw-detail">内饰、车标与涂装贴图 '+tag('彩色、法线和三档依赖已核对','green')+'</div>'+
       (direct?'<p>贴图需要游戏资源和贴图加载组件。请在游戏中确认实际外观。</p>':'<p>仅在独立试车配置安装。工坊会启用内置贴图加载组件，首次可能复制约 186 MiB 或 197 MiB 的车辆贴图库。停用最后一辆带贴图的车会移除该组件。</p>'):''}
     ${context?.store.data.built?.receipt?.length?`<details><summary>三档已回读的修改</summary>${context.store.data.built.receipt.map(t=>'<p>'+esc(t)+'</p>').join('')}</details>`:''}
     ${result.updating?'<p class="dw-warn">车库已包含此车型。更新前将保存上一版。</p>':''}
     ${[...alerts].map(s=>`<p class="dw-warn">${esc(s)}</p>`).join('')}
     ${direct?(host?.hostPath?'<p class="qs-program" translate="no">'+esc(host.hostPath)+'</p>':'')+
       (host?.hostOpen?'<p>'+esc(D.launcherAction(host,'opened'))+'</p>':host?.hostPath?'<p>启动时沿用原有设置，请在启动器内手动开始游戏。</p>':'<p>安装后按原方式重启游戏，确认车辆是否加载。</p>')+
       (eligible&&host?.hostPath&&!host.hostOpen?btn('install:host',D.launcherAction(host,'install'),'arrow-right','primary wide')+btn('install:only',result.updating?'仅更新':'仅安装','package','wide'):
         eligible?btn('install:only',result.updating?'更新车辆':'安装车辆','package','primary wide')+
           (host&&!host.hostOpen?btn('install:host',D.launcherAction(host,'install'),'arrow-right','wide'):''):''):
       `${locked?btn('fixprofile','选择独立试车配置','settings-2','primary wide')+'<p>在设置中选择预热方式和存档，确认后会自动重新检查此车。</p>':''}
     ${a?'<p>新增车沿用所选参考车的操控与零件关联。安装会重建独立配置的启动目录和菜单，刷车和驾驶仍需进游戏验证。</p>':''}
     ${a&&eligible&&!profile.hasMenu?'<p class="dw-warn">安装后请在首页安装或升级 F4 工坊菜单，再从车库启动试车。</p>':''}
     ${eligible&&profile.launcherOpen?'<p class="dw-warn">'+esc(D.launcherAction(profile,'opened'))+'</p><p>请先退出启动器，再点「重新检查」，以便加载新安装的车辆。</p>'+btn('recheck','重新检查','scan-line','wide'):''}
     ${eligible&&!profile.launcherOpen?'<p>打开启动器后，请手动点击「开始游戏」。</p>':''}
     ${eligible?btn('install:launch',D.launcherAction(profile,'install'),'arrow-right','primary wide',profile.launcherOpen||needsSoundSetup)+btn('install:only',result.updating?'仅更新':'仅安装','package','wide'):''}
     ${result.canStage&&!eligible?btn('install:stage',locked?'只存入当前车库，不启用':a?'存入车库，等待注册':'存入车库，暂不启用','package',locked?'wide':'primary wide'):''}`}
     ${!eligible?btn('recheck','重新检查','scan-line','wide')+(locked&&!direct?'':btn('fixprofile','检查游戏配置','settings-2','wide')):''}
     ${btn('close',V.app.editing()?'返回修改':'取消','','muted wide')}
    </section></div>`,tag(result.hasProject?'包含可编辑工程':'仅车辆数据'));
   originalModel=context;packageModel=null;
   D.onLeave=()=>{viewer?.dispose();viewer=null;originalModel=packageModel=null};
   try{await show3D(false)}catch(e){$('#dw-view').innerHTML=preview(result);$('#dw-view-note').textContent='当前无法展示几何。'+e.message}
 }
 async function send(file,context){
   await D.upload(file,n=>$('#busy span').textContent='正在检查车辆包 '+n+'%');
   await inspect(context);
 }
 async function importPackage(file,context){
   if(!file||!file.size||file.size>768*V.io.MiB||!(/\.(vicar|zip)$/i.test(file.name)))throw Error('请选择工坊车辆包，最大 768 MiB。');
   const p=await call('profile.current');
   if(!D.garageReady(p)){D.waitingFile={file,context};return actions.quickSetup()}
   return send(file,context);
 }
 async function prepared(c){
   const pkg=await pack(c,true);
   await importPackage(new File([pkg.bytes],pkg.name),c);
 }
 D.prepare=c=>work(()=>prepared(c),'正在核对车辆和工程…');
 D.make=c=>work(async()=>{
   const p=c.store.data;V.validTarget(p);
   if(!c.model)throw Error('请先选择要制作的汽车。');
   if(c.files.length&&p.built?.key===V.buildKey(p)&&(!p.guide||p.built?.guideRevision===V.guideRevision))return prepared(c);
   await D.refresh();D.attachResources(c);
   const adapter=V.api.all('compiler').find(x=>x.accepts(p));
   if(!adapter||(!c.inputs.levels&&!c.inputs.donors)){
     c.tabTo('compile');throw Error(!adapter?'请在制作设置中确认可用的参考车。':'未找到游戏资源，请在设置中确认游戏目录。');
   }
   const result=V.proof.pending(c)||await adapter.build({project:p,model:c.model,inputs:c.inputs,progress:s=>$('#busy span').textContent=s});
   if(!await c.installCandidate(result))return;
   if(result.catalog)c.table={data:result.catalog,key:result.key,tune:JSON.stringify(V.tuneValues(p))};
   if(c.tab!=='guide')c.tabTo('export');
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   await prepared(c);
 },'正在制作车辆…');
 async function install(mode){
   const p=D.candidate;
   if(!p)return;
   const stage=mode==='stage';
   const openHost=mode==='host'&&host&&!host.hostOpen;
   if((stage?!p.canStage:!p.canInstall)||mode==='host'&&!openHost||direct&&(mode!=='only'&&!openHost||p.soundVolume&&!hostSession))throw Error('安装条件已改变，请重新检查。');
   $('#busy span').textContent=stage?'正在保存车辆与工程…':'正在备份、安装并核对文件…';
   const result=await call('garage.install',{sha256:p.sha256,stage});
   D.candidate=null;
   await call('transfer.clear');
   await D.garage(result.message);
   if(openHost)return D.openHost(host,result.message);
   if(mode==='launch')await D.launch(p.id);
 }
 function browse(){
   const el=document.createElement('input');el.type='file';el.accept='.viCAR,.zip';
   el.onchange=()=>{if(el.files[0])D.import(el.files[0])};el.click();
 }
 Object.assign(D,{preview,label,inspect,send,import:file=>work(()=>importPackage(file),'正在读取车辆包…')});
 Object.assign(actions,{install,browse,fixprofile:()=>{D.returnCandidate={context:originalModel};return D.settings()},
   recheck:()=>inspect(originalModel),viewsource:()=>show3D(true),viewnative:()=>show3D(false),
   viewbadge:async()=>{
     await show3D(false);
     const id=packageModel?.badgeAtlas?.choices[0]?.id;
     if(id)viewer?.focusParts([id],'front');
   },share:()=>D.share(originalModel)});
})();
