(()=>{
 'use strict';
 const V=globalThis.VW,T=THREE,G=V.guideFit,M=V.model,{esc,icon,toast}=V.ui;
 const modes={joined:'跨材质',island:'单片',smooth:'曲面',part:'整件',face:'单面',brush:'笔刷',cut:'描边'};
 const instructions={
   joined:'点车窗或门板，沿接缝跨材质选取。选多了可切换「单片」移除。',
   island:'点选一整片相连的表面，遇到断缝或其他材质停止。',
   smooth:'沿平滑曲面扩选，遇到明显折角停止。',part:'点选当前分件，包括同一分件中相隔的区域。',
   face:'每次只选一个三角面。滚轮放大，按住 Shift 拖动平移。',
   brush:'按住左键涂选可见表面。按住 Alt 拖动旋转，右键平移。',
   cut:'沿边缘逐点描出轮廓，点回起点闭合。仅切当前视角可见面，背面需另选。'
 };
 const button=(id,label,iconName='')=>'<button type="button" data-rg="'+esc(id)+'">'+(iconName?icon(iconName,15):'')+esc(label)+'</button>';
 const choices=(obj,prefix)=>Object.entries(obj).map(([id,label])=>button(prefix+id,label)).join('');
 const options=obj=>Object.entries(obj).map(([id,label])=>'<option value="'+esc(id)+'">'+esc(label)+'</option>').join('');
 const count=sel=>Object.values(sel).reduce((n,a)=>n+a.length,0);
 const full=(model,ids)=>Object.fromEntries(model.parts.filter(x=>ids.includes(x.id)).map(x=>[x.id,Array.from({length:x.triangles},(_,i)=>i)]));
 function merge(a,b,subtract=false){
   const out={...a};
   for(const [id,list] of Object.entries(b)){
     const values=new Set(a[id]);
     for(const x of list)subtract?values.delete(x):values.add(x);
     if(values.size)out[id]=Array.from(values);else delete out[id];
   }
   return out;
 }
 function layout(p){
   const sets=p.sets||[];
   return '<header><strong>'+icon('boxes',20)+' 拆分与重组</strong><span>'+esc(p.name)+'</span>'+button('close','取消','x')+'</header>'+
   '<div class="rg-body"><div class="rg-scene"><canvas aria-label="选择模型表面"></canvas><svg class="rg-path"></svg><div class="rg-brush"></div>'+
   '<div class="rg-views">'+choices({editor:'自由',side:'左侧',opposite:'右侧',front:'正面',back:'背面',top:'俯视'},'view:')+'</div>'+
   '<div class="rg-key"><b></b><span></span></div><div class="rg-tools">'+button('only','只看选区','eye')+button('hide','暂藏选区','eye-off')+button('pull','拉开检查','move-3d')+button('open','试开合','rotate-cw')+'</div></div>'+
   '<div class="rg-panel"><div class="rg-scroll">'+
   (sets.length?'<h3>已建组合</h3><div class="rg-row">'+sets.map((s,i)=>button('set:'+i,s.label+' · '+s.ids.length)).join('')+'</div>':'')+
   '<h3>在车上选面</h3><div class="rg-row rg-doors">'+button('door:leftDoor','建议左门','scan')+button('door:rightDoor','建议右门','scan')+'</div>'+
   '<div class="rg-row rg-modes">'+choices(modes,'mode:')+'</div><p class="rg-tip"></p>'+
   '<label class="rg-range" hidden>笔刷半径<input type="range" min="3" max="58" value="18"><output>18 px</output></label>'+
   '<div class="rg-row rg-edit">'+button('add','加选','plus')+button('remove','移除','minus')+button('undo','退一步','undo-2')+button('clear','清空')+'</div>'+
   '<div class="rg-row rg-cut" hidden>'+button('finish','闭合并切开','scissors')+button('redraw','重画')+'</div>'+
   '<div class="rg-stats"></div><div class="rg-row rg-suggest">'+button('near','查找附近补件','search')+button('mirror','镜像到对侧','flip-horizontal-2')+'</div>'+
   '<div class="rg-row rg-extra" hidden>'+button('accept','加入青色区域','plus')+button('reject','忽略')+'</div>'+
   '<h3>组成一个部件</h3><label>用途与跟随<select class="rg-target">'+
   options({keep:'保留各自设置',...G.follow,moving:'独立升降窗',paint:'加入车漆',omit:'不装入游戏'})+
   Object.entries(V.members.groups).map(([k,g])=>'<optgroup label="'+G.classNames[k]+'">'+options(Object.fromEntries(Object.keys(g).filter(x=>x!=='方向盘').map(x=>[x,x])))+'</optgroup>').join('')+
   '</select></label><label>组合名称<input class="rg-name" maxlength="40" placeholder="可选，自动命名"></label>'+
   '<p class="rg-result"></p>'+button('ungroup','解除组合，保留跟随')+'<div class="rg-status" role="status"></div></div>'+
   '<footer>'+button('apply','应用到车辆','check')+'</footer></div></div>';
 }
 function open(ctx){
   const {c,s,rig,frame}=ctx,original=c.model,p=c.store.data;
   const d=document.createElement('dialog');d.id='vw-regions';d.innerHTML=layout(p);document.body.append(d);
   const $=s=>d.querySelector(s),control=k=>$('[data-rg="'+k+'"]');
   const target=$('.rg-target'),title=$('.rg-name'),canvas=$('canvas'),path=$('.rg-path'),brush=$('.rg-brush');
   const history=[];
   let model=original,draft=p,selection={},extra={},inspect='',mode='joined',remove=false,points=[],stroke,index,doors,redrawFrame;
   let view='editor',hover,dirty=false;
   let once=0;
   const selected=()=>count(selection);
   const matchedSet=()=>draft===p&&p.sets?.find(g=>g.ids.length===Object.keys(selection).length&&
     g.ids.every(id=>selection[id]?.length===model.parts.find(x=>x.id===id)?.triangles));
   const message=(text='',error=false)=>{const status=$('.rg-status');status.textContent=text;status.classList.toggle('warn',error)};
   const protect=fn=>{try{return fn()}catch(e){message(e.message,true)}};
   const topology=()=>index??=M.regions.index(model);
   const snapshot=()=>{history.push({selection,extra,key:target.value,title:title.value});if(history.length>24)history.shift()};
   function filtered(sel){
     return Object.fromEntries(Object.entries(sel).filter(([id,faces])=>faces.length&&!draft.edits[id]?.hidden&&!draft.edits[id]?.noPlate));
   }
   function pick(sel,replace=false){
     const valid=filtered(sel);
     if(!count(valid))throw Error('没有找到可靠区域。可以改用单片、笔刷或描边。');
     snapshot();selection=replace?valid:merge(selection,valid,remove);
     extra={};inspect='';message();render();
   }
   d.showModal();
   const viewer=V.viewer.create(canvas,(id,face)=>{
     if(!id||!Number.isInteger(face)||mode==='cut'||mode==='brush')return;
     protect(()=>{
       if(inspect)return message('正在检查选区，再点一次检查按钮可返回选面。');
       if(extra[id]?.includes(face)){
         const island=new Set(topology().pick(id,face,'island')[id]||[face]);
         const candidate={[id]:extra[id].filter(f=>island.has(f))};
         snapshot();extra=merge(extra,candidate,true);
         if(!remove)selection=merge(selection,candidate);
         message(remove?'已忽略这一片补件。':'这一片补件已加入选区。');return render();
       }
       pick(mode==='part'?full(model,[id]):topology().pick(id,face,mode));
     });
   });
   function surfaceHover(hit){
     clearTimeout(once);
     const id=hit?.object.userData.part.id,face=hit?.faceIndex;
     if(hover?.[id]?.includes(face))return;
     if(hover){hover=null;viewer.surface.show(selection,extra)}
     if(!id||extra[id]?.includes(face)||inspect||stroke||['brush','cut'].includes(mode))return;
     once=setTimeout(()=>{
       if(!d.open||inspect||stroke)return;
       const list=mode==='part'?full(model,[id]):topology().pick(id,face,mode);
       if(count(list)>0){hover=list;viewer.surface.show(selection,extra,'',null,hover)}
     },90);
   }
   function load(keep=false){
     index=doors=null;
     viewer.load(model,'editor',keep);
     viewer.sync(G.offsets(model,draft,true));
     viewer.assist({front:p.build.front,ids:[],fitScale:frame,handles:[],surfaceHover});
     if(!keep)viewer.view(view);
   }
   function transform(){
     const b=model.bounds,size=Math.max(...[0,1,2].map(i=>b[i+3]-b[i]));
     if(inspect==='pull'){
       const i=p.build.front.endsWith('Z')?0:2;
       let avg=0;
       for(const part of model.parts)for(const f of selection[part.id]||[])avg+=part.positions[3*part.indices[3*f]+i]-(b[i+3]+b[i])*.5;
       const a=[0,0,0];a[i]=size*(avg<0?-.19:.19);a[1]=size*.065;
       return new T.Matrix4().makeTranslation(...a);
     }
     if(inspect!=='open')return;
     const key=target.value,joint=rig&&G.pose(c,rig,key);
     if(!joint)throw Error('先在向导中读取底车，再选择有实际转轴的部件。');
     const {axis,pivot}=joint,scale=[1,1,1];
     frame?.axes.forEach((a,i)=>scale[Math.abs(a)-1]=frame.scale[i]);
     const n=new T.Vector3(...axis).multiply(new T.Vector3(...scale)).normalize();
     const sign=V.hingeUI.openingSign(key,joint,draft,s,model.parts.filter(x=>selection[x.id]?.length),selection);
     return new T.Matrix4().makeTranslation(...pivot)
       .multiply(new T.Matrix4().makeScale(...scale.map(x=>1/x)))
       .multiply(new T.Matrix4().makeRotationAxis(n,sign*(key==='wing'?.36:.92)))
       .multiply(new T.Matrix4().makeScale(...scale))
       .multiply(new T.Matrix4().makeTranslation(...pivot.map(x=>-x)));
   }
   function render(){
     clearTimeout(once);hover=null;
     const n=selected(),k=Object.keys(selection).length,more=count(extra),drawing=!!points.length,cut=draft!==p;
     if(!n)inspect='';
     let pose;
     try{pose=transform()}catch(e){inspect='';message(e.message,true)}
     viewer.surface.show(selection,extra,inspect,pose);
     for(const b of d.querySelectorAll('[data-rg]')){
       const op=b.dataset.rg;
       b.setAttribute('aria-pressed',String([inspect,'mode:'+mode,'view:'+view,remove?'remove':'add'].includes(op)));
       b.disabled=(drawing&&!['finish','redraw','undo','clear','close'].includes(op))||
         (['only','hide','pull','open','apply','near','mirror'].includes(op)&&!n)||
         (op==='open'&&(!rig||!['leftDoor','rightDoor','frontLid','rearLid','wing','steering','leftMirror','rightMirror'].includes(target.value)))||
         (op==='finish'&&points.length<3)||(op==='undo'&&!history.length&&!drawing&&!cut)||
         (op==='apply'&&!!more)||((op==='mode:cut'||op.startsWith('set:'))&&cut);
     }
     const t=target.value,label=target.selectedOptions[0].textContent;
     $('.rg-tip').textContent=inspect?'拖动旋转检查。再次点击当前检查按钮，返回选面。':instructions[mode];
     $('.rg-stats').textContent=n?k+' 个分件 · '+n.toLocaleString()+' 个三角面'+(more?' · 待确认 '+more.toLocaleString()+' 面':''):'还没有选面';
     $('.rg-key b').textContent=inspect?control(inspect).textContent:mode==='cut'?('描边 · '+points.length+' 点'):modes[mode]+' · '+(remove?'移除':'加选');
     $('.rg-key span').textContent=more?'青色透视标出待确认的补件':n?'橙色是已选表面':'拖动旋转 · 滚轮缩放';
     $('.rg-extra').hidden=!more;$('.rg-range').hidden=mode!=='brush';$('.rg-cut').hidden=mode!=='cut';
     $('.rg-edit').hidden=mode==='cut'&&!drawing;
     control('add').hidden=control('remove').hidden=mode==='cut';
     $('.rg-result').textContent=t==='keep'?'只提取选区，保留原有材质与跟随。回到向导可整组移动。':t==='omit'?'选区将从成品移除，之后可用「恢复」找回。':
       V.members.stepOf(t)==='plate'&&p.build.plateCleanup?'牌面用于定位游戏车牌。制作时会清除符合条件的遮挡件。':
       (rig?'':'尚未读取底车，制作前将核对绑定。')+label+' · '+(/Door$/.test(t)?'玻璃默认随门固定，升降窗请单独指定。':'用游戏成品预览核对实际结果。');
     title.disabled=t==='omit';
     control('ungroup').hidden=!matchedSet()||!!more||drawing;
     canvas.style.cursor=inspect?'grab':mode==='brush'?'none':'crosshair';
     brush.hidden=mode!=='brush'||!!inspect;
     dirty=!!n||cut||drawing;
   }
   function clearPath(){
     points=[];path.replaceChildren();
   }
   function drawPath(){
     path.innerHTML=points.length?'<polyline points="'+points.map(a=>a.join(',')).join(' ')+'"/>'+points.map(([x,y],i)=>'<circle cx="'+x+'" cy="'+y+'" r="'+(i?3.5:6)+'"/>').join(''):'';
   }
   function resetCut(){
     clearPath();selection=extra={};inspect='';history.length=0;
     if(draft!==p){draft=p;model=original;load(true)}
   }
   function cut(){
     if(points.length<3)throw Error('至少需要三个轮廓点。');
     const out=viewer.surface.project().cut(points);
     const temp=structuredClone(p),res=M.cuts.divide(temp,model,out.selection,out.edges);
     clearPath();history.length=0;draft=temp;model=res.model;selection=full(model,res.ids);extra={};mode='island';remove=false;
     load(true);render();message('已沿轮廓试切。可补选或移除，应用后再切下一处。退一步可重画。');
   }
   function close(){
     watch.disconnect();clearTimeout(once);cancelAnimationFrame(redrawFrame);viewer.dispose();d.close();d.remove();
   }
   function apply(){
     if(c.model!==original||c.store.data!==p)throw Error('工程已变化，请关闭后重新选择。');
     const q=structuredClone(draft),res=M.cuts.divide(q,model,selection);
     const key=target.value,label=title.value.trim()||(key==='keep'?'组合 '+((q.sets?.length||0)+1):V.i18n?.source(target.selectedOptions[0])??target.selectedOptions[0].textContent);
     M.assembly.assign(q,res.model,res.ids,key,label,rig);
     if(res.model.parts.every(x=>q.edits[x.id]?.hidden))throw Error('请至少保留一个可见分件。');
     c.store.commit(next=>{
       if(q.cuts)next.cuts=q.cuts;
       next.edits=q.edits;next.sets=q.sets;next.build=q.build;
       V.guideData.changedParts(next,res.model.parts,res.ids);
       if(key!=='keep')V.guideData.invalidate(next,V.members.stepOf(key)||({moving:'damage',paint:'paint'}[key])||'motion');
     });
     close();c.model=res.model;s.tools=null;s.hiddenTemp.clear();s.single=null;s.sweep=0;
     if(rig)G.rememberRig(c.model,c.store.data,rig);
     c.viewer?.load(c.model);c.guide.resetSelection();c.draw();
     if(ctx.step==='motion'&&key!=='body'&&Object.hasOwn(G.follow,key))c.guide.action('assembly:'+key);
     toast((key==='omit'?'已停用':'已应用「'+label+'」 · ')+res.ids.length+' 个分件。可撤销。');
   }
   function action(text){
     const [op,k]=text.split(':');message();
     if(op==='close')return close();
     if(op==='apply')return apply();
     if(op==='ungroup'){
       const group=matchedSet();if(!group)return;
       if(c.model!==original||c.store.data!==p)throw Error('工程已变化，请重新选择。');
       const i=p.sets.indexOf(group);
       c.store.commit(q=>q.sets.splice(i,1));
       close();s.tools=null;c.guide.resetSelection();c.draw();
       return toast('已解除组合。原有的跟随和材质保持不变。');
     }
     if(op==='finish')return cut();
     if(op==='view'){view=k;viewer.view(k);return render()}
     if(['only','hide','pull','open'].includes(op)){
       inspect=inspect===op?'':op;
       render();
       if(inspect==='open')message('按底车支点试转选区。实际开门动作以试车为准。');
       return;
     }
     inspect='';
     if(op==='mode'){
       mode=k;hover=null;
       if(k==='cut'){remove=false;message('闭合后会以新轮廓作为选区。可在试切后补选。')}
     }
     if(op==='add'||op==='remove')remove=op==='remove';
     if(op==='redraw')clearPath();
     if(op==='undo'){
       if(points.length){points.pop();drawPath()}
       else if(history.length){const a=history.pop();selection=a.selection;target.value=a.key;title.value=a.title;extra=a.extra}
       else if(draft!==p){resetCut();mode='cut'}
     }
     if(op==='clear'){
       if(points.length||draft!==p)resetCut();
       else{snapshot();selection=extra={}}
       title.value='';
     }
     if(op==='set'){
       const group=p.sets[+k];pick(full(model,group.ids),true);
       const keys=new Set(group.ids.map(id=>p.edits[id]?.attach||p.edits[id]?.member));
       const key=keys.size===1?[...keys][0]:null;
       title.value=group.label;target.value=key&&[...target.options].some(a=>a.value===key)?key:'keep';mode='part';remove=false;
     }
     if(op==='door'){
       doors??=topology().doors(p.build.front);
       if(!doors?.[k]||!count(doors[k]))throw Error('未找到成对的车门边界。请点侧窗尝试跨材质选择，或沿门缝描边。');
       pick(doors[k],true);target.value=k;title.value='';mode='joined';remove=false;
       view=k==='leftDoor'?'side':'opposite';viewer.view(view);
       extra=filtered(topology().nearby(selection));
       if(count(extra))message('点青色补件可逐片加入，切到「移除」可逐片忽略。也可试开合后整批选择。');
     }
     if(op==='near'){
       extra=filtered(topology().nearby(selection));
       if(!count(extra))message('附近没有明显独立的补件，可旋转到内侧手动加选。');
     }
     if(op==='accept'){const old=remove;remove=false;pick(extra);remove=old}
     if(op==='reject')extra={};
     if(op==='mirror'){
       const other=topology().mirror(selection,p.build.front);
       if(!count(other))throw Error('找不到可靠的对称表面，请在另一侧手动选择。');
       pick(other,true);const otherKey=M.assembly.opposite(target.value);
       target.value=[...target.options].some(a=>a.value===otherKey)?otherKey:'keep';title.value='';
       view=view==='side'?'opposite':'side';viewer.view(view);message('已转到对侧选区。只应用当前橙色部分。');
     }
     render();
   }
   d.onclick=e=>{const b=e.target.closest('[data-rg]');if(b)protect(()=>action(b.dataset.rg))};
   d.oncancel=e=>{e.preventDefault();if(points.length)action('redraw');else if(!dirty||confirm('放弃未应用的选区并关闭？'))close()};
   d.onkeydown=e=>{
     if(e.target.tagName==='INPUT')return;
     if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();protect(()=>action('undo'))}
     if(e.key==='Enter'&&points.length){e.preventDefault();protect(cut)}
   };
   target.onchange=()=>{inspect='';message();render()};
   const range=$('.rg-range input');
   range.oninput=()=>{$('output').textContent=range.value+' px';brush.style.width=brush.style.height=2*range.value+'px'};
   range.oninput();
   const xy=e=>{const rect=canvas.getBoundingClientRect();return [e.clientX-rect.left,e.clientY-rect.top]};
   const consume=e=>{e.preventDefault();e.stopImmediatePropagation()};
   function paint(e){
     const [x,y]=xy(e),r=Number(range.value),from=stroke.last||[x,y];
     const n=Math.min(100,Math.max(1,Math.ceil(Math.hypot(x-from[0],y-from[1])/(r*.6))));
     for(let i=1;i<=n;i++){
       const add=stroke.raster.brush(from[0]+(x-from[0])*i/n,from[1]+(y-from[1])*i/n,r);
       selection=merge(selection,filtered(add),remove);
     }
     stroke.last=[x,y];
     if(!redrawFrame)redrawFrame=requestAnimationFrame(()=>{redrawFrame=0;render()});
   }
   canvas.addEventListener('pointerdown',e=>{
     if(inspect||!['cut','brush'].includes(mode))return;
     if((e.button||e.shiftKey||e.altKey)&&!points.length)return;
     consume(e);if(e.button||stroke)return;
     protect(()=>{
       message();
       if(mode==='brush'){
         const raster=viewer.surface.project();snapshot();extra={};stroke={raster,id:e.pointerId};
         canvas.setPointerCapture(e.pointerId);paint(e);return;
       }
       const a=xy(e);
       if(points.length>=3&&Math.hypot(points[0][0]-a[0],points[0][1]-a[1])<10)return cut();
       if(points.length>=32)throw Error('最多 32 个轮廓点，请闭合或退一步。');
       if(!points.length)viewer.surface.project();
       points.push(a);drawPath();render();
     });
   },true);
   canvas.addEventListener('pointermove',e=>{
     if(mode==='brush'){
       const [x,y]=xy(e);brush.style.left=x+'px';brush.style.top=y+'px';
       if(stroke&&stroke.id===e.pointerId){consume(e);protect(()=>paint(e))}
     }
   },true);
   for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,e=>{
     if(stroke?.id===e.pointerId){consume(e);stroke=null;render()}
   },true);
   canvas.addEventListener('wheel',e=>{if(points.length||stroke)consume(e)},{capture:true,passive:false});
   const watch=new ResizeObserver(()=>{
     if(d.open&&points.length){clearPath();render();message('窗口尺寸变化，请重新描边。')}
   });
   watch.observe(canvas);
   load();render();
 }
 V.regionUI={open};
})();
