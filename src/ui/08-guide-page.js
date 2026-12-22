// Single-task presentation. The controller owns selections, camera, edits and drafts.
(() => {
 'use strict';
 const V=globalThis.VW,{$,btn,esc,icon}=V.ui,G=V.guideFit;
 const titles={
   fit:['校准车轮与轮拱','拖动圆点调整车身，分别校准前后轮距。切到「排气位置」可在尾管上选点。'],
   paint:['选择车漆范围','点选车身表面，加入或移出橙色范围。切换涂装模式，看看图案怎样跨过门缝。'],
   badge:['校准车标与贴图','橙框标出当前分件。直接拖动车标或圆点调整位置，滚轮放大检查图案。'],
   lights:['划分灯组','选择灯组，检查橙色范围。点选修正成员，再把确认的零件绑定到参考车。'],
   motion:['设置跟随与转轴','点选需要一起移动的零件。拖动下方滑杆，在展开状态检查和修正选区。'],
   plate:['定位车牌','点选安装面，游戏牌会跟随对应部件。前后牌可以分别设置。'],
   damage:['车损与玻璃','点选车窗，调整玻璃归属和升降方式。漏识别的窗片可点选后将部件分类改为玻璃。'],
   seat:['校准座椅与方向盘','先调整乘员坐高，再编辑座椅模型和方向盘。拖动座椅模型不会移动人物。'],
   drive:['设置声浪与操控','单独选择发动机声音，保留当前参考车、车身和驾驶设置。'],
   review:['核对制作结果','检查待复查项目，生成试车版本。实测后按问题返回对应步骤。']
 };
 const short=['车轮','车漆','车标','灯光','活动部件','车牌','车损与镜','驾驶位','手感与声浪','试车'];
 const label={fit:'车身',paint:'喷漆区',badge:'车标',lights:'灯罩',motion:'活动件',damage:'玻璃',seat:'座椅'};
 const views=[['editor','自由'],['front','正面'],['side','侧面'],['back','背面'],['top','俯视']];
 const action=(key,text,icon='',cls='g-option',disabled=false,extra='')=>btn('walk:'+key,text,icon,cls,(disabled?' disabled ':'')+extra);
 const chip=(k,text,on,disabled=false)=>action(k,text,'','g-chip',disabled,`aria-pressed="${!!on}"`);
 const row=(s,cls='')=>`<div class="g-row ${cls}">${s}</div>`;
 const hint=(text,warning=false)=>`<div class="g-note ${warning?'caution':''}">${icon(warning?'triangle-alert':'info',16)}<span>${esc(text)}</span></div>`;
 const sub=s=>`<h3>${esc(s)}</h3>`;
 const sel=(text,id,opts,value)=>`<label class="g-select">${esc(text)}<select id="${id}">${Object.entries(opts).map(([k,v])=>`<option value="${esc(k)}" ${value===k?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
 function noteReceipt(p){
   const lines=p.built.receipt||[];
   return `<div class="g-ledger"><strong>三档模型 · ${p.built.rows.length} 层已回读</strong>
     ${lines.map(text=>'<div>'+esc(text)+'</div>').join('')}
     <p>已核对模型位置、跟随和喷漆遮罩。实际动作、灯光与显示仍需试车。</p></div>`;
 }
 function tools(ctx) {
   const {c,p,step,s,scan,ids,groups,current,rig,selected,frame}=ctx;
   const groupName=k=>step==='motion'?G.follow[k]:step==='fit'?G.wheelNames[k]:k;
   const buttons=(test=()=>true)=>row(Object.keys(groups).map((k,i)=>test(k)?chip('group:'+i,groupName(k),s.group===k):'').join(''));
   const groupButtons=buttons();
   const part=selected||scan.by.get(ids[0]);
   const canMove=ids.length>0&&!['paint','review','drive'].includes(step);
   const motion=step==='motion';
   const picked=part?`<div class="g-selection"><i style="background:${esc(part.color)}"></i><span>${esc(current||scan.role(part))}</span><small>${ids.length} 个分件</small>${action('focus','定位','focus','g-link')}</div>`:'';
   const align=canMove?row(action('demo','拖动演示','mouse-pointer-2','g-link')+action('reset','复位','rotate-ccw','g-link'),'between'):'';
   const type=part?sel('部件分类','g-role',Object.fromEntries(V.model.roles.map(x=>[x,x])),scan.role(part)):'';
   const recognised=n=>`<div class="g-find">${icon('scan-line',17)}${esc(n)}</div>`;
   const missing=Object.keys(groups).length?'':hint('未识别到'+G.categories[step]+'。请在车上点选零件，再指定用途。',true);
   const ref=s.loading?'正在读取参考车…':s.error||'选择参考车文件，可核对游戏里的轮心与活动位置。';
   const load=!rig&&!s.loading?(V.desktop?.available?action('rig','重新读取','refresh-cw','g-link'):action('levels','选择 levels.rpf','folder-open','g-link')):'';
   const refLine=rig?'':`<div class="g-ref">${esc(ref)} ${load}</div>`;
   if(V.memberUI.managed(step))return V.memberPage.panel(ctx,{align,refLine});
   switch(step){
    case 'fit':{
     const n=Object.keys(scan.wheels).length;
     const good=n===4&&frame?.method==='wheels';
     const body=s.group==='body';
     return (good&&ctx.tire?'':good?recognised(rig?'已匹配四个轮心，蓝色十字为参考位置':'已找到四个轮心'):n===4&&!frame?recognised('已识别四组车轮，等待参考车数据'):hint('识别到 '+n+' 组车轮。轮心不足时会按外形估算，点选轮胎可以重新指定用途。',true))+
       (ctx.tire?'':sub('轮组来源'))+row(chip('stock','游戏原车',!p.build.includeWheels)+chip('custom','导入模型',p.build.includeWheels),'g-pair')+
       `<p class="g-small">${p.build.includeWheels?'会写入源轮组。若实车出现两套轮胎，改回游戏原车。':ctx.tire?(ctx.tire.data.verified?'已核对原车胎宽和外径。':'按原车碰撞体显示胎宽和外径。')+'轮毂造型为示意。':'暂用源轮定位，尚未读取原车轮胎尺寸。'}</p>`+
       (V.calibration?.panel(ctx)||'')+
       (p.build.includeWheels?sub('调整对象')+row(chip('body','整个车身',body)+Object.keys(groups).map((k,i)=>chip('group:'+i,groupName(k),s.group===k)).join('')):'')+
       (!body&&p.build.includeWheels?`<label class="g-check"><input type="checkbox" id="g-mirror" ${s.mirror?'checked':''}>左右车轮一起移动</label>`:'')+
       (selected?type:'')+align+refLine+
       `<details><summary>校正车头方向</summary><p>切到俯视，选出车头朝向。</p>${row([['+Z','向下'],['-Z','向上'],['+X','向右'],['-X','向左']].map(([a,b])=>chip('axis:'+a,b,p.build.front===a)).join(''))}</details>`;
    }
    case 'paint':
     return (p.build.liveryProjection?'':recognised('橙色 · '+scan.paint.length+' 件随车身喷漆'))+
       row(chip('plain','普通车漆',!p.build.liveryProjection)+chip('project','跨部件涂装',!!p.build.liveryProjection),'g-pair g-paint-mode')+
       (p.build.liveryProjection?V.coatingUI.panel(ctx):hint('游戏中换色时，橙色范围随车身一起换色。选择「跨部件涂装」可添加图案。'))+
       (ctx.coating?.edit?'':(
       sub('修正喷漆范围')+V.memberPage.editBar(ctx)+(selected?type:'')+V.memberPage.list(ctx)+
       action('paintReset','恢复识别出的喷漆范围','rotate-ccw','g-link')));
    case 'motion':{
     const key=s.attach,info=rig?V.compiler.attachmentInfo(rig,key):null;
     const valid=!!info?.supported;
     const unbound=s.changed||s.group!==s.attach;
     const axis=unbound?'':V.hingeUI?.panel(ctx)||'';
     const select=action('regions','在车上拆分与重组','boxes','g-option g-fill')+missing+'<div class="g-motion-groups">'+groupButtons+'</div>'+picked;
     if(axis&&s.axisEdit)return select+axis;
     return select+
       (info&&!valid?hint('这辆参考车没有对应的活动位置。可以换一个跟随对象，或把它固定在车身上。',true):refLine)+
       (valid&&!unbound?V.productionUI.motion(ctx):'')+
       (key==='wing'&&p.build.wingFixed?'':axis)+
       (unbound&&ids.length?hint('先应用跟随关系，再设置该组的转轴和检查开合。'):'')+
       (key!=='body'&&!(key==='wing'&&p.build.wingFixed)&&valid&&ids.length&&!s.axisEdit&&!unbound?`<div class="g-pose"><label>检查活动范围<input type="range" id="g-angle" min="0" max="100" value="${Math.round((s.sweep||0)*100)}" aria-label="检查活动范围"></label><div class="g-row between"><small>合上</small>${action('animate','播放一次','activity','g-link')}<small>展开</small></div></div>`:'')+
       (valid&&key!=='body'&&!(key==='wing'&&p.build.wingFixed)?`<p class="g-small">已应用的转轴和绑定会写入游戏。展开角度仅用于预览。</p>`:'')+
       (V.guideTools?.motion(ctx)||'')+
       (valid&&!unbound&&ids.length?V.entryUI?.panel(ctx)||'':'')+
       row(chip('join','增减成员',s.join&&s.mode!=='move')+chip('single','单选',!s.join&&s.mode!=='move')+chip('mode:move','移动',s.mode==='move',!ids.length))+
       sel('跟随对象','g-follow',G.follow,key)+
       (rig&&ids.length?action('parentPick',s.picking==='parentPick'?'取消选择':'在车上点选跟随对象','mouse-pointer-2','g-option g-fill'):'')+
       (s.picking==='parentPick'?hint('点一下车门、盖板或保险杠，让选中零件跟它一起动。可按 Ctrl+Z 撤销。'):'')+
       action('bind',s.changed?'保存跟随关系':'应用到选中零件','link-2','g-option g-fill',(!ids.length&&!s.changed)||!!info&&!valid)+
       (key==='steering'?action('step:seat','到驾驶位调整旋转支点','crosshair','g-link'):'')+
       (ids.length&&!s.axisEdit?row((valid&&key!=='body'&&!(key==='wing'&&p.build.wingFixed)?action('align',s.picking===true?'取消整组平移':'整组平移到参考车支点','crosshair','g-link'):'')+
         action('reset','恢复位置','rotate-ccw','g-link'),'between'):'')+
       (s.picking===true?hint('点选橙色零件上的对齐位置。整组零件会平移，让这个位置对准参考车支点。转轴保持不变。',true):'')+
       (s.mode==='move'?action('demo','拖动演示','mouse-pointer-2','g-link'):'');
    }
    case 'badge':{
     const choices=groups[s.group]||[];
     const names=Object.fromEntries(choices.map((id,i)=>{
       const x=scan.by.get(id);
       return [id,(i+1)+' · '+(x.textures?.normal&&x.imageIndex!=null?'图案 · ':x.imageIndex==null?'立体 · ':'')+x.name+' / '+x.material];
     }));
     const valid=part&&scan.role(part)==='车标';
     return missing+groupButtons+
       (choices.length>1?sel('选择分件','g-part',{'*':'整组移动 · '+choices.length+' 件',...names},ids.length===1?part?.id:'*'):'')+
       picked+(valid&&ids.length===1?V.badgeView.card(part):'')+
       (part?action('reset','位置复位','rotate-ccw','g-link'):'')+
       (valid&&ids.length===1?action('map','替换车标图案','images','g-option g-fill',!part.uv||!!part.sourceId)+
         (part.sourceId?hint('独立区域与原件共享贴图，无法单独换图。',true):!part.uv?hint('这个分件没有贴图坐标。请选择带贴图的分件。',true):''):'')+
       V.badgeView.controls(p)+(part&&ids.length===1?type:'')+
       (part&&!valid?hint('选中的零件还没有标记为车标。请先确认部件分类。'):'');
    }
    case 'damage':{
     const mirror=k=>/镜片|镜壳|镜座/.test(k),window=k=>!mirror(k),keys=Object.keys(groups);
     const isMirror=part&&scan.role(part)==='后视镜';
     const lens=isMirror&&V.compiler.mirrorLens(part,p.edits[part.id])&&p.edits[part.id]?.paintable!==true;
     const edit=isMirror?p.edits[part.id]:null;
     const choice=edit?.mirrorLens===undefined?'auto':edit.mirrorLens?'lens':'case';
     const groupsPanel=(keys.some(window)?sub('车窗')+buttons(window):'')+
       (keys.some(mirror)?sub('后视镜')+buttons(mirror):'');
     const panes=part&&scan.role(part)==='玻璃';
     return V.productionUI.settings(ctx)+missing+groupsPanel+(panes?V.glassUI.pieces(ctx):'')+picked+
       (panes?V.productionUI.parts(ctx):'')+align+(part&&ids.length===1?type+(panes?'':V.productionUI.parts(ctx)):'')+
       (isMirror&&ids.length===1?sel('后视镜用途','g-mirror-lens',{auto:'按源模型识别',lens:'镜片',case:'镜壳或支架'},choice):'')+
       (isMirror?hint(lens?'优先绑定独立镜片，匹配原车镜面材质。手动跟随设置优先，反射与受损效果需试车确认。':'镜壳和支架通常随后视镜总成运动。点选单个分件可指定镜片。'):
         hint('从游戏成品预览检查车损分布。离参考车过远的区域保留刚性，车窗破碎和维修请进游戏检查。'));
    }
    case 'drive':{
     const sound=V.soundUI.panel(p)+sub('驾驶手感');
     const editable=p.route==='addon'&&p.donor==='phoenix';
     if(!editable)return sound+recognised('沿用 '+(V.vehicles.get(G.rigKey(p))?.name||G.rigKey(p))+' 的驾驶手感')+
       hint('当前车型沿用原车的操控参数。试车后可在清单中记录问题。')+
       action('trials','查看试车清单','clipboard-check');
     const fields=V.api.get('tuning','phoenix').fields,value=V.tuneValues(p);
     return sound+row(chip('factory','保留原车',!p.build.independentHandling)+chip('tune','自定义',p.build.independentHandling),'g-pair')+
       (p.build.independentHandling?fields.map(f=>`<label class="g-tune">${esc(f.label)}<input type="range" data-tune="${f.id}" min="${f.min}" max="${f.max}" step="${f.step}" value="${value[f.id]}"><small>${esc(f.tip)}</small></label>`).join('')+action('resetTune','恢复参考车设置','rotate-ccw','g-link')+hint('独立操控表需要另存和配套安装。当前车库不自动安装这张表。',true):hint('保留 Phoenix 的原车参数，车辆使用游戏原有的操控设置。'));
    }
    case 'review':{
     const g=V.guideData.normalize(p),steps=V.guideData.steps.slice(0,-1),pending=steps.filter(k=>!g.done.includes(k));
     const built=p.built?.guideRevision===V.guideRevision&&p.built.key===V.buildKey(p)&&c.files.length;
     const target=p.route==='replace'?p.id:p.donor;
     const compatible=p.route==='addon'?V.vise.supportsAddon(target):V.targetStatus(target).available||c.inputs?.donors?.id===target;
     const warnings=built?(p.built.warnings||[]):[];
     const reinstall=V.behavior?.reinstall(p);
     return recognised('已确认 '+(steps.length-pending.length)+' / '+steps.length+' 项'+(built?' · 已生成游戏模型':''))+
       (reinstall?hint(reinstall,true):'')+
       action('proof','游戏成品预览','box','g-option g-fill')+(built?noteReceipt(p):'')+
       (pending.length?sub('待确认项目')+row(pending.map(k=>chip('step:'+k,G.classNames[k]+(g.recheck.includes(k)?' · 复查':''),false)).join('')):'')+
       (!compatible?hint('该参考车需要其他模板。请换一辆可制作的车，或在更多工具里提供原车文件。',true)+action('target','更换参考车','car'):'')+
       (warnings.length?`<details><summary>制作提醒 · ${warnings.length}</summary>${warnings.map(w=>hint(w)).join('')}</details>`:'')+
       (!V.desktop?.available&&!built&&(!c.inputs?.levels||p.route==='addon'&&!c.inputs?.packs)?hint('点下方制作，选择游戏目录里的 '+(p.route==='replace'?'levels.rpf':p.build.independentHandling?'levels.rpf、packs.rpf 和 data.rpf':'levels.rpf 和 packs.rpf')+'。可一次多选。'):'')+
       (built?row(action('native','看成品模型','box')+action('export','导出文件','download')):'')+
       (p.build.independentHandling?hint('请在编译页单独导出操控表。车库暂不支持安装独立操控表。',true)+action('compile','打开编译页','sliders-horizontal'):'')+
       sub('按试车问题返回修改')+row(Object.entries({body:'车轮偏移',livery:'涂装错位',badge:'车标缺失',lamps:'灯组错位',boot:'开合异常',plate:'车牌错位',mirror:'后视镜异常',glass:'车窗异常',enter:'坐姿问题',drive:'手感问题'}).map(([k,v])=>chip('fix:'+k,v,p.trials[k]==='fail')).join(''))+
       action('trials','完整试车记录','clipboard-check','g-link')+action('report','导出记录','download','g-link');
    }
   }
 }
 function render(state){
   const {p,step,scan,c,ids,s}=state,g=V.guideData.normalize(p),steps=V.guideData.steps,i=steps.indexOf(step);
   const [title,desc]=step==='fit'&&state.tire?.targets?
     ['校准车轮与轮拱','拖动圆点移动车身。'+(state.tire.targets.selection.size&&s.showSource!==false?'青色轮廓标出源胎，':'')+'蓝色十字标出原车轮心。']:
     step==='paint'&&state.coating?.edit?
     ['跨部件涂装','已按车身曲面展开 '+scan.paint.length+' 个漆面分件。选择图案，在车上调整位置。']:
     step==='motion'&&s.axisEdit?
     /Door$/.test(s.attach)?['设置车门铰链','选门缝，试开，再应用。选择左右对称可同时保存两扇门。']:
     ['设置旋转轴','让 A、B 两点对准铰链或支架。点「应用转轴」保存，点「取消」放弃这次调整。']:
     titles[step],last=i===steps.length-1;
   const slot=G.rigKey(p),name=V.vehicles.get(slot)?.name||slot;
   const nav=$('#panel'),side=$('#inspector'),hud=$('#guide-hud');
   nav.className='guide-rail';
   nav.innerHTML=`<div class="g-track">${steps.map((k,n)=>`<button type="button" data-do="walk:step:${k}" class="${g.done.includes(k)?'done':g.recheck.includes(k)?'again':''}" ${k===step?'aria-current="step"':''} title="${G.classNames[k]}${g.recheck.includes(k)?' · 请复查':''}"><i>${g.done.includes(k)?icon('check',13):g.recheck.includes(k)?'!':n+1}</i><b>${short[n]}</b></button>`).join('')}</div>`;
   hud.innerHTML=`<div class="g-model${s.view==='cockpit'?' inside':''}"><b translate="no">${esc(p.name)}</b>${action('target',(p.route==='replace'?'替换 ':'参考 ')+(name||'选择车型'),'chevron-down','g-target')}</div>
     <div class="g-view-tools">
       <div class="g-view">${views.map(([k,n])=>chip('view:'+k,n,s.view===k)).join('')}${chip('view:cockpit',s.view==='cockpit'?'退出座舱':'第一人称',s.view==='cockpit')}</div>
       <div class="g-view g-visibility">${chip('glass','穿透玻璃',s.glass)+chip('cabin','只看座舱',s.cabin)+chip('solo',s.solo?'显示整车':'只看选中',s.solo,!ids.length)+action('proof','成品预览','box','g-chip pf-open')}</div>
     </div>
     ${V.guideTools?.toolbar(state)||''}
     ${V.calibration?.hud(state)||''}
     ${state.coating?.proof?'<div class="ink-proof">'+(state.coating.proof==='grid'?'棋盘格':'校准线')+' · 仅供检查</div>':''}
     <div id="g-hover"></div>
     <div class="g-camera">${action('view:editor','重置视角','rotate-ccw','g-link')}<span>${s.box?'拖动框选可见表面　·　单击仍可点选':s.picking?'在模型上点击目标　·　再次点击工具可取消':state.coating?.mode==='drag'&&V.compiler.coating.custom(state.coating.layer)?'漆面上滚轮缩放图案　·　空白处缩放视角':s.view==='cockpit'?'左键环视 · 右键平移 · 滚轮变焦 · WASD 移动 · Q/E 升降':'拖动空白处旋转　·　滚轮缩放'}</span></div>`;
   const report=V.trials(p).find(t=>G.jobs[t.id]===step&&p.trials[t.id]==='fail');
   side.innerHTML=s.tools?V.guideTools.panel(state):`<div class="g-content">
     <div class="g-step"><strong>${String(i+1).padStart(2,'0')}</strong> / ${steps.length}　${G.classNames[step]}${g.recheck.includes(step)?'<em>需要复查</em>':''}</div>
     <h2>${title}</h2><p class="g-instructions">${desc}</p>
     ${report?hint('试车反馈 · '+report.symptom+'。'+report.task,true):''}
     ${tools(state)}
     ${!c.viewer?hint('当前未启用三维显示，可先保存工程或通过更多工具编辑。',true):''}
     </div>
     <div class="g-bottom">${last?
       row(action('prev','上一步','chevron-left','g-option')+action('build',V.desktop?.available?'制作并检查安装':'制作游戏模型','package','g-next'),'g-buttons'):
       row(action('prev','上一步','chevron-left','g-option',!i)+action('next','确认并继续','arrow-right','g-next'),'g-buttons')}
       ${last?action('saveExit','保存进度并返回首页','','g-link'):action('later','暂时跳过','','g-link')}
     </div>`;
 }
 V.guidePage={render};
})();
