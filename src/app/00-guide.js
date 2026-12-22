(() => {
 'use strict';
 const V=globalThis.VW,G=V.guideFit,D=V.guideData,{$,busy,toast,pick}=V.ui;
 // A whole-body move carries source-space controls exactly once. Native
 // coordinates (seat deltas, game plates, wheel track) are independent.
 function moveBody(build,shift,position){
   for(const [name,at] of Object.entries(build.exhaust||{}))build.exhaust[name]=G.sum(at,shift);
   for(const [side,at] of Object.entries(build.beamOrigins||{}))build.beamOrigins[side]=G.sum(at,shift);
   if(build.steeringPivot)build.steeringPivot=G.sum(build.steeringPivot,shift);
   for(const axis of Object.values(build.hinges||{})){
     axis.a=G.sum(axis.a,shift);axis.b=G.sum(axis.b,shift);
   }
   if(position)build.bodyOffset=position;
   else delete build.bodyOffset;
 }
 async function badgeData(c,part,file){
   const model=c.model;
   if(!part?.uv||file.size>16*V.io.MiB||file.size+c.source.byteLength>200*V.io.MiB)throw Error('请选择带有图片坐标的零件，图片不超过 16 MiB。');
   const bmp=await createImageBitmap(file);bmp.close();
   return V.model.setTexture(model,part.id,new Uint8Array(await file.arrayBuffer()),file.type,{artwork:true});
 }
 function create(c){
   const s={mirror:true,view:'editor',attach:'leftDoor',join:true,sweep:0,hiddenTemp:new Set()};
   let current,rig,rigKey,seen,loading=0,turn=0,dead=false,animation=0,draftState=0,lastScheduled,saveTask;
   const project=()=>c.store.data;
   const editor=V.memberUI.create(c,()=>current,change,move),managed=V.memberUI.managed;
   const tools=V.guideTools.create(c,()=>current,move);
   const active=()=>!dead&&c.tab==='guide';
   let saveStatus='';
   const msg=text=>{
     saveStatus=text;
     if(!dead&&$('#guide-save'))$('#guide-save').textContent=s.axisEdit?.dirty?'转轴尚未应用':s.changed?'跟随关系待保存':text;
   };
   function schedule(){
     if(!c.model||!c.source||!project().guide||dead||lastScheduled===project())return;
     lastScheduled=project();
     const ticket=++draftState;
     msg('保存中…');
     saveTask=D.drafts.save(c).then(()=>{
       if(ticket===draftState)msg('已存至本机');
       return true;
     }).catch(()=>{
       if(ticket===draftState){lastScheduled=null;msg('草稿未保存');toast('本机草稿保存失败，请点「保存工程」另存文件。',true)}
       return false;
     });
   }
   function stop(){
     cancelAnimationFrame(animation);animation=0;
     c.viewer?.pose([],null,null,0);
   }
   function leave(){
     if(!current)return;
     stop();current=null;seen=null;turn++;s.hiddenTemp.clear();s.userCamera=false;s.tools=null;
     c.viewer?.assist(null);$('#guide-hud').replaceChildren();
   }
   function dispose(){
     dead=true;turn++;loading++;stop();
   }
   function change(recipe,step=current.step){
     c.change(q=>{recipe(q);D.invalidate(q,step)});
   }
   function choose(k,confirmed=false){
     if(!D.steps.includes(k))return;
     const operation=q=>confirmed?D.confirm(q,k):D.choose(q,k);
     if(c.tab!=='guide'){c.store.commit(operation,'record');c.startGuide()}
     else c.change(operation,'record');
   }
   function chooseGroup(key){
     const {step,scan,groups}=current;
     s.axisEdit=null;s.sweep=0;s.byNode=false;
     s.group=key;s.single=null;s.picking=false;s.changed=false;
     s.mode='toggle';s.box=false;s.solo=false;
     s.ids=key==='body'?scan.body:[...(groups[key]||[])];
     if(step==='badge'&&s.ids.length){
       const item=V.badgeView.preferred(s.ids.map(id=>scan.by.get(id)));
       s.single=item.id;s.ids=[item.id];
     }
     s.original=[...s.ids];
     if(step==='motion'){s.attach=key;s.join=true}
   }
   function bind(){
     const key=s.attach,{ids}=current;
     if(!ids.length&&!s.original.length)return;
     if(ids.length&&rig&&!V.compiler.attachmentInfo(rig,key).supported)throw Error('该参考车没有这个活动位置。请改选跟随对象。');
     const removed=s.original.filter(id=>!ids.includes(id));
     s.original=[...ids];s.changed=false;s.picking=false;s.group=key;s.join=true;s.single=null;
     change(q=>{
       for(const id of removed){(q.edits[id]??={}).attach='body';delete q.edits[id].windowMode;delete q.edits[id].glassBinding}
       for(const id of ids){(q.edits[id]??={}).attach=key;delete q.edits[id].windowMode;delete q.edits[id].glassBinding}
     });
     toast('已更新 '+(removed.length+ids.length)+' 个零件的跟随关系。');
   }
   function flush(){
     if(current?.step==='motion'&&s.axisEdit?.dirty){
       toast('转轴尚未应用。请先点「应用转轴」或「取消」。',true);
       document.querySelector('.g-axis-panel')?.scrollIntoView({block:'nearest'});
       return false;
     }
     if(current?.step!=='motion'||!s.changed)return true;
     if(s.ids.length&&rig&&!V.compiler.attachmentInfo(rig,s.attach).supported){
       if(!confirm('参考车缺少这个活动位置，无法应用跟随关系。放弃这次选区调整并继续？'))return false;
       seen=null;c.draw();
     }else bind();
     return true;
   }
   function select(id){
     if(!current||!id||!current.scan.by.has(id))return;
     const {step,scan,p,groups}=current,x=scan.by.get(id);
     if(s.tools){
       const set=p.sets?.find(g=>g.ids.includes(id));
       return tools.pick(set?.ids||[id],s.tools.page==='move'?'pick':s.tools.mode);
     }
     if(step==='review'||step==='drive')return;
     if(step==='plate'&&V.plateUI?.guard(current))return;
     if(step==='fit'){
       const group=Object.keys(groups).find(k=>groups[k].includes(id));
       if(group&&p.build.includeWheels)chooseGroup(group);
       else s.single=id;
       c.draw();return;
     }
     if(scan.wheel(x)&&!p.build.includeWheels)return toast('这组车轮只用于定位。在第一步选择导入的轮组后再编辑。');
     if(managed(step)||step==='paint'){
       try{return editor.edit([id],s.mode)}catch(e){return toast(e.message,true)}
     }
     if(step==='motion'&&s.mode==='move')return toast('拖动圆点或选中零件来移动。要换零件，请切换到单选或增减成员。');
     if(step==='motion'&&s.join){
       const batch=s.byNode?p.sets?.find(g=>g.ids.includes(id))?.ids||scan.visible.filter(x=>V.members.component(x.id)===V.members.component(id)&&
         !scan.wheel(x)&&!p.edits[x.id]?.noPlate).map(x=>x.id):[id];
       const remove=s.ids.includes(id);
       s.ids=remove?s.ids.filter(k=>!batch.includes(k)):[...new Set(s.ids.concat(batch))];s.single=null;
       // A click on an existing group is an edit, just like the equivalent
       // action on a seat. Never collapse the whole hierarchy to one bone by
       // overwriting other members' more specific, automatic assignments.
       if(!s.changed&&rig&&V.compiler.attachmentInfo(rig,s.attach).supported){
         s.original=[...s.ids];
         return change(q=>{for(const key of batch){(q.edits[key]??={}).attach=remove?'body':s.attach;delete q.edits[key].windowMode;delete q.edits[key].glassBinding}});
       }
       s.changed=true;
     }else{
       if(step==='motion'){s.original=[];s.changed=false;s.sweep=0}
       s.single=id;s.ids=[id];s.group=step==='badge'?Object.keys(groups).find(k=>groups[k].includes(id)):null;
     }
     c.draw();
   }
   function move(ids,delta,reset=false){
     const {scan,step,p,groups}=current;
     const valid=ids.filter(id=>scan.by.has(id));
     if(!valid.length)return false;
     const changes=new Map(valid.map(id=>[id,delta]));
     const body=!s.tools&&step==='fit'&&s.group==='body';
     if(!s.tools&&step==='fit'&&!body&&s.mirror){
       const opposite={lf:'rf',rf:'lf',lr:'rr',rr:'lr'}[s.group];
       const mirror=delta.map((n,j)=>Math.abs(scan.axes[0])-1===j?-n:n);
       for(const id of groups[opposite]||[])changes.set(id,mirror);
     }
     const limit=Math.max(...[0,1,2].map(i=>c.model.bounds[i+3]-c.model.bounds[i]))*.38;
     const offset=(a,d)=>{
       const pos=G.sum(a,d);
       if(Math.hypot(...pos)>limit||pos.some(x=>Math.abs(x)>20))throw Error('移得太远了。请先换个角度，或复位后再拖动。');
       return pos;
     };
     c.change(q=>{
       if(s.tools)D.changedParts(q,c.model.parts,valid);
       else D.invalidate(q,step);
       if(!s.tools&&managed(step)&&!reset){
         // Keep an explicit follow target when repositioning an existing assembly.
         editor.mark(q,valid,s.group);
         if(step==='seat'&&s.group==='方向盘')V.guideData.invalidate(q,'motion');
       }
       // A full steering assembly drag carries its existing pivot or axis.
       // A partial trim adjustment must not move the hub.
       if(!s.tools&&step==='seat'&&s.group==='方向盘'&&groups['方向盘']?.length===valid.length&&
           groups['方向盘'].every(id=>changes.has(id))){
         if(reset)V.members.clearSteering(q.build);
         else if(q.build.steeringPivot)q.build.steeringPivot=G.sum(q.build.steeringPivot,delta);
         else if(q.build.hinges?.steering){
           const axis=q.build.hinges.steering;
           axis.a=G.sum(axis.a,delta);axis.b=G.sum(axis.b,delta);
         }
         D.invalidate(q,'motion');
       }
       if(body){
         const shift=reset?(q.build.bodyOffset||[0,0,0]).map(x=>-x):delta;
         moveBody(q.build,shift,reset?null:offset(p.build.bodyOffset,delta));
       }else if(reset)V.members.resetPlacement(q,changes.keys());
       else for(const [id,d] of changes)(q.edits[id]??={}).offset=offset(p.edits[id]?.offset,d);
     });
     return true;
   }
   async function read(){
     const id=++loading,key=G.rigIdentity(project());
     if(!key)return;
     rig=null;s.error='';s.loading=true;
     try{
       const data=await G.readRig(c);
       if(!dead&&loading===id&&key===G.rigIdentity(project())){rig=data;rigKey=key}
     }catch(e){
       if(id===loading)s.error=e.message||'读取失败，请重试。';
     }finally{
       if(id===loading){
         s.loading=false;
         if(active()){
           // Do not interrupt an active drag when reference files finish loading.
           const refresh=()=>{if(active()&&loading===id){if(s.dragging||c.viewer?.busyEditing)setTimeout(refresh,160);else c.draw()}};
           refresh();
         }
       }
     }
   }
   async function texture(f){
     if(current?.step!=='badge'||!current.ids.length)throw Error('请先在车标步骤选中一个有贴图的零件。');
     const part=current.selected||current.scan.by.get(current.ids[0]),generation=c.store.generation;
     const data=await badgeData(c,part,f);
     if(!dead){
       if(c.store.generation!==generation)throw Error('工程已变化，请重新检查。');
       await c.replaceSource(data);
       if(active()&&current?.step==='badge'&&c.source===data){select(part.id);focus()}
     }
   }
   function camera(view,ids=[],user=true){
     if(user)s.userCamera=true;
     const exit=view==='exitCockpit'||view==='cockpit'&&s.view==='cockpit'&&!ids.length;
     if(exit)view='exitCockpit';
     else if(view==='cockpit'&&s.view!=='cockpit')s.previousView=s.view;
     const next=exit?s.previousView||'editor':view;
     const changedCabin=(s.view==='cockpit')!==(next==='cockpit');
     s.view=next;
     if(changedCabin)c.draw();
     if(exit)c.viewer?.view('exitCockpit');else c.viewer?.focusParts(ids,view);
     document.querySelectorAll('[data-do^="walk:view:"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.do==='walk:view:'+next)));
   }
   function focus(user=true){
     const {step,ids}=current;
     const mirror=!s.tools&&step==='damage'&&/镜片$/.test(s.group||'');
     const interior=step==='badge'&&!s.tools?/方向盘|脚垫/.test(s.group||''):mirror?/中央/.test(s.group):s.view==='cockpit';
     const paneView=!s.tools&&step==='damage'&&({'前风挡':'front','后风挡':'back'})[s.group];
     const view=interior?'cockpit':mirror?'back':paneView||(s.tools||['seat','motion','damage','fit'].includes(step)?'side':(/后|尾/.test(s.group||'')?'back':'front'));
     camera(view,ids,user);
   }
   function sweep(value) {
     const attach=current.step==='seat'?'steering':s.attach;
     let a=V.hingeUI?.draftPose(current,attach)||G.pose(c,rig,attach);
     if(attach==='wing'&&current.p.build.wingFixed)return;
     if(a&&attach==='wing'&&rig&&current.frame){
       const H=V.compiler.hinges,W=V.compiler.wingControl,f=current.frame,b=current.p.build;
       const blade=b.hinges?.wing?H.resolve(rig,f,'wing',b.hinges.wing):H.socket(rig,'wing');
       const drive=W.actuator(rig,blade,b.hinges?.wing&&W.drive(rig,blade,b.wingLever));
       if(drive?.blade){
         const pivot=G.sourcePoint(f,drive.pivot),end=G.sourcePoint(f,drive.pivot.map((v,i)=>v+drive.axis[i]));
         a={pivot,axis:H.math.unit(H.math.sub(end,pivot))};
       }
     }
     // The skinned children (glass, handles, mirrors, trim, etc.) travel
     // with their parent even though their own assignment stays editable.
     let poseIds=s.tools?current.guidedIds:current.ids;
     if(!a||!poseIds.length)return;
     const {p,frame}=current;
     if(frame&&current.step==='motion'&&!s.changed&&s.group===attach&&V.compiler.hinges?.labels[attach]){
       if(!current.related){
         const pick=V.compiler.ownerPicker(c.model,p.edits,{front:p.build.front,rig:p.route==='addon'&&p.donor==='phoenix'?null:rig,memberRig:rig});
         const members=key=>{
           const {joint}=V.compiler.hinges.socket(rig,key);
           return current.scan.visible.filter(part=>{
             const i=pick(part.id,true);return i>=joint.index&&i<joint.end;
           }).map(part=>part.id);
         };
         current.related=members(attach);
         const other=V.hingeUI.pairedDoor(current);
         if(other)current.mate={ids:members(other),...(V.hingeUI.draftPose(current,other)||G.pose(c,rig,other))};
       }
       poseIds=current.related;
     }
     const scale=[1,1,1];
     frame?.axes.forEach((axis,i)=>scale[Math.abs(axis)-1]=frame.scale[i]);
     // The rest geometry and hinge are constant until the next guide draw.
     const sign=current.openSign??=V.hingeUI.openingSign(attach,a,p,s,poseIds.map(id=>current.scan.by.get(id)));
     V.hingeUI?.inspectSweep(current,value);
     c.viewer?.pose(poseIds,a.pivot,a.axis,value*sign*(attach==='wing'?.36:attach==='steering'?Math.PI:.92),scale,current.mate);
   }
   function animate(){
     stop();s.sweep=0;
     const input=$('#g-angle'),start=performance.now();
     function tick(now){
       if(!input?.isConnected)return;
       if(V.ui.foreground?.active===false){input.value=0;stop();return}
       const v=Math.min(1,(now-start)/2450),f=.5-.5*Math.cos(v*Math.PI*2);
       input.value=Math.round(f*100);sweep(f);
       if(v<1)animation=requestAnimationFrame(tick);else stop();
     }
     animation=requestAnimationFrame(tick);
   }
   function wire(){
     const {p,ids,step,scan,selected}=current;
     V.coatingUI.wire(current);
     V.entryUI?.wire(current);
     const part=selected||scan.by.get(ids[0]);
     const listen=(id,fn,event='onchange')=>{const x=$(id);if(x)x[event]=e=>{try{fn(e.target)}catch(err){toast(err.message,true)}}};
     listen('#g-role',el=>{
       if(!part)return;
       s.ids=step==='fit'?s.ids:[part.id];
       if(step==='damage')s.single=part.id;
       change(q=>{const edit=q.edits[part.id]??={};edit.role=el.value;delete edit.paintable;delete edit.attach;
         for(const k of ['member','detachedFrom','noPlate','tilt','mirrorLens','windowMode','glassBinding','cabinFinish','damage'])delete edit[k]});
     });
     listen('#g-direct-follow',el=>tools.follow(el.value));
     V.productionUI.wire(current,listen,change);
     V.glassUI.wire(current,listen,change);
     V.calibration?.wire(current,listen,change);
     V.cabinUI?.wire(current,listen,change);
     V.plateUI?.wire(current,listen,change);
     listen('#g-by-node',el=>{s.byNode=el.checked});
     listen('#g-mirror-lens',el=>{
       const lens=el.value;
       change(q=>{
         for(const id of ids){
           const e=q.edits[id]??={};
           if(lens==='auto')delete e.mirrorLens;else e.mirrorLens=lens==='lens';
           if(lens==='lens')e.paintable=false;
         }
         if(ids.length===1){s.single=ids[0];s.group=null}
         D.invalidate(q,'paint');
       });
     });
     listen('#g-groups',el=>{chooseGroup(el.value);c.draw()});
     listen('#g-tilt',el=>editor.tilt(el.valueAsNumber));
     listen('#g-tilt',el=>{if($('#g-degrees'))$('#g-degrees').textContent=el.value+'°'},'oninput');
     listen('#g-mirror',el=>{s.mirror=el.checked});
     listen('#g-follow',el=>{s.attach=el.value;s.changed=true;s.picking=false;s.sweep=0;s.axisEdit=null;c.draw()});
     if($('#g-angle')){
       $('#g-angle').value=Math.round(s.sweep*100);
       if(s.picking){
         for(const control of document.querySelectorAll('#g-angle,[data-do="walk:animate"]')){
           control.disabled=true;
           control.title='先结束选点，再检查活动范围。';
         }
       }
     }
     listen('#g-angle',el=>{cancelAnimationFrame(animation);s.sweep=+el.value/100;sweep(s.sweep)},'oninput');
     listen('#g-part',el=>{
       if(el.value==='*'){
         s.ids=[...current.groups[s.group]];s.single=null;c.draw();
       }else select(el.value);
     });
     listen('#g-badge-write',el=>change(q=>{q.build.badgeArtwork=el.checked}));
     if(!s.tools&&step==='badge'&&part)V.badgeView.populate($('.vw-badge-preview'),c.model,part,p.edits[part.id],p.build.badgeArtwork===true);
     for(const field of document.querySelectorAll('[data-tune]'))field.onchange=()=>change(q=>q.tuning[field.dataset.tune]=field.valueAsNumber);
   }
   function draw(){
     if(!active())return;
     c.store.ensureGuide();
     const epoch=++turn,p=project(),step=D.normalize(p).step;
     const target=G.rigIdentity(p),scan=G.scan(c),groups=scan.groups[step]||{};
     const key=p.sourceKey+'|'+target+'|'+step,enter=seen!==key;
     const page=s.tools?.page;
     const scroll=enter||page!==current?.toolPage?0:$('.g-content')?.scrollTop||0;
     const expanded=!enter&&$('.g-members')?.open,inside=$('.g-members ul')?.scrollTop||0;
     if(!current){
       c.inputs||={};V.desktop?.attachResources?.(c);
     }
     stop();s.dragging=false;
     if(rigKey!==target){
       rigKey=target;rig=null;s.error='';loading++;s.loading=false;
       if(c.inputs?.levels||c.inputs?.donors)read();
     }
     // Once the donor is known, highlight only surfaces targeted by the
     // compiler. A tentative name match must not light a whole headlamp shell.
     if((rig&&step==='lights')||step==='plate'){
       const plan=scan.production=V.translation.plan(c.model,p,rig||{bones:[]});
       if(step==='lights'&&p.build.lampPoints&&V.compiler.lamps?.supports(p.route==='addon'?p.donor:p.id)&&
          (p.route==='addon'||c.inputs?.donors?.id!==p.id)){
         for(const key in groups)groups[key]=[];
         for(const x of scan.visible){
           const e=plan.edits[x.id];
           if(e?.attach===undefined&&!e?.hidden&&Object.hasOwn(groups,e?.member))groups[e.member].push(x.id);
         }
       }
       if(step==='plate'&&plan.omitted.length){
         const skip=new Set(plan.omitted.filter(id=>V.translation.placeholder(scan.by.get(id),p.edits[id])));
         for(const key in groups)groups[key]=groups[key].filter(id=>!skip.has(id));
       }
     }
     let frame;
     try{if(rig||p.route==='addon'&&p.donor==='phoenix')frame=V.compiler.fitFrame(c.model,p.edits,{front:p.build.front,track:p.build.track,rig:p.route==='addon'&&p.donor==='phoenix'?null:rig})}catch{}
     const candidates=['seat','lights'].includes(step)?V.model.islandCandidates(c.model,p.build.front)
       .filter(id=>scan.by.has(id)&&(step==='lights'?scan.role(scan.by.get(id))==='车灯':/seat|座椅/i.test(scan.by.get(id).name))):[];
     const changedSource=current?.p.sourceKey!==p.sourceKey;
     if(changedSource){s.hiddenTemp.clear();s.userCamera=false;s.view='editor'}
     const wing=step==='motion'?V.members.wingSuggestion(c.model,p,scan):null;
     if(wing)groups.wing??=[];
     current={c,p,s,step,scan,groups,frame,rig,candidates,toolPage:page,wing};
     if(enter){
       s.flipLid=null;
       if(s.view?.startsWith('wheel-')){s.view='editor';s.userCamera=false}
       seen=key;s.tools=null;s.glass=step==='seat';s.cabin=false;s.single=null;s.join=true;s.attach='leftDoor';
       const preferred=managed(step)?(Object.keys(groups).find(k=>groups[k].length)||Object.keys(groups)[0]):step==='fit'?'body':step==='motion'&&groups.leftDoor?'leftDoor':step==='badge'&&groups['车头标志']?'车头标志':Object.keys(groups)[0];
       if(step==='plate')s.plateParts=false;
       chooseGroup(step==='damage'&&groups['前风挡']?'前风挡':step==='plate'&&!groups[preferred]?.length?'后牌':preferred);
       if(!s.attach)s.attach='leftDoor';
     }
     if(step==='fit'&&s.group!=='body'&&(!p.build.includeWheels||!groups[s.group])){
       const single=s.single;chooseGroup('body');s.single=single;
     }
     if(step==='paint')s.ids=scan.paint;
     if(step==='damage'){
       // Keep the same pane selected after a rebind, undo, or delayed rig load.
       if(s.single&&!scan.by.has(s.single))s.single=null;
       if(s.single){
         s.group=Object.keys(groups).find(k=>groups[k].includes(s.single));
         s.ids=[s.single];
       }else s.ids=[...(groups[s.group]||[])];
     }
     if(step==='badge'&&s.single)s.group=Object.keys(groups).find(k=>groups[k].includes(s.single));
     if(managed(step))s.ids=[...(groups[s.group]||[])];
     if(!s.changed&&step==='motion'&&s.join&&s.group===s.attach){
       s.ids=[...(groups[s.group]||[])];s.original=s.ids.slice();
     }
     if(step==='fit'&&s.group==='body')s.ids=scan.body;
     if(s.axisEdit||s.picking||s.tools?.page==='move')s.sweep=0;
     const guidedIds=s.ids.filter(id=>scan.by.has(id)&&!p.edits[id]?.noPlate);
     const ids=s.tools?(s.tools.page==='restore'?[]:s.tools.ids.filter(id=>scan.by.has(id)&&!p.edits[id]?.noPlate&&!s.hiddenTemp.has(id))):
       s.ids.filter(id=>scan.by.has(id));
     if(!ids.length)s.solo=false;
     const selected=scan.by.get(s.single);
     const name=managed(step)||['badge','damage'].includes(step)&&s.group?s.group:selected?scan.role(selected):step==='fit'?(G.wheelNames[s.group]||'整个车身'):step==='motion'?G.follow[s.attach]:s.group;
     Object.assign(current,{ids,selected,current:name,guidedIds});
     V.coatingUI.prepare(current);
     V.calibration?.prepare(current);
     V.cabinUI?.prepare(current);
     V.guidePage.render(current);
     if(expanded&&$('.g-members')){$('.g-members').open=true;$('.g-members ul').scrollTop=inside}
     $('.g-content').scrollTop=scroll;
     if(enter)$('#panel [aria-current=step]')?.scrollIntoView({block:'nearest',inline:'nearest'});
     const off=!s.tools&&step==='plate'&&ids.every(id=>p.edits[id]?.noPlate);
     const moveable=!off&&!s.picking&&ids.length>0&&(s.tools?s.tools.page==='move':
       !['paint','review','drive'].includes(step)&&(!(managed(step)||step==='motion')||s.mode==='move'));
     const body=!s.tools&&step==='fit'&&s.group==='body';
     const handles=moveable?[{id:ids[0],label:s.tools?'移动选件':body?'移动车身':name||'拖动',ids}]:[];
     const markers=s.tools?[]:G.referenceMarks(current);
     const nativePlate=V.plateUI?.preview(current);
     const resolveTarget=(s.picking==='parentPick'||s.picking==='nativePlate')&&rig?V.compiler.ownerPicker(c.model,p.edits,{
       front:p.build.front,rig:p.route==='addon'&&p.donor==='phoenix'?null:rig,memberRig:rig}):null;
     const owner=id=>ids.includes(id)?null:resolveTarget(id);
     const pickOwner=id=>{
       const key=owner(id);
       if(!key)return toast('请点选其他车门、盖板或保险杠。当前表面没有可确认的跟随节点。',true);
       try{
         s.picking=false;
         if(s.tools)return tools.follow(key);
         if(step==='motion'){s.attach=key;bind()}
         else editor.action('plateParent',key);
         toast('已让 '+ids.length+' 个零件跟随'+G.follow[key]+'。可按 Ctrl+Z 撤销。');
       }catch(e){c.draw();toast(e.message,true)}
     };
     let visibleIds=s.picking==='platePick'||s.picking==='nativePlate'?scan.body.filter(id=>!ids.includes(id)):
         s.cabin?scan.visible.filter(x=>ids.includes(x.id)||(!/doorcard|门内衬|门板/i.test(x.name)&&(scan.role(x)==='内饰'||/cabin|cockpit|dashboard|steer|seat|interior|座舱/i.test(x.name)))).map(x=>x.id):undefined;
     if(s.hiddenTemp.size)visibleIds=(visibleIds||scan.visible.map(x=>x.id)).filter(id=>!s.hiddenTemp.has(id));
     if(scan.production?.omitted.length){
       const hidden=new Set(scan.production.omitted.filter(id=>step!=='plate'||!s.plateParts&&nativePlate||
         V.plates?.suppressed?.(scan.by.get(id),p.edits[id]||{},c.model,p)||V.translation.placeholder(scan.by.get(id),p.edits[id])));
       visibleIds=(visibleIds||scan.visible.map(x=>x.id)).filter(id=>!hidden.has(id));
     }
     c.viewer?.assist({
       badgeInspect:!s.tools&&step==='badge',badgeArtwork:p.build.badgeArtwork===true,
       ...V.coatingUI.assist(current),
       markers,front:p.build.front,throughGlass:s.glass,isolate:s.solo&&!off,
       exhaustPaths:step==='fit'&&rig&&frame&&!s.tools&&s.mountView==='exhaust'?V.calibration.rays(current):
         step==='lights'?V.beamUI?.rays(current):null,
       seatIds:scan.groups.seat['左座椅'],steeringIds:scan.groups.seat['方向盘'],
       ...V.calibration.scene(current,visibleIds),
       ...V.cabinUI?.scene(current),nativePlate,
       onBox:s.box?selectedIds=>{try{if(s.tools)tools.pick(selectedIds,s.tools.mode);else editor.edit(selectedIds,s.mode)}catch(e){toast(e.message,true)}}:undefined,
       onHover:id=>{
         const out=$('#g-hover'),x=scan.by.get(id);
         if(out&&resolveTarget&&x){
           if(s.picking==='nativePlate'){out.textContent=V.plateUI.hover(current,id,resolveTarget);return}
           const key=owner(id);out.textContent=key?'点击后跟随'+G.follow[key]:'请选择另一块活动部件';return;
         }
         if(out){
           const plate=x&&scan.role(x)==='车牌'?V.memberPage.plateLabel(x):'';
           out.textContent=x?(plate&&plate!==x.name?plate+' · ':'')+x.name+' · '+scan.role(x)+(ids.includes(id)?' · 已选':''):'';
         }
       },
       pickPoint:s.picking==='beam'?(id,pt)=>{try{V.beamUI.place(current,pt,change)}catch(e){toast(e.message,true)}}:
         s.picking==='nativePlate'?(id,pt)=>{try{V.plateUI.place(current,pt,change,id,resolveTarget)}catch(e){toast(e.message,true)}}:
         s.picking==='exhaust'?(id,pt)=>{try{V.calibration.place(current,pt,change)}catch(e){toast(e.message,true)}}:resolveTarget?pickOwner:s.picking==='platePick'||s.picking==='pivotPick'?(id,pt)=>{
         try{
           if(s.picking==='platePick')return editor.place(pt,id);
           if(!ids.includes(id))return toast('请在方向盘的橙色区域选取旋转中心。');
           editor.pivot(pt);
         }catch(e){c.draw();toast(e.message,true)}
       }:s.picking&&markers.length?(id,pt)=>{
         if(!ids.includes(id)){toast('请点选橙色选区上的支点。',true);return}
         s.picking=false;
         try{move(ids,markers[0].point.map((v,i)=>v-pt[i]));toast('已将选中的部件对齐到参考车支点。')}
         catch(e){c.draw();toast(e.message,true)}
       }:undefined,
       ids:body?[]:ids,dim:!s.tools&&step==='seat'&&s.view!=='cockpit'&&ids.length>0,
       handles,movable:moveable&&!body?ids:[],
       onDrag:()=>{s.dragging=true},onCancel:()=>{s.dragging=false},
       onDrop:(parts,delta)=>{s.dragging=false;return move(parts,delta)},
       ...(!s.tools&&V.hingeUI?.assist(current))
     });
     if(s.sweep&&guidedIds.length)sweep(s.sweep);
     if(enter)requestAnimationFrame(()=>{
       if(dead||turn!==epoch||s.userCamera||c.viewer?.userCamera)return;
       if(step==='badge'&&ids.length)return focus(false);
       const view=step==='motion'||step==='damage'||step==='seat'?'side':
         step==='plate'&&s.group==='后牌'?'back':step==='plate'?'front':'editor';
       camera(view,step==='seat'?ids:[],false);
     });
     wire();schedule();msg(saveStatus);
   }
   async function build(){
     const p=project();
     V.validTarget(p);
     if(p.route==='addon'&&!V.vise.supportsAddon(p.donor)||p.route==='replace'&&!V.targetStatus(p.id).available&&c.inputs?.donors?.id!==p.id)
       return c.tabTo('compile');
     if(V.desktop?.available)return V.desktop.make(c);
     const needed=['levels',...(p.route==='addon'?['packs',...(p.build.independentHandling?['data']:[])]:[])].filter(k=>!c.inputs?.[k]&&!(k==='levels'&&c.inputs?.donors));
     if(needed.length)return pick('.rpf',async files=>{
       for(const f of files)for(const k of needed)if(f.name.toLowerCase()===k+'.rpf')c.inputs[k]=f;
       const missing=needed.filter(k=>!c.inputs[k]);
       if(missing.length)throw Error('请从游戏目录选择 '+missing.map(k=>k+'.rpf').join('、')+'，再点制作。');
       await compile();
     },true);
     return busy(compile,'正在检查并制作三档游戏模型…');
   }
   async function compile(){
     const p=project();
     const adapter=V.api.all('compiler').find(x=>x.accepts(p));
     if(!adapter)throw Error('请先选择兼容的参考车。');
     if(c.files.length&&p.built?.guideRevision===V.guideRevision&&p.built.key===V.buildKey(p))return c.tabTo('export');
     const result=V.proof.pending(c)||await adapter.build({project:p,model:c.model,inputs:c.inputs,progress:t=>$('#busy span').textContent=t});
     if(await c.installCandidate(result)){
       if(result.catalog)c.table={data:result.catalog,key:result.key,tune:JSON.stringify(V.tuneValues(p))};
       toast('三档游戏模型已生成并回读。可以查看成品或导出。');c.draw();
     }
   }
   async function action(text){
     const [op,k]=text.split(':');
     if(['next','later','step','group','expert','prev','saveExit','target','specialDoors'].includes(op)&&!flush())return;
     if(op==='step')return choose(k);
     if(!active()||!current)return;
     const {p,groups,ids,step,scan}=current;
     const i=D.steps.indexOf(step);
     switch(op){
       case 'regions':if(!flush())return;return V.regionUI.open(current);
       case 'pane':return V.glassUI.action(current,k,change);
       case 'nativePlate':return V.plateUI.action(current,k,change,camera);
       case 'occupant':if(s.changed&&!flush())return;return V.cabinUI.action(current,k,change);
       case 'mount':return V.calibration.action(current,k,change,camera);
       case 'hinge':if(s.changed&&!flush())return;return V.hingeUI.action(current,k);
       case 'wingSuggestion':{
         const wing=current.wing;
         if(!wing||step!=='motion'||s.group!=='wing'||s.attach!=='wing'||s.changed)return;
         if(rig&&!V.compiler.attachmentInfo(rig,'wing').supported)throw Error('参考车缺少活动尾翼节点。');
         s.axisEdit=null;s.picking=false;s.join=true;
         c.change(q=>V.members.chooseWing(q,groups.wing,wing.ids));
         toast('翼面已绑定，其他原尾翼零件固定在车身。用滑杆检查连接处，可撤销。');return;
       }
       case 'undo':case 'redo':
         if(s.changed&&!flush())return;
         return c.handle(op);
       case 'tool':case 'unpick':case 'selection':case 'return':
         if(!flush())return;
         return tools.action(op,k);
       case 'next':return choose(step,true);
       case 'later':return choose(D.steps[i+1]);
       case 'prev':return choose(D.steps[i-1]);
       case 'specialDoors':return V.ui.gallery(c,true);
       case 'target':return V.ui.gallery(c);
       case 'expert':return c.tabTo('vehicle');
       case 'saveExit':return busy(async()=>{
         schedule();if(await saveTask){c.store.saved();c.dirtyAssets=false;V.app.home()}
         else if(confirm('自动保存失败。选择确定将返回首页并放弃尚未保存的修改。')){c.store.saved();c.dirtyAssets=false;V.app.home()}
       },'正在保存制作进度…');
       case 'levels':return pick('.rpf',async f=>{
         if(f.name.toLowerCase()!=='levels.rpf')throw Error('请选择游戏目录的 levels.rpf 文件。');
         c.inputs.levels=f;await read();
       });
       case 'rig':if(V.desktop?.available){await V.desktop.refresh();V.desktop.attachResources(c)}return read();
       case 'assembly':if(step==='motion'&&Object.hasOwn(groups,k)){chooseGroup(k);c.draw()}return;
       case 'group':{
         const name=Object.keys(groups)[+k];if(!name)return;
         if(step==='plate')s.plateParts=false;
         chooseGroup(name);c.draw();
         if(step==='plate')camera(name==='后牌'?'back':'front');
         if(step==='motion'&&name==='wing'&&current.ids.length)camera('side',current.ids);
         return;
       }
       case 'body':chooseGroup('body');return c.draw();
       case 'custom':case 'stock':
         chooseGroup(op==='custom'?(Object.keys(groups)[0]||'body'):'body');
         return change(q=>q.build.includeWheels=op==='custom');
       case 'axis':chooseGroup('body');s.view='editor';return change(q=>q.build.front=k);
       case 'view':return camera(k);
       case 'focus':return focus();
       case 'demo':return c.viewer?.demonstrate(ids);
       case 'reset':return move(ids,[0,0,0],true);
       case 'paintReset':return change(q=>{for(const e of Object.values(q.edits))delete e.paintable});
       case 'project':case 'plain':case 'ink':return V.coatingUI.action(current,op==='ink'?k:op);
       case 'map':return pick('.png,.jpeg,.jpg',texture);
       case 'join':case 'single':s.picking=false;s.mode='toggle';s.join=op==='join';s.axisEdit=null;c.draw();return;
       case 'parentPick':s.axisEdit=null;s.solo=false;s.picking=s.picking==='parentPick'?false:'parentPick';s.box=false;c.draw();return;
       case 'bind':return bind();
       case 'align':s.axisEdit=null;s.picking=s.picking===true?false:true;c.draw();return;
       case 'animate':return animate();
       case 'sound':if(step==='drive')return V.soundUI.action(p,k,change);return;
       case 'factory':case 'tune':return change(q=>q.build.independentHandling=op==='tune');
       case 'resetTune':return change(q=>q.tuning={});
       case 'fix':return c.change(q=>{
         if(!G.jobs[k])throw Error('未知试车项目');
         q.trials[k]='fail';D.invalidate(q,G.jobs[k]);D.choose(q,G.jobs[k]);
       },'record');
       case 'build':return build();
       case 'proof':return V.proof.prepare(c);
       case 'trials':case 'export':case 'compile':return c.tabTo(op);
       case 'native':c.tabTo('native');return busy(()=>c.preview(p.id+'_hi.zft'));
       case 'report':return busy(()=>c.export('report'));
       default:return editor.action(op,k);
     }
   }
   return {draw,select,action,leave,dispose,schedule,texture,flush,
     get context(){return active()?current:null},
     // Only present a completed edit. Selecting a chip by calling select()
     // here would toggle physical membership and push a second undo record.
     revealEdit({group,occupant,mount,emitter,ids,parts,controls=[]}){
       if(!active()||!current)return;
       s.changed=false;s.axisEdit=null;s.picking=false;s.box=false;s.solo=false;s.tools=null;s.sweep=0;
       for(const id of ids)s.hiddenTemp.delete(id);
       if(occupant){s.occupant=occupant;s.people=true}
       if(mount)s.mountView=mount;
       if(emitter)s.emitter=emitter;
       if(controls.includes('lampDensity'))s.densityOpen=true;
       if(controls.includes('beamAim')||controls.includes('beamOrigins'))s.beamOpen=true;
       if(controls.includes('entryOffset'))s.showEntry=true;
       if(controls.includes('livery')){s.inkMode='drag';s.inkProof=''}
       if(group&&Object.hasOwn(current.groups,group))chooseGroup(group);
       if(current.step==='badge'&&!parts&&ids.length===1&&current.scan.by.has(ids[0])){
         s.single=ids[0];s.ids=[s.single];
       }
       if(current.step==='damage'&&ids.length===1&&current.scan.by.has(ids[0])){
         s.single=ids[0];
         if(['玻璃','后视镜'].includes(current.scan.role(current.scan.by.get(s.single))))parts=false;
       }
       if(parts&&ids.length){
         const show=ids.filter(id=>current.scan.by.has(id)&&!current.p.edits[id]?.noPlate);
         s.tools={page:show.length?'pick':'restore',mode:'pick',ids:show};
       }
       c.draw();
     },
     editFromProof(id){
       if(!active()||!current?.scan.by.has(id))return;
       s.hiddenTemp.delete(id);s.cabin=false;s.sweep=0;
       tools.action('tool','pick');tools.pick([id],'pick');
       c.viewer.focusParts([id]);
     },
     get pending(){return current?.step==='motion'&&!!(s.changed||s.axisEdit?.dirty)},
     cancelAxis(){
       if(current?.step!=='motion'||!s.axisEdit)return false;
       s.axisEdit=null;s.picking=false;c.draw();toast('已取消本次转轴调整。');return true;
     },
     resetSelection(reason){
       s.changed=false;s.picking=false;s.axisEdit=null;
       if(reason!=='history')seen=null;
     }};
 }
 V.guideUI={create,moveBody,badgeData};
})();
