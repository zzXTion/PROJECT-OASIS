(() => {
 'use strict';
 const V=globalThis.VW,D=V.desktop,{esc,$}=V.ui;
 if(!D.available)return;
 const {btn}=D;
 const localNote='独立车库会复制所选环境的运行文件，原目录保持不变。';
 const packageNote=t=>t.needD3D===false?'将下载并核验 VISE 0.9.0，沿用本机的 Direct3D 12。':
   '将下载并核验 VISE 0.9.0 和 Direct3D 12，在新车库启用原生模组并安装 F4 菜单。';
 function picker(key,name,values,selected,prefix='dw'){
   return `<label class="dw-label">${name}<select id="${prefix}-${key}">${values.filter(Boolean).map(([id,text])=>
     `<option value="${id}" ${id===selected?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
 }
 function savePicker(t,quick=false){
   const ask=!t.existing||(quick&&!t.trialSave);
   return picker('save','游戏存档',[
      ask&&['','请选择存档方式'],
      t.existing&&['keep',t.trialSave?'保留当前试车进度':'保留当前空存档'],
      t.garageSave&&['garage','继承其他车库进度 · VODKA '+t.garageVersion+' · '+t.garageSave],
      t.hasSave&&['inherit','继承原配置存档 · '+t.sourceSave],
      (!quick||!t.existing)&&['fresh','新建存档，从新游戏开始'],
      !quick&&t.previousSave&&['previous','切回上一份进度'+(t.previousTime?' · '+t.previousTime:'（空存档）')]
   ],ask?'':'keep',quick?'qs':'dw');
 }
 function garageInfo(t){
   const warning=t.garageSkipped?'<p class="dw-warn">已跳过无法安全复制的存档。请核对来源和时间。</p>':'';
   return warning+(t.garageSave?`<p>其他车库可复制的最新进度 · VODKA ${esc(t.garageVersion)}<br>${esc(t.garageSave)}<br>只复制一次存档，之后分开保存。</p>
     <details><summary>查看存档来源</summary><p translate="no">${esc(t.garageData)}</p></details>`:'');
 }
 async function choices(p,linked){
   if(p.hasLauncher&&p.hasGame&&p.compatible&&!D.launcherPaired(p)&&!D.canBootstrap(p))
     return {html:'<h2>核对启动器设置</h2><p>已找到游戏和启动器。</p><p>请核对启动器设置，关闭启动器后重新检测。</p>'};
   if(!D.launcherPaired(p)&&!D.canBootstrap(p))
     return {html:'<h2>试车环境</h2><p>普通模型替换只需 VISE。独立新增和贴图需要完整的 1.0.2.1 游戏目录。</p><p>创建独立车库前，请先选择启动器或 VISE 目录。</p>'};
   if(!p.canIsolate&&!(p.isolated&&p.ready&&!p.locked)){
     return {html:'<h2>试车环境</h2><p>请检查游戏和 VISE 目录。</p>'};
   }
   let t;
   try{t=linked||await D.call('profile.trial')}catch(e){return {html:'<h2>试车环境</h2><p class="dw-warn">'+esc(e.message)+'</p>'}}
   const existing=t.existing,blocked=p.running||p.launcherOpen;
   const warm=picker('warm','启动预热',[
      existing&&['keep','保留当前试车缓存'],
      t.hasWarm&&['inherit','优先复用原配置缓存'],
      ['fresh','重新预热'],
      t.previousWarm&&['previous','切回上一次的缓存']
   ],existing?'keep':t.hasWarm?'inherit':'fresh');
   const save=savePicker(t);
   const stats=t.stats,r=t.reuse;
   const evidence=r?`上次启动 · 着色器命中 ${r.hits}，未命中 ${r.misses} · 管线复用 ${r.loaded}，新建 ${r.made}`:'暂无匹配本次配置的启动记录，尚不能确认缓存命中。';
   const intro=existing?`试车存档　${esc(t.trialSave||'尚无进度')}<br>预热缓存　${t.trialWarm?'已检测到':'未检测到可复用文件'}<br>${evidence}<br>切换进度时保留已有的个人设置。`:
     '预热缓存可单独选择。';
   const path=value=>`<span translate="no">${esc(value)}</span>`;
   return {t,html:`<h2>试车预热与存档</h2>${D.canBootstrap(p)?'<p>'+D.bootstrapNote+'</p>':''}<p>${intro}</p>
     ${t.source?`<p>来源　${path(t.source)}<br>原存档　${esc(t.sourceSave||'未找到进度')}<br>原缓存　${t.hasWarm?'已检测到':'未检测到可复用文件'}</p>
       <details><summary>核对来源与设置</summary><p>启动器　${path(t.sourceConfig)}<br>原存档　${path(t.sourceData)}<br>原缓存　${path(t.sourceCache)}
         ${t.trialCache?'<br>试车缓存　'+path(t.trialCache):''}</p>
         ${stats?`<p>原配置中识别到 ${stats.launcher} 项启动器设置与 ${stats.picture} 项游戏设置。${stats.bindings?'已找到独立键位文件。':'未找到可复制的键位文件。'}</p>`:''}</details>
       ${!t.hasSave&&!t.garageSave?'<p class="dw-warn">没有找到完整存档。请核对原启动器与存档目录，或选择新建存档。</p>':''}`:
       t.garageSave?'':'<p>未找到匹配的原配置，暂时不能从原配置复制。</p>'}
     ${t.canLink&&p.saved?btn('trialSource','选择原启动器继承存档','folder-open','soft'):''}
     ${t.link?'<p>确认后记住此来源，可再点「补齐原设置」。</p>':''}
     ${garageInfo(t)}${save}<p id="dw-save-note"></p>
     ${warm}<p id="dw-warm-note"></p>
     ${!existing?'<p>'+localNote+(t.packages?packageNote(t):'')+'</p>':''}
     ${blocked?`<p class="dw-warn">请先退出${p.running?'游戏':''}${p.running&&p.launcherOpen?'和':''}${p.launcherOpen?esc(D.launcherName(p)):''}，再点「重新检测」。</p>`:''}
     ${btn('isolate',t.link?'关联来源并应用选择':existing?(p.isolated?'应用试车设置':'使用已有试车配置'):t.packages?'一键准备试车环境':'创建独立试车配置','folder-plus','primary wide',blocked)}
     ${blocked?btn('detect','重新检测','scan-line','wide'):''}`};
 }
 function bind(p,t){
   if(!t)return;
   const warm=$('#dw-warm'),save=$('#dw-save'),apply=$('[data-work="isolate"]');
   const left=$('[data-work="save"]'),startWarm=warm.value,startSave=save.value;
   function changed(){
     $('#dw-warm-note').textContent={
       keep:t.hasWarm?'本次不更换缓存。':'保留试车环境。原配置暂无可复用缓存。',
       inherit:'复制着色器和管线缓存，可能需要数 GB 空间和几分钟。'+(t.romaBindings?'从车库启动时沿用 75 号的着色器绑定设置。':'')+(t.mismatch?'两套环境上次的着色器标识不同，仍可能重新预热。':'不兼容或缺失的部分仍需预热。'),
       fresh:'下次从空缓存开始预热，首次进入游戏可能较慢。'+(t.existing?'旧缓存会保留。':t.hasWarm?'':'未找到可复制的原缓存。'),
       previous:'切回上一次使用的缓存，保留当前缓存。'
     }[warm.value];
     $('#dw-save-note').textContent={
       '':t.hasSave||t.garageSave?'可复制原进度，也可以从新游戏开始。原存档不变。':'选择新建存档，或更改原启动器目录。',
       keep:'继续当前试车进度，不同步原存档。',
       garage:(t.trialSave&&t.trialSave>t.garageSave?'当前试车进度更新。':'')+'只复制一次存档，之后分开保存。'+(t.existing?'可切回当前进度。':''),
       inherit:(t.trialSave&&t.trialSave>t.sourceSave?'当前试车进度更新。':'')+'复制一次原进度，之后分开保存。画面设置单独保留。'+(t.existing?'可切回当前进度。':''),
       fresh:t.existing?'切换到空存档，原存档和当前进度均保留。':'试车将从新游戏开始，原存档不变。',
       previous:'切回上一份试车进度，当前进度会保留。'
     }[save.value];
     apply.disabled=p.running||p.launcherOpen||!save.value||(!t.link&&p.saved&&p.isolated&&save.value==='keep'&&warm.value==='keep');
     if(left)left.disabled=!p.hasGame||t.link||warm.value!==startWarm||save.value!==startSave;
     const merge=$('[data-work="mergePreferences"]');
     if(merge)merge.disabled=!left||left.disabled;
   }
   warm.onchange=save.onchange=changed;changed();
 }
 async function applyTrial(p,t){
   const warm=$('#dw-warm'),save=$('#dw-save');
   if(!p||!t||!warm||!save)throw Error('请先重新检测试车配置。');
   if(!save.value)throw Error('请选择存档方式。');
   const prompt=[t.existing?'切换或更新独立试车配置？':'创建独立试车配置？',
     t.sourceConfig?'来源　'+t.sourceConfig:'',
     t.link?'确认后记住此来源，可再点「补齐原设置」。':'',
     save.value==='garage'?'查看存档来源 · VODKA '+t.garageVersion+' · '+t.garageSave+'\n'+t.garageData:'',
     D.canBootstrap(p)?D.bootstrapNote:'',!t.existing?localNote:'',t.packages?packageNote(t):'',
     '预热　'+warm.selectedOptions[0].textContent,'存档　'+save.selectedOptions[0].textContent,
     warm.value==='inherit'?$('#dw-warm-note').textContent:'',
     save.value==='inherit'?'将复制 '+t.source+' 在 '+t.sourceSave+' 的存档。':'',
     t.existing?'保留原进度与缓存，应用后可切回上一份。':'不改动原存档，之后试车进度独立保存。'].filter(Boolean).join('\n');
   if(!confirm(prompt))return null;
   $('#busy span').textContent=t.packages?'正在核验 VISE 和 Direct3D 12，准备独立试车环境…':warm.value==='inherit'?'正在复制并核对预热缓存，可能需要几分钟…':'正在核对试车环境和存档…';
   return D.call('profile.isolate',{token:t.token,warm:warm.value,save:save.value});
 }
 D.trial={choices,bind,applyTrial,savePicker,garageInfo};
})();
