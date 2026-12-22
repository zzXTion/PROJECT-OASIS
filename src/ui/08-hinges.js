// Two-point drafts are session-local. Only an explicit, validated Apply
// creates a history entry. No placement edit is ever emitted by this panel.
(() => {
 'use strict';
 const V=globalThis.VW,H=V.compiler.hinges,G=V.guideFit;
 const {btn,esc,toast,busy}=V.ui;
 const {row,unit,sub}=H.math;
 const button=(op,title,glyph='',kind='g-option',extra='')=>btn('walk:hinge:'+op,title,glyph,kind,extra);
 const picking=k=>k==='axisA'||k==='axisB'||k==='axisCenter'||k==='doorSeam';
 const lid=key=>key==='frontLid'||key==='rearLid';
 const tmp=ctx=>ctx.s.axisEdit?.key===ctx.s.attach?ctx.s.axisEdit:null;
 const picked=(p,key)=>p.build.hinges?.[key];
 const savedLine=edit=>({a:edit.a.slice(),b:edit.b.slice(),...(edit.reverse?{reverse:true}:{})});
 // Explicit fixed parts in a saved door assembly can be intentional. Identify
 // them for inspection without changing a single binding on the user's behalf.
 function stationary(ctx){
   if(ctx.fixedDoorParts)return ctx.fixedDoorParts;
   const {p,scan,ids}=ctx,selected=new Set(ids),found=new Set();
   for(const group of p.sets||[]){
     if(group.ids.filter(id=>selected.has(id)).length<=group.ids.length/2)continue;
     for(const id of group.ids)if(p.edits[id]?.attach==='body'&&scan.by.has(id)&&!p.edits[id].noPlate)found.add(id);
   }
   return ctx.fixedDoorParts=Array.from(found);
 }
 function stationaryHint(ctx){
   const ids=stationary(ctx);
   return ids.length?'<p class="g-note caution">'+ids.length+' 件同组零件固定在车身。若应随门运动，请在「增减成员」中点选标记处。</p>':'';
 }
 function stationaryMarks(ctx){
   return stationary(ctx).map(id=>{
     const x=ctx.scan.by.get(id),e=ctx.p.edits[id];
     const center=[0,1,2].map(i=>(x.bounds[i]+x.bounds[3+i])/2);
     return {point:G.sum(V.members.rotate(center,e.tilt),G.sum(e.offset,ctx.p.build.bodyOffset)),label:'同组固定件'};
   });
 }
 function edges(ctx){
   if(ctx.doorEdges)return ctx.doorEdges;
   const {p,frame,ids,scan,s}=ctx,cloud=H.seam.doorCloud(ids.map(id=>scan.by.get(id)),p,frame,s.attach);
   const data={cloud};
   for(const kind of ['roof','side']){
     try{data[kind]=H.seam.suggest(cloud,kind)}catch{/* A door can lack either seam. */}
   }
   return ctx.doorEdges=data;
 }
 function inspectSweep(ctx,value){
   if(!ctx.seamGauge)return;
   const output=document.getElementById('g-seam-travel');
   if(!output)return;
   const {plan,edge}=ctx.seamGauge,g=H.seam.travel(plan,edge,.92*value);
   output.textContent=Math.round(.92*value*180/Math.PI)+'° · '+Math.round(1000*g.max)+' mm';
 }
 function seamInfo(ctx,line){
   if(!line)return '';
   try{
     const plan=H.resolve(ctx.rig,ctx.frame,ctx.s.attach,line);
     const roof=Math.abs(plan.axis[1])>Math.abs(plan.axis[2]);
     const edge=edges(ctx)[roof?'roof':'side'];
     if(!edge)return '';
     ctx.seamGauge={plan,edge};
     const peak=Math.round(H.seam.travel(plan,edge,.92).max*1000);
     return '<div class="g-seam-gap'+(peak>35?' caution':'')+'"><span>'+(roof?'门顶边缘位移':'前门缝边缘位移')+
       '</span><output id="g-seam-travel">0° · 0 mm</output><small>试开到底最大位移 '+peak+' mm'+
       (peak>35?' · 检查铰链是否脱离':'')+'</small></div>';
   }catch{return ''}
 }
 function seamTools(ctx){
   const current=tmp(ctx)?.guided;
   const opt=(op,title)=>button(op,title,'','g-chip','aria-pressed="'+(op===current)+'"');
   return '<div class="g-axis-modes g-seam-tools">'+opt('seam','点选门缝')+
     opt('roof','门顶上掀')+opt('side','前缘侧开')+'</div>';
 }
 function swingTools(ctx,line){
   if(!line||picking(ctx.s.picking))return '';
   return '<div class="g-axis-modes g-seam-tools">'+button('snap','吸附门缝','','g-chip')+
     button('reverse','反向开合','','g-chip','aria-pressed="'+!!line.reverse+'"')+'</div>';
 }
 function propose(ctx,kind,pt){
   const {s,frame}=ctx;
   const hit=pt&&V.compiler.steering.fromSource(frame,pt);
   let mode=kind;
   if(kind==='snap'){
     const {axis}=H.resolve(ctx.rig,frame,s.attach,tmp(ctx)||picked(ctx.p,s.attach));
     mode=Math.abs(axis[1])>Math.abs(axis[2])?'roof':'side';
   }
   const edge=H.seam.suggest(edges(ctx).cloud,mode,hit);
   const a=G.sourcePoint(frame,edge.a),b=G.sourcePoint(frame,edge.b);
   const reverse=kind==='snap'&&(tmp(ctx)||picked(ctx.p,s.attach))?.reverse;
   H.resolve(ctx.rig,frame,s.attach,{a,b,reverse});
   s.axisEdit={key:s.attach,a,b,dirty:true,guided:edge.mode,pair:false,...(reverse?{reverse:true}:{})};
   s.mode='toggle';s.solo=false;s.box=false;
   setPick(ctx,false);
   document.querySelector('.g-axis-panel')?.scrollIntoView({block:'nearest'});
 }
 function lidTools({s}){
   const flipped=!!s.flipLid?.[s.attach];
   return '<div class="g-axis-summary">'+button('flipLid','反向预览','','g-chip','aria-pressed="'+flipped+'"'+(s.picking?' disabled':''))+
     '<small>'+(flipped?'已反向，仅影响本次预览':'自动抬起远离转轴的一侧')+'</small></div>';
 }
 function trial(ctx){
   const cover=lid(ctx.s.attach),label=cover?'试开盖板':'试开车门';
   return '<div class="g-pose g-door-trial"><label>'+label+'<input type="range" id="g-angle" min="0" max="100" value="0" aria-label="'+label+'"></label>'+
      '<div class="g-row between"><span>合上</span>'+btn('walk:animate','试开一次','activity','g-link')+'<span>展开</span></div></div>'+
      (cover?'':seamInfo(ctx,tmp(ctx))+'<p class="g-small">观察门缝和门板，检查是否有零件留在原地。展开角度仅用于预览。</p>');
 }
 function reference(ctx){
   const {rig,frame,p,s:{attach:key}}=ctx;
   const {index,joint}=H.socket(rig,key);
   const origin=row(joint.world,3),direction=row(joint.world,index);
   const size=key==='steering'?.12:/Door$/.test(key)?.23:.38;
   const side=sign=>G.sourcePoint(frame,origin.map((x,i)=>x+direction[i]*size*sign));
   const a=side(-1),b=side(1);
   if(key==='steering'&&p.build.steeringPivot){
     const d=sub(p.build.steeringPivot,G.sourcePoint(frame,origin));
     return {a:a.map((x,i)=>x+d[i]),b:b.map((x,i)=>x+d[i])};
   }
   return {a,b};
 }
 function pose(p,rig,frame,key,draft){
   const edit=draft||picked(p,key);
   if(!edit)return;
   const plan=H.resolve(rig,frame,key,edit);
   const pivot=G.sourcePoint(frame,plan.pivot);
   const end=G.sourcePoint(frame,plan.pivot.map((x,i)=>x+plan.axis[i]));
   return {pivot,axis:unit(sub(end,pivot))};
 }
 function active(ctx){
   const {step,frame,rig,s,ids}=ctx;
   return step==='motion'&&frame&&rig&&!s.changed&&s.group===s.attach&&Object.hasOwn(H.labels,s.attach)&&
     (ids.length||picked(ctx.p,s.attach))&&V.compiler.attachmentInfo(rig,s.attach).supported;
 }
 function pair(ctx){
   const {s,p,rig,c,frame,groups}=ctx,key=s.attach;
   const other=key==='leftDoor'?'rightDoor':key==='rightDoor'?'leftDoor':null;
   const edit=tmp(ctx),source=edit||picked(p,key);
   if(!other||!source)return;
   const target=H.labels[other];
   if(!V.compiler.attachmentInfo(rig,other)?.supported)return {reason:'参考车没有可用的'+target+'关节。'};
   if(!groups[other]?.length)return {reason:'请先给'+target+'绑定分件，再对称转轴。'};
   const mirror=points=>H.mirrorDoor(frame,c.model,p.build.bodyOffset,points);
   const points=mirror(source),saved=picked(p,other);
   const matched=saved&&!!saved.reverse===!!points.reverse&&['a','b'].every(k=>H.math.near(saved[k],points[k],1e-7));
   return {other,mirror,points,matched,overwrite:!!saved};
 }
 function symmetry(ctx,link,valid){
   if(!link)return '';
   if(link.reason)return '<p class="g-small">'+esc(link.reason)+'</p>';
   if(!tmp(ctx)&&link.matched)return '<p class="g-axis-matched">已左右对称 · 拖动滑块检查双门开合</p>';
   const target=H.labels[link.other];
   const hint=link.overwrite&&!link.matched?'将覆盖'+target+'转轴，可撤销':'同时应用两侧转轴';
   return '<div class="g-axis-pair">'+button('mirror','一键左右对称','arrow-left-right','g-option',valid?'':'disabled')+
     '<small>'+H.labels[ctx.s.attach]+' → '+target+' · '+hint+'</small></div>';
 }
 function pairedDoor(ctx){
   if(!active(ctx)||ctx.s.tools)return;
   const link=pair(ctx);
   if(link?.other&&(tmp(ctx)||link.matched))return link.other;
 }
 function draftPose(ctx,key){
   const edit=tmp(ctx);
   if(!edit)return;
   if(lid(key)&&key===ctx.s.attach)return pose(ctx.p,ctx.rig,ctx.frame,key,edit);
   if(!/Door$/.test(ctx.s.attach))return;
   const axis=ctx.s.attach===key?edit:pair(ctx)?.points;
   if(axis)return pose(ctx.p,ctx.rig,ctx.frame,key,axis);
 }
 function openingSign(key,joint,p,s,parts,selection){
   if(!lid(key))return V.native.openingSign(key,joint);
   const surfaces=parts.map(part=>{
     const edit=p.edits[part.id],tilt=edit?.tilt;
     return {positions:tilt?.degrees?V.members.rotate(part.positions.slice(),tilt):part.positions,
       offset:G.sum(edit?.offset,p.build.bodyOffset),indices:part.indices,faces:selection?.[part.id]};
   });
   return V.native.openingSign(key,joint,surfaces,p.build.front)*(s.flipLid?.[key]?-1:1);
 }
 function fitHint(edit){
   if(!edit.fit)return '';
   const {outside,next,mm,preview}=edit.fit;
   const hint=preview?'已向原铰链平移 '+mm+' mm，尚未应用。':outside.join('、')+'转轴超出车损区域，尚未应用。';
   const action=next?button('suggest',preview?'返回原选点':'预览向原铰链平移 '+mm+' mm',preview?'undo-2':'eye','g-link'):'请把轴移近原铰链。';
   return '<div role="status" class="g-axis-fit">'+esc(hint)+action+'</div>';
 }
 function panel(ctx){
   if(!active(ctx))return '';
   const {s,p,frame,rig}=ctx,key=s.attach,edit=tmp(ctx),applied=picked(p,key);
   const title=H.labels[key]+'转轴';
   const undo=button('reset','恢复原轴','rotate-ccw','g-link');
   if(!ctx.ids.length)return '<div class="g-axis-summary"><b>'+title+'</b>'+undo+'</div><p class="g-note caution">该轴没有分件。请加入需要转动的零件，或恢复原轴后再制作。</p>';
   try{H.socket(rig,key)}catch(e){return '<p class="g-note caution">'+esc(e.message)+'</p>'}
   const link=pair(ctx);
   const door=/Door$/.test(key);
   if(!edit)return (door?'<p class="g-small">选门缝或手动设轴，试开后可反向。人物动作仍由游戏控制。</p>'+seamTools(ctx)+swingTools(ctx,applied)+seamInfo(ctx,applied)+stationaryHint(ctx):'')+
     '<div class="g-axis-summary">'+button('edit',door?'手动微调':applied?'调整'+title:'设置'+title,'crosshair','g-option')+
     (applied?undo:'<small>沿用参考车</small>')+'</div>'+
     (applied?symmetry(ctx,link,true)||'<p class="g-small">已设置 · 合上位置不变</p>':'')+
     (lid(key)?lidTools(ctx):'');
   const selected=s.picking;
   const choose=(op,text,id)=>button(op,text,'','g-chip','aria-pressed="'+(selected===id)+'"');
   let stats,valid;
   try{
     const h=H.resolve(rig,frame,key,edit);
     stats='两点相距 '+Math.round(h.length*1000)+' mm · 轴心移动 '+Math.round(h.distance*1000)+' mm';
     valid=edit.dirty&&!picking(selected);
   }catch(e){stats=e.message}
   const guide=selected==='doorSeam'?'点这扇门的前缘或顶部内侧，工坊会沿门缝放置铰链。':
      edit.guided&&!selected?'已贴合门缝。试开后可拖动两端微调。':
      selected==='axisA'?'点第一处连接位置，可选支架或车身。':
      selected==='axisB'?'再点另一处连接位置，A 和 B 的连线就是转轴。':
      selected==='axisCenter'?'点一下新的支点，保持轴线方向不变。':link?.mirror?'拖动 A、B 微调。':'拖动 A、B 微调，或点端点后在表面重新取点。';
   return `<section class="g-axis-panel${link?.mirror?' g-door-panel':''}"><div class="g-axis-summary"><b>${title}</b>${button('cancel','取消','','g-link')}</div>
     ${door?seamTools(ctx):''}
     <p class="g-small">${guide}${link?.mirror?'虚线预览对侧转轴。':''}</p>
     ${door&&edit.guided?'<details'+(edit.fine||selected?' open':'')+'><summary>手动微调</summary>':''}
     <div class="g-axis-modes">${choose('a','选 A 点','axisA')}${choose('b','选 B 点','axisB')}${choose('center','只移支点','axisCenter')}</div>
     <small aria-live="polite">${esc(stats)}</small>${door&&edit.guided?'</details>':''}
     ${valid&&(door||lid(key))?(door?swingTools(ctx,edit):lidTools(ctx))+trial(ctx):''}
     ${fitHint(edit)}
     ${symmetry(ctx,link,valid)}
     <div class="g-axis-summary">${button('apply',link?.mirror?'只应用'+H.labels[key]:'应用转轴','check','primary',valid?'':'disabled')}${applied?undo:button('again','重新选点','rotate-ccw','g-link')}</div>
   </section>`;
 }
 function setPick(ctx,mode){
   const {s,c}=ctx;s.sweep=0;s.picking=mode;c.draw();
 }
 function update(ctx,key,pt,fromSurface=false){
   const {s}=ctx,edit=tmp(ctx);
   if(!edit)return false;
   if(key==='center'){
     const v=sub(edit.b,edit.a);
     edit.a=pt.map((x,i)=>x-v[i]/2);edit.b=pt.map((x,i)=>x+v[i]/2);
   }else edit[key]=pt.slice();
   delete edit.fit;
   if(edit.guided)edit.fine=true;
   edit.dirty=true;
   const next=fromSurface&&key==='a'&&edit.pair?'axisB':false;
   edit.pair=false;
   setPick(ctx,next);
   return true;
 }
 function assist(ctx){
   if(!active(ctx)||!ctx.ids.length||ctx.s.attach==='wing'&&ctx.p.build.wingFixed)return {};
   const {p,s}=ctx,edit=tmp(ctx),points=edit||picked(p,s.attach);
   if(edit&&s.picking==='doorSeam')return {handles:[],movable:[],markers:[],onBox:null,
     pickPoint:(_id,pt)=>{try{propose(ctx,'pick',pt)}catch(e){toast(e.message,true)}}};
   const marks=!edit&&!s.picking&&/Door$/.test(s.attach)?stationaryMarks(ctx):[];
   const hint=marks.length?{markers:[...G.referenceMarks(ctx),...marks]}:{};
   if(!points||!edit&&s.picking)return hint;
   const mode=s.picking==='axisA'?'a':s.picking==='axisB'?'b':s.picking==='axisCenter'?'center':null;
   const hinge={a:points.a,b:points.b,active:mode,editable:!!edit,
      onChange:(k,pt)=>update(ctx,k,pt),onSelect:k=>action(ctx,k)};
   const link=pair(ctx);
   if(link?.mirror&&(edit||link.matched))hinge.mirror=link.mirror;
   if(!edit)return {hinge,...hint};
   // Take hits in the closed rest pose, including the unselected support.
   return {hinge,handles:[],movable:[],markers:[],onBox:null,
     pickPoint:(_id,pt)=>mode?update(ctx,mode,pt,true):toast('请先选择 A 点、B 点或「只移支点」。')};
 }
 async function validate(ctx,edits){
   const {p,rig,frame,s,c}=ctx,key=s.attach;
   const plans=H.prepare(rig,frame,edits),[plan,other]=plans;
   if(other&&!H.math.near([-plan.axis[0],plan.axis[1],plan.axis[2]],other.axis)){
     throw Error('参考车的左右关节方向不匹配，请分别设置两侧转轴。');
   }
   const pick=V.compiler.ownerPicker(c.model,p.edits,{front:p.build.front,rig:p.route==='addon'&&p.donor==='phoenix'?null:rig,memberRig:rig});
   const bindings=plans.flatMap(h=>h.key===key?ctx.ids:ctx.groups[h.key]).map(id=>({bone:pick(id,true)}));
   const donor=G.rigKey(p);
   const files=p.route==='addon'&&donor==='phoenix'?await V.compiler.templates(c.inputs.levels,p.id):
     c.inputs.donors?.id===donor?c.inputs.donors.files:await V.compiler.stockTemplates(c.inputs.levels,donor);
   await H.anchorDoors(plans,files,bindings);
   for(const file of files){
     const level=file.name.endsWith('_hi.zft')?'hi':file.name.endsWith('_mid.zft')?'mid':'base';
     const buffer=await file.arrayBuffer();
     if(/Door$/.test(key)&&level==='base'){
       const fit=H.doorFit(H.reader(buffer,rig.count),plans,bindings);
       if(fit){
         const {outside,shift}=fit,original=edits[key];
         if(!shift)return {outside,original};
         const delta=sub(G.sourcePoint(frame,shift),G.sourcePoint(frame,[0,0,0]));
         const move=pt=>pt.map((x,i)=>x+delta[i]);
         const next={a:move(original.a),b:move(original.b),...(original.reverse?{reverse:true}:{})};
         return {outside,original,next,mm:Math.round(Math.hypot(...shift)*1000)};
       }
     }
     const out=H.write(buffer,level,plans,bindings);
     const drive=key==='wing'&&V.compiler.wingControl.drive(rig,plan,p.build.wingLever);
     if(drive)H.write(out,level,[drive],bindings);
   }
   if(files.length!==3)throw Error('请重新读取三档参考车模型。');
 }
 function action(ctx,op){
   if(!active(ctx))return;
   const {c,s,p}=ctx,key=s.attach,edit=tmp(ctx);
   const end=()=>{s.axisEdit=null;s.sweep=0;s.picking=false};
   if(op==='reverse'&&/Door$/.test(key)||op==='flipLid'&&lid(key)){
     if(s.picking)return;
     const sweep=s.sweep||.55;
     if(lid(key)){
       // Inspection only. A lid's donor joint has no editable reverse flag.
       const flips=s.flipLid??={};
       flips[key]=!flips[key];
     }else{
       const line=edit||picked(p,key);
       if(!line)return;
       const draft=s.axisEdit=edit||{key,...savedLine(line),pair:false};
       if(draft.reverse)delete draft.reverse;else draft.reverse=true;
       delete draft.fit;
       draft.dirty=true;
     }
     setPick(ctx,false);
     // Match the previous opening amount so the direction change can be seen.
     const slider=document.getElementById('g-angle');
     if(slider){slider.value=Math.round(100*sweep);slider.dispatchEvent(new Event('input'))}
   }else if(op==='snap'&&/Door$/.test(key)){
     try{propose(ctx,'snap')}catch(e){toast(e.message,true)}
   }else if(op==='roof'||op==='side'){
     try{propose(ctx,op)}catch(e){toast(e.message,true)}
   }else if(op==='seam'){
     const line=edit||picked(p,key)||reference(ctx);
     s.axisEdit=edit||{key,...savedLine(line),dirty:false};
     s.mode='toggle';s.solo=false;s.box=false;
     setPick(ctx,'doorSeam');
   }else if(op==='edit'||op==='again'){
     const line=op==='edit'&&picked(p,key)||reference(ctx);
     s.axisEdit={key,...savedLine(line),pair:true,dirty:false};
     s.mode='toggle';s.solo=false;s.box=false;
     setPick(ctx,'axisA');
     document.querySelector('.g-axis-panel')?.scrollIntoView({block:'nearest'});
   }else if(op==='reset'){
     end();c.change(q=>{
       if(key==='wing')delete q.build.wingLever;
       if(q.build.hinges){delete q.build.hinges[key];if(!Object.keys(q.build.hinges).length)delete q.build.hinges}
       V.guideData.invalidate(q,'motion');
     });
   }else if(op==='suggest'&&edit?.fit?.next){
     const fit=edit.fit;
     fit.preview=!fit.preview;
     const points=fit.preview?fit.next:fit.original;
     edit.a=points.a.slice();edit.b=points.b.slice();edit.dirty=fit.preview||fit.wasDirty;
     setPick(ctx,false);
   }else if(edit&&op==='cancel'){end();c.draw()}
   else if(edit&&['a','b','center'].includes(op)){
     edit.pair=false;setPick(ctx,{a:'axisA',b:'axisB',center:'axisCenter'}[op]);
   }else if(op==='mirror'||op==='apply'&&edit){
     if(edit&&(!edit.dirty||picking(s.picking)))return;
     const source=edit||picked(p,key);
     if(!source||!ctx.ids.length)return;
     const edits={[key]:savedLine(source)};
     if(op==='mirror'){
       const link=pair(ctx);
       if(!link?.other||!edit&&link.matched)return;
       edits[link.other]=link.points;
     }
     return busy(async()=>{
       const fit=await validate(ctx,edits);
       if(tmp(ctx)!==edit||c.store.data!==p||s.attach!==key)throw Error('当前选区已改变，请重新确认转轴。');
       if(fit){
         const draft=s.axisEdit=edit||{key,...edits[key],pair:false,dirty:false};
         draft.fit={...fit,wasDirty:draft.dirty};
         setPick(ctx,false);
         document.querySelector('.g-axis-panel')?.scrollIntoView({block:'nearest'});
         return;
       }
       end();
       c.change(q=>{
         Object.assign(q.build.hinges??={},edits);
         if(key==='steering')delete q.build.steeringPivot;
         V.guideData.invalidate(q,'motion');
       });
       toast(op==='mirror'?'双门转轴已对称，三档试写通过。可一起撤销。':'已应用'+H.labels[key]+'转轴，三档试写通过。拖动滑块检查开合。');
     },'正在试写三档转轴，检查闭合位置、碰撞和车损…');
   }
 }
 V.hingeUI={panel,pose,assist,action,pairedDoor,draftPose,openingSign,inspectSweep,validate};
})();
