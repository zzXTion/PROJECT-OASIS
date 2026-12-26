// The editor keeps light areas on the input triangles. All previews and exports
// resolve the authored choices against the current model, never the previous car.
(()=>{
  'use strict';
  const V=globalThis.VW,t=(a,b)=>V.i18n?.locale==='en'?b:a;
  const keys=['lampCovers','headlampMode','lampSampling','beamCenters','turnCoverage','lampSeparation','headlampCores','drlSurface','drlDensity','drlIntensity','drlTint','lampTubes','lampPaths','lampMatch'];
  const ledTints={neutral:[1,1,1],cool:[.78,.91,1],warm:[1,.82,.60]};
  const tintLabels=()=>({neutral:t('中性白','Neutral white'),cool:t('冷白','Cool white'),warm:t('暖白','Warm white')});
  const ledValues=s=>({drlIntensity:s.drlIntensity??30,drlTint:s.drlTint??'neutral'});
  function ledPreview(s){
    const {drlIntensity,drlTint}=ledValues(s);
    // Map the full editable range into display space without clipping tints.
    // This comparison scale is shared by the colour chip and the 3D bench.
    return {rgb:ledTints[drlTint],power:drlIntensity/60,label:tintLabels()[drlTint]+' · '+drlIntensity+' / 60'};
  }
  const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
  const validMap=(o,test)=>object(o)&&Object.entries(o).every(([id,value])=>test(id,value));
  const angle=(key,value)=>['pitch','yaw'].includes(key)&&Number.isFinite(value)&&Math.abs(value)<=20;
  function pathList(name,items){
    return /^(?:drlight_[lr]f|(?:tail|brake|reversing)light_[lr]|indicator_[lr][fr])$/.test(name)&&
      Array.isArray(items)&&items.length<=682&&Array.from(items).every(x=>x===null||object(x)&&
        Object.keys(x).every(k=>['seam','reverse','ring'].includes(k))&&
        (x.seam===undefined||Number.isInteger(x.seam)&&x.seam>=0&&x.seam<65536)&&
        (x.reverse===undefined||typeof x.reverse==='boolean')&&[undefined,'auto','inner','outer'].includes(x.ring));
  }
  // Preserve the island index even when just the third path is edited.
  // Default entries are omitted at the end and stored as null in the middle.
  function setPath(paths,name,index,value){
    const map={...paths},items=map[name]?.slice()??[];
    if(index===null)delete map[name];
    else{
      while(items.length<=index)items.push(null);
      items[index]=value?.seam||value?.reverse||value?.ring&&value.ring!=='auto'?value:null;
      while(items.length&&!items.at(-1))items.pop();
      if(items.length)map[name]=items;else delete map[name];
    }
    return Object.keys(map).length?map:undefined;
  }
  const independent=aim=>!!(aim?.l||aim?.r);
  const aimFor=(aim,side)=>{
    const {pitch=0,yaw=0}=aim?.[side]??aim??{};
    return {pitch,yaw};
  };
  // A shared high beam is a second action on the low joint. Independent
  // high beams have their own origin, even if both lamps share an angle.
  const beamKey=(name,shared)=>name.startsWith('headlight_hi_')&&!shared?'hi_'+name.at(-1):name.at(-1);
  function projector(lamps,name){
    if(!lamps||!/^headlight_(?:hi_)?[lr]$/.test(name))return;
    const key=beamKey(name,lamps.sharedHigh),side=key.at(-1),target='headlight_'+key;
    const points=lamps.points[target];
    if(!points?.length)return;
    const engine=V.native3engine;
    const origin=engine.beamOrigin?.(lamps,target)??lamps.beamCenters?.[key]??
      lamps.separation?.[side]?.[key.startsWith('hi_')?'highOrigin':'origin']??
      [0,1,2].map(i=>points.reduce((n,q)=>n+q[i],0)/points.length);
    return {side,target,origin,direction:engine.beamDirection(lamps.beamAim,side),estimated:lamps.sources?.[target]==='estimated'};
  }
  function validate(s,model){
    const ids=model&&new Set(model.parts.map(p=>p.id)),c=s.lampCovers;
    const match=s.lampMatch;
    if(match!==undefined&&(!object(match)||!Object.keys(match).every(k=>['mode','choices','layers','diodes','transfer'].includes(k))||
      !['layers','diodes','transfer'].every(k=>[undefined,'auto','off'].includes(match[k]))||
      ![undefined,'auto','off'].includes(match.mode)||match.choices!==undefined&&!validMap(match.choices,(name,id)=>
        /^(?:headlight_(?:hi_)?[lr]|drlight_[lr]f|(?:tail|brake|reversing)light_[lr]|indicator_[lr][fr])$/.test(name)&&
        typeof id==='string'&&(id==='off'||Object.hasOwn(V.compiler?.lampIndex?.cars??{},id)))))
      throw Error(t('原车灯组匹配设置无效，请检查灯光功能和车型。','Invalid stock lamp settings. Check the light functions and car IDs.'));
    if(c!==undefined&&(!object(c)||!['auto','assist','off',undefined].includes(c.mode)||
      !Object.keys(c).every(k=>['mode','parts'].includes(k))||c.parts!==undefined&&
      (!validMap(c.parts,(id,role)=>id.length>0&&id.length<=256&&!['__proto__','prototype','constructor'].includes(id)&&
       (!ids||ids.has(id))&&['cover','core','housing','exclude'].includes(role))||Object.keys(c.parts).length>30000))||
       s.turnCoverage!==undefined&&!validMap(s.turnCoverage,(k,v)=>/^indicator_[lr][fr]$/.test(k)&&['auto','full','local'].includes(v))||
       s.beamCenters!==undefined&&!validMap(s.beamCenters,(k,p)=>['l','r','hi_l','hi_r'].includes(k)&&Array.isArray(p)&&p.length===3&&p.every(x=>Number.isFinite(x)&&Math.abs(x)<=4))||
       s.beamAim!==undefined&&!validMap(s.beamAim,(k,v)=>['l','r'].includes(k)?validMap(v,angle):angle(k,v))||
       ![undefined,'auto','split','off'].includes(s.lampSeparation)||![undefined,1,2,3,4].includes(s.headlampCores)||
       ![undefined,'auto','strip','switched','led','legacy'].includes(s.drlSurface)||
       s.drlIntensity!==undefined&&(!Number.isInteger(s.drlIntensity)||s.drlIntensity<1||s.drlIntensity>60)||
       s.drlTint!==undefined&&(typeof s.drlTint!=='string'||!Object.hasOwn(ledTints,s.drlTint))||
       ![undefined,'auto','off'].includes(s.lampTubes)||
       s.lampPaths!==undefined&&!validMap(s.lampPaths,pathList)||
       s.drlDensity!==undefined&&(!Number.isInteger(s.drlDensity)||s.drlDensity<10||s.drlDensity>100)||
       ![undefined,'auto','compact','dense'].includes(s.lampSampling)||![undefined,'auto','shared','separate'].includes(s.headlampMode))
       throw Error(t('灯光设置与模型或允许范围不符。','Light settings do not match this model or are outside the allowed range.'));
  }
  const separationModes=()=>({auto:t('自动分离','Automatic'),split:t('优先分离','Prefer split'),off:t('关闭 · 沿用原方案','Off · Original layout')});
  const drlModes=()=>({auto:t('自动 · 优先立体灯腔','Automatic · Prefer light tubes'),strip:t('优先灯带材质','Prefer strip material'),
    switched:t('受控灯面 · 转向优先','Switched surface · indicators first'),
    led:t('常亮灯底 · 可调光色','Always on · Adjustable colour'),legacy:t('沿用原布局','Original layout')});
  const steadyDRL=(lamps,name)=>lamps?.drlSurface==='led'&&/^drlight_[lr]f$/.test(name)&&
    lamps.ribbon?.[name]?.emitter==='tube'&&lamps.ribbon[name].ledFloor===true;
  const switchedDRL=(lamps,name)=>lamps?.drlSurface==='switched'&&/^drlight_[lr]f$/.test(name)&&
    lamps.ribbon?.[name]?.emitter==='tube'&&lamps.ribbon[name].controlledFloor===true;
  const switchedNote=lamps=>lamps?.daytimeIndicators===true?
    t('前转向与日行灯共用灯带。试灯时，同侧灯带整条闪烁琥珀光，间歇熄灭。主灯独立控制。各模式能否完全熄灭需进游戏确认。',
      'Front indicators share the DRL strips. In preview, the entire strip on the signalling side flashes amber and goes dark between flashes. Headlights remain independent. Check in game whether each mode turns the lights fully off.'):
    t('灯面随日行和夜间信号切换。共用灯面转向时，同侧日行灯退让，主灯独立控制。各模式能否完全熄灭需进游戏确认。',
    'Daytime and night signals control the surface. On shared surfaces, the DRL yields to the indicator on that side. Headlights remain independent. Check in game whether each mode turns the lights fully off.');
  function ledNote(lamps){
    const count=['drlight_lf','drlight_rf'].filter(k=>steadyDRL(lamps,k)).length;
    if(lamps&&!count)return t('未生成常亮灯底。没有可用灯腔时，沿用原有灯面和开关。','No emissive floor was built. Without a suitable tube, lights keep their existing surfaces and switches.');
    return t('仅近中距灯底常亮，熄灯或转向时可能仍亮。远近光投射独立控制。','At close and medium range, the floor can stay lit when lights are off or indicators are on. Low and high beam projection remains independent.')+
      t(' 预览无法模拟游戏中的曝光和泛光。',' The preview cannot simulate in-game exposure or bloom.')+
      (count===2?'':t(' 未成腔的一侧沿用原方案。',' A side without a tube keeps its existing setup.'));
  }
  const groups=side=>['drlight_'+side+'f','headlight_'+side,'headlight_hi_'+side];
  // Use the applied material, never the requested preference, as the result.
  function drlResult(lamps,side){
    const key='drlight_'+side+'f',r=lamps.ribbon?.[key];
    const n=lamps.points[key]?.length??r?.stations??0;
    const material=!n?t('无','None'):steadyDRL(lamps,key)?t('常亮灯底','Always on'):
      switchedDRL(lamps,key)?t('受控灯底','Switched floor'):
      lamps.drlSurface==='switched'&&r?.emitter==='uv15'?t('受控灯面','Switched surface'):
      r?.emitter==='tube'?t('立体灯腔','Light tube'):r?.emitter==='uv15'?t('连续灯面','Continuous'):
      r?.mode==='strip'?t('独立灯带','Separate strip'):
      r?.mode==='surface'?t('常规灯面','Standard'):r?.reason==='manual'?t('手动灯点','Manual points'):
      lamps.style==='dots'?t('点阵','Dot matrix'):t('原布局','Original');
    const count=r?.sourceStations&&r.sourceStations!==n?r.sourceStations+' → '+n:String(n);
    return {material,count,n,mode:n?r?.mode??'kept':'none'};
  }
  function drlMaterials(lamps){
    return ['l','r'].map(side=>drlResult(lamps,side).material).join(' / ');
  }
  function tubeInfo(lamps,labels){
    const rows=[];
    const names=labels?Object.keys(lamps.ribbon??{}).filter(k=>!k.startsWith('drlight_')):['drlight_lf','drlight_rf'];
    for(const name of names){
      const r=lamps.ribbon?.[name];
      if(r?.emitter!=='tube'||!r.paths?.length)continue;
      const parts=[labels?labels[name]??name:name.at(-2)==='l'?t('左','L'):t('右','R')];
      for(const [kind,label] of [['edge',t('边界','Edge')],['middle',t('中线','Centre')]]){
        const paths=r.paths.filter(p=>p.kind===kind);
        if(paths.length)parts.push(label+' × '+paths.length);
      }
      const length=r.paths.reduce((sum,p)=>sum+p.length,0);
      if(Number.isFinite(length))parts.push(Math.round(length*1000)+' mm');
      if(Number.isFinite(r.depthMm))parts.push(t('深 ','Depth ')+Number(r.depthMm.toFixed(2))+' mm');
      rows.push(parts.join(' · '));
    }
    return rows.join('\n');
  }
  // Project each closed curve onto its two widest vehicle axes. Keep both
  // scales equal so a narrow return edge stays distinguishable when zoomed.
  function pathPlot(canvas,points){
    const w=canvas.width,h=canvas.height,c=canvas.getContext('2d');
    c.clearRect(0,0,w,h);
    const dims=[0,1,2].map(k=>{
      const a=points.map(p=>p[k]),lo=Math.min(...a),hi=Math.max(...a);
      return {k,mid:(lo+hi)/2,span:hi-lo};
    }).sort((a,b)=>b.span-a.span||a.k-b.k);
    const [a,b]=dims,scale=Math.min((w-50)/Math.max(.00001,a.span),(h-44)/Math.max(.00001,b.span));
    const xy=points.map(p=>[w/2+(p[a.k]-a.mid)*scale,h/2-(p[b.k]-b.mid)*scale]);
    c.strokeStyle='#c2dce1';c.lineWidth=3;c.lineJoin='round';c.beginPath();
    for(const [x,y] of xy)c.lineTo(x,y);
    c.stroke();
    c.fillStyle='#c2dce1';c.font='17px "Segoe UI",sans-serif';c.fillText('XYZ'[a.k]+' / '+'XYZ'[b.k],7,18);
    const [x,y]=xy[0];
    const next=xy.find(p=>Math.hypot(p[0]-x,p[1]-y)>23)??xy[1];
    c.fillStyle='#ff994e';c.beginPath();c.arc(x,y,7,0,2*Math.PI);c.fill();
    c.save();c.translate(x,y);c.rotate(Math.atan2(next[1]-y,next[0]-x));
    c.beginPath();c.moveTo(28,0);c.lineTo(12,-8);c.lineTo(12,8);c.fill();c.restore();
  }
  function drlReport(root,lamps){
    const table=document.createElement('table'),header=table.createTHead().insertRow(),body=table.createTBody();
    for(const title of [t('灯位','Side'),t('实际材质','Material'),t('灯点数','Points')]){
      const cell=document.createElement('th');cell.scope='col';cell.textContent=title;header.append(cell);
    }
    for(const side of ['l','r']){
      const row=body.insertRow(),label=document.createElement('th');
      label.textContent=side==='l'?t('左','Left'):t('右','Right');label.scope='row';row.append(label);
      const {count,material,mode}=drlResult(lamps,side);
      row.dataset.side=side;row.dataset.material=mode;
      row.insertCell().textContent=material;row.insertCell().textContent=count;
    }
    root.replaceChildren(table);
    const info=tubeInfo(lamps);
    if(info){
      const details=document.createElement('output');
      details.className='ol-tube';details.textContent=info;root.append(details);
    }
  }
  // An empty output can be an alias, a failed search or an explicit edit.
  // Only an empty list in the author's recipe means the user turned it off.
  function lightState(lamps,name,manual={},fallback){
    const chosen=manual.lampSources?.[name]??manual.lamps?.[name];
    const disabled=chosen?.length===0,side=name.at(-1);
    const alias=lamps.sharedHigh&&/^headlight_hi_[lr]$/.test(name)?'headlight_'+side:
      lamps.sharedBrake&&/^brakelight_[lr]$/.test(name)?'taillight_'+side:
      lamps.daytimeIndicators&&/^indicator_[lr]f$/.test(name)?'drlight_'+name.slice(-2):null;
    const shared=!disabled&&alias&&lamps.points[alias]?.length?alias:null,target=shared??name;
    const authored=!!(chosen||manual.lampAreas?.[name]);
    const edited=lamps.sources?.[target]==='manual'||lamps.sources?.[target]==='area';
    const r=edited?undefined:lamps.recognition?.[target]??fallback?.recognition?.[target];
    const count=lamps.points[target]?.length??0,fit=lamps.opticalFaces?.[target];
    const missing=!disabled&&(!count||lamps.sources?.[target]==='estimated');
    const cluster=r?.reason==='cluster',grouped=missing&&(r?.reason==='unresolved'||cluster);
    return {disabled,authored,shared,target,r,count,fit,missing,grouped,cluster};
  }
  // A geometric reference can be the same physical lens for several
  // actions. A generated cover is never part of the original lens count.
  function lensCounts(lamps,report=lamps?.coverReport){
    const kept=new Set(report?.preserved??[]),refs=new Set();
    for(const r of Object.values(lamps?.recognition??{})){
      for(const id of [r?.lensId,...(r?.lensIds??[])])
        if(id&&!kept.has(id)&&!kept.has(id+'@cover'))refs.add(id);
    }
    return {original:kept.size+refs.size,reference:refs.size,added:report?.generated?.length??0};
  }
  function lensSummary(lamps,report=lamps?.coverReport){
    const c=lensCounts(lamps,report);
    return t('模型灯罩 ','Model lenses ')+c.original+
      (c.reference?t('（含 '+c.reference+' 个定位参考罩）',' ('+c.reference+' for reference only)'):'');
  }
  function barNote(lamps,name){
    const records=lamps?.recognition;
    const found=name?records?.[name]?.separateBar||records?.[lightState(lamps,name).target]?.separateBar:
      Object.values(records??{}).some(r=>r?.separateBar);
    return found?t('另有独立灯条，请核对用途。','Check the function of the separate light bar.'):'';
  }
  function fittedLabel(fit){
    if(fit.partition&&fit.sourceCells?.length===1)return t('灯室分区','Cell segment');
    return t('已拟合 ','Fitted ')+fit.cells+t(' 个灯室',fit.cells===1?' cell':' cells');
  }
  function fittedCells(lamps,names){
    const fits=lamps?.opticalFaces??{},selected=new Set(names??Object.keys(fits));
    let count=0;
    for(const k of selected){
      const f=fits[k];
      if(!f)continue;
      // In separate mode two actions can partition a single physical lens.
      if(f.partition&&selected.has(f.partition)&&f.sourceCells?.length){
        selected.delete(f.partition);
        count+=f.sourceCells.length;
      }else count+=f.cells;
    }
    return count;
  }
  // Only describe actions the generated plan actually shares. An assembly
  // may contain multiple optical cells but a single game control address.
  function clusterNote(lamps,name){
    if(!lamps)return '';
    const keys=name?[lightState(lamps,name).target]:Object.keys(lamps.opticalFaces??{});
    const fitted=keys.filter(k=>lamps.recognition?.[k]?.reason==='cluster'&&lamps.opticalFaces?.[k]);
    if(!fitted.length)return '';
    const front=fitted.some(k=>k.startsWith('headlight_')),rear=fitted.some(k=>/^(?:tail|brake)light_/.test(k));
    const multi=fitted.some(k=>Math.max(lamps.opticalFaces[k].cells,lamps.recognition[k].cells??0)>1);
    const notes=[];
    if(multi)notes.push(t('多透镜灯组无法自动判断各排用途。','Lens geometry alone cannot identify the function of each row.'));
    else if(!name)notes.push(t('已拟合灯面，请核对用途。','Surface fitted. Check its function.'));
    if((front||!name)&&lamps.sharedHigh)notes.push(t('远近光共用灯面。','Low and high beams share a surface.'));
    if((rear||!name)&&lamps.sharedBrake)notes.push(t('尾灯和刹车灯共用灯面。','Tail and brake lights share a surface.'));
    if(name&&front&&lamps.sharedHigh)notes.push(t('如需分配，请选「独立灯面」并分别圈选。','Choose Separate surfaces and draw each beam to assign them manually.'));
    else if(name&&rear&&lamps.sharedBrake)notes.push(t('如需分配，请选「分开点亮」并分别圈选。','Choose Separate and draw each light to assign them manually.'));
    else notes.push(t('可按功能手动圈选。','Draw an area for each function to assign it manually.'));
    return notes.join(t('',' '));
  }
  function frontReport(root,lamps,manual){
    const table=document.createElement('table'),head=table.createTHead().insertRow();
    table.setAttribute('aria-label',t('各侧前灯的控制点数','Front control points by side'));
    const day=lamps.daytimeIndicators===true?t('日行/转向','DRL/turn'):t('日行','DRL');
    for(const title of [t('每侧控制点','Control points'),day,t('近光','Low'),t('远光','High')]){
      const cell=document.createElement('th');cell.scope='col';cell.textContent=title;head.append(cell);
    }
    const body=table.createTBody();
    const reason={
      manual:t('手动灯位','Manual'),joint:t('独立关节','Joint binding'),
      dots:t('点阵灯','Dot matrix'),single:t('单点控制','Single control'),missing:t('未分离','Unsplit'),
      compact:t('保留原灯面','Unchanged'),budget:t('达到生成上限','Size limit'),off:t('原方案','Original')
    };
    for(const side of ['l','r']){
      const result=lamps.separation?.[side],row=body.insertRow(),label=document.createElement('th');
      row.dataset.side=side;row.dataset.result=result?.mode??'kept';
      const low=lightState(lamps,'headlight_'+side,manual);
      const status=low.disabled?t('近光已停用','Low beam off'):low.grouped?t('灯组待分配','Unassigned assembly'):
        low.missing?t('近光待定位','Low beam unplaced'):
        low.fit&&low.cluster?fittedLabel(low.fit):
        low.r?.pointOnly?t('仅有灯点','Points only'):
        low.fit?t('反光碗灯面','Fitted reflector'):low.authored?t('手动灯位','Manual'):
        result?.mode==='split'?t('已分离','Split'):result?.mode==='source'?t('原车日行灯','Source DRL'):
        reason[result?.reason]??(lamps.lampSeparation==='off'?reason.off:t('保留原灯面','Unchanged'));
      label.scope='row';label.textContent=(side==='l'?t('左','L'):t('右','R'))+' · '+status;row.append(label);
      for(const name of groups(side)){
        const cell=row.insertCell();cell.dataset.lamp=name;
        const state=lightState(lamps,name,manual);
        cell.textContent=state.disabled?t('关','Off'):state.shared?t('共用','Shared'):
          state.missing?'—':String(state.count);
        if(state.missing)cell.title=state.grouped?t('已识别灯组，用途待分配','Assembly found. Assign a function.'):t('待定位','Unplaced');
      }
    }
    root.replaceChildren(table);
  }
  function markFront(root,active){
    for(const cell of root.querySelectorAll('td[data-lamp]'))
      cell.classList.toggle('ol-active',active(cell.dataset.lamp));
  }
  function mapGroups(c,cuts,undo){
    if(!c?.parts)return;
    for(const {id,spans} of cuts){
      const ids=spans.map((_,i)=>id+'g'+(i+1));
      if(!undo){
        if(c.parts[id])for(const child of ids)c.parts[child]=c.parts[id];
        delete c.parts[id];
      }else{
        const kinds=new Set(ids.map(k=>c.parts[k]));
        if(kinds.size>1)throw Error(t('分组内的灯罩设置不同，合并前请先统一。','Resolve different lens assignments before merging these parts.'));
        if(c.parts[ids[0]])c.parts[id]=c.parts[ids[0]];
        for(const child of ids)delete c.parts[child];
      }
    }
  }
  function install(a){
    const {root,ctx,$,key,btn,select,lights,copy}=a;
    const error=e=>V.ui.toast(V.i18n.text(e.message??String(e)),true);
    const choices={auto:t('自动识别','Detect'),housing:t('灯壳','Housing'),core:t('灯芯','Emitter'),cover:t('透明灯罩','Lens'),exclude:t('不参与识别','Exclude')};
    const areaChoices={connected:t('连通区域','Connected patch'),part:t('整个分件','Entire part'),material:t('相同材质','Same material'),emission:t('发光贴图','Emissive map')};
    const duo=(...s)=>'<div class="ol-pair">'+s.join('')+'</div>';
    const section=(id,name,content)=>'<details class="ol-detail" id="nv-fit-'+id+'"><summary>'+name+'</summary><div class="ol-inside">'+content+'</div></details>';
    $('lampStyle').insertAdjacentHTML('beforebegin','<div id="nv-fit-adaptive" class="ol-panel" hidden>'+
      '<div class="ol-title"><b>'+t('自适应车灯','Adaptive lights')+'</b>'+btn('bench',t('全车试灯','Test lights'))+'</div>'+
      V.ui.lampMatch.markup({section,select,btn,duo})+
      '<output id="nv-fit-lensInfo"></output>'+
      '<div id="nv-fit-pathWarning" hidden><output role="alert"></output>'+btn('reviewPath',t('检查失效路径','Review path'))+'</div>'+
      section('frontLights',t('日行灯与主灯','DRL and headlights')+' <span id="nv-fit-frontStatus"></span>',
        select('lampSeparation',t('日行灯分离','Daytime lights'),separationModes())+
        select('headlampCores',t('每侧主灯灯芯数上限','Maximum cores per side'),{auto:t('自动判断','Automatic'),
          1:t('最多 1 个','Up to 1'),2:t('最多 2 个','Up to 2'),3:t('最多 3 个','Up to 3'),4:t('最多 4 个','Up to 4')})+
        '<p id="nv-fit-frontNote"></p><div id="nv-fit-frontReport" class="ol-report" aria-live="polite"></div>')+
      section('drlRibbon',t('日行灯光色与亮度','DRL colour and brightness')+' <span id="nv-fit-drlStatus"></span>',
        select('drlSurface',t('日行灯模式','Daytime light mode'),drlModes())+
        '<p id="nv-fit-drlHint">'+t('选择「常亮灯底」可调冷暖和亮度，熄灯或转向时仍可能亮。只对有立体灯腔的日行灯生效。',
          'Choose Always on to adjust colour and brightness on compatible DRL tubes. They may stay lit when lights are off or indicators are on.')+'</p>'+
        '<div id="nv-fit-ledTools" hidden>'+
          duo(select('drlTint',t('日行灯光色','DRL colour'),tintLabels()),
            '<label>'+t('亮度','Intensity')+' (1–60)<input id="nv-fit-drlIntensity" type="number" min="1" max="60" step="1" style="display:block;width:100%;margin:5px 0 0"></label>')+
          '<input id="nv-fit-intensitySlider" type="range" min="1" max="60" step="1" aria-label="'+t('灯底亮度','Floor intensity')+'" style="width:100%;margin:6px 0;accent-color:var(--os-orange)">'+
          '<output id="nv-fit-ledSample" style="position:relative;padding-left:74px"><span style="position:absolute;inset:1px auto 1px 0;width:64px;border-radius:4px"></span><b></b></output></div>'+
        '<fieldset id="nv-fit-drlTuning"><legend>'+t('灯点密度','Point density')+'</legend>'+
          '<input id="nv-fit-drlSlider" type="range" min="10" max="100" step="1" aria-label="'+t('日行灯点密度','DRL point density')+'">'+
          '<input id="nv-fit-drlDensity" type="number" min="10" max="100" step="1" aria-label="'+t('日行灯点密度百分比','DRL point density percent')+'"><span>%</span></fieldset>'+
        '<p id="nv-fit-drlNote"></p><div id="nv-fit-drlInfo" class="ol-report" aria-live="polite"></div>')+
      section('coverOptions',t('灯罩与零件识别','Lenses and parts'),
        select('lampTubes',t('尾灯、制动、转向与倒车灯','Tail, brake, indicator and reverse lights'),
          {auto:t('自动生成立体灯腔','Fit light tubes automatically'),off:t('保留原灯面','Keep original surfaces')})+
        '<output id="nv-fit-tubeInfo" class="ol-tube"></output>'+
        select('coverMode',t('透明灯罩','Lens handling'),{auto:t('保留原罩','Keep original lenses'),assist:t('保留原罩，补齐缺失','Add missing lenses'),off:t('仅手动指定','Manual assignments only')})+
        '<p id="nv-fit-coverNote"></p>'+
        select('throughLens',t('选取灯面与投射位置','Light surface and origin picking'),{through:t('穿过灯罩选灯芯','Pick through lenses'),visible:t('从最外层选取','Pick outer surface')})+
        select('opticalPart',t('模型分件','Source part'))+
        duo(btn('pickPart',t('在车上选取','Pick a part')),btn('showPart',t('查看分件','Show part')))+
        select('coverRole',t('分件用途','Part role'),choices)+'<output id="nv-fit-partInfo"></output>'+
        '<div id="nv-fit-lensList"></div>')+
      section('lightModes',t('远近光与采样','Beam modes and sampling'),
        select('headMode',t('远近光灯面','Low and high beams'),{auto:t('自动判断','Automatic'),shared:t('共用近光灯面','Share low beams'),separate:t('独立灯面','Separate surfaces')})+
        select('sampling',t('未分离的连续主灯采样','Unsplit headlight sampling'),{auto:t('均衡 · 每侧每组最多 24 点','Balanced · up to 24 per side'),compact:t('精简 · 每侧每组最多 8 点','Compact · up to 8 per side'),dense:t('密集 · 保留全部拟合点','Dense · all fitted points')})+
        '<p>'+t('采样保留完整灯面。分离后的主灯按灯芯数生成。','Sampling keeps the full surface. Split headlights use the core count.')+'</p>')+'</div>');
    $('lampFunction').insertAdjacentHTML('afterend','<div class="ol-panel" id="nv-fit-author" hidden>'+
      '<div id="nv-fit-dayTools">'+btn('findDay',t('从模型识别此侧日行灯','Find DRL on this side'))+'</div>'+
      '<div id="nv-fit-indicators">'+select('turnArea',t('共用灯面范围','Shared indicator area'),{auto:t('自动分区','Adaptive'),full:t('整条灯带','Full strip'),local:t('锚点附近','Around anchor')})+'</div>'+
      section('pathTools',t('灯腔路径与接缝','Tube paths and seams'),
        '<div id="nv-fit-pathInputs">'+select('pathIndex',t('独立路径','Path'))+
        '<canvas id="nv-fit-pathPlot" width="496" height="152" aria-label="'+t('橙色圆点为接缝，箭头为采样方向','Orange dot marks the seam. The arrow shows sampling direction.')+'"></canvas>'+
        '<output id="nv-fit-pathInfo"></output>'+
        select('pathRing',t('双环采样','Double loop'),{auto:t('自动 · 中线','Automatic · Centreline'),inner:t('内环','Inner edge'),outer:t('外环','Outer edge')})+
        duo('<label>'+t('接缝顶点','Seam vertex')+'<input id="nv-fit-pathSeam" type="number" min="0" step="1"></label>',
          select('pathReverse',t('采样方向','Direction'),{forward:t('正向','Forward'),reverse:t('反向','Reverse')}))+
        '<p>'+t('橙点标出接缝，箭头指向下一灯点。顶点从 0 开始编号。','The orange dot marks the seam. The arrow points to the next light point. Vertex numbering starts at 0.')+'</p></div>'+
        '<p id="nv-fit-pathNote"></p>'+btn('resetPath',t('重置本组全部路径','Reset paths for this group')))+
      '<div id="nv-fit-projection">'+section('beamOrigin',t('道路投射器','Road projector'),'<output id="nv-fit-centre"></output>'+
        duo(btn('pickCentre',t('点选投射位置','Pick origin')),btn('resetCentre',t('恢复自动','Auto origin')))+
        btn('mirrorCentre',t('镜像投射位置到对侧','Mirror origin to other side'))+
        '<p id="nv-fit-originNote"></p>'+
        select('beamLink',t('光轴角度','Beam angles'),{linked:t('左右联动','Linked'),independent:t('左右独立','Adjust each side')})+
        btn('resetAim',t('恢复自动角度','Reset beam angles'))+
        '<p id="nv-fit-aimNote"></p>')+'</div>'+
      section('surfaceTools',t('从模型提取灯面','Use model surfaces'),select('partMode',t('选取方式','Selection'),areaChoices)+
        '<p id="nv-fit-selectionHint"></p>'+duo(btn('pickSurface',t('点选追加','Pick to add')),btn('brush',t('画笔涂选','Brush')))+
        btn('reflectArea',t('镜像选区到对侧','Mirror area to other side')))+
      '<output id="nv-fit-actionHint" aria-live="polite"></output></div>');
    const cores=$('headlampCores');
    cores.prepend(cores.querySelector('[value=auto]'));
    let lastModel,bench,mode='',seq=0,activePart='',lastReport,lastHeads;
    function reset(){
      mode='';seq++;
      for(const b of ['pickCentre','pickSurface','pickPart'])$(b).setAttribute('aria-pressed','false');
      $('actionHint').textContent='';
    }
    const name=()=>key(),side=()=>name().at(-1);
    const originKey=()=>beamKey(name(),a.heads()?.lamps.sharedHigh);
    const partTitle=p=>p.name+' · '+p.material+' · '+p.id;
    const update=(changes,rerun=false)=>{
      const next={...a.state().manual,...changes};
      for(const k in next)if(next[k]===undefined)delete next[k];
      validate(next);a.replace(next,rerun);
    };
    const act=fn=>async()=>{
      if(!a.ready())return;
      try{await fn()}catch(e){a.refresh();error(e)}
    };
    function bind(k,fn){$(k).onclick=act(fn)}
    function watch(k,fn){$(k).onchange=act(()=>fn($(k).value))}
    const matching=V.ui.lampMatch.install(a,{update,watch,bind,preview:openBench});
    const rememberedLED=new WeakMap();
    function showLED(){
      const {rgb,power,label}=ledPreview({drlTint:$('drlTint').value,drlIntensity:$('drlIntensity').valueAsNumber});
      const sample=$('ledSample'),srgb=v=>Math.round(255*(v<.0031308?12.92*v:1.055*Math.pow(v,1/2.4)-.055));
      sample.querySelector('span').style.backgroundColor='rgb('+rgb.map(c=>srgb(c*power)).join(',')+')';
      sample.querySelector('b').textContent=label;
    }
    let pathName='',pathIndex=0;
    function drawPath(){
      const heads=a.heads(),paths=heads?.lamps.ribbon?.[name()]?.paths??[];
      const saved=a.state().manual.lampPaths?.[name()],bad=heads?.invalidPaths??[];
      $('pathWarning').hidden=!bad.length;
      if(bad.length)$('pathWarning').querySelector('output').textContent=bad.map(k=>lights[k]).join(' / ')+
        t(' 的路径与当前灯面不符。预览改用自动路径，生成前请重新选择或重置。',' has incompatible paths. Preview uses automatic paths. Adjust or reset before building.');
      $('pathTools').hidden=!paths.length&&!saved?.length;
      $('pathInputs').hidden=!paths.length;
      $('resetPath').disabled=!saved?.length;
      $('pathNote').textContent=!paths.length?t('当前灯面未生成灯腔。保留已保存的路径。','No tube on the current surface. Saved paths are retained.'):
        bad.includes(name())?t('原路径失效。请重置本组后重新设置。','The saved path is invalid. Reset this group before editing.'):'';
      $('pathNote').hidden=!$('pathNote').textContent;
      if(!paths.length)return;
      if(pathName!==name()||pathIndex>=paths.length){pathName=name();pathIndex=0}
      $('pathIndex').replaceChildren(...paths.map((p,i)=>new Option((i+1)+' / '+paths.length+' · '+Math.round(p.length*1000)+' mm',String(i))));
      $('pathIndex').value=String(pathIndex);
      const p=paths[pathIndex];
      $('pathSeam').max=p.vertices-1;$('pathSeam').value=p.seam;
      $('pathReverse').value=p.reverse?'reverse':'forward';
      $('pathRing').parentElement.hidden=!p.paired;$('pathRing').value=p.ring;
      $('pathInfo').textContent=t('顶点 ','Vertices ')+'0–'+(p.vertices-1)+' · '+p.count+t(' 个灯点',' points');
      pathPlot($('pathPlot'),heads.lamps.points[name()].slice(p.start,p.start+p.count));
    }
    watch('pathIndex',value=>{pathIndex=Number(value);drawPath()});
    for(const k of ['pathSeam','pathReverse','pathRing'])watch(k,()=>{
      const field=$('pathSeam'),seam=field.valueAsNumber;
      if(!Number.isInteger(seam)||!field.validity.valid)throw Error(t('接缝顶点范围为 ','Seam vertex range is ')+'0–'+field.max);
      const setting={seam,reverse:$('pathReverse').value==='reverse',ring:$('pathRing').value};
      const paths=a.heads()?.invalidPaths?.includes(name())?
        setPath(a.state().manual.lampPaths,name(),null):a.state().manual.lampPaths;
      update({lampPaths:setPath(paths,name(),pathIndex,setting)});
    });
    bind('resetPath',()=>update({lampPaths:setPath(a.state().manual.lampPaths,name(),null)}));
    bind('reviewPath',()=>{
      const [k]=a.heads()?.invalidPaths??[];
      if(!k)return;
      $('lamp').value=k;$('lamp').dispatchEvent(new Event('change',{bubbles:true}));
      $('pathTools').open=true;$('pathTools').scrollIntoView({block:'nearest'});
    });
    function partInfo(){
      const {auto,manual,model}=a.state();
      activePart=$('opticalPart').value;
      const row=auto.lamps.coverReport?.parts.find(x=>x.id===activePart);
      const role=manual.lampCovers?.parts?.[activePart]??'auto';
      $('coverRole').value=role;
      const n=model.parts.find(p=>p.id===activePart)?.indices.length/3;
      $('partInfo').textContent=!n?'':row?.reason==='protected'?t('此分件受保护，沿用原绑定。','Protected part. Original binding kept.'):
        row?.split?t('按表面拆分 · 灯罩 ','Split · Lens ')+row.coverFaces+' / '+row.faces+t(' 面，其余保留。',' faces. Remainder kept.'):
        (row?choices[row.role]:t('沿用模型','Source'))+' · '+n+t(' 面',' faces');
    }
    function paint(){
      const {model,auto,manual,exact,fill}=a.state(),report=auto.lamps.coverReport;
      matching.paint();
      const separation=manual.lampSeparation??'off',dots=manual.lampStyle==='dots',heads=a.heads();
      const surface=manual.drlSurface??'legacy',density=manual.drlDensity??100;
      $('drlSurface').value=surface;$('drlSurface').disabled=dots;
      const led=surface==='led'&&!dots;
      $('ledTools').hidden=!led;
      $('drlHint').hidden=led||dots;
      for(const k of ['drlIntensity','intensitySlider','drlTint'])$(k).disabled=!led;
      if(led){
        const {drlTint,drlIntensity}=ledValues(manual);
        $('drlTint').value=drlTint;$('intensitySlider').value=$('drlIntensity').value=drlIntensity;
        showLED();
      }
      $('drlSlider').value=$('drlDensity').value=density;
      $('drlTuning').disabled=dots||surface==='legacy';
      const noFloor=led&&heads&&!['drlight_lf','drlight_rf'].some(k=>steadyDRL(heads.lamps,k));
      $('drlStatus').textContent=dots?t('点阵','Dot matrix'):surface==='legacy'?drlModes().legacy:
        surface==='switched'?t('转向优先','Indicators first'):noFloor?t('未生成常亮灯底','No compatible tube'):
        led?ledPreview(manual).label:surface==='strip'?t('优先灯带','Prefer strip'):t('自动','Auto');
      $('drlNote').textContent=dots?t('在「全车灯效与自动识别」中切换至「连续灯面」，即可调整日行灯带。','Choose Continuous in Light styles and detection to adjust DRL strips.'):
        surface==='legacy'?t('旧作品沿用原材质和灯点。切换到自动可启用灯带并调节密度。','Older projects keep the original material and points. Choose Automatic to enable strips and adjust density.'):
        surface==='led'?ledNote(heads?.lamps)+(!heads?t(' 预览暂不可用，请用全车试灯检查。',' Preview unavailable. Check the result in Test lights.'):''):
        !heads?t('预览暂不可用，请用全车试灯检查。','Preview unavailable. Check the result in Test lights.'):
        surface==='switched'?switchedNote(heads.lamps):
        t('适合的灯面会生成灯底和侧壁，沿边界或双环中线等距采样。密度只影响自动和圈选日行灯。','Suitable surfaces get a base and side walls, with points evenly spaced along the edge or between two loops. Density affects detected and drawn DRLs only.')+
        (surface==='strip'?t(' 无法成腔时优先使用独立灯带材质。',' A separate strip is preferred where a tube cannot be built.'):
          t(' 无法成腔时保留连续灯面。',' Other surfaces keep the continuous material.'));
      $('drlInfo').hidden=!heads;
      if(heads&&lastHeads!==heads.lamps)drlReport($('drlInfo'),heads.lamps);
      $('lampSeparation').value=separation;$('lampSeparation').disabled=dots;
      $('headlampCores').value=manual.headlampCores??'auto';$('headlampCores').disabled=dots||separation==='off';
      $('frontStatus').textContent=dots?t('点阵灯','Dot matrix'):separationModes()[separation];
      $('frontNote').textContent=dots?t('点阵灯保留原有灯点。切回连续灯面可调整分离方式。','Dot matrix keeps its own points. Choose Continuous to change separation.'):
        separation==='off'?t('沿用原有布局。旧作品默认关闭分离，可随时切回自动。','Uses the original layout. Older projects start with separation off. Choose Automatic to enable it.'):
        !heads?t('前灯预览暂不可用，请用全车试灯检查设置。','Front preview unavailable. Use Test lights to check the settings.'):
        t('仅分离自动识别的连续主灯。灯面较小时灯芯数可能减少。保留独立日行灯、手动灯位和投射位置。','Only automatic continuous headlights are split. Small surfaces may fit fewer cores. Existing DRLs, manual lights and projector origins stay in place.');
      const panel=$('frontReport');
      panel.hidden=!heads;
      if(heads){
        if(lastHeads!==heads.lamps){frontReport(panel,heads.lamps,manual);lastHeads=heads.lamps}
        markFront(panel,k=>k===name());
      }
      const splits=report?.parts.filter(p=>p.split)??[];
      const resolved=heads?.lamps,tubes=Object.values(resolved?.ribbon??{}).filter(r=>r.emitter==='tube').length;
      $('lensInfo').textContent=lensSummary(resolved??auto.lamps,report)+'  ·  '+t('混合分件拆分 ','Split parts ')+splits.length+
        (resolved?'  ·  '+t('灯腔 ','Tubes ')+tubes+'  ·  '+t('补罩 ','Added lenses ')+(resolved.coverReport?.generated?.length??0):'');
      $('lampTubes').value=manual.lampTubes??'off';$('lampTubes').disabled=dots;
      $('tubeInfo').textContent=dots?t('点阵灯不生成灯腔。','Dot lights have no tubes.'):
        manual.lampTubes!=='auto'?t('日行灯由上方灯带材质单独控制。','The DRL material above is independent.'):
        resolved?tubeInfo(resolved,lights)||t('当前没有适合成腔的其他灯带。','No other strips qualify for tubes.'):
          t('请在全车试灯中查看生成结果。','Open Test lights to check the output.');
      $('coverMode').value=manual.lampCovers?.mode??'auto';
      const assist=$('coverMode').value==='assist';
      $('coverNote').textContent=$('coverMode').value==='off'?t('保留手动指定的灯罩。','Keeps manually assigned lenses.'):
        assist?t('只为缺罩的连续发光面补罩。点阵不补罩。试灯时可单独查看。','Adds covers only for exposed continuous surfaces. Check the result in Test lights.'):
        t('自动保留原有灯罩，不额外生成。','Preserve original lenses without adding new geometry.');
      if(model!==lastModel||report!==lastReport){
        if(model!==lastModel)activePart='';
        lastModel=model;lastReport=report;
        // The source inspection includes original tints decoded from textures.
        // Later previews also contain user edits and cannot supply reset values.
        root.dispatchEvent(new CustomEvent('nv-fit-lenses',{detail:{model,lamps:auto.lamps}}));
        const ids=new Set(report?.parts.map(p=>p.id));
        const rank=p=>ids.has(p.id)?0:p.role==='车灯'?1:p.role==='玻璃'?2:3;
        const order=model.parts.slice().sort((a,b)=>rank(a)-rank(b));
        const list=document.createDocumentFragment();
        for(const p of order)list.append(new Option(partTitle(p),p.id));
        $('opticalPart').replaceChildren(list);
        if(order.some(p=>p.id===activePart))$('opticalPart').value=activePart;
        $('lensList').replaceChildren();
        for(const r of splits){
          const link=document.createElement('button');
          link.type='button';link.textContent=r.id+' · '+r.coverFaces+' / '+r.faces+t(' 面',' faces');
          link.onclick=()=>{$('opticalPart').value=r.id;partInfo();a.highlight(r.id,true)};
          $('lensList').append(link);
        }
      }
      partInfo();
      $('headMode').value=manual.headlampMode??'auto';$('sampling').value=manual.lampSampling??'dense';
      $('sampling').disabled=manual.lampStyle==='dots';
      $('turnArea').value=manual.turnCoverage?.[name()]??'auto';
      $('indicators').hidden=!name().startsWith('indicator_')||!!fill||exact;
      $('projection').hidden=!name().startsWith('headlight');
      drawPath();
      $('dayTools').hidden=!name().startsWith('drlight')||exact||!!fill;
      $('surfaceTools').hidden=exact;$('reflectArea').hidden=!fill;
      const target=originKey(),c=manual.beamCenters?.[target],origin=projector(heads?.lamps,name())?.origin;
      const mm=p=>p.map(x=>Math.round(x*1000)).join(' / ')+' mm';
      $('centre').textContent=c?mm(c):origin?t('自动 · ','Auto · ')+mm(origin):t('跟随灯面中心','Automatic surface centre');
      $('originNote').textContent=heads?.lamps.sharedHigh?
        t('远近光共用此投射位置。已保存的独立远光位置在分开后恢复。','Both beams share this origin. Switching back to separate beams restores any high beam origin.'):
        target.startsWith('hi_')?t('只移动本侧远光投射器，灯面保持原位。','Moves only this high beam projector. The surface stays in place.'):
        t('只移动本侧近光投射器，灯面保持原位。','Moves only this low beam projector. The surface stays in place.');
      const splitAim=independent(manual.beamAim??heads?.lamps.beamAim);
      $('beamLink').value=splitAim?'independent':'linked';
      $('resetAim').disabled=!manual.beamAim;
      $('aimNote').textContent=splitAim?t('下方角度只调当前一侧。恢复联动会将本侧角度应用到两侧。','The angles below affect this side only. Linking copies these angles to both sides.'):
        t('两侧共用俯仰和外偏角。可改为左右独立校准。','Both sides use the same pitch and spread. Choose separate angles for asymmetric aim.');
      $('resetCentre').disabled=$('mirrorCentre').disabled=!c;
      hint();
    }
    function hint(){
      $('selectionHint').textContent=$('partMode').value==='emission'?
        t('按自发光纹理的面中心亮度选面。细节不足时请改用画笔。','Samples the centre of each face in the emissive map. Brush in small details.'):
        t('只提取当前灯位一侧的三角面。复杂模型请先放大。','Selects triangles on the active corner. Zoom in for small parts.');
    }
    let lastCovers,mask;
    function skipFaces(){
      if($('throughLens').value!=='through')return;
      const {auto,model}=a.state();
      if(lastCovers!==auto.covers){
        lastCovers=auto.covers;
        mask=V.ui.lightSelection.coverMask(model,auto.covers);
      }
      return mask;
    }
    function pick(k){
      if(mode===k){a.refresh();return}
      a.refresh();mode=k;const ticket=++seq,light=name(),{model,coords,manual}=a.state();
      $(k).setAttribute('aria-pressed','true');
      const message=t('点击模型选择 · Esc 取消','Pick on the car · Esc cancels');
      ctx.label(message);$('actionHint').textContent=message;
      const skipped=k==='pickPart'?undefined:skipFaces();
      ctx.viewer().assist({front:ctx.front(),skipFaces:skipped,pickPoint:async(id,hit,face)=>{
        if(!a.ready()||ticket!==seq)return;
        try{
          if(k==='pickPart'){
            $('opticalPart').value=id;partInfo();a.refresh();a.highlight(id);return;
          }
          if(k==='pickCentre'){
            const p=coords.convert(hit);
            if(p[1]<=0||p[0]*(side()==='l'?-1:1)<0)throw Error(t('请在对应一侧的车头点选。','Pick the matching front corner.'));
            update({beamCenters:{...manual.beamCenters,[originKey()]:p}});return;
          }
          const patch=await V.ui.lightSelection.fromPick(model,coords,light,id,face,$('partMode').value,skipped);
          if(seq!==ticket||!a.ready())return;
          a.append(patch);
        }catch(e){if(ticket===seq){a.refresh();error(e)}}
      }});
    }
    function hide(){reset();lastHeads=undefined;$('author').hidden=$('adaptive').hidden=true;bench?.close();bench=null}
    function show(){reset();$('author').hidden=$('adaptive').hidden=false;paint()}
    watch('throughLens',()=>a.refresh());watch('partMode',hint);watch('opticalPart',()=>{partInfo();a.highlight(activePart)});
    watch('coverRole',role=>{
      const {manual}=a.state(),parts={...manual.lampCovers?.parts};
      if(role==='auto')delete parts[activePart];else parts[activePart]=role;
      update({lampCovers:{...manual.lampCovers,parts}},true);
    });
    watch('coverMode',v=>update({lampCovers:{...a.state().manual.lampCovers,mode:v}},true));
    watch('lampTubes',v=>update({lampTubes:v}));
    watch('turnArea',v=>update({turnCoverage:{...a.state().manual.turnCoverage,[name()]:v}}));
    watch('sampling',v=>update({lampSampling:v}));watch('headMode',v=>update({headlampMode:v}));
    watch('lampSeparation',v=>update({lampSeparation:v}));
    watch('headlampCores',v=>update({headlampCores:v==='auto'?undefined:Number(v)}));
    watch('drlSurface',v=>{
      const {manual,model}=a.state();
      if(manual.drlSurface==='led')rememberedLED.set(model,ledValues(manual));
      const values=v==='led'?rememberedLED.get(model)??ledValues({}):{drlTint:undefined,drlIntensity:undefined};
      update({drlSurface:v,...values});
    });
    watch('drlTint',v=>{if(!$('drlTint').disabled)update({drlTint:v})});
    for(const [id,other] of [['intensitySlider','drlIntensity'],['drlIntensity','intensitySlider']]){
      const input=$(id);
      input.oninput=()=>{
        if(input.disabled||!input.value||!input.validity.valid)return;
        $(other).value=input.value;showLED();
      };
      watch(id,()=>{
        if(input.disabled)return;
        if(!input.value||!input.validity.valid)throw Error(t('灯底亮度应为 1 至 60 的整数。','Enter a whole number from 1 to 60 for floor intensity.'));
        update({drlIntensity:input.valueAsNumber});
      });
    }
    // Update the readout on every movement. Run the fitter once on release.
    for(const [id,other] of [['drlSlider','drlDensity'],['drlDensity','drlSlider']]){
      const input=$(id);
      input.oninput=()=>{if(input.value&&input.validity.valid)$(other).value=input.value};
      watch(id,()=>{
        const n=input.valueAsNumber;
        if(!Number.isInteger(n)||n<10||n>100){
          throw Error(t('日行灯点密度应为 10 至 100 的整数。','Enter a whole number from 10 to 100 for DRL point density.'));
        }
        update({drlDensity:n});
      });
    }
    for(const id of ['pickPart','pickCentre','pickSurface'])bind(id,()=>pick(id));
    bind('brush',()=>a.drawBrush());
    bind('showPart',()=>a.highlight(activePart));
    bind('findDay',()=>{
      const {model,coords,manual}=a.state();
      if(manual.lamps?.[name()]?.length)throw Error(t('请先恢复自动，保留现有手动灯位。','Reset this light to automatic before detecting it.'));
      const patch=V.ui.lightSelection.daylight(model,coords,name(),manual.lampCovers,skipFaces());
      if(!patch)throw Error(t('未找到独立日行灯，请在模型上圈选或添加灯点。','No separate DRL found. Draw an area or add a point.'));
      a.append(patch);
    });
    bind('resetCentre',()=>{
      const map={...a.state().manual.beamCenters};delete map[originKey()];
      update({beamCenters:Object.keys(map).length?map:undefined});
    });
    bind('resetAim',()=>update({beamAim:undefined}));
    bind('mirrorCentre',()=>{
      const k=originKey(),map={...a.state().manual.beamCenters},[x,y,z]=map[k];
      map[k.slice(0,-1)+(side()==='l'?'r':'l')]=[-x,y,z];update({beamCenters:map});
    });
    watch('beamLink',mode=>{
      const aim=a.state().manual.beamAim??a.heads()?.lamps.beamAim,pair=aimFor(aim,side());
      update({beamAim:mode==='independent'?{pitch:0,yaw:0,l:aimFor(aim,'l'),r:aimFor(aim,'r')}:
        pair});
    });
    bind('reflectArea',()=>{
      const {model,coords,manual}=a.state(),other=name().replace(/_([lr])([fr]?)$/,(_,s,end)=>'_'+(s==='l'?'r':'l')+end);
      if(!lights[other]||[manual.lamps,manual.lampSources,manual.lampAreas].some(m=>Object.hasOwn(m??{},other)))
        throw Error(t('对侧有手动设置，请先在对侧恢复自动。','Reset the opposite light to automatic before mirroring.'));
      const area=manual.lampAreas[name()],patches=V.ui.lightSelection.mirror(model,coords,area.patches);
      update({lampAreas:{...manual.lampAreas,[other]:{...area,patches}}});
      $('lamp').value=other;$('lamp').dispatchEvent(new Event('change',{bubbles:true}));
    });
    bind('bench',()=>openBench(null,root.classList.contains('oa-fittings')?name():undefined,'bench'));
    async function openBench(candidate,focusLight,trigger){
      const button=$(trigger??(candidate?'matchPreview':'matchTest'));a.refresh();const ticket=++seq;
      button.disabled=true;button.setAttribute('aria-busy','true');
      try{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        if(ticket!==seq||!a.ready())return;
        const {auto,manual,coords}=a.state(),recipe=copy(manual);
        // The source view carries preview-only opacity in edits. Test the
        // same lens shader overrides that the project uses for export.
        const tint=ctx.lensTint?.();
        if(tint)recipe.lensTint=tint;
        if(candidate)recipe.lampMatch=candidate.settings;
        if(recipe.lampAreas)recipe.lampAreas=ctx.activeAreas(recipe.lampAreas);
        if(recipe.lampCovers?.parts)recipe.lampCovers.parts=ctx.activeMap(recipe.lampCovers.parts);
        const invalidPaths=a.heads()?.invalidPaths??[];
        for(const k of invalidPaths)delete recipe.lampPaths[k];
        const data=auto.testLights(recipe,ctx.edits?.(false));
        if(candidate){
          const result=data.lamps.match?.groups?.[candidate.name];
          if(result?.car!==candidate.car||!V.ui.lampMatch.applied(result))
            throw Error(V.ui.lampMatch.explain(result)||t('此候选无法通过匹配检查。','This candidate did not pass the fit checks.'));
        }
        bench=V.ui.lampBench({...data,manual:recipe,candidate,focusLight,wholeCar:trigger==='bench',invalidPaths,lampSeparation:recipe.lampSeparation??'off',labels:lights,viewer:ctx.viewer(),coords,onClose:()=>{bench=null;if(a.ready())button.focus()}});
      }finally{button.disabled=false;button.removeAttribute('aria-busy')}
    }
    const escape=e=>{if(mode&&e.key==='Escape'){e.stopPropagation();e.preventDefault();a.refresh()}};
    root.addEventListener('keydown',escape);
    ctx.canvas?.addEventListener('keydown',escape);
    return {hide,show,reset,skipFaces,picking:()=>!!mode};
  }
  V.ui.adaptiveLights={install,keys,validate,mapGroups,lightState,lensCounts,lensSummary,fittedCells,fittedLabel,clusterNote,barNote,frontReport,markFront,separationModes,groups,drlResult,drlMaterials,
    independent,aimFor,beamKey,projector,tubeInfo,setPath,steadyDRL,ledNote,ledValues,ledPreview,switchedDRL,switchedNote};
})();
