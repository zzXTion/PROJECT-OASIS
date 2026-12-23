// Engine sound is independent of vehicle fit and handling. Dialogs defer
// changes until Apply, including file imports and all playback adjustments.
(()=>{
 'use strict';
 const V=globalThis.VW,{$,esc,btn,icon,modal,pick}=V.ui;
 const button=(id,text,glyph='',style='g-option')=>btn('walk:sound:'+id,text,glyph,style);
 const label=(p)=>p.sound?.kind==='custom'?esc(p.sound.name):
   p.sound?.kind==='stock'?esc(V.vehicles.get(p.sound.id)?.name||p.sound.id):'游戏默认声浪';
 const customInfo=()=>V.desktop?.setup?.profile?.directVise&&!V.desktop.setup.profile.hostSession?'自定义录音需要已配置工坊菜单的独立车库和可用的启动器。':
   '录音会叠加在游戏原声上。用 Windows 版安装工坊 F4 菜单，从工坊启动并保持工坊运行。';
 const originalInfo='原车声浪请进游戏试听。没有发动机或独立音效的车型可能无声或沿用默认声浪。';
 // Type 0xDA entries in the 1.0.2.1 audio index use an indirect record.
 const indirect=new Set(['airmule','bus2_dmg','metromule','metrotrain2','train','traincar2']);
 const sourceInfo=id=>indirect.has(id)?'这款载具引用其他音效记录，可能没有独立的发动机声。请进游戏试听。':originalInfo;
 function panel(p){
   const sound=p.sound,custom=sound?.kind==='custom',stock=sound?.kind==='stock';
   return '<section class="es-panel"><h3>发动机声浪</h3>'+
     '<div class="es-now">'+icon(custom?'activity':stock?'car':'disc-3',22)+
     '<div><strong '+(sound?'translate="no"':'')+'>'+label(p)+'</strong><small>'+
     (custom?'录音 · '+sound.volume+'%':stock?'游戏原车 · '+esc(sound.id):'未指定声音来源')+
     '</small></div>'+(sound?button('reset','恢复默认','','g-link'):'')+'</div>'+
     '<div class="g-row g-pair">'+button('stock','选择原车声浪','search')+button('import',custom?'换一段录音':'导入录音','file-up')+'</div>'+
     (custom?button('edit','试听与调整音量','activity','g-option g-fill'):'')+
     '<p class="g-small">'+(custom?customInfo():stock?sourceInfo(sound.id):'可搜索全部 '+V.vehicles.items.length+' 款游戏载具，或用一段自己的录音制作循环声浪。')+'</p></section>';
 }
 function chooser(p,apply){
   const {items,categories,get,search}=V.vehicles;
   const current=p.sound?.kind==='stock'?p.sound.id:'';
   let selected=current;
   modal('选择原车声浪',
     '<div class="es-browser"><div class="es-filter"><label>'+icon('search')+
     '<input id="es-query" type="search" autocomplete="off" autofocus placeholder="车名、品牌、原型、内部名或编号" aria-label="搜索声浪来源"></label>'+
     '<select id="es-category" aria-label="车辆类别"><option value="">全部车型</option>'+
     categories.map((name,i)=>'<option value="'+i+'">'+esc(name)+'</option>').join('')+'</select></div>'+
     '<div class="es-browse"><div class="es-table"><small id="es-count" aria-live="polite"></small><div id="es-cars"></div></div>'+
     '<section class="es-summary"><div id="es-candidate" aria-live="polite"></div>'+V.ui.stockPreviews.statusButton+'<p id="es-source-note"></p></section></div>'+
     '<div class="es-actions">'+btn('close','取消','','light')+'<button class="button accent" id="es-confirm" type="button">使用这款声浪</button></div></div>');
   const d=$('#dialog'),query=$('#es-query'),category=$('#es-category'),list=$('#es-cars'),accept=$('#es-confirm');
   const previews=V.ui.stockPreviews.watch($('#es-candidate'),d.querySelector('.gallery-local'),d);
   function detail(){
     const item=get(selected);
     $('#es-source-note').textContent=sourceInfo(item?.id);
     $('#es-candidate').innerHTML=item?
       V.ui.stockPreviews.compact(item)+
       '<strong translate="no">'+esc(item.name)+'</strong><small>'+esc(item.category)+' · '+esc(item.id)+'</small>':
       icon('car',60)+'<p>从列表中选择声浪来源</p>';
     previews.refresh();
     accept.disabled=!item;
   }
   function render(){
     const rows=search(query.value,categories[category.value]||'');
     if(!query.value&&current)rows.sort((a,b)=>(b.id===current)-(a.id===current));
     $('#es-count').textContent=rows.length+' / '+items.length+' 款载具';
     list.innerHTML=rows.map(r=>'<button type="button" data-sound-id="'+esc(r.id)+'" aria-pressed="'+(selected===r.id)+'">'+
       '<span><strong translate="no">'+esc(r.name)+'</strong><small>'+esc(r.category)+' · '+esc(r.id)+'</small></span>'+icon('check')+'</button>').join('')||
       '<p>未找到车辆。试试切换至全部车型或清空搜索。</p>';
     list.scrollTop=0;
   }
   list.onclick=e=>{
     const row=e.target.closest('[data-sound-id]');if(!row)return;
     list.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
     row.setAttribute('aria-pressed','true');selected=row.dataset.soundId;detail();
   };
   query.oninput=category.onchange=()=>{
     selected='';render();detail();
   };
   accept.onclick=()=>{if(get(selected)){d.close();if(selected!==current)apply({kind:'stock',id:selected})}};
   d.addEventListener('close',()=>{if(!d.open)d.replaceChildren()},{once:true});
   render();detail();
 }
 function wave(canvas,samples){
   const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
   const peaks=[];
   let peak=.0001;
   for(let i=0;i<w;i+=3){
     const end=Math.floor(samples.length*(i+3)/w);
     let amp=0;
     for(let j=Math.floor(samples.length*i/w);j<end;j++)amp=Math.max(amp,Math.abs(samples[j]));
     peaks.push(amp);peak=Math.max(peak,amp);
   }
   return (start,end)=>{
     const a=start*w,b=end*w;
     g.clearRect(0,0,w,h);g.fillStyle='#fff1e9';g.fillRect(a,0,b-a,h);
     for(const [k,amp] of peaks.entries()){
       const x=k*3,y=Math.max(1,(h/2-7)*amp/peak);
       g.fillStyle=x<a||x>=b?'#a4b0bd':'#c94e25';g.fillRect(x,h/2-y,2,2*y);
     }
     g.fillStyle='#b23a15';g.fillRect(a,0,2,h);g.fillRect(b-2,0,2,h);
   };
 }
 function editor({name,samples,volume,pcm},apply){
   const loop=V.soundLoop,seconds=samples.length/loop.rate;
   const range=(id,title,min,max,value,step)=>'<label class="es-range"><span>'+title+'</span><output for="'+id+'"></output>'+
     '<input type="range" id="'+id+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'"></label>';
   const duration=Math.min(12,Math.floor(seconds*100)/100);
   modal(pcm?'试听与调整音量':'制作循环声浪',
     '<div class="es-editor"><div class="es-file"><strong translate="no">'+esc(name)+'</strong><small>'+seconds.toFixed(2)+' s</small></div>'+
     '<canvas id="es-wave" width="960" height="126" aria-hidden="true"></canvas>'+
     (pcm?'':'<p>选一段转速稳定的声音。点击波形定位，接缝会自动淡化。</p>'+
       '<div class="es-pair">'+range('es-from','起点',0,seconds-1,0,.01)+range('es-duration','片段长度',1,duration,duration,.01)+'</div>')+
     '<div class="es-pair">'+range('es-rpm','试听转速',950,7500,3000,50)+range('es-volume','录音音量',1,100,volume,1)+'</div>'+
     '<p>'+customInfo()+'</p><p class="es-error" role="alert"></p>'+
     '<div class="es-actions"><button class="button primary" id="es-play" type="button"></button>'+
     btn('close','取消','','light')+'<button class="button accent" id="es-apply" type="button">'+(pcm?'保存音量':'使用录音')+'</button></div></div>');
   const d=$('#dialog'),from=$('#es-from'),durationField=$('#es-duration'),rpm=$('#es-rpm'),gain=$('#es-volume'),play=$('#es-play');
   const canvas=$('#es-wave'),paint=wave(canvas,samples),player=loop.player(),warning=$('.es-error');
   let clip=samples,playing=false,preferred=duration;
   function display(){
     play.innerHTML=icon(playing?'circle-dot':'activity')+(playing?'停止试听':'循环试听');
     play.setAttribute('aria-pressed',String(playing));
   }
   function toggle(){
     warning.textContent='';
     try{
       if(playing)player.stop();
       else player.play(clip,+rpm.value,+gain.value);
       playing=!playing;display();
     }catch{player.stop();warning.textContent='无法播放录音，请检查音频输出。'}
   }
   const update=(field,unit)=>field.previousElementSibling.textContent=field.value+unit;
   function tune(){
     update(rpm,' RPM');update(gain,'%');
     player.tune(+rpm.value,+gain.value);
   }
   function select(){
     if(playing)toggle();
     const t=+from.value;
     durationField.max=Math.min(12,Math.floor((seconds-t)*100+.000001)/100);
     durationField.value=Math.min(+durationField.max,preferred);
     durationField.disabled=+durationField.max<=1;
     from.disabled=+from.max<=0;
     const span=+durationField.value;
     paint(t/seconds,(t+span)/seconds);
     update(from,' s');update(durationField,' s');
     warning.textContent='';clip=null;
     try{clip=loop.trim(samples,t,span)}
     catch(e){warning.textContent=e.message}
     play.disabled=$('#es-apply').disabled=!clip;
   }
   if(pcm)paint(0,1);
   else{
     canvas.classList.add('es-pick');
     canvas.onclick=e=>{from.value=seconds*e.offsetX/canvas.clientWidth;select()};
     from.oninput=select;
     durationField.oninput=()=>{preferred=+durationField.value;select()};
     select();
   }
   play.onclick=toggle;rpm.oninput=gain.oninput=tune;display();tune();
   $('#es-apply').onclick=()=>{
     try{
       const sound={kind:'custom',name,pcm:pcm||V.engineSound.encode(clip),volume:+gain.value};
       if(!pcm||volume!==sound.volume)apply(sound);
       d.close();
     }catch(e){warning.textContent=e.message}
   };
   const hide=()=>{if(document.hidden&&playing)toggle()};
   document.addEventListener('visibilitychange',hide);
   d.addEventListener('close',()=>{
     player.dispose();document.removeEventListener('visibilitychange',hide);if(!d.open)d.replaceChildren();
   },{once:true});
 }
 function action(p,key,change){
   const apply=sound=>change(q=>{if(sound)q.sound=sound;else delete q.sound},'drive');
   if(key==='reset')return apply(null);
   if(key==='stock')return chooser(p,apply);
   if(key==='edit'&&p.sound?.kind==='custom')return editor({...p.sound,samples:V.engineSound.decode(p.sound.pcm)},apply);
   if(key==='import')return pick('.wav,.mp3,.ogg,.flac,.m4a,.aac,.webm',async file=>{
     const samples=await V.soundLoop.read(file);
     const name=V.soundLoop.sourceName(file);
     editor({name,samples,volume:p.sound?.volume||80},apply);
   });
 }
 V.soundUI={panel,action};
})();
