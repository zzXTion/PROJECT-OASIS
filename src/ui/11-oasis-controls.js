// Quick edits write through the original form. No parallel tuning profile is saved.
(()=>{
  'use strict';
  const V=globalThis.VW;
  const t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
  const button=(id,label)=>'<button type="button" id="nv-'+id+'">'+label+'</button>';
  const range=(key,title,left,right,min,max,step=1)=>
    '<div class="oa-dial"><div><label for="nv-quick-'+key+'">'+title+'</label><output for="nv-quick-'+key+'" id="nv-val-'+key+'"></output></div>'+
    '<input type="range" id="nv-quick-'+key+'" min="'+min+'" max="'+max+'" step="'+step+'">'+
    '<div class="oa-endpoints"><span>'+left+'</span><span>'+right+'</span></div></div>';
  function reflect(el,key,n,display){
    const slider=el('quick-'+key);
    if(!Number.isFinite(n))return;
    slider.value=String(n);
    slider.style.setProperty('--oa-fill',100*(slider.valueAsNumber-slider.min)/(slider.max-slider.min)+'%');
    slider.setAttribute('aria-valuetext',display);
    el('val-'+key).textContent=display;
  }

  // Spread the useful middle of each validated range over half the track.
  // Inertia runs backwards so quicker is always on the right.
  function mapRange(points,value,toSlider=false){
    const steps=[0,25,50,75,100],from=toSlider?steps:points,to=toSlider?points:steps;
    const sign=Math.sign(from[1]-from[0]);
    let index=0;
    while(index<3&&(value-from[index+1])*sign>0)index++;
    const fraction=(value-from[index])/(from[index+1]-from[index]);
    return to[index]+fraction*(to[index+1]-to[index]);
  }
  function tune({el,power,change,locked}){
    const terms=[
      ['powerKw',t('动力','Power'),t('柔和','Mild'),t('强劲','Strong'),[10,175,350,650,3000]],
      ['engineInertia',t('油门响应','Throttle response'),t('平缓','Smooth'),t('迅速','Quick'),[5,.4,.25,.15,.05]],
      ['steeringLock',t('最大转向角','Steering lock'),t('幅度小','Narrow'),t('幅度大','Wide'),[.1,.52,.6,.7,1.2]],
      ['brake',t('刹车','Brakes'),t('柔和','Soft'),t('强劲','Firm'),[.05,.3,.4,.65,2]],
      ['suspensionRaise',t('车身高度','Ride height'),t('降低','Lower'),t('升高','Raise'),[-.2,-.045,0,.045,.25]]
    ];
    const stock=t('默认','Default'),auto=t('自动','Auto');
    const presets={
      default:[stock,null,.25,.6,.4],
      comfort:[t('舒适','Comfort'),170,.37,.54,.34],
      sport:[t('运动','Sport'),360,.23,.61,.47],
      track:[t('赛道','Track'),580,.16,.66,.6]
    };
    const drive={fwd:t('前驱','FWD'),awd:t('四驱','AWD'),rwd:t('后驱','RWD')};
    const quick=document.createElement('section');
    quick.id='nv-quick-tune';
    const group=(id,items)=>'<div class="oa-choices">'+Object.entries(items).map(([k,v])=>
      button(id+'-'+k,Array.isArray(v)?v[0]:v)).join('')+'</div>';
    const heading=(label,id)=>'<div class="oa-quick-title"><strong>'+label+'</strong><span role="status" id="nv-'+id+'"></span></div>';
    quick.innerHTML=heading(t('驾驶风格','Driving style'),'tune-label')+group('style',presets)+
      '<p>'+t('预设只调整动力、油门、转向和刹车。请试车微调。','Presets tune power, response, steering and brakes. Test in game.')+'</p>'+
      heading(t('驱动方式','Drivetrain'),'drive-label')+group('axle',drive)+
      '<div id="nv-quick-bias">'+range('frontShare',t('动力分配','Power split'),t('偏后','Rear'),t('偏前','Front'),1,99)+'</div>'+
      '<p id="nv-quick-note"></p>'+terms.map(([key,title,min,max])=>range(key,title,min,max,0,100,.1)).join('')+
      button('height-reset',t('恢复原车高','Reset ride height'));
    const fire=document.createElement('section');
    fire.id='nv-fire';
    fire.innerHTML='<div><strong>'+t('回火火焰','Exhaust flame')+'</strong>'+
      button('fire-options',t('调整','Edit'))+'</div>'+button('fire-recommended',t('应用推荐','Use recommended'));
    el('power-panel').before(fire,quick);
    el('power-panel').querySelector('summary').textContent=t('声浪、回火与动力细调','Audio, exhaust and powertrain');
    const expert=el('brake').closest('details');
    if(expert)expert.querySelector('summary').textContent=t('车重与操控细调','Weight and handling');
    const manual=()=>el('powerMode').value==='manual';
    const n=k=>el(k).valueAsNumber;
    function sync(){
      const ev=power.isEV();
      fire.hidden=ev;
      if(!ev){
        const recommended=Object.entries(power.recommendedExhaust).every(([k,v])=>el(k).value===v);
        const label=el('exhaustEffect').selectedOptions[0].text;
        const group=el('exhaustVfx').selectedOptions[0].text.split(' · ')[0];
        el('fire-options').textContent=label+' · '+group+' ›';
        el('fire-options').title=t('打开回火与特效设置','Edit flame and vehicle effects');
        el('fire-recommended').disabled=recommended;
        el('fire-recommended').textContent=recommended?t('已用推荐','Recommended'):t('应用推荐','Use recommended');
        el('fire-recommended').title=t('运动原色与高性能特效组，保留声浪和动力设置','Sport flame and Performance effects. Keeps engine audio and tuning.');
      }
      el('power-panel').querySelector('summary').textContent=ev?t('电机与传动细调','Motor and final drive'):t('动力、回火与传动细调','Engine, exhaust and transmission');
      el('style-default').disabled=ev;
      el('fit-outlets').hidden=ev;
      if(ev&&el('fit-outlets').getAttribute('aria-pressed')==='true')el('fit-lamps').click();
      let label=t('自定义','Custom');
      for(const [key,[name,kw,inertia,steering,brake]] of Object.entries(presets)){
        const active=(kw===null?!manual():manual()&&n('powerKw')===kw)&&
          n('engineInertia')===inertia&&n('steeringLock')===steering&&n('brake')===brake;
        el('style-'+key).setAttribute('aria-pressed',String(active));
        if(active)label=name;
      }
      el('tune-label').textContent=label;
      const layout=manual()?el('drive').value:'';
      for(const key in drive)el('axle-'+key).setAttribute('aria-pressed',String(layout===key));
      el('drive-label').textContent=drive[layout]||auto;
      el('quick-bias').hidden=layout!=='awd';
      if(layout==='awd'&&Number.isFinite(n('frontShare'))){
        const split=n('frontShare');
        reflect(el,'frontShare',split,t('前 ','Front ')+Number(split.toFixed(1))+'% · '+t('后 ','Rear ')+Number((100-split).toFixed(1))+'%');
      }
      el('quick-note').textContent=manual()?
        (ev?t('单挡传动，扭矩曲线与减速比可在下方调整。','Adjust the torque curve and single reduction ratio below.'):t('动力曲线和逐挡齿比可在下方细调。','Fine-tune the torque curve and gears below.')):
        Number.isFinite(n('powerKw'))?
          t('选择驱动方式会启用独立调校，起始功率 ','Selecting a drive layout starts custom tuning at ')+Math.round(n('powerKw'))+' kW':
          t('请先拖动动力滑条。','Set power with the slider first.');
      for(const [key,title,left,right,points] of terms){
        const value=n(key),percent=mapRange(points,value);
        const level=percent<39?left:percent>61?right:t('适中','Balanced');
        const display=key==='powerKw'?(manual()?Math.round(value)+' kW':auto):
          key==='suspensionRaise'?(value>0?'+':'')+Number((value*1000).toFixed(1))+' mm':
          key==='steeringLock'?Math.round(value*180/Math.PI)+'°':key==='engineInertia'?level+' · '+Number(value.toFixed(4)):level;
        reflect(el,key,percent,display);
      }
      el('height-reset').disabled=n('suspensionRaise')===0;
    }
    // Leave gear ratios, curve, sound, mass and any unselected field intact.
    function patch(values){
      if(locked())return;
      const changed=Object.entries(values).filter(([k,v])=>String(v)!==el(k).value);
      if(!changed.length){sync();return}
      const was=changed.map(([k])=>[k,el(k).value]);
      for(const [k,v] of changed)el(k).value=v;
      try{
        if(values.powerMode==='manual')power.read();
      }catch(error){
        for(const [k,v] of was)el(k).value=v;
        el('power-panel').open=true;
        V.ui.toast(V.i18n.text(error.message),true);sync();return;
      }
      power.refresh();sync();change();
    }
    el('fire-options').onclick=()=>{
      if(locked()||power.isEV())return;
      el('power-panel').open=true;
      el('exhaustEffect').focus();
    };
    el('fire-recommended').onclick=()=>{if(!power.isEV())patch(power.recommendedExhaust)};
    for(const [key,[,kw,engineInertia,steeringLock,brake]] of Object.entries(presets)){
      el('style-'+key).onclick=()=>patch({engineInertia,steeringLock,brake,
        ...(kw===null?{powerMode:'auto'}:{powerMode:'manual',powerKw:kw})});
    }
    for(const key in drive)el('axle-'+key).onclick=()=>patch({powerMode:'manual',drive:key,
      ...(key==='awd'&&!(n('frontShare')>0&&n('frontShare')<100)?{frontShare:35}:{})});
    for(const [key,,,,points] of terms){
      el('quick-'+key).oninput=e=>{
        e.stopPropagation();
        const value=mapRange(points,e.target.valueAsNumber,true);
        patch(key==='powerKw'?{powerMode:'manual',powerKw:Math.round(value)}:{[key]:+value.toFixed(4)});
      };
    }
    el('quick-frontShare').oninput=e=>{
      e.stopPropagation();
      patch({powerMode:'manual',drive:'awd',frontShare:e.target.valueAsNumber});
    };
    el('height-reset').onclick=()=>patch({suspensionRaise:0});
    el('power').addEventListener('input',sync);
    for(const [key] of terms.slice(1))el(key).addEventListener('input',sync);
    sync();
    return sync;
  }

  function accessories(el,locked){
    const f=k=>el('fit-'+k),root=el('fittings');
    root.classList.add('oa-fittings');
    const names=['lamps','outlets','plates'];
    const tab=()=>names.find(k=>f(k).getAttribute('aria-pressed')==='true');
    f('tabs').setAttribute('role','group');
    f('tabs').setAttribute('aria-label',t('选择附件','Choose a fitting'));
    const context=document.createElement('p');
    context.className='oa-fit-tip';
    f('lampRows').after(context);
    // Reuse the existing select and numeric handlers so direct edits, history
    // and restored projects share exactly the same source of truth.
    function choices(rows,id,heading,options,onPick){
      const group=document.createElement('div');
      group.className='oa-fit-choices';
      group.style.gridTemplateColumns='repeat('+options.length+',minmax(0,1fr))';
      group.setAttribute('role','group');
      group.setAttribute('aria-label',heading);
      group.innerHTML='<div class="oa-fit-heading">'+heading+'</div>'+
        options.map(([value,label])=>button('fit-'+id+'-'+value,label)).join('');
      rows.append(group);
      const buttons=options.map(([value])=>{
        const item=f(id+'-'+value);
        item.onclick=()=>{
          if(!locked()&&item.getAttribute('aria-pressed')!=='true')onPick(value);
        };
        return item;
      });
      return value=>buttons.forEach((item,i)=>item.setAttribute('aria-pressed',String(options[i][0]===value)));
    }
    function updateInput(input,value){
      input.value=value;
      input.dispatchEvent(new Event('change',{bubbles:true}));
    }
    function plateChoices(key,values){
      const input=f(key),label=input.parentElement;
      label.hidden=true;
      return choices(f('plateRows'),key,label.firstChild.textContent,values.map(value=>
        [value,input.querySelector('option[value="'+value+'"]').textContent]),value=>updateInput(input,value));
    }
    const markSide=plateChoices('side',['front','rear']);
    const markMode=plateChoices('mode',['source','game','off']);
    const markCount=choices(f('pipeRows'),'outlet',t('排气口数量','Outlet count'),[
      ['auto',t('自动','Auto')],['0',t('关闭','Off')],['1','1'],['2','2'],['4','4']
    ],value=>value==='auto'?f('auto').click():updateInput(f('count'),value));
    const outletSummary=document.createElement('span');
    outletSummary.setAttribute('role','status');
    const outletChoices=f('pipeRows').querySelector('.oa-fit-choices');
    outletChoices.firstElementChild.append(outletSummary);
    f('pipeRows').prepend(outletChoices);
    const detail=document.createElement('button');
    detail.type='button';detail.id='nv-fit-precision';
    detail.setAttribute('aria-pressed','false');
    detail.textContent=t('精确输入','Precise values');
    f('note').before(detail);
    detail.onclick=()=>{
      const active=root.classList.toggle('oa-fit-exact');
      detail.setAttribute('aria-pressed',String(active));
      detail.textContent=active?t('收起精确输入','Hide precise values'):t('精确输入','Precise values');
      root.dispatchEvent(new Event('nv-fit-precision'));
    };
    const angles=[
      ['angles','yaw',t('喷射方向','Exhaust aim'),t('向左','Left'),t('向右','Right')],
      ['angles','pitch',t('喷射俯仰','Exhaust pitch'),t('向下','Down'),t('向上','Up')],
      ['beam','beamYaw',t('光束朝向','Beam spread'),t('向内','In'),t('向外','Out')],
      ['beam','beamPitch',t('光束高度','Beam aim'),t('向下','Down'),t('向上','Up')],
      ['mount','turn',t('车牌朝向','Plate yaw'),t('向左','Left'),t('向右','Right')],
      ['mount','tilt',t('牌面上沿','Top edge'),t('向外','Out'),t('向内','In')]
    ];
    function reflectAngle(key){
      const value=f(key).valueAsNumber;
      reflect(el,key,value,Number(value.toFixed(1))+'°');
    }
    for(const [group,key,title,left,right] of angles){
      const input=f(key);
      input.parentElement.classList.add('oa-exact');
      f(group).insertAdjacentHTML('beforeend',range(key,title,left,right,input.min,input.max));
      const slider=el('quick-'+key);
      slider.oninput=()=>{
        if(locked())return;
        input.value=slider.value;
        input.dispatchEvent(new Event('input',{bubbles:true}));
      };
      input.addEventListener('input',()=>reflectAngle(key));
    }
    f('mount').insertBefore(f('parent').parentElement,f('mount').firstChild);
    const spacing=f('spacing');
    const densityLabel=document.createElement('label');
    densityLabel.className='oa-density';
    densityLabel.innerHTML=t('圈选密度','Fill density')+'<select id="nv-fit-density">'+
      '<option value="48">'+t('稀疏','Sparse')+'</option><option value="28">'+t('标准','Regular')+
      '</option><option value="14">'+t('密集','Dense')+'</option><option value="" disabled>'+t('自定义','Custom')+'</option></select>';
    spacing.parentElement.classList.add('oa-exact');
    f('areaTools').append(densityLabel);
    f('density').onchange=()=>{
      if(locked())return;
      spacing.value=f('density').value;
      spacing.dispatchEvent(new Event('change',{bubbles:true}));
    };
    const refreshDensity=()=>{f('density').value=['48','28','14'].includes(spacing.value)?spacing.value:''};
    spacing.addEventListener('change',refreshDensity);
    f('count').parentElement.classList.add('oa-exact');
    const adjust=()=>{if(root.classList.contains('oa-fit-exact'))detail.click()};
    const focus=()=>{if(!f('body').hidden)f('focus').click()};
    function sync(){
      const name=tab();
      if(!name)return;
      refreshDensity();
      const canMove=!f('placement').hidden&&!f('pick').hidden;
      f('guide').hidden=f('drawing').hidden;
      context.hidden=!f('drawing').hidden||(!canMove&&name!=='lamps');
      if(name==='plates'){
        markSide(f('side').value);
        markMode(f('mode').value);
      }else if(name==='outlets'){
        markCount(f('auto').disabled?'auto':f('count').value);
        f('index').parentElement.hidden=!canMove;
        outletSummary.textContent=f('info').textContent;
      }
      context.textContent=name==='lamps'?
        (root.dataset.lampMode==='sources'?
          t('点选橙点后拖动，或在「精确输入」中改坐标。新增光源后可在车上点选位置。','Select an orange point and drag it, or edit its coordinates in Precise values. Use Pick on model to place a new source.'):
        root.dataset.lampStyle==='dots'&&root.dataset.lampMode==='area'?
          t('橙色圆点是灯珠。放大查看间距。','Orange dots show the LEDs. Zoom in to check their spacing.'):
        root.dataset.lampStyle==='dots'&&root.dataset.lampMode==='strip'?
          t('橙色圆点沿灯带排列。拖动控制点可重新定位。','Orange dots follow the strip. Drag a control to reposition it.'):
        root.dataset.lampMode==='strip'?
          t('橙色标出灯带范围。圆点用来定位，拖离灯带会切换为独立灯点。','Orange shows the light strip. Drag a control off it to use individual points.'):
        root.dataset.lampMode==='area'?
          t('橙色标出已圈选的灯面。继续圈选可扩展范围。','Orange shows the area you drew. Add more to extend it.'):
        root.dataset.lampMode==='off'?
          t('已关闭这组灯。添加灯点或恢复自动即可重新开启。','This light is off. Add a point or reset to turn it on.'):
          t('选择灯组，拖动灯点。整片灯带可用圈选填充。','Pick a light. Drag a point or draw over the lens to fill it.')):
        name==='plates'?t('拖动车牌中心的圆点，或在车上点选位置。','Drag the plate marker or pick a spot on the car.'):
        t('拖到管口，对准喷射箭头。对称排气可镜像添加。','Drag to the tip and aim the arrow. Mirror it for a pair.');
      detail.hidden=!f('drawing').hidden||(!canMove&&name==='plates');
      for(const [,key] of angles)reflectAngle(key);
    }
    root.addEventListener('nv-fit-refresh',sync);
    for(const k of names)f(k).addEventListener('click',()=>{
      adjust();focus();
      const config=root.closest('.nv-config');
      if(config)config.scrollTop=0;
    });
    for(const k of ['lamp','side'])f(k).addEventListener('change',focus);
    const selectOption=(input,value)=>{
      if(value!==undefined&&Array.from(input.options).some(o=>o.value===String(value)))
        updateInput(input,String(value));
    };
    function selection(){
      const name=tab();
      const lamp={lamp:f('lamp').value,point:f('lampRows').hidden?undefined:f('point').value};
      return {tab:name,choice:name==='lamps'?lamp:name==='plates'?f('side').value:f('index').value};
    }
    // Many GLBs classify the inner exhaust faces as bodywork. Match the
    // names used by the outlet detector without changing any part assignment.
    function forPart(part,faceIndex){
      if(!part)return;
      const text=[part.name,part.material,part.member].join(' ');
      const plate=part.role==='车牌'||/(?:licen[cs]e|number)[ ._-]*plate|车牌|号牌/i.test(text)&&!/light|lamp|灯/i.test(text);
      const lamp=Number.isInteger(faceIndex)&&part.role==='车灯';
      if(!plate&&!lamp&&part.role!=='排气'&&!/exhaust|tail[ _.-]?pipe|muffler|auspuff|排气|尾喉|尾管|尾嘴|消音器/i.test(text))return;
      const {bounds:b,indices,positions}=part;
      // A single mesh may span both sides. A pick has a face index while
      // selecting from the parts list can only provide the full bounds.
      const start=3*faceIndex;
      const centre=Number.isInteger(faceIndex)&&start>=0&&start+2<indices?.length?
        [0,1,2].map(k=>(positions[3*indices[start]+k]+positions[3*indices[start+1]+k]+positions[3*indices[start+2]+k])/3):
        b&&[0,1,2].map(k=>(b[k]+b[k+3])/2);
      return {tab:plate?'plates':lamp?'lamps':'outlets',choice:{centre,id:part.id}};
    }
    function open(name='lamps',choice){
      if(name==='outlets'&&f('outlets').hidden)name='lamps';
      if(locked()||!names.includes(name))return;
      if(tab()!==name)f(name).click();
      if(tab()!==name)return;
      if(choice?.centre){
        root.dispatchEvent(new CustomEvent('nv-fit-nearest',{detail:choice}));
      }else if(name==='lamps'){
        selectOption(f('lamp'),choice?.lamp??choice);
        if(!f('lampRows').hidden)selectOption(f('point'),choice?.point);
      }else selectOption(name==='plates'?f('side'):f('index'),choice);
      sync();
    }
    return {open,adjust,selection,forPart};
  }

  V.ui.oasisControls=({el,power,change,locked=()=>false})=>{
    const sync=tune({el,power,change,locked});
    const {open,adjust,selection,forPart}=accessories(el,locked);
    return {sync,open,selection,forPart,reset(){adjust();sync()}};
  };
})();
