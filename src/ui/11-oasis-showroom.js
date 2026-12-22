(()=>{
 'use strict';
 const V=globalThis.VW,{esc,icon,modal,$}=V.ui;
 const t=(zh,en)=>V.i18n.locale==='en'?en:zh;
 const modes=()=>[t('跟随电脑','Automatic'),t('日出','Sunrise'),t('正午','Noon'),t('日落','Sunset'),t('傍晚','Evening')];
 const quality=()=>[t('兼容','Compatible'),t('流畅','Smooth'),t('高画质','High'),t('极致','Ultra')];
 V.ui.showroomSettings=()=>{
   const {prefs,phases,tiers,set}=V.ui.room;
   const group=(id,label,keys,labels)=>`<fieldset><legend>${label}</legend><div>
     ${keys.map((key,i)=>`<button type="button" data-setting="${id}" data-key="${key}" aria-pressed="${prefs[id]===key}">${labels[i]}</button>`).join('')}</div></fieldset>`;
   modal(t('展厅设置','Showroom settings'),`<div class="os-settings" translate="no">
     ${group('time',t('展厅时间','Lighting'),phases,modes())}
     <p>${t('按本地时间切换。05 时日出，09 时正午，16 时日落，19 时傍晚。','Local time changes at 05:00, 09:00, 16:00 and 19:00.')}</p>
     ${group('quality',t('渲染画质','Rendering quality'),tiers,quality())}
     <p data-description></p>
     ${V.desktop?.available?V.ui.btn('desktop:settings',t('启动配置','Game setup'),'settings-2','light'):''}</div>`);
   const panel=$('#dialog .os-settings');
   const update=()=>{
     for(const b of panel.querySelectorAll('[data-setting]'))b.setAttribute('aria-pressed',String(prefs[b.dataset.setting]===b.dataset.key));
     panel.querySelector('[data-description]').textContent=[
       t('关闭光线追踪。适合核显或不支持光追的设备。','Ray tracing off. For integrated or older graphics.'),
       t('开启光追，优先保证旋转流畅。','Ray-traced reflections tuned for smooth interaction.'),
       t('开启光追，增强车漆反射和地面倒影。','Ray tracing with refined body and floor reflections.'),
       t('多次反射与精细采样，对显卡要求较高。','Multi-bounce ray tracing and fine sampling. More demanding on the GPU.')
     ][tiers.indexOf(prefs.quality)];
   };
   for(const b of panel.querySelectorAll('[data-setting]'))b.onclick=()=>{set(b.dataset.setting,b.dataset.key);update()};
   const settings=panel.querySelector('[data-do]');if(settings)settings.onclick=()=>$('#dialog').close();
   update();
 };
 V.ui.showroom=root=>{
   const sample=V.demo.sample,{room}=V.ui;
   const colors=[['#ffffff','白色','White'],['#90d740','原车绿','Original green'],['#e3ddd4','珍珠银','Pearl silver'],['#fe5b2d','熔岩橙','Lava'],['#193b36','松石绿','Pine'],['#22242b','石墨黑','Graphite']];
   let color,view,spin=false,open=false,disposed=false;
   root.innerHTML=`<canvas class="os-vehicle" tabindex="0" aria-label="${t('左右拖动转盘，或使用左右方向键','Rotate the platform by dragging horizontally or using the left and right arrow keys')}"></canvas>
     <div class="os-status" role="status">${t('正在准备展车…','Preparing car…')}</div>
     <div class="os-carbar">
      <div class="os-model"><button type="button" data-spin aria-pressed="false">${icon('rotate-ccw',17)} <b>Tushek AEON E</b></button>
        <button type="button" class="os-credit">${sample.author} · CC BY 4.0</button></div>
      <div class="os-colors">${colors.map(([hex,cn,en],i)=>`<button type="button" aria-pressed="${i===0}" title="${esc(t(cn,en))}" aria-label="${esc(t(cn,en))}" data-color="${hex}" style="--chip:${hex}" disabled></button>`).join('')}</div>
      <button type="button" data-door aria-pressed="false" disabled>${icon('car')}<span>${t('开门','Open doors')}</span></button>
      <button type="button" data-do="oasis-demo">${sample.available()?t('编辑样车','Edit sample'):t('选择样车文件','Choose sample GLB')} ${icon('arrow-right',17)}</button>
     </div>`;
   const q=s=>root.querySelector(s),canvas=q('canvas'),status=q('.os-status'),toggle=q('[data-spin]'),door=q('[data-door]');
   V.ui.showroomDemo=()=>sample.open(undefined,color);
   q('.os-credit').onclick=()=>modal(sample.name,`<div class="os-sources" translate="no"><p>${t('模型作者','Model by')}　${sample.author}</p>
     <p>${t('基于《Asphalt Legends》的车辆模型。','Based on the Asphalt Legends vehicle model.')} 3D Models Destination · @amogusstrikesback2</p>
     <p>${t('已转换为 GLB，校正尺寸、材质和分件，配置独立新增车辆。','Converted to GLB with corrected scale, materials and part assignments. Set up as an independent vehicle.')}</p>
     <a href="${sample.url}" target="_blank" rel="noopener noreferrer">Sketchfab ↗</a>　<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0 ↗</a></div>`);
   const setSpin=value=>{
     spin=value;toggle.setAttribute('aria-pressed',String(spin));
     toggle.title=spin?t('暂停旋转','Pause rotation'):t('自动旋转','Auto rotate');
     toggle.setAttribute('aria-label',sample.name+' · '+toggle.title);view?.setSpin(spin);
   };
   function reset(message){
     status.hidden=false;status.textContent=message;
     q('.os-colors').hidden=door.hidden=true;toggle.disabled=true;
   }
   async function start(){
     if(!sample.available()){reset(t('选择 AEON E 的 GLB 或 OASIS 工程。','Choose an AEON E GLB or OASIS project.'));return}
     try{
       view=V.ui.oasisRenderer(canvas,{quality:room.prefs.quality,time:room.phase(),onDrag:()=>setSpin(false)});
       setSpin(true);
       room.sync=(phase,quality)=>{view.setTime(phase);view.setQuality(quality)};
       const model=V.model.parse(sample.source());
       const result=await view.load(model,{front:'+Z',color:colors[0][0]});
       if(disposed)return;
       status.hidden=true;door.disabled=!result.hasDoors;
       toggle.disabled=false;
       for(const b of root.querySelectorAll('[data-color]')){
         b.disabled=!result.hasPaint;
         b.onclick=()=>{
           color=b.dataset.color;view.setColor(color);
           if(color===colors[0][0])color=undefined;
           for(const c of root.querySelectorAll('[data-color]'))c.setAttribute('aria-pressed',String(b===c));
         };
       }
     }catch(error){
       if(!disposed){console.warn(error);reset(t('无法显示 3D 展厅，仍可导入和编辑。','3D preview unavailable. You can still import and edit.'))}
     }
   }
   toggle.disabled=true;toggle.onclick=()=>setSpin(!spin);
   door.onclick=()=>{
     open=!open;door.setAttribute('aria-pressed',String(open));view.setOpen(open);
     door.querySelector('span').textContent=open?t('关门','Close doors'):t('开门','Open doors');
   };
   let frame;
   const schedule=()=>{
     cancelAnimationFrame(frame);
     if(!V.ui.foreground.stage)return;
     frame=requestAnimationFrame(()=>{
       if(disposed||!V.ui.foreground.stage)return;
       window.removeEventListener('oasis-stage',schedule);
       start();
     });
   };
   window.addEventListener('oasis-stage',schedule);schedule();
   return ()=>{disposed=true;window.removeEventListener('oasis-stage',schedule);cancelAnimationFrame(frame);delete room.sync;delete V.ui.showroomDemo;view?.dispose()};
 };
})();
