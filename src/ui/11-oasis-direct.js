// Direct manipulation writes only the existing independent-build fields.
// The pose viewer, occupant reference, eye and pointer traces are transient.
(()=>{
  'use strict';
  const V=globalThis.VW,T=THREE,vec=p=>new T.Vector3().fromArray(p);
  const t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
  const sum=(a,b)=>a.map((x,i)=>x+b[i]);
  const eyePoint=(seat,height)=>sum(seat,[0,.082,height-.102]);
  const fmt=p=>p.map(x=>Number(x.toFixed(5))).join(', ');
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

  // Only the seat translation enters the existing five-point roof probe.
  // Probe the grouped source in its closed pose, never a posed viewer mesh.
  // The two reference heights are estimates, not decoded game characters.
  V.ui.seatReference=({model,frame,seat,height=.8})=>{
    const C=V.compiler,world=new T.Matrix4().makeTranslation(...seat).toArray();
    const rig={bones:[{name:C.seatAnchors.names.driver,world}]};
    const {room,clearance}=C.cabinSpace.measure(model,null,rig,frame).driver;
    const margin=room==null?null:room-height,reserve=.03;
    const need=margin==null?0:Math.max(0,Math.ceil((reserve-margin)*1000-1e-6));
    // Stop short of the floor, even if that leaves too little headroom.
    const travel=clearance==null?0:Math.max(0,Math.floor((clearance-.045)*1000+1e-6));
    const drop=Math.min(need,travel,Math.round(C.seatAnchors.limits[2]*1000))/1000;
    return {seat,height,margin,reserve,clearance,drop,
      head:sum(seat,[0,0,height-.11]),eye:eyePoint(seat,height)};
  };

  // Forward-project the picked spot over the actual signed angular range.
  // This works equally for an upward hinge and a side hinge, in any camera.
  V.ui.doorDrag=({viewer,fit,mode,range,coords,locked,box,swing,adjust,restore})=>{
    const pivot=vec(fit.pivot),axis=vec(fit.axis).normalize(),limit=+range.max;
    const aiming=mode==='aim';
    let initial,candidate;
    function movement(context){
      const radians=fit.radians*Number(range.value)/limit;
      const source=vec(context.origin).sub(pivot).applyAxisAngle(axis,-radians);
      const start=context.project(context.origin);
      const project=(n,r)=>context.project(source.clone().applyAxisAngle(n,r).add(pivot).toArray());
      const path=[];
      if(!aiming)for(let k=0;k<=limit;k++)path.push(project(axis,fit.radians*k/limit));
      return {start,source,path,project};
    }
    function move(_,ctx){
      if(!ctx.track){
        initial=range.value;candidate=null;
        ctx.track=movement(ctx);
      }
      const {start,path,project}=ctx.track;
      const x=start[0]+ctx.dx,y=start[1]+ctx.dy;
      const cost=p=>(p[0]-x)**2+(p[1]-y)**2;
      if(!aiming){
        let best=+range.value,score=cost(path[best]);
        for(let i=0;i<=limit;i++){
          const d=cost(path[i])+.02*(i-Number(range.value))**2;
          if(d<score){score=d;best=i}
        }
        if(best!==+range.value){range.value=String(best);swing()}
        return;
      }
      // Rotate about the existing lower pin. Shorten the visible line as
      // needed so the second pin remains on the same half of the vehicle.
      // Keep the axis in the compiler's canonical hemisphere. After release,
      // inspectDoors re-reads the exact final pose before accepting the pins.
      const a=fit.a,sign=Math.sign(a[0]),len=vec(fit.b).distanceTo(vec(a));
      const base=vec(coords.convert(axis.clone().add(pivot).toArray())).sub(vec(a)).normalize();
      let best=base.clone(),score=cost(project(axis,fit.radians)),direction=axis;
      const bSign=vec(fit.b).sub(vec(a)).dot(base)>=0?1:-1;
      candidate=null;
      for(const step of [.45,.24,.12,.06,.03,.015,.007]){
        const center=best.clone();
        for(let i=0;i<3;i++)for(const signDelta of [-1,1]){
          const d=center.clone();d.setComponent(i,d.getComponent(i)+step*signDelta);d.normalize();
          if(Math.abs(d.y)>.7&&Math.abs(d.z)<.3?d.y>0:d.z<=.001)continue;
          const v=d.clone().multiplyScalar(bSign).toArray();
          let length=len;
          for(let j=0;j<3;j++){
            if(Math.abs(v[j])<1e-6)continue;
            const edge=j===0&&v[j]*sign<0?.01*sign:
              clamp(v[j]>0?box[j+3]+.06:box[j]-.06,-3.99,3.99);
            length=Math.min(length,(edge-a[j])/v[j]);
          }
          if(length<.035)continue;
          const b=sum(a,v.map(n=>n*length));
          const n=vec(coords.local(b)).sub(pivot).normalize().multiplyScalar(bSign);
          const value=cost(project(n,fit.radians))+36*d.distanceToSquared(base);
          if(value>=score)continue;
          best=d;direction=n;score=value;candidate=b;
        }
      }
      viewer.previewHinge('b',coords.local(candidate||fit.b));
      viewer.pose(fit.ids,fit.pivot,direction.toArray(),fit.radians);
    }
    return {capture:fit.ids,locked,onMove:move,
      onTap(){if(!aiming){range.value=+range.value>0?'0':String(limit);swing()}},
      onDrop(){if(aiming&&candidate)adjust(fit.a,candidate);initial=null},
      onCancel(){if(initial!=null)range.value=initial;restore()}};
  };

  // A temporary hand-off between Doors and Parts. Reuse the last checked fit
  // for camera changes and picks. A new partition or binding needs a fresh fit.
  V.ui.partDoorPreview=({doors,get,viewer})=>{
    let state;
    function transition(from,to,option){
      const last=state;
      state=null;
      if(to==='parts'&&get().grouping){
        if(from==='doors'){
          const open=doors?.openState();
          if(open)state={...open,groupOf:get().groupOf};
        }else if(from==='parts')state=last;
      }
      if(to==='doors'&&last&&(!option||option===last.key))return last.degrees;
    }
    function pose(refresh=false){
      if(!state)return;
      const {grouping,groupOf}=get();
      if(!grouping){state=null;return}
      try{
        // A move may also update the precise joint in the same input event.
        // Wait for the studio sync before measuring the complete change.
        if(state.groupOf!==groupOf){
          if(!refresh)return;
          state.groupOf=groupOf;state.fit=null;
          state.fit=doors.inspect(state.key);
          state.degrees=Math.min(state.degrees,doors.limit(state.fit));
        }
        if(state.fit){doors.pose(state.fit,state.degrees);state.error=''}
      }catch(e){
        viewer.pose([],null,null,0);state.error=V.i18n.text(e.message);
      }
    }
    return {transition,pose,get active(){return state},
      invalidate(){if(state)state.groupOf=null},
      toggle(){
        if(!state?.fit)return;
        if(state.degrees){state.reopen=state.degrees;state.degrees=0}
        else state.degrees=Math.min(state.reopen,doors.limit(state.fit));
      }};
  };

  V.ui.oasisDirect=({el,viewer,doors,panels,source,coordinates,locked,change,anchors,view,edgeControl})=>{
    const {icon,toast,esc}=V.ui,labels=new Map(anchors);
    const seats={driver:'dside',passenger:'pside',rearD:'dside_r',rearP:'pside_r'};
    const fields=['driver','passenger','steering','rearD','rearP'];
    const opposite={driver:'passenger',passenger:'driver',rearD:'rearP',rearP:'rearD'};
    let active='',key='driver',cached,picking=false,height=.8,person;
    const ctrl=new AbortController();
    const listen=(node,event,fn)=>node.addEventListener(event,fn,{signal:ctrl.signal});
    const original=el('doors'),row=el('doorSide').parentElement;
    original.querySelector('summary').textContent=t('门轴与把手细调','Hinge and handle details');
    original.open=false;
    row.firstChild.textContent=t('正在调整','Editing');
    el('doorMode').parentElement.firstChild.textContent=t('未自定义的前门','Default for unedited front doors');
    el('doorMode').parentElement.parentElement.className='oa-axis-preset';
    original.before(row,el('door-tools'),el('door-edges'));
    if(edgeControl)for(const type of ['pointerdown','focusin'])listen(panels.doors,type,e=>{
      if(!el('door-edges').contains(e.target))edgeControl.leave();
    });
    original.querySelector('p').textContent=t('关门后可拖动轴点，或点选轴点再点车身。坐标按左右、前后、高低填写，单位为米。','Close the door to drag either pin or click a pin and then the body. Enter right, forward and up in metres.');
    original.querySelectorAll('p')[1].remove();
    panels.doors.classList.add('oa-direct-panel');
    const wrap=document.createElement('div');wrap.id='nv-cabin-tools';
    wrap.className='oa-direct-panel';panels.cabin.append(wrap);
    const button=(name,label,glyph)=>'<button type="button" id="nv-cabin-'+name+'">'+(glyph?icon(glyph,15):'')+esc(label)+'</button>';
    const option=(id,title)=>'<button type="button" data-seat="'+id+'">'+title+'</button>';
    wrap.innerHTML='<div class="oa-seat-tabs">'+option('driver',t('主驾','Driver'))+
      option('passenger',t('副驾','Passenger'))+option('steering',t('方向盘','Steering'))+
      option('rearD',t('主驾后座','Behind driver'))+option('rearP',t('副驾后座','Rear passenger'))+'</div>'+
      '<div id="nv-cabin-room"><div class="oa-height-label">'+t('参考坐高 · 估算','Seated height · estimated')+'</div>'+
      '<div class="oa-seat-pair">'+button('tall',t('杰森','Jason'))+
      button('standard',t('露西亚','Lucia'))+'</div>'+
      '<p id="nv-cabin-space" role="status"></p><button type="button" id="nv-cabin-fit" hidden></button></div>'+
      '<p id="nv-cabin-status" role="status"></p>'+
      '<div class="oa-seat-pair">'+button('eye',t('第一人称','First person'),'eye')+
      button('pick',t('在模型取点','Pick surface'),'crosshair')+'</div>'+
      '<div class="oa-nudges">'+[
        ['up','down',t('抬高','Raise'),t('降低','Lower')],
        ['forward','back',t('向前','Forward'),t('向后','Back')],
        ['left','right',t('向左','Left'),t('向右','Right')]
      ].map(([a,b,l,r])=>button(a,l)+button(b,r)).join('')+'</div>'+
      '<p id="nv-cabin-note"></p><div class="oa-seat-pair">'+button('mirror',t('同步另一侧','Match other side'),'arrow-left-right')+
      button('reset',t('恢复自动','Reset'),'rotate-ccw')+'</div>'+
      '<small id="nv-cabin-explain"></small>'+
      '<details><summary>'+t('手动输入座位与转轴坐标','Enter seat and steering pivot coordinates')+'</summary><p>'+
      t('通常用上方按钮微调就够了。手动输入时，按左右、前后、高低填写米制坐标。留空恢复自动。','The buttons above are usually enough for fine adjustments. For manual placement, enter right, forward and up coordinates in metres. Clear for auto.')+
      '</p><div class="nv-two" id="nv-cabin-fields"></div></details>';
    const cabin=id=>el('cabin-'+id);
    for(const id of fields)cabin('fields').append(el(id).parentElement);
    // The legacy pick menu belongs only to the door details now.
    const previousToggle=original.ontoggle;
    original.ontoggle=e=>{
      previousToggle?.call(original,e);
      if(!original.open&&active==='doors')doors.preview(0);
    };
    const targets=Array.from(wrap.querySelectorAll('[data-seat]'));
    function prepare(){
      const {model,settings}=source();
      const {front,scale}=settings;
      const coords=V.native3engine.coordinates(model.bounds,front,scale);
      const m=V.native3engine.vehicle({},{...settings,id:'oasis_cabin_preview'},model);
      const frame={scale:[scale,scale,scale],origin:coords.convert([0,0,0]),
        axes:{'+Z':[-1,3,2],'-Z':[1,-3,2],'+X':[3,1,2],'-X':[-3,-1,2]}[front]};
      const wheel=m.bones.find(b=>b.name==='steeringwheel').position;
      return {model,coords,frame,wheel,front,seats:m.seatFit,box:m.bounds,sign:m.driveSign};
    }
    // Use the driver's eye without opening the cabin editor or regrouping parts.
    // The cabin tool itself already supplies the selected seat via viewer.assist.
    function camera(summary){
      if(active==='cabin')return;
      if(summary){
        const [x,y,z]=eyePoint(summary.seatFit.dside.anchor,height);
        return {front:'-Z',cabinEye:[x,z,-y]};
      }
      try{
        const {coords,front,seats}=prepare();
        return {front,cabinEye:coords.local(eyePoint(coordinates('driver')||seats.dside.anchor,height))};
      }catch{
        // Before a vehicle is fully configured the viewer can estimate from the mesh.
        return {front:el('front').value};
      }
    }
    function headroom(wheel){
      cabin('room').hidden=wheel;
      cabin('explain').textContent=wheel?t('方向盘点调整转轴，不会移动座位。','The wheel point moves its pivot without moving the seat.'):
        t('切换角色只改变预览。余量按关门时估算，角色动作和发型可能占用更多空间。请进游戏核对。','Changing characters only affects the preview. Headroom assumes closed doors. Check animation and hair clearance in game.');
      if(wheel)return;
      const {drop,margin,reserve,clearance}=person;
      const cm=n=>Math.round(Math.abs(n)*1000)/10+t(' 厘米',' cm');
      cabin('tall').setAttribute('aria-pressed',String(height===.8));
      cabin('standard').setAttribute('aria-pressed',String(height===.7));
      const short=margin!=null&&margin<reserve-.00001;
      const floor=clearance!=null&&clearance<.046;
      const reading=cabin('space');
      reading.classList.toggle('oa-room-warn',short||floor);
      reading.textContent=margin==null?t('没有测到连续车顶，请手动检查。','No continuous roof detected. Check manually.'):
        (margin<0?t('预计穿顶 ','Estimated clipping '):t('预计头顶余量 ','Estimated headroom '))+cm(margin)+
        (short?t(' · 建议留出 3 厘米',' · Aim for 3 cm'):'');
      if(floor)reading.textContent+=t(' · 已接近底板',' · Near floor');
      const fit=cabin('fit');
      fit.hidden=!drop;
      if(drop)fit.textContent=t('留出头部空间 · 降低 ','Make room · Lower by ')+cm(drop);
    }
    const point=id=>coordinates(id)||(id==='steering'?cached.wheel:cached.seats[seats[id]].anchor);
    function limit(p,id){
      const {sign,box}=cached;
      const s=(id==='passenger'||id==='rearP')?-sign:sign;
      const v=p.map((x,i)=>clamp(x,Math.max(-4,box[i]+.001),Math.min(4,box[i+3]-.001)));
      v[0]=s*Math.max(.005,s*v[0]);
      if(id==='rearP'||id==='rearD')v[1]=Math.min(v[1],point(id==='rearD'?'driver':'passenger')[1]-.01);
      if((id==='driver'||id==='passenger')&&!el('rearD').disabled){
        const rear=coordinates(id==='driver'?'rearD':'rearP');
        if(rear)v[1]=Math.max(v[1],rear[1]+.01);
      }
      return v;
    }
    function write(id,p){
      if(locked())return;
      if(p&&p.some((v,i)=>Math.abs(v-limit(p,id)[i])>.00002)){
        toast(t('请将定位点留在座舱对应一侧，后座需在前座之后。','Keep each point inside its side of the cabin and rear seats behind the front row.'),true);
        return display();
      }
      el(id).value=p?fmt(p):'';
      change();picking=false;display();
    }
    function display(focus=false){
      if(active!=='cabin'||locked())return;
      if(el(key).disabled)key='driver';
      const wheel=key==='steering',eye=!!viewer?.inCabin;
      for(const item of targets){
        item.hidden=el(item.dataset.seat).disabled;
        item.setAttribute('aria-pressed',String(item.dataset.seat===key));
      }
      cabin('eye').setAttribute('aria-pressed',String(eye));
      cabin('pick').setAttribute('aria-pressed',String(picking));
      cabin('mirror').hidden=wheel;
      cabin('reset').disabled=!el(key).value;
      cabin('note').textContent=t('每次微调 1 厘米，按住 Shift 微调 1 毫米。','Each step moves 1 cm. Hold Shift for 1 mm.');
      try{
        if(!viewer)throw Error(t('三维预览不可用，可展开「手动输入座位与转轴坐标」。','3D unavailable. Expand “Enter seat and steering pivot coordinates”.'));
        doors.start();
        cached??=prepare();
        const {coords,front,frame}=cached;
        const p=point(key),origin=coords.local(p),seat=wheel?point('driver'):p;
        const steering=point('steering');
        person=V.ui.seatReference({model:cached.model,frame,seat,height});
        person.grip=key==='driver'||wheel?steering:null;
        headroom(wheel);
        const label=labels.get(key);
        const referenceBody=eye?null:{person,frame};
        const directPin=eye||picking?null:{point:origin,label,locked,
          onMove(q){
            const local=coords.local(limit(coords.convert(q),key));
            if(!wheel)viewer.previewSeatOffset(local.map((x,i)=>x-origin[i]));
            return local;
          },
          onDrop:q=>write(key,coords.convert(q)),
          onCancel:()=>viewer.previewSeatOffset([0,0,0])};
        viewer.assist({front,throughGlass:true,cabinEye:coords.local(person.eye),referenceBody,directPin,
          markers:eye?[]:[{point:coords.local(wheel?seat:steering),label:labels.get(wheel?'driver':'steering'),
            short:wheel?t('主驾','Driver'):t('方向盘','Steering')}],
          pickPoint:(_,q)=>{if(picking)write(key,coords.convert(q))}});
        if(!eye&&focus)viewer.view(p[0]<0?'side':'opposite');
        const mode=el(key).value?t('手动','Manual'):!wheel&&cached.seats[seats[key]].source==='fallback'?
          t('估算位置','Estimate'):t('自动','Auto');
        el('viewname').textContent=label+' · '+mode;
        cabin('status').textContent=picking&&eye?t('拖动环视，单击模型表面取点。按 Esc 取消取点。','Drag to look around. Click a surface to set the anchor. Press Esc to cancel picking.'):
          picking?t('点击模型表面设置位置。再按一次取点按钮可取消。','Click the surface to set the anchor. Select Pick surface again to cancel.'):
          eye?t('按住鼠标拖动环视。下方按钮可微调位置。','Drag to look around. Use the buttons below to nudge the anchor.'):
          t('拖动「'+label+'」标记。转动视角可从其他方向调整。','Drag the '+label+' marker. Orbit to adjust from another direction.');
        wrap.querySelectorAll('button:not([data-seat]):not(#nv-cabin-reset)').forEach(n=>n.disabled=false);
      }catch(e){
        viewer?.assist(null);
        cabin('room').hidden=true;
        cabin('status').textContent=V.i18n.text(e.message);
        wrap.querySelectorAll('button:not([data-seat]):not(#nv-cabin-reset)').forEach(n=>n.disabled=true);
      }
    }
    for(const item of targets)item.onclick=()=>{
      key=item.dataset.seat;picking=false;display(true);
    };
    const deltas={up:[0,0,1],down:[0,0,-1],forward:[0,1,0],back:[0,-1,0],left:[-1,0,0],right:[1,0,0]};
    for(const [name,d] of Object.entries(deltas))cabin(name).onclick=e=>{
      const p=sum(point(key),d.map(v=>v*(e.shiftKey?.001:.01)));
      write(key,p);
    };
    cabin('tall').onclick=()=>{height=.8;display()};
    cabin('standard').onclick=()=>{height=.7;display()};
    cabin('fit').onclick=()=>{
      if(!person?.drop||key==='steering'||locked())return;
      write(key,sum(person.seat,[0,0,-person.drop]));
    };
    cabin('eye').onclick=()=>view('cockpit');
    cabin('pick').onclick=()=>{picking=!picking;display()};
    cabin('reset').onclick=()=>write(key,null);
    cabin('mirror').onclick=()=>{
      const [x,y,z]=point(key);
      write(opposite[key],[-x,y,z]);
    };
    for(const id of fields)listen(el(id),'change',()=>display());
    listen(el('doorMode'),'change',()=>{if(active==='doors'){doors.clear();doors.preview(0)}});
    for(const [id] of anchors)if(!fields.includes(id))
      listen(el(id),'change',()=>{
        if(active!=='doors'||el('pick').value)return;
        const key=/^(left|right)(Door|Rear)[AB]$/.test(id)&&id.slice(0,-1);
        if(key)el('doorSide').value=key;
        doors.clear();doors.preview(0);
      });
    listen(window,'keydown',e=>{
      if(e.key!=='Escape'||e.defaultPrevented||locked()||viewer?.busyEditing||document.querySelector('dialog[open]'))return;
      if(active==='cabin'&&picking){picking=false;display();return}
      if(viewer?.inCabin){view('exitCockpit');return}
      if(active==='doors'&&(el('door-aim').ariaPressed==='true'||el('door-trace').ariaPressed==='true'))doors.preview(0);
    });
    function sync(focus=false,degrees=0){
      cached=null;
      for(const option of el('pick').options)option.hidden=fields.includes(option.value);
      if(active==='doors')doors.preview(degrees,'test',focus);
      if(active==='cabin')display(focus);
    }
    function leave(){
      if(!active)return;
      if(active==='doors')edgeControl?.leave();
      active='';cached=null;picking=false;
      el('pick').value='';
      doors.clear();viewer?.assist(null);
    }
    function enter(k,degrees){
      if(k!=='doors'&&k!=='cabin')return;
      active=k;sync(true,degrees);
    }
    return {enter,leave,camera,display,sync:()=>sync(),dispose(){ctrl.abort();leave()}};
  };
})();
