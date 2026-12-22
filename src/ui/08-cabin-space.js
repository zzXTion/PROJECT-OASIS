(()=>{
 'use strict';
 const V=globalThis.VW,C=V.compiler,G=V.guideFit;
 const {btn}=V.ui;
 const mm=x=>Math.round(1000*x);
 const key=s=>s.occupant||'driver';
 const labels={driver:'驾驶员',passenger:'副驾',wheel:'方向盘'};
 const button=(k,t,kind='g-option',attr='')=>btn('walk:occupant:'+k,t,'',kind,attr);
 const zero=[0,0,0],subtract=(a,b)=>a.map((v,i)=>v-b[i]);
 const position=(frame,v)=>G.sourcePoint(frame,v);
 function prepare(ctx){
   const {step,c,p,rig,frame,s}=ctx;
   if(!rig||!frame||s.tools||step!=='seat')return;
   ctx.space=C.cabinSpace.measure(c.model,p,rig,frame);
 }
 function reading(person){
   if(!person)return '';
   const margin=person.margin;
   const head=margin==null?'未测得连续顶面':(margin<0?'预计穿顶 ':'头顶余量 ')+mm(Math.abs(margin))+' mm';
   const floor=person.clearance!=null&&person.clearance<.045?' · 座位接近底板':'';
   const grip=person.gripError==null?'':' · 握位偏差 '+mm(person.gripError)+' mm';
   return `<div class="cs-reading${margin!=null&&margin<.025||floor||person.gripError>.08?' cs-alert':''}">${head}${floor}${grip}</div>`;
 }
 function canMoveWheel({scan,space,p,rig}){
   const ids=scan.groups.seat['方向盘']||[];
   return !!(space.wheel&&space.stockWheel&&ids.length&&ids.every(id=>p.edits[id]?.member==='方向盘'&&!p.edits[id]?.attach)
      &&!p.build.hinges?.steering&&C.attachmentInfo(rig,'steering').supported);
 }
 function height(ctx,person){
   if(!person?.supported)return '';
   const {p,c}=ctx,offset=mm(person.delta[2]);
   const current=p.built?.guideRevision===V.guideRevision&&p.built?.key===V.buildKey(p)&&c.files?.length;
   const changed=person.delta.some(Boolean);
   const animation=p.build.seatMode==='animation';
   const applied=current&&p.built.receipt?.some(t=>t.startsWith(labels[person.key]+' · '+(animation?'独立乘员偏移':'三档乘员定位点已核对')));
   const value=offset?(offset>0?'+':'')+offset+' mm':'原车高度';
   const state=changed?(applied?(animation?'定位偏移待试车':'已核对三档成品'):'需重新制作并安装'):'';
   return '<div class="cs-height" aria-live="polite"><span>'+labels[person.key]+'坐高</span><strong>'+value+'</strong>'+
     (state?'<small>'+state+'</small>':'')+'</div>';
 }
 function panel(ctx){
   const {s,space,p}=ctx;
   if(!space)return '<p class="g-small">读取参考车后可检查前排头部空间并调整乘员位置。</p>';
   const k=key(s),wheel=k==='wheel',person=space[wheel?'driver':k];
   const tabs=Object.entries(labels).map(([id,t])=>button(id,t,'g-chip','aria-pressed="'+(id===k)+'"')).join('');
   const show=s.people!==false;
   let controls='';
   if(!person||!wheel&&!person.supported)controls='<p class="g-small">参考车缺少独立乘员定位点。</p>';
   else if(wheel&&!canMoveWheel(ctx))controls='<p class="g-small">'+(p.build.hinges?.steering?
     '已设置方向盘两点转轴。请在活动部件调整轴线，或先恢复原轴。':'请先绑定方向盘分件，并使用支持移动转轴的参考车。')+'</p>';
   else if(wheel&&!p.build.steeringPivot)controls=button('center','把支点放在方向盘中心');
   else{
     const delta=wheel?subtract(space.wheel,space.stockWheel):person.delta;
     const inputs=['向右','向前',wheel?'向上':'坐高偏移'].map((name,i)=>{
       const max=mm(wheel?.35:C.seatAnchors.limits[i]);
       return `<label>${name}<input id="cs-pos-${i}" type="number" min="${-max}" max="${max}" value="${mm(delta[i])}" step="1"></label>`;
     }).join('');
     const fit=wheel?button('grip','对准参考握位','g-option',person.gripError<.001?'disabled':''):
       button('fit',person.drop?'应用建议 · 降低 '+mm(person.drop)+' mm':'预留头部空间',person.drop?'primary':'g-option',person.drop?'':'disabled');
     const nudge=wheel?'':'<div class="g-row g-pair">'+
       button('lower','降低 10 mm','g-chip',mm(delta[2])<=-mm(C.seatAnchors.limits[2])?'disabled':'')+
       button('raise','升高 10 mm','g-chip',mm(delta[2])>=mm(C.seatAnchors.limits[2])?'disabled':'')+'</div>';
     const animation=p.build.seatMode==='animation';
     const modes=wheel||p.route!=='addon'?'':'<div class="g-axis-modes cs-transfer">'+
       button('linked','座椅联动','g-chip','aria-pressed="'+!animation+'"')+
       button('animation','只移动乘员','g-chip','aria-pressed="'+animation+'"')+'</div>';
     const link=animation?'安装时调整三档乘员定位点，座椅模型保持原位。请试车验证。':
       '座底和靠背在车身允许的范围内联动，剩余偏移由乘员定位点承担。共享座椅只调整乘员。';
     controls=modes+(wheel?'':'<p class="g-small">'+(modes?'前排共用同一种模式，主副驾偏移分别保存。':'')+link+'</p>')+
       `<small>${wheel?'方向盘与支点同步移动':'乘员偏移'} · 相对原位（毫米）</small>
       <div class="cs-pos">${inputs}</div>${nudge}
       <div class="g-row between">${fit}${button('restore','恢复原位','g-link')}</div>`+
       (k==='driver'&&p.build.steeringPivot&&space.stockWheel?button('follow','按方向盘调整座位与头部空间'):'')+
       (wheel?'<p class="g-small">移动方向盘不会改变人物坐高。</p>':'');
   }
   return `<section class="g-axis-panel cs-panel"><div class="g-row between"><strong>乘员与握位</strong>
     <label><input type="checkbox" id="cs-people" ${show?'checked':''}> 人体参考</label></div>
     <div class="g-axis-modes">${tabs}</div>${height(ctx,person)}${reading(person)}${controls}
     <p class="g-small">坐高按 700 mm 估算，建议留出 25 mm。握位偏差按原车座位到方向盘的相对位置估算。第一人称使用参考眼位。请试车检查坐高、握位和第一人称视角。</p></section>`;
 }
 function scene(ctx){
   const {s,space}=ctx;
   if(!space)return {};
   const person=space[key(s)==='passenger'?'passenger':'driver'];
   return {fitScale:space.frame,cabinEye:person&&position(space.frame,person.eye),
     referenceBody:person&&s.view!=='cockpit'&&s.people!==false&&!s.picking&&!s.solo?
       {person,frame:space.frame,wheel:space.wheel}:null};
 }
 // Overlay geometry is private to the viewer. It is never a pick target
 // and is never included in the model or exported fragment.
 function overlay(scene,group,ref){
   if(!ref)return;
   const T=THREE,{person,frame,wheel}=ref;
   const body=new T.Group(),headAlert=person.margin!=null&&person.margin<(person.reserve??.025)-.00001;
   const teal=0x07aac8,red=0xf25736,gripColor=person.gripError>.08?red:teal;
   const native=v=>new T.Vector3().fromArray(position(frame,v));
   const geometry=new T.SphereGeometry(1,20,14),mats=[];
   function shape(center,radii,color,opacity=.55){
     const mat=new T.MeshBasicMaterial({color,transparent:true,opacity,depthTest:false,depthWrite:false,toneMapped:false});
     mats.push(mat);
     const el=new T.Mesh(geometry,mat);
     el.position.copy(center);el.scale.fromArray(radii);el.renderOrder=970;body.add(el);
     return el;
   }
   function ball(at,r,color,opacity){
     const radii=[];
     frame.axes.forEach((a,i)=>radii[Math.abs(a)-1]=r[i]/frame.scale[i]);
     shape(native(at),radii,color,opacity);
   }
   function limb(a,b,r,color){
     const start=native(a),end=native(b),dir=end.clone().sub(start);
     const size=r/frame.scale[2];
     shape(start.add(end).multiplyScalar(.5),[size,dir.length()/2+size*.5,size],color,.45)
       .quaternion.setFromUnitVectors(new T.Vector3(0,1,0),dir.normalize());
   }
   const at=(...d)=>G.sum(person.seat,d);
   const shoulders=(person.height??.70)-.30;
   limb(at(0,.015,.04),at(0,-.045,shoulders),.13,teal);
   limb(at(-.15,0,shoulders),at(.15,0,shoulders),.065,teal);
   limb(at(0,-.025,shoulders),at(0,0,shoulders+.12),.045,teal);
   ball(person.head,[.086,.102,.11],headAlert?red:teal);
   ball(person.eye,[.016,.016,.016],0xffffff,.96);
   ball(person.seat,[.035,.035,.035],0xffffff,.95);
   for(const sign of [-1,1]){
     const foot=Math.min(.02,Math.max(-.16,.064-(person.clearance??.22)));
     const knee=at(.09*sign,.36,Math.max(.06,foot+.15)),elbow=at(.19*sign,.11,.21);
     const hand=person.grip?G.sum(person.grip,[sign*.145,0,.03]):at(.105*sign,.27,.14);
     limb(at(.09*sign,0,0),knee,.06,teal);
     limb(knee,at(.09*sign,.58,foot),.045,teal);
     limb(at(.16*sign,0,shoulders),elbow,.045,teal);
     limb(elbow,hand,.035,teal);
     ball(hand,[.036,.043,.042],gripColor,.86);
   }
   if(wheel&&person.grip&&person.gripError>.006)limb(person.grip,wheel,.008,gripColor);
   body.position.copy(group.position);body.scale.copy(group.scale);scene.add(body);
   return ()=>{scene.remove(body);geometry.dispose();for(const mat of mats)mat.dispose()};
 }
 function setPosition(ctx,change,delta){
   const {s,space,frame,scan}=ctx,k=key(s),wheel=k==='wheel';
   const limits=wheel?[.35,.35,.35]:C.seatAnchors.limits;
   if(!delta.every((x,i)=>Number.isFinite(x)&&Math.abs(x)<=limits[i])){
     ctx.c.draw();throw Error('偏移量超出范围，请检查输入的毫米数。');
   }
   if(wheel&&!canMoveWheel(ctx))return;
   s.sweep=0;s.picking=false;
   change(q=>{
     if(wheel){
       const to=position(frame,G.sum(space.stockWheel,delta));
       const movement=subtract(to,position(frame,space.wheel));
       for(const id of scan.groups.seat['方向盘']){
         const e=q.edits[id];
         e.offset=G.sum(e.offset||zero,movement);
         if(e.offset.every(x=>Math.abs(x)<1e-7))delete e.offset;
       }
       if(delta.some(Boolean))q.build.steeringPivot=to;
       else delete q.build.steeringPivot;
       V.guideData.invalidate(q,'motion');
     }else{
       const seats=q.build.seatAnchors??={};
       if(delta.some(Boolean))seats[k]=delta;
       else delete seats[k];
       if(!Object.keys(seats).length)delete q.build.seatAnchors;
     }
   });
 }
 function wire(ctx,listen,change){
   if(!ctx.space)return;
   listen('#cs-people',el=>{ctx.s.people=el.checked;ctx.c.draw()});
   for(let i=0;i<3;i++)listen('#cs-pos-'+i,el=>{
     const k=key(ctx.s),space=ctx.space;
     const delta=k==='wheel'?subtract(space.wheel,space.stockWheel):space[k].delta.slice();
     delta[i]=el.valueAsNumber/1000;
     setPosition(ctx,change,delta);
   });
 }
 function action(ctx,k,change){
   const {s,c,space}=ctx;
   if(!space)return;
   if(Object.hasOwn(labels,k)){
     s.occupant=k;s.picking=false;s.solo=false;c.draw();return;
   }
   const person=space[key(s)];
   if((k==='linked'||k==='animation')&&ctx.p.route==='addon'){
     return change(q=>{
       if(k==='animation')q.build.seatMode='animation';
       else delete q.build.seatMode;
     });
   }
   if(k==='center'&&canMoveWheel(ctx)){
     const to=V.memberUI.center({...ctx,ids:ctx.scan.groups.seat['方向盘']});
     return change(q=>{q.build.steeringPivot=to;V.guideData.invalidate(q,'motion')});
   }
   if(k==='follow'&&person?.key==='driver'&&space.wheel&&space.stockWheel){
     const {p,rig,frame}=ctx;
     const delta=subtract(space.wheel,space.stockWheel).map(v=>mm(v)/1000);
     const preview={...p,build:{...p.build,seatAnchors:{...p.build.seatAnchors,driver:delta}}};
     const at=C.cabinSpace.measure(c.model,preview,rig,frame).driver;
     delta[2]=mm(delta[2]-at.drop)/1000;
     if(at.clearance!=null&&at.clearance-at.drop<.044)throw Error('座位太靠近底板，请手动调整高度。');
     return setPosition(ctx,change,delta);
   }
   if(k==='restore')return setPosition(ctx,change,zero);
   if((k==='lower'||k==='raise')&&person?.supported){
     const limit=mm(C.seatAnchors.limits[2]);
     const z=mm(person.delta[2])+(k==='lower'?-10:10);
     return setPosition(ctx,change,[person.delta[0],person.delta[1],Math.min(limit,Math.max(-limit,z))/1000]);
   }
   if(k==='fit'&&person?.drop)return setPosition(ctx,change,[person.delta[0],person.delta[1],mm(person.delta[2]-person.drop)/1000]);
   if(k==='grip'&&space.driver)return setPosition(ctx,change,space.driver.delta.slice());
 }
 V.cabinUI={prepare,panel,scene,overlay,wire,action,reading,setPosition};
})();
