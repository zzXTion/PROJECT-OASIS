(()=>{
 'use strict';
 const V=globalThis.VW,{icon,modal}=V.ui;
 const t=(zh,en)=>V.i18n.locale==='en'?en:zh;
 V.ui.gameImportGuide=()=>{
   modal(t('将车辆导入游戏','Import a vehicle into the game'),`<div class="os-import-guide" translate="no">
     <p>${t('安装前请备份存档，退出游戏和正在使用的启动器。','Back up your save, then close the game and any open launcher.')}</p>
     <section>
       <h3>${icon('car',21)}${t('用 OASIS 一键导入','One-click import with OASIS')}</h3>
       <p>${t('在 Windows 首页点「使用已有 VISE」，选择包含 vise_core.dll 和 plugins/vise-vfs.asi 的目录。普通模型替换只需 VISE。独立新增和贴图需要完整的 1.0.2.1 游戏目录。','On the Windows home screen, select Use existing VISE. Choose the folder with vise_core.dll and plugins/vise-vfs.asi. Model-only replacements need only VISE. For add-ons or textures, also choose the complete 1.0.2.1 game folder.')}</p>
       <p>${t('保留「自动同步 VISE 菜单」勾选并保存，按下方步骤入库或安装替换包。按原方式重启游戏后按 F4 或 Insert 检查。其他兼容菜单可按车型编号找车。','Keep Auto-sync VISE menu selected, save and add a car or install a replacement as described below. Restart the game as usual and check with F4 or Insert. In another compatible menu, look up the vehicle ID.')}</p>
       <ul>
         <li><b>${t('独立新增','Add new')}</b>
           ${t('在网页版点「保存作品」。用 Windows 版的「打开作品」载入 .oasis，点「检查与生成」→「生成并检查」→「独立新增」。核对编号后点「将成品加入车库」。相同编号会更新已有车辆。','Select Save project on the web. In Windows, use Open project to load the .oasis file. Select Build & check in the toolbar and again in the panel. Choose Add new, check the ID, then select Add this build to garage. A matching ID updates the existing car.')}</li>
         <li><b>${t('替换原车','Replace')}</b>
           ${t('用首页的「导入车包」打开替换 ZIP。核对目标车型和冲突后，点「安装车辆」或「仅安装」。','Open the replacement ZIP with Import package on the home screen. Check the target and conflicts, then select Install vehicle or Install only.')}</li>
       </ul>
       <p>${t('若使用 VODKA 配置，从「我的车库」打开启动器，手动点 Play 进入游戏。按 F4 →「新增载具」找独立新车。替换车按原车名查找。独立车请暂时避开改装店，以免闪退。','For VODKA profiles, open the launcher from My Garage and click Play. For add-ons, press F4 and choose Add-on vehicles. Find replacements under the stock name. Avoid mod shops with add-ons due to a known crash.')}</p>
     </section>
     <section>
       <h3>${icon('folder-open',21)}${t('手动导入','Manual import')}</h3>
       <p>${t('仅适用于已启用 VISE 0.9.0 流式加载的单机环境和纯模型替换包。独立车的 -offline.zip 不能直接安装，请按上方步骤使用 .oasis。','For model-only replacements in an offline profile with VISE 0.9.0 streaming enabled. You cannot install an -offline.zip directly. Use the .oasis project as described above.')}</p>
       <ol>
         <li>${t('在网页版点「检查与生成」→「生成并检查」。选「替换原车」和目标车型，点「生成替换包并检查」→「保存替换包」。','On the web, select Build & check in the toolbar and again in the panel. Choose Replace, pick the stock car, then select Build & check replacement → Save ZIP.')}</li>
         <li>${t('解压 -vise-replace.zip。若含 badges/ 贴图目录，请改用上方的 OASIS 导入。','Extract the -vise-replace.zip file. If it contains a badges/ texture folder, use the OASIS method above.')}</li>
         <li>${t('打开 VISE 的流式加载目录，默认为 mods/stream/。先检查有无同名模型，如有冲突就停止。将包内 mods/stream/ 下的车型文件夹连同三份 .zft 复制到这里。','Open your VISE streaming folder. The default is mods/stream/. Stop if another mod uses the same model names. Copy the vehicle folder with all three .zft files from the package’s mods/stream/ into this folder.')}</li>
       </ol>
       <div class="os-import-path">${t('以 emerus 为例','Example for emerus')}<code>mods/stream/emerus/emerus.zft</code></div>
       <p>${t('手动启动游戏，按原车名找车。要恢复原车，退出游戏和启动器后，只移出本次添加的车型文件夹。','Start the game manually and look for the stock car by name. To undo, close the game and launcher and move only the folder you added out of mods/stream/.')}</p>
     </section>
   </div>`);
 };
})();
