// Preview the final joint in the editable source coordinate system. Preview
// controls are transient. Only the mode and explicit A/B pins enter a recipe.
(()=>{
  'use strict';
  const V=globalThis.VW;
  const t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
  V.ui.doorEditor=({el,viewer,coordinates,locked,source,start,change,release})=>{
    const {toast,esc}=V.ui;
    const keys=['leftDoor','rightDoor'];
    const labels={leftDoor:t('左前门','Front left'),rightDoor:t('右前门','Front right')};
    const types={side:t('普通侧开','Side hinged'),butterfly:t('蝶翼上掀','Butterfly')};
    const origins={auto:t('自动识别','Detected'),forced:t('指定方式','Selected style'),
      manual:t('手动坐标','Manual pins'),fallback:t('按尺寸估算','Estimated')};
    const helpers={
      test:t('点击车门或拖动门板试开。选「自定义」可拖动改方向或沿门缝画轴。','Click or drag the door to preview. Choose Custom to steer the door or trace a hinge.'),
      trace:t('沿门缝划线或依次点两处。想向上开，可从门的前缘斜划到车顶。','Draw along the seam or tap twice. For upward motion, draw from the front edge towards the roof.'),
      aim:t('拖动打开的门板，松手保存方向。往上拖，门就会抬高。','Drag the open panel upwards for more lift. Release to save the direction.')};
    const button=(id,label,icon)=>'<button type="button" id="nv-door-'+id+'">'+V.ui.icon(icon,15)+label+'</button>';
    el('door-tools').innerHTML='<div class="oa-door-caption">'+t('开门方向','Opening direction')+'</div>'+
      '<div class="oa-door-direction">'+button('side',t('向外开','Outwards'),'arrow-right')+
      button('up',t('向上开','Upwards'),'arrow-right')+button('custom',t('自定义','Custom'),'sliders-horizontal')+'</div>'+
      '<div class="nv-door-actions" id="nv-door-methods" hidden>'+
      button('aim',t('拖门定方向','Drag to aim'),'mouse-pointer-2')+
      button('trace',t('沿缝划线','Trace seam'),'pencil')+'</div>'+
      '<p id="nv-door-hint" role="status">'+helpers.test+'</p>'+
      '<div id="nv-door-live" hidden><label>'+t('试开预览','Preview')+
      ' <output id="nv-door-degrees"></output><input type="range" id="nv-door-angle" min="0" max="72" step="1" value="0"></label>'+
      '<div class="nv-door-actions">'+button('preview',t('打开车门','Open door'),'move-3d')+
      button('play',t('慢放一次','Slow replay'),'rotate-ccw')+'</div>'+
      '<div id="nv-door-info" role="status"></div>'+
      '<small>'+t('滑杆只控制预览。成品绕一根轴旋转。','The slider only previews motion around a single hinge.')+'</small></div>'+
      '<div class="nv-door-actions">'+button('mirror',t('镜像到对侧','Mirror to other side'),'arrow-left-right')+
      button('reset',t('恢复本侧','Reset side'),'rotate-ccw')+'</div>';
    const side=()=>el('doorSide').value;
    const range=el('door-angle'),info=el('door-info'),hint=el('door-hint');
    el('door-custom').setAttribute('aria-controls','nv-door-methods');
    const fmt=p=>p.map(x=>Number(x.toFixed(5))).join(', ');
    let current,coords,settings,box,first,mode='test',playFrame=0;
    const play=el('door-play');
    function stopPlay(){
      if(!playFrame)return;
      cancelAnimationFrame(playFrame);playFrame=0;
      play.lastChild.textContent=t('慢放一次','Slow replay');
    }
    function setMode(value){
      stopPlay();mode=value;first=null;
      el('door-methods').hidden=mode==='test';
      el('door-custom').setAttribute('aria-expanded',String(mode!=='test'));
      for(const key of ['aim','trace'])el('door-'+key).setAttribute('aria-pressed',String(mode===key));
      message(helpers[mode]);
    }
    function message(text,warn=false){
      hint.textContent=text;hint.classList.toggle('oa-door-warning',warn);
    }
    const description=(fit,swing)=>[origins[fit.source],types[fit.type],
      swing?.roofLiftMm!=null?t('门顶上抬 ','Roof lift ')+swing.roofLiftMm+' mm':''].filter(Boolean).join(' · ');
    function clear(){
      if(current)viewer?.pose([],null,null,0);
      current=null;setMode('test');range.value='0';el('door-live').hidden=true;
      for(const k of keys)for(const key of ['A','B'])el(k+key).placeholder='x, y, z';
    }
    function outside(key){
      return labels[key]+t('的两个轴点都要落在这一侧的车身上。请在高亮车门旁重新取点。',' needs both pins on its side of the car. Pick again near the highlighted door.');
    }
    // A seam at the roof centre can lie just across the centre plane due
    // to picking depth. Keep a small inset, never flip a far-side gesture.
    function surface(p,key=side()){
      const sign=key==='leftDoor'?-1:1;
      if(p[0]*sign<-.025||p.some((n,i)=>n<box[i]-.08||n>box[i+3]+.08||Math.abs(n)>4))
        throw Error(outside(key));
      return [sign*Math.max(.005,sign*p[0]),p[1],p[2]];
    }
    function problem(e){
      const text=String(e.message||e);
      return /door_[dp]side_f/.test(text)?outside(side()):V.i18n.text(text);
    }
    function save(key,a,b,open=mode!=='test'||key!==side()){
      if(locked())return;
      const prev=side();
      // Inspect both endpoints together before writing either one to the recipe.
      try{
        const distance=Math.hypot(...a.map((v,i)=>v-b[i]));
        if(distance<.011||distance>=4)
          throw Error(t('请沿同一条门缝选两个分开的点。','Choose two separate points along one door seam.'));
        const next=read(key,{a:fmt(a).split(', ').map(Number),b:fmt(b).split(', ').map(Number)});
        el(key+'A').value=fmt(a);el(key+'B').value=fmt(b);change();
        el('doorSide').value=key;current={...next,key};
        setMode('test');range.value=open?range.max:'0';draw(null,prev!==key);
      }catch(e){
        if(current)draw();
        message(problem(e),true);
      }
    }
    function fail(e){
      clear();release();message(problem(e),true);
    }
    function pin(which,q){
      if(locked()||!current)return false;
      try{
        const next={a:current.a,b:current.b,[which]:surface(coords.convert(q))};
        save(side(),next.a,next.b);
      }catch(e){draw();message(problem(e),true)}
      return false;
    }
    function swing(){
      const {ids,axis,pivot,radians}=current;
      const deg=Number(range.value);
      const signed=deg===Number(range.max)?radians:Math.sign(radians)*deg*Math.PI/180;
      if(!viewer.pose(ids,pivot,axis,signed)&&deg)throw Error(t('此车门没有可预览的网格','No visible mesh for this door'));
      el('door-degrees').textContent=deg+'°';
      el('door-preview').lastChild.textContent=deg?t('关闭车门','Close door'):t('打开车门','Open door');
      el('viewname').textContent=labels[side()]+' · '+deg+'°';
    }
    function draw(active,focus=false){
      const key=side(),{ids,a,b}=current;
      const tracing=mode==='trace';
      const hinge=tracing?null:{a:coords.local(a),b:coords.local(b),active,editable:mode==='test',
        onChange:pin,onSelect:which=>draw(which)};
      const directPin=active?null:tracing?{capture:true,surface:true,line:true,locked,
        onTap(q){
          try{
            const p=surface(coords.convert(q));
            if(first)return save(key,coords.convert(first),p);
            first=coords.local(p);draw();
          }catch(e){message(problem(e),true)}
        },
        onDrop(q,ctx){
          try{save(key,surface(coords.convert(first||ctx.origin)),surface(coords.convert(q)))}
          catch(e){message(problem(e),true)}
        },
        onCancel(){message(t('将线尾放回车身表面，再松开。','Release the end of the line on the car.'),true)}}
        :V.ui.doorDrag?.({viewer,fit:current,mode,range,coords,locked,box,swing(){stopPlay();swing()},
          adjust:(a,b)=>save(key,a,b),restore:()=>draw()});
      const doorView=key==='leftDoor'?1:-1;
      viewer.assist({front:settings.front,doorView,sideHinge:current.type==='side',hinge,directPin,ids,
        markers:first?[{point:first,label:t('轴点 A','Pin A')}]:[],
        pickPoint:active?(_,q)=>{try{pin(active,q)}catch(e){toast(e.message,true)}}:()=>{}});
      if(focus)viewer.focusParts(ids,'side');
      play.disabled=mode!=='test'||!!active;
      swing();
      message(first?t('再点一下，确定门轴另一端。','Tap again to set the other end.'):
        active?t('点击车身放置轴点 ','Pick a surface for pin ')+active.toUpperCase():helpers[mode]);
      info.textContent=(current.source==='manual'?t('自定义门轴','Custom hinge')+
        (current.swing?.liftMm>5?t(' · 上抬 ',' · Lift ')+Math.round(current.swing.liftMm/10)+' cm':''):description(current,current.swing))+
        ' · '+ids.length+t(' 个随动件',' moving parts');
      if(current.swing?.outwardMm< -5)
        info.textContent+='\n'+t('车门向内打开，请沿另一条门缝划线。','The door swings inward. Draw along a different seam.');
      else if(current.swing?.roofLiftMm<0||current.swing?.roofClearanceMm< -5)
        info.textContent+='\n'+t('门顶可能下沉或向内穿入，请调整轴点。','The upper panel may dip or swing inward. Adjust the pins.');
      el('door-live').hidden=false;
      el(key+'A').placeholder=fmt(a);el(key+'B').placeholder=fmt(b);
    }
    function read(sideKey=side(),candidate,style){
      const src=source(),model=src.model;settings=src.settings;
      coords=V.native3engine.coordinates(model.bounds,settings.front,settings.scale);
      const size=coords.convert(model.bounds.slice(3)).map(Math.abs);
      box=size.map(x=>-x).concat(size);
      const hinges={};
      for(const key of keys){
        if(key===sideKey&&style)continue;
        const {a,b}=key===sideKey&&candidate?candidate:{a:coordinates(key+'A'),b:coordinates(key+'B')};
        if(!!a!==!!b)throw Error(t('每根转轴需要 A、B 两点。','Each hinge needs points A and B.'));
        if(a){
          for(const p of [a,b]){
            if(p[0]*(key==='leftDoor'?-1:1)<=0)throw Error(outside(key));
            surface(p,key);
          }
          hinges[key]={a,b};
        }
      }
      const fit=V.native3engine.inspectDoors(model,{...settings,doorMode:style||settings.doorMode,hinges})[sideKey];
      if(!fit.ids.length)throw Error(labels[sideKey]+t('没有绑定门板。请到「分件」选中门板，再指定跟随哪扇门。',' has no panel. Select the panel in Parts and choose which door it follows.'));
      return fit;
    }
    function preview(degrees,next='test',focus=false){
      if(locked()||!viewer)return;
      try{
        start();
        // Reuse a checked fit while only changing the interaction. Geometry,
        // grouping or manual coordinate changes clear the fit.
        if(!current||focus||current.key!==side())current={...read(),key:side()};
        setMode(next);
        range.max=String(Math.round(Math.abs(current.radians)*180/Math.PI));
        range.value=String(degrees??Number(range.max));draw(null,focus);
      }catch(e){fail(e)}
    }
    // The engine style field is shared by both doors. Copy only the selected
    // fit into the existing pin fields so the opposite side stays untouched.
    function direction(style){
      if(locked()||!viewer)return;
      try{
        start();stopPlay();
        const fit=read(side(),null,style);
        if(fit.type!==style){
          preview(undefined,'aim');
          if(current)message(t('未找到合适的上掀轴。请向上拖门板，或沿门缝划线。','No suitable upward hinge found. Drag the door up or trace a seam.'),true);
          return;
        }
        save(side(),fit.a,fit.b,true);
      }catch(e){message(problem(e),true)}
    }
    for(const k of ['preview','side','up','custom','mirror','trace','aim'])el('door-'+k).disabled=!viewer;
    el('door-side').onclick=()=>direction('side');
    el('door-up').onclick=()=>direction('butterfly');
    el('door-custom').onclick=()=>mode==='test'?preview(undefined,'aim'):preview(0);
    el('door-preview').onclick=()=>preview(+range.value?0:undefined);
    play.onclick=()=>{
      if(playFrame)return stopPlay();
      if(locked()||!current)return;
      const begin=performance.now();
      play.lastChild.textContent=t('暂停','Pause');
      function step(now){
        if(V.ui.foreground?.active===false||!current||locked()||viewer.busyEditing)return stopPlay();
        const time=(now-begin)/1080,f=Math.max(0,Math.min(1,time,2.28-time));
        range.value=String(Math.round(f*f*(3-2*f)*Number(range.max)));
        swing();
        if(time>=2.28)stopPlay();else playFrame=requestAnimationFrame(step);
      }
      playFrame=requestAnimationFrame(step);
    };
    el('door-trace').onclick=()=>preview(0,'trace');
    el('door-aim').onclick=()=>preview(undefined,'aim');
    range.oninput=()=>{if(!locked()&&current)try{setMode('test');draw()}catch(e){fail(e)}};
    el('doorSide').onchange=()=>preview(Number(range.value),'test',true);
    el('door-reset').onclick=()=>{
      for(const k of ['A','B'])el(side()+k).value='';
      clear();change();preview(0);
    };
    el('door-mirror').onclick=()=>{
      if(locked())return;
      try{
        const fit=read(),other=keys.find(k=>k!==side());
        const mirror=([x,y,z])=>[-x,y,z];
        save(other,mirror(fit.a),mirror(fit.b));
      }catch(e){fail(e)}
    };
    function report(s){
      if(!s.doorFit)return '';
      const detail=s.layers.hi,rows=keys.map(key=>{
        const fit=s.doorFit[key],swing=detail.doorSwing?.[key];
        const extras=detail.doorExtras?.[0]?.filter(x=>x.door===fit.joint).length;
        return '<li>'+labels[key]+' · '+esc(description(fit,swing))+
          (extras?' · '+extras+t(' 个附属件',' attached parts'):'')+'</li>';
      });
      return '<details id="nv-door-report"><summary>'+t('前门开合检查','Front door checks')+'</summary><ul>'+
        rows.join('')+'</ul><p>'+t('上抬量按全开时门顶内侧后缘计算。实际间隙需试车确认。',
          'Lift is measured at the rear inner roof edge at full opening. Check clearance in game.')+'</p></details>';
    }
    return {clear,report,preview,start};
  };
})();
