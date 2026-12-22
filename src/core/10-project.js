// Persistent state is JSON. Binary assets, UI selection and asynchronous reports stay outside history.
(() => {
  'use strict';
  const V=globalThis.VW;
  const clone=structuredClone;
  function create(route) {
    V.api.get('route',route);
    return {schema:1,route,name:'未命名车辆',id:'',donor:'',edits:{},uv:{},tuning:{},trials:{},notes:'',sourceName:'',sourceKey:'',version:1,
      build:{front:'+Z',includeWheels:false,independentHandling:false}};
  }
  const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
  const hingeNames=['leftDoor','rightDoor','frontLid','rearLid','wing','steering'];
  const endpoint=a=>Array.isArray(a)&&a.length===3&&Array.from(a).every(x=>Number.isFinite(x)&&Math.abs(x)<=100000);
  function validateHinges(build){
    const h=build.hinges;
    if(h===undefined)return;
    if(!object(h)||Object.entries(h).some(([name,row])=>!hingeNames.includes(name)||!object(row)||
      !endpoint(row.a)||!endpoint(row.b)||row.a.every((x,i)=>x===row.b[i])||
      Object.keys(row).some(k=>k!=='a'&&k!=='b'&&!(k==='reverse'&&/Door$/.test(name)&&row.reverse===true))))throw Error('旋转轴记录无效，请检查轴线的两个端点。');
    if(h.steering&&build.steeringPivot)throw Error('方向盘旋转轴和旧支点不能同时使用。');
  }
  function validate(p) {
    if(!object(p)||p.schema!==1) throw Error('不支持此工程版本。请使用兼容版本打开。');
    V.api.get('route',p.route);
    if(p.sound!==undefined)V.engineSound.validate(p.sound);
    if(p.guide!==undefined)V.guideData.validate(p);
    p.build??={front:'+Z',includeWheels:false,independentHandling:false};
    const delta=a=>Array.isArray(a)&&a.length===3&&a.every(x=>Number.isFinite(x)&&Math.abs(x)<=20);
    if(p.splits!==undefined&&(!Array.isArray(p.splits)||p.splits.length>1024||new Set(p.splits).size!==p.splits.length||
      !p.splits.every(id=>typeof id==='string'&&/^n\d+p\d+$/.test(id))))throw Error('几何分组记录无效');
    const splitIds=new Set(p.splits),created=p.cuts!==undefined||p.sets!==undefined?V.model.cuts.validate(p):new Set();
    if(p.build.steeringPivot!==undefined&&!delta(p.build.steeringPivot))throw Error('方向盘支点无效');
    const seats=p.build.seatAnchors;
    if(p.build.seatMode!==undefined&&(p.build.seatMode!=='animation'||p.route!=='addon'))
      throw Error('独立乘员定位仅适用于新增车型。');
    if(seats!==undefined&&(!object(seats)||Object.entries(seats).some(([key,v])=>
      !['driver','passenger'].includes(key)||!delta(v)||[.22,.35,.25].some((max,i)=>!(Math.abs(v[i])<=max)))))
      throw Error('乘员位置偏移无效。');
    validateHinges(p.build);
    const entry=p.build.entryOffset;
    if(entry!==undefined&&(p.route!=='addon'||!V.behavior.entries.has(p.donor)||
      entry!==false&&(!Array.isArray(entry)||entry.length!==3||V.behavior.limits.some((max,i)=>!Number.isInteger(entry[i])||Math.abs(entry[i])>max))))
      throw Error('人物进出位置超出范围。');
    const {track,exhaust,wingLever,wingFixed,lampDensity}=p.build;
    if(track!==undefined&&(!object(track)||Object.entries(track).some(([k,v])=>
      !['front','rear'].includes(k)||!Number.isFinite(v)||Math.abs(v)>.3)))throw Error('轮距调整超出范围');
    if(exhaust!==undefined&&(!object(exhaust)||Object.entries(exhaust).some(([k,v])=>
      !/^exhaust(?:_\d+)?$/.test(k)||!endpoint(v))))throw Error('排气位置无效');
    const {exhaustAngles,rearPlateLift}=p.build;
    if(exhaustAngles!==undefined&&(!object(exhaustAngles)||Object.entries(exhaustAngles).some(([k,a])=>
      !Object.hasOwn(exhaust||{},k)||!Array.isArray(a)||a.length!==2||!Array.from(a).every(Number.isFinite)||
      Math.abs(a[0])>180||Math.abs(a[1])>90)))throw Error('排气方向无效');
    if(rearPlateLift!==undefined&&(!Number.isInteger(rearPlateLift)||Math.abs(rearPlateLift)>300))
      throw Error('后牌高度超出范围');
    const plates=p.build.plates;
    if(plates!==undefined&&(!object(plates)||Object.entries(plates).some(([side,e])=>
      !['front','rear'].includes(side)||!object(e)||Object.keys(e).some(k=>!['position','off','model','surface'].includes(k))||
      e.model!==undefined&&(e.model!==true||e.off===true)||
      e.surface!==undefined&&!['body',side+'Bumper',side+'Lid'].includes(e.surface)||
      e.off!==undefined&&typeof e.off!=='boolean'||e.position!==undefined&&(!delta(e.position)||
        Array.from(e.position).some(n=>!Number.isFinite(n))||side==='rear'&&rearPlateLift!==undefined))))
      throw Error('车牌安装位置无效。');
    if(p.build.fixedHeadlights!==undefined&&typeof p.build.fixedHeadlights!=='boolean')throw Error('前灯安装方式无效。');
    const {beamAim,beamOrigins}=p.build;
    if(beamAim!==undefined&&(!object(beamAim)||Object.keys(beamAim).some(k=>!['pitch','yaw'].includes(k))||
       ![beamAim.pitch,beamAim.yaw].every(n=>Number.isFinite(n)&&Math.abs(n)<=20))||
       beamOrigins!==undefined&&(!object(beamOrigins)||!Object.keys(beamOrigins).length||
       Object.entries(beamOrigins).some(([k,v])=>!['l','r'].includes(k)||!endpoint(v))))
      throw Error('前灯出光点或角度无效。');
    if(wingLever!==undefined&&(!Number.isInteger(wingLever)||wingLever<25||wingLever>100)||
       wingFixed!==undefined&&typeof wingFixed!=='boolean')throw Error('尾翼运动设置无效');
    if(lampDensity!==undefined&&(!object(lampDensity)||Object.entries(lampDensity).some(([k,v])=>k==='mode'?
      !['adaptive','stock'].includes(v):!['head','high','day','tail','brake','brakeLeft','brakeRight','center','indicator','reverse','plate'].includes(k)||
      !Number.isInteger(v)||v<10||v>150)))throw Error('灯点密度设置无效');
    for(const key of ['cabinMaterials','lampPoints','lampCleanup','autoBeams','lampSides','deformation','plateCleanup','lampSuggestions','lampCenterSplit']){
      if(p.build[key]!==undefined&&typeof p.build[key]!=='boolean')throw Error('制作选项无效 '+key);
    }
    if(p.build.badgeArtwork!==undefined&&typeof p.build.badgeArtwork!=='boolean')throw Error('车标图案开关无效');
    if(p.build.bodyOffset!==undefined&&!delta(p.build.bodyOffset))throw Error('车身位置无效');
    if(p.build.liveryProjection!==undefined&&typeof p.build.liveryProjection!=='boolean')throw Error('涂装选项错误');
    if(p.build.livery!==undefined){
      const l=p.build.livery,within=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
      if(!object(l)||!['stripe','sides','image','native'].includes(l.pattern)||!within(l.x,-1,2)||!within(l.y,-1,2)||
         !within(l.angle,-360,360)||!within(l.scale,.05,6)||!/^#[0-9a-f]{6}$/i.test(l.color)||
         l.fill!==undefined&&typeof l.fill!=='boolean'||
         !Array.isArray(l.warps)||l.warps.length>24||l.warps.some(w=>!Array.isArray(w)||w.length!==6||!within(w[5],.1,10)||
           !within(w[0],0,1)||!within(w[1],0,1)||!within(w[4],.02,.4)||!within(w[2],-.3,.3)||!within(w[3],-.3,.3)||
           Math.hypot(w[2]*w[5],w[3])>w[4]*.601))throw Error('车身涂装的位置、大小或局部调整无效。');
      if(l.pattern==='image'&&!l.image||l.image!==undefined&&(typeof l.image!=='string'||l.image.length>2350000||
         !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(l.image)))throw Error('涂装图片无效，请重新导入。');
    }
    if(!['+Z','-Z','+X','-X'].includes(p.build.front)||typeof p.build.includeWheels!=='boolean'||typeof p.build.independentHandling!=='boolean')throw Error('编译选项错误');
    if(p.built?.receipt!==undefined&&(!Array.isArray(p.built.receipt)||p.built.receipt.length>512||
        p.built.receipt.some(t=>typeof t!=='string'||t.length>160)))throw Error('制作记录无效');
    if(p.built!=null && (!object(p.built)||typeof p.built.key!=='string'||!Array.isArray(p.built.rows)||!Array.isArray(p.built.warnings)||
        p.built.rows.length>48||p.built.rows.some(r=>!object(r)||typeof r.name!=='string'||!Number.isSafeInteger(r.layer)||!Number.isSafeInteger(r.triangles)||
          r.drawSources!==undefined&&(!Array.isArray(r.drawSources)||r.drawSources.length>4096||r.drawSources.some(id=>typeof id!=='string'||id.length>160)))||
        p.built.warnings.length>128||p.built.warnings.some(w=>typeof w!=='string'))) throw Error('编译凭据不完整');
    for(const [key,limit] of Object.entries({name:120,id:48,donor:48,notes:6000,sourceName:255,sourceKey:100}))
      if(typeof p[key]!=='string'||p[key].length>limit)throw Error('工程字段无效 '+key);
    if(p.route==='addon'&&p.donor&&p.donor!=='phoenix'&&p.build.independentHandling)
      throw Error('此参考车沿用原车操控，不能启用 Phoenix 独立操控。');
    if (!Number.isSafeInteger(p.version)||p.version<1) throw Error('工程版本号无效');
    for (const key of ['edits','uv','tuning','trials']) if(!object(p[key])) throw Error('工程数据缺失 '+key);
    for(const [id,e] of Object.entries(p.edits)) {
      const stem=id.split('g')[0],base=stem.split('i')[0];
      if(e?.cabinFinish!==undefined&&(!V.cabin?.finishes||!Object.hasOwn(V.cabin.finishes,e.cabinFinish))||
         e?.windowMode!==undefined&&!['fixed','moving','body'].includes(e.windowMode)||
         e?.glassBinding!==undefined&&(!['front','rear','left','right','body'].includes(e.glassBinding)||
           e.attach!==undefined||e.member!==undefined||e.windowMode!==undefined&&
           (!['left','right'].includes(e.glassBinding)||e.windowMode==='body'))||
         e?.damage!==undefined&&typeof e.damage!=='boolean')throw Error('分件材质或运动设置无效 '+id);
      if (!/^n\d+p\d+(?:i\d+)?$/.test(stem)||splitIds.has(base)!==(stem!==base)||stem!==id&&!created.has(id)||!object(e)||
        e.member!==undefined&&(typeof e.member!=='string'||e.member!==''&&!V.members.stepOf(e.member))||
        e.detachedFrom!==undefined&&!['lights','seat','plate'].includes(e.detachedFrom)||
        e.noPlate!==undefined&&(typeof e.noPlate!=='boolean'||V.members.stepOf(e.member)!=='plate')||
        e.tilt!==undefined&&(!object(e.tilt)||V.members.stepOf(e.member)!=='plate'||![0,2].includes(e.tilt.axis)||
          !delta(e.tilt.pivot)||!Number.isFinite(e.tilt.degrees)||Math.abs(e.tilt.degrees)>90)||
        e.color!==undefined&&!/^#[0-9a-f]{6}$/i.test(e.color)||
        e.attach!==undefined&&!['body','leftDoor','rightDoor','wing','frontLid','rearLid','steering','leftMirror','rightMirror','frontBumper','rearBumper'].includes(e.attach)||
        e.paintable!==undefined&&typeof e.paintable!=='boolean'||
        e.mirrorLens!==undefined&&typeof e.mirrorLens!=='boolean'||
        e.hidden!==undefined&&typeof e.hidden!=='boolean'||e.role!==undefined&&!V.model.roles.includes(e.role)||
        e.offset!==undefined&&!delta(e.offset))
        throw Error('分件修改无效 '+id);
    }
    for(const [file,rows] of Object.entries(p.uv)){
      if(!/^[a-z0-9_]+\.zft$/.test(file)||!Array.isArray(rows)||rows.some(r=>!r||!Number.isInteger(r.draw)||r.draw<0||
          ![3,14].includes(r.channel)||![r.du,r.dv].every(x=>Number.isFinite(x)&&Math.abs(x)<=2))) throw Error('原生坐标修改无效');
    }
    for (const [id,value] of Object.entries(p.tuning)) {
      const f=V.api.all('tuning').flatMap(t=>t.fields).find(x=>x.id===id);
      if (!f||!Number.isFinite(value)||value<f.min||value>f.max)throw Error('操控参数超出参考范围 '+id);
    }
    if(!Object.values(p.trials).every(x=>['pass','fail','skip'].includes(x))) throw Error('试车状态无效');
    return p;
  }
  function store(initial, onChange=()=>{}) {
    // A version can recur after undo. In-flight assistants must not apply
    // an answer to a different branch that happens to have that version.
    let generation=0;
    const stacks=[[],[]]; let state=clone(validate(initial)), saved=JSON.stringify(state);
    function commit(recipe,impact='build') {
      const next=clone(state);
      recipe(next);
      if((state.route!==next.route||state.donor!==next.donor)&&
          !(next.route==='addon'&&next.donor==='phoenix'))next.build.independentHandling=false;
      // The two endpoints are tied to a specific donor rig and source orientation.
      // Replacing an embedded image does not change either.
      if(impact==='build'&&(state.route!==next.route||state.donor!==next.donor||
          (state.route==='replace'&&state.id!==next.id)||state.build.front!==next.build.front)){
        for(const k of ['track','exhaust','exhaustAngles','rearPlateLift','plates','fixedHeadlights','beamAim','beamOrigins','wingLever','wingFixed'])delete next.build[k];
        delete next.build.hinges;
        delete next.build.entryOffset;
        delete next.build.steeringPivot;
        delete next.build.seatAnchors;
        delete next.build.seatMode;
      }
      if(JSON.stringify(state)===JSON.stringify(next)) return false;
      if(impact==='build'&&next.guide){
        if(state.id!==next.id||state.donor!==next.donor||state.sourceKey!==next.sourceKey||state.route!==next.route)delete next.guide;
        else if(JSON.stringify(state.guide)===JSON.stringify(next.guide)) {
          for(const [id,a,b] of [['fit',state.build.front,next.build.front],['fit',state.build.includeWheels,next.build.includeWheels],['fit',state.build.bodyOffset,next.build.bodyOffset],
            ['fit',state.build.track,next.build.track],['fit',state.build.exhaust,next.build.exhaust],['lights',state.build.lampDensity,next.build.lampDensity],
            ['fit',state.build.exhaustAngles,next.build.exhaustAngles],['plate',state.build.rearPlateLift,next.build.rearPlateLift],
            ['plate',state.build.plates,next.build.plates],['lights',state.build.fixedHeadlights,next.build.fixedHeadlights],
            ['lights',state.build.beamAim,next.build.beamAim],['lights',state.build.beamOrigins,next.build.beamOrigins],
            ['motion',state.build.wingLever,next.build.wingLever],['motion',state.build.wingFixed,next.build.wingFixed],
            ['motion',state.build.entryOffset,next.build.entryOffset],
            ['seat',state.build.seatAnchors,next.build.seatAnchors],['motion',state.build.steeringPivot,next.build.steeringPivot],['motion',state.build.hinges,next.build.hinges],['fit',state.splits,next.splits],['fit',state.cuts,next.cuts],
            ['seat',state.build.seatMode,next.build.seatMode],
            ['badge',state.build.badgeArtwork,next.build.badgeArtwork],
            ...Object.entries({cabinMaterials:'seat',lampPoints:'lights',lampCleanup:'lights',autoBeams:'lights',lampSides:'lights',lampSuggestions:'lights',lampCenterSplit:'lights',plateCleanup:'plate',deformation:'damage'})
              .map(([key,step])=>[step,state.build[key],next.build[key]]),
            ['paint',state.build.liveryProjection,next.build.liveryProjection],['paint',state.build.livery,next.build.livery],['paint',state.uv,next.uv],['drive',state.tuning,next.tuning],
            ['drive',state.sound,next.sound],['drive',state.build.independentHandling,next.build.independentHandling]])if(JSON.stringify(a)!==JSON.stringify(b))V.guideData.invalidate(next,id);
          if(JSON.stringify(state.edits)!==JSON.stringify(next.edits)&&!next.guide.recheck?.includes(next.guide.step))
            V.guideData.invalidate(next,next.guide.step);
        }
      }
      if(impact==='build'){next.trials={}; next.version++}
      validate(next);
      stacks[0].push(state);
      if(stacks[0].length>60) stacks[0].shift();
      stacks[1]=[]; state=next; generation++; onChange(state,impact); return true;
    }
    function move(i) {
      if(!stacks[i].length)return;
      stacks[1-i].push(state);state=stacks[i].pop();generation++;onChange(state,'history');
    }
    // Entering the guide is presentation, not an edit. In particular, never
    // create a history entry while rendering an undo to a different target.
    function ensureGuide(){
      if(state.guide)return;
      const clean=JSON.stringify(state)===saved;
      state={...state,guide:V.guideData.normalize(state)};
      if(clean)saved=JSON.stringify(state);
    }
    return {get data(){return state},get dirty(){return JSON.stringify(state)!==saved},
      get generation(){return generation},
      get sourceKeys(){return new Set([state.sourceKey,...stacks.flat().map(x=>x.sourceKey)])},
      get canUndo(){return !!stacks[0].length},get canRedo(){return !!stacks[1].length},
      commit,ensureGuide,undo:()=>move(0),redo:()=>move(1),saved:()=>{saved=JSON.stringify(state)}};
  }
  V.project={create,store,validate};
})();
