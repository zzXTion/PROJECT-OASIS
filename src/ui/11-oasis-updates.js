// Only the desktop host can verify a release or supply an installation candidate.
(()=>{
 'use strict';
 const V=globalThis.VW,{$,icon,esc,modal}=V.ui;
 const en=V.i18n.locale==='en',t=(zh,english)=>en?english:zh;
 const history=[
   ['1.0.3',t('套用原车参数或手动调教','Stock handling or manual tuning'),
    t('在「性能 → 套用原车」按名称或 ID 搜索 170 款四轮陆地载具，预览后点「应用参数」。默认联动原车声浪。入库时继承原厂动力和操控，保留独立车型 ID、车身和轮位。切回「手动调教」即可恢复之前的手调。试车台只提供估算。使用原车模式的车库请用 1.0.3 或更新版本管理。','Under Power → Use stock car, search 170 four-wheel land vehicles by name or ID, preview a car and select Apply settings. Matching audio is on by default. Installed cars inherit stock power and handling while keeping their own ID, body and wheel locations. Switch to Manual to restore your previous tuning. Bench readings are estimates. Manage garages containing stock setups with 1.0.3 or later.')],
   ['1.0.2',t('燃油车回火火焰与降挡调校','Exhaust flames and downshift tuning'),
    t('新燃油车默认使用运动原色火焰和高性能特效。生成时会根据管口位置建立排气骨架。旧工程可在「性能 → 回火火焰」点「应用推荐」，再按原 ID 重新生成并入库。仍可自选颜色。没有排气口时会跳过推荐火焰，纯电车不启用回火。触发时机由游戏决定。降挡候选值会写入车辆，与实际转速的关系尚未确认。模拟降挡转速只影响试车台。','New combustion cars use Sport flames and Performance effects. OASIS builds the exhaust rig from outlet positions. For existing projects, choose Use recommended under Power → Exhaust flame, then rebuild and reinstall with the same ID. Custom colors remain available. Recommended flames require outlets and are disabled for EVs. The game decides when flames appear. The experimental downshift value is written to the car. Its link to actual RPM is unconfirmed. Simulated downshift RPM only affects the test bench.')],
   ['1.0.1',t('性能试车台与原车声浪','Test drive and vehicle audio'),
    t('在「性能」选择燃油或纯电，用屏幕踏板、键盘或手柄试车。Windows 版可从本机游戏读取部分引擎录音，首次使用需确认下载解码器。也可导入录音。燃油车可调整全油门升挡点和换挡延迟，降挡转速仅用于模拟。纯电车使用单挡和电机声浪。独立车辆入库时会绑定所选原车的整套音频配置。','Test combustion and single-speed electric setups with pedals, a keyboard or a controller. Preview supported engine recordings from local game files on Windows after approving a decoder download, or load your own clip. Tune full-throttle upshifts and shift delays. Downshift RPM is preview-only. Desktop installs link add-ons to the selected vehicle’s full audio profile.')],
   ['1.0.0',t('灯面覆盖和手动光源','Improved light coverage and editable sources'),
    t('圆灯和宽灯面的光源分布更均匀。在灯光面板选择灯组，点「编辑光源」即可增删、拖动、精确定位或镜像。可随时恢复原布局。已安装的车需按原 ID 重新生成并入库。兼容原版和扩展车辆贴图库。','Wide and round lenses now have more even coverage. In Lights, select a light function and choose Edit light sources to add, remove, move or mirror emitters. You can restore the original layout. Rebuild and reinstall existing cars under the same ID. Both original and extended vehicle texture pools are supported.')],
   ['0.16.18',t('兼容原版与扩展车辆贴图库','Support for original and extended vehicle textures'),
    t('修复使用原版 1.0.2.1 时，带贴图的车辆生成成功却无法加入车库的问题。工坊会自动识别约 186 MiB 的原版库和约 197 MiB 的扩展库，无需手动替换游戏文件。','Fixed a garage error that prevented vehicles with custom textures from being added on a clean 1.0.2.1 installation. OASIS now recognizes both the original 186 MiB pool and the extended 197 MiB pool automatically. You can keep your existing game files.')],
   ['0.16.17',t('整条尾灯随刹车增亮','Full-width brake lighting'),
    t('连续灯带的发光点更密。默认合并同侧尾灯与刹车灯选区，开灯时整条亮起，刹车时整条增亮。可在灯光面板切回「分开点亮」。已安装的车需重新生成并入库。','Continuous strips use more closely spaced lights. By default the tail and brake areas on each side light up together and brighten under braking. Choose separate control in Lights to keep them independent. Rebuild and reinstall existing cars to apply the change.')],
   ['0.16.16',t('更换 VODKA 时继承存档','Carry saves over to a new VODKA launcher'),
    t('一键配置会显示同一游戏目录下其他车库的最新剧情进度。核对版本和时间后选择复制，两个车库之后各自保存。已有进度默认保留。','Quick setup shows the latest story save in other garages for the same game folder. Check the version and time before copying. Each garage saves separately. Existing progress is kept by default.')],
   ['0.16.15',t('加入 Fluxer 社区','Join the Fluxer community'),
    t('从首页或 Windows 版的「社区车辆」打开邀请链接，联系开发者、提问或分享作品。','Open the Fluxer invite from Home or Community on Windows to ask questions, contact the developer or share your work.')],
   ['0.16.14',t('自动匹配启动器与 VISE','Match launchers to VISE'),
    t('一键配置会读取 VODKA、LARP 和 AmericasLauncher 的路径设置，找到多套配置时由你选择。仅 VODKA 经过实机测试。','Quick setup reads VODKA, LARP and AmericasLauncher paths. Choose the installation you use if several match. Only VODKA has been tested on a real installation.')],
   ['0.16.13',t('自动匹配游戏目录','Automatic game folder matching'),
    t('选择启动器后自动查找完整的游戏目录。多个目录可供选择。首次配置可在独立车库中完成。','Select a launcher to find matching game folders. Choose one if several match. First-time setup can run in a separate garage.')],
   ['0.16.12',t('自动识别启动器和 VISE','Launcher and VISE detection'),
    t('一键配置会查找本机的启动器和 VISE。找到多个配置时，请选择常用的那一套。安装车辆后可直接打开已选启动器，沿用原有设置。','Quick setup finds local launchers and VISE installations. If several match, choose the one you use. After installing a vehicle, open the selected launcher with your existing settings.')],
   ['0.16.11',t('直接使用已有 VISE','Use an existing VISE installation'),
    t('Windows 版可直接选择 VISE 目录安装普通替换车。选择匹配的游戏目录后可安装独立新增车并自动同步 VISE 菜单。请按原方式启动游戏并检查注册。','On Windows, select a VISE folder for basic replacements. Add the matching game folder to install independent vehicles and auto-sync the VISE menu. Start the game as usual and check registration.')],
   ['0.16.10',t('启动器兼容性','Launcher compatibility'),
    t('一键配置会核对启动器、运行程序和游戏路径。若配置不匹配，可仅保存游戏目录，继续制作车辆。','Quick setup checks your launcher, runtime and game paths. If they do not match, you can save just the game folder and keep editing.')],
   ['0.16.9',t('一键配置','Quick setup'),
    t('Windows 版首页新增一键配置。确认游戏和已有启动器目录后，自动准备独立车库并检查 F4 菜单。','Use Quick setup on the Windows home screen to check your game and existing launcher, prepare a separate garage and configure the F4 menu.')],
   ['0.16.8',t('试车依赖','Test drive requirements'),
    t('这一旧版改用已有的本地启动器。当前版本请用「一键配置」选择实际使用的启动器和 VISE。','This earlier release switched to a locally installed launcher. In the current version, use Quick setup to choose your launcher and VISE installation.')],
   ['0.16.7',t('第一人称取点','First-person placement'),
    t('顶部视角栏新增「第一人称」。在「座舱」选择座位或方向盘，点「在模型取点」，就能在车内拖动环视、单击取点。坐高预览改为「杰森」和「露西亚」。','Choose First person next to Top. In Cabin, select a seat or the steering wheel and choose Pick surface. Drag to look around and click to place the anchor. The two seated height previews are now labeled Jason and Lucia.')],
   ['0.16.6',t('更新与公告','Updates and release notes'),
    t('首页可直接查看中英文公告。Windows 版会检查正式版，发现新版本后可一键更新并重启。已有作品和车库无需重新配置。','Read release notes on the home screen. On Windows, check for stable releases and update in one click. Your projects and garage settings carry over.')],
   ['0.16.5',t('车辆生成引擎','Vehicle generation'),
    t('操作指南和「检查与交付」加入引擎标识。已有车包仍可使用。','The guide and Check & deliver now show the engine branding. Existing vehicle packages remain compatible.')],
   ['0.16.4',t('连续灯面与点阵灯','Light strips and individual LEDs'),
    t('在灯光面板切换灯效，圈选后可调灯珠间距。旧车要应用新灯效，请重新生成并入库。','Switch lighting styles and adjust LED spacing. Rebuild and add an existing car to the garage again to apply the new lights.')],
   ['0.16.3',t('本机车辆预览','Local vehicle previews'),
    t('从本机游戏生成最多 327 张原车预览，优先加载当前可见的车辆。','Generate up to 327 previews from local game files. Cars in view load first.')]
 ];
 let host=false,checking=false,installing=false,status='',failure='',offer=null,percent=0;
 let read=false,auto=true,currentNotes='';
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
       button.disabled=checking||installing||!host;
       button.innerHTML=offer?icon('download')+t('一键更新','Update now'):
         icon('refresh-cw')+ (checking?t('检查中','Checking'):t('检查更新','Check updates'));
       button.title=offer?t('下载并重启 OASIS','Download and restart OASIS'):t('检查正式版','Check for a stable release');
     }
   }
   const panel=$('#dialog[open] .os-updates');
   if(!panel)return;
   const state=panel.querySelector('[role=status]'),action=panel.querySelector('[data-news-install]');
   const label={empty:t('暂未发布可安装的正式版。','No signed release is available yet.'),
     unavailable:t('无法获取或验证更新，请稍后重试。','Could not retrieve or verify the release. Please retry later.'),
     current:t('当前已是最新版本。','You’re up to date.'),
     available:t('安装后将自动重启 OASIS。','OASIS will restart after installation.')};
   if(state){
     state.textContent=failure||(installing?progressText():checking?t('正在检查更新…','Checking for updates…'):label[status]||'');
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
   if(currentNotes)current.querySelector('p').textContent=currentNotes;
   if(!current.dataset.initialized){
     current.open=!offer;
     current.dataset.initialized='yes';
   }
   if(!action)return;
   action.hidden=!offer;
   action.disabled=checking||installing;
   action.innerHTML=icon('download')+t('一键更新','Update now');
   panel.querySelector('[data-news-check]').disabled=checking||installing||!host;
   panel.querySelector('input').disabled=installing;
   panel.querySelector('progress').hidden=!installing;
   $('#dialog header button').disabled=installing;
 }
 function show(){
   read=true;
   try{localStorage.setItem('oasis.news.read',V.version)}catch{}
   const log=history.map(([ver,title,notes],i)=>`<details class="${i?'':'on-current'}">
     <summary><span>${ver}</span>${esc(title)}</summary><p>${esc(notes)}</p></details>`).join('');
   modal(t('更新公告','Release notes'),`<div class="os-updates" translate="no">
     ${V.ui.oasisEngineBrand()}
     <div class="on-heading"><h3>${t('更新公告','Release notes')}</h3><span>${t('当前版本','Installed')}　${V.version}</span></div>
     <div class="on-offer" hidden><div><strong></strong><time></time></div><p></p></div>
     <div class="on-log">${log}</div>
     <footer>${V.desktop.available?`<progress max="100" value="0" hidden></progress>
       <div role="status" aria-live="polite"></div>
       <div class="on-actions"><label><input type="checkbox" ${auto?'checked':''}> ${t('每天自动检查','Check daily')}</label>
       <button class="button light" data-news-check type="button">${icon('refresh-cw',15)}${t('检查更新','Check now')}</button>
       <button class="button primary" data-news-install type="button" hidden></button></div>`:
       `<div class="on-actions"><span>${t('离线网页版 · 一键更新仅限 Windows 版','Offline web app · One-click updates require Windows')}</span></div>`}</footer>
    </div>`);
   const d=$('#dialog'),checkBtn=d.querySelector('[data-news-check]');
   if(checkBtn){
     checkBtn.onclick=()=>check(true);
     d.querySelector('[data-news-install]').onclick=()=>install(offer);
     d.querySelector('input').onchange=e=>{
       auto=e.target.checked;
       try{localStorage.setItem('oasis.news.auto',auto?'on':'off')}catch{}
     };
   }
   refresh();
 }
 async function check(manual){
   if(!host||checking||installing)return;
   checking=true;failure='';refresh();
   try{
     const r=await V.desktop.call('update.check',{manual});
     status=r.state;
     offer=status==='available'?r:null;
     if(status==='current'&&r.version===V.version)currentNotes=en?r.notesEn:r.notes;
   }catch{status='unavailable';offer=null}
   finally{checking=false;refresh()}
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
   if(!host||!next||next!==offer||checking||installing||V.app.editing()||!$('#os-news'))return;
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
