(()=>{
 'use strict';
 const V=globalThis.VW,{$,btn,icon,esc,modal}=V.ui;
 const t=(zh,en)=>V.i18n.locale==='en'?en:zh;
 const text=new TextDecoder();
 // A portable project keeps the source and the recipe. No game data or compiled files.
 V.ui.oasisProjects={
   save(file,bytes,settings,module='vehicles'){
     const handler=V.creation.project(module);
     if(!handler.accepts(file))throw Error(t('源文件与创作模块不匹配','Source does not match this module'));
     const manifest={version:1,module,filename:file.name,settings};
     const files={'project.json':new TextEncoder().encode(JSON.stringify(manifest)),[module==='vehicles'?'source.glb':'source.bin']:new Uint8Array(bytes)};
     if(files['project.json'].length>10*V.io.MiB||bytes.byteLength>210*V.io.MiB)throw Error(t('工程超过大小上限','Project exceeds size limit'));
     V.ui.download({name:file.name.replace(/\.[^.]+$/,'')+'.oasis',bytes:fflate.zipSync(files,{level:0})});
   },
   async read(file,restore){
     if(file.size>222*V.io.MiB)throw Error(t('工程超过大小上限','Project exceeds size limit'));
     const names=new Set(),files=fflate.unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:e=>{
       const max={'source.glb':210,'source.bin':210,'project.json':10};
       if(!Object.hasOwn(max,e.name)||names.has(e.name)||(e.name.startsWith('source.')&&(names.has('source.bin')||names.has('source.glb')))||e.originalSize>max[e.name]*V.io.MiB||e.compression!==0)
         throw Error(t('工程内容不符合规范','Invalid project contents'));
       names.add(e.name);return true;
     }});
     if(names.size!==2||!names.has('project.json'))throw Error(t('工程缺少源文件或设置','Missing source or settings'));
     const p=JSON.parse(text.decode(files['project.json']));
     if(p?.version!==1||typeof p.module!=='string'||!/^[a-z][a-z0-9-]{0,48}$/.test(p.module)||
       typeof p.filename!=='string'||!/^[^/\\\x00-\x1f]{1,259}$/.test(p.filename)||p.filename==='.'||p.filename==='..')
       throw Error(t('工程内容不符合规范','Invalid project contents'));
     const handler=V.creation.project(p.module),src=files[p.module==='vehicles'?'source.glb':'source.bin'];
     const source=src&&new File([src],p.filename);
     if(!source||!handler.accepts(source)||!await handler.validateProject(src,p.settings))
       throw Error(t('工程与源文件不匹配','Source file does not match this project'));
     return restore?restore(source,p.settings,p.module):handler.restore(source,p.settings);
   },
   open(){V.ui.pick('.oasis,.viwork',f=>/\.viwork$/i.test(f.name)?V.app.open(f):this.read(f))}
 };
 V.ui.vehicleImport=()=>{
   modal(t('导入车辆','Import vehicle'),`<div class="os-import" translate="no">
   <button type="button" data-do="pick-model">${icon('box',24)}<span>${t('选择模型文件','Choose model file')}<small>${V.desktop?.nativeGlb&&V.desktop.elevated?t('通过 Windows 选择本机 GLB 文件','Choose a local GLB file in Windows'):t('打开一个 GLB 模型','Open a GLB model')}</small></span>${icon('chevron-right')}</button>
   <button type="button" data-do="folder">${icon('folder-open',24)}<span>${t('选择文件夹','Choose folder')}<small>${t('自动匹配 GLB 引用的 PNG、JPEG 和 WebP 贴图','Match external PNG, JPEG and WebP textures to your GLB')}</small></span>${icon('chevron-right')}</button>
   </div>`);
 };
 V.ui.oasisHome=selection=>{
   const app=$('#app'),desktop=V.desktop?.available;
   app.classList.remove('guiding');
   app.innerHTML='<div class="workshop-start os-app"><main id="start-main"></main></div>';
   const root=$('#start-main');
   window.scrollTo(0,0);
   if(selection)return V.ui.selection.render(selection);
   const modules=V.creation.list();let active=modules.find(m=>m.entry),stopPreview;
   const link=(op,zh,en,glyph)=>btn(op,t(zh,en),glyph,'os-link');
   root.innerHTML=`<div class="os-home">
     <header class="os-top" translate="no">${V.ui.oasisBrand()}
       <nav><b aria-current="page">${t('创作','Create')}</b>
       ${desktop?link('desktop:garage','我的车库','My garage',''):'<button type="button" class="button os-link" id="os-web-garage">'+t('我的车库','My garage')+'</button>'}
       ${link('oasis-project','打开作品','Open project','')}</nav>
       <div class="os-right">${V.assistant?.button()||''}
        <button type="button" id="os-guide" title="${t('操作指南','Guide')}" aria-label="${t('操作指南','Guide')}">${icon('book-open',24)}</button>
        <button type="button" id="os-display" title="${t('展厅设置','Showroom settings')}" aria-label="${t('展厅设置','Showroom settings')}"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m10 2-1 2.6-2 .9-2.7-.6L2 9l2 2v2l-2 2 2.3 4.1 2.7-.6 2 .9 1 2.6h4l1-2.6 2-.9 2.7.6L22 15l-2-2v-2l2-2-2.3-4.1-2.7.6-2-.9L14 2Z"/><circle cx="12" cy="12" r="3.3"/></svg></button></div>
     </header>
     <section class="os-stage" translate="no">
       <canvas class="os-horizon" aria-hidden="true"></canvas>
       <div class="os-copy">
         <button class="os-category" id="os-modules">${icon(active.entry.icon)} ${esc(active.label)} ${icon('chevron-down',15)}</button>
         <h1>Mod Your <br><em>Way<span>.</span></em></h1>
         <p hidden></p>
         <div>${btn('import-vehicle',t('导入车辆','Import vehicle'),'plus','os-primary')}</div>
         <small>${t('或拖入模型、文件夹和作品','Drop a GLB, folder or OASIS project here')}</small>
         <div id="os-news" role="group" aria-label="${desktop?t('版本与公告','Releases and updates'):t('公告与导入教程','Release notes and import guide')}"></div>
       </div>
       <div class="os-show" id="os-show"></div>
     </section>
     <div class="os-tray"><div class="os-home-actions">
       ${link('drafts','旧版草稿','Legacy drafts','archive')}
       ${desktop?link('open-package','导入车包','Import package','package-open')+link('desktop:community','社区车辆','Community','car'):''}
       ${link('extra-tools','兼容工具','Compatibility','sliders-horizontal')}
       <button id="os-stock-library" type="button" class="button os-link">${icon('car',16)} ${t('车辆预览','Previews')}</button>
       ${V.ui.fluxerLink(true)}
       <span>PROJECT OASIS　/　${esc(V.version)}　 ·　 zzXTion</span></div>
       <div id="os-setup" translate="yes"></div></div>
     </div>`;
   const d=$('#dialog');
   V.ui.releases.mount($('#os-news'));
   $('#os-display').onclick=()=>V.ui.showroomSettings();
   const library=$('#os-stock-library');
   library.onclick=()=>V.ui.localPictures();
   function progress(){
     const s=V.thumbnails.status();
     library.title=t('车辆预览','Vehicle previews')+' · '+s.ready+' / '+s.total;
     library.toggleAttribute('data-loading',['loading','generating','paused'].includes(s.phase));
     library.style.setProperty('--done',s.ready/s.total*100+'%');
   }
   window.addEventListener('oasis-thumbnails',progress);
   progress();
   if(!desktop)$('#os-web-garage').onclick=async()=>{
      const sample=V.demo.sample;
      modal(t('我的车库','My garage'),`<div class="os-web-sample" translate="no"><img hidden alt="${esc(sample.name)}">
        <div><small>${t('新增样车','Add-on sample')}</small><h3>${esc(sample.name)}</h3>
        <p>${esc(sample.author)} · CC BY 4.0</p><button type="button" class="button primary">${t('编辑样车','Edit sample')}</button></div></div>`);
      const pic=d.querySelector('.os-web-sample img');
      d.querySelector('.os-web-sample button').onclick=()=>V.ui.busy(()=>sample.open(()=>d.close()));
      try{const src=await sample.thumbnail();if(src&&pic.isConnected){pic.src=src;pic.hidden=false}}catch{}
   };
   const sky=V.ui.horizon($('.os-horizon'),(phase,quality)=>{
     root.querySelector('.os-home').dataset.time=phase;
     V.ui.room.sync?.(phase,quality);
   });
   $('#os-modules').onclick=()=>{
     modal(t('创作模块','Creation modules'),`<div class="os-modules" translate="no">${modules.map(m=>
       `<button type="button" ${m.entry?'data-create="'+esc(m.id)+'"':'disabled'}>${icon(m.entry?.icon||'box')} ${esc(m.label)}
        <small>${m.entry?t('打开','Open'):t('尚未开放','Coming later')}</small></button>`).join('')}</div>`);
     d.querySelectorAll('[data-create]').forEach(b=>b.onclick=()=>{
       d.close();const next=modules.find(m=>m.id===b.dataset.create);
       if(next===active)return next.id==='vehicles'?V.ui.vehicleImport():V.creation.open(next.id);
       activate(next);
     });
   };
   $('#os-guide').onclick=()=>{
     modal(t('制作你的第一辆车','Create your first car'),`<div translate="no">
     ${V.ui.oasisEngineBrand()}
     <h3>${t('1　导入与命名','1　Import and name your car')}</h3><p>${t('先用首页的样车练习，或导入四轮车 GLB。贴图单独存放时，选择包含模型和贴图的文件夹。新增车辆时，编号决定更新哪辆车。要保留两辆车，请用不同编号。F4 菜单名称可以另起。','Start with the sample or import a four-wheel GLB. For separate textures, choose the folder containing the model and its images. An add-on ID determines which car you update. Use a different ID to keep both cars. You can set a separate F4 menu name.')}</p>
     <h3>${t('2　确认车头，试开车门','2　Check the front and open the doors')}</h3><p>${t('确认车头、座舱和驾驶侧。开门看内衬是否跟随，试灯看哪里亮。改归属前先看高亮范围。分件工具能拆开互不相连的部分，只有贴图分界的连片表面需在建模软件里拆开。','Confirm the front, cabin and driving side. Open the doors to check the trim and test each light. Inspect the highlight before reassigning a part. Parts can separate loose pieces. A painted seam on a connected surface needs a modelling tool.')}</p>
     <h3>${t('3　检查模型、内饰和交付方式','3　Review the model, cabin and delivery')}</h3><p>${t('检查三档模型。独立新增使用原色图集时，可在交付前逐块确认内饰。保存作品会保留模型和设置。想沿用原车身份时，选择实验性替换。','Review the three detail levels. Add-ons using Source atlas let you review cabin finishes before delivery. Save a project to keep your model and settings. Use experimental replacement to keep a stock identity.')}</p>
     <p>${t('Windows 版更新前请保存作品，回到首页，打开「查看公告」→「检查更新」→「一键更新」。','On Windows, save your project, return Home and choose Release notes → Check now → Update now.')}</p>
     <p>${t('独立车有改装店闪退记录，暂时避开。请备份存档。','Avoid mod shops with independent cars due to a known crash. Back up your saves.')}</p>
     ${link('help','兼容版说明与许可','Legacy guide and licenses','book-open')}</div>`);
     d.querySelector('[data-do=help]').onclick=()=>d.close();
   };
   V.desktop?.setup?.mount($('#os-setup'));
   const caption=$('.os-copy p'),drop=$('.os-copy small'),primary=$('.os-copy [data-do="import-vehicle"]');
   const defaults={caption:caption.textContent,drop:drop.textContent,label:primary.textContent.trim(),guide:$('#os-guide').onclick};
   function activate(m){
     stopPreview?.();active=m;
     const mod=m.entry,vehicle=m.id==='vehicles',copy=mod.home?.()||{};
     $('#os-modules').innerHTML=icon(mod.icon||'box')+' '+esc(m.label)+' '+icon('chevron-down',15);
     caption.hidden=vehicle&&!copy.caption;
     caption.textContent=copy.caption??(vehicle?defaults.caption:m.label);
     drop.textContent=copy.drop??(vehicle?(V.desktop?.glbHint||defaults.drop):t('也可拖入 OASIS 工程','Drop an OASIS project here'));
     primary.dataset.do=vehicle?'import-vehicle':'create:'+m.id;
     primary.innerHTML=icon('plus')+' '+esc(copy.action??(vehicle?defaults.label:t('开始创作','Create')));
     $('#os-guide').hidden=!vehicle&&!mod.guide;$('#os-guide').onclick=mod.guide||defaults.guide;
     const mount=$('#os-show');mount.replaceChildren();stopPreview=mod.preview?.(mount);
   }
   activate(active);
   return ()=>{window.removeEventListener('oasis-thumbnails',progress);stopPreview?.();sky()};
 };
})();
