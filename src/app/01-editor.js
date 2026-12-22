(() => {
 const V=globalThis.VW,{btn,icon,$,esc,busy,pick,download,toast}=V.ui;
 function session({p,model=null,source=null,files=[],draftKey},first){
   if(model)V.translation.activate(p);
   const c={model,source,files,tab:first||(model&&p.id?'guide':'vehicle'),selected:null,search:'',filter:'',active:null,logs:[],checks:[],dirtyAssets:false};
   c.draftKey=draftKey;
   // Keep the binary versions outside JSON snapshots. The same history entry
   // selects both the artwork and its settings, including on undo and redo.
   const sources=new Map();
   function onChange(next,impact){
     if(sources.size){
       const keep=c.store.sourceKeys;
       for(const key of sources.keys())if(!keep.has(key))sources.delete(key);
       const data=sources.get(next.sourceKey);
       if(data&&data!==c.source){
         c.source=data;c.model=V.members.expand(next,V.model.parse(data));
         c.proofCandidate=null;c.active=null;if(c.tab!=='surface')c.selected=null;c.guide?.resetSelection();
         c.viewer?.load(c.model);c.checks=[];c.logs=[];
       }
     }
     if(impact!=='record'){c.checks=[];c.logs=[]}
     status();sync();c.guide?.schedule();
   }
   c.store=V.project.store(p,onChange);
   V.shell.editor(c);
   c.guide=V.guideUI.create(c);
   c.startGuide=()=>{if(c.model)tab('guide');else toast('请先选择一辆车。')};
   function status(){
     const p=c.store.data;
     V.assistant?.changed(c);
     V.desktop?.dirty?.(!!(c.store.dirty||c.dirtyAssets||c.guide?.pending));
     $('#project-name').translate=!p.name;
     $('#project-name').textContent=p.name||'未命名车辆';
     $('#revision').textContent='修订 '+p.version+((c.store.dirty||c.dirtyAssets)?' · 未保存':'');
     $('#identifier').textContent=p.id||'未指定内部名';
     $('[data-do=undo]').disabled=!c.store.canUndo;$('[data-do=redo]').disabled=!c.store.canRedo;
   }
   function sync(){
     const m=c.active?.model||c.model;
     c.viewer?.sync(c.active?{}:V.guideFit.offsets(c.model,c.store.data,c.tab==='guide'),c.tab==='guide'?null:c.selected,c.tab==='surface'&&c.previewFx?c.surface:null,c.stripe||0,!c.active&&c.store.data.build.badgeArtwork===true);
     $('#kind').textContent=c.active?c.active.file.name:(m?'GLB · 源模型':'三维视图');
     $('#view-stats').textContent=m?m.parts.length+' 个分件　'+m.triangles.toLocaleString()+' 面':'';
     $('#empty').innerHTML=!m?`${icon('box',44)}<h2>导入一辆车</h2><p>拖入车辆文件夹或 GLB，自动查找模型</p>${btn('folder','识别文件夹','folder-open','primary folder-start')}${btn('import','选择 GLB','upload','light')}${btn('native','选择 ZFT','layers','light')}`:
     !c.viewer?'<p>浏览器未启用 WebGL，仍可使用列表编辑。</p>':'';
     $('#footnote').textContent=c.active?.tires?'成品静态轮位与尺寸 · 轮毂样式和材质为示意':c.active?(m.badgeAtlas?.livery?.length?'已回读成品涂装 · 基础车漆为示意色':m.badgeAtlas?'已回读成品车标 · 其他材质为示意色，独立轮组未显示':'原生静态几何 · 材质示意色，独立轮组未显示'):'';
   }
   function draw(){
     status();
     const guided=c.tab==='guide'&&!!c.model;
     $('#app').classList.toggle('guiding',guided);
     $('[data-do=guide-start]').hidden=!c.model;
     if(guided){sync();c.guide.draw();return}
     c.guide.leave();
     for(const b of document.querySelectorAll('nav .navitem'))b.setAttribute('aria-pressed',String(b.dataset.do==='screen:'+c.tab));
     $('#panel').className=c.tab;$('#panel').innerHTML='';$('#inspector').innerHTML='';
     V.api.get('screen',c.tab).render(c,$('#panel'),$('#inspector'));
     sync();
   }
   function viewSource(){
     c.active=null;c.selected=null;
     c.viewer?.load(c.model);
     for(const b of document.querySelectorAll('[data-do="toggle:only"],[data-do="toggle:wire"]'))b.setAttribute('aria-pressed','false');
   }
   function tab(id){
     if(id!=='native'&&c.active)viewSource();
     if(id!=='parts'&&id!=='native')c.selected=null;
     c.tab=id;
     $('#panel').scrollTop=0;$('#inspector').scrollTop=0;draw();
   }
   c.draw=draw;c.tabTo=tab;c.sync=sync;
   c.select=(id,fromCanvas=false)=>{
     if(c.tab==='guide')return c.guide.select(id);
     if(c.active){c.selected=id;c.channel=null;V.api.get('screen','native').inspect(c);sync();return}
     if(!c.model)return;
     if(c.tab==='surface'){c.selected=id;draw();return}
     if(c.tab!=='parts'&&id){tab('parts')}
     if(c.tab!=='parts')return;
     c.selected=id;
     if(fromCanvas){c.search='';c.filter='';draw()}
     const module=V.api.get('screen','parts');module.list(c);module.inspect(c);
     if(id)$('#parts-list .on')?.scrollIntoView({block:'nearest'});sync();
   };
   c.change=(fn,mode='build')=>{c.store.commit(fn,mode);draw()};
   c.export=async id=>{
     if(!c.guide.flush())return;
     const result=await V.api.get('exporter',id).build(c);
     download(result);
     if(id==='project'){c.store.saved();c.dirtyAssets=false;status()}
     toast('已请求下载 '+result.name);
   };
   c.replaceSource=async (data,valid)=>{
     const p=c.store.data;
     if(c.files.reduce((n,f)=>n+f.size,data.byteLength)>395*V.io.MiB)throw Error('工程超过大小上限。');
     V.members.expand(structuredClone(p),V.model.parse(data));
     const key=await V.io.digest(data);
     if(p!==c.store.data||valid&&!valid())throw Error('工程已变化，请重新检查。');
     if(key===p.sourceKey)return false;
     const badge=!!valid||c.tab==='guide'&&p.guide?.step==='badge';
     sources.set(p.sourceKey,c.source);sources.set(key,data);
     c.store.commit(q=>{
       q.sourceKey=key;q.trials={};q.version++;
       if(q.guide)V.guideData.invalidate(q,'badge');
       if(badge){q.build.badgeArtwork=true;V.guideData.choose(q,'badge')}
     },'record');
     draw();toast('已替换所选分件的底色图。');return true;
   };
   c.loadGLB=async (buffer,name,folder=false)=>{
     if(c.model&&!confirm('替换当前源模型会清空分件编辑及撤销历史。继续吗？'))return;
     const model=V.api.get('importer','glb').read(buffer);
     const p=structuredClone(c.store.data);
     V.discovery.identify(p,name);
     p.sourceName=name;p.sourceKey=await V.io.digest(buffer);p.edits={};p.trials={};p.version++;
     for(const k of ['track','exhaust','exhaustAngles','rearPlateLift','plates','fixedHeadlights','beamAim','beamOrigins','autoBeams','lampCleanup','wingLever','wingFixed','lampDensity','lampCenterSplit'])delete p.build[k];
     delete p.guide;delete p.build.bodyOffset;delete p.build.steeringPivot;delete p.build.seatAnchors;delete p.build.seatMode;delete p.build.hinges;delete p.build.livery;delete p.build.liveryProjection;delete p.splits;delete p.cuts;delete p.sets;
     p.build.badgeArtwork=true;
     delete p.build.entryOffset;
     V.translation.activate(p);
     c.source=buffer;c.model=V.members.discover(p,model);c.search='';c.filter='';c.dirtyAssets=true;c.logs=[];c.checks=[];
     resetStore(c,p);viewSource();tab(folder?'vehicle':'parts');
     toast(folder?'已识别 '+p.name+' · '+model.parts.length+' 个分件':'已读取 '+model.parts.length+' 个分件。点击车辆或从列表中选择。');
   };
   c.installCandidate=async result=>{
     const p=structuredClone(c.store.data);
     if(result.key!==V.buildKey(p))throw Error('源模型已改变，请重新构建。');
     if(result.files.reduce((n,f)=>n+f.size,c.source?.byteLength||0)>395*V.io.MiB)throw Error('模型与原生输出合计超过 395 MiB。');
     if(c.files.length&&!confirm('新候选将替换当前工程中的原生文件和 UV 调整。请确认已保存当前版本。继续吗？'))return;
     p.built={key:result.key,rows:result.rows,warnings:result.warnings,compiler:result.compiler,receipt:result.receipt,guideRevision:V.guideRevision};
     c.proofCandidate=null;
     p.uv={};p.trials={};p.version++;
     c.files=result.files;c.table=null;c.dirtyAssets=true;c.logs=[];c.checks=result.checks;
     const inGuide=c.tab==='guide';
     resetStore(c,p);
     if(inGuide){c.store.commit(q=>V.guideData.confirm(q,'review'),'record');draw();return true}
     c.tab='native';viewSource();draw();
     await c.preview(p.id+'_hi.zft');
     toast('已核验三档模型。请切换各档检查成品几何。');return true;
   };
   function resetStore(ctx,p){
     V.assistant?.reset(ctx);
     sources.clear();
     ctx.store=V.project.store(p,onChange);
     c.guide.schedule();
   }
   c.updateFiles=async files=>{
     const incoming=new Map();
     for(const f of files){
       if(!V.io.safeName(f.name)||!(/\.zf[t]$|\.zmt$|\.(dgtex|vibadge)$|^(?:resources|addons)\.tsv$|^vise-bundle\.json$/i.test(f.name))||/^vehiclehandling\.zmt$/i.test(f.name))
         throw Error('请选择车型资源。操控目录请在「操控」页单独载入。未接收 '+f.name);
       if(incoming.has(f.name.toLowerCase()))throw Error('发现同名文件，请只选一个版本。');
       incoming.set(f.name.toLowerCase(),f);
     }
     const changed=c.files.filter(f=>incoming.has(f.name.toLowerCase()));
     if(changed.length&&!confirm('替换工程中的 '+changed.length+' 份同名文件？相关 UV 修改和撤销历史将重置。'))return;
     const next=c.files.filter(f=>!changed.includes(f)).concat(files);
     if(next.length>32||next.reduce((n,f)=>n+f.size,c.source?.byteLength||0)>395*V.io.MiB)throw Error('工程最大 395 MiB，原生文件最多 32 份。');
     const p=structuredClone(c.store.data);
     if(changed.some(f=>/\.(zft|zmt|dgtex|vibadge)$/i.test(f.name))||files.some(f=>V.badges?.extra?.(f.name))){delete p.built;c.table=null}
     for(const f of changed)delete p.uv[f.name];
     const zft=files.find(f=>f.name.endsWith('.zft'));
     if(zft&&!p.id){const id=zft.name.replace(/(_hi|_mid)?\.zft$/,'');if(V.vise.validId(id)){p.id=id;if(p.name==='未命名车辆')p.name=id}}
     p.trials={};p.version++;c.dirtyAssets=true;c.files=next;c.logs=[];c.checks=[];resetStore(c,p);viewSource();tab('native');
     await c.preflight();
     if(zft)await c.preview(zft.name);
   };
   c.preflight=async()=>{
     const p=c.store.data;
     const result=await V.api.get('runtime','vise').inspect({route:p.route,id:p.id,files:await V.editedFiles(c)});
     c.checks=result.checks;draw();return result;
   };
   c.preview=async(name,level=0)=>{
     const file=c.files.find(f=>f.name===name);
     if(!file)return;
     const original=await file.arrayBuffer();
     const rows=c.store.data.uv[name];
     const data=rows?.length?V.native.adjustUV(original,rows):original;
     const {model,report}=V.api.get('importer','zft').read(data,level);
     await V.native.badgePreview(data,{model,report},c.store.data.id,c.files);
     V.native.hingePreview?.(data,{model,report});
     const tires=await V.native.stockTires(data,c);
     c.active={file,original,data,model,report,level,tires};c.channel=null;
     const d=report.draws.find(d=>d.channels.includes(14))||report.draws.find(d=>d.channels.length)||report.draws[0];
     c.selected=model.parts[d.partIndex].id;c.viewer?.load(model,'native');c.viewer?.tires(tires);draw();
   };
   c.clearFiles=()=>{
     if(!confirm('从工程移除原生文件和 UV 修改？磁盘中的原文件不受影响。'))return;
     const p=structuredClone(c.store.data);p.uv={};p.trials={};p.version++;delete p.built;
     c.files=[];c.table=null;c.dirtyAssets=true;c.logs=[];c.checks=[];resetStore(c,p);viewSource();draw();
   };
   c.fileDrop=files=>{
     if(files.length===1&&/\.glb$/i.test(files[0].name))return c.importFile(files[0]);
     if(files.every(f=>/\.log$|\.jsonl$|\.txt$/i.test(f.name)))return c.importLog(files);
     return c.updateFiles(files);
   };
   c.importFile=async (f,folder=false)=>{
     if(f.size>210*V.io.MiB||f.size+c.files.reduce((n,f)=>n+f.size,0)>395*V.io.MiB)throw Error('模型上限 210 MiB，工程上限 395 MiB。');
     return c.loadGLB(await f.arrayBuffer(),f.name,folder);
   };
   c.importLog=async files=>{
     if(files.reduce((n,f)=>n+f.size,0)>32*V.io.MiB)throw Error('请截取同一局的日志，合计不超过 32 MiB。');
     const p=c.store.data;V.validTarget(p);
     c.logs=(await Promise.all(files.map(async f=>[ {level:'info',title:f.name,detail:'单文件分析，未与其他会话合并。'},
       ...V.api.get('runtime','vise').logs({route:p.route,id:p.id,text:await f.text()}).checks]))).flat();
     tab('verify');
   };
   c.handle=async(action,el)=>{
     const [op,key]=action.split(':');
     switch(op){
       case 'guide-start':return c.startGuide();
       case 'walk':return c.guide.action(action.slice(5),el);
       case 'deliver':return V.desktop.prepare(c);
       case 'make':return V.desktop.make(c);
       case 'garage-log':return V.desktop.logs(c);
       case 'settings':return V.desktop.open('settings');
       case 'trial-save':return V.desktop.saveTrial(c);
       case 'screen':return tab(key);
       case 'gallery':return V.ui.gallery(c);
       case 'suggest':{
         const id=V.discovery.describe(c.store.data.sourceName).preset?.slot;
         if(id&&!c.store.data.id&&c.store.data.route==='replace')c.change(q=>{q.id=id});
         return;
       }
       case 'demo':return V.demo.sample.open();
       case 'import':return pick('.glb',c.importFile);
       case 'native':return pick('.zft,.zmt,.tsv,.json,.dgtex,.vibadge',c.updateFiles,true);
       case 'preflight':return busy(c.preflight);
       case 'clear-native':return c.clearFiles();
       case 'read-log':return pick('.log,.txt,.jsonl',c.importLog,true);
       case 'source-view':viewSource();return draw();
       case 'download':return busy(()=>c.export(key));
       case 'save':return busy(()=>c.export('project'),'正在保存可编辑工程…');
       case 'redo':case 'undo':
         if(c.tab==='guide'&&c.guide.cancelAxis())return;
         if(c.tab==='guide'&&c.store.data.guide?.step==='motion')c.guide.resetSelection('history');
         const splits=JSON.stringify([c.store.data.splits,c.store.data.cuts]);
         c.store[op]();
         if(c.model&&splits!==JSON.stringify([c.store.data.splits,c.store.data.cuts])){
           c.model=V.members.expand(c.store.data,c.model);
           if(!c.active)c.viewer?.load(c.model);
           c.guide.resetSelection();
         }
         if(c.active)return busy(()=>c.preview(c.active.file.name,c.active.level));
         return draw();
       case 'toggle':if(c.viewer){el.setAttribute('aria-pressed',String(c.viewer.toggle(key)));sync()}return;
       case 'view':c.viewer?.view(key);return;
       default:return V.api.get('screen',c.tab).act?.(c,action,el);
     }
   };
   viewSource();draw();
   return c;
 }
 V.session=session;
})();
