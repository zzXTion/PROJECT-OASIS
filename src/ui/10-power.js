// Native handling tables are optional. Keep their original shape until the user opts in.
(()=>{
  'use strict';
  const V=globalThis.VW,t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
  const seed=()=>({powerKw:500,maxRpm:7500,torqueCurve:[[0,0],[850,.65],[3500,1],[6000,.95],[7500,.7]],
    gearRatios:[3.4,2.4,1.9,1.5,1.26,1.08,.94],reverseRatio:3.8,finalDrive:-1,driveBiasFront:.35});
  const electric=()=>({powerKw:340,maxRpm:14000,torqueCurve:[[0,0],[150,1],[4500,1],[8000,.56],[14000,.32]],
    gearRatios:[1],reverseRatio:1,finalDrive:-1,driveBiasFront:.5});
  const tuning={gearboxMaxSpeed:[1,250],upShiftDelay:[0,5],downShiftDelay:[0,5],upShiftRatio:[.6,1],downShiftCandidate:[.34,.70]};
  // A fresh combustion setup opts into the regular backfire particle group.
  // Loading older projects still uses the original defaults for absent fields.
  const recommendedExhaust=Object.freeze({exhaustVfx:'performance',exhaustEffect:'sport'});
  const driveNames=()=>({rwd:t('后轮驱动','Rear-wheel drive'),awd:t('四轮驱动','All-wheel drive'),fwd:t('前轮驱动','Front-wheel drive')});
  const flames=()=>({default:t('随原车特效','Use vehicle VFX'),sport:t('运动原色','Sport'),blue:t('蓝色','Blue'),red:t('红色','Red'),white:t('白色','White')});
  const sets=()=>({sports:t('跑车','Sports'),standard:t('标准','Standard'),performance:t('高性能 · Thrax / Emerus','Performance · Thrax / Emerus')});
  const num=(k,x,min,max,label)=>'<input id="nv-'+k+'" type="number" min="'+min+'" max="'+max+'" step="any" required value="'+x+'" aria-label="'+label+'">';
  const field=(k,x,min,max,label)=>'<label>'+label+num(k,x,min,max,label)+'</label>';
  const select=(k,label,rows)=>'<label>'+label+'<select id="nv-'+k+'">'+Object.entries(rows).map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join('')+'</select></label>';
  const btn=(k,label)=>'<button type="button" id="nv-'+k+'">'+label+'</button>';
  const pct=x=>Number((100*x).toPrecision(14));
  V.ui.power=(root,change)=>{
    const api=V.native3engine.powertrain,el=id=>root.querySelector('#nv-'+id),val=id=>el(id).value,n=id=>el(id).valueAsNumber;
    const output=()=>t('峰值功率 (kW)','Peak power (kW)'),rpm=t('最高转速 (rpm)','Maximum rpm');
    const headings=[t('转速 (rpm)','Speed (rpm)'),t('扭矩比例 (%)','Torque (%)')];
    const throttle=t('涡轮增压','Turbo'),flame=t('回火火焰','Exhaust flame');
    root.innerHTML='<div id="nv-ice-options"><div class="nv-two">'+select('turbo',throttle,{0:t('无改装','Stock'),1:'I',2:'II',3:'III'})+
      select('exhaustEffect',flame,flames())+'</div>'+select('exhaustVfx',t('原生车辆特效组','Vehicle VFX set'),sets())+
      '<p>'+t('运动原色保留原生侧焰，彩色选项使用另一组火焰。回火需要排气口，触发时机由游戏决定。特效组也影响其他车辆特效。','Sport keeps the extra side flame. Custom colours use a different effect. An outlet is required and the game controls when flames appear. The VFX set also affects other vehicle effects.')+'</p>'+
      '</div>'+select('powerMode',t('动力参数','Powertrain settings'),{auto:t('沿用工坊默认值','Workshop defaults'),manual:t('独立调校','Custom tuning')})+
      '<fieldset id="nv-power-fields" hidden disabled><div class="nv-two">'+field('powerKw',500,10,3000,output())+field('maxRpm',7500,2000,16000,rpm)+'</div>'+
      '<div class="np-section"><strong>'+t('扭矩曲线','Torque curve')+'</strong><output id="nv-peak"></output></div>'+
      '<svg id="nv-graph" viewBox="0 0 320 120" role="img" aria-label="'+t('扭矩曲线','Torque curve')+'"></svg>'+
      '<p>'+t('转速上限取曲线末点。调整上限会等比缩放各点转速。','The last point sets the end of the rev range. Changing it rescales all rpm values.')+'</p>'+
      '<div class="np-row"><span>'+headings[0]+'</span><span>'+headings[1]+'</span></div><div id="nv-points"></div>'+
      '<div class="nv-settings">'+btn('addPoint',t('＋ 添加曲线点','＋ Add point'))+btn('resetCurve',t('重置曲线','Reset curve'))+'</div>'+
      '<div class="np-section"><strong id="nv-gear-title">'+t('变速箱','Transmission')+'</strong></div><div class="nv-two">'+
      select('gearCount',t('前进挡数','Forward gears'),Array.from({length:10},(_,i)=>i+1).reduce((o,x)=>({...o,[x]:x}),{}))+
      field('reverseRatio',3.8,.1,15,t('倒挡齿比','Reverse ratio'))+'</div><div id="nv-gears"></div>'+
      '<div class="nv-two">'+select('finalMode',t('终传设定','Final drive'),{auto:t('自动','Auto'),manual:t('手动','Manual')})+field('finalDrive',3.5,.5,10,t('终传比','Final ratio'))+'</div>'+
      '<div class="np-section"><strong>'+t('动力分配','Power distribution')+'</strong><output id="nv-split-note"></output></div>'+
      '<div class="nv-two">'+select('drive',t('驱动方式','Drivetrain'),driveNames())+field('frontShare',35,0,100,t('前轮占比 (%)','Front share (%)'))+'</div>'+
      '<p id="nv-power-error" role="alert"></p></fieldset>';
    let previous,limit,spare=[],type,extras={},profiles={};
    const isEV=()=>type==='ev';
    function readCurve(){
      return Array.from(el('points').children,(_,i)=>[n('rpm-'+i),n('torque-'+i)/100]);
    }
    function drawCurve(curve){
      const remove=t('移除曲线点','Remove point');
      el('points').innerHTML=curve.map(([x,y],i)=>'<div class="np-row">'+num('rpm-'+i,x,0,16000,headings[0]+' '+(i+1))+
        num('torque-'+i,pct(y),0,100,headings[1]+' '+(i+1))+(i&&i<curve.length-1?'<button type="button" aria-label="'+remove+' '+(i+1)+'" data-index="'+i+'" '+(curve.length===3?'disabled':'')+'>×</button>':'')+'</div>').join('');
      el('rpm-0').readOnly=el('torque-0').readOnly=el('rpm-'+(curve.length-1)).readOnly=true;
      el('addPoint').disabled=curve.length>=32;
    }
    function drawGears(ratios){
      el('gears').innerHTML=ratios.map((ratio,i)=>field('gear-'+(i+1),ratio,.1,15,isEV()?t('固定齿比','Fixed ratio'):(i+1)+t(' 挡',' gear'))).join('');
    }
    function readGears(){
      return Array.from(el('gears').children,(_,i)=>n('gear-'+(i+1)));
    }
    function chart(p){
      const points=p.torqueCurve.map(([x,y])=>[36+x/p.maxRpm*274,91-y*79]);
      el('graph').innerHTML='<path d="M36 12H310M36 51.5H310M36 91H310M36 12V91M173 12V91M310 12V91" fill="none" stroke="#353f49"/>'+
        '<g fill="#a9b4bf" font-size="10"><text x="4" y="16">100%</text><text x="10" y="55">50%</text><text x="24" y="94">0</text>'+
        '<text x="36" y="110">0</text><text x="173" y="110" text-anchor="middle">'+Math.round(p.maxRpm/2)+'</text><text x="310" y="110" text-anchor="end">'+p.maxRpm+' rpm</text></g>'+
        '<path d="M36 91L'+points.join('L')+'L310 91Z" fill="#ff895e22"/><polyline points="'+points.join(' ')+'" fill="none" stroke="#ff895e" stroke-width="2.2"/>'+
        points.map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r="3" fill="#ffd1b9"/>').join('');
      const peak=api.multiplier(p)*Math.max(...p.torqueCurve.map(row=>row[1]));
      el('peak').textContent=Math.round(peak)+' N·m · '+Math.round(p.powerKw*1.35962)+' PS';
    }
    function check(s){
      const ev=s.engineType==='ev';
      if(![undefined,'ice','ev'].includes(s.engineType))throw Error(t('动力类型无效。','Invalid power source.'));
      for(const [k,[min,max]] of Object.entries(tuning))if(s[k]!==undefined&&
        (!Number.isFinite(s[k])||s[k]<min||s[k]>max||(ev&&k!=='gearboxMaxSpeed')))
        throw Error(t('请检查变速箱参数。','Check transmission settings.'));
      const test=s.shiftPreview;
      if(test!==undefined&&(ev||!test||!Number.isFinite(test.down)||
        !(test.down>=.05&&test.down<=.5)))
        throw Error(t('请检查模拟换挡范围。','Check the simulated shift range.'));
      if(ev){
        if(!api.electricSounds.includes(s.values?.audioName)||s.powertrain?.gearRatios?.length!==1||
          (s.turbo??0)!==0||(s.exhaustEffect??'default')!=='default'||s.exhaustVfx!=='electric')
          throw Error(t('纯电车需要单挡和电机声浪。','Electric cars require a single ratio and motor audio.'));
        api.validate(s.powertrain);return;
      }
      if(![0,1,2,3].includes(s.turbo??0)||!Object.hasOwn(sets(),s.exhaustVfx??'sports')||
        !Object.hasOwn(flames(),s.exhaustEffect??'default'))throw Error(t('请检查增压和回火选项。','Check the turbo and exhaust options.'));
      if(s.powertrain!==undefined)api.validate(s.powertrain);
    }
    function read(){
      const s={...extras,...(type?{engineType:type}:{}),turbo:isEV()?0:Number(val('turbo')),
        exhaustEffect:isEV()?'default':val('exhaustEffect'),exhaustVfx:isEV()?'electric':val('exhaustVfx')};
      if(val('powerMode')==='manual'||isEV()){
        const driveBiasFront=val('drive')==='awd'?n('frontShare')/100:val('drive')==='rwd'?0:1;
        if(val('drive')==='awd'&&!(driveBiasFront>0&&driveBiasFront<1))throw Error(t('四驱的前轮占比应大于 0% 且小于 100%。','AWD front share must be between 0% and 100%, exclusive.'));
        s.powertrain=api.validate({powerKw:n('powerKw'),maxRpm:n('maxRpm'),driveBiasFront,torqueCurve:readCurve(),
          gearRatios:readGears(),reverseRatio:n('reverseRatio'),finalDrive:val('finalMode')==='auto'?-1:n('finalDrive')});
      }
      return s;
    }
    function refresh(){
      if(isEV())el('powerMode').value='manual';
      el('ice-options').hidden=el('powerMode').parentElement.hidden=el('gearCount').parentElement.hidden=isEV();
      el('gear-title').textContent=isEV()?t('单速减速器','Single-speed drive'):t('变速箱','Transmission');
      for(const k of ['turbo','exhaustEffect','exhaustVfx','gearCount','powerMode'])el(k).disabled=isEV();
      const manual=val('powerMode')==='manual',awd=val('drive')==='awd';
      el('power-fields').disabled=el('power-fields').hidden=!manual;
      el('finalDrive').disabled=val('finalMode')==='auto';
      el('finalDrive').parentElement.hidden=el('finalDrive').disabled;
      el('frontShare').disabled=el('frontShare').parentElement.hidden=!awd;
      try{
        const next=read(),p=next.powertrain;
        if(p){
          chart(p);
          el('split-note').textContent=t('前 / 后','Front / Rear')+'  '+pct(p.driveBiasFront)+' / '+pct(1-p.driveBiasFront);
        }
        previous=next;el('power-error').textContent='';
      }catch(e){
        el('graph').innerHTML='';el('peak').textContent='';el('split-note').textContent='';
        el('power-error').textContent=V.i18n.text(e.message);
      }
    }
    function restore(s,keep=false){
      if(!keep)profiles={};
      type=s.engineType;
      extras=Object.fromEntries([...Object.keys(tuning),'shiftPreview'].filter(k=>s[k]!==undefined).map(k=>[k,s[k]]));
      const p=s.powertrain??seed(),set=(k,x)=>{el(k).value=x};
      set('powerMode',s.powertrain?'manual':'auto');set('turbo',s.turbo??0);
      set('exhaustVfx',isEV()?'sports':s.exhaustVfx??'sports');set('exhaustEffect',s.exhaustEffect??'default');
      for(const k of ['powerKw','maxRpm','reverseRatio'])set(k,p[k]);
      set('finalMode',p.finalDrive===-1||p.finalDrive===undefined?'auto':'manual');
      set('finalDrive',p.finalDrive>=.5?p.finalDrive:3.5);
      set('drive',p.driveBiasFront===1?'fwd':p.driveBiasFront===0?'rwd':'awd');
      set('frontShare',val('drive')==='awd'?pct(p.driveBiasFront):35);
      set('gearCount',p.gearRatios.length);
      spare=p.gearRatios.slice();limit=p.maxRpm;drawCurve(p.torqueCurve);drawGears(spare);refresh();
    }
    function scale(curve,from){
      const to=n('maxRpm');
      if(!el('maxRpm').validity.valid||!curve.every(([x,y])=>Number.isFinite(x)&&Number.isFinite(y)))return;
      for(const [i,point] of curve.entries())point[0]=i===curve.length-1?to:Number((point[0]*to/from).toFixed(3));
      limit=to;drawCurve(curve);
    }
    root.oninput=e=>{
      if(e.target===el('gearCount')){
        const values=readGears(),count=Number(val('gearCount'));
        values.forEach((r,i)=>{if(Number.isFinite(r))spare[i]=r});
        while(values.length<count)values.push(spare[values.length]??Math.max(.1,Number((values.at(-1)*.84).toFixed(3))));
        drawGears(values.slice(0,count));
      }
      refresh();
    };
    el('maxRpm').onchange=()=>{scale(readCurve(),limit);refresh()};
    el('resetCurve').onclick=()=>{const p=isEV()?electric():seed();scale(p.torqueCurve,p.maxRpm);refresh();change()};
    el('addPoint').onclick=()=>{
      const curve=readCurve();
      if(curve.length>=32||!curve.every(point=>point.every(Number.isFinite)))return;
      let i=1;
      for(let j=2;j<curve.length;j++)if(curve[j][0]-curve[j-1][0]>curve[i][0]-curve[i-1][0])i=j;
      curve.splice(i,0,curve[i].map((v,j)=>(v+curve[i-1][j])/2));
      drawCurve(curve);refresh();change();el('rpm-'+i).focus();
    };
    el('points').onclick=e=>{
      if(!e.target.hasAttribute('data-index'))return;
      const curve=readCurve();
      if(curve.length<=3)return;
      curve.splice(Number(e.target.dataset.index),1);drawCurve(curve);refresh();change();
    };
    root.onkeydown=e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();e.target.blur()}};
    restore(recommendedExhaust);
    function switchType(next,audioName){
      profiles[type||'ice']={settings:read(),audioName};
      const cached=profiles[next];
      restore(cached?.settings??(next==='ev'?{engineType:'ev',powertrain:electric()}:{engineType:'ice',...recommendedExhaust}),true);
      return cached?.audioName??(isEV()?api.electricSounds[0]:'');
    }
    return {check,restore,read,refresh,isEV,switchType,recommendedExhaust,draft:()=>previous,
      adjust(opts){extras={...extras,...opts};for(const k of Object.keys(extras))if(extras[k]===undefined)delete extras[k];refresh();change()},
      buildSettings(){const s=read();delete s.shiftPreview;return s}};
  };
})();
