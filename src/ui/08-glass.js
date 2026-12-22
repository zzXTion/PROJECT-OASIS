// Reassignment keeps the source mesh. Only the separate omission tool removes
// geometry from the build. Resolve the active pane again after every commit.
(() => {
 'use strict';
 const V=globalThis.VW,G=V.guideFit,{esc,btn,toast}=V.ui;
 const side=key=>key==='left'||key==='right';
 const mixed=ctx=>ctx.mixedGlass??=new Set(V.glass.mixed(ctx.c.model,ctx.p));
 const splitButton=()=>btn('walk:pane:split','拆开混合玻璃','layers','g-option g-fill');
 function splitNotice(ctx){
   if(!mixed(ctx).size)return '';
   return '<p class="g-small">有玻璃与其他表面合在一起。先按位置拆开，再分别调整归属。</p>'+splitButton();
 }
 function pieces({groups,s,scan}){
   const ids=groups[s.group]||[];
   if(ids.length<2)return '';
   return '<label class="g-select">选择窗片<select id="g-part"><option value="*">整组 · '+ids.length+' 件</option>'+
     ids.map((id,i)=>{
       const x=scan.by.get(id);
       return '<option value="'+esc(id)+'" '+(s.single===id?'selected':'')+'>'+(i+1)+' · '+esc(x.name)+' · '+x.triangles+' 面</option>';
     }).join('')+'</select></label>';
 }
 function available(rig,key){
   return V.glass.supports(rig,key)||side(key)&&V.glass.supports(rig,key,'fixed');
 }
 function panel(ctx){
   const {s,p,ids,scan,rig}=ctx;
   if(ids.some(id=>mixed(ctx).has(id)))return s.tools?splitNotice(ctx):'';
   const keys=ids.map(id=>scan.panes.get(id));
   const targets=Object.entries(G.glassNames).map(([key,name])=>{
     const ok=available(rig,key),fixed=ok&&side(key)&&!V.glass.supports(rig,key);
     return '<option value="'+key+'" '+(ok?'':'disabled')+'>'+name+(fixed?' · 随门固定':ok?'':' · 参考车不支持')+'</option>';
   });
   const allStatic=keys.every(k=>k==='body');
   const whole=!s.tools&&!s.single&&ids.length>1;
   const manual=ids.some(id=>{
     const e=p.edits[id];
     return e?.glassBinding||e?.windowMode||e?.attach!==undefined||e?.member!==undefined;
   });
   const label=ids.length===1?'重新绑定玻璃':'重新绑定选中的玻璃';
   let out='<label class="g-select">'+label+'<select id="g-glass-binding"><option value="" disabled selected>选择新归属</option>'+
     targets.join('')+'</select></label>'+
     '<div class="g-row between">'+
     (allStatic?'':btn('walk:pane:body',whole?'清空本组':'移出分组','x','g-link'))+
     btn('walk:pane:auto','恢复自动识别','rotate-ccw','g-link',manual?'':'disabled')+'</div>'+
     '<p class="g-small">'+(allStatic?'固定玻璃保留在车身上，可重新绑定。':'移出后保留玻璃，固定在车身上。')+'</p>';
   const unsupported=keys.some((k,i)=>{
     const e=p.edits[ids[i]];
     if(e?.glassBinding||e?.windowMode)return !V.glass.supports(rig,k,e.windowMode);
     return side(k)&&e?.attach&&!V.glass.supports(rig,k,'fixed');
   });
   if(unsupported)out+='<p class="g-note caution">参考车缺少当前绑定，请选择其他归属。</p>';
   if(keys.every(side)||s.tools){
     const modes=ids.map(id=>{
       const e=p.edits[id];
       if(e?.attach==='leftDoor'||e?.attach==='rightDoor')return 'fixed';
       if(e?.attach!==undefined)return 'follow';
       if(e?.windowMode)return e.windowMode;
       if(e?.glassBinding==='body')return 'body';
       if(side(e?.glassBinding))return 'moving';
       return 'auto';
     });
     const active=modes.every(k=>k===modes[0])?modes[0]:'many';
     const labels={auto:'按位置与形状识别',fixed:'随门固定',moving:'独立升降',body:'固定在车身'};
     out+='<label class="g-select">玻璃运动<select id="g-window">'+
       (Object.hasOwn(labels,active)?'':'<option disabled selected>'+(active==='many'?'多种设置':'按指定跟随对象')+'</option>')+
       Object.entries(labels).map(([mode,text])=>{
         const ok=mode==='auto'||mode==='body'||keys.every(k=>side(k)&&V.glass.supports(rig,k,mode));
         return '<option value="'+mode+'" '+(mode===active?'selected ':'')+(ok?'':'disabled')+'>'+text+'</option>';
       }).join('')+'</select></label>';
   }
   return out;
 }
 function bind(q,{ids,rig,scan},key,mode){
   for(const id of ids){
     const target=key||scan.panes.get(id);
     if(target!=='auto'&&!available(rig,target))throw Error('参考车缺少当前绑定，请选择其他归属。');
     const old=q.edits[id];
     const fixed=side(target)&&(!V.glass.supports(rig,target)||
       (old?.windowMode==='fixed'||/^(left|right)Door$/.test(old?.attach))&&V.glass.supports(rig,target,'fixed'));
     V.glass.assign(q,id,target);
     if(side(target)){
       const motion=mode||(fixed?'fixed':'moving');
       if(!V.glass.supports(rig,target,motion))throw Error('参考车缺少当前绑定，请选择其他归属。');
       q.edits[id].windowMode=motion;
     }else if(mode==='body'){
       delete q.edits[id].glassBinding;
       q.edits[id].windowMode='body';
     }
   }
   if(mode||side(key)||ids.some(id=>side(scan.panes.get(id))))V.guideData.invalidate(q,'motion');
 }
 function apply(ctx,key,change,mode){
   const {s,ids,scan}=ctx;
   if(!ids.length||!ids.every(id=>scan.role(scan.by.get(id))==='玻璃'))return;
   if(ids.some(id=>mixed(ctx).has(id)))throw Error('请先拆开混合玻璃。');
   if(!s.tools){s.single=ids[0];s.solo=false}
   change(q=>bind(q,ctx,key,mode),'damage');
   toast(key==='body'?'已移出分组，玻璃固定在车身上。':key==='auto'?'已恢复玻璃自动识别。':'已更新玻璃绑定，可撤销。');
 }
 function wire(ctx,listen,change){
   listen('#g-glass-binding',el=>apply(ctx,el.value,change));
   listen('#g-window',el=>{
     const mode=el.value;
     apply(ctx,mode==='auto'||mode==='body'?mode:null,change,mode);
   });
 }
 function action(ctx,key,change){
   if(key!=='split')return apply(ctx,key,change);
   const {c,p,s,rig}=ctx,q=structuredClone(p),model=V.glass.split(c.model,q);
   if(model===c.model)return;
   c.store.commit(next=>{
     next.cuts=q.cuts;next.edits=q.edits;
     V.guideData.invalidate(next,'damage');
   });
   c.model=model;s.tools=null;s.hiddenTemp.clear();
   if(rig)G.rememberRig(model,c.store.data,rig);
   c.viewer?.load(model);c.guide.resetSelection();c.draw();
   toast('已拆开混合玻璃，可分别点选。');
 }
 V.glassUI={pieces,splitNotice,panel,wire,action,bind};
})();
