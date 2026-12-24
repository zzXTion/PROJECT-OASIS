// Road-load and shift estimates for the editor. Imported recordings stay in memory only.
(()=>{
 'use strict';
 const V=globalThis.VW,t=(cn,en)=>V.i18n?.locale==='en'?en:cn;
 const clamp=x=>Number.isFinite(x)?Math.max(0,Math.min(1,x)):0;
 const padInput=pads=>{
   for(const pad of pads||[]){
     if(!pad||pad.connected===false||pad.mapping!=='standard')continue;
     const trigger=i=>clamp(((pad.buttons[i]?.value||0)-.04)/.96);
     const gas=trigger(7),brake=trigger(6);
     if(gas||brake)return {gas,brake,ready:true};
   }
   return {gas:0,brake:0,ready:Array.from(pads||[]).some(p=>p?.connected!==false&&p?.mapping==='standard')};
 };
 V.driveModel.padInput=padInput;
 V.ui.driveBench=({main,el,locked,power,getStock=()=>null,activeSound=()=>el('audioName').value})=>{
   const root=document.createElement('section'),model=V.driveModel;
   root.className='od-desk';root.hidden=true;
   const button=(k,label)=>`<button type="button" data-d="${k}">${label}</button>`;
   const input=(k,title,info,min,max,step)=>`<div class="od-adjust">
     <label for="od-${k}">${title}</label><input type="number" aria-label="${title}" step="any" min="${min}" max="${max}" id="od-${k}">
     <input type="range" aria-label="${title}" min="${min}" max="${max}" step="${step}" data-d="${k}">
     <small>${info}</small></div>`;
   const pedal=(k,label,key,pad)=>button(k,`<b>${label}</b><span><kbd>${key}</kbd> / ${pad}</span><output>0%</output>`);
   root.innerHTML=`<div class="od-wrap">
    <header><div><span class="od-tag">OASIS　/　01</span>
      <h2>${t('模拟试车','Test drive')}</h2></div>
      <div class="od-tools">${button('native',t('试听原车','Listen to car'))}${button('audio',t('导入录音','Load audio'))}${button('reset',t('重置','Reset'))}</div></header>
    <div class="od-message" role="status" data-d="message"></div>
    <section class="od-sound" hidden>
     <input type="file" hidden accept=".wav,.mp3,audio/wav,audio/mpeg">
     <span data-d="source"></span>${button('mute',t('静音','Mute'))}
     <input type="range" data-d="volume" aria-label="${t('音量','Volume')}" min="0" max="100" value="40">
     ${button('unload',t('移除','Remove'))}
    </section>
    <div class="od-cockpit">
     <div class="od-v"><output data-d="speed">0</output><small>km/h</small></div>
     <div class="od-dial">
      <svg viewBox="0 0 320 234" aria-hidden="true">
       <defs><linearGradient id="od-fill"><stop stop-color="currentColor"/><stop offset="1" stop-color="var(--od-bright)"/></linearGradient></defs>
       <path d="M51 219 A126 126 0 1 1 269 219" fill="none" stroke="#ffffff18" stroke-width="10"/>
       <path data-d="arc" d="M51 219 A126 126 0 1 1 269 219" pathLength="100" stroke-dasharray="0 100" fill="none" stroke="url(#od-fill)" stroke-width="10"/>
       <g data-d="ticks"></g>
       <line data-d="needle" x1="160" y1="13" x2="160" y2="42" stroke="#fff7e7" stroke-width="3"/>
      </svg>
      <div><output data-d="rpm">0</output><small>RPM</small></div>
      <span data-d="state"></span>
     </div>
     <div class="od-g"><output data-d="gear">1</output><small data-d="glabel">${t('挡位','Gear')}</small></div>
    </div>
    <div class="od-controls">
      <div class="od-pedals">${pedal('brake',t('刹车','Brake'),'S ↓','LT')+pedal('gas',t('油门','Throttle'),'W ↑','RT')}</div>
      <div class="od-help"><span>${t('按住操作，松开滑行','Hold to drive, release to coast')}</span><span data-d="pad"></span></div>
    </div>
    <div class="od-selector">
      ${button('trace',t('转速曲线','RPM trace'))}
      ${button('shift',t('换挡调校','Shift tuning'))}
      <span data-d="ref"></span>
    </div>
    <div class="od-trace">
      <div class="od-legend"><span>RPM</span><span>km/h</span><span data-d="last"></span></div>
      <svg viewBox="0 0 640 110" preserveAspectRatio="none" role="img" aria-label="${t('最近十秒转速和车速','RPM and speed over ten seconds')}">
        <path stroke="#ffffff14" fill="none" d="M0 4H640M0 29H640M0 54H640M0 79H640M0 104H640M64 4V104M128 4V104M192 4V104M256 4V104M320 4V104M384 4V104M448 4V104M512 4V104M576 4V104"/>
        <path data-d="marks" stroke="#ffffff48" stroke-dasharray="2 3" fill="none"/>
        <path data-d="road" fill="none" stroke="#81c7ff" stroke-width="2"/>
        <path data-d="tach" fill="none" stroke="currentColor" stroke-width="2.2"/>
      </svg>
      <div class="od-axis"><span>−10 s</span><span>−5 s</span><span>${t('现在','Now')}</span></div>
    </div>
    <div class="od-shifts" hidden>
     <div class="od-tweaks">
      ${input('up',t('全油门升挡 · rpm','Full-throttle upshift · rpm'),t('写入转速比例，显示约值','Approximate RPM · ratio saved to game'),1,16000,25)}
      ${input('gearboxMaxSpeed',t('变速箱最高速度','Gearbox max speed'),t('游戏原值，非 km/h','Native value, not km/h'),1,250,.01)}
      ${input('upShiftDelay',t('升挡延迟','Upshift delay'),t('游戏参数','Game setting'),0,5,.005)}
      ${input('downShiftDelay',t('降挡延迟','Downshift delay'),t('游戏参数','Game setting'),0,5,.005)}
      <div class="od-down-info" id="od-down-info">
        <strong>${t('模拟转速与候选值互不联动','Preview RPM and game value are independent')}</strong>
        ${t('候选值对降挡的影响还未确认，暂时无法换算成转速。','How the game value affects downshifts is unknown. There is no verified RPM conversion.')}
      </div>
      ${input('down',t('试车台 · 模拟降挡 (rpm)','Preview · Downshift RPM'),t('减速时预演降挡早晚。只随作品保存，不写入车辆。','Try earlier or later downshifts as you slow down. Project only.'),1,16000,25)}
      ${input('downShiftCandidate',t('游戏 · 降挡候选值（实验）','Game · Downshift candidate (experimental)'),'<span data-d="candidateNote"></span>',.34,.70,.01)}
      <div class="od-restore">${button('defaults',t('恢复换挡默认值','Reset shift settings'))}</div>
      <div class="od-presets" role="group" aria-label="${t('降挡候选值预设','Downshift candidate presets')}">
        ${button('candidateLow',t('低值','Low')+' 0.34')}
        ${button('candidateStock',t('默认','Stock')+' 0.53')}
        ${button('candidateHigh',t('高值','High')+' 0.70')}
      </div>
     </div>
    </div>
    <footer data-d="note"></footer>
   </div>`;
   main.append(root);
   const q=k=>root.querySelector('[data-d="'+k+'"]'),find=sel=>root.querySelector(sel);
   const write=(k,value)=>{if(q(k).textContent!==String(value))q(k).textContent=String(value)};
   const sound=find('.od-sound'),file=find('input[type=file]'),player=V.ui.driveAudio();
   q('native').hidden=!V.desktop?.available;
   let p,s,active=false,raf=0,last=0,drawn=0,points=[],sample=0,shift=false,disposed=false,gamepad=true;
   let selectedId='',muted=false,playing=false,clip,kind='',loadId=0,waiting=false;
   const recordings=new Map(),keys=new Set(),pointers=new Map(),pressed=new Set(),listeners=new AbortController();
   const on=(obj,event,fn)=>obj.addEventListener(event,fn,{signal:listeners.signal});
   function controlsClear(){keys.clear();pointers.clear();pressed.clear()}
   function silence(){if(playing)player.stop();playing=false}
   function audioPanel(){
     const v=recordings.get(kind);clip=v?.samples;
     sound.hidden=!clip;write('source',v?.name||'');write('mute',muted?t('试听','Listen'):t('静音','Mute'));
     write('audio',clip?t('更换录音','Replace audio'):t('导入录音','Load audio'));
   }
   function listen(){
     if(!active||!clip||muted||playing||!s)return;
     try{player.play(clip,950+6550*clamp(s.rpm/p.limit),+q('volume').value);playing=true}
     catch{silence();V.ui.toast(t('请再点一次试听。','Press Listen again.'),true)}
   }
   q('audio').onclick=()=>file.click();
   q('native').onclick=async()=>{
     const id=activeSound();
     if(!id){el('audioName').focus();write('message',t('先在右侧选择原生声浪。','Select engine audio on the right first.'));return}
     if(waiting||!active)return;
     const token=++loadId,mode=kind;
     const relevant=()=>!disposed&&active&&token===loadId&&id===activeSound()&&mode===kind;
     waiting=true;q('native').disabled=true;silence();
     write('message',t('正在读取本机音效…','Reading local vehicle audio…'));
     try{
       player.unlock();
       const get=()=>V.desktop.call('vehicle.previewAudio',{id});
       let data;
       try{data=await get()}
       catch(error){
         if(!relevant())return;
         if(!error.message.includes('PREVIEW_DECODER_REQUIRED'))throw error;
         write('message','');
         if(!confirm(t('首次试听需要从 PyPI 下载 imageio-ffmpeg 0.6.0（31.2 MB），缓存约 88 MB。解码器仅用于在本机读取引擎录音。现在下载吗？','Download imageio-ffmpeg 0.6.0 from PyPI for local engine preview? This downloads 31.2 MB and uses about 88 MB of disk space.')))return;
         write('message',t('正在下载并校验试听解码器…','Downloading and checking the decoder…'));
         await V.desktop.call('vehicle.preparePreviewDecoder',{confirm:true});
         if(!relevant())return;
         data=await get();
       }
       if(!relevant()||data.id!==id)return;
       const samples=await player.prepare(data);
       if(!relevant())return;
       recordings.set(mode,{samples,id,name:id+(data.kind==='electric'?t(' · 电机辅助录音',' · motor sample'):t(' · 原车引擎片段',' · engine sample'))});
       silence();muted=false;audioPanel();listen();
       write('message',t('正在按模拟转速混合本机片段。游戏内还有实时混音和其他效果。','Local samples follow simulated RPM. In-game mixing and effects vary.'));
     }catch(error){if(relevant())write('message',error.message)}
     finally{waiting=false;q('native').disabled=false}
   };
   file.onchange=async()=>{
     const chosen=file.files?.[0];file.value='';
     if(!chosen)return;
     const token=++loadId,mode=kind;
     try{
       const raw=await V.soundLoop.read(chosen);
       if(disposed||token!==loadId||mode!==kind)return;
       const samples=V.soundLoop.trim(raw,0,Math.min(12,raw.length/V.soundLoop.rate));
       recordings.set(kind,{samples,name:V.soundLoop.sourceName(chosen)});
       silence();muted=false;audioPanel();listen();write('message','');
     }catch(error){V.ui.toast(V.i18n.text(error.message),true)}
   };
   q('unload').onclick=()=>{loadId++;silence();recordings.delete(kind);audioPanel();write('message','')};
   q('mute').onclick=()=>{muted=!muted;muted?silence():listen();audioPanel()};
   function chart(){
     for(const [id,index,max] of [['tach',0,p.limit],['road',1,Math.max(p.maxSpeed,s.v,1)]]){
       q(id).setAttribute('d',points.map((a,i)=>(i?'L':'M')+((201-points.length+i)*3.2).toFixed(1)+' '+(104-100*clamp(a[index]/max)).toFixed(1)).join(' '));
     }
     q('marks').setAttribute('d',points.map((a,i)=>i&&a[2]!==points[i-1][2]?'M'+((201-points.length+i)*3.2).toFixed(1)+' 4v100':'').join(' '));
   }
   function draw(gas,brake){
     const frac=clamp(s.rpm/p.limit);
     write('speed',Math.round(3.6*s.v));write('rpm',Math.round(s.rpm));write('gear',p.ev?'D':s.gear+1);
     write('state',brake?t('制动','Braking'):s.wait?t('换挡','Shifting'):gas?t('加速','Power'):s.v>.05?t('滑行','Coasting'):p.ev?t('就绪','Ready'):t('怠速','Idle'));
     q('arc').setAttribute('stroke-dasharray',100*frac+' 100');
     q('needle').setAttribute('transform','rotate('+(-120+frac*240)+' 160 156)');
     for(const [k,v] of [['gas',gas],['brake',brake]]){
       const value=Math.round(100*v)+'%',ped=q(k);
       ped.style.setProperty('--pedal',value);ped.classList.toggle('od-on',!!v);
       if(ped.lastChild.textContent!==value)ped.lastChild.textContent=value;
     }
     if(playing)player.tune(950+frac*6550,(p.ev&&s.v<.1&&!gas?0:.48+.52*s.load)*Number(q('volume').value));
   }
   function reset(){
     if(!p)return;
     controlsClear();s=model.initial(p);points=[[s.rpm,0,0]];sample=.05;last=0;
     write('last',t('最近 10 秒','Last 10 seconds'));chart();draw(0,0);
   }
   q('reset').onclick=reset;
   function select(on){
     shift=on&&!getStock()&&!p.ev&&p.ratios.length>1;
     q('shift').hidden=!!getStock()||p.ev||p.ratios.length===1;
     q('trace').setAttribute('aria-pressed',String(!shift));q('shift').setAttribute('aria-pressed',String(shift));
     find('.od-shifts').hidden=!shift;find('.od-trace').hidden=shift;
     root.classList.toggle('od-tuning',shift);
     if(!root.classList.contains('od-invalid'))write('note',shift?
       t('试车台升到二挡以上后，松油或轻刹观察降挡。比较候选值时，请重新生成车辆并加入车库，在游戏里试驾。','To test preview RPM, reach second gear or higher and coast or brake gently. To compare game values, rebuild the car, add it to the garage and drive it in game.'):
       t('试车数据为估算。导入匀速录音可随转速试听，录音不随作品导出。原车声浪请在游戏中确认。','Estimated values. Load a steady engine recording for local playback. Recordings stay out of exports. Check vehicle audio in game.'));
     if(getStock()&&!root.classList.contains('od-invalid'))
       write('note',getStock().id+t(' · 原厂参数模拟。转速、车速和换挡时机以游戏为准。',' · Stock estimates. Verify RPM, speed and shift timing in game.'));
     if(!shift)chart();
   }
   q('trace').onclick=()=>select(false);q('shift').onclick=()=>select(true);
   const fields=['up','down','upShiftDelay','downShiftDelay','gearboxMaxSpeed','downShiftCandidate'];
   const presets={candidateLow:.34,candidateStock:.53,candidateHigh:.70};
   const number=k=>find('#od-'+k);
   function updateFields(candidate){
     const downShiftCandidate=candidate??.53;
     write('candidateNote',candidate===undefined?
       t('选定后写入车辆。未调整时新车用 0.53，旧车沿用原值。','Choose a value to write. Otherwise new cars use 0.53 and existing cars keep their value.'):
       t('生成时写入车辆，进游戏比较。不会改变试车台表现。','Written to the car on build. Test in game. No effect on the preview.'));
     const values={up:Math.round(p.up),down:Math.round(p.down),upShiftDelay:p.upDelay,downShiftDelay:p.downDelay,gearboxMaxSpeed:p.maxSpeed,downShiftCandidate};
     for(const [key,value] of Object.entries(presets))q(key).setAttribute('aria-pressed',String(candidate===value));
     for(const k of fields){
       const row=number(k);
       if(k==='up'||k==='down'){
         q(k).min=row.min=Math.ceil(p.limit*(k==='up'?.6:.05));q(k).max=row.max=Math.floor(p.limit*(k==='up'?1:.5));
       }
       if(document.activeElement!==row)row.value=k==='downShiftCandidate'&&Number(values[k].toFixed(2))===values[k]?values[k].toFixed(2):values[k];
       q(k).value=values[k];
     }
     write('ref',p.ev?(p.ratios.length>1?t('电驱','Electric drive'):t('单挡电驱','Electric · 1 ratio')):p.ratios.length===1?t('单挡','Single gear'):
       t('升挡约 ','Upshift ≈ ')+values.up+' rpm');
   }
   function adjust(k,value){
     if(locked()||getStock()||p.ev||!Number.isFinite(value))return;
     if(k==='up')power.adjust({upShiftRatio:value/p.limit});
     else if(k==='down')power.adjust({shiftPreview:{down:value/p.limit}});
     else power.adjust({[k]:value});
     sync();
   }
   for(const k of fields){
     if(k==='down'||k==='downShiftCandidate'){
       const hint=number(k).parentElement.querySelector('small');
       hint.id='od-help-'+k;
       for(const control of [number(k),q(k)])control.setAttribute('aria-describedby','od-down-info '+hint.id);
     }
     q(k).oninput=e=>adjust(k,e.target.valueAsNumber);
     number(k).onchange=e=>{
       const node=e.target;
       if(!node.value||!node.validity.valid){node.value=q(k).value;V.ui.toast(t('请输入范围内的数值。','Enter a value in range.'),true);return}
       adjust(k,node.valueAsNumber);
     };
     number(k).onkeydown=e=>{if(e.key==='Enter')e.target.blur()};
   }
   for(const [key,value] of Object.entries(presets))q(key).onclick=()=>adjust('downShiftCandidate',value);
   q('defaults').onclick=()=>{if(getStock())return;power.adjust({upShiftRatio:undefined,shiftPreview:undefined,upShiftDelay:undefined,downShiftDelay:undefined,gearboxMaxSpeed:undefined,downShiftCandidate:.53});sync()};
   let lastStock;
   function sync(){
     if(!active)return;
     let next,settings;
     const stockId=getStock()?.id;
     try{
       settings=stockId?V.stockPower.preview(stockId):power.read();
       const values=['massKg','engineInertia','brake'].map(k=>{
         if(stockId)return settings[k];
         if(!el(k).value||!el(k).validity.valid)throw Error(k);
         return el(k).valueAsNumber;
       });
       next=model.settings(settings,...values);
     }catch{
       root.classList.add('od-invalid');silence();controlsClear();
       write('note',t('请先修正右侧的参数，再继续试车。','Correct the settings before continuing.'));return;
     }
     root.classList.remove('od-invalid');
     const changed=!p||lastStock!==stockId||p.ev!==next.ev||p.limit!==next.limit||p.ratios.join()!==next.ratios.join();
     lastStock=stockId;
     if(!p||p.ev!==next.ev||selectedId!==activeSound()){
       loadId++;silence();kind=next.ev?'ev':'ice';selectedId=activeSound();
       if(recordings.get(kind)?.id&&recordings.get(kind).id!==selectedId)recordings.delete(kind);
       audioPanel();write('message','');
     }
     p=next;root.classList.toggle('od-electric',p.ev);
     if(changed){
       const ticks=Array.from({length:49},(_,i)=>{
         const a=-120+5*i,theta=a*Math.PI/180;
         const label=!(i%8)?`<text x="${160+91*Math.sin(theta)}" y="${160-91*Math.cos(theta)}">${+(i/48*p.limit/1000).toFixed(1)}</text>`:'';
         return `<path d="M160 42v${i%4===0?9:4}" transform="rotate(${a} 160 156)"/>`+label;
       });
       q('ticks').innerHTML=ticks.join('');reset();
     }
     write('glabel',p.ev?(p.ratios.length>1?t('电驱','EV'):t('单速','Direct')):t('挡位','Gear'));
     updateFields(settings.downShiftCandidate);select(shift);
   }
   function blocked(){return !active||locked()||document.hidden||!document.hasFocus()||!!document.querySelector('dialog[open]')||!!root.closest('[inert]')}
   function tick(now){
     if(!active)return;
     raf=requestAnimationFrame(tick);
     if(!p||blocked()||root.classList.contains('od-invalid')){controlsClear();silence();last=0;return}
     let pad={gas:0,brake:0,ready:false};
     if(gamepad)try{pad=padInput(navigator.getGamepads?.())}catch{gamepad=false}
     write('pad',pad.ready?t('手柄已连接','Gamepad connected'):t('手柄按任意键连接','Press a gamepad button to connect'));
     const held=k=>pressed.has(k)||[...pointers.values()].includes(k);
     const gas=held('gas')||keys.has('KeyW')||keys.has('ArrowUp')?1:pad.gas;
     const brake=held('brake')||keys.has('KeyS')||keys.has('ArrowDown')?1:pad.brake;
     if(gas&&!waiting)listen();
     let dt=last?Math.min(.1,(now-last)/1000):0;last=now;
     const gear=s.gear;
     while(dt>0){const sec=Math.min(dt,1/100);model.step(p,s,gas,brake,sec);dt-=sec}
     if(gear!==s.gear)write('last',(gear+1)+' → '+(s.gear+1)+' · '+Math.round(s.v*3.6)+' km/h');
     if(s.clock>=sample){
       sample=s.clock+.049;points.push([s.rpm,s.v,s.gear]);if(points.length>201)points.shift();if(!shift)chart();
     }
     if(now-drawn>24){draw(gas,brake);drawn=now}
   }
   for(const k of ['gas','brake']){
     const pedal=q(k);
     pedal.onpointerdown=e=>{if(blocked()||e.button!==0)return;e.preventDefault();pedal.setPointerCapture(e.pointerId);pointers.set(e.pointerId,k);listen()};
     pedal.onpointerup=pedal.onpointercancel=pedal.onlostpointercapture=e=>pointers.delete(e.pointerId);
     pedal.onkeydown=e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();pressed.add(k);listen()}};
     pedal.onkeyup=pedal.onblur=()=>pressed.delete(k);
   }
   on(window,'keydown',e=>{
     if(!['KeyW','KeyS','ArrowUp','ArrowDown'].includes(e.code)||blocked()||e.ctrlKey||e.metaKey||e.altKey||
       e.target.closest?.('input,textarea,select,[contenteditable]'))return;
     e.preventDefault();keys.add(e.code);listen();
   });
   on(window,'keyup',e=>keys.delete(e.code));
   on(window,'blur',()=>{silence();controlsClear();last=0});
   on(document,'visibilitychange',()=>{if(document.hidden){silence();controlsClear();last=0}});
   function show(on){
     if(on===active)return;
     active=on;root.hidden=!on;main.classList.toggle('od-testing',on);
     if(on){sync();reset();raf=requestAnimationFrame(tick)}
     else{loadId++;cancelAnimationFrame(raf);controlsClear();silence();write('message','')}
   }
   return {show,sync,dispose(){disposed=true;show(false);listeners.abort();player.dispose();recordings.clear();root.remove()}};
 };
})();
