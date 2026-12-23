// Independent vehicle accessories use metres in vehicle space. The fitting
// panel translates to millimetres only when editing an individual component.
(()=>{
  'use strict';
  const V=globalThis.VW;
  const t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
  const labels=()=>({
    headlight_l:t('左近光','Left low beam'),headlight_r:t('右近光','Right low beam'),
    headlight_hi_l:t('左远光','Left high beam'),headlight_hi_r:t('右远光','Right high beam'),
    taillight_l:t('左尾灯','Left tail light'),taillight_r:t('右尾灯','Right tail light'),
    brakelight_l:t('左刹车灯','Left brake light'),brakelight_r:t('右刹车灯','Right brake light'),
    reversinglight_l:t('左倒车灯','Left reverse light'),reversinglight_r:t('右倒车灯','Right reverse light'),
    indicator_lf:t('左前转向灯','Left front indicator'),indicator_rf:t('右前转向灯','Right front indicator'),
    indicator_lr:t('左后转向灯','Left rear indicator'),indicator_rr:t('右后转向灯','Right rear indicator')
  });
  const vector=p=>Array.isArray(p)&&p.length===3&&p.every(x=>Number.isFinite(x)&&Math.abs(x)<=4);
  const record=p=>p&&typeof p==='object'&&!Array.isArray(p);
  const angle=v=>v===undefined||Number.isFinite(v)&&Math.abs(v)<=75;
  const parents=side=>['auto','chassis',...(side==='front'?['bumper_f','bonnet']:['bumper_r','boot'])];
  const copy=value=>JSON.parse(JSON.stringify(value));
  const pos=p=>p.position??p;
  const lampStyles=['surface','dots'];
  const rearLampModes=['combined','separate'];
  function checkSettings(data,max){
    const {outlets,lamps,plates,beamAim,lampAreas,lampSources}=data;
    if(data.lampStyle!==undefined&&!lampStyles.includes(data.lampStyle))
      throw Error(t('灯光样式无效。','Invalid light style.'));
    if(data.rearLampMode!==undefined&&!rearLampModes.includes(data.rearLampMode))
      throw Error(t('尾灯模式无效。','Invalid tail light mode.'));
    if(lampAreas!==undefined&&(!record(lampAreas)||Object.keys(lampAreas).some(k=>
      !Object.hasOwn(labels(),k)||Object.hasOwn(lamps??{},k))))
      throw Error(t('灯光选区无效，请在当前模型上重新圈选。','Invalid light area. Redraw it on the current model.'));
    if(beamAim!==undefined&&(!record(beamAim)||!Object.keys(beamAim).every(k=>k==='pitch'||k==='yaw')||
      !Object.values(beamAim).every(x=>Number.isFinite(x)&&Math.abs(x)<=20)))
      throw Error(t('前灯出光点或角度无效。','Invalid headlight position or angle.'));
    if(outlets!==undefined&&(!Array.isArray(outlets)||outlets.length>max||
      !outlets.every(p=>record(p)&&vector(p.position)&&
        (p.direction===undefined||vector(p.direction)&&Math.hypot(...p.direction)>1e-6))))
      throw Error(t('排气数量、位置或方向无效。','Invalid exhaust count, position or direction.'));
    if([lamps,lampSources].some(table=>table!==undefined&&(!record(table)||Object.entries(table).some(([k,v])=>
      !Object.hasOwn(labels(),k)||!Array.isArray(v)||v.length>2048||!v.every(vector))))||
      Object.keys(labels()).reduce((n,k)=>n+(lampSources?.[k]?.length??lamps?.[k]?.length??1),0)>16384)
      throw Error(t('灯光设置无效，请核对灯位和坐标。','Check the light functions and coordinates.'));
    if(plates!==undefined&&(!record(plates)||Object.entries(plates).some(([k,p])=>
      !['front','rear'].includes(k)||!record(p)||!['game','source','off'].includes(p.mode)||
      p.position!==undefined&&!vector(p.position)||!angle(p.tilt)||!angle(p.yaw)||
      p.parent!==undefined&&!parents(k).includes(p.parent))))
      throw Error(t('车牌设置无效，请检查前后牌的位置、角度和跟随对象。','Check plate positions, angles and parents.'));
  }
  function fittings(root,ctx){
    const engine=V.native3engine,{esc,toast}=V.ui,lights=labels(),max=engine.maxOutlets;
    const source=t('沿用模型','Source plate'),game=t('游戏车牌','Game plate'),off=t('不安装','Off');
    const captions={lamps:t('灯光','Lights'),outlets:t('排气','Exhaust'),plates:t('车牌','Plates')};
    const fields={x:t('X 左右','X right'),y:t('Y 前后','Y forward'),z:t('Z 高度','Z up')};
    const ends={rear:t('后牌','Rear'),front:t('前牌','Front')};
    const follows={auto:t('自动跟随','Automatic'),chassis:t('固定车身','Body'),bonnet:t('前盖','Front lid'),
      boot:t('后盖','Rear lid'),bumper_f:t('前保险杠','Front bumper'),bumper_r:t('后保险杠','Rear bumper')};
    const $=k=>root.querySelector('#nv-fit-'+k);
    const opts=obj=>Object.entries(obj).map(([k,v])=>'<option value="'+esc(k)+'">'+esc(v)+'</option>').join('');
    const btn=(k,label)=>'<button type="button" id="nv-fit-'+k+'">'+label+'</button>';
    const select=(k,label,choices={})=>'<label>'+label+'<select id="nv-fit-'+k+'">'+opts(choices)+'</select></label>';
    const number=(k,label,min,max,step=1)=>'<label>'+label+'<input type="number" id="nv-fit-'+k+
      '" min="'+min+'" max="'+max+'" step="'+step+'"></label>';
    const div=(k,...content)=>'<div id="nv-fit-'+k+'">'+content.join('')+'</div>';
    const styleButton=(style,label)=>btn('style-'+style,
      '<svg viewBox="0 0 26 12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true">'+
      '<path d="M3 3Q10 8 23 8"'+(style==='dots'?' pathLength="20" stroke-dasharray=".01 4.99"':'')+'/></svg>'+label);
    const icons={
      outlets:'<circle cx="7" cy="12" r="4.5"/><circle cx="17" cy="12" r="4.5"/>',
      lamps:'<path d="M10 5c8 0 11 4 11 7s-3 7-11 7Q6 12 10 5ZM2 8h4M1 12h4m-3 4h4"/>',
      plates:'<rect x="2" y="5.5" width="20" height="13" rx="2"/><path d="M6 10h2m2 0h8M6 14h12"/>'
    };
    root.innerHTML='<h3>'+t('安装位置','Vehicle fittings')+'</h3>'+
      div('tabs',...Object.entries(captions).map(([k,s])=>btn(k,
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">'+icons[k]+'</svg>'+s)))+
      '<section id="nv-fit-body" hidden>'+
      '<div id="nv-fit-lampStyle" class="oa-fit-choices" role="group" aria-labelledby="nv-fit-styleLabel">'+
      '<div class="oa-fit-heading" id="nv-fit-styleLabel">'+t('全车灯效','Light style for all lights')+'</div>'+
      styleButton('surface',t('连续灯面','Continuous'))+styleButton('dots',t('点阵灯','Dot matrix'))+'</div>'+
      '<div id="nv-fit-rearLampMode" class="oa-fit-choices" role="group" aria-labelledby="nv-fit-rearLabel" aria-describedby="nv-fit-rearHint">'+
      '<div class="oa-fit-heading" id="nv-fit-rearLabel">'+t('尾灯和刹车灯','Tail and brake lights')+'</div>'+
      btn('rear-combined',t('整条增亮','Brighten full strip'))+btn('rear-separate',t('分开点亮','Separate'))+
      '<p id="nv-fit-rearHint"></p></div>'+
      div('lampFunction',select('lamp',t('灯光功能','Light function'),lights))+
      div('areaTools',btn('area',t('圈选填充','Draw area')),number('spacing',t('灯点间距 (mm)','Spacing (mm)'),8,80))+
      div('drawing',btn('undoArea',t('撤销一点','Undo point')),btn('applyArea',t('填充','Fill')),btn('cancelArea',t('取消','Cancel')))+
      '<p id="nv-fit-guide">'+t('先转到灯面并放大，再拖框或点选轮廓。按回车填充，Esc 取消。','Zoom into the lens first. Drag a box or trace its edges. Enter fills and Esc cancels.')+'</p>'+
      div('areaHistory',btn('popArea',t('移除最后一块','Remove last area')))+
      div('sourceTools',btn('sources',t('编辑光源','Edit light sources')),btn('undoSource',t('撤销','Undo')))+
      div('plateRows',select('side',t('牌位','Position'),ends),select('mode',t('车牌类型','Plate type'),{source,game,off}))+
      div('pipeRows',number('count',t('排气孔数量','Outlet count'),0,max),select('index',t('当前排气口','Selected outlet')))+
      div('lampRows',select('point',t('当前灯点','Selected point')))+
      div('status','<span role="status" id="nv-fit-info"></span>',btn('auto',t('恢复自动','Reset to auto')))+
      div('actions',btn('add',t('＋ 添加','＋ Add')),btn('remove',t('删除当前','Remove')),btn('mirror',t('镜像添加','Mirror')))+
      div('placement',div('tools',btn('pick',t('在车上点选','Pick on model')),btn('focus',t('查看车尾','Rear view'))),
        '<p>'+t('位置单位为毫米，正值分别向右、向前、向上。','Millimetres from centre. Positive is right, forward and up.')+'</p>',
        div('xyz',...Object.entries(fields).map(([k,v])=>number(k,v,-4000,4000,'any'))),
        div('angles',number('yaw',t('左右角 (°)','Yaw (°)'),-180,180,'any'),number('pitch',t('上下角 (°)','Pitch (°)'),-90,90,'any')),
        div('beam',number('beamYaw',t('外偏角 (°)','Spread (°)'),-20,20,'any'),number('beamPitch',t('俯仰角 (°)','Pitch (°)'),-20,20,'any')),
        div('mount',number('turn',t('偏转 (°)','Yaw (°)'),-75,75,'any'),number('tilt',t('倾斜 (°)','Tilt (°)'),-75,75,'any'),
          select('parent',t('跟随对象','Attach to'))))+
      '<p id="nv-fit-note"></p></section>';
    let tab='',manual={},auto,coords,selected=0,picking=false,cacheKey,cacheModel;
    let placement,blocked=[],checkTimer,fitError='',fills={},drawing,starterOutlets,previewCache,visibleSurface;
    const pipe=()=>tab==='outlets',plate=()=>tab==='plates',light=()=>tab==='lamps';
    const key=()=>$(plate()?'side':'lamp').value;
    const exact=()=>light()&&Object.hasOwn(manual.lampSources??{},key());
    const fill=()=>light()&&!exact()?fills[key()]:null;
    const history=new Map();
    let editingAxis=null;
    const lampStyle=()=>manual.lampStyle??'surface';
    const rearLampMode=()=>manual.rearLampMode??'combined';
    // Reuse the engine's fitted coverage for both the status and the model.
    // Aiming the beam updates rays, not the underlying light geometry.
    function lampPreview(){
      if(!light()||!entries().length||!dirty()&&auto.lamps.sources[key()]==='estimated')return;
      if(exact()){
        const points=entries();
        if(previewCache?.exact!==points)previewCache={exact:points,result:{points,emitters:points}};
        return previewCache.result;
      }
      const name=key(),points=manual.lamps?.[name],area=fill(),style=lampStyle();
      if(previewCache?.name!==name||previewCache.points!==points||previewCache.area!==area||previewCache.style!==style){
        const result=auto.lampPreview(name,manual.lamps,area,style);
        previewCache={name,points,area,style,result};
      }
      return previewCache.result;
    }
    const strip=()=>lampPreview()?.strip;
    function showSurface(result){
      if(visibleSurface===result)return;
      visibleSurface=result;
      ctx.viewer()?.surface?.fill(result?.positions,coords.local,result?.points);
    }
    const count=(data,areas)=>Object.keys(lights).reduce((n,k)=>n+
      (data.lampSources?.[k]?.length??areas[k]?.points.length??data.lamps?.[k]?.length??1),0);
    function compileAreas(data,model,transform,live=true){
      if(!data.lampAreas)return {};
      // During a project restore the full recipe is checked before replacing
      // the current model. Filter deleted geometry only for the live preview.
      const areas=live&&ctx.activeAreas?ctx.activeAreas(data.lampAreas):data.lampAreas;
      const result=engine.lampAreas.build(model,transform,areas,Object.keys(lights),data.lampStyle);
      if(count(data,result)>16384)throw Error(t('全车灯点超过 16384 个','More than 16,384 light points.'));
      return result;
    }
    function forgetArea(name){
      if(!manual.lampAreas)return;
      delete fills[name];delete manual.lampAreas[name];
      if(!Object.keys(manual.lampAreas).length)delete manual.lampAreas;
    }
    function setArea(patches){
      const name=key(),spacing=$('spacing').valueAsNumber;
      const lampAreas={...manual.lampAreas,[name]:{spacing,patches}};
      const next=compileAreas({...manual,lampAreas},cacheModel,coords);
      save(undefined);
      fills=next;manual.lampAreas=lampAreas;selected=0;render();
    }
    function stopDraw(){
      drawing?.dispose();drawing=null;
    }
    const entries=()=>{
      if(pipe())return manual.outlets??auto.outlets.items;
      if(light())return manual.lampSources?.[key()]??fill()?.points??manual.lamps?.[key()]??auto.lamps.points[key()]??[];
      const side=key(),base=placement?.slots[side]??auto.plates[side],setting=manual.plates?.[side]??{};
      return [{...base,...setting,parent:setting.parent??'auto'}];
    };
    const dirty=()=>pipe()?!!manual.outlets:exact()||!!fill()||Object.hasOwn(manual[tab]??{},key());
    const front=()=>plate()?key()==='front':light()&&/^(?:headlight|indicator_[lr]f)/.test(key());
    const headlight=()=>light()&&key().startsWith('headlight');
    const oasis=()=>root.classList.contains('oa-fittings');
    const quickRefresh=()=>{if(oasis())root.dispatchEvent(new Event('nv-fit-refresh'))};
    const full=()=>pipe()?entries().length>=max:light()&&(entries().length>=2048||
      count(manual,fills)>=16384);
    const active=()=>!$('body').hidden&&!!tab&&!!auto;
    const angles=d=>[Math.atan2(d[0],-d[1]),Math.atan2(d[2],Math.hypot(d[0],d[1]))].map(x=>x*180/Math.PI);
    const round=v=>String(+(v.toFixed(2)));
    function load(){
      const {model,settings}=ctx.source(),id=JSON.stringify(settings);
      if(cacheModel!==model||cacheKey!==id||!auto){
        const next=engine.inspectFixtures(model,settings);
        coords=engine.coordinates(model.bounds,settings.front,settings.scale);
        fills=compileAreas(manual,model,coords);
        auto=next;cacheKey=id;cacheModel=model;placement=null;starterOutlets=null;previewCache=null;
      }
    }
    function checkPaths(){
      clearTimeout(checkTimer);
      fitError='';
      const items=manual.outlets??auto.outlets.items;
      try{
        placement=auto.fitPlates(manual.plates,items);
        blocked=items.map(placement.blocked);
      }catch(e){
        placement=null;blocked=[];fitError=V.i18n?.text?.(e.message)??e.message;
      }
    }
    function refreshPaths(){
      clearTimeout(checkTimer);
      checkTimer=setTimeout(()=>{
        if(!active()||ctx.locked())return;
        checkPaths();
        if(plate()&&!manual.plates?.[key()]?.position){
          const p=entries()[0].position;
          ['x','y','z'].forEach((k,i)=>$(k).value=round(p[i]*1000));
        }
        status();preview();
      },150);
    }
    function clear(){
      clearTimeout(checkTimer);
      stopDraw();
      if(!tab)return;
      if(light())ctx.viewer()?.surface?.fill(null);
      visibleSurface=undefined;
      previewCache=null;delete root.dataset.lampMode;delete root.dataset.lampStyle;
      picking=false;tab='';$('body').hidden=true;
      for(const input of root.querySelectorAll('input'))input.disabled=true;
      for(const k in captions)$(k).setAttribute('aria-pressed','false');
      if(oasis())ctx.viewer()?.assist(null);
    }
    function close(){
      if(!tab)return;
      clear();ctx.release();
    }
    function clearSources(name){
      history.delete(name);
      if(!manual.lampSources)return;
      delete manual.lampSources[name];
      if(!Object.keys(manual.lampSources).length)delete manual.lampSources;
    }
    function save(value){
      if(pipe()){
        if(value===undefined)delete manual.outlets;
        else manual.outlets=value.map(p=>({position:p.position,direction:p.direction??[0,-1,0]}));
      }else if(exact()){
        // Point edits are immutable. Keep a short undo list for each light.
        const list=history.get(key())??[],previous=entries();
        if(!editingAxis||list.at(-1)?.axis!==editingAxis)
          list.push({points:previous,index:Math.max(0,Math.min(selected,previous.length-1)),axis:editingAxis});
        if(list.length>24)list.shift();
        history.set(key(),list);
        manual.lampSources[key()]=value;
      }else{
        const group=manual[tab]??={};
        if(value===undefined)delete group[key()];else group[key()]=value;
        if(!Object.keys(group).length)delete manual[tab];
      }
      ctx.change();
    }
    function edit(position,patch={}){
      const list=entries().slice(),p=list[selected];
      if(plate())save({...manual.plates?.[key()],mode:'game',...(position?{position}:{}),...patch});
      else{
        list[selected]=pipe()?{...p,position:position??p.position,...patch,blocked:false,source:'manual'}:position;
        save(list);
      }
    }
    function add(mirror=false){
      const list=entries().slice(),current=list[selected];
      if(full())return;
      const b=auto.bounds,d=[...(current?.direction??[0,-1,0])];
      const p=current?pos(current).slice():pipe()?[0,b[1],b[2]+.24*(b[5]-b[2])]:
        (auto.lamps.points[key()]?.[0]?.slice()??[0,front()?b[4]:b[1],0]);
      if(mirror){p[0]*=-1;d[0]*=-1}
      else if(current)p[0]=Math.max(-4,Math.min(4,p[0]+(p[0]>.85*b[3]?-1:1)*(pipe()? .09 : .025)));
      if(list.some(x=>Math.hypot(...pos(x).map((v,i)=>v-p[i]))<.0001)){
        if(mirror){toast(t('镜像位置已有排气口。','The mirrored position already has an outlet.'),true);return}
        for(let i=1;i<=list.length;i++){
          p[0]=Math.max(-4,Math.min(4,pos(current)[0]+(pos(current)[0]>0?-1:1)*i*(pipe()? .08 : .015)));
          if(!list.some(x=>Math.abs(pos(x)[0]-p[0])<.0001))break;
        }
      }
      selected=list.length;list.push(pipe()?{position:p,direction:d}:p);save(list);
    }
    function mirrorLights(){
      const other=key().replace(/_([lr])([fr]?)$/,(_,side,end)=>'_'+(side==='l'?'r':'l')+end);
      if(!Object.hasOwn(lights,other)||fill()||!entries().length)return;
      if(!exact()&&(manual.lampAreas?.[other]||manual.lampSources?.[other])){
        toast(t('另一侧已有灯面或手动光源。请先在另一侧恢复原布局或恢复自动。','The opposite light already has an area or custom sources. Restore its layout or reset it to automatic first.'),true);
        return;
      }
      const items=entries().map(([x,y,z])=>[-x,y,z]);
      const group=exact()?'lampSources':'lamps';
      const next={...manual,[group]:{...manual[group],[other]:items}};
      try{
        checkSettings(next,max);
        if(count(next,fills)>16384)throw Error(t('全车灯点超过 16384 个','More than 16,384 light points.'));
      }catch(error){toast(error.message,true);return}
      if(exact()){
        if(manual.lampSources[other])history.set(other,[{points:manual.lampSources[other],index:0}]);
        else history.delete(other);
      }
      manual=next;ctx.change();$('lamp').value=other;selected=0;
    }
    function preview(){
      if(!active())return;
      const list=entries(),current=list[selected],viewer=ctx.viewer(),markers=[],paths=[];
      const show=current&&(!plate()||current.mode==='game');
      const label=pipe()?t('排气口','Outlet'):plate()?ends[key()]:lights[key()];
      const title=label+(plate()||!show||fill()?'':' '+(selected+1));
      $('pick').setAttribute('aria-pressed',String(picking));
      $('pick').textContent=picking?t('取消点选','Cancel pick'):t('在车上点选','Pick on model');
      $('pick').disabled=$('focus').disabled=!viewer;
      ctx.label((picking?t('点击模型表面 · ','Pick surface · '):'')+title);
      if(!viewer)return;
      let nativePlate;
      const coverage=lampPreview();
      if(show){
        if(plate())nativePlate={world:engine.plateFrame(key(),current),space:engine.plateSize,local:coords.local};
        const visible=fill()?[]:light()&&list.length>4?[selected]:
          [selected,...list.map((_,i)=>i).filter(i=>i!==selected)].slice(0,16);
        for(const i of visible){
          const entry=list[i],p=pos(entry),point=coords.local(p);
          markers.push({point,label:label+(plate()?'':' '+(i+1)),short:plate()?label:String(i+1),selected:i===selected});
          if(pipe()){
            const direction=entry.direction??[0,-1,0],len=Math.hypot(...direction);
            paths.push([point,coords.local(p.map((v,j)=>v+direction[j]*(i===selected? .32 : .16)/len)),!!blocked[i]]);
          }
        }
        if(headlight()){
          const mid=[0,1,2].map(k=>list.reduce((s,v)=>s+v[k],0)/list.length);
          const d=engine.beamDirection(manual.beamAim,key().slice(-1));
          paths.push([coords.local(mid),coords.local(mid.map((v,j)=>v+.85*d[j]))]);
        }
      }
      function mountPosition(hit){
        const p=coords.convert(hit);
        if(exact()){
          // Lift picked sources just above the visible surface. Typed values
          // and restored/mirrored coordinates are always used verbatim.
          const view=viewer.surface?.direction?.();
          if(view){
            const origin=coords.convert([0,0,0]),d=coords.convert(view).map((v,i)=>v-origin[i]);
            const len=Math.hypot(...d);
            if(len>0)for(let i=0;i<3;i++)p[i]+=.0025*d[i]/len;
          }
        }
        if(plate()){
          const normal=engine.plateFrame(key(),current).slice(4,7);
          normal.forEach((v,k)=>p[k]+=.008*v);
        }
        return p;
      }
      function place(hit){
        if(!active()||drawing||ctx.locked())return;
        const p=mountPosition(hit);
        if(plate()&&p[1]*(front()?1:-1)<=0){
          toast(t('请在对应的车头或车尾选点。','Pick the matching end of the vehicle.'),true);preview();return;
        }
        if(!vector(p)){toast(t('请在车身中心四米以内选点。','Choose a point within 4 m of centre.'),true);preview();return}
        edit(p);render();
      }
      // Use the same surface hit as click placement. The live arrow follows
      // the pointer, but the fitted geometry is committed only on release.
      const directPin=oasis()&&show&&!fill()&&!picking?{
        point:coords.local(pos(current)),label:title,surface:true,onDrop:place,
        locked:()=>ctx.locked()||!!drawing,
        onTap(){if(active())$('pick').click()},
        onMove(hit){
          if(coverage)showSurface();
          if(nativePlate){
            const world=engine.plateFrame(key(),{...current,position:mountPosition(hit)});
            viewer.previewPlate?.({...nativePlate,world});return;
          }
          if(!paths.length||ctx.locked())return;
          const [start,end]=paths[0];
          const ratio=light()?1/list.length:1;
          const shift=hit.map((v,k)=>(v-directPin.point[k])*ratio);
          const move=point=>point.map((v,k)=>v+shift[k]);
          viewer.previewRays?.([[move(start),move(end)],...paths.slice(1)]);
        },
        onCancel(){
          if(!active())return;
          if(coverage)showSurface(coverage);
          if(nativePlate)viewer.previewPlate?.(nativePlate);
          else viewer.previewRays?.(paths);
        }
      }:undefined;
      if(directPin)markers.shift();
      function selectSource(_,hit){
        if(!active()||!exact()||ctx.locked()||drawing||!list.length)return;
        const target=coords.convert(hit);
        let best=.08,index=-1;
        list.forEach((q,i)=>{
          const d=Math.hypot(...q.map((v,k)=>v-target[k]));
          if(d<best){best=d;index=i}
        });
        if(index>=0){selected=index;render()}
      }
      viewer.assist({front:ctx.front(),markers,nativePlate,exhaustPaths:paths,closeMarkers:pipe(),
        directPin,pickPoint:picking?(_,hit)=>{if(picking)place(hit)}:exact()?selectSource:undefined});
      showSurface(coverage);
    }
    function status(){
      const list=entries(),p=list[selected],origin=auto.lamps.sources?.[key()];
      $('auto').disabled=!dirty();
      $('auto').textContent=plate()?t('恢复模型','Reset plate'):t('恢复自动','Reset to auto');
      const amount=(n,zh,en)=>n+t(zh,' '+en+(n===1?'':'s'));
      $('info').textContent=plate()?(p.mode==='game'?game:p.mode==='off'?off:source):
        [dirty()?t('手动','Manual'):light()&&origin==='estimated'?t('按尺寸估算','Estimated'):
          t('自动识别','Detected'),pipe()?amount(list.length,' 个排气口','outlet'):amount(list.length,' 个灯点','point')].join(' · ');
      const precise=!oasis()||root.classList.contains('oa-fit-exact');
      if(light()){
        root.dataset.lampMode=exact()?'sources':fill()?'area':strip()?'strip':!list.length?'off':
          !dirty()&&origin==='estimated'?'estimate':'points';
        const n=lampPreview()?.emitters?.length??0;
        $('sources').setAttribute('aria-pressed',String(exact()));
        $('sources').textContent=exact()?t('恢复原布局','Restore layout'):
          t('编辑光源','Edit light sources')+(n?' · '+n:'');
        $('undoSource').hidden=!exact();
        $('undoSource').disabled=!history.get(key())?.length;
        if(exact())$('info').textContent=t('手动 · ','Manual · ')+amount(list.length,' 个光源','light source');
        if(fill())$('info').textContent=amount(manual.lampAreas[key()].patches.length,' 块','area')+' · '+
          round(fill().areaMm2/100)+' cm²'+(lampStyle()==='dots'?' · '+amount(lampPreview()?.points?.length??0,' 个灯点','point'):'');
        else if(strip())$('info').textContent=(dirty()?t('手动定位','Manual position'):t('自动识别','Detected'))+
          ' · '+amount(list.length,' 个控制点','control point');
      }else delete root.dataset.lampMode;
      const lightNote=light()&&list.length?[
        rearLampMode()==='combined'&&/^(?:tail|brake)light_[lr]$/.test(key())?
          t('预览只显示正在编辑的灯组，生成时合用同侧灯位。','The preview shows the group you are editing. The build combines both groups on this side.'):'',
        !dirty()&&origin==='estimated'?t('未找到灯面，请点选实际灯位生成发光点。','No lens found. Pick a position to create a light point.'):'',
        headlight()&&list.length?(precise?t('近远光共用角度。正值向外、向上。','Both beams share angles. Positive points outward and up.'):
          t('近远光共用角度。','Both beams share angles.')):'',
        exact()?t('「恢复原布局」会撤销这组光源编辑，恢复原选区或自动灯位。','Restore layout discards these source edits and brings back the previous area or positions.'):
        fill()?(oasis()?'':t('橙色为当前灯效，可以继续添加区域。','Orange shows this light. Add more areas as needed.')):
          strip()?t('圈选填充可替换这条灯带的轮廓。','Draw an area to replace this strip’s outline.'):
          t('圈选会替换当前功能的灯点。删完灯点可停用这项功能。','Drawing replaces this function’s points. Remove all points to turn it off.')
      ].filter(Boolean).join(' '):'';
      const note=pipe()?[
        precise&&p?.lipAdvanceMm>0?t('已沿管轴向外校正 ','Adjusted outward along the pipe by ')+round(p.lipAdvanceMm)+' mm':'',
        !list.length?(dirty()?t('已关闭排气。','Exhaust disabled.'):t('未识别到可靠管口，请添加后在车上点选。','No reliable outlet found. Add one and pick its location.')):
          precise?t('默认朝后，左右角正值向右，上下角正值向上。','Zero faces rearward. Positive angles point right and up.'):'',
        list.length>4?t('超过 4 个出口的游戏特效需要试车确认。','Check effects beyond four outlets in game.'):'',
        blocked.some(Boolean)?t('橙色箭头表示喷射路径可能被遮挡。','Orange arrows indicate a possible obstruction.'):''
      ].filter(Boolean).join(' '):light()?lightNote:
        p.mode==='game'?(precise?t('点选时向外留 8 毫米。倾斜正值使上沿靠近座舱。','Picking adds 8 mm clearance. Positive tilt leans the top toward the cabin.'):''):
        p.mode==='off'?t('隐藏识别到的模型牌，不生成游戏牌。','Hide identified source plates and omit the game plate.'):
        t('保留模型上的牌面，切换到游戏车牌后可定位。','Keep the original plate or select Game plate to place one.');
      const issue=plate()&&key()==='rear'&&p.mode==='game'&&blocked.some(Boolean)?
        t('排气路径可能被遮挡，请检查后牌和排气口。','Check the rear plate and exhaust paths for obstructions.'):'';
      $('note').textContent=[note,light()?'':fitError||issue].filter(Boolean).join(' ');
      $('note').classList.toggle('caution',!light()&&!!(fitError||issue||pipe()&&blocked.some(Boolean)));
    }
    function render(){
      editingAxis=null;
      stopDraw();picking=false;
      if(!light())checkPaths();
      const list=entries(),n=list.length;
      selected=Math.max(0,Math.min(selected,n-1));
      const current=list[selected],p=current&&pos(current);
      $('body').hidden=false;
      for(const k in captions)$(k).setAttribute('aria-pressed',String(tab===k));
      $('lampStyle').hidden=$('rearLampMode').hidden=$('lampFunction').hidden=$('areaTools').hidden=$('guide').hidden=!light();
      if(light()){
        root.dataset.lampStyle=lampStyle();
        for(const style of lampStyles)$('style-'+style).setAttribute('aria-pressed',String(lampStyle()===style));
        for(const mode of rearLampModes)$('rear-'+mode).setAttribute('aria-pressed',String(rearLampMode()===mode));
        $('rearHint').textContent=rearLampMode()==='combined'?
          t('开灯后同侧两区一起亮，刹车时整条增亮。转向灯和倒车灯独立，已停用的灯保持关闭。',
            'Both areas on each side light up together and brighten under braking. Indicators and reverse lights stay independent. Disabled lights stay off.'):
          t('尾灯和刹车灯按各自的选区点亮。切换模式会保留两组灯位。',
            'Tail and brake lights use their own areas. Switching modes keeps both selections.');
      }else delete root.dataset.lampStyle;
      $('drawing').hidden=true;$('status').hidden=oasis()&&!light();
      $('areaHistory').hidden=!fill();
      $('sourceTools').hidden=!light();
      $('areaTools').hidden=!light()||exact();
      $('guide').hidden=!light()||exact();
      $('auto').hidden=exact();
      $('add').textContent=exact()?t('＋ 添加光源','＋ Add source'):t('＋ 添加','＋ Add');
      $('remove').textContent=exact()?t('删除光源','Remove'):t('删除当前','Remove');
      $('area').disabled=!ctx.viewer()?.surface||!V.ui.drawLampArea;
      $('area').textContent=fill()?t('追加区域','Add area'):t('圈选填充','Draw area');
      $('spacing').value=manual.lampAreas?.[key()]?.spacing??28;
      $('lampRows').hidden=!light()||!!fill();
      $('xyz').hidden=$('pick').hidden=$('placement').querySelector('p').hidden=!!fill();
      $('plateRows').hidden=$('mount').hidden=!plate();
      $('pipeRows').hidden=$('angles').hidden=!pipe();
      $('mirror').hidden=!pipe()&&!(oasis()&&light()&&!fill());
      $('mirror').textContent=pipe()?t('镜像添加','Mirror'):t('镜像到对侧','Mirror side');
      $('placement').hidden=!current||plate()&&current.mode!=='game';
      $('actions').hidden=plate()||!!fill();$('add').disabled=full();
      $('beam').hidden=!headlight();
      $('beamPitch').value=manual.beamAim?.pitch??0;$('beamYaw').value=manual.beamAim?.yaw??0;
      $('mirror').disabled=!n||pipe()&&n>=max;$('remove').disabled=!n;
      $('focus').textContent=front()?t('查看车头','Front view'):t('查看车尾','Rear view');
      if(plate()){
        const side=key(),choices=parents(side).filter(k=>['chassis','auto',current.parent].includes(k)||auto.parents.includes(k));
        $('mode').value=current.mode;
        $('parent').innerHTML=opts(Object.fromEntries(choices.map(k=>[k,follows[k]])));
        $('parent').value=current.parent;
        $('tilt').value=current.tilt??0;$('turn').value=current.yaw??0;
      }else if(!fill()){
        const select=$(pipe()?'index':'point');
        select.innerHTML=n?opts(Object.fromEntries(list.map((_,i)=>[i,(pipe()?t('排气口 ','Outlet '):t('灯点 ','Point '))+(i+1)]))):
          '<option value="">—</option>';
        select.disabled=!n;if(n)select.value=String(selected);
        if(pipe()){
          $('count').value=n;
          const [a,b]=angles(current?.direction??[0,-1,0]);
          $('yaw').value=round(a);$('pitch').value=round(b);
        }
      }
      if(Array.isArray(p))['x','y','z'].forEach((k,i)=>$(k).value=round(p[i]*1000));
      for(const control of root.querySelectorAll('input'))control.disabled=!!control.closest('[hidden]');
      status();preview();quickRefresh();
    }
    function open(k){
      if(ctx.locked())return;
      if(tab===k){if(!oasis())close();return}
      try{
        ctx.start();load();
        tab=k;selected=0;render();
      }catch(e){clear();ctx.release();toast(e.message,true)}
    }
    root.addEventListener('keydown',e=>{
      if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();e.target.blur()}
    });
    for(const k in captions){$(k).onclick=()=>open(k);$(k).setAttribute('aria-pressed','false')}
    for(const style of lampStyles)$('style-'+style).onclick=()=>{
      if(!active()||ctx.locked()||!light()||drawing||lampStyle()===style)return;
      const next={...manual,lampStyle:style};
      try{fills=compileAreas(next,cacheModel,coords)}
      catch(e){toast(V.i18n.text(e.message),true);return}
      manual=next;
      ctx.change();render();
    };
    // Keep each function separately editable. Only the generator combines
    // their output, so switching back restores the exact original areas.
    for(const mode of rearLampModes)$('rear-'+mode).onclick=()=>{
      if(!active()||ctx.locked()||!light()||drawing||rearLampMode()===mode)return;
      manual.rearLampMode=mode;
      ctx.change();render();
    };
    for(const k of ['lamp','side'])$(k).onchange=()=>{selected=0;render()};
    for(const k of ['index','point'])$(k).onchange=()=>{selected=Number($(k).value);render()};
    $('focus').onclick=()=>ctx.viewer()?.view(front()?'front':'back');
    $('pick').onclick=()=>{picking=!picking;preview()};
    $('auto').onclick=()=>{
      if(light()){clearSources(key());forgetArea(key())}
      save(undefined);selected=0;render();
    };
    $('sources').onclick=()=>{
      if(!active()||!light()||drawing||ctx.locked())return;
      if(exact())clearSources(key());
      else{
        // Start from actual visible stations rather than the one or two
        // control handles that fitted the strip. Keep the selection intact.
        const points=copy(lampPreview()?.emitters??entries());
        const next={...manual,lampSources:{...manual.lampSources,[key()]:points}};
        try{
          checkSettings(next,max);
          if(count(next,fills)>16384)throw Error(t('全车灯点超过 16384 个','More than 16,384 light points.'));
        }catch(e){toast(e.message,true);return}
        manual=next;
      }
      selected=0;ctx.change();render();
    };
    $('undoSource').onclick=()=>{
      if(!active()||!exact()||drawing||ctx.locked())return;
      const step=history.get(key())?.pop();
      if(!step)return;
      manual.lampSources[key()]=step.points;selected=step.index;ctx.change();render();
    };
    $('area').onclick=()=>{
      if(!active()||ctx.locked()||!light()||drawing||exact())return;
      if(!$('spacing').reportValidity())return;
      try{
        if(picking){picking=false;preview()}
        const viewer=ctx.viewer(),surface=viewer.surface;
        // Keep previous hand-drawn patches visible while extending them.
        // Hide draggable pins and automatic coverage before projecting.
        viewer.assist({front:ctx.front()});
        if(!fill())showSurface();
        drawing=V.ui.drawLampArea({surface,canvas:ctx.canvas,cancel:render,
          toolbar(n){$('applyArea').disabled=n<3;$('undoArea').disabled=!n},
          commit(out,view){
            if(!active()||ctx.locked())return;
            const patch=engine.lampAreas.capture(cacheModel,out,view);
            setArea([...(manual.lampAreas?.[key()]?.patches??[]),patch]);
          }});
        for(const k of ['lampStyle','rearLampMode','areaTools','sourceTools','actions','lampRows','placement','areaHistory','status'])$(k).hidden=true;
        $('drawing').hidden=false;
        quickRefresh();
        ctx.label(lights[key()]+' · '+$('guide').textContent);
      }catch(e){render();toast(e.message,true)}
    };
    $('cancelArea').onclick=render;
    $('applyArea').onclick=()=>drawing?.apply();
    $('undoArea').onclick=()=>drawing?.undo();
    $('popArea').onclick=()=>{
      const list=manual.lampAreas[key()].patches;
      if(list.length>1)setArea(list.slice(0,-1));else $('auto').click();
    };
    $('spacing').onchange=()=>{
      if(!fill())return;
      try{setArea(manual.lampAreas[key()].patches)}
      catch(e){render();toast(V.i18n.text(e.message),true)}
    };
    $('mode').onchange=()=>{
      const mode=$('mode').value;
      save(mode==='source'?undefined:{mode});render();
    };
    $('parent').onchange=()=>{edit(null,{parent:$('parent').value});render()};
    $('add').onclick=()=>{add();render()};
    $('mirror').onclick=()=>{if(light())mirrorLights();else add(true);render()};
    $('remove').onclick=()=>{const list=entries().slice();list.splice(selected,1);save(list);render()};
    // With no detected tips, start symmetric pairs at the rear. Once any tip
    // has been edited or restored, resizing keeps those existing poses.
    $('count').onchange=()=>{
      const n=$('count').valueAsNumber;
      if(Number.isInteger(n)&&n>=0&&n<=max){
        const empty=!entries().length,starter=starterOutlets&&starterOutlets===manual.outlets;
        if(oasis()&&(empty||starter)&&[1,2,4].includes(n)){
          const b=auto.bounds,x=Math.min(3.8,.31*(b[3]-b[0])),gap=Math.min(.1,.3*x);
          const xs=n===1?[0]:n===2?[-x,x]:[-x,x,-x+gap,x-gap];
          save(xs.map(x=>({position:[x,b[1],b[2]+.24*(b[5]-b[2])]})));
          starterOutlets=manual.outlets;selected=0;
        }else{
          if(n<entries().length||oasis()&&n===entries().length&&!dirty())save(entries().slice(0,n));
          while(entries().length<n)add();
        }
      }else toast(t('请输入 0 到 '+max+' 的整数。','Choose an integer from 0 to '+max+'.'),true);
      render();
    };
    for(const k of ['x','y','z','yaw','pitch','turn','tilt','beamPitch','beamYaw']){
      const input=$(k);
      if(Object.hasOwn(fields,k)){
        // Typing one coordinate is a single edit, including partial numbers.
        input.addEventListener('focus',()=>{if(exact())editingAxis={}});
        input.addEventListener('blur',()=>{editingAxis=null});
      }
      input.oninput=()=>{
        const n=input.valueAsNumber;
        if(!active()||!Number.isFinite(n)||!input.validity.valid)return;
        if(Object.hasOwn(fields,k)){
          const p=pos(entries()[selected]).slice();
          p[['x','y','z'].indexOf(k)]=n/1000;edit(p);
        }else if(k.startsWith('beam')){
          const yaw=$('beamYaw').valueAsNumber,pitch=$('beamPitch').valueAsNumber;
          if(![yaw,pitch].every(x=>Number.isFinite(x)&&Math.abs(x)<=20))return;
          if(yaw||pitch)manual.beamAim={pitch,yaw};else delete manual.beamAim;
          ctx.change();
        }else if(pipe()){
          const pair=[$('yaw').valueAsNumber,$('pitch').valueAsNumber];
          if(!pair.every(Number.isFinite)||!$('yaw').validity.valid||!$('pitch').validity.valid)return;
          const M=V.compiler.mounts;
          edit(null,{direction:M.direction(M.orientation(pair,[0,0,0]))});
        }else edit(null,{[k==='turn'?'yaw':'tilt']:n});
        status();preview();quickRefresh();
        if(!light())refreshPaths();
      };
      input.onchange=()=>{if(!Number.isFinite(input.valueAsNumber)||!input.validity.valid)render()};
    }
    root.addEventListener('nv-fit-precision',()=>{if(active())status()});
    root.addEventListener('nv-fit-nearest',e=>{
      if(!active()||ctx.locked())return;
      const target=coords.convert(e.detail.centre);
      if(light()){
        // Dedicated indicator or brake meshes keep their own control. Shared
        // light assemblies open the running light on the picked corner.
        const owners=Object.entries(auto.lamps.surfaces??{}).filter(([,id])=>
          id===e.detail.id||id.startsWith(e.detail.id+'@'));
        $('lamp').value=owners.length===1?owners[0][0]:
          (target[1]>0?'headlight_':'taillight_')+(target[0]<0?'l':'r');
        $('lamp').dispatchEvent(new Event('change',{bubbles:true}));
        return;
      }
      if(plate()){
        $('side').value=target[1]>0?'front':'rear';
        $('side').dispatchEvent(new Event('change',{bubbles:true}));
        return;
      }
      if(!entries().length)return;
      const distances=entries().map(p=>Math.hypot(...p.position.map((x,k)=>x-target[k])));
      selected=distances.indexOf(Math.min(...distances));
      render();
    });
    return {close,clear,active,
      read(){
        if(drawing)throw Error(t('请先完成或取消灯面圈选。','Finish or cancel the light selection first.'));
        checkSettings(manual,max);return copy({lampStyle:'surface',rearLampMode:'combined',...manual});
      },
      check(data,model){
        checkSettings(data,max);
        if(data.lampAreas)compileAreas(data,model,engine.coordinates(model.bounds,data.values.front,Number(data.values.scale)),false);
      },
      modelChanged(model){
        if(!manual.lampAreas)return;
        const ids=new Map(model.parts.map(p=>[p.id,p.indices.length/3]));
        for(const [name,area] of Object.entries(manual.lampAreas)){
          if(area.patches.every(p=>p.parts.every(r=>ids.get(r.id)===r.count)))continue;
          forgetArea(name);toast(lights[name]+' · '+t('分件已变化，请重新圈选灯面。','Parts changed. Redraw this light area.'),true);
        }
      },
      restore(data){
        clear();auto=null;placement=null;cacheModel=null;manual={};
        history.clear();
        fills={};
        for(const k of [...Object.keys(captions),'beamAim','lampAreas','lampSources','lampStyle','rearLampMode'])if(data[k]!==undefined)manual[k]=copy(data[k]);
      }};
  }
  V.ui.fittings=fittings;
})();
