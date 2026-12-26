// Only the desktop host can verify a release or supply an installation candidate.
(()=>{
 'use strict';
 const V=globalThis.VW,{$,icon,esc,modal}=V.ui;
 const en=V.i18n.locale==='en',t=(zh,english)=>en?english:zh;
 // Keep the installed release readable offline and after an update check.
 // The shorter feed summary belongs only to the available update.
 const title=t('车身分件、全车试灯与内饰选材','Parts, lighting and cabin finishes');
 const sections=[
   [t('给车起名','Name your vehicle'),
    t('导入新车后，沿用默认车型 ID 或自定义 ID，还可以填写 F4 菜单名称。用同一 ID 入库会更新原车，想保留两个版本请换一个 ID。','When importing an add-on, keep the suggested ID or enter your own. You can also set an F4 menu name. The same ID updates the existing garage entry. Use a new ID to keep both cars.')],
   [t('开门检查分件','Check the parts with the door open'),
    t('工坊会结合接缝和车窗整理门板、内衬和玻璃，并检查前后盖、灯组和轮组。四门车可分别试开两扇后门。内衬留在原地时，选「开门选内衬和饰条」，确认高亮范围后再让它随门移动。门边有缺口时可逐处预览补边。','OASIS uses seams and windows to group doors, liners and glass. It also checks lids, lamps and wheels. Test each rear door separately. If trim stays behind, choose Pick liner or trim with door open and check the highlight before assigning it. Preview optional fills along open edges.')],
   [t('GLB 拆分的局限','When a GLB will not split cleanly'),
    t('画在贴图上的门缝、共用网格和连在一起的灯面可能导致错分或漏分。若点一下就选中半个车身，请在「分件」检查选中的网格。可拆开互不相连的部分。若仍连成一体，需要在建模软件中分件后重新导入。','Painted seams, joined panels and shared lamp surfaces can lead to missing or incorrect assignments. If a click highlights too much, check the selected mesh in Parts. Separate loose pieces there. If the surfaces are still joined, split them in a modelling tool and import the GLB again.')],
   [t('试灯和灯罩改色','Test lights and tint lenses'),
    t('独立新增车辆可参考 147 款原车的灯组。打开「全车试灯」对比日行灯、远近光、转向、倒车和刹车。漏选或选错时可手动圈选灯面。前后灯罩可分别调色和透明度，发光颜色保持不变。实际亮度和照射距离请进游戏确认。','Add-ons can match lights against 147 stock vehicles. Use Test lights to check daytime lights, low and high beams, indicators, reverse and braking. Draw over a missed or incorrect area. Tint front and rear lenses separately without changing the light colour. Check brightness and beam range in game.')],
   [t('车轮和排气','Wheels and exhaust'),
    t('前后轮拱间隙可按毫米调整。自动轮胎模式会尽量保留轮辐间的开孔和可见刹车。自动排气沿管壁寻找出口，请从车尾和侧面核对位置与朝向。','Adjust front and rear wheel gaps in millimetres. Auto tyre selection helps keep brakes visible through open spokes. Exhaust detection follows the pipe walls. Check outlet depth and direction from both the rear and side.')],
   [t('内饰选材与交付','Cabin finishes and delivery'),
    t('独立新增时选择「外观 → 原色图集」。工坊按区域匹配原车材质，尽量保留缝线、车标和屏幕图案。生成时可以接受推荐，或展开「逐项调整内饰」，选择原贴图、原车配色或纯色。修改后请应用、重新生成并保存作品。','For add-ons, choose Paint → Source atlas. OASIS matches stock finishes by region and preserves stitching, badges and displays where possible. During Build & check, keep the recommendations or open Adjust cabin finishes to select a source texture, stock colour or solid colour. Apply edits, rebuild and save your project.')],
   [t('更新已有车辆','Update existing cars'),
    t('升级 F4 菜单时会保留已启用的独立车。软件更新不会重做车库中的车辆。先另存旧作品，检查已有的手动设置，再退出游戏和启动器，按原 ID 重新生成并入库。Windows 版可在公告底部点「补齐缺失文件」，离线补齐程序自带的 DLL、说明和许可文件，不覆盖已有文件。','F4 menu upgrades keep enabled add-ons. Updating the app leaves existing builds in place. Save a copy of your project, review manual assignments, close the game and launcher, then rebuild and install using the original ID. On Windows, use Restore missing files below to restore bundled DLLs, guides and licences offline without overwriting existing files.')]
 ];
 let host=false,checking=false,installing=false,repairing=false,status='',failure='',offer=null,percent=0;
 const busy=()=>checking||installing||repairing;
 let read=false,auto=true,repairNote='';
 try{read=localStorage.getItem('oasis.news.read')===V.version;auto=localStorage.getItem('oasis.news.auto')!=='off'}catch{}
 function mount(root){
   root.innerHTML=`<div class="on-version"><b>NEW</b><span></span></div>
    <div class="on-links"><button type="button" id="os-bulletin" aria-haspopup="dialog">${t('查看公告','Release notes')} ${icon('arrow-right')}</button>
    ${V.desktop.available?'<button type="button" id="os-update"></button>':
      `<button type="button" id="os-import-guide" aria-haspopup="dialog">${icon('book-open')}${t('导入教程','Import guide')}</button>`}</div>`;
   $('#os-bulletin').onclick=show;
   if($('#os-import-guide'))$('#os-import-guide').onclick=V.ui.gameImportGuide;
   if($('#os-update'))$('#os-update').onclick=()=>{
     const next=offer;
     show();
     if(next)install(next);else check(true);
   };
   refresh();
 }
 function refresh(){
   const strip=$('#os-news');
   if(strip){
     strip.querySelector('b').hidden=read&&!offer;
     strip.querySelector('.on-version span').textContent='OASIS '+(offer?.version||V.version);
     const button=$('#os-update');
     if(button){
       button.disabled=busy()||!host;
       button.innerHTML=offer?icon('download')+t('一键更新','Update now'):
         icon('refresh-cw')+ (checking?t('检查中','Checking'):t('检查更新','Check updates'));
       button.title=offer?t('下载并重启 OASIS','Download and restart OASIS'):t('检查正式版','Check for a stable release');
     }
   }
   const panel=$('#dialog[open] .os-updates');
   if(!panel)return;
   const state=panel.querySelector('[role=status]'),action=panel.querySelector('[data-news-install]');
   const label={repaired:repairNote,empty:t('暂未发布可安装的正式版。','No signed release is available yet.'),
     unavailable:t('无法获取或验证更新，请稍后重试。','Could not retrieve or verify the release. Please retry later.'),
     current:t('当前已是最新版本。','You’re up to date.'),
     available:t('安装后将自动重启 OASIS。','OASIS will restart after installation.')};
   if(state){
     state.textContent=failure||(installing?progressText():checking?t('正在检查更新…','Checking for updates…'):
       repairing?t('正在离线补齐缺失文件…','Restoring missing files offline…'):label[status]||'');
     state.classList.toggle('on-error',!!failure||status==='unavailable');
   }
   const box=panel.querySelector('.on-offer');
   box.hidden=!offer;
   if(offer){
     box.querySelector('strong').textContent='OASIS '+offer.version;
     box.querySelector('time').textContent=offer.date+'   ·   '+(offer.size/1e6).toFixed(1)+' MB';
     box.querySelector('p').textContent=en?offer.notesEn:offer.notes;
   }
   const current=panel.querySelector('.on-current');
   if(!current.dataset.initialized){
     current.open=!offer;
     current.dataset.initialized='yes';
   }
   if(!action)return;
   action.hidden=!offer;
   action.disabled=busy();
   action.innerHTML=icon('download')+t('一键更新','Update now');
   panel.querySelector('[data-news-check]').disabled=busy()||!host;
   panel.querySelector('[data-news-repair]').disabled=busy()||!host;
   panel.querySelector('input').disabled=installing||repairing;
   panel.querySelector('progress').hidden=!installing;
   $('#dialog header button').disabled=installing||repairing;
 }
 function show(){
   read=true;
   try{localStorage.setItem('oasis.news.read',V.version)}catch{}
   const log=sections.map(([heading,body])=>
     `<p><strong>${esc(heading)}</strong><br>${esc(body)}</p>`).join('');
   modal(t('更新公告','Release notes'),`<div class="os-updates" translate="no">
     ${V.ui.oasisEngineBrand()}
     <div class="on-heading"><h3>${t('更新公告','Release notes')}</h3><span>${t('当前版本','Installed')}　${V.version}</span></div>
     <div class="on-offer" hidden><div><strong></strong><time></time></div><p></p></div>
     <div class="on-log"><details class="on-current">
       <summary><span>${esc(V.version)}</span>${esc(title)}</summary>${log}
     </details></div>
     <footer>${V.desktop.available?`<progress max="100" value="0" hidden></progress>
       <div role="status" aria-live="polite"></div>
       <div class="on-actions"><label><input type="checkbox" ${auto?'checked':''}> ${t('每天自动检查','Check daily')}</label>
       <button class="button plain" data-news-repair type="button" title="${t('离线补齐缺少的 DLL、说明和许可文件，不覆盖已有文件。','Restore missing DLLs, guides and licences offline. Existing files stay unchanged.')}">${icon('plus',15)}${t('补齐缺失文件','Restore missing files')}</button>
       <button class="button light" data-news-check type="button">${icon('refresh-cw',15)}${t('检查更新','Check now')}</button>
       <button class="button primary" data-news-install type="button" hidden></button></div>`:
       `<div class="on-actions"><span>${t('离线网页版 · 一键更新仅限 Windows 版','Offline web app · One-click updates require Windows')}</span></div>`}</footer>
    </div>`);
   const d=$('#dialog'),checkBtn=d.querySelector('[data-news-check]');
   if(checkBtn){
     checkBtn.onclick=()=>check(true);
     d.querySelector('[data-news-repair]').onclick=repair;
     d.querySelector('[data-news-install]').onclick=()=>install(offer);
     d.querySelector('input').onchange=e=>{
       auto=e.target.checked;
       try{localStorage.setItem('oasis.news.auto',auto?'on':'off')}catch{}
     };
   }
   refresh();
 }
 async function check(manual){
   if(!host||busy())return;
   checking=true;failure='';refresh();
   try{
     const r=await V.desktop.call('update.check',{manual});
     status=r.state;
     offer=status==='available'?r:null;
   }catch{status='unavailable';offer=null}
   finally{checking=false;refresh()}
 }
 async function repair(){
   if(!host||busy()||V.app.editing()||!$('#os-news'))return;
   const d=$('#dialog'),prevent=e=>e.preventDefault();
   d.addEventListener('cancel',prevent);
   repairing=true;failure='';refresh();
   try{
     const {restored}=await V.desktop.call('update.repair',{});
     if(!Number.isSafeInteger(restored)||restored<0)throw Error('Invalid restore count');
     status='repaired';
     repairNote=restored?t(`已补齐 ${restored} 个文件，已有文件未改动。`,`Restored ${restored} ${restored===1?'file':'files'}. Existing files were unchanged.`):
       t('未发现缺失的程序文件。','No bundled files are missing.');
   }catch{
     failure=t('未能补齐文件，请确认程序目录可写后重试。','Could not restore files. Check permissions on the app folder and try again.');
   }finally{
     repairing=false;
     d.removeEventListener('cancel',prevent);
     refresh();
   }
 }
 function progressText(){
   if(percent===100)return t('已验证更新包，正在重启…','Update verified. Restarting…');
   return percent?t('正在下载更新','Downloading update')+'  '+percent+'%':t('正在验证版本信息…','Verifying release…');
 }
 function progress(n){
   if(!installing)return;
   percent=Math.max(0,Math.min(100,n));
   const bar=$('.os-updates progress');
   if(bar){bar.value=percent;$('.os-updates [role=status]').textContent=progressText()}
 }
 async function install(next){
   if(!host||!next||next!==offer||busy()||V.app.editing()||!$('#os-news'))return;
   const d=$('#dialog'),prevent=e=>e.preventDefault();
   d.addEventListener('cancel',prevent);
   installing=true;failure='';percent=0;refresh();progress(0);
   try{
     try{localStorage.setItem('oasis.news.pending',next.version)}catch{}
     await V.desktop.call('update.install',{version:next.version});
     progress(100);
   }catch(e){
     try{localStorage.removeItem('oasis.news.pending')}catch{}
     installing=false;failure=e.message||t('更新失败，请重试。','Update failed. Please retry.');
     d.removeEventListener('cancel',prevent);
     refresh();
   }
 }
 function start(){
   host=true;
   try{
     const pending=localStorage.getItem('oasis.news.pending');
     localStorage.removeItem('oasis.news.pending');
     if(pending===V.version)V.ui.toast(t('已更新至 OASIS ','Updated to OASIS ')+V.version);
   }catch{}
   if(auto)check(false);else refresh();
 }
 V.ui.releases={mount,progress,start};
})();
