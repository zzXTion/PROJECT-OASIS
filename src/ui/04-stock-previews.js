// Update thumbnails in place. Never redraw a picker or commit the user's
// selection when the background cache changes.
(()=>{
 'use strict';
 const V=globalThis.VW,{icon,esc}=V.ui;
 const t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
 const statusButton='<button type="button" class="gallery-local" translate="no" disabled></button>';
 function art(row){
   return '<span class="vehicle-art">'+(V.ui.silhouette?.(row)||icon('car',42))+
     '<small>'+t('分类示意','Category')+'</small></span>';
 }
 function compact(row){
   return '<span class="stock-preview" data-stock-preview="'+esc(row.id)+'" aria-hidden="true">'+art(row)+'</span>';
 }
 function show(slot){
   const id=slot.dataset.stockPreview,url=V.thumbnailURL(id);
   if((slot.dataset.previewUrl||'')===url)return;
   slot.dataset.previewUrl=url;
   slot.classList.remove('loaded');
   slot.querySelector('img')?.remove();
   slot.querySelector('.model-tag')?.remove();
   if(!url)return;
   const model=V.thumbnailKind(id)==='model',img=new Image(512,256);
   if(model){
     const badge=document.createElement('span');
     badge.className='model-tag';
     badge.textContent=t('原车模型 · 仅车身','Body only');
     slot.append(badge);
   }
   img.alt=slot.classList.contains('vehicle-thumb')?
     V.vehicles.get(id).name+' · '+(model?t('原车模型，仅车身','Stock body only'):t('游戏菜单原图','Game menu')):'';
   img.decoding='async';
   if(slot.closest('.os-cars'))img.loading='lazy';
   img.onload=()=>{if(img.parentElement===slot&&img.naturalWidth)slot.classList.add('loaded')};
   img.onerror=()=>{
     if(img.parentElement!==slot)return;
     img.remove();slot.querySelector('.model-tag')?.remove();
   };
   slot.prepend(img);img.src=url;
 }
 function progress(button,state){
   const {phase,ready,total}=state;
   const label={
     waiting:t('选择游戏目录后生成预览','Select a game folder for previews'),
     loading:t('读取本地预览','Loading previews'),
     generating:t('生成预览','Creating previews'),
     paused:t('预览已暂停','Previews paused'),
     partial:t('部分预览缺失','Some previews unavailable'),
     ready:t('本地预览','Local previews')
   }[phase];
   const title=phase==='waiting'?label:label+' · '+ready+' / '+total;
   if(button.textContent!==title)button.textContent=title;
   button.disabled=!V.ui.localPictures||!['waiting','partial'].includes(phase);
 }
 function watch(root,button,dialog){
   const visible=new Set();
   let phase;
   const prioritize=()=>{
     if(visible.size)V.thumbnails.prioritize([...visible].map(slot=>slot.dataset.stockPreview));
   };
   const observer=new IntersectionObserver(entries=>{
     for(const e of entries){
       if(e.isIntersecting&&root.contains(e.target))visible.add(e.target);
       else visible.delete(e.target);
     }
     prioritize();
   });
   function update(){
     const state=V.thumbnails.status();
     if(button)progress(button,state);
     for(const slot of root.querySelectorAll('[data-stock-preview]'))show(slot);
     if(phase!==state.phase){
       phase=state.phase;
       if(phase==='generating')prioritize();
     }
   }
   function refresh(){
     observer.disconnect();visible.clear();
     update();
     for(const slot of root.querySelectorAll('[data-stock-preview]'))observer.observe(slot);
   }
   function dispose(){
     observer.disconnect();visible.clear();
     window.removeEventListener('oasis-thumbnails',update);
     if(button)button.onclick=null;
   }
   if(button)button.onclick=()=>V.ui.localPictures();
   window.addEventListener('oasis-thumbnails',update);
   dialog?.addEventListener('close',dispose,{once:true});
   return {refresh,dispose};
 }
 V.ui.stockPreviews={statusButton,art,compact,watch};
})();
