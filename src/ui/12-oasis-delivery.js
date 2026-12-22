(()=>{
 'use strict';
 const V=globalThis.VW,{esc,icon,modal,download,toast,$}=V.ui;
 const t=(zh,en)=>V.i18n.locale==='en'?en:zh;
 V.ui.oasisDelivery=({el,results,installable,locked,get,lock})=>{
   results.innerHTML=`<h3>${t('怎么使用这辆车？','How will you use this car?')}</h3>
     <div class="os-options"><button data-use="new" class="os-action" type="button">${icon('plus',16)}${t('独立新增','Add new')}</button>
     <button data-use="swap" class="os-action" type="button">${icon('arrow-left-right',16)}${t('替换原车','Replace')}</button></div>
     <div class="os-new"><p>${t('保留所有原车，单独生成新车。暂时避开改装店，有闪退记录。','Keep stock cars. Avoid mod shops with independent vehicles due to a known crash.')}</p></div>
     <div class="os-swap" hidden><p>${t('实验性模型替换。保留原车身份与操控，覆盖三档模型及随包贴图。独立动力和整车定义不会迁移。','Experimental. Replace model tiers and bundled textures. The stock identity, handling and definitions remain in use.')}</p>
       <button class="os-action os-target" type="button"></button><p class="os-delta"></p>
       <button class="os-action os-good os-verify" type="button">${t('生成替换包并检查','Build & check replacement')}</button>
       <div class="os-swapout" hidden><strong></strong><p></p>
       <button type="button" class="os-action os-dl">${icon('download',16)} ${t('保存替换包','Save ZIP')}</button>
       <button type="button" class="os-action os-map">${t('保存映射报告','Mapping report')}</button>
       ${installable?' <button class="os-action os-good os-inspect" type="button">'+t('在车库检查冲突','Review in garage')+'</button>':''}
       </div></div>`;
   const q=s=>results.querySelector(s),out=q('.os-swapout'),choose=q('.os-target'),swap=q('.os-swap');
   const selection=V.ui.stockPreviews.watch(choose);
   if(installable&&V.desktop.cards){
     const keep=document.createElement('label');keep.dataset.osInput='';keep.className='os-keep';
     keep.innerHTML='<input type="checkbox" id="nv-keep-copy" checked>'+t('入库时在本机保留可编辑副本','Keep an editable copy on this device when adding to the garage');
     q('.os-new').append(keep);
   }
   const usable=v=>v.type==='Car'&&V.targetStatus(v.id).available&&V.compiler.bodyIndex[v.id]?.length===8;
   const delta=(v,r=get().result)=>Math.round(r.summary.wheelbase*1000-V.compiler.bodyIndex[v.id][3]);
   let target,pack;
   for(const id of ['delivery','export','garage'])if(el(id))q('.os-new').append(el(id));
   function use(key){
     for(const b of results.querySelectorAll('[data-use]'))b.setAttribute('aria-pressed',String(b.dataset.use===key));
     swap.hidden=key!=='swap';q('.os-new').hidden=!swap.hidden;
   }
   for(const b of results.querySelectorAll('[data-use]'))b.onclick=()=>use(b.dataset.use);
   function clear(){
     out.hidden=true;pack=null;
   }
   function display(){
     clear();
     choose.innerHTML=target?`${V.ui.stockPreviews.compact(target)}<span>${esc(target.name)}<small>${esc(target.id)}</small></span>${icon('chevron-right')}`:
        icon('search')+t('选择被替换的原车','Select stock car');
     selection.refresh();
     q('.os-delta').textContent=target?t('轴距相差 ','Wheelbase difference ')+Math.abs(delta(target))+' mm · '+t('需进游戏核验','Verify in game'):'';
     q('.os-verify').disabled=!target;
   }
   choose.onclick=()=>{
     const r=get().result;if(!r||locked())return;
     const d=$('#dialog');
     modal(t('选择被替换的原车','Choose the stock vehicle'),`<div class="os-picker" translate="no">
       <input type="search" data-query placeholder="${t('搜索车名、品牌、原型或编号','Search by name, make, inspiration or ID')}">
       <p>${t('按轴距差排序。尺寸接近不保证上下车和碰撞表现。','By wheelbase difference. Test entry and collisions in game.')}</p>${V.ui.stockPreviews.statusButton}<div class="os-cars"></div></div>`);
     const search=d.querySelector('[data-query]'),list=d.querySelector('.os-cars');
     const previews=V.ui.stockPreviews.watch(list,d.querySelector('.gallery-local'),d);
     function draw(){
       const rows=(search.value.trim()?V.vehicles.search(search.value.trim()):V.vehicles.items).filter(usable).sort((a,b)=>Math.abs(delta(a,r))-Math.abs(delta(b,r)));
       list.innerHTML=rows.map(v=>`<button type="button" data-stock="${esc(v.id)}">${V.ui.stockPreviews.compact(v)}
        <strong>${esc(v.name)}</strong><small>${esc(v.id)} · Δ ${Math.abs(delta(v,r))} mm</small></button>`).join('')||'<p>'+t('没有可用原车','No compatible cars')+'</p>';
       list.scrollTop=0;previews.refresh();
     }
     search.oninput=draw;draw();search.focus();
     list.onclick=e=>{
       const b=e.target.closest('[data-stock]');if(!b||get().result!==r)return;
       target=V.vehicles.get(b.dataset.stock);display();d.close();
     };
   };
   q('.os-verify').onclick=async()=>{
     const r=get().result;if(!r||!target||locked())return;
     clear();lock(true);
     try{
       await new Promise(resolve=>setTimeout(resolve,30));
       const built=await V.native3engine.oasisReplace({files:r.files,summary:r.summary,target:target.id,occupied:[]});
       if(get().result!==r)return;
       pack=built;out.hidden=false;
       out.querySelector('strong').textContent=t('离线检查通过 · 待试车','Offline check passed · road test pending');
       out.querySelector('p').textContent=built.report.warnings.join('\n');
       out.scrollIntoView({block:'nearest'});
     }catch(e){toast(V.i18n.text(e.message),true)}
     finally{lock(false)}
   };
   q('.os-dl').onclick=()=>{if(pack)download(pack)};
   q('.os-map').onclick=()=>{if(pack)download({name:pack.name.replace(/\.zip$/,'.json'),bytes:JSON.stringify(pack.report,null,2)})};
   if(installable)q('.os-inspect').onclick=async()=>{
     if(!pack||locked())return;
     try{await V.desktop.import(new File([pack.bytes],pack.name,{type:'application/zip'}))}
     catch(e){toast(V.i18n.text(e.message),true)}
   };
   use('new');
   return {ready:display,clear,dispose:selection.dispose};
 };
})();
