// Transient selection and visibility live in the session. Only explicit changes
// to output geometry or assignment pass through the undoable project store.
(() => {
 'use strict';
 const V=globalThis.VW, G=V.guideFit,M=V.members,{$,btn,esc,toast}=V.ui;
 const button=(op,label,icon='',off=false,active=false,cls='g-chip')=>
   btn('walk:'+op,label,icon,cls,'aria-pressed="'+!!active+'"'+(off?' disabled':''));
 const row=(...buttons)=>'<div class="g-row">'+buttons.join('')+'</div>';
 function pieceName(x,p){
   if(M.role(x,p.edits[x.id])!=='车牌')return x.name;
   const label=V.memberPage.plateLabel(x);
   return label==='底板'&&x.imageIndex!=null?'底板和原车图案':label;
 }
 const omitted=(p,id)=>p.edits[id]?.hidden||p.edits[id]?.noPlate;
 const absent=({c,p,s})=>c.model.parts.filter(x=>omitted(p,x.id)||s.hiddenTemp.has(x.id));
 function toolbar(ctx){
   const {s,c}=ctx,n=absent(ctx).length,t=s.tools;
   return '<div class="g-direct" role="group" aria-label="三维编辑">'+
     button('tool:pick','选件','mouse-pointer-2',false,!!t&&t.page==='pick')+
     button('regions','拆组','boxes')+
     button('tool:move','移动','move-3d',false,t?.page==='move')+
     button('tool:restore','恢复'+(n?' '+n:''),'eye',false,t?.page==='restore')+
     '<hr>'+button('undo','撤销','undo-2',!c.store.canUndo&&!s.changed)+
     button('redo','重做','redo-2',!c.store.canRedo&&!s.changed)+'</div>';
 }
 function motion({s,rig,ids,wing}){
   const show=wing&&s.attach==='wing'&&s.group==='wing'&&!s.changed&&!s.axisEdit&&
     (!rig||V.compiler.attachmentInfo(rig,'wing').supported)&&
     (ids.length!==wing.ids.length||ids.some(id=>!wing.ids.includes(id)));
   const advice=show?'<div class="g-direct-wing"><strong>可能的活动翼面 · '+wing.ids.length+' 件</strong>'+
     '<p>车尾上方有一组横向翼面。采用后，未包含在内的原尾翼分件将固定在车身上。</p>'+
     button('wingSuggestion','使用翼面建议','check',false,false,'g-option g-fill')+'</div>':'';
   return advice+(!s.axisEdit&&s.join&&s.mode!=='move'?
     '<label class="g-check"><input type="checkbox" id="g-by-node" '+(s.byNode?'checked':'')+'>点一下增减同一组件的所有分件</label>':'');
 }
 function list(ctx,items,restoring){
   const {s,p}=ctx;
   return '<ul class="direct-list">'+items.map(x=>{
     const status=restoring?(omitted(p,x.id)?'不装':'暂藏'):x.material;
     return '<li><div><b>'+esc(pieceName(x,p))+'</b><small>'+esc(restoring?status+' · '+x.material:status)+'</small></div>'+
       (restoring?button('return:'+x.id,'恢复','eye'):button('unpick:'+x.id,'移出','minus'))+'</li>';
   }).join('')+'</ul>';
 }
 function panel(ctx){
   const {s,step,scan,ids,p,rig}=ctx,t=s.tools,restoring=t.page==='restore',moving=t.page==='move';
   const items=restoring?absent(ctx):ids.map(id=>scan.by.get(id)),empty=!items.length;
   const edited=ids.some(id=>p.edits[id]?.offset||p.edits[id]?.tilt);
   const choices=Object.entries(G.follow).filter(([key])=>!rig||V.compiler.attachmentInfo(rig,key).supported);
   const current=ids.length&&ids.every(id=>p.edits[id]?.attach===p.edits[ids[0]]?.attach)?p.edits[ids[0]]?.attach:null;
   const count=items.length+' 件',first=items[0],preview=first?pieceName(first,p):'点选车上的零件';
   const pickbar=row(...[['pick','单选'],['add','加选'],['remove','移出']].map(([k,v])=>button('selection:'+k,v,'',false,!moving&&t.mode===k)),
       button('selection:box','框选','',false,s.box));
   const text=moving?(empty?'点选要移动的零件，再拖动圆点调整位置。':'拖动选件或圆点。按方向键可以微调，换个视角可以调整深度。'):
     s.box?'拖动选框处理可见表面。按「移出」后框选可以缩小选区。':'在车上选择零件。移出选区会保留模型原件。';
   const page=restoring?
     '<p class="g-instructions">恢复后，零件会重新出现并随车制作。原有位置和跟随设置都会保留。</p>'+
     (empty?'<div class="g-note">没有暂藏或从成品移除的零件。</div>':row(button('tool:returnAll','全部恢复 · '+count,'eye'))+list(ctx,items,true)):
     '<p class="g-instructions">'+text+'</p>'+pickbar+
     '<div class="g-selection"><span title="'+esc(preview)+'">'+esc(preview)+'</span><small>'+count+'</small>'+
       button('focus','定位','focus',empty,false,'g-link')+'</div>'+
     row(button('tool:move','移动选件','move-3d',empty,moving),button('tool:position','恢复位置','rotate-ccw',!edited))+
     row(button('tool:hide','暂时隐藏','eye-off',empty),button('tool:omit','从成品移除','package',empty))+
     '<p class="g-small">暂藏只影响当前视图。从成品移除后，三档游戏模型都不会包含该分件。点「恢复」可以找回。</p>'+
     (empty?'':(
       V.productionUI.parts(ctx)+'<h3>跟随对象</h3><label class="g-select"><select id="g-direct-follow" aria-label="选件跟随对象">'+
       '<option value="">'+(current?'当前跟随'+esc(G.follow[current]):'保留现有跟随关系')+'</option>'+
       choices.map(([key,value])=>'<option value="'+key+'">'+esc(value)+'</option>').join('')+'</select></label>'+
       (rig?row(button('parentPick',s.picking?'取消选择':'在车上点选跟随对象','mouse-pointer-2',false,s.picking==='parentPick','g-option g-fill')):'')+
       (s.picking?'<p class="g-small">点车门、保险杠或盖板，让选中的零件跟它一起动。</p>':'')+
       '<h3>当前选件 · '+count+'</h3>'+list(ctx,items,false)));
   return '<div class="g-content g-direct-panel"><div class="g-step">三维编辑　/　'+esc(G.classNames[step])+'</div>'+
     '<h2>'+(restoring?'恢复零件':moving?'移动选件':'编辑零件')+'</h2>'+page+
     '</div><div class="g-bottom">'+button('tool:done','返回'+G.classNames[step],'arrow-left',false,false,'g-next')+'</div>';
 }
 function create(c,state,move){
   function open(key){
     const {s,ids,step}=state(),tools=s.tools;
     if(key==='done'){
       s.tools=null;s.solo=false;s.box=false;s.picking=false;
       return c.draw();
     }
     // Keep the guided grouping independent. Tapping a single part must never
     // implicitly add it to the active light, plate, hinge or paint group.
     if(!tools){
       const initial=step==='fit'&&s.group==='body'?[]:ids;
       s.tools={page:key,mode:'pick',ids:key==='move'?initial.slice():[]};
     }else s.tools.page=key;
     s.solo=false;s.box=false;s.picking=false;s.axisEdit=null;
     if(key==='move'||key==='restore')s.sweep=0;
     c.draw();
   }
   function pick(input,mode){
     const {s,scan,p}=state(),t=s.tools;
     if(t.page==='restore')return toast('在右侧恢复零件。点「选件」继续编辑。');
     const active=new Set(t.ids);
     const valid=input.filter(id=>scan.by.has(id)&&!omitted(p,id)&&!s.hiddenTemp.has(id)&&
       (p.build.includeWheels||!scan.wheel(scan.by.get(id))));
     if(!valid.length)return toast('请选择车身上的可编辑零件。游戏原车轮组只用于定位。');
     if(mode==='pick')active.clear();
     for(const id of valid)if(mode==='remove')active.delete(id);else active.add(id);
     t.ids=Array.from(active);
     c.draw();
   }
   function change(ids,recipe){
     c.change(q=>{
       V.guideData.changedParts(q,c.model.parts,ids);
       recipe(q);
     });
   }
   function follow(key){
     const {ids,s,rig}=state();
     if(!ids.length||!Object.hasOwn(G.follow,key))return;
     if(rig&&!V.compiler.attachmentInfo(rig,key).supported)throw Error('参考车缺少该活动位置。');
     s.picking=false;s.sweep=0;
     change(ids,q=>{
       for(const id of ids){(q.edits[id]??={}).attach=key;delete q.edits[id].windowMode;delete q.edits[id].glassBinding}
       V.guideData.invalidate(q,'motion');
     });
     toast('已让 '+ids.length+' 个零件跟随'+G.follow[key]+'。可撤销。');
   }
   function bringBack(ids){
     const {s,p}=state(),restore=ids.filter(id=>omitted(p,id));
     for(const id of ids)s.hiddenTemp.delete(id);
     s.tools.ids=ids;
     if(restore.length)change(restore,q=>M.setOmitted(q,restore,false));
     else c.draw();
   }
   function action(op,key){
     const ctx=state(),{s,ids}=ctx,t=s.tools;
     if(op==='return')return bringBack([key]);
     if(op==='unpick')return pick([key],'remove');
     if(op==='selection'){
       t.page='pick';s.picking=false;
       if(key==='box'){s.box=!s.box;if(t.mode==='pick')t.mode='add'}
       else t.mode=key;
       return c.draw();
     }
     if(key==='returnAll')return bringBack(absent(ctx).map(x=>x.id));
     if(key==='hide'||key==='omit'){
       if(!ids.length)return;
       if(key==='hide'){
         for(const id of ids)s.hiddenTemp.add(id);
         s.solo=false;t.ids=[];s.picking=false;c.draw();
         return toast('已暂藏 '+ids.length+' 个分件。成品仍会保留，点「恢复」重新显示。');
       }
       change(ids,q=>M.setOmitted(q,ids,true));
       return toast('已从成品移除 '+ids.length+' 个零件。可以撤销或从「恢复」找回。');
     }
     if(key==='position')return move(ids,[0,0,0],true);
     return open(key);
   }
   return {pick,action,follow};
 }
 V.guideTools={toolbar,panel,create,motion};
})();
