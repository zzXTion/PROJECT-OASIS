// Independent vehicle accessories use metres in vehicle space. The fitting
// panel translates to millimetres only when editing an individual component.
(()=>{
  'use strict';
  const V=globalThis.VW;
  const t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
  const labels=()=>({
    headlight_l:t('左近光','Left low beam'),headlight_r:t('右近光','Right low beam'),
    headlight_hi_l:t('左远光','Left high beam'),headlight_hi_r:t('右远光','Right high beam'),
    drlight_lf:t('左日行灯','Left daytime light'),drlight_rf:t('右日行灯','Right daytime light'),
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
  const rearLampModes=['auto','combined','separate'];
  function lightFinding(plan,name,manual,fallback,lights=labels()){
    const item=classify(plan,name,manual,fallback,lights);
    if(!V.ui.adaptiveLights.barNote(plan,name))return item;
    return {...item,review:true,msg:item.msg+t(' · 另有独立灯条',' · Check separate light bar')};
  }
  function classify(plan,name,manual,fallback,lights){
    const state=V.ui.adaptiveLights.lightState(plan,name,manual,fallback);
    const {disabled,authored,shared,r,count,fit,cluster,grouped,missing}=state;
    if(disabled)return {msg:t('已停用','Disabled')};
    if(shared)return {review:cluster,msg:t('共用','Uses ')+lights[shared]+(cluster?t(' · 用途待核对',' · Check function'):'')};
    if(authored)return {msg:t('手动设置','Manual')};
    if(grouped)return {review:true,unresolved:true,grouped:true,msg:t('已识别灯组 · 待分配','Assembly found · assign function')};
    if(cluster&&plan.style==='dots'&&!missing)return {review:true,msg:t('点阵灯 · 用途待核对','Dot matrix · Check function')};
    if(r?.pointOnly||cluster&&!fit&&!missing)return {review:true,msg:t('仅有灯点 · 请圈选发光面','Point only · draw a surface')};
    if(cluster&&fit)return {review:true,msg:V.ui.adaptiveLights.fittedLabel(fit)+t(' · 用途待核对',' · Check function')};
    const why={
      dedicated:t('专用灯面','Dedicated lamp'),assembly:t('灯组轮廓','Lamp assembly'),
      optics:t('反光碗与灯罩对齐','Reflector and lens aligned'),lens:t('对称红色透镜与背衬','Paired red lenses and backing'),
      guide:t('共用发光带','Shared light strip'),core:t('指定灯芯','Marked emitter'),
      surface:t('发光面与位置','Surface and position'),blocked:t('候选被遮挡','Obstructed'),
      flank:t('仅有侧向候选','Side-facing only'),conflict:t('其他灯种','Different function'),
      weak:t('证据不足','Insufficient evidence'),missing:t('未找到可靠灯位','No reliable position')
    };
    const note=name.startsWith('drlight_')?(count?t('独立日行灯面','Daylight surface'):t('无独立灯面','No separate surface')):
      why[r?.reason]??(count?t('灯面定位','Surface match'):why.missing);
    const review=missing||!!r?.review||r?.confidence==='medium';
    return {review,unresolved:missing,msg:(missing?t('待定位','Unplaced'):review?t('建议核对','Check'):t('高置信','High'))+' · '+note};
  }
  function checkSettings(data,max){
    V.ui.adaptiveLights.validate(data);
    const {outlets,lamps,plates,lampAreas,lampSources}=data;
    if(data.lampStyle!==undefined&&!lampStyles.includes(data.lampStyle))
      throw Error(t('灯光样式无效。','Invalid light style.'));
    if(data.rearLampMode!==undefined&&!rearLampModes.includes(data.rearLampMode))
      throw Error(t('尾灯模式无效。','Invalid tail light mode.'));
    if(lampAreas!==undefined&&(!record(lampAreas)||Object.keys(lampAreas).some(k=>
      !Object.hasOwn(labels(),k)||Object.hasOwn(lamps??{},k))))
      throw Error(t('灯光选区无效，请在当前模型上重新圈选。','Invalid light area. Redraw it on the current model.'));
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
      btn('rear-auto',t('自动','Auto'))+btn('rear-combined',t('整条增亮','Brighten full strip'))+btn('rear-separate',t('分开点亮','Separate'))+
      '<p id="nv-fit-rearHint"></p></div>'+
      div('lampFunction',select('lamp',t('灯光功能','Light function'),lights))+
      '<details id="nv-fit-review"><summary id="nv-fit-reviewTitle"></summary><div id="nv-fit-reviewList"></div></details>'+
      '<p id="nv-fit-finding" role="status"></p>'+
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
    // Only new imports start here. restore() keeps saved choices and legacy defaults.
    let tab='',manual={rearLampMode:'auto',lampSampling:'auto',lampSeparation:'auto',drlSurface:'switched',drlDensity:100,lampCovers:{mode:'assist'},lampTubes:'auto'},auto,coords,selected=0,picking=false,cacheKey,cacheModel;
    let placement,blocked=[],checkTimer,fitError='',fills={},drawing,starterOutlets,previewCache,visibleSurface;
    const pipe=()=>tab==='outlets',plate=()=>tab==='plates',light=()=>tab==='lamps';
    const key=()=>$(plate()?'side':'lamp').value;
    const exact=()=>light()&&Object.hasOwn(manual.lampSources??{},key());
    const fill=()=>light()&&!exact()?fills[key()]:null;
    const history=new Map();
    let editingAxis=null,brushNext=false,headCache;
    const frontNames=['l','r'].flatMap(V.ui.adaptiveLights.groups);
    const tools=V.ui.adaptiveLights.install({
      root,ctx,$,key,btn,select,lights,copy,heads:()=>headCache?.plan,
      ready:()=>active()&&light()&&!drawing&&!ctx.locked(),
      state:()=>({manual,coords,auto,model:cacheModel,fill:fill(),exact:exact()}),
      refresh:render,drawBrush(){brushNext=true;$('area').click();brushNext=false},
      append:patch=>setArea([...(manual.lampAreas?.[key()]?.patches??[]),patch]),
      replace(next,rerun){
        const old=manual;
        try{
          checkSettings(next,max);
          if(next.lampAreas!==old.lampAreas)fills=compileAreas(next,cacheModel,coords);
          manual=next;previewCache=null;
          if(rerun){cacheKey=null;load()}
          render();ctx.change();
        }catch(e){manual=old;cacheKey=null;load();throw e}
      },
      highlight(id,coverOnly=false){
        const p=cacheModel.parts.find(p=>p.id===id);
        if(!p)return;
        const rows=coverOnly?auto.covers.filter(x=>x.sourceId===id):[];
        const data=rows.length?rows:[p],n=data.reduce((n,p)=>n+p.indices.length,0);
        const v=new Float32Array(n*3);
        let at=0;
        for(const part of data)for(const j of part.indices){
          v.set(part.positions.subarray(j*3,j*3+3),at);at+=3;
        }
        visibleSurface=null;
        ctx.viewer()?.surface?.fill(v,rows.length?coords.local:x=>x);
        ctx.label(p.name+' · '+p.id);
      }
    });
    const lampStyle=()=>manual.lampStyle??'surface';
    const rearLampMode=()=>manual.rearLampMode??'auto';
    // Reuse the resolved front geometry across function/point switches and
    // beam angle changes. Only an explicit edit writes into the recipe.
    function refreshHeads(){
      if(!light()){
        headCache=undefined;return;
      }
      // Other lamps also count against the shared geometry limits.
      const inputs=[auto,manual.lampStyle,manual.lampSeparation,manual.headlampCores,manual.headlampMode,manual.lampSampling,
        manual.lampCovers,manual.beamCenters,manual.turnCoverage,manual.rearLampMode,manual.drlSurface,manual.drlDensity,
        manual.drlIntensity,manual.drlTint,manual.lampTubes,manual.lampPaths,manual.lampMatch,manual.beamAim];
      for(const name in lights)inputs.push(manual.lamps?.[name],manual.lampAreas?.[name],manual.lampSources?.[name]);
      if(headCache&&inputs.every((v,i)=>v===headCache.inputs[i]))return;
      headCache={inputs,geometry:new Map()};
      try{
        const recipe={...manual};
        if(recipe.lampAreas)recipe.lampAreas=ctx.activeAreas(recipe.lampAreas);
        if(recipe.lampCovers?.parts)recipe.lampCovers={...recipe.lampCovers,parts:ctx.activeMap(recipe.lampCovers.parts)};
        const edits=ctx.edits?.();
        try{headCache.plan=auto.previewHeads(recipe,edits)}
        catch(error){
          if(!Object.keys(recipe.lampPaths??{}).length)throw error;
          // A new selection can remove an island or shorten its boundary.
          // Recover only the preview. Keep the author's recipe unchanged so
          // export still requires an explicit correction of invalid paths.
          const fallback={...recipe,lampPaths:{}},invalidPaths=[];
          let plan=auto.previewHeads(fallback,edits);
          for(const [name,paths] of Object.entries(recipe.lampPaths)){
            fallback.lampPaths[name]=paths;
            try{plan=auto.previewHeads(fallback,edits)}
            catch{invalidPaths.push(name);delete fallback.lampPaths[name]}
          }
          headCache.plan={...plan,invalidPaths};
        }
      }catch{
        // A partially configured car may not yet build. Keep the original
        // editor handles available and show the failure in the front panel.
      }
    }
    function resolvedHead(){
      const plan=headCache?.plan,name=key(),day=name.startsWith('drlight_');
      if(!light()||lampStyle()==='dots'||!plan||dirty()&&!(day&&fill()))return;
      const {target,fit:fitted}=V.ui.adaptiveLights.lightState(plan.lamps,name,manual);
      const matched=V.ui.lampMatch?.applied(plan.lamps.match?.groups?.[name]);
      if(!matched&&!fitted&&!frontNames.includes(name))return;
      if(!matched&&!fitted&&manual.lampSeparation==='off'&&(!day||manual.drlSurface==='legacy'))return;
      if(headCache.geometry.has(name))return headCache.geometry.get(name);
      const {lamps,emitters}=plan,side=name.split('_').at(-1)[0];
      const shared=!!lamps.sharedHigh&&name.startsWith('headlight_hi_');
      const points=lamps.points[target],mode=lamps.separation?.[side]?.mode;
      if(!points?.length||lamps.sources?.[target]==='estimated')return;
      const parts=emitters.filter(p=>p.name===target);
      if(!parts.length)return;
      const positions=flattenParts(parts);
      const separated=mode==='split'||mode==='source';
      const resolved={positions,emitters:points,points:[],shared,mode,separated,fitted:lamps.opticalFaces?.[target],
        handles:day||separated||!auto.lamps.points[name]?.length?points:auto.lamps.points[name],
        strip:!!lamps.strips?.[target]&&!day&&!separated};
      headCache.geometry.set(name,resolved);
      return resolved;
    }
    function flattenParts(parts){
      // The viewer accepts unindexed triangle positions; export emitters
      // may have multiple sections and share vertices within each section.
      const positions=new Float32Array(parts.reduce((n,p)=>n+(p.indices?.length*3||p.positions.length),0));
      let offset=0;
      for(const part of parts){
        if(!part.indices?.length){positions.set(part.positions,offset);offset+=part.positions.length;continue}
        for(const i of part.indices){
          for(let k=0;k<3;k++)positions[offset++]=part.positions[3*i+k];
        }
      }
      return positions;
    }
    function resolvedTube(){
      const name=key(),lamps=headCache?.plan?.lamps,area=lamps?.fills?.[name];
      if(!area?.tube||frontNames.includes(name)||exact()||manual.lamps?.[name])return;
      // The combined rear pass contains both functions. Keep individually
      // authored areas separate when converting either one to manual pins.
      if(lamps.sharedBrake&&name.startsWith('taillight_')&&
        (fill()||manual.lampAreas?.['brakelight_'+name.at(-1)]))return;
      if(!headCache.geometry.has(name)){
        headCache.geometry.set(name,{positions:flattenParts([area,area.tube.walls]),
          points:[],emitters:lamps.points[name],strip:!!lamps.strips?.[name]});
      }
      return headCache.geometry.get(name);
    }
    // Reuse the engine's fitted coverage for both the status and the model.
    // Aiming the beam updates rays, not the underlying light geometry.
    function lampPreview(){
      if(!light())return;
      const resolved=resolvedHead()??resolvedTube();
      if(resolved)return resolved;
      if(!entries().length||!dirty()&&auto.lamps.sources[key()]==='estimated')return;
      if(exact()){
        // Show only the selected disc's plane. Keep every point available
        // for picking, including dense strips with thousands of sources.
        const points=entries(),style=lampStyle();
        if(previewCache?.exact!==points||previewCache.selected!==selected||previewCache.style!==style){
          const positions=auto.lampSourcePreview(key(),points[selected],style);
          previewCache={exact:points,selected,style,result:{positions,points,emitters:points}};
        }
        return previewCache.result;
      }
      const name=key(),points=manual.lamps?.[name],area=fill(),style=lampStyle();
      if(previewCache?.name!==name||previewCache.points!==points||previewCache.area!==area||previewCache.style!==style){
        const low='headlight_'+name.at(-1);
        const simulateShared=!headCache?.plan?.lamps.headlampFallback&&manual.headlampMode==='shared'&&name.startsWith('headlight_hi_')&&
          ['l','r'].every(s=>['headlight_','headlight_hi_'].every(k=>(manual.lampSources?.[k+s]??manual.lamps?.[k+s])?.length!==0));
        let result;
        if(simulateShared){
          const points=manual.lampSources?.[low];
          result=points?.length?{shared:true,points,emitters:points}:
            {...auto.lampPreview(low,manual.lamps,fills[low],style,manual),shared:true};
        }else result=auto.lampPreview(name,manual.lamps,area,style,manual);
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
      if(light())return manual.lampSources?.[key()]??fill()?.points??manual.lamps?.[key()]??resolvedHead()?.handles??auto.lamps.points[key()]??[];
      const side=key(),base=placement?.slots[side]??auto.plates[side],setting=manual.plates?.[side]??{};
      return [{...base,...setting,parent:setting.parent??'auto'}];
    };
    const dirty=()=>pipe()?!!manual.outlets:exact()||!!fill()||Object.hasOwn(manual[tab]??{},key());
    const front=()=>plate()?key()==='front':light()&&/^(?:headlight|drlight|indicator_[lr]f)/.test(key());
    const headlight=()=>light()&&key().startsWith('headlight');
    const oasis=()=>root.classList.contains('oa-fittings');
    const quickRefresh=()=>{if(oasis())root.dispatchEvent(new Event('nv-fit-refresh'))};
    const full=()=>pipe()?entries().length>=max:light()&&(entries().length>=2048||
      count(manual,fills)>=16384);
    const active=()=>!$('body').hidden&&!!tab&&!!auto;
    const angles=d=>[Math.atan2(d[0],-d[1]),Math.atan2(d[2],Math.hypot(d[0],d[1]))].map(x=>x*180/Math.PI);
    const round=v=>String(+(v.toFixed(2)));
    function load(){
      const {model,settings}=ctx.source();
      if(manual.lampCovers)settings.lampCovers={...manual.lampCovers,parts:ctx.activeMap(manual.lampCovers.parts??{})};
      const id=JSON.stringify(settings);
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
      stopDraw();tools.hide();
      if(!tab)return;
      if(light())ctx.viewer()?.surface?.fill(null);
      visibleSurface=undefined;
      previewCache=null;headCache=undefined;delete root.dataset.lampMode;delete root.dataset.lampStyle;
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
      }else if(exact()||value!==undefined&&light()&&resolvedHead()?.separated){
        // Point edits are immutable. Keep a short undo list for each light.
        // Editing one generated core must not turn it into a fresh strip
        // anchor. Leave the other automatic functions out of the project.
        const list=history.get(key())??[],previous=entries();
        if(!editingAxis||list.at(-1)?.axis!==editingAxis)
          list.push({points:previous,index:Math.max(0,Math.min(selected,previous.length-1)),axis:editingAxis});
        if(list.length>24)list.shift();
        history.set(key(),list);
        (manual.lampSources??={})[key()]=value;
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
      const group=exact()||resolvedHead()?.separated?'lampSources':'lamps';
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
      let nativePlate,lockedProjector=false;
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
          const plan=headCache?.plan?.lamps,ui=V.ui.adaptiveLights,slot=ui.beamKey(key(),plan?.sharedHigh);
          const target='headlight_'+slot,source=manual.lampSources?.[target];
          const resolved=ui.projector(plan,key());
          const beam=source?.length?source:coverage?.emitters?.length?coverage.emitters:list;
          const mid=manual.beamCenters?.[slot]??(!source?.length?resolved?.origin:undefined)??
            [0,1,2].map(k=>beam.reduce((s,v)=>s+v[k],0)/beam.length);
          lockedProjector=!!manual.beamCenters?.[slot]||target!==key();
          const d=engine.beamDirection(manual.beamAim??plan?.beamAim,key().at(-1));
          paths.push([coords.local(mid),coords.local(mid.map((v,j)=>v+.85*d[j]))]);
        }
      }
      function mountPosition(hit){
        const p=coords.convert(hit);
        if(exact()||resolvedHead()?.separated){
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
          if(!paths.length||lockedProjector||ctx.locked())return;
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
      viewer.assist({front:ctx.front(),markers,nativePlate,exhaustPaths:paths,closeMarkers:pipe(),skipFaces:light()&&picking?tools.skipFaces():undefined,
        directPin,pickPoint:picking?(_,hit)=>{if(picking)place(hit)}:exact()?selectSource:undefined});
      showSurface(coverage);
    }
    function frontTurnNote(){
      const lamps=headCache?.plan?.lamps;
      if(!lamps||lampStyle()!=='surface'||manual.drlSurface!=='switched'||!/^(drlight|indicator)_[lr]f$/.test(key()))return '';
      if(lamps.daytimeIndicators)return t('前转向与日行灯共用灯带。转向时同侧整条灯带闪烁琥珀光，间歇熄灭，主灯保持原灯态。',
        'The front indicator shares the DRL strip. The whole strip flashes amber and goes dark between flashes. The headlight stays in its current state.');
      const suffix=key().slice(-2);
      return lamps.points['indicator_'+suffix]?.length&&lamps.points['drlight_'+suffix]?.length?
        t('前转向灯保留独立灯位。灯面重叠时，同侧日行灯可能暂时熄灭。',
          'The front indicator keeps its own light source. Where the surfaces overlap, the DRL on that side may switch off temporarily.'):'';
    }
    function reviewFindings(p){
      const panel=$('review'),line=$('finding');
      panel.hidden=!light();line.hidden=plate();
      if(plate())return;
      if(pipe()){
        const reasons={'bore-pair':t('成对管壁与出口','Paired pipe walls and lips'),bore:t('连续管壁与出口','Pipe walls and lip'),
          rings:t('管口环形轮廓','Outlet rings'),named:t('排气部件与管口','Exhaust part and lip')};
        line.textContent=dirty()?'':p?[(p.confidence==='high'?t('高置信','High'):t('建议核对','Check')),reasons[p.reason],
          p.boreDepthMm?t('管深 ','Depth ')+p.boreDepthMm+' mm':''].filter(Boolean).join(' · '):t('未确认管口','No confirmed outlet');
        line.hidden=!line.textContent;
        line.classList.toggle('caution',p?.confidence!=='high');
        if(!p&&!dirty())$('info').textContent=t('待定位','Unplaced');
        return;
      }
      const plan=headCache?.plan?.lamps??auto.lamps;
      const list=Object.keys(lights).map(k=>[k,lightFinding(plan,k,manual,auto.lamps,lights)]),current=list.find(([k])=>k===key())?.[1];
      const pending=list.filter(([,f])=>f.review).length;
      $('reviewTitle').textContent=t('逐个检查车灯','Check individual lights')+' · '+(pending?t('建议试亮 '+pending+' 项','Test '+pending+' suggested lights'):t('已定位或已设置','Located or configured'));
      $('reviewList').innerHTML=list.map(([k,f])=>'<button type="button" data-fit-light="'+esc(k)+'" aria-pressed="'+(k===key())+'"><span>'+esc(lights[k])+'</span><small class="'+(f.review?'caution':'')+'">'+esc(f.msg)+'</small></button>').join('');
      line.classList.toggle('caution',!!current?.review);
      line.textContent=current?.msg??'';
      const fit=resolvedHead()?.fitted;
      if(fit){
        const cm=(fit.projectedMm2/100).toFixed(1);
        const hint=V.ui.adaptiveLights.clusterNote(plan,key());
        if(!hint)line.textContent+=' · '+fit.cells+t(' 处灯面',' lit area'+(fit.cells===1?'':'s'));
        line.textContent+=' · '+t('正投影 ','Projected ')+cm+' cm²'+(hint?' · '+hint:'');
      }
      if(current?.unresolved){
        root.dataset.lampMode='unplaced';
        $('info').textContent=current.grouped?t('灯组待分配','Unassigned assembly'):t('未自动布点','No automatic point');
        line.textContent+=t('。可圈选灯面或添加灯点。','. Draw an area or add a point.');
      }else if(!entries().length&&current)$('info').textContent=current.msg;
    }
    $('reviewList').onclick=e=>{
      const k=e.target.closest('button[data-fit-light]')?.dataset.fitLight;
      if(!k||!light()||!active()||ctx.locked()||drawing)return;
      $('review').open=false;
      $('lamp').value=k;$('lamp').dispatchEvent(new Event('change',{bubbles:true}));
      $('lamp').focus();
    };
    function status(){
      const list=entries(),p=list[selected],origin=resolvedHead()?headCache.plan.lamps.sources?.[key()]:auto.lamps.sources?.[key()];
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
        const head=resolvedHead();
        if(head&&!fill()){
          const day=key().startsWith('drlight_');
          const source=head.shared?t('共用近光灯面','Shared low beam'):head.mode==='split'?t('已分离','Split'):
            head.mode==='source'&&day?t('原车日行灯','Source DRL'):t('自动识别','Detected');
          $('info').textContent=source+' · '+(head.fitted?amount(head.emitters.length,' 个控制地址','control address'):amount(head.emitters.length,' 个灯点','point'));
        }
        if(key().startsWith('drlight_')&&headCache?.plan&&!exact()){
          const {material,n}=V.ui.adaptiveLights.drlResult(headCache.plan.lamps,key().at(-2));
          if(n)$('info').textContent=(fill()?$('info').textContent+' · ':'')+material+' · '+amount(n,' 个灯点','point');
        }
      }else delete root.dataset.lampMode;
      reviewFindings(p);
      const fittedCluster=light()&&resolvedHead()?.fitted&&V.ui.adaptiveLights.lightState(headCache.plan.lamps,key(),manual).cluster;
      const lightNote=light()&&list.length?[
        frontTurnNote(),
        manual.headlampMode==='shared'&&headCache?.plan?.lamps.headlampFallback&&headlight()?
          t('远近光共用未生效。请检查两侧灯位、停用状态和自定义关节。','Beam sharing unavailable. Check both headlights, disabled controls and custom joints.'):
        manual.headlampMode==='shared'&&key().startsWith('headlight_hi_')?
          t('选择共用时，生成会使用近光灯面。切回独立灯面即可使用已保存的远光设置。','Shared mode uses the low beam surface. Choose separate surfaces to use the saved high beam settings.'):
        lampPreview()?.shared&&!fittedCluster?t('远光和近光共用灯面，由游戏切换亮度。单独圈选远光可分开控制。','High and low beams share a lens. Select a separate high-beam area for independent control.'):'',
        rearLampMode()!=='separate'&&headCache?.plan?.lamps.sharedBrake&&!fittedCluster&&/^(?:tail|brake)light_[lr]$/.test(key())?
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
      refreshHeads();
      if(light())tools.show();else tools.hide();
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
        $('rearHint').textContent=rearLampMode()==='auto'?
          (!headCache?.plan?t('按原车匹配结果选择制动方式。','Brake mode follows the stock match.'):
           headCache.plan.lamps.sharedBrake?t('当前整条增亮。未匹配时优先沿用整条增亮。','The full strip brightens. This is the default without a match.'):
           t('当前分开点亮。手动灯位和停用设置优先。','Separate lights are active. Manual and disabled settings take priority.')):
          rearLampMode()==='combined'&&headCache?.plan&&!headCache.plan.lamps.sharedBrake?
          t('未能共用尾灯，请核对两侧灯位和自定义关节。','Sharing unavailable. Check both rear light positions and custom joints.'):
          rearLampMode()==='combined'?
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
      const aim=V.ui.adaptiveLights.aimFor(manual.beamAim??headCache?.plan?.lamps.beamAim,key().at(-1));
      $('beamPitch').value=round(aim.pitch);$('beamYaw').value=round(aim.yaw);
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
    $('pick').onclick=()=>{tools.reset();picking=!picking;preview()};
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
        const skipFaces=tools.skipFaces();
        viewer.assist({front:ctx.front(),skipFaces});
        if(!fill())showSurface();
        tools.hide();
        drawing=V.ui.drawLampArea({surface,canvas:ctx.canvas,cancel:render,brush:brushNext,skipFaces,
          toolbar(n){$('applyArea').disabled=n<3;$('undoArea').disabled=!n},
          commit(out,view){
            if(!active()||ctx.locked())return;
            const patch=engine.lampAreas.capture(cacheModel,out,view);
            setArea([...(manual.lampAreas?.[key()]?.patches??[]),patch]);
          }});
        for(const k of ['lampStyle','rearLampMode','areaTools','sourceTools','actions','lampRows','placement','areaHistory','status'])$(k).hidden=true;
        $('drawing').hidden=false;
        quickRefresh();
        ctx.label(lights[key()]+' · '+(brushNext?t('拖动涂选，松开完成，Esc 取消。','Brush over the surface. Release to finish. Esc cancels.'):$('guide').textContent));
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
        input.addEventListener('focus',()=>{if(exact()||resolvedHead()?.separated)editingAxis={}});
        input.addEventListener('blur',()=>{editingAxis=null});
        input.addEventListener('change',()=>{if(active()&&light()&&frontNames.includes(key()))render()});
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
          const aim=manual.beamAim??headCache?.plan?.lamps.beamAim;
          if(V.ui.adaptiveLights.independent(aim))manual.beamAim={...aim,[key().at(-1)]:{pitch,yaw}};
          else manual.beamAim={pitch,yaw};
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
      input.onchange=()=>{if(k.startsWith('beam')||!Number.isFinite(input.valueAsNumber)||!input.validity.valid)render()};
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
        checkSettings(manual,max);return copy({lampStyle:'surface',rearLampMode:'auto',...manual});
      },
      check(data,model){
        checkSettings(data,max);V.ui.adaptiveLights.validate(data,model);
        if(data.lampAreas)compileAreas(data,model,engine.coordinates(model.bounds,data.values.front,Number(data.values.scale)),false);
      },
      modelChanged(model){
        if(manual.lampCovers?.parts){
          const known=new Set(model.parts.map(p=>p.id));
          for(const id in manual.lampCovers.parts)if(!known.has(id))delete manual.lampCovers.parts[id];
        }
        if(!manual.lampAreas)return;
        const ids=new Map(model.parts.map(p=>[p.id,p.indices.length/3]));
        for(const [name,area] of Object.entries(manual.lampAreas)){
          if(area.patches.every(p=>p.parts.every(r=>ids.get(r.id)===r.count)))continue;
          forgetArea(name);toast(lights[name]+' · '+t('分件已变化，请重新圈选灯面。','Parts changed. Redraw this light area.'),true);
        }
      },
      restore(data){
        clear();auto=null;placement=null;cacheModel=null;manual={rearLampMode:'auto',lampSeparation:'off',drlSurface:'legacy',drlDensity:100};
        history.clear();
        fills={};
        for(const k of [...Object.keys(captions),...V.ui.adaptiveLights.keys,'beamAim','lampAreas','lampSources','lampStyle','rearLampMode'])if(data[k]!==undefined)manual[k]=copy(data[k]);
        if(manual.drlSurface==='led')Object.assign(manual,V.ui.adaptiveLights.ledValues(manual));
        else{delete manual.drlIntensity;delete manual.drlTint}
      }};
  }
  fittings.lightFinding=lightFinding;
  fittings.pointOnly=lamps=>Object.entries(labels()).filter(([k])=>lamps?.recognition?.[k]?.pointOnly&&
    !V.ui.adaptiveLights.lightState(lamps,k).shared).map(([,label])=>label);
  fittings.unplaced=(lamps,grouped)=>{
    if(!lamps?.recognition)return [];
    return Object.entries(labels()).filter(([k])=>{
      if(!lamps.recognition[k]?.missing||lamps.points[k]?.length)return false;
      const state=V.ui.adaptiveLights.lightState(lamps,k);
      return !state.shared&&(grouped===undefined||state.grouped===grouped);
    }).map(([,v])=>v);
  };
  V.ui.fittings=fittings;
})();
