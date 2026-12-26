// Build from source only. The optional desktop step registers the checked result.
(()=>{
  'use strict';
  const V=globalThis.VW,{$,btn,esc,tool,download,toast}=V.ui;
  const t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
  const tyreNote=(auto=false)=>auto?
    t('轮辐间有明显开孔或能看见刹车时，四轮保留模型原胎，避免游戏胎壁挡住刹车。其余轮组尝试使用游戏轮胎。','If the spokes reveal the brakes or leave broad openings, all four wheels keep their original tyres. Other wheels try game tyres.'):
    t('游戏胎壁可能挡住轮辐后的刹车，离线成品只显示轮毂和制动件。','Game sidewalls may hide the brakes. The offline build shows just the rims and brakes.');
  const options=rows=>rows.map(([v,title])=>'<option value="'+esc(v)+'">'+esc(title)+'</option>').join('');
  const field=(label,id,control)=>'<label for="nv-'+id+'">'+esc(label)+control+'</label>';
  const select=(label,id,rows)=>field(label,id,'<select id="nv-'+id+'">'+options(rows)+'</select>');
  const number=(label,id,min,max,step,value)=>field(label,id,'<input id="nv-'+id+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'" required>');
  // Keep lamp selections on the same source triangles in both directions.
  // A liner seam replaces one source triangle with fragments in two groups.
  V.ui.remapGroupedLamps=(areas,cuts,undo=false)=>{
    const rows=Object.values(areas).flatMap(area=>area.patches);
    const used=new Set(rows.flatMap(p=>p.parts.map(r=>r.id))),lookup=new Map(),stitched=new Set();
    const conflict=()=>{
      throw Object.assign(new Error(t('灯面选区包含前后门接缝处的切割面。请先在车灯设置中重选该灯面，再分组或撤销分组。',
        'The light selection includes a triangle split at the door seam. Redraw the light area before grouping or undoing grouping.')),
        {linerLampConflict:true});
    };
    for(const {id,n,spans,liners=[]} of cuts){
      const names=[id,...spans.map((_,i)=>id+'g'+(i+1))];
      if(!names.some(name=>used.has(name)))continue;
      const labels=new Uint8Array(n),indices=new Uint32Array(n),counts=names.map(()=>0);
      spans.forEach((runs,i)=>{
        for(let k=0;k<runs.length;k+=2)labels.fill(i+1,runs[k],runs[k]+runs[k+1]);
      });
      const seams=new Map(liners.map(row=>[row[0],row]));
      for(let i=0;i<n;i++){
        const row=seams.size&&seams.get(i);
        if(!row){indices[i]=counts[labels[i]]++;continue}
        const [front,rear]=V.model.cuts.linerTriangles(row);
        counts[row[1]]+=front.length/6;
        counts[row[2]]+=rear.length/6;
      }
      if(undo){
        // Zero is reserved for generated fragments with new barycentric bases.
        if(seams.size)stitched.add(id);
        const order=counts.map(size=>new Uint32Array(size));
        for(let i=0;i<n;i++)if(!seams.size||!seams.has(i))order[labels[i]][indices[i]]=i+1;
        names.forEach((name,j)=>lookup.set(name,i=>order[j][i]?[id,n,order[j][i]-1]:conflict()));
      }else lookup.set(id,i=>seams.has(i)?conflict():[names[labels[i]],counts[labels[i]],indices[i]]);
    }
    const updates=rows.map(patch=>{
      const parts=new Map();
      for(const row of patch.parts){
        const map=lookup.get(row.id);
        if(!map){parts.set(row.id,row);continue}
        const add=(i,edge)=>{
          const [id,count,index]=map(i);
          if(!parts.has(id))parts.set(id,{id,count,faces:[],edges:[]});
          const next=parts.get(id);
          if(edge)next.edges.push([index,edge]);else next.faces.push(index);
        };
        for(const i of row.faces)add(i);
        for(const [i,edge] of row.edges)add(i,edge);
      }
      // The restored children can interleave in source order.
      if(undo)for(const p of parts.values())if(stitched.has(p.id)){
        p.faces.sort((a,b)=>a-b);
        p.edges.sort((a,b)=>a[0]-b[0]);
      }
      return [...parts.values()];
    });
    rows.forEach((patch,i)=>{patch.parts=updates[i]});
  };
  function independent(session){
    let {file,source,model,digest}=session;
    const D=V.desktop,desktop=D?.available,installable=desktop&&typeof D.installIndependent==='function';
    const title=file.name.replace(/\.glb$/i,''),seed=title.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
    const defaultId=('vi_'+(seed||digest.slice(0,10))).slice(0,40);
    const a=t('自动识别','Auto'),root=$('#start-main'),original=model;
    const sounds=[['',t('未指定','Unspecified')],['default_car',t('通用汽车','Generic car')],
      ...(V.vehicles?.items??[]).map(v=>[v.id,v.name+' · '+v.id]).sort((a,b)=>a[1].localeCompare(b[1],'en'))];
    const classes=[['',t('随座舱选择','Match cabin')],...[['紧凑型','Compact'],['轿车','Sedan'],['SUV','SUV'],['双门轿跑','Coupe'],['肌肉车','Muscle'],['经典跑车','Sports classic'],['跑车','Sports'],['超级跑车','Super']].map(([zh,en],i)=>[String(i),t(zh,en)])];
    const joints=[['',a],['chassis',t('固定车身','Body')],['wheel_lf',t('左前轮','Front left wheel')],['wheel_rf',t('右前轮','Front right wheel')],
      ['wheel_lr',t('左后轮','Rear left wheel')],['wheel_rr',t('右后轮','Rear right wheel')],['steeringwheel',t('方向盘','Steering wheel')],
      ['door_dside_f',t('驾驶侧前门','Driver door')],['door_pside_f',t('乘客侧前门','Passenger door')],
      ['door_dside_r',t('驾驶侧后门','Rear driver side')],['door_pside_r',t('乘客侧后门','Rear passenger side')]];
    const groupLabels=new Map([
      ['body',t('车身','Body')],['hood',t('前盖','Front lid')],['trunk',t('后盖','Rear lid')],['wing',t('尾翼','Rear wing')],
      ['door_lf',t('左前门','Front left door')],['door_rf',t('右前门','Front right door')],
      ['door_lr',t('左后门','Rear left door')],['door_rr',t('右后门','Rear right door')],
      ['mirror_l',t('左后视镜','Left mirror')],['mirror_r',t('右后视镜','Right mirror')],
      ['wheel_lf',t('左前轮','Front left wheel')],['wheel_rf',t('右前轮','Front right wheel')],
      ['wheel_lr',t('左后轮','Rear left wheel')],['wheel_rr',t('右后轮','Rear right wheel')],
      ['lamp_lf',t('左前灯','Left headlight')],['lamp_rf',t('右前灯','Right headlight')],
      ['lamp_lr',t('左尾灯','Left taillight')],['lamp_rr',t('右尾灯','Right taillight')],
      ['lamp_front',t('前灯带 / 中置前灯','Centre front lamp or light bar')],['lamp_rear',t('尾灯带 / 中置尾灯','Centre rear lamp or light bar')],
      ['lights',t('其他车灯','Other lights')],['glass',t('玻璃','Glass')],['interior',t('内饰','Interior')],
      ['steering',t('方向盘','Steering wheel')],['seat_l',t('左前座','Front left seat')],
      ['seat_r',t('右前座','Front right seat')],['seat_rear',t('后排座椅','Rear seats')]
    ]);
    root.innerHTML=`<div class="nv" translate="no">
      <header class="choose-title">${tool('standalone-back',t('返回车型选择','Back'),'arrow-left')}<h1>${t('独立新增车辆','Independent vehicle')}</h1>
      <small>v${esc(V.version)} · ${t('正式版','Release')}</small></header>
      <div class="nv-layout"><section class="nv-main">
        <div class="source-view"><canvas id="car-preview"></canvas><span class="preview-label" id="nv-viewname"></span>
        <div class="preview-controls"><button type="button" class="button small" id="nv-reset">${t('重置视角','Reset view')}</button><span>${t('点选部件 · 拖动旋转 · 滚轮缩放','Pick · Orbit · Zoom')}</span></div></div>
        <div class="nv-views"><strong>${esc(title)}</strong><select id="nv-view" aria-label="LOD"><option value="source">${t('源模型','Source model')}</option></select></div>
        <div id="nv-report" role="status"></div>
      </section>
      <section class="nv-config">
        <h2>${t('车辆设置','Vehicle setup')}</h2><p>${t('从当前模型生成独立资源，不读取游戏内车辆。','Build from this model without loading a game vehicle.')}</p>
        <form id="nv-form">
          ${field(t('独立车型 ID','Vehicle ID'),'id','<input id="nv-id" required maxlength="48" pattern="[a-z0-9_]{1,48}" value="'+defaultId+'">')}
          ${installable?field(t('F4 菜单名称（可选）','F4 display name (optional)'),'name','<input id="nv-name" maxlength="160" placeholder="'+t('留空沿用已有名称或车型 ID','Leave blank to keep the current name or use the ID')+'">'):''}
          <div class="nv-two">
            ${select(t('车头方向','Forward axis'),'front',['+Z','-Z','+X','-X'].map(v=>[v,v]))}
            ${number(t('比例','Scale'),'scale',.001,1000,'any',1)}
            ${select(t('座舱','Cabin'),'cabin',[['coupe',t('双门双座','2 doors / 2 seats')],['sedan',t('四门四座','4 doors / 4 seats')],['suv',t('四座 SUV','4-seat SUV')]])}
            ${select(t('驾驶侧','Driving side'),'side',[['left',t('左舵','Left')],['right',t('右舵 · 动画未验证','Right · unverified')]])}
            ${select(t('车辆类别','Vehicle class'),'vehicleClass',classes)}
            ${number(t('质量 (kg)','Mass (kg)'),'massKg',100,25000,'any',1500)}
          </div>
          ${select(t('碰撞精度','Collision detail'),'physicsProfile',[['standard',t('标准','Standard')],['contour',t('精细轮廓','Contour')]])}
          ${select(t('外观来源','Appearance'),'appearance',[['source',t('原色图集','Source atlas')],['palette',t('近似车漆色','Closest paint colour')],['neutral',t('中性材质','Neutral materials')]])}
          ${select(t('轮胎来源','Tyres'),'tires',[['native',t('自动 · 保护轮辐开孔','Auto · protect spoke openings')],['game',t('游戏轮胎 + 模型轮毂','Game tyres + model rims')],['source',t('模型整轮','Complete model wheels')]])}
          <p id="nv-tyre-note">${tyreNote(true)}</p>
          ${select(t('车漆处理','Paint finish'),'paintMode',[['native',t('游戏主漆 + 保留其他原色','Game paint + source details')],['source',t('全部保留原色图集','Use the source atlas throughout')]])}
          <p id="nv-colour-note">${t('原色图集需要独立贴图组件，玻璃和车灯单独处理。','Source atlases require the texture component. Glass and lights are handled separately.')}</p>
          <div id="nv-paint-scope" class="nv-settings">
            <span id="nv-paint-count" role="status"></span>
            <button type="button" aria-pressed="false" id="nv-paint-highlight">${t('高亮主漆范围','Highlight paint')}</button>
            <span id="nv-paint-match" hidden><i id="nv-swatch-model"></i>${t('车身主色','Body colour')} → <i id="nv-swatch-game"></i>${t('游戏主漆','Game paint')} <span id="nv-match-code"></span></span>
          </div>
          <div id="nv-fittings"></div>
          <details id="nv-bindings" open><summary>${t('分件与绑定','Part bindings')}</summary>
          <div class="nv-groups">
            <div id="nv-group-start">
              <button type="button" id="nv-group-run" class="button light">${t('自动归类大件','Group major parts')}</button>
              <p>${t('先确认车头方向、座舱和驾驶侧。归类会保留手工绑定。','Check the forward axis, cabin and driving side first. Manual bindings are preserved.')}</p>
            </div>
            <div id="nv-group-panel" hidden>
              <div class="nv-settings"><strong id="nv-group-count" role="status"></strong><button type="button" id="nv-group-undo">${t('撤销自动分组','Undo grouping')}</button></div>
              <div class="nv-two">
                ${select(t('高亮大件','Highlight group'),'group',[])}
                ${select(t('整组绑定到','Bind whole group to'),'group-link',joints)}
              </div>
              <p>${t('撤销分组会还原归类前的分件和绑定，解锁车头方向、座舱和驾驶侧。','Undo to restore the previous parts and bindings and unlock the forward axis, cabin and driving side.')}</p>
            </div>
          </div>
          ${select(t('三维点选或从列表选择','Pick in 3D or select a part'),'part',[])}
          <div id="nv-individual">
            ${select(t('此分件归属','Move this part to'),'move',[['',t('选择分件','Select a part')],...groupLabels])}
            ${select(t('单件绑定到','Bind this part to'),'binding',joints)}
          </div>
          ${select(t('此分件的车漆','Paint for this part'),'paint-part',[['',a],['yes',t('加入主漆','Use game paint')],['no',t('保留原色','Keep source colour')]])}
          ${select(t('导出时的面朝向','Export face orientation'),'winding',[['',t('跟随轮面检查','Use wheel settings')],['reverse',t('反转此分件的面和法线','Reverse faces and normals for this part')]])}
          <div class="nv-settings" id="nv-splitting"><button type="button" id="nv-split">${t('拆开不相连的网格','Split loose parts')}</button><button type="button" id="nv-undo">${t('撤销上次拆分','Undo last split')}</button></div>
          ${select(t('轮面检查','Wheel face check'),'wheelMode',[['',t('自动修复胎面和双面轮盖','Repair treads and double-sided wheel covers')],['inspect',t('只检查，不自动修复','Check only')]])}
          ${select(t('右轮挂载方向','Right wheel mounting'),'rightMount',[['game',t('补偿游戏右轮旋转','Compensate for game rotation')],['source',t('保留源模型方向','Keep source orientation')]])}
          </details>
          <div id="nv-motor-bar">
            <div class="od-switch" role="group" aria-label="${t('动力类型','Power source')}">
              <button type="button" id="nv-ice">${t('燃油车','Combustion')}</button>
              <button type="button" id="nv-ev">${t('纯电车','Electric')}</button>
            </div>
            <div class="nv-two">
              ${field(t('搜索声浪','Find audio'),'audioSearch','<input id="nv-audioSearch" type="search" autocomplete="off" placeholder="'+t('车型或 ID','Vehicle or ID')+'">')}
              ${select(t('原生声浪','Engine audio'),'audioName',sounds)}
            </div>
            <p id="nv-audio-note"></p>
          </div>
          <details id="nv-power-panel"><summary>${t('动力与传动','Powertrain')}</summary>
            <div id="nv-power"></div>
          </details>
          <details><summary>${t('操控参数','Handling')}</summary><div class="nv-two">
          ${number(t('制动力','Brake force'),'brake',.05,2,'any',.4)}
          ${number(t('转向角 (rad)','Steering lock (rad)'),'steeringLock',.1,1.2,'any',.6)}
          ${number(t('引擎惯量','Engine inertia'),'engineInertia',.05,5,'any',.25)}
          ${number(t('悬挂偏移 (m)','Ride height Δ (m)'),'suspensionRaise',-.2,.25,'any',0)}
          </div></details>
          <details id="nv-doors"><summary>${t('车门开合、座椅与铰链','Door motion, seats and hinges')}</summary>
          <div class="nv-two">
            ${select(t('前门开合方式','Front door style'),'doorMode',[['auto',a],['side',t('普通侧开','Side hinged')],['butterfly',t('蝶翼上掀','Butterfly')]])}
            ${select(t('预览车门','Preview door'),'doorSide',[['leftDoor',t('左前门','Front left')],['rightDoor',t('右前门','Front right')],
              ['leftRear',t('左后门','Rear left')],['rightRear',t('右后门','Rear right')]])}
          </div>
          <div id="nv-door-tools"></div>
          <div id="nv-door-edges" hidden></div>
          <p>${t('单位为米，原点在车身包围盒中心，X 向右、Y 向前、Z 向上。每行填三个坐标，用逗号分隔。留空时按几何估算。','Metres from the bounding-box centre. X right, Y forward, Z up. Use three comma-separated numbers or leave empty for an estimate.')}</p>
          <p>${t('座位留空时，按坐垫和靠背自动定位。手动坐标优先。','Leave seats blank to fit the cushion and backrest. Manual coordinates take priority.')}</p>
          <select aria-label="Anchor" id="nv-pick"></select>
          <div class="nv-two" id="nv-anchors"></div></details>
          <div class="nv-settings"><button type="button" id="nv-save">${t('保存设置','Save settings')}</button><button type="button" id="nv-import">${t('载入设置','Load settings')}</button><input type="file" hidden accept=".json" id="nv-load"></div>
          ${installable?`<div class="nv-auto">
            <label><input id="nv-auto" type="checkbox" checked aria-describedby="nv-auto-note">${t('生成后自动加入车库','Add to My Garage after building')}</label>
            <p id="nv-auto-note">${t('请先退出游戏。将启用这辆车并更新相同 ID 的独立车。','Close the game first. Enables this car and updates the same ID.')}</p>
          </div>`:''}
          <button id="nv-run" type="submit" class="button primary">${t('生成并检查三档模型','Build and check all tiers')}</button>
          ${installable?`<div id="nv-delivery" hidden>
            <p id="nv-status" role="status"></p>
            <button type="button" class="button light block" id="nv-review" hidden>${t('去分件检查绑定','Open Parts to check bindings')}</button>
            <button type="button" class="button light block" id="nv-install" hidden></button>
            ${btn('desktop:settings',t('检查 VISE 配置','Check VISE settings'),'settings-2','light block','id="nv-vise" hidden')}
            ${btn('desktop:launcher',D.launcherAction(D.setup?.profile,'open'),'play','light block','id="nv-launch" hidden')}
          </div>`:''}
          ${desktop?btn('desktop:garage',t('打开我的车库','Open My Garage'),'car','light block','id="nv-garage"'):''}
          <button type="button" id="nv-export" class="button subtle" hidden>${t('导出独立车辆包','Export independent bundle')}</button>
          <div id="nv-shared" hidden><div class="nv-settings"><button type="button" id="nv-check">${t('可选 · 用 data.rpf 验证操控表','Optional · Check handling with data.rpf')}</button></div>
          <input type="file" hidden accept=".rpf" id="nv-data"><p role="status" id="nv-checked"></p>
          <div class="nv-settings" id="nv-registration" hidden><button type="button" id="nv-link">${t('可选 · 只读预演车辆注册','Optional · Check registration')}</button></div>
          <p id="nv-linked" role="status"></p></div>
          <p>${t('独立 ZIP 包含模型资源和制作设置。请另存源 GLB，便于日后修改。','The standalone ZIP includes generated resources and settings. Keep the original GLB for future edits.')}</p>
        </form>
      </section></div></div>`;
    let studio;
    const srcEdits=(preview=true)=>el('view').value==='source'?studio?.look?.edits(preview)||Object.fromEntries([...removed].map(id=>[id,{hidden:true}])):{};
    const host=root.querySelector('.nv');
    const el=id=>host.querySelector('#nv-'+id),form=el('form'),part=el('part'),binding=el('binding'),report=el('report');
    let viewer,result,fittings,doors,bindings={},splits=[],closed=false,working=false,reversed=new Set();
    const group=el('group'),groupLink=el('group-link'),move=el('move');
    const paint=V.native3engine.paint,paintPart=el('paint-part'),paintHighlight=el('paint-highlight');
    let paintParts={},paintIds=[],paintPrimary=null,showPaint=false;
    el('paintMode').value='native';el('tires').value='native';
    if(model.bounds&&!session.independentDraft&&!session.project&&!session.garage)
      el('scale').value=V.model.vehicleSize.unit(model.bounds)??1;
    let grouping=null,beforeGrouping=null,groupOf=new Map(),groupByKey=new Map(),filterKey='';
    // Keep the complete partition and its assignments in the recipe. Only the
    // working view and build settings omit removed IDs. Bounds stay in the
    // original GLB frame so removing an extremity never moves the other parts.
    let removed=new Set(),visible=model;
    const kept=id=>!removed.has(id);
    const activeMap=map=>removed.size?Object.fromEntries(Object.entries(map).filter(([id])=>kept(id))):map;
    const activeGroup=g=>g&&removed.size?{...g,ids:g.ids.filter(kept)}:g;
    const edgeControl=V.ui.doorEdgeControl?.({el,groupLabels,viewer:()=>viewer,locked:()=>working||closed,
      pause:()=>doors?.pause?.(),change:()=>invalidate()});
    function scanDoorEdges(saved){
      // Restore can precede the form fields. The saved grouping owns the axes.
      edgeControl?.scan(visible,grouping&&{front:grouping.front,rightHandDrive:grouping.rightHandDrive,
        cabin:grouping.cabin,bindings:activeMap(bindings),grouping},saved);
    }
    const sourceState=()=>({model:visible,settings:{...groupingParams(),scale:Number(el('scale').value),grouping,
      reverseFaces:[...reversed].filter(kept),bindings:activeMap(bindings),doorMode:el('doorMode').value,...edgeControl?.settings()}});
    function activeAreas(areas){
      if(!areas||!removed.size)return areas;
      const next={};
      for(const [name,area] of Object.entries(areas)){
        const patches=area.patches.map(p=>({...p,parts:p.parts.filter(r=>kept(r.id))})).filter(p=>p.parts.length);
        if(patches.length)next[name]={...area,patches};
      }
      return next;
    }
    function changeRemoval(id,hide){
      if(working||closed||part.disabled||!model.parts.some(p=>p.id===id))return;
      if(hide&&(id!==part.value||removed.has(id)||visible.parts.length<=1)||!hide&&!removed.has(id))return;
      removed=new Set(removed);
      if(hide)removed.add(id);else removed.delete(id);
      invalidate();groupControls();refreshPaint();selectPart(hide?'':id);
    }
    // The largest section keeps the old ID when split. On merge never let
    // that ID accidentally suppress its visible siblings.
    function mergeRemoved(families){
      const next=new Set(removed);
      let partial=false;
      for(const [id,ids] of families){
        const count=ids.filter(child=>next.delete(child)).length;
        if(count&&count===ids.length)next.add(id);
        else if(count)partial=true;
      }
      if(partial&&!confirm(t('合并会恢复其中已删除的部分。继续吗？','Merging will restore the deleted sections of this part. Continue?')))return;
      return next;
    }
    const auto=installable?el('auto'):null;
    if(auto){
      // Never let a settings file opt a user into writing their garage.
      auto.checked=session.autoGarage!==false;
      auto.onchange=()=>{
        session.autoGarage=auto.checked;
        el('run').textContent=auto.checked?t('生成并加入车库','Build and add to garage'):t('生成并检查三档模型','Build and check all tiers');
        el('auto-note').hidden=!auto.checked;
      };
      auto.onchange();
    }
    const anchors=[['driver',t('主驾座位','Driver seat')],['passenger',t('副驾座位','Passenger seat')],['steering',t('方向盘中心','Steering centre')],
      ['leftDoorA',t('左前门轴 A','Left front A')],['leftDoorB',t('左前门轴 B','Left front B')],['rightDoorA',t('右前门轴 A','Right front A')],['rightDoorB',t('右前门轴 B','Right front B')],
      ['handleD',t('驾驶侧门把手','Driver handle')],['handleP',t('乘客侧门把手','Passenger handle')],
      ['rearD',t('主驾侧后座','Rear driver side')],['rearP',t('副驾侧后座','Rear passenger side')],
      ['leftRearA',t('左后门轴 A','Left rear A')],['leftRearB',t('左后门轴 B','Left rear B')],['rightRearA',t('右后门轴 A','Right rear A')],['rightRearB',t('右后门轴 B','Right rear B')],
      ['handleDR',t('驾驶侧后门把手','Rear driver handle')],['handlePR',t('乘客侧后门把手','Rear passenger handle')]];
    const pick=el('pick');
    el('doorMode').value='auto';
    el('doorSide').value='leftDoor';
    el('anchors').innerHTML=anchors.map(([id,label])=>field(label,id,'<input id="nv-'+id+'" placeholder="x, y, z">')).join('');
    const fields=['id','front','scale','cabin','side','massKg','physicsProfile','brake','steeringLock','engineInertia','suspensionRaise'];
    const ids=[...fields,'vehicleClass','audioName','wheelMode','rightMount','appearance','tires','paintMode','doorMode',...anchors.map(x=>x[0])];
    function cabin(){
      const count=el('cabin').value==='coupe'?9:anchors.length;
      const coupe=count===9;
      const side=el('doorSide');
      if(coupe&&side.value.endsWith('Rear'))side.value=side.value.replace('Rear','Door');
      for(const option of side.options)if(option.value.endsWith('Rear'))option.hidden=option.disabled=true;
      for(const menu of [move,binding,groupLink])for(const option of menu.options)
        if(/^door_(?:[lr]r|[dp]side_r)$/.test(option.value))option.disabled=option.hidden=coupe;
      pick.innerHTML=options([['',t('在模型上取点 · 选择位置','Pick on model · select an anchor')],...anchors.slice(0,count)]);
      anchors.forEach(([id],i)=>{el(id).parentElement.hidden=i>=count;el(id).disabled=i>=count});
      mark();
    }
    function mark(){
      doors?.clear();
      fittings?.clear();
      if(!viewer)return;
      for(const [id] of anchors)el(id).classList.toggle('nv-active',id===pick.value);
      if(!pick.value){highlightGroup();return}
      const key=pick.value,label=pick.selectedOptions[0].text;
      el('viewname').textContent=t('点击模型表面 · ','Pick a point · ')+label;
      viewer.assist({throughGlass:!/^(left|right)(Door|Rear)[AB]$/.test(key),pickPoint:(_,point)=>{
        if(working||closed)return;
        try{
          const coords=V.native3engine.coordinates(model.bounds,el('front').value,Number(el('scale').value));
          const p=coords.convert(point);el(key).value=p.map(v=>v.toFixed(4)).join(', ');
          invalidate();pick.value='';mark();viewer.assist({markers:[{point:coords.local(p),label}]});
          el('viewname').textContent=label+' · '+el(key).value;
        }catch(e){toast(e.message,true)}
      }});
    }
    pick.onchange=mark;el('cabin').onchange=cabin;
    el('anchors').parentElement.ontoggle=()=>{if(!el('anchors').parentElement.open){pick.value='';mark()}};
    function newModel(next,keys,nextBindings,nextReversed,nextPaint,nextGrouping=null,previous=null,nextRemoved=removed,edgeSettings={}){
      fittings?.modelChanged?.(next);
      reversed=nextReversed;
      invalidate();model=next;splits=keys;bindings=nextBindings;paintParts=nextPaint||{};grouping=nextGrouping;beforeGrouping=previous;removed=nextRemoved;
      edgeControl?.loaded(false);
      groupControls(edgeSettings);
      refreshPaint();
      show(grouping?.groups.find(g=>g.ids.some(kept))?.key);
    }
    const groupingParams=()=>({front:el('front').value,cabin:el('cabin').value,rightHandDrive:el('side').value==='right'});
    function groupControls(edgeSettings){
      const grouped=!!grouping;
      visible=model;
      if(removed.size){
        const parts=model.parts.filter(p=>kept(p.id));
        visible=Object.assign(Object.create(model),{parts,
          vertices:parts.reduce((n,p)=>n+p.vertices,0),triangles:parts.reduce((n,p)=>n+p.triangles,0)});
      }
      for(const id of ['front','side','cabin'])el(id).disabled=grouped;
      el('group-start').hidden=grouped;el('group-panel').hidden=!grouped;
      el('splitting').hidden=grouped;move.parentElement.hidden=!grouped;
      el('individual').classList.toggle('nv-two',grouped);
      groupByKey=new Map(grouping?.groups.map(g=>[g.key,g]));
      groupOf=new Map();
      for(const {key,ids} of groupByKey.values())for(const id of ids)groupOf.set(id,key);
      scanDoorEdges(edgeSettings);
      filterKey=null;
      if(!grouped)return;
      const groups=[...groupLabels].filter(([key])=>groupByKey.get(key)?.ids.some(kept));
      const n=groups.length,m=visible.parts.length;
      el('group-count').textContent=t(n+' 组 · '+m+' 个分件',n+(n===1?' group':' groups')+' · '+m+(m===1?' part':' parts'));
      if(grouping.sideSeams===1)el('group-count').textContent+=grouping.version===2?
        t(' · 已沿门缝分开内衬，请检查四门',' · Liners split at the seams. Check all four doors.'):
        t(' · 按接缝识别四门，请检查窗框和内衬',' · Four doors detected by seams. Check the frames and liners.');
      group.innerHTML=options([['',t('全部分件','All parts')],...groups
        .map(([key,name])=>[key,name+' · '+activeGroup(groupByKey.get(key)).ids.length])]);
    }
    function highlightGroup(){
      doors?.clear();
      fittings?.clear();
      if(showPaint&&!part.disabled){
        viewer?.assist({front:el('front').value,ids:[...paintIds,...(studio?.look?.extraIds?.()||[])]});
        el('viewname').textContent=el('paint-count').textContent;
        return;
      }
      const g=host.dataset?.active==='paint'?null:activeGroup(groupByKey.get(group.value));
      const inParts=host.dataset?.active==='parts';
      const single=inParts&&part.value;
      if(inParts||host.dataset?.active==='paint')viewer?.assist({front:el('front').value,ids:single?[single]:g?.ids,
        onHover:inParts?studio?.partHover:undefined});
      else viewer?.assist(g?{ids:g.ids}:null);
      if(viewer)el('viewname').textContent=single||(g?groupLabels.get(g.key)+' · '+g.ids.length:el('view').selectedOptions[0].text);
      if(inParts)studio?.posePartDoor?.();
    }
    function paintEnabled(){
      const mode=el('appearance').value;
      return !!paint&&(mode==='palette'||mode==='source'&&el('paintMode').value==='native');
    }
    function paintInput(p){
      return {...p,paintable:p.paintable??V.model.isPaintable?.(p,{role:p.role}),link:bindings[p.id]||p.link||'chassis'};
    }
    function paintSelection(){
      const p=part.value&&model.parts.find(q=>q.id===part.value);
      paintPart.disabled=!paintEnabled()||!p||!(paint.eligible(paintInput(p))||studio?.look?.canTint?.(p));
      paintPart.value=paintPart.disabled||!Object.hasOwn(paintParts,p.id)?'':paintParts[p.id]?'yes':'no';
      paintHighlight.disabled=part.disabled||!viewer||!paintIds.length;
      if(paintHighlight.disabled)showPaint=false;
      paintHighlight.textContent=showPaint?t('取消高亮','Clear highlight'):t('高亮主漆范围','Highlight paint');
      paintHighlight.setAttribute?.('aria-pressed',String(showPaint));
    }
    function showPaintMatch(color){
      const primary=paintIds.length&&(color||paintPrimary);
      el('paint-count').textContent=t('主漆范围','Game paint')+' · '+paintIds.length+' / '+visible.parts.length+(primary?' · '+primary:'');
      const matched=primary&&paint.nearest(primary).rgb;
      el('paint-match').hidden=!matched;
      if(matched){
        el('match-code').textContent=matched;
        el('swatch-model').setAttribute?.('style','background-color:'+primary);
        el('swatch-game').setAttribute?.('style','background-color:'+matched);
      }
    }
    function refreshPaint(){
      const active=paintEnabled(),was=showPaint;
      el('paintMode').parentElement.hidden=el('appearance').value!=='source';
      paintPart.parentElement.hidden=el('paint-scope').hidden=!active;
      const {ids,primary}=active?paint.select(visible.parts.map(paintInput),activeMap(paintParts)):{ids:[]};
      paintIds=ids;paintPrimary=primary||null;
      showPaintMatch(studio?.look?.color());
      paintSelection();
      if(studio&&!part.disabled){
        viewer?.sync(srcEdits(),null);
        studio.look?.rescan?.();
      }
      if(was&&!pick.value&&!part.disabled)highlightGroup();
    }
    paintHighlight.onclick=()=>{
      if(working||closed||paintHighlight.disabled)return;
      pick.value='';showPaint=!showPaint;paintSelection();mark();
    };
    paintPart.onchange=()=>{
      if(working||closed||paintPart.disabled||!part.value)return;
      if(paintPart.value==='')delete paintParts[part.value];
      else paintParts[part.value]=paintPart.value==='yes';
      invalidate();refreshPaint();
    };
    function commonLink(g){
      g=activeGroup(g);
      if(!g.ids.length)return null;
      const first=bindings[g.ids[0]]||'';
      return g.ids.every(id=>(bindings[id]||'')===first)?first:null;
    }
    function refreshLink(){
      const g=groupByKey.get(group.value),link=g?commonLink(g):'';
      groupLink.disabled=!g||part.disabled;
      const allowed=grouping?.cabin==='coupe'?joints.filter(([id])=>!/^door_[dp]side_r$/.test(id)):joints;
      groupLink.innerHTML=(link===null?'<option disabled value="mixed">'+t('多种绑定','Mixed bindings')+'</option>':'')+options(allowed);
      groupLink.value=link??'mixed';
    }
    function setLink(id,link){
      if(link)bindings[id]=link;else delete bindings[id];
    }
    function preserveLamps(model,cuts,undo=false){
      const data=fittings?.read();
      if(!data||!cuts.length||!data.lampAreas&&!data.lampCovers?.parts)return;
      if(data.lampAreas)V.ui.remapGroupedLamps(data.lampAreas,cuts,undo);
      V.ui.adaptiveLights.mapGroups(data.lampCovers,cuts,undo);
      fittings.check({...data,values:{front:el('front').value,scale:el('scale').value}},model);
      fittings.restore(data);
    }
    function groupParts(){
      if(grouping)return;
      const saved={bindings:{...bindings},reverseFaces:[...reversed],paintParts:{...paintParts}};
      const out=V.model.groupModel(original,{...groupingParams(),splits:[...splits],bindings:{...bindings},reverseFaces:[...reversed]});
      const inherited={...paintParts},hidden=new Set(removed);
      for(const {id,spans} of out.grouping.cuts)spans.forEach((_,i)=>{
        const child=id+'g'+(i+1);
        if(Object.hasOwn(paintParts,id))inherited[child]=paintParts[id];
        if(removed.has(id))hidden.add(child);
      });
      preserveLamps(out.model,out.grouping.cuts);
      newModel(out.model,splits,out.bindings,new Set(out.reverseFaces),inherited,out.grouping,saved,hidden);
    }
    // The same assignments must feed the viewer, the build and any saved
    // project. A hand-bound or unusual source can still be built if the
    // geometric classifier cannot partition it.
    function prepareMotion(building=false){
      try{groupParts()}
      catch(e){
        if(e.linerLampConflict){
          if(building)throw e;
          return e.message;
        }
        return t('未能自动整理零件，请检查分件绑定。','Could not group parts. Check assignments. ') +V.i18n.text(e.message);
      }
    }
    el('group-run').onclick=async()=>{
      if(working||closed||grouping||part.disabled)return;
      const button=el('group-run'),label=button.textContent;
      lock(true);button.textContent=t('正在归类…','Grouping…');
      try{
        await new Promise(r=>setTimeout(r,20));
        if(closed)return;
        groupParts();
      }catch(e){toast(V.i18n.text(e.message),true)}
      finally{lock(false);button.textContent=label}
    };
    el('group-undo').onclick=()=>{
      if(working||closed||!grouping)return;
      try{
        const previous=V.model.splitParts(original,splits);
        const hidden=mergeRemoved(grouping.cuts.map(({id,spans})=>[id,[id,...spans.map((_,i)=>id+'g'+(i+1))]]));
        if(!hidden)return;
        preserveLamps(previous,grouping.cuts,true);
        newModel(previous,splits,beforeGrouping.bindings,new Set(beforeGrouping.reverseFaces),beforeGrouping.paintParts,null,null,hidden);
      }
      catch(e){toast(V.i18n.text(e.message),true)}
    };
    group.onchange=()=>{if(!part.disabled){showPaint=false;selectPart('',group.value)}};
    groupLink.onchange=()=>{
      const g=groupByKey.get(group.value);
      if(!g||groupLink.disabled||!joints.some(([key])=>key===groupLink.value))return;
      for(const id of g.ids)if(kept(id))setLink(id,groupLink.value);
      binding.value=bindings[part.value]||'';refreshLink();scanDoorEdges();invalidate();refreshPaint();
    };
    move.onchange=()=>{
      const id=part.value,key=move.value,source=groupByKey.get(groupOf.get(id));
      if(!source||move.disabled||source.key===key||!groupLabels.has(key)){move.value=source?.key||'';return}
      const target=groupByKey.get(key);
      // Match an explicit group override. For new or mixed groups use the suggested joint.
      const link=(target&&commonLink(target))??V.model.groupLink(key,grouping.rightHandDrive);
      const groups=grouping.groups.map(g=>g===source?{...g,ids:g.ids.filter(p=>p!==id)}:
        g===target?{...g,ids:[...g.ids,id]}:g).filter(g=>g.ids.length);
      if(!target)groups.push({key,ids:[id]});
      grouping={...grouping,groups};setLink(id,link);
      groupControls();selectPart(id);invalidate();refreshPaint();
    };
    function changeSplit(undo){
      if(grouping)return;
      try{
        const key=undo?splits.at(-1):part.value;
        if(!key||!original.parts.some(x=>x.id===key))return;
        const keys=undo?splits.slice(0,-1):splits.concat(key),next=V.model.splitParts(original,keys);
        if(!undo&&next.parts.length<=model.parts.length)throw Error(t('该网格只有一个相连区域。','This mesh has one connected region.'));
        const keep={},colours={};
        for(const p of next.parts){
          const v=bindings[p.id]||bindings[p.sourceId];if(v)keep[p.id]=v;
          const colour=paintParts[p.id]??paintParts[p.sourceId];if(typeof colour==='boolean')colours[p.id]=colour;
        }
        if(undo){
          const previous=new Set(model.parts.filter(p=>p.sourceId===key).map(p=>bindings[p.id]));
          if(previous.size===1&&[...previous][0])keep[key]=[...previous][0];
        }
        const flipped=new Set(next.parts.filter(p=>reversed.has(p.id)||reversed.has(p.sourceId)).map(p=>p.id));
        if(undo){
          const children=model.parts.filter(p=>p.sourceId===key);
          if(children.length&&children.every(p=>reversed.has(p.id)))flipped.add(key);
          const choices=new Set(children.map(p=>paintParts[p.id]));
          if(choices.size===1&&typeof paintParts[children[0].id]==='boolean')colours[key]=paintParts[children[0].id];
        }
        const hidden=undo?mergeRemoved([[key,model.parts.filter(p=>p.sourceId===key).map(p=>p.id)]]):removed;
        if(!hidden)return;
        newModel(next,keys,keep,flipped,colours,null,null,hidden);selectPart(undo&&kept(key)?key:visible.parts.find(p=>p.sourceId===key)?.id);
      }catch(e){toast(e.message,true)}
    }
    el('split').onclick=()=>changeSplit(false);el('undo').onclick=()=>changeSplit(true);
    function selectPart(id,key=groupOf.get(id)||''){
      if(removed.has(id)){id='';key=''}
      fittings?.close();
      if(grouping&&pick.value){pick.value='';mark()}
      group.value=key;group.disabled=part.disabled;
      el('group-run').disabled=part.disabled;
      if(filterKey!==key){
        filterKey=key;
        const parts=key?visible.parts.filter(p=>groupOf.get(p.id)===key):visible.parts;
        part.innerHTML=options([['',t('选择分件','Select a part')],...parts.map(p=>[p.id,p.id+' · '+p.name+' · '+p.material])]);
      }
      part.value=id||'';binding.disabled=!part.value;
      el('split').disabled=!!grouping||!part.value||!original.parts.some(p=>p.id===part.value);
      el('undo').disabled=!!grouping||part.disabled||!splits.length;
      binding.value=bindings[part.value]||'';
      move.disabled=!part.value||!grouping;move.value=groupOf.get(part.value)||'';
      el('winding').disabled=!part.value;
      el('winding').value=reversed.has(part.value)?'reverse':'';
      paintSelection();
      viewer?.sync(srcEdits(),host.dataset?.active==='paint'?null:part.value||null);
      if(!part.disabled)studio?.look?.preview?.();
      if(grouping)refreshLink();
      if(grouping||showPaint||host.dataset?.active==='parts')highlightGroup();
    }
    function show(initialGroup=''){
      const layer=el('view').value,src=layer==='source';
      if(!src&&!result)return;
      doors?.clear();fittings?.clear();
      pick.value='';pick.disabled=!src||!viewer;viewer?.assist(null);
      if(src)viewer?.load(model);
      else{
        const [suffix,level]=layer.split('/');
        const data=result.files['models/'+result.summary.id+suffix+'.zft'];
        viewer?.load(V.ui.buildPreview(result,data.buffer,Number(level)),'native');
      }
      edgeControl?.loaded(src);
      el('viewname').textContent=el('view').selectedOptions[0].text;
      part.disabled=!src;selectPart('',initialGroup);
    }
    groupControls();refreshPaint();
    try{
      viewer=V.viewer.create($('#car-preview'),(id,faceIndex)=>{
        if(!part.disabled&&!working){selectPart(id);studio?.picked(id,groupOf.get(id),faceIndex)}
      },inside=>studio?.cockpitChanged(inside));
      show();
    }
    catch(e){viewer?.dispose();viewer=null;el('viewname').textContent=t('无法显示 3D，仍可用列表编辑','3D unavailable. Use the list to edit.')}
    const power=V.ui.power?.(el('power'),()=>invalidate());
    // Store the source separately. The manual inputs, including EV/ICE,
    // audio and transmission settings, remain an independent project draft.
    let stockSource=null;
    function stockChoice(source,manualSound){
      if(source===undefined)return null;
      const c=V.stockPower.cars.find(c=>c.id===source?.id);
      if(!c||typeof source.sound!=='boolean')throw Error(t('无法识别原车参数来源。','Unknown stock settings source.'));
      if(!source.sound&&!canKeepSound(c,manualSound))
        throw Error(t('动力类型不同，请勾选「随原车声浪」。','Choose Use stock sound to match the power source.'));
      return {id:c.id,sound:source.sound};
    }
    function canKeepSound(c,audio=el('audioName').value){
      return c.type==='ev'?V.native3engine.powertrain.electricSounds.includes(audio):
        !V.stockPower.cars.some(x=>x.id===audio&&x.type==='ev');
    }
    function applyStock(id,options){
      if(id===null){stockSource=null;return}
      stockSource=stockChoice({id,sound:options.sound},el('audioName').value);
    }
    const activeSound=()=>stockSource?.sound?stockSource.id:el('audioName').value;
    function soundOptions(selected){
      const query=el('audioSearch').value.trim(),current=typeof selected==='string'?selected:el('audioName').value;
      const ev=power?.isEV?.(),motors=V.native3engine.powertrain.electricSounds??['neon','raiden'];
      const matches=query?new Set(V.vehicles.search(query).map(row=>row.id)):null;
      const rows=sounds.filter(([k])=>(!ev||motors.includes(k))&&(!matches||!k||matches.has(k)||k===current||k==='default_car'));
      el('audioName').innerHTML=options(rows);
      for(const option of el('audioName').options)option.disabled=!ev&&motors.includes(option.value)&&option.value!==current;
      el('audioName').value=current;
      el('audioSearch').parentElement.hidden=!!ev;
      el('motor-bar').classList.toggle('is-ev',!!ev);
      for(const k of ['ev','ice'])el(k).setAttribute('aria-pressed',String((k==='ev')===!!ev));
      el('audio-note').textContent=matches?rows.filter(([id])=>matches.has(id)).length+t(' 个匹配车型，选择后生效。',' matches. Select a vehicle to apply.'):
        ev?t('单挡电驱 · 在游戏中使用所选电机声浪。','Single-speed drive · The game uses the selected motor audio.'):
        t('入库时关联原车音频。部分车型共用声浪或没有引擎声。','Links original vehicle audio on install. Some vehicles share audio or have no engine sound.');
    }
    for(const key of ['ice','ev'])el(key).onclick=()=>{
      if(closed||working||!power||power.isEV()===(key==='ev'))return;
      try{
        const sound=power.switchType(key,el('audioName').value);
        el('audioSearch').value='';soundOptions(sound);invalidate();
      }catch(e){toast(V.i18n.text(e.message),true)}
    };
    el('audioSearch').oninput=soundOptions;
    el('audioSearch').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();el('audioName').focus()}};
    soundOptions();
    fittings=V.ui.fittings?.(el('fittings'),{
      canvas:$('#car-preview'),
      viewer:()=>viewer,locked:()=>working||closed,change:()=>invalidate(),release:highlightGroup,
      source:sourceState,activeAreas,activeMap,edits:srcEdits,lensTint:()=>studio?.look?.lensTint?.(),front:()=>el('front').value,
      start(){
        doors?.clear();
        pick.value='';showPaint=false;
        if(el('view').value!=='source'){el('view').value='source';show()}
        paintSelection();viewer?.sync(srcEdits(),null);
      },
      label:text=>{el('viewname').textContent=text}
    });
    doors=V.ui.doorEditor?.({el,viewer,coordinates,edgeControl,locked:()=>working||closed,
      source:sourceState,
      start(){
        pick.value='';showPaint=false;fittings?.clear();
        if(el('view').value!=='source'){el('view').value='source';show()}
        paintSelection();viewer?.sync(srcEdits(),null);
      },
      change:()=>invalidate(),release:highlightGroup});
    el('view').onchange=()=>show();el('reset').onclick=()=>studio?studio.view('editor'):viewer?.view('editor');
    part.onchange=()=>selectPart(part.value,part.value?groupOf.get(part.value)||'':group.value);
    el('winding').onchange=()=>{
      if(!part.value)return;
      if(el('winding').value==='reverse')reversed.add(part.value);else reversed.delete(part.value);
      invalidate();
    };
    binding.onchange=()=>{if(part.value){setLink(part.value,binding.value);if(grouping)refreshLink();scanDoorEdges();invalidate();refreshPaint()}};
    function dirty(value){
      if(closed)return;
      session.independentDirty=value;
      V.desktop?.dirty?.(value);
    }
    function invalidate(edited=true){
      if(edited){dirty(true);studio?.record()}
      studio?.clearOutput();
      result=null;el('export').hidden=true;report.textContent='';
      if(installable)el('delivery').hidden=true;
      el('shared').hidden=true;el('checked').textContent='';el('linked').textContent='';
      const reset=el('view').value!=='source';el('view').length=1;if(reset)show();
    }
    form.oninput=e=>{
      if(studio&&e.target.closest('[data-os-input],#nv-cabin-tools,#nv-quick-tune'))return;
      if(e.target===el('audioSearch')||el('fittings').contains?.(e.target)||e.target===el('doorSide')||
        el('door-tools').contains?.(e.target)||el('door-edges').contains?.(e.target))return;
      if(installable&&e.target===el('name')){
        dirty(true);
        if(result)offerInstall();studio?.record();
        return;
      }
      if(![part,binding,group,groupLink,move,pick,paintPart,el('load'),el('data'),auto].includes(e.target)){invalidate();mark()}
    };
    function coordinates(key){
      const val=el(key).value.trim();if(!val||el(key).disabled)return;
      const v=val.split(/[,，\s]+/).map(Number);
      if(v.length!==3||v.some(x=>!Number.isFinite(x)||Math.abs(x)>4))throw Error(t('坐标无效，请填写三个数字。','Enter three coordinates in metres.'));
      return v;
    }
    function settings(){
      const hinges={};
      if(grouping)checkAlignment(grouping,groupingParams());
      for(const key of ['leftDoor','rightDoor','leftRear','rightRear']){
        const a=coordinates(key+'A'),b=coordinates(key+'B');
        if(!!a!==!!b)throw Error(t('每根转轴需要 A、B 两点。','Each hinge needs points A and B.'));
        if(a)hinges[key]={a,b};
      }
      const params=Object.fromEntries(fields.map(key=>[key,el(key).type==='number'?Number(el(key).value):el(key).value]));
      if(el('doorMode').value&&el('doorMode').value!=='auto')params.doorMode=el('doorMode').value;
      if(grouping)Object.assign(params,{grouping},edgeControl?.settings());
      if(el('vehicleClass').value!=='')params.vehicleClass=Number(el('vehicleClass').value);
      if(el('audioName').value)params.audioName=el('audioName').value;
      params.appearance=el('appearance').value||'neutral';
      if(params.appearance==='source'){
        const choices=studio?.look?.cabinOverrides?.();
        if(choices?.length)params.cabinOverrides=choices;
      }
      const tint=studio?.look?.lensTint?.();
      if(tint)params.lensTint=tint;
      const finish=studio?.look?.finish?.();
      if(finish&&paintEnabled()&&paintIds.length)params.bodyFinish=finish;
      // Legacy projects saved the original default as 'native'. Apply the
      // guard on rebuild and let the user explicitly request the old fit.
      params.tires=el('tires').value==='source'?'source':'native';
      params.protectSpokes=el('tires').value==='native';
      params.paintMode=params.appearance==='palette'?'native':el('paintMode').value;
      const colors=activeMap(paintParts),flips=[...reversed].filter(kept);
      if(paintEnabled()&&Object.keys(colors).length)params.paintParts={...colors};
      if(flips.length)params.reverseFaces=flips;
      if(el('wheelMode').value==='inspect')params.repairWheels=false;
      params.rightMount=el('rightMount').value;
      params.handles={dside:coordinates('handleD'),pside:coordinates('handleP'),dside_r:coordinates('handleDR'),pside_r:coordinates('handlePR')};
      const fixtures=fittings?.read();
      if(fixtures?.lampCovers?.parts)fixtures.lampCovers.parts=activeMap(fixtures.lampCovers.parts);
      if(fixtures?.lampAreas){
        fixtures.lampAreas=activeAreas(fixtures.lampAreas);
        if(!Object.keys(fixtures.lampAreas).length)delete fixtures.lampAreas;
      }
      if(stockSource)for(const key of ['massKg','brake','steeringLock','engineInertia','suspensionRaise'])delete params[key];
      const tune=stockSource?V.stockPower.settings(stockSource.id,activeSound()):power?.buildSettings();
      return {...params,...fixtures,...tune,rightHandDrive:params.side==='right',bindings:{...activeMap(bindings)},hinges,steering:coordinates('steering'),
        seats:{dside:coordinates('driver'),pside:coordinates('passenger'),dside_r:coordinates('rearD'),pside_r:coordinates('rearP')}};
    }
    el('appearance').onchange=()=>{el('colour-note').hidden=el('appearance').value!=='source';refreshPaint()};
    el('tires').onchange=()=>{
      el('tyre-note').hidden=el('tires').value==='source';
      el('tyre-note').textContent=tyreNote(el('tires').value==='native');
    };
    el('paintMode').onchange=refreshPaint;
    function restoreValues(values){
      el('audioSearch').value='';soundOptions(values.audioName??'');
      for(const k of ids)el(k).value=values[k]??(k==='doorMode'?'auto':k==='appearance'?'neutral':k==='rightMount'?'game':['tires','paintMode'].includes(k)?'native':'');
      el('tires').onchange();el('appearance').onchange();
    }
    function appearanceSettings(){
      const look=studio?.look?.save()?.oasisLook;
      return removed.size?{oasisLook:{...look,removed:[...removed]}}:look?{oasisLook:look}:{};
    }
    const setup=(draft=false)=>({...appearanceSettings(),format:'vishva-settings/1',source:digest,values:Object.fromEntries(ids.map(k=>[k,el(k).value])),bindings,splits,reverseFaces:[...reversed],paintParts:{...paintParts},
      ...(draft||stockSource?power?.draft():power?.read()),
      ...(stockSource?{stockPowerSource:{...stockSource}}:{}),
      ...fittings?.read(),...(grouping?{grouping,beforeGrouping,...edgeControl?.save()}:{}),
      ...(installable?{displayName:el('name').value.trim()}:{})});
    function checkAlignment(g,params){
      if(g.front!==params.front||g.cabin!==params.cabin||g.rightHandDrive!==params.rightHandDrive)
        throw Error(t('分组与车辆设置不匹配。','The groups do not match the vehicle setup.'));
    }
    function checkParts(next,p){
      const valid=new Set(next.parts.map(m=>m.id)),flips=p?.reverseFaces??[];
      if(!p?.bindings||Array.isArray(p.bindings)||typeof p.bindings!=='object'||
        !Object.entries(p.bindings).every(([k,v])=>valid.has(k)&&joints.some(j=>j[0]===v)))
        throw Error(t('分件绑定无效。','Invalid part binding.'));
      if(!Array.isArray(flips)||new Set(flips).size!==flips.length||!flips.every(id=>valid.has(id)))
        throw Error(t('面朝向设置与模型不匹配。','Face orientation does not match this model.'));
      const choices=p.paintParts;
      if(choices!==undefined&&(!choices||typeof choices!=='object'||Array.isArray(choices)||
        !Object.entries(choices).every(([id,v])=>valid.has(id)&&typeof v==='boolean')))
        throw Error(t('主漆范围与模型不匹配。','Paint selection does not match this model.'));
    }
    function restoreModel(p){
      // Early comparison projects stored this raw value under its byte offset.
      if(p.downShiftCandidate===undefined&&p.candidate84!==undefined)
        p={...p,downShiftCandidate:p.candidate84};
      if(!['auto','side','butterfly'].includes(p.values?.doorMode??'auto'))
        throw Error(t('请选择有效的车门开启方式。','Choose a valid front door style.'));
      edgeControl?.check(p);
      if(!sounds.some(([id])=>id===(p.values?.audioName??'')))throw Error(t('请选择原车目录中的声浪。','Choose engine audio from the stock list.'));
      const nextStock=stockChoice(p.stockPowerSource,p.values?.audioName??'');
      power?.check(p);
      // Initial archive and draft loads run before studio creation.
      (studio?.look?.check??V.ui.oasisLook?.check)?.(p.oasisLook);
      const keys=p.splits??[];
      let next;
      if(p.grouping){
        checkAlignment(p.grouping,{front:p.values.front,cabin:p.values.cabin,rightHandDrive:p.values.side==='right'});
        next=V.model.restoreGroups(original,keys,p.grouping);
        checkParts(V.model.splitParts(original,keys),p.beforeGrouping);
      }else next=V.model.splitParts(original,keys);
      checkParts(next,p);
      const hidden=p.oasisLook?.removed===undefined?[]:p.oasisLook.removed;
      const known=hidden?.length&&new Set(next.parts.map(part=>part.id));
      if(!Array.isArray(hidden)||hidden.length&&(hidden.length>=next.parts.length||new Set(hidden).size!==hidden.length||
        !hidden.every(id=>known.has(id))))
        throw Error(t('删除记录与模型不匹配。','Deleted parts do not match the model.'));
      fittings?.check(p,next);
      studio?.look?.restore(p.oasisLook);
      fittings?.restore(p);
      power?.restore(p);
      stockSource=nextStock;
      newModel(next,keys,p.bindings,new Set(p.reverseFaces),p.paintParts,p.grouping,p.beforeGrouping,new Set(hidden),p);
      if(p.grouping&&p.values?.doorMode===undefined)
        toast(t('已保留旧分组。如需识别门顶组件，请撤销分组后重新归类。','Old groups retained. Undo and regroup to detect roof inserts.'));
    }
    el('save').onclick=()=>{
      try{download({name:defaultId+'.json',bytes:JSON.stringify(setup(),null,2)})}
      catch(e){toast(V.i18n.text(e.message),true);return}
      dirty(false);
    };
    el('import').onclick=()=>el('load').click();
    el('load').onchange=async()=>{
      try{
        const f=el('load').files[0];if(!f)return;
        if(f.size>8*1024*1024)throw Error(t('设置文件太大','Settings file too large'));
        const p=JSON.parse(await f.text());
        if(closed||working)return;
        const keys=p.splits??[];
        if(p.format!=='vishva-settings/1'||p.source!==digest||!Array.isArray(keys)||new Set(keys).size!==keys.length||
          !fields.every(k=>typeof p.values?.[k]==='string')||
          ![undefined,'native','source','game'].includes(p.values.tires)||
          ![undefined,'native','source'].includes(p.values.paintMode))throw Error(t('设置与当前模型不匹配。','Settings do not match this model.'));
        restoreModel(p);
        if(installable)el('name').value=typeof p.displayName==='string'?p.displayName:'';
        restoreValues(p.values);cabin();dirty(false);studio?.restored();
      }catch(e){toast(e.message,true)}finally{el('load').value=''}
    };
    function displayWarnings(rows){
      const names=new Map([...joints.slice(1),['dside',t('驾驶侧','Driver side')],['pside',t('乘客侧','Passenger side')],
        ['dside_r',t('主驾侧后座','Rear driver side')],['pside_r',t('副驾侧后座','Rear passenger side')]]);
      const result=new Map();
      for(const row of rows){
        const sep=row.indexOf(' '),tag=row.slice(0,sep),key=names.has(tag)?row.slice(sep+1):row;
        if(!result.has(key))result.set(key,new Set());
        if(names.has(tag))result.get(key).add(names.get(tag));
      }
      return Array.from(result,([msg,set])=>(set.size?[...set].join(t('、',', '))+' · ':'')+V.i18n.text(msg));
    }
    function lock(value){
      studio?.busy(value);
      working=value;form.inert=value;
      host.querySelector('.choose-title').inert=value;
    }
    const jointNames=new Map(joints);
    function motionWarning(summary){
      const missing=summary.motion?.missing;
      if(!Array.isArray(missing))return t('旧版报告缺少活动件检查记录，请核对分件绑定。','This older report has no moving part checks. Review the bindings.');
      if(!missing.length)return '';
      const names=missing.map(id=>jointNames.get(id)||id).join(t('、',', '));
      return names+t('没有独立的可动网格，无法随关节运动。',' — no separate mesh to move with the joint.')+'\n'+
        t('可先自动归类大件或手动绑定，再重新生成。若模型本来就没有这些部件，可以继续入库。',
          'Group major parts or bind them manually, then rebuild. If the model omits these parts, you can add it anyway.');
    }
    function finishReport(s){
      const rows=[],applied=s.appearance?.paint;
      const edges=edgeControl?.report(s);
      if(edges)rows.push(edges.title,...edges.labels);
      if(s.appearance?.bodyFinish)rows.push(t('新增车辆主漆质感','Add-on paint finish')+' · '+V.ui.paintFinishName(s.appearance.bodyFinish));
      for(const side of ['front','rear']){
        const lenses=s.lamps?.sourceLenses?.filter(l=>l.side===side&&l.color);
        if(!lenses?.length)continue;
        const label=side==='front'?t('前灯罩','Front lenses'):t('后灯罩','Rear lenses');
        const tones=new Set(lenses.map(l=>l.color.toUpperCase()+' · '+Math.round(l.alpha*100)+'%'));
        rows.push(label+' · '+[...tones].join(' / '));
      }
      const textures=s.appearance?.textures;
      if(textures?.auxTotal)rows.push(t('车标辅助贴图','Emblem detail maps')+' · '+textures.auxDecoded+' / '+textures.auxTotal);
      if(textures?.resized)rows.push(t('已缩小贴图','Resized textures')+' × '+textures.resized);
      if(s.tires){
        const wheels=s.tires.mode==='native'?t('游戏轮胎 + 模型轮毂','Game tyres + model rims'):t('模型整轮','Complete model wheels');
        const fallback=s.tires.requested==='native'&&s.tires.mode==='source';
        if(s.tires.protection)rows.push(t('已保留模型整轮，保护轮辐开孔。未添加游戏胎壁、胎面和胎体。','Kept all four model wheels to preserve spoke openings. No game sidewalls, treads or tyre bodies were added.'));
        else rows.push(wheels+(fallback?t('（已回退）',' (fallback)'):s.tires.mode==='native'?' · '+tyreNote():''));
      }
      if(applied?.mode==='native')rows.push(t('游戏主漆','Game paint')+' · '+applied.ids.length+t(' 个分件',' parts')+' · '+applied.triangles+t(' 个三角面',' triangles'));
      else if(applied?.mode==='source')rows.push(t('全部保留原色图集','Use the source atlas throughout'));
      else if(s.appearance?.mode==='neutral')rows.push(t('中性材质','Neutral materials'));
      const badges=s.appearance?.emblems;
      if(badges?.length)rows.push(t('车标分件','Emblem parts')+' × '+badges.length+' · '+
        t('浮雕图案','Relief artwork')+' × '+badges.filter(e=>e.relief).length+' · '+
        t('透明轮廓裁切','Mask cutouts')+' × '+badges.filter(e=>e.masked).length);
      return rows.map(row=>'<p>'+esc(row)+'</p>').join('');
    }
    function seatReport(s){
      if(!s.seatFit)return '';
      const names={dside:t('主驾座位','Driver seat'),pside:t('副驾座位','Passenger seat'),
        dside_r:t('主驾侧后座','Rear driver side'),pside_r:t('副驾侧后座','Rear passenger side')};
      const labels={manual:t('手动','Manual'),surface:t('座椅表面','Seat surface'),fallback:t('按尺寸估算','Estimated')};
      const mm=p=>p.map(v=>Math.round(1000*v)).join(', ');
      const rows=Object.entries(s.seatFit).map(([k,p])=>'<tr><th>'+names[k]+'</th><td>'+labels[p.source]+
        '</td><td>'+mm(p.anchor)+'</td></tr>').join('');
      const delta=s.seatFit.dside?.steeringDelta;
      return '<details id="nv-seat-report"><summary>'+t('座位定位','Seat fit')+' · mm</summary>'+
        '<table><thead><tr><th>'+t('座位','Seat')+'</th><th>'+t('定位依据','Placement')+
        '</th><th>X, Y, Z</th></tr></thead><tbody>'+rows+'</tbody></table>'+
        (delta?'<p>'+t('方向盘相对驾驶位','Steering wheel relative to driver')+' · '+mm(delta)+' mm</p>':'')+'</details>';
    }
    function wheelReport(s){
      const keys=['lf','rf','lr','rr'],exposure=s.layers.hi?.rimExposure?.[0];
      if(s.tires?.protection&&exposure){
        const coverage=row=>Math.round(100*(row.exposed+row.open)/row.samples)+'%';
        const rows=keys.map(k=>'<tr>'+[jointNames.get('wheel_'+k),coverage(s.tires.protection[k]),coverage(exposure[k])]
          .map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>');
        return '<details id="nv-rim-report"><summary>'+t('轮辐开孔检查 · 模型整轮','Spoke check · complete model wheels')+'</summary>'+
          '<table><thead><tr>'+[t('轮位','Wheel'),t('源模型','Source'),t('近景成品','Near build')].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table>'+
          '<p>'+t('从侧面检查轮心盖和轮缘之间的区域，统计露出制动件或留空的面积占比。','Side-view area between cap and lip where the brakes or the space behind the spokes are visible.')+'</p></details>';
      }
      if(!exposure||s.tires?.mode!=='native'||!keys.every(k=>s.tires.corners[k]?.fit))return '';
      const heads=[t('轮位','Wheel'),t('轮辋半径','Rim radius'),t('胎宽','Width'),t('轮缘余量','Lip gap'),t('轮缘采样','Lip samples')];
      const mm=x=>(x*1000).toFixed(1);
      const rows=keys.map(k=>{
        const w=s.wheels[k],fit=s.tires.corners[k].fit,seen=exposure[k];
        return '<tr>'+[jointNames.get('wheel_'+k),mm(w.rimRadius),mm(w.width),mm(fit.face-w.width/2),seen.lip+' / '+seen.sectors]
          .map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>';
      });
      return '<details id="nv-rim-report"><summary>'+t('轮组尺寸校验','Wheel fit check')+' · mm</summary>'+
        '<table><thead><tr>'+heads.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table>'+
        '<p>'+t('余量按轮缘和设定胎宽计算。采样统计近景中伸出胎宽的轮缘区段，实际胎壁请进游戏检查。',
          'Gap is measured from the nominal tyre edge. Samples count near-view rim sectors beyond it. Check the actual sidewall in game.')+'</p></details>';
    }
    function damageReport(s){
      const tiers=['base','mid','hi'].map(key=>s.layers[key]);
      if(tiers.some(level=>!level?.physics?.damageTag||!level.damageDraws))return '';
      const tag=tiers[0].physics.damageTag;
      const body=tiers.flatMap(level=>level.damageDraws||[]).filter(d=>d.chassis?.cells>0);
      const linked=tag&&tiers.every(level=>level.physics.damageTag===tag);
      const stats=[t('车身形变绑定','Body deformation bindings')+' · '+(linked?body.length:0)+' / 4 '+t('层','layers')];
      const glass=tiers.flatMap(level=>level.glass||[]).filter(row=>/^window_[lr][fr]$/.test(row.name));
      if(glass.length)stats.push(t('侧窗破碎图','Side window break maps')+' · '+glass.filter(row=>row.bytes>0).length+' / '+glass.length);
      return '<details><summary>'+t('碰撞与车损检查','Collision and damage checks')+'</summary>'+
        '<ul>'+stats.map(item=>'<li>'+esc(item)+'</li>').join('')+'</ul>'+
        t('以上是模型文件检查。请在游戏中试撞车身和侧窗，再维修检查复位。','These are file checks. Test body impacts, glass breakage and repairs in game.')+'</details>';
    }
    function windowReport(s){
      const rows=s.layers.base.windowAccess;
      if(!rows?.length)return '';
      const labels={window_lf:t('左前','Front left'),window_rf:t('右前','Front right'),
        window_lr:t('左后','Rear left'),window_rr:t('右后','Rear right')};
      const counts=rows.map(r=>'<li>'+esc(labels[r.name]||r.name)+' · '+r.clear+' / '+r.samples+
        ' ('+r.clearPercent+'%) · '+t('车门遮挡','Door blocked')+' '+r.doorBlocked+' · '+
        t('其他遮挡','Other blockers')+' '+r.otherBlocked+'</li>');
      return '<details'+(rows.some(r=>!r.clear)?' open':'')+'><summary>'+t('侧窗碰撞检查','Side window collisions')+'</summary>'+
        t('关门时从正侧方采样，显示先命中玻璃的比例。实际破碎效果请在游戏内确认。',
          'Share of side rays that hit the glass first with the doors closed. Check breakage in game.')+
        '<ul>'+counts.join('')+'</ul></details>';
    }
    function motionReport(s){
      const rows=Object.keys(s.layers.base.motion||{}).map(key=>{
        const tiers=['base','mid','hi'].map(level=>s.layers[level].motion[key]);
        const counts=tiers.flatMap(m=>m.layers.map(layer=>layer.vertices));
        const range=tiers[0].limitsRad;
        const info=tiers.every(m=>m.follows)?counts.join(' / ')+
          (range?' · '+range.map(rad=>Math.round(rad*180/Math.PI)+'°').join(' … '):' · '+t('刚性绑定','Rigid binding')):
          t('无独立可动网格','No separate moving mesh');
        return '<li>'+esc(jointNames.get(key)||key)+' · '+esc(info)+'</li>';
      });
      if(!rows.length)return '';
      return '<details><summary>'+t('活动件回读','Moving part checks')+'</summary>'+
        t('各层绑定顶点数（远、中 1、中 2、近）及车门转动范围。游戏内动作仍需试车确认。',
          'Bound vertices per layer (far, middle 1, middle 2, near) and door limits. Test movement in game.')+
        '<ul>'+rows.join('')+'</ul></details>';
    }
    function offerInstall(message=''){
      const warning=motionWarning(result.summary);
      const profile=V.desktop?.setup?.profile;
      const issue=profile?.directVise&&!V.desktop.viseAddons(profile)?
        V.i18n.text(profile.directIssue||profile.streamIssue||'请检查游戏和 VISE 目录。'):'';
      el('vise').hidden=!issue;
      el('launch').hidden=true;el('install').hidden=false;
      el('review').hidden=!warning;
      el('install').textContent=warning?t('仍然加入车库','Add to garage anyway'):
        message?t('重试加入车库','Retry adding to garage'):t('将成品加入车库','Add this build to garage');
      el('status').textContent=issue|| (warning||message?
        [message?t('模型已生成，入库未完成。','Model built. Garage update incomplete.'):
          t('模型已生成，尚未加入车库。','Model built. It has not been added to your garage.'),message,warning].filter(Boolean).join('\n'):
        t('成品可直接加入车库。将启用这辆车并更新相同 ID 的独立车。','This build is ready to install. Adding it enables this car and updates the same ID.'));
      el('delivery').classList.toggle('failed',!!(message||warning||issue));
      el('delivery').hidden=false;
    }
    if(installable)el('review').onclick=()=>{
      if(working||closed||!result||el('review').hidden)return;
      el('view').value='source';show();
      studio?.go('parts');el('bindings').open=true;
      el('bindings').scrollIntoView?.({block:'center'});
      (grouping?group:el('group-run')).focus?.({preventScroll:true});
    };
    async function install(target){
      if(!target||closed||target!==result)return;
      const label=t('正在加入车库…','Adding to garage…');
      const name=el('name').value.trim();
      el('delivery').hidden=true;
      try{
        if(new TextEncoder().encode(name).length>160)throw Error(t('请缩短菜单名称，最多 160 字节。','Shorten the display name to 160 bytes or less.'));
        // Use the normal desktop action lock while the garage is changing.
        // A retry reuses these exact model bytes without compiling again.
        const outcome=await V.desktop.work(async()=>{
          if(closed||target!==result)return;
          try{
            const receipt=await V.desktop.installIndependent(target,name,text=>{
              const status=$('#busy span');
              if(status&&!closed&&target===result)status.textContent=V.i18n.text(text);
            });
            let profile=V.desktop.setup?.profile;
            // Registration can succeed even if syncing the optional menu failed.
            // Do not request another vehicle installation for a menu error.
            if(profile?.directVise&&profile.autoMenu){
              try{
                profile=await V.desktop.call('profile.current');
                V.desktop.setup.update(profile);
              }catch{
                profile={...profile,menuIssue:'请在我的车库检查菜单状态。'};
              }
            }
            return {receipt,profile};
          }catch(error){return {error}}
        },label);
        if(closed||target!==result)return;
        if(outcome?.error)throw outcome.error;
        const r=outcome?.receipt;
        if(!r?.enabled||r.id!==target.summary.id)throw Error(t('未收到车库启用回执，请核对我的车库。','No matching enable receipt. Check My Garage.'));
        let localNote='';
        if(V.desktop.cards){
          try{
            const keep=!!el('keep-copy')?.checked;
            await V.desktop.cards.saved(r,keep?{file,settings:setup(),preview:el('view').value==='source'?viewer?.thumbnail?.():null}:null);
            if(keep)localNote=t('已在本机保留可编辑副本。','Editable copy saved on this device.');
          }catch{
            localNote=t('未能更新本机副本，请另存作品。','Could not update the local copy. Save your project separately.');
          }
        }
        const action=r.updated?t('已更新并启用','Updated and enabled'):t('已加入车库并启用','Added to garage and enabled');
        const profile=outcome.profile;
        const next=profile?.directVise&&profile.menuIssue?V.i18n.text(profile.menuIssue)+'\n'+t('车辆已写入。请在「我的车库」重试同步菜单。','Vehicle installed. Retry menu sync in My Garage.'):
          !profile?.directVise||profile.hostSession?t('请在启动器点击 Play。进游戏按 F4 → 新增载具。','Click Play in the launcher. In game, press F4 → Add-on vehicles.'):
          !profile.hasMenu?t('按原方式重启游戏，用兼容菜单按车型编号查找车辆。','Restart the game as usual. Look up the vehicle ID in a compatible menu.'):
          profile.autoMenu?t('已开启自动同步。重启游戏后按 F4 或 Insert 检查。','Auto-sync is on. Restart the game and press F4 or Insert to check.'):
          t('在「我的车库」同步 VISE 菜单。按原方式重启游戏后按 F4 或 Insert 检查。','Sync the VISE menu in My Garage. Restart the game as usual and check with F4 or Insert.');
        el('status').textContent=action+' · '+(r.displayName||r.id)+'\n'+(localNote?localNote+'\n':'')+next;
        el('delivery').classList.toggle('failed',!!profile?.menuIssue);
        const launcher=el('launch'),opened=profile?.directVise?profile.hostOpen:profile?.launcherOpen;
        launcher.innerHTML=V.ui.icon('play')+esc(D.launcherAction(profile,opened?'opened':'open'));
        launcher.disabled=!!opened;
        launcher.dataset.do=profile?.directVise?'desktop:openHost':'desktop:launcher';
        launcher.dataset.profile=profile?.id||'';
        launcher.hidden=!!profile?.directVise&&!D.hostSupported?.(profile);
        el('vise').hidden=true;el('review').hidden=true;el('install').hidden=true;el('delivery').hidden=false;
      }catch(e){
        if(!closed&&target===result)offerInstall(V.i18n.text(e.message||String(e)));
      }
    }
    if(installable)el('install').onclick=async()=>{
      if(working||closed||!result||el('install').hidden)return;
      lock(true);
      try{await install(result)}finally{lock(false)}
    };
    form.onsubmit=async e=>{
      e.preventDefault();
      if(working||closed)return;
      if(studio?.handleSubmit?.())return;
      studio?.go('finish');
      const add=auto?.checked;
      let ownsBuildLock=true;
      invalidate(false);lock(true);
      try{
        let groupingIssue;
        if(studio&&!grouping){
          report.textContent=t('正在整理车门和方向盘…','Grouping doors and steering wheel…');
          await new Promise(resolve=>setTimeout(resolve,20));
          if(closed)return;
          groupingIssue=prepareMotion(true);
        }
        const spec=settings();
        const prepared=await studio?.look?.prepare?.(source);
        if(closed)throw Error('Cancelled');
        // Lens colour goes to the cover shader through spec.lensTint.
        // Keep the source lamp's colour intact for emitter detection.
        const input={bytes:new Uint8Array(prepared||source),splits,edits:srcEdits(false)};
        // Freeze editor selections once. Every confirmed comparison uses the
        // same prepared GLB and the regular compiler with a fresh vehicle ID.
        const labTemplate=studio&&spec.appearance==='source'&&V.native3engine.cabinLab?
          structuredClone({spec,splits,edits:input.edits}):null;
        const candidate=await V.native3engine.build(input,spec,async label=>{
          if(closed)throw Error('Cancelled');
          report.textContent=t(label,'Building and verifying…');await new Promise(r=>setTimeout(r,20));
        });
        if(closed)return;
        // Choices exist only after the offline engine has measured the surface
        // regions. Keep this draft private until it is accepted, before
        // announcing a finished vehicle or enabling export and installation.
        if(studio?.reviewMaterials&&!add){
          const decision=studio.reviewMaterials(candidate);
          if(decision){
            ownsBuildLock=false;lock(false);
            const accepted=await decision;
            if(closed||!accepted)return;
            ownsBuildLock=true;lock(true);
          }
        }
        result=candidate;
        const s=result.summary,warnings=displayWarnings(installable?s.warnings.filter(row=>!row.startsWith('当前生成模型用于离线回读')):s.warnings);
        const pointOnly=V.ui.fittings?.pointOnly?.(s.lamps);
        if(pointOnly?.length)warnings.unshift(t('未能拟合灯面，仅生成灯点，请圈选发光面','Surface fit incomplete. Only points generated. Draw the missing surfaces')+' · '+pointOnly.join(t('、',', ')));
        const lighting=V.ui.adaptiveLights;
        const cluster=s.lamps && lighting.clusterNote(s.lamps),bar=s.lamps && lighting.barNote(s.lamps);
        if(cluster)warnings.unshift(cluster);
        if(bar)warnings.unshift(bar);
        const pending=V.ui.fittings?.unplaced?.(s.lamps,true);
        if(pending?.length)warnings.unshift(t('已识别灯组，以下功能未分配','Assembly found. Unassigned functions')+' · '+
          pending.join(t('、',', '))+t('。请按功能圈选灯面。','. Draw an area for each function.'));
        const skipped=V.ui.fittings?.unplaced?.(s.lamps,false);
        if(skipped?.length)warnings.unshift(t('未自动布点，已跳过','Skipped unplaced lights')+' · '+skipped.join(t('、',', '))+t('。如有这些灯，请在「核对全部灯光」中手动定位。','. Use Review lights to position any that are present.'));
        if(groupingIssue)warnings.unshift(groupingIssue);
        const layers=Object.values(s.layers).flatMap(tier=>tier.surfaces);
        const paths=Object.values(s.layers).flatMap(tier=>tier.outletPaths??[]);
        const areas=Object.values(s.lamps?.areas??{});
        const lenses=s.lamps?.coverReport && lighting.lensCounts(s.lamps);
        const cells=lenses && lighting.fittedCells(s.lamps);
        const tubes=Object.values(s.lamps?.ribbon??{}).filter(r=>r.emitter==='tube');
        const primary=s.layers.base.physics.primaryHull;
        const wheels=layers.filter(layer=>layer.wheelGroups===4).length;
        const wheelCheck=s.tires?.protection?[t('轮辐开孔保护','Spoke protection'),t('模型整轮','Complete model wheels')]:s.tires?.mode==='native'?
          [t('保留 GLB 轮毂','GLB rims retained'),['lf','rf','lr','rr'].filter(k=>s.tires.corners?.[k]?.retainedTriangles>0).length+' / 4']:
          [t('胎面朝外','Outward treads'),Object.values(s.wheelDirections).filter(v=>v==='outward').length+' / 4'];
        const levels=[['/0',t('远景','Far')],['_mid/0',t('中景 1','Middle 1')],['_mid/1',t('中景 2','Middle 2')],['_hi/0',t('近景','Near')]];
        for(const [v,name] of levels)el('view').add(new Option(name,v));
        report.innerHTML='<h2>'+t('三档模型已回读','Three tiers checked')+'</h2><div class="nv-stats">'+
          [[t('轴距','Wheelbase'),s.wheelbase.toFixed(3)+' m'],[t('骨骼','Bones'),s.bones.length],[t('碰撞体','Colliders'),s.layers.base.physics.slots],[t('车损单元','Damage cells'),s.layers.base.damageCells],
           [t('主碰撞体长度','Main hull length'),primary?(primary.lengthMm/1000).toFixed(3)+' m':t('仅分块','Detail only')],
           [t('底盘挂载','Chassis mount'),s.definitions.chassisOwner===s.definitions.owner?t('本车模型','Own model'):t('待核对','Check')],[t('四轮实体材质','Opaque wheel shaders'),wheels+' / '+layers.length+t(' 层',' layers')],
           ...(s.outlets?[[t('排气口','Outlets'),s.outlets.items.length],
             ...(paths.length?[[t('排气路径畅通','Clear exhaust paths'),paths.filter(p=>!p.blocked).length+' / '+paths.length]]:[]),
             ...(areas.length?[[t('灯面填充面积','Filled light area'),(areas.reduce((n,a)=>n+a.areaMm2,0)/100).toFixed(1)+' cm²']]:[]),
             ...(lenses?[
               [t('模型灯罩 / 补罩','Model / added lenses'),lenses.original+' / '+lenses.added],
               ...(lenses.reference?[[t('其中定位参考罩','Reference only'),lenses.reference]]:[]),
               ...(cells?[[t('拟合灯室','Fitted cells'),cells]]:[]),
               [t('混合分件拆分','Split lens parts'),s.lamps.coverReport.parts.filter(p=>p.split).length],
               [t('实际远近光','Beam surfaces'),s.lamps.sharedHigh?t('共用','Shared'):
                 Object.keys(s.lamps.points).some(k=>k.startsWith('headlight_')&&s.lamps.points[k].length)?t('分开','Separate'):t('无','None')]
             ]:[]),
             ...(s.lamps?.points?[
               ...(s.lamps.match?[[t('原车灯组匹配','Stock lamp matching'),spec.lampMatch?.mode==='off'?t('关闭','Off'):V.ui.lampMatch.summary(s.lamps.match,s.lamps)]]:[]),
               [t('日行灯点 · 左 / 右','DRL points · L / R'),(s.lamps.points.drlight_lf?.length??0)+' / '+(s.lamps.points.drlight_rf?.length??0)],
               [t('日行灯材质 · 左 / 右','DRL material · L / R'),V.ui.adaptiveLights.drlMaterials(s.lamps)],
               ...(tubes.length?[
                 [t('灯腔 / 闭合路径','Tubes / closed paths'),tubes.length+' / '+tubes.reduce((n,r)=>n+r.paths.length,0)],
                 [t('灯腔侧壁 / 新增罩面','Wall / added lens faces'),tubes.reduce((n,r)=>n+r.wallFaces,0)+' / '+tubes.reduce((n,r)=>n+r.coverFaces,0)]
               ]:[]),
               ...(s.lamps.centreStop?[[t('高位刹车灯','Centre stop lamp'),t('仅制动时点亮','Brake only')+(s.lamps.centreStop.obstruction>10?t(' · 后方遮挡 ',' · Rear obstruction ')+Math.round(s.lamps.centreStop.obstruction)+'%':'')]]:[]),
               [t('实际制动灯','Brake control'),s.lamps.sharedBrake?t('整条增亮','Shared with tail'):
                 ['l','r'].some(side=>s.lamps.points['brakelight_'+side]?.length)?t('分开点亮','Separate'):t('无','None')],
               [t('左右投射角','Beam angles'),V.ui.adaptiveLights.independent(s.lamps.beamAim)?t('左右独立','Per side'):t('左右联动','Linked')]
             ]:[]),
             [t('灯光功能 / 灯点','Controls / points'),s.layers.base.lights.controls+' / '+s.layers.base.lights.points],
             [t('游戏车牌','Game plates'),Object.values(s.plates).filter(p=>p.mode==='game').length]]:[]),
           ...(spec.powertrain?[[t('峰值功率','Peak power'),spec.powertrain.powerKw+' kW'],[t('最高转速','Maximum rpm'),spec.powertrain.maxRpm+' rpm'],
             [t('前进挡数','Forward gears'),spec.powertrain.gearRatios.length],[t('前轮占比','Front share'),Number((spec.powertrain.driveBiasFront*100).toFixed(3))+'%']]:[]),
           ...(power?[[t('原生声浪','Engine audio'),esc(s.audioName||t('未指定','Unspecified'))],
             ...(spec.stockHandlingId?[[t('原车操控与动力','Stock handling and power'),esc(spec.stockHandlingId)],
               [t('车重','Mass'),s.handling.values.massKg+' kg'],
               [t('前进挡数','Forward gears'),V.stockPower.car(spec.stockHandlingId).gears]]:[]),
             [t('动力类型','Power source'),spec.engineType==='ev'?(spec.stockHandlingId?t('电驱','Electric drive'):t('单挡纯电','Electric · single speed')):t('燃油车','Combustion')],
             ...(spec.engineType!=='ev'&&!spec.stockHandlingId?[[t('涡轮增压','Turbo'),spec.turbo],
             [t('回火火焰','Exhaust flame'),s.outlets?.items.length?esc(el('exhaustEffect').selectedOptions[0].text):t('无排气口','No outlets')]]:[])]:[]),
           ...(spec.downShiftCandidate!==undefined?[[t('降挡候选值（实验）','Downshift candidate (experimental)'),Number(spec.downShiftCandidate)]]:[]),
           wheelCheck,[t('自动修复分件','Auto-corrected parts'),s.repairedWheels.length],
           [t('补面轮位','Wheels with restored faces'),new Set(s.wheelCovers.map(p=>p.link)).size+' / 4'],[t('右轮补偿','Right wheel correction'),s.rightMount==='game'?t('已启用','On'):t('未启用','Off')],
           [t('主漆源色','Source paint'),esc(s.appearance?.primary||'—')],[t('底色贴图','Colour textures'),s.appearance?.textures?
             s.appearance.textures.baseDecoded+' / '+s.appearance.textures.baseTotal:s.appearance?.images??'—']]
          .map(([k,v])=>'<div>'+k+'<strong>'+v+'</strong></div>').join('')+'</div>'+finishReport(s)+'<details open><summary>'+t('待检查项目','Review')+' · '+warnings.length+'</summary><ul>'+
          warnings.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></details>'+(doors?.report(s)??'')+seatReport(s)+wheelReport(s)+damageReport(s)+windowReport(s)+motionReport(s);
        el('export').hidden=false;el('shared').hidden=false;studio?.ready(result,warnings);
        if(labTemplate&&el('lab')&&V.native3engine.cabinLab.available(s)){
          const base=result;
          V.ui.cabinTestReady({host:el('lab'),base,lock,installable,warning:motionWarning(s),
            stopped:()=>closed||result!==base,
            rebuild:(id,update,cabinProbe)=>{
              const {spec,splits,edits}=structuredClone(labTemplate);
              // LAB comparisons intentionally use their historical routing.
              delete spec.cabinOverrides;
              return V.native3engine.build({bytes:input.bytes,splits,edits},{...spec,id,cabinProbe},update);
            }});
        }
        if(add&&!motionWarning(s))await install(result);
        else if(installable){
          offerInstall();
          if(add)el('delivery').scrollIntoView?.({block:'nearest'});
        }
      }catch(err){report.textContent=V.i18n.text(err.message);result=null;console.warn(err.message)}
      finally{if(ownsBuildLock)lock(false)}
    };
    el('registration').hidden=!V.desktop?.available||!V.native3engine.previewRegistration;
    el('link').onclick=async()=>{
      const target=result,d=V.desktop;
      if(!target||!d?.available)return;
      const status=el('linked');
      try{
        el('link').disabled=true;status.textContent=t('正在核对本机共享表…','Checking local catalogues…');
        await d.refresh();
        const {levels,packs,data}=d.resources;
        if(!levels||!packs||!data)throw Error(t('请先在桌面设置中选择完整的游戏目录。','Choose a complete game directory in desktop settings.'));
        const aliases=await d.call('resource.independentNames',{id:target.summary.id});
        const {report}=await V.native3engine.previewRegistration({game:{levels,packs,data,aliases},...target});
        if(closed||target!==result)return;
        target.files['registration-readback.json']=new TextEncoder().encode(JSON.stringify(report,null,2));
        status.textContent=t('注册预演通过','Registration preview passed')+' · '+Object.keys(report.manifest).length+t(' 项资源。本次预演只读。',' resources. This check is read-only.');
      }catch(e){if(target===result)status.textContent=V.i18n.text(e.message)}
      finally{el('link').disabled=false}
    };
    el('check').onclick=()=>el('data').click();
    el('data').onchange=async()=>{
      const f=el('data').files[0],target=result;
      if(!f||!target)return;
      try{
        el('check').disabled=true;el('checked').textContent=t('正在验证操控表…','Checking handling…');
        const {id,values}=target.summary.handling;
        const check=await V.native3engine.checkSharedHandling(f,[{id,...values}]);
        if(closed||target!==result)return;
        target.files['handling-readback.json']=new TextEncoder().encode(JSON.stringify(check,null,2));
        el('checked').textContent=t('操控表内存回读通过','Handling readback passed')+' · '+check.stockCount+' → '+check.total+' · '+
          (values.stockHandlingId?t('继承 ','Inherits ')+values.stockHandlingId:check.privateComponents+t(' 个独立组件',' private components'));
      }catch(e){if(target===result)el('checked').textContent=V.i18n.text(e.message)}
      finally{el('check').disabled=false;el('data').value=''}
    };
    el('export').onclick=()=>{
      if(!result)return;
      const {files,summary}=result;
      files['workshop-settings.json']=new TextEncoder().encode(JSON.stringify(setup(),null,2));
      download({name:summary.id+'-offline.zip',bytes:globalThis.fflate.zipSync(files,{level:1})});
      dirty(false);
    };
    // The desktop garage is an overlay. Back to vehicle selection keeps
    // a draft on this exact source until the user changes model or route.
    const draft=session.independentDraft;
    if(draft){
      if(installable)el('name').value=draft.displayName??'';
      restoreModel(draft);
      restoreValues(draft.values);
      dirty(draft.dirty);
      delete session.independentDraft;
    }
    cabin();if(!viewer&&!draft)selectPart('');
    function applyRecipe(p){
      if(p.format!=='vishva-settings/1'||p.source!==digest||!fields.every(k=>typeof p.values?.[k]==='string'))
        throw Error(t('设置与当前模型不匹配。','Settings do not match this model.'));
      restoreModel(p);
      if(installable)el('name').value=p.displayName??'';
      restoreValues(p.values);cabin();
    }
    const freshImport=!draft&&!session.project&&!session.garage;
    let initialLook=draft?.oasisLook;
    if(session.project){
      try{applyRecipe(session.project);initialLook=session.project.oasisLook;dirty(false)}
      catch(e){toast(V.i18n.text(e.message),true)}
      delete session.project;
    }
    if(session.garage){
      el('id').value=session.garage.id;
      if(installable)el('name').value=session.garage.displayName||'';
      delete session.garage;
    }
    studio=V.ui.oasisStudio?.({initialLook,freshImport,defaultId,original,el,host,viewer,groupLabels,doors,power,mark,anchors,coordinates,setup,applyRecipe,dirty,prepareMotion,
      getStock:()=>stockSource,applyStock,activeSound,canKeepSound,
      file,source,title,selectPart,form,installable,lock,locked:()=>closed||working,release:highlightGroup,
      change:()=>invalidate(),changeRemoval,get:()=>({model:visible,allParts:model.parts,removed,grouping,groupOf,groupByKey,bindings,result,paintIds,paintPrimary,paintParts,showPaint}),
      paintEnabled,paintSelection,showPaintMatch,eligible:p=>paint.eligible(paintInput(p)),
      applyPaint(ids,value){
        if(working||closed||!paintEnabled())return;
        for(const id of ids)if(value==='')delete paintParts[id];else paintParts[id]=value==='yes';
        invalidate();refreshPaint();
      },
      sourceState,edgeControl,
      clear(){
        doors?.clear();fittings?.clear();showPaint=false;pick.value='';paintSelection();
        if(el('view').value!=='source'){el('view').value='source';show()}
        viewer?.assist(null);viewer?.sync(srcEdits(),null);el('viewname').textContent='';
      }});
    // Take the first history snapshot only once setup() can read the
    // restored look. Otherwise undo loses saved colours and axle offsets.
    studio?.restored();
    return ()=>{
      fittings?.clear();
      studio?.dispose();session.independentDraft={...setup(true),dirty:!!session.independentDirty};
      closed=true;viewer?.dispose();result=null;
    };
  }
  V.ui.independent=independent;
})();
