// Separate from #dialog so that a car picker can stay open underneath.
(()=>{
 'use strict';
 const V=globalThis.VW,t=(zh,en)=>V.i18n.locale==='en'?en:zh;
 const P=V.thumbnails;
 if(!P)return;
 window.addEventListener('DOMContentLoaded',()=>{if(!V.desktop?.available)P.restoreWeb()},{once:true});
 const get=async(dir,parts)=>{
   try{
     for(const name of parts.slice(0,-1))dir=await dir.getDirectoryHandle(name);
     return await (await dir.getFileHandle(parts.at(-1))).getFile();
   }catch{return null}
 };
 async function folder(){
   let dir=await window.showDirectoryPicker({mode:'read',id:'oasis-vehicle-previews'});
   const load=async d=>({levels:await get(d,['levels.rpf']),ui:await get(d,['data','ttdb','ui','ttdb_ui.ttpf'])});
   const files=await load(dir);
   if(files.ui||files.levels)return files;
   try{dir=await dir.getDirectoryHandle('Game');return await load(dir)}catch{return files}
 }
 function pickFolder(){
   if(window.showDirectoryPicker)return folder();
   return new Promise((resolve,reject)=>{
     const input=document.createElement('input');
     input.type='file';input.webkitdirectory=true;input.multiple=true;
     input.oncancel=()=>reject(new DOMException('Cancelled','AbortError'));
     input.onchange=()=>{
       const files={};
       for(const f of input.files){
         const key=f.webkitRelativePath.split('/').slice(1).join('/').replace(/^game\//i,'').toLowerCase();
         if(key==='levels.rpf')files.levels=f;
         if(key==='data/ttdb/ui/ttdb_ui.ttpf')files.ui=f;
       }
       resolve(files);
     };
     input.click();
   });
 }
 V.ui.localPictures=()=>{
   if(document.querySelector('#os-pictures'))return;
   const desktop=V.desktop?.available,d=document.createElement('dialog');
   d.id='os-pictures';d.setAttribute('translate','no');d.setAttribute('aria-labelledby','os-pictures-title');
   d.innerHTML=`<header><h2 id="os-pictures-title">${t('车辆预览','Vehicle previews')}</h2>
    <button class="button tool" type="button" aria-label="${t('关闭','Close')}">${V.ui.icon('x')}</button></header>
    <section><div class="op-total"><strong></strong><span></span></div>
    <progress aria-labelledby="os-pictures-title" max="327"></progress>
    <div class="op-categories"><span></span><span></span></div>
    <p class="op-note"></p><p class="op-error" role="status" hidden></p>
    <div class="op-actions"><button type="button" class="button light op-retry">${t('补齐预览','Retry missing')}</button>
    <button type="button" class="button primary op-folder">${t('选择游戏目录','Choose game folder')}</button></div></section>`;
   const q=s=>d.querySelector(s),choose=q('.op-folder'),retry=q('.op-retry'),error=q('.op-error');
   function update(){
     const s=P.status(),waiting=s.phase==='waiting',partial=s.phase==='partial';
     q('.op-total strong').textContent=({
       waiting:t('等待游戏目录','Waiting for game folder'),loading:t('正在读取缓存','Loading local cache'),
       generating:t('正在生成预览','Generating previews'),paused:t('已暂停，回到窗口后继续','Paused until the window is active'),
       partial:t('部分预览尚未生成','Some previews are missing'),ready:t('全部预览已就绪','All previews ready')
     })[s.phase];
     q('.op-total span').textContent=s.ready+' / '+s.total;
     q('progress').max=s.total;q('progress').value=s.ready;
     q('.op-categories span').textContent=t('游戏菜单','Game menu')+'　'+s.menu+' / 279';
     q('.op-categories span:last-child').textContent=t('原车模型','Stock models')+'　'+s.model+' / 48';
     const details=waiting?t('选择包含 levels.rpf 的游戏目录。首次生成后，预览图会缓存在本机。','Choose the game folder containing levels.rpf. Previews are cached on this device.'):
       partial?t('可继续选车。请确认游戏版本和文件完整性，缺图时会显示分类图标。','You can still choose a vehicle. Check the game version and files. Missing pictures use category icons.'):
       s.phase==='ready'?t('预览图仅保存在本机，下次打开会自动读取。','The local cache loads automatically next time.'):
       t('可以关闭此窗口继续制作。切到其他应用时暂停，回来后自动继续。','You can close this panel and keep editing. Previews pause when you switch apps and resume on return.');
     q('.op-note').textContent=s.persistent?details:t('当前无法保存本地缓存。预览图仅在本次使用期间可用。','Local storage unavailable. Previews are available for this session only.');
     retry.hidden=!partial||(!desktop&&!s.hasMenu&&!s.hasModels);
     choose.hidden=desktop&&!waiting&&!partial;
     q('.op-actions').hidden=choose.hidden&&retry.hidden;
   }
   d.querySelector('header button').onclick=()=>d.close();
   choose.onclick=async()=>{
     if(desktop){
       d.close();document.querySelector('#dialog[open]')?.close();
       return V.desktop.open('chooseGame');
     }
     try{
       const files=await pickFolder();
       if(files.levels?.size!==76155065056&&files.ui?.size!==845115648)throw Error('No compatible sources');
       error.hidden=true;
       P.load(files,{web:true,retry:true});
     }catch(e){
       if(e.name==='AbortError')return;
       error.hidden=false;
       error.textContent=t('未找到可读取的 1.0.2.1 游戏资源，请重新选择游戏目录。','No readable 1.0.2.1 game resources found. Choose the game folder again.');
     }
   };
   retry.onclick=async()=>{
      try{if(desktop)await V.desktop.refresh(true);else P.retryWeb()}
      catch{error.hidden=false;error.textContent=t('无法读取游戏目录','Could not read the game folder')}
   };
   document.body.append(d);
   window.addEventListener('oasis-thumbnails',update);
   d.addEventListener('close',()=>{window.removeEventListener('oasis-thumbnails',update);d.remove()},{once:true});
   update();d.showModal();
 };
})();
