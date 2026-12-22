// Read-only proof, opened from any guided step. The candidate used for the
// preview is also the exact candidate offered for installation, until edited.
(() => {
 'use strict';
 const V=globalThis.VW,{$,esc,icon,busy,pick,toast}=V.ui;
 const labels={result:'整车',motion:'开合',lamps:'灯点',damage:'车损',windows:'车窗',mounts:'轮距与排气',cabin:'内饰',plate:'车牌'};
 const button=(key,label,active=false,extra='')=>'<button class="button" data-proof="'+esc(key)+'" aria-pressed="'+!!active+'" '+extra+'>'+esc(label)+'</button>';
 const ready=(p,c)=>p.built?.guideRevision===V.guideRevision&&p.built.key===V.buildKey(p)&&!!c.files.length;
 const options=values=>values.map(([key,label])=>'<option value="'+esc(key)+'">'+esc(label)+'</option>').join('');
 function pending(c){
   const p=c.store.data,r=c.proofCandidate;
   return r?.key===V.buildKey(p)&&r.source===c.source&&r.filesRef===c.files&&
     ['levels','packs','data','donors'].every(k=>{
       const a=r.inputs[k],b=c.inputs?.[k];
       return a===b||a?.desktop&&b?.desktop&&a.size===b.size&&a.name===b.name;
     })?r.result:null;
 }
 async function compileCandidate(c,progress,valid=()=>true){
   const p=c.store.data,source=c.source,filesRef=c.files,inputs={...c.inputs};
   V.validTarget(p);
   const adapter=V.api.all('compiler').find(a=>a.accepts(p));
   if(!adapter)throw Error('请在制作设置中选择兼容的参考车。');
   const result=await adapter.build({project:p,model:c.model,inputs,progress});
   if(!valid()||result.key!==V.buildKey(c.store.data)||source!==c.source||filesRef!==c.files)
     throw Error('制作选项已变化，请重新预览。');
   c.proofCandidate={key:result.key,source,filesRef,inputs,result};
   return result;
 }
 async function prepare(c,initial='result'){
   if(!c.guide.flush())return;
   const p=c.store.data;
   if(ready(p,c))return busy(()=>open(c,{...p.built,files:c.files},true,initial),'正在读取游戏成品…');
   if(pending(c))return busy(()=>open(c,pending(c),false,initial),'正在读取已生成的游戏文件…');
   V.validTarget(p);
   const compile=async()=>{
     const result=await compileCandidate(c,t=>$('#busy span').textContent=t);
     await open(c,result,false,initial);
   };
   if(V.desktop?.available){
     await V.desktop.refresh();V.desktop.attachResources(c);
   }
   const needed=['levels',...(p.route==='addon'?['packs',...(p.build.independentHandling?['data']:[])]:[])]
     .filter(k=>!c.inputs[k]&&!(k==='levels'&&c.inputs.donors?.id===p.id));
   if(needed.length)return pick('.rpf',async files=>{
     for(const key of needed){
       const f=files.find(x=>x.name.toLowerCase()===key+'.rpf');
       if(!f)throw Error('请选择游戏目录的 '+needed.map(x=>x+'.rpf').join('、')+'。');
       c.inputs[key]=f;
     }
     await compile();
   },true);
   return busy(compile,'正在制作游戏文件，原工程与已安装车辆保持不变…');
 }
 async function open(c,result,saved=false,initial='result'){
   const p=c.store.data,rows=result.rows;
   const dialog=document.createElement('dialog');
   dialog.id='vw-proof';
   const q=s=>dialog.querySelector(s);
   const high=rows.findIndex(r=>r.name.endsWith('_hi.zft'));
   let current=Math.max(0,high),mode=initial,viewer,out,disposed=false,loading=0,picked;
   const parts=new Map(c.model.parts.map(p=>[p.id,p]));
   dialog.innerHTML='<header><h2>'+icon('box',20)+' 游戏成品预览</h2><span>'+esc(p.name)+'</span>'+
     button('exit','返回制作')+'</header><div class="pf-body"><section class="pf-scene"><canvas aria-label="成品三维模型"></canvas>'+
     '<div class="pf-cameras">'+Object.entries({native:'整车',front:'正面',side:'侧面',back:'背面',top:'俯视',cockpit:'驾驶位'}).map(([k,v])=>button('camera-'+k,v)).join('')+'</div>'+
     '<div class="pf-status" role="status"></div></section><aside><div class="pf-inside">'+
     '<label>游戏模型层级<select id="pf-tier">'+options(rows.map((r,i)=>[i,(r.name.endsWith('_hi.zft')?'近景':r.name.endsWith('_mid.zft')?'中景 '+(r.layer+1):'远景')+' · '+r.triangles.toLocaleString()+' 面']))+'</select></label>'+
     '<div class="pf-modes">'+Object.entries(labels).map(([key,label])=>button(key,label,key===mode)).join('')+'</div>'+
     '<div id="pf-info"></div><div id="pf-picked" hidden></div>'+
     (p.sound?'<p>声浪选择 · <span translate="no">'+esc(V.engineSound.describe(p))+'</span></p>':'')+
     '<details><summary>制作提醒 · '+result.warnings.length+'</summary>'+result.warnings.map(w=>'<p>'+esc(w)+'</p>').join('')+'</details>'+
     '<details><summary>已写入的项目</summary>'+result.receipt.map(x=>'<p>'+esc(x)+'</p>').join('')+'</details>'+
     '</div><footer><p>正在读取成品几何与轮位…</p>'+
     (saved?button('exit','返回制作'):button('accept','使用这份成品'))+'</footer></aside></div>';
   const close=()=>{
     if(disposed)return;
     disposed=true;loading++;viewer?.dispose();dialog.close();dialog.remove();
   };
   const status=t=>q('.pf-status').textContent=t;
   const shot=name=>{
     if(name==='cockpit'){
       const a=out.model.hingeAxes?.find(a=>a.key==='steering');
       const driver=out.info.cabinSpace?.driver;
       const cabinEye=driver&&[driver.eye[0],driver.eye[2],-driver.eye[1]];
       viewer.assist({steeringIds:a?.ids||[],throughGlass:true,cabinEye});
     }
     viewer.view(name);
   };
   function plateIds(key){
     const rear=key==='plate_r',name=rear?'后牌':'前牌';
     if(p.build.plates?.[rear?'rear':'front']?.model){
       const source=rows[current].drawSources;
       return out.report.draws.filter(r=>p.edits[source?.[r.index-out.report.draws[0].index]]?.member===name)
         .map(r=>out.model.parts[r.partIndex].id);
     }
     return (out.info.joints.get(key)||[]).concat(out.info.plateBoxes.filter(b=>b.compiled.bone===key).map(b=>b.id));
   }
   function modeView(key){
     const withPlate=k=>k==='plate'||k==='mounts'||k==='motion',wasPlate=withPlate(mode);mode=key;
     const {info,model,report,lamps}=out;
     const axes=info.motionAxes||model.hingeAxes||[],el=q('#pf-info');
     q('#pf-picked').hidden=true;
     for(const b of dialog.querySelectorAll('.pf-modes button'))b.setAttribute('aria-pressed',String(b.dataset.proof===key));
     const tier=rows[current];
     status(tier.name+'　·　第 '+(tier.layer+1)+' 层　·　'+report.draws.length+' 组绘制');
     viewer.lampPoints(null);viewer.assist(null);
     if(info.plateBoxes?.length&&(wasPlate||withPlate(key))){
       viewer.load(withPlate(key)?{...model,parts:model.parts.concat(info.plateBoxes)}:model,'native');
     }
     viewer.sync();
     // Each tier already contains the final track offset. Never add it a second time.
     const wheels=!p.build.includeWheels&&info.tireData;
     q('footer p').textContent=(p.build.includeWheels?'已写入导入轮组，游戏仍可能加载原车轮组。':
       wheels?'按成品静态轮位和尺寸显示轮胎，轮毂样式为示意。':'当前层未读到原车轮胎尺寸。')+'材质、光照和运动行程为示意。';
     viewer.tires(wheels||null);
     if(viewer.inCabin)viewer.view('exitCockpit');
     if(key==='motion'){
       const previous=q('#pf-axis')?.value,degrees=q('#pf-angle')?.value;
       const keepLid=previous?.endsWith('Lid')&&axes.some(a=>a.key===previous);
       el.innerHTML='<h3>从成品骨架读取</h3>'+
         info.plateBoxes.map(b=>'<p>'+b.compiled.label+' · 游戏牌跟随'+esc(b.compiled.owner||'原车安装点')+'</p>').join('')+
         (axes.length?V.native.axisControls(axes,'pf'):'<p>这层没有读取到可检查的活动总成。</p>');
       if(axes.length){
         V.native.wireAxes(viewer,axes,'pf');
         const sel=q('#pf-axis');sel.value=keepLid?previous:axes.find(a=>a.key==='leftDoor')?.key||axes[0].key;sel.onchange();
         if(keepLid){const slider=q('#pf-angle');slider.value=degrees;slider.oninput()}
       }
     }else if(key==='windows'){
       const panels=model.parts.filter(x=>/^window_[lr][fr]$/.test(x.compiled.bone));
       const ids=new Set(panels.map(x=>x.id));
       const count=side=>panels.filter(x=>x.compiled.bone==='window_'+side+'f').length;
       el.innerHTML='<h3>车窗升降绑定</h3><p>左前窗 '+count('l')+' 组，右前窗 '+count('r')+' 组。模拟开窗会隐藏绑定在升降节点上的表面，保留固定玻璃和包边。</p>'+
         (ids.size?'<label class="g-check"><input id="pf-lower" type="checkbox">模拟开窗</label><p>切换后如果仍有玻璃挡在开口，点选残留表面检查关节。实际行程请试车确认。</p>':'<p>没有独立升降窗片。请检查底车和玻璃跟随设置。</p>');
       const input=q('#pf-lower');
       if(input)input.onchange=()=>viewer.assist({visibleIds:input.checked?model.parts.filter(x=>!ids.has(x.id)).map(x=>x.id):undefined});
       viewer.view('side');
     }else if(key==='mounts'){
       const name=m=>V.guideFit.wheelNames[m.name.slice(6)]||'排气 '+(m.name.split('_')[1]||'1');
       el.innerHTML='<h3>成品轮距</h3><p>前轮 '+info.track[0]+' 毫米　后轮 '+info.track[1]+' 毫米</p>'+
         (wheels&&result.receipt.some(line=>line.startsWith('原车轮胎 · '))?'<p>已核对三档四轮的轮心、碰撞中心、倾角和尺寸。</p>':'')+
         (wheels?'<h3>原车轮胎 · '+(wheels.verified?'车型表与模型已核对':'模型碰撞体')+'</h3><p>胎宽 × 外径，单位为毫米</p>'+
           V.compiler.trackFit.keys.map(k=>'<p>'+V.guideFit.wheelNames[k]+'　'+V.calibration.size(wheels.tires[k])+'</p>').join(''):
           p.build.includeWheels?'<p>已写入源模型轮组。</p>':'<p>未能读取四轮规格，当前仅显示轮心。</p>')+
         '<h3>排气发射点</h3><p>从车身原点向右、向前、向上计量，单位为毫米。</p>'+
         (info.mounts.filter(m=>m.name.startsWith('exhaust')).map(m=>'<p>'+esc(name(m))+'　'+m.xyz.map(v=>Math.round(v*1000)).join(' / ')+
           (m.path?'<br>左右角度 '+m.angles[0]+'° · 上下角度 '+m.angles[1]+'°<br>'+
             (m.path.hit?'<b class="vf-warn">'+(m.path.plate?'喷射路径穿过车牌':'喷射路径穿过模型')+' · '+Math.round(m.path.distance*1000)+' mm</b>':'前方半米内未发现遮挡'):'')+'</p>').join('')||'<p>没有排气发射点。</p>')+
         '<p>箭头来自成品挂点。橙色表示中心线碰到车身或牌框。请从侧面检查，烟雾与回火需试车验证。</p>';
       const tips=info.mounts.some(m=>m.name.startsWith('exhaust'));
       el.insertAdjacentHTML('afterbegin','<div class="g-row">'+button('wheels','俯视轮心')+(tips?button('outlets','查看排气'):'')+'</div>');
       const show=outlets=>{
         const group=info.mounts.filter(m=>m.name.startsWith('exhaust')===outlets);
         viewer.assist({markers:group.map(m=>({point:m.point,label:name(m)})),exhaustPaths:outlets?group.map(m=>m.path?.line).filter(Boolean):[]});
         viewer.view(outlets?'back':'top');
         for(const control of el.querySelectorAll('[data-proof]'))control.setAttribute('aria-pressed',String((control.dataset.proof==='outlets')===outlets));
       };
       q('[data-proof=wheels]').onclick=()=>show(false);
       if(tips)q('[data-proof=outlets]').onclick=()=>show(true);
       show(tips);
     }else if(key==='lamps'){
       const names=Object.entries(V.members.groups.lights);
       const text=name=>names.find(x=>x[1]===name)?.[0]||name;
       const beams=info.beams||[];
       const showRays=()=>{
         viewer.lampPoints(null);viewer.assist({exhaustPaths:V.beamUI.proof(beams)});
         viewer.view('side');
       };
       el.innerHTML=(beams.length?'<h3>前灯出光骨骼</h3>'+beams.map(b=>'<p>'+esc(text(b.name))+' · '+
         b.origin.map(v=>Math.round(v*1000)).join(' / ')+' mm · '+(Math.asin(Math.min(1,Math.max(-1,b.forward[2])))*180/Math.PI).toFixed(1)+'°</p>').join('')+
         '<p>取自成品静止姿态。翻灯车辆开灯后方向会改变。</p>':'')+'<h3>灯具采样位置</h3>'+
         (out.audit?.length?'<p>可编辑灯组 · 已重建 '+out.audit.filter(x=>x.changed).length+' 组，已清除 '+out.audit.filter(x=>x.removed).length+' 组，保留原车点位 '+out.audit.filter(x=>!x.changed&&!x.removed).length+' 组。</p><details><summary>可编辑灯组 '+out.audit.length+' 组 · 原车 → 成品</summary>'+
          out.audit.map(a=>'<p>'+esc(text(a.name))+'　'+a.stock+' → '+a.count+' 点<br>'+esc(a.removed?'已清除':a.issue||'已重建')+(a.vertices?' · 形变 '+a.bound+'/'+a.vertices:'')+'</p>').join('')+'</details>':'');
       if(!lamps.length){
         el.innerHTML+='<p>此成品没有独立灯点表。无法预览原车保留的光点，请核对灯光步骤和制作提醒。</p>';
         if(beams.length)showRays();
         return;
       }
       el.innerHTML+='<select aria-label="成品灯组" id="pf-lamp">'+options(lamps.map((a,i)=>[i,text(a.name)+' · '+a.points.length+' 个灯点']))+'</select><p id="pf-light-detail"></p><p>橙点标出文件中的灯点，透过灯罩可见。光晕和照路范围需进游戏核对。</p>';
       const sel=q('#pf-lamp');
       if(beams.length){
         el.insertAdjacentHTML('afterbegin',button('beam-rays','侧看出光方向'));
         q('[data-proof=beam-rays]').onclick=()=>{sel.value='';showRays();q('#pf-light-detail').textContent=''};
       }
       sel.onchange=()=>{
         const a=lamps[+sel.value],ids=info.joints.get(a.name)||[];
         viewer.assist({throughGlass:true,exhaustPaths:V.beamUI.proof(beams.filter(b=>b.name===a.name))});viewer.lampPoints(a.points);
         const front=a.points.reduce((n,v)=>n+v[1],0)>0?'front':'back';
         if(ids.length)viewer.focusParts(ids,front);else viewer.view(front);
         const detail=out.audit?.find(x=>x.name===a.name);
         q('#pf-light-detail').textContent=ids.length?'对应 '+ids.length+' 个绘制组。'+(detail?.issue?'近景 · '+detail.issue+'。':'拖动检查灯点与表面的前后关系。'):'这层没有对应关节的绘制组。请检查其他层级或返回灯光步骤。';
       };
       sel.value=String(Math.max(0,lamps.findIndex(a=>/^drlight/.test(a.name)&&info.joints.has(a.name))));sel.onchange();
     }else if(key==='damage'){
       const sides={front:'车头',back:'车尾',left:'左侧',right:'右侧',top:'车顶'};
       info.coverage??=Object.keys(sides).map(k=>V.native.damagePreview.coverage(model,k));
       el.innerHTML='<h3>车壳形变覆盖</h3><div class="pf-cover">'+Object.values(sides).map((name,i)=>
         '<div>'+name+'<b>'+(info.coverage[i]===null?'—':info.coverage[i]+'%')+'</b></div>').join('')+'</div>'+
         '<p>按每个视角最外层表面估算，包含玻璃。</p>'+
         (info.cells?'<h3>模拟局部撞击</h3><select id="pf-side" aria-label="撞击位置">'+options(Object.entries(sides))+'</select>'+
           '<label class="pf-pressure">控制点位移 <output>0 mm</output><input id="pf-pressure" type="range" min="0" max="250" step="5" value="0"></label>'+
           '<label class="g-check"><input id="pf-colors" type="checkbox" checked>显示形变覆盖</label>'+
           '<p>按成品形变单元模拟挤压。实际碰撞力度、断裂和脱落需试车验证。</p>':'')+
         '<div class="pf-value">'+info.affected.toLocaleString()+' <small>/ '+info.vertices.toLocaleString()+' 顶点</small></div>'+
         '<p><i class="pf-key"></i>跟随形变　<i class="pf-key fixed"></i>刚性跟随</p><p>点选表面查看实际绑定。整车统计包含内饰、玻璃等刚性零件。</p>'+
         '<p>'+(info.panes?'读到 '+info.panes+' 条玻璃破碎记录，实际破碎请试车检查。':'这层没有玻璃破碎记录。')+'</p>';
       viewer.assist({damageMap:true});viewer.view('native');
       if(info.cells){
         const sel=q('#pf-side'),slider=q('#pf-pressure'),map=q('#pf-colors');
         let impact;
         const update=()=>{
           const strength=slider.valueAsNumber/1000;
           if(strength&&!impact)impact=V.native.damagePreview.pressure(model,info.cells,sel.value);
           slider.previousElementSibling.textContent=slider.value+' mm';
           viewer.assist({damageMap:map.checked,impact:strength?{...impact,strength}:null});
         };
         slider.oninput=map.onchange=update;
         sel.onchange=()=>{impact=null;update();viewer.view(sel.value==='left'||sel.value==='right'?'top':'side')};
       }
     }else if(key==='cabin'){
       const n=model.parts.filter(x=>x.cabinFinish||x.compiled.bone==='steeringwheel').length;
       const seats=info.cabinSpace;
       const positions=['driver','passenger'].map(key=>{
         const person=seats?.[key];
         return person?'<p>'+(key==='driver'?'驾驶员':'副驾')+' · '+person.seat.map(v=>Math.round(v*1000)).join(' / ')+' mm</p>'+(V.cabinUI?.reading(person)||''):'';
       }).join('');
       const animation=p.build.seatMode==='animation'&&p.build.seatAnchors;
       el.innerHTML='<h3>驾驶席视角</h3>'+
         (animation?'<p>预览已计入安装时的乘员偏移。实际坐姿请试车确认。</p>':'')+
         '<div class="g-row">'+(seats?.driver?button('person-driver','查看驾驶员'):'')+
         (seats?.passenger?button('person-passenger','查看副驾'):'')+button('camera-cockpit','驾驶位')+'</div>'+
         positions+'<p>回读到 '+n+' 组内饰或方向盘绘制。点击表面查看材质，拖动环视，WASD 移动。</p>'+
         '<p>根据成品座位估算眼位，坐高按 700 mm 估算。游戏相机和人物动作以试车为准。</p><p>屏幕显示静态材质，动态读数请在游戏中检查。</p>';shot('cockpit');
     }else if(key==='plate'){
       const plates=[['plate_r','后牌'],['plate_f','前牌']].filter(([k])=>plateIds(k)?.length);
       const absent=Object.entries({front:'前牌',rear:'后牌'}).filter(([k])=>p.build.plates?.[k]?.off).map(([,name])=>name);
       el.innerHTML='<h3>检查牌面遮挡</h3>'+(absent.length?'<p>'+absent.join('、')+' · 不安装</p>':'')+'<p>点选牌面检查绘制组与关节。旋转到侧面查看各层间距。</p>'+
         (info.plateBoxes?.length?'<p>浅色方框按原生牌位和牌框预留尺寸显示，用来检查遮挡。号码由游戏生成。</p>':'')+
         (plates.length?plates.map(([k,t])=>{
           const rear=k==='plate_r',lid=rear?'rearLid':'frontLid',box=info.plateBoxes.find(b=>b.compiled.bone===k);
           const label=box?'游戏牌跟随'+(box.compiled.owner||'原车安装点'):'模型牌 · '+plateIds(k).length+' 组';
           const requested=p.build.plates?.[rear?'rear':'front'];
           const missing=box&&requested?.surface===lid&&box.compiled.hinge!==lid;
           return button('plate-'+k,t+' · '+label)+(axes.some(a=>a.key===lid)?button('lid-'+lid,rear?'打开后盖检查':'打开前盖检查'):'')+
             (missing?'<p class="g-note caution">当前层未核实车牌随盖开合。请检查盖板成员和车牌跟随对象。</p>':'');
         }).join(''):
         absent.length?'':'<p>当前层没有独立牌照关节的绘制组。固定在车身或保险杠上的牌面可直接点选。</p>');
       if(plates.length)viewer.focusParts(plateIds(plates[0][0]),plates[0][0]==='plate_r'?'back':'front');
       else viewer.view('back');
     }else{
       const risks=[];
       if(info.mounts.some(m=>m.path?.hit))risks.push(['mounts','检查排气路径']);
       if(p.build.lampPoints&&(!lamps.length||out.audit?.some(a=>a.issue)))risks.push(['lamps','核对未重建灯组']);
       if(info.cabinSpace?.driver?.margin<0)risks.push(['cabin','检查头部空间']);
       if(p.build.deformation&&model.parts.some(x=>/^door_[dp]side_f$/.test(x.compiled?.bone)&&!x.compiled.glass&&!x.compiled.affected&&x.compiled.n>300))
         risks.push(['damage','检查刚性门板']);
       el.innerHTML='<h3>已回读成品</h3><div class="pf-value">'+info.vertices.toLocaleString()+' <small>顶点</small></div>'+
         (risks.length?'<div class="pf-review">'+risks.map(([k,t])=>button('review-'+k,t)).join('')+'</div>':'')+
         '<p>'+info.clusters.toLocaleString()+' 个网格分块　·　'+axes.length+' 组活动部件</p>'+
         '<p>'+info.atlas+' 组使用车包贴图　·　'+info.glass+' 组玻璃</p>'+
         '<p>点选车身查看关节和材质，或返回编辑对应零件。切换上方层级，对比远近画面是否丢件。</p>';
       viewer.view('native');
     }
   }
   let dimensions;
   const fallbackSpec=()=>{
     if(p.build.includeWheels||p.route==='replace'&&c.inputs?.donors?.id===p.id)return null;
     return dimensions??=V.compiler.tireSpecs?.load(c.inputs?.levels,V.guideFit.rigKey(p));
   };
   async function load(index){
     const turn=++loading,r=rows[index];
     status('正在读取 '+r.name+'…');q('aside').inert=true;
     try{
       const data=await V.native.finished(result.files,p.id,r.name,r.layer,saved?p.uv:{},fallbackSpec,p.route==='addon'?p.donor:p.id,p.build);
       if(disposed||turn!==loading)return;
       out=data;current=index;
       q('#pf-tier').value=String(index);
       viewer.load(out.model,'native');viewer.sync();modeView(mode);
     }finally{if(!disposed&&turn===loading)q('aside').inert=false}
   }
   dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
   dialog.onkeydown=e=>{if(e.ctrlKey||e.metaKey)e.stopPropagation()};
   dialog.onclick=async e=>{
     const b=e.target.closest('[data-proof]');if(!b)return;
     const k=b.dataset.proof;
     if(k==='exit')return close();
     if(k==='edit'&&picked){close();return c.guide.editFromProof(picked.id)}
     if(k==='accept'){
       close();if(result.key!==V.buildKey(c.store.data))return toast('工程有变更，请重新生成预览。',true);
       return busy(async()=>{
         if(!await c.installCandidate(result))return;
         if(result.catalog)c.table={data:result.catalog,key:result.key,tune:JSON.stringify(V.tuneValues(p))};
         c.proofCandidate=null;toast('已使用预览的游戏文件。可在试车步骤安装或导出。');
       });
     }
     if(!out)return;
     if(k.startsWith('review-'))return modeView(k.slice(7));
     if(k.startsWith('camera-'))return shot(k.slice(7));
     if(k.startsWith('person-')){
       const space=out.info.cabinSpace,person=space?.[k.slice(7)];
       if(!person)return;
       if(viewer.inCabin)viewer.view('exitCockpit');
       viewer.assist({throughGlass:true,referenceBody:{person,frame:space.frame,wheel:space.wheel}});
       return viewer.view('side');
     }
     if(k.startsWith('plate-'))return viewer.focusParts(plateIds(k.slice(6)),k.endsWith('_r')?'back':'front');
     if(k.startsWith('lid-')){
       modeView('motion');
       const sel=q('#pf-axis'),slider=q('#pf-angle');
       sel.value=k.slice(4);sel.onchange();slider.value='35';slider.oninput();
       return;
     }
     if(Object.hasOwn(labels,k))modeView(k);
   };
   q('#pf-tier').onchange=e=>load(+e.target.value).catch(err=>{q('#pf-tier').value=String(current);status(err.message)});
   document.body.append(dialog);dialog.showModal();
   try{
     viewer=V.viewer.create(q('canvas'),id=>{
       const part=out?.model.parts.find(x=>x.id===id)||out?.info.plateBoxes?.find(b=>b.id===id),el=q('#pf-picked');
       el.hidden=!part;if(!part)return;
       const x=part.compiled;
       if(x.plateBox){picked=null;el.textContent=x.label+'安装范围 · 宽、厚、高 '+x.size.join(' × ')+' 毫米';return}
       picked=parts.get(rows[current].drawSources?.[x.index-out.report.draws[0].index]);
       el.innerHTML='<b>'+esc(x.label)+'　·　绘制 '+x.index+'</b><p>关节 '+esc(x.bone||'混合')+'　·　材质 '+x.shader+
         (part.cabinFinish?'　'+esc(V.cabin.finishes[part.cabinFinish]?.label):'')+'</p><p>形变顶点 '+x.affected+' / '+x.n+'</p>'+
         (picked?'<p>'+esc(picked.name)+' · '+esc(picked.material||picked.id)+'</p>'+button('edit','返回编辑这个零件'):'');
       el.scrollIntoView({block:'nearest'});
     });
     await load(current);
   }catch(e){close();throw e}
 }
 V.proof={prepare,pending,compileCandidate};
})();
