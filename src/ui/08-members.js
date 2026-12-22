(() => {
 'use strict';
 const V=globalThis.VW,M=V.members,G=V.guideFit,{btn,esc,icon}=V.ui;
 const button=(op,name,on=false,disabled=false,cls='g-chip',glyph='')=>
   btn('walk:'+op,name,glyph,cls,'aria-pressed="'+!!on+'"'+(disabled?' disabled':''));
 const link=(op,name,glyph,disabled=false)=>button(op,name,false,disabled,'g-link',glyph);
 const note=(t,warn=false)=>`<div class="g-note ${warn?'caution':''}">${icon(warn?'triangle-alert':'info',16)}<span>${esc(t)}</span></div>`;
 const row=(html,cls='')=>`<div class="g-row ${cls}">${html}</div>`;
 function editBar({s,step,ids}){
   const paint=step==='paint';
   const message=s.mode==='split'?'点选一个零件，沿不相连的表面拆分。相连表面会保持完整。':
     s.mode==='move'?'拖动圆点移动整组并确认其归属。换个视角调整深度。':
     (s.box?'拖框选择画面上可见的零件，':'点击模型，')+
     ({toggle:'把零件加入或移出橙色范围。',add:'添加遗漏的零件。',remove:'移出选中的零件。'})[s.mode];
   return (!paint?row(button('mode:toggle','编辑成员',s.mode!=='move')+
        button('mode:move','移动整组',s.mode==='move',!ids.length),'g-pair'):'')+
     (s.mode==='move'?'':row(button('mode:add','加选',s.mode==='add')+button('mode:remove','移除',s.mode==='remove')+
       button('box','框选',s.box)+button('mode:split','拆分',s.mode==='split'),'g-pick'))+
     `<p class="g-small">${esc(message)}</p>`+
     (paint?row(button('mode:toggle','点选切换',s.mode==='toggle')):'');
 }
 function plateLabel(x){
   const key=(x.material||'')+' '+x.name;
   if(/screw|bolt|rivet|螺钉|螺丝/i.test(key))return '螺钉';
   if(/shadow|阴影/i.test(key))return '阴影';
   if(/frame|holder|边框/i.test(key))return '牌框';
   if(/atlas|decal|graphic|图案/i.test(key))return '牌面图案';
   if(/base|backplate|底板/i.test(key))return '底板';
   return x.name;
 }
 function list({scan,p,ids,step}){
   const names=ids.map((id,i)=>{
     const x=scan.by.get(id),e=p.edits[id];
     const label=(x.sourceId?'独立区域 '+(id.includes('g')?id.split('g')[1]:(Number(id.split('i')[1])+1))+' · ':'')+x.material;
     const name=step==='plate'?plateLabel(x):x.name;
     return `<li><button type="button" class="g-member" data-do="walk:piece:${id}" title="定位 ${esc(x.name)}"><b>${i+1}　${esc(name)}${e?.noPlate?' · 未安装':''}</b><small>${esc(label)}</small></button>
       ${step==='plate'?link('platePart:'+id,e?.noPlate?'恢复':'不装',e?.noPlate?'eye':'eye-off'):''}${e?.noPlate?'':link('exclude:'+id,'移出','minus')}</li>`;
   }).join('');
   return `<details class="g-members"><summary>${step==='paint'?'喷漆':'组内'}分件 · ${ids.length}</summary>
     <p>${step==='plate'?'按材质名推测用途。点名称核对实物。「不装」从成品去掉这一件，「移出」让它留在车上。':'点击名称定位。移出只改变归属，不会删除模型。'}</p><ul>${names}</ul></details>`;
 }
 function plate({ids,rig,p,s,frame,scan},node){
   const off=!!ids.length&&ids.every(id=>p.edits[id]?.noPlate),e=p.edits[ids[0]],degrees=e?.tilt?.degrees||0;
   const desc=rig&&node?V.compiler.plateOwner(rig,node):null;
   const rear=s.group==='后牌',lid=rear?'rearLid':'frontLid';
   const at=ids.length&&ids.every(id=>p.edits[id]?.attach===e?.attach)?(e?.attach||'stock'):'mixed';
   const valid=key=>!rig||V.compiler.attachmentInfo(rig,key).supported;
   return (ids.length?row(button('plateOff:show','保留模型牌',!off)+button('plateOff:hide','隐藏模型牌',off),'g-pair'):'')+
     (!ids.length?note('模型里未找到这侧号牌。选中已有牌面和边框加入，或略过这一侧。'):off?note('本侧选中的牌面与附件不会写入成品。可以随时恢复。'):
     '<p class="g-small">有原车图案残留？点左侧「选件」，再点车上的底板，选择「从成品移除」。</p>'+
     `<h3>跟随位置</h3>`+row(button('plateParent:stock','原车安装点',at==='stock',rig&&!node)+
       button('plateParent:body','固定车身',at==='body')+
       button('plateParent:'+lid,rear?'后盖':'前盖',at===lid,!valid(lid)))+
     (!valid(lid)?`<p class="g-small">没有找到可跟随的${rear?'后盖':'前盖'}。可选${node?'原车安装点或':''}固定车身。</p>`:'')+
     (desc?`<p class="g-small">原车安装点跟随${esc(desc)}。牌照灯可在「灯光」里单独设置。</p>`:'')+
     (rig?row(button('parentPick',s.picking==='parentPick'?'取消选择':'在车上点选跟随对象',s.picking==='parentPick',false,'g-option g-fill','mouse-pointer-2')):'')+
     (s.picking==='parentPick'?note('现在点车门、保险杠或盖板。蓝色提示会显示牌面将跟随谁。'):at!=='stock'&&G.follow[at]?note('当前跟随'+G.follow[at]):'')+
     row(button('platePick',s.picking==='platePick'?'取消选点':'点选安装面',s.picking==='platePick')+button('plateMount','对准原车',false,!node||!frame)+button('plateCenter','居中'))+
     (s.picking==='platePick'?note('点击安装位置。点到盖板或保险杠时，模型牌会跟随该部件。'):'')+
     row(button('spacing:-2','向内 2 mm',false,!frame)+button('spacing:2','向外 2 mm',false,!frame)+link('view:side','从侧面看','eye'))+
     `<label class="g-tune">牌面倾角　<output id="g-degrees">${degrees}°</output><input id="g-tilt" type="range" min="-70" max="70" step="1" value="${degrees}"></label>`)+
     note('这里编辑源模型牌。选择跟随对象后改用模型牌，不生成游戏号码。');
 }
 function steering({ids,p,rig,s},node){
   return `<h3>旋转支点</h3>`+
     (!node||!rig?note('读取参考车后，可单独调整方向盘的旋转中心。') :
     row(button('pivotCenter','按模型居中',false,!ids.length)+button('pivotPick',s.picking?'取消选点':'点选中心',!!s.picking,!ids.length)+
       link('pivotReset','恢复','rotate-ccw',!p.build.steeringPivot&&!p.build.hinges?.steering))+
     (s.picking?note('点击橙色方向盘的中心位置，零件本身保持不动。'):'')+
     `<div class="g-pose"><label>检查转动<input type="range" id="g-angle" min="-100" max="100" value="0" aria-label="检查方向盘旋转"></label>
     <div class="g-row between"><small>左转</small>${link('animate','播放一次','activity')}<small>右转</small></div></div>`+
     note((p.build.hinges?.steering?'已在活动部件设置旋转轴。点选新中心会恢复原车轴向。':p.build.steeringPivot?'已设置支点。制作时会写入并检查三档数据。':'当前沿用参考车支点。')+'转动演示只用于检查旋转中心。'));
 }
 function panel(ctx,{align,refLine}){
   const {p,s,step,ids,groups,rig}=ctx,keys=Object.keys(groups),node=M.socket(s.group,rig?.bones||[]);
   const missing=rig&&!node,off=step==='plate'&&ids.length&&ids.every(id=>p.edits[id]?.noPlate);
   const bound = ids.filter(id=>p.edits[id]?.member===s.group&&!p.edits[id]?.attach&&!p.edits[id]?.noPlate).length;
   const label=step==='lights'?'灯组':step==='plate'?'位置':'部件';
   const choices=step==='lights'?
     `<label class="g-select">${label}　·　按驾驶员视角区分左右<select id="g-groups">${keys.map(k=>`<option value="${esc(k)}" ${k===s.group?'selected':''}>${esc(k)}${groups[k].length?'　'+groups[k].length+' 件':''}</option>`).join('')}</select></label>`:
     row(keys.map((k,i)=>button('group:'+i,k,k===s.group)).join(''));
   const count=ids.filter(id=>!p.edits[id]?.noPlate).length;
   const title=`<div class="g-selection"><i style="background:#ef6a30"></i><span>${esc(s.group)}</span><small>${count===ids.length?count+' 件':count+' / '+ids.length+' 件在用'}</small>${link('focus','定位','focus',!ids.length||off)}</div>`;
   const leading=step==='seat'?V.cabinUI?.panel(ctx)||'':'';
   const decide=step==='plate'?'':row(button('applyMembers',bound===ids.length&&ids.length?'整组已绑定':'绑定到'+s.group,false,!ids.length||missing||bound===ids.length,'g-option g-fill','link-2'))+
     `<p class="g-small">${bound} / ${ids.length} 件已绑定。未确认的分件沿用默认归属。绑定整组会替换原跟随关系。</p>`;
   const advisory=step==='lights'?'只选择需要点亮的表面，灯罩和灯壳分开保留。在成品预览核对灯点，光晕、投射与信号时机请试车确认。':
     '座椅绑定与拖动只移动座椅模型。请在乘员与握位中单独调整人物定位点。';
   const split=ctx.candidates.length?note('有 '+ctx.candidates.length+' 件模型包含左右两侧的独立表面。可分开处理，原有位置会保留。')+
     button('splitSides','分开左右共用件',false,false,'g-option g-fill','scissors'):'';
   const native=step==='plate'?V.plateUI?.panel(ctx)||'':'';
   if(native&&V.plateUI.enabled(ctx)&&!s.plateParts)return choices+native+V.productionUI.settings(ctx)+refLine;
   return leading+choices+native+title+split+V.productionUI.settings(ctx)+(off?'':editBar(ctx))+
     (s.mode==='move'&&!off?align:'')+
     (missing?note('参考车没有「'+s.group+'」安装点。'+(step==='plate'?'可改选固定车身或盖板。':'请选择其他组，或恢复初始分组。'),true):'')+
     (step==='plate'?plate(ctx,node):decide+
       (step==='seat'&&s.group==='方向盘'?steering(ctx,node):note(advisory)))+
     refLine+list(ctx)+link('recognize','恢复本步骤的初始分组','rotate-ccw');
 }
 V.memberPage={panel,editBar,list,plateLabel};
})();
