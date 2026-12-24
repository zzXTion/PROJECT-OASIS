(()=>{
 'use strict';
 const V=globalThis.VW,{esc,icon,toast}=V.ui;
 const t=(zh,en)=>V.i18n.locale==='en'?en:zh;
 const add=(parent,tag,cls,html='')=>{
   const node=document.createElement(tag);node.className=cls;node.innerHTML=html;parent.append(node);return node;
 };
 function action(parent,name,fn,cls='os-action',glyph=''){
   const b=add(parent,'button',cls,(glyph?icon(glyph,16):'')+esc(name));
   b.type='button';b.onclick=fn;return b;
 }
 function more(box,name,...elements){
   const d=add(box,'details','os-more','<summary>'+esc(name)+'</summary>');d.append(...elements);return d;
 }
 V.ui.oasisStudio=ctx=>{
   const {el,host,viewer,form,groupLabels,locked,get,setup,dirty,change,installable}=ctx;
   const field=k=>el(k).closest('label'), find=sel=>host.querySelector(sel);
   const modules={
     setup:['car',t('整车','Vehicle'),t('整车设置','Vehicle setup')],
     parts:['boxes',t('分件','Parts'),t('零件归属','Part assignments')],
     doors:['move-3d',t('车门','Doors'),t('车门开合','Door motion')],
     paint:['sun',t('外观','Paint'),t('外观与车漆','Paint & finish')],
     wheels:['disc-3',t('车轮','Wheels'),t('轮胎与轮毂','Wheels & tyres')],
     fittings:['focus',t('灯光/排气\n车牌','Lights\nExhaust · Plates'),t('灯光、排气与车牌','Lights, exhaust & plates')],
     cabin:['scan-eye',t('座舱','Cabin'),t('驾驶位置','Driving position')],
     power:['activity',t('性能','Power'),t('性能与声浪','Performance & audio')],
     physics:['shield-check',t('物理','Physics'),t('碰撞与车损','Collision & damage')],
     finish:['clipboard-check',t('完成','Finish'),t('检查与交付','Check & deliver')]
   };
   let current='',replaying=false,disposed=false,selectedWheel='',controls,direct,delivery;
   host.classList.add('os-editor');host.closest('.workshop-start')?.classList.add('os-app');
   const header=find('.choose-title'),layout=find('.nv-layout'),main=find('.nv-main'),config=find('.nv-config');
   header.innerHTML=`<button type="button" data-do="home" class="os-home-btn" title="${t('回到首页','Home')}">${V.shell.brand}</button>
      <span class="os-file" title="${esc(ctx.file.name)}">${esc(ctx.title)}</span>
      <div class="os-commands"></div>`;
   const commands=find('.os-commands');
   const back=action(commands,'',()=>history(-1),'os-mini','undo-2');
   const next=action(commands,'',()=>history(1),'os-mini','redo-2');
   for(const [b,name] of [[back,t('撤销','Undo')],[next,t('重做','Redo')]]){
     b.title=name;b.setAttribute('aria-label',name);
   }
   action(commands,t('保存作品','Save project'),save,'os-action','save');
   const finish=action(commands,t('检查与生成','Build & check'),()=>go('finish'),'os-primary','arrow-right');
   const rail=add(layout,'div','os-rail');layout.prepend(rail);
   const panels={},tabs={},area=add(form,'div','os-sections');
   config.querySelector('h2').remove();config.querySelector(':scope>p').remove();
   const title=add(config,'h2','os-heading');config.prepend(title);
   for(const [key,[glyph,label]] of Object.entries(modules)){
     const b=action(rail,label,()=>go(key),'os-tab',glyph);
     b.dataset.panel=key;tabs[key]=b;
     const panel=add(area,'section','os-section');panel.dataset.section=key;panel.hidden=true;panels[key]=panel;
   }
   const views=find('.nv-views'),viewBar=add(main,'div','os-viewbar');views.querySelector('strong').remove();
   const presetViews=[['editor','全车','Orbit'],['front','正面','Front'],['side','左侧','Left'],['opposite','右侧','Right'],['back','车尾','Rear'],['top','俯视','Top'],['cockpit','第一人称','First person']];
   const view=k=>{
     if(!viewer)return;
     const inside=viewer.inCabin;
     if(k==='cockpit'&&inside)k='exitCockpit';
     if(['setup','physics','power'].includes(current))viewer.assist({front:el('front').value});
     const built=el('view').value==='source'?null:get().result?.summary;
     viewer.view(k,k==='cockpit'?direct?.camera(built):undefined);
     if(inside!==viewer.inCabin&&current==='cabin')direct?.display();
   };
   for(const [key,cn,en] of presetViews){
     const b=action(viewBar,t(cn,en),()=>view(key),'os-view');
     b.disabled=!viewer;b.dataset.view=key;
   }
   const cockpitButton=viewBar.querySelector('[data-view=cockpit]');
   const cameraHint=find('.preview-controls span'),orbitHint=cameraHint.textContent;
   function cockpitChanged(inside){
     cockpitButton.setAttribute('aria-pressed',String(inside));
     cameraHint.textContent=inside?t('拖动环视 · WASD 移动 · Q/E 升降','Drag to look · WASD to move · Q/E up/down'):orbitHint;
   }
   cockpitChanged(!!viewer?.inCabin);
   viewBar.append(views);views.hidden=true;
   const hud=add(main,'div','os-hud');
   const toggle=(key,label)=>{
     const b=action(hud,label,()=>{
       const checked=viewer.toggle(key);b.setAttribute('aria-pressed',String(checked));viewer.redraw();
     },'os-toggle',key==='grid'?'grid-3x3':'moon');
     b.disabled=!viewer;
   };
   toggle('grid',t('网格','Grid'));toggle('night',t('暗光','Dim'));
   const selected=add(main,'div','os-selected');selected.hidden=true;
   const hint=(box,txt)=>add(box,'p','os-hint',esc(txt));
   const {setup:base,parts,paint,wheels,power,physics,finish:output}=panels;
   const setupLine=add(base,'div','os-kicker',t('确认车头','Check the front'));
   const facing=add(base,'div','os-options');
   const fronts=['+Z','+X','-Z','-X'];
   function turn(delta){
     if(el('front').disabled)return;
     set('front',fronts[(fronts.indexOf(el('front').value)+delta+4)%4]);view('front');size();
   }
   action(facing,t('查看正面','Front view'),()=>view('front'),'os-action','eye');
   const quarter=action(facing,t('旋转 90°','Rotate 90°'),()=>turn(1),'os-action','rotate-ccw');
   const reverse=action(facing,t('掉头','Flip'),()=>turn(2));
   const sizeLine=hint(base,'');
   base.append(field('cabin'),field('side'));
   const grouped=add(base,'div','os-organize');
   grouped.append(el('group-start'));
   const prepared=add(grouped,'div','os-prepared');
   const counts=add(prepared,'p','');
   action(prepared,t('查看分件','Inspect parts'),()=>go('parts'),'os-action os-good','boxes');
   action(prepared,t('重设车头与座舱','Reset layout'),()=>undoGrouping(),'os-text');
   function undoGrouping(){
     if(confirm(t('会恢复自动整理之前的零件归属。继续吗？','Restore assignments from before grouping?')))el('group-undo').click();
   }
   const sizeOptions=add(base,'div','os-options');
   for(const [value,label] of [[1,'m'],[.01,'cm'],[.001,'mm']])action(sizeOptions,label,()=>{set('scale',value);size()});
   more(base,t('模型比例与车型','Scale and class'),field('front'),sizeOptions,field('scale'),field('vehicleClass'));
   const settingsLine=el('save').parentElement;
   more(base,t('设置与兼容工具','Settings & compatibility'),settingsLine);
   const legacy=action(settingsLine,t('旧版适配','Original rig'),null);
   legacy.dataset.do='standalone-back';
   const bindings=el('bindings');
   parts.append(bindings);bindings.open=true;bindings.querySelector('summary').hidden=true;
   const partsHelp=hint(parts,t('点选车上的零件，可以改绑定或删除。只删除高亮的分件，随时可恢复。','Pick a part to assign or delete. Only the highlighted part is deleted. You can restore it anytime.'));
   parts.prepend(partsHelp);
   const groupFirst=action(parts,t('先自动整理','Group parts'),()=>el('group-run').click(),'os-action os-good','layers');
   partsHelp.after(groupFirst);
   const attach=add(parts,'div','os-attach');
   const attachNames=[['body','固定车身','Body'],['door_lf','随左前门','Left door'],['door_rf','随右前门','Right door'],['steering','方向盘','Steering']];
   for(const [key,cn,en] of attachNames)action(attach,t(cn,en),()=>{
     set('move',key);sync();
   });
   const partTools=add(parts,'div','os-part-tools');
   const focusButton=action(partTools,t('放大所选零件','Focus selection'),()=>viewer?.view('focus'),'os-text','focus');
   const removePart=action(partTools,t('删除所选分件','Delete selected part'),()=>{
     ctx.changeRemoval(el('part').value,true);
   },'os-action os-remove-part','x');
   const deleted=add(parts,'div','os-deleted');
   deleted.dataset.osInput='';
   const removedCount=add(deleted,'label','');
   const removedLabel=add(removedCount,'span','');
   const removedPart=add(removedCount,'select','');
   action(deleted,t('恢复','Restore'),()=>ctx.changeRemoval(removedPart.value,false),'os-text','rotate-ccw');
   field('part').after(partTools,deleted);
   let lastRemoval,removalSource;
   const openPart=action(parts,t('编辑所选部件','Edit selected part'),()=>{
     const key=el('group').value,part=get().model.parts.find(p=>p.id===el('part').value);
     const target=part&&controls?.forPart?.(part);
     if(target)go('fittings',target);
     else if(part?.role==='车牌'||part?.role==='排气')go('fittings',{tab:part.role==='车牌'?'plates':'outlets'});
     else if(/^door_[lr]f$/.test(key))go('doors',key==='door_lf'?'leftDoor':'rightDoor');
     else if(/^wheel_/.test(key))go('wheels',key);
     else if(/^lamp|lights/.test(key)||part?.role==='车灯')go('fittings',{choice:({lamp_lf:'headlight_l',lamp_rf:'headlight_r',lamp_lr:'taillight_l',lamp_rr:'taillight_r'})[key]});
     else if(/seat|interior|steering/.test(key))go('cabin');
     else go('paint');
   },'os-action os-good','arrow-right');
   const advanced=more(parts,t('精确绑定与面朝向','Joint & face settings'),field('group-link'),field('binding'),field('winding'),el('splitting'));
   advanced.before(attach);
   const groupPanel=el('group-panel');
   groupPanel.querySelector('p')?.remove();
   el('group-undo').textContent=t('撤销整理','Ungroup');
   el('group-run').textContent=t('自动整理零件','Group parts');
   el('group-start').querySelector('p').textContent=t('先确认车头、座舱和驾驶侧。编辑车门、座舱或生成时会自动整理，保留手动绑定。','Check the front, cabin and driver side first. Doors, Cabin and Build automatically group parts and preserve manual bindings.');
   paint.append(el('paint-scope'));
   const scope=add(paint,'div','os-paint-choice');
   scope.dataset.osInput='';
   add(scope,'strong','',t('哪些地方跟着变色？','Which parts change colour?'));
   hint(scope,t('点选车上的部件，或从列表里选择。','Pick a part on the car or use the list.'));
   const region=add(scope,'select','os-paint-select');
   region.setAttribute('aria-label',t('选择改色部件','Choose a part to paint'));
   region.onchange=()=>{ctx.selectPart(region.value);sync()};
   let partSource;
   const paintInfo=add(paint,'p','os-paint-info');
   paint.append(field('paint-part'));
   const paintChoices=add(paint,'div','os-options');
   for(const [value,cn,en] of [['yes','随主色','Match paint'],['no','保留原色','Keep original'],['','自动','Auto']]){
     const b=action(paintChoices,t(cn,en),()=>{set('paint-part',value);sync()});b.dataset.paint=value;
   }
   const materialOptions=more(paint,t('贴图和车漆设置','Textures and paint settings'),field('appearance'),el('colour-note'),field('paintMode'));
   const wheelRow=add(wheels,'div','os-wheel-grid');
   for(const [key,cn,en] of [['lf','左前','Front left'],['rf','右前','Front right'],['lr','左后','Rear left'],['rr','右后','Rear right']]){
     const b=action(wheelRow,t(cn,en),()=>focusWheel('wheel_'+key),'os-action','disc-3');b.dataset.wheel='wheel_'+key;
   }
   const wheelText=hint(wheels,t('选择轮位，检查轮拱、轮辋和胎壁。','Pick a wheel to inspect the arch, rim and sidewall.'));
   wheels.append(field('tires'),el('tyre-note'));
   action(wheels,t('检查选中轮组的零件','Review wheel parts'),()=>{go('parts');if(selectedWheel)ctx.selectPart('',selectedWheel)},'os-text','boxes');
   more(wheels,t('轮面与方向','Wheel orientation'),field('wheelMode'),field('rightMount'));
   const look=V.ui.oasisLook(ctx,panels,()=>selectedWheel,()=>{if(!disposed){sync();if(!locked()&&current==='paint')viewer?.sync(look.edits(),null)}});
   if(ctx.initialLook)try{look.restore(ctx.initialLook)}catch(e){toast(e.message,true)}
   panels.doors.append(el('doors'));panels.fittings.append(el('fittings'));
   const handling=el('brake').closest('details');handling.append(field('massKg'));
   power.append(el('motor-bar'),el('power-panel'),handling);
   controls=V.ui.oasisControls?.({el,power:ctx.power,change,locked,get});
   const stock=V.ui.stockPower?.(ctx);
   // A disabled fieldset keeps hidden manual inputs out of form validation
   // without changing individual disabled states or losing manual values.
   const manual=document.createElement('fieldset');
   manual.hidden=manual.disabled=true;
   function syncStock(){
     if(!stock)return;
     stock.sync();
     if(ctx.getStock()){
       if(!manual.parentNode){
         el('motor-bar').before(manual);
         manual.append(el('motor-bar'),el('fire'),el('quick-tune'),el('power-panel'),handling);
       }
     }else if(manual.parentNode)manual.replaceWith(...manual.children);
   }
   const bench=V.ui.driveBench?.({...ctx,main});
   direct=V.ui.oasisDirect?.({...ctx,root:host,panels,source:ctx.sourceState,view});
   if(!direct){el('doors').open=true;panels.cabin.append(el('pick'),el('anchors'))}
   physics.append(field('physicsProfile'));
   const physicsNote=hint(physics,'');
   const checks=add(physics,'div','os-checklist');
   const impact=more(checks,t('碰撞和车损怎么检查？','How to check collision and damage'));
   hint(impact,t('先低速轻碰车身，观察外板和玻璃的反应。再开关车门，转动方向盘，看看车门和轮胎会不会穿过车身。','Start with a light, low-speed impact. Check the panels and glass, then open the doors and turn the wheels to look for clipping.'));
   const stats=add(checks,'p','os-physics-result');
   output.insertAdjacentHTML('afterbegin',V.ui.oasisEngineBrand());
   const checkpoint=add(output,'div','os-preflight');
   const outputID=more(output,t('车辆名称与编号','Vehicle name & ID'),...[...(installable?[field('name')]:[]),field('id')]);
   hint(outputID,t('相同编号将更新已入库的独立车辆。要保留两版，请换编号。','The same ID updates an installed independent vehicle. Change it to keep both.'));
   if(installable){el('auto').checked=false;el('auto').onchange();el('auto').closest('.nv-auto').hidden=true}
   output.append(el('run'));
   const review=add(output,'div','os-feedback');
   const results=add(output,'div','os-results');results.hidden=true;
   const details=more(output,t('查看技术报告','Technical report'),el('report'),el('shared'));details.hidden=true;
   const progress=add(main,'div','os-progress');progress.hidden=true;
   delivery=V.ui.oasisDelivery({...ctx,results,go});
   const issues=add(output,'details','os-more','<summary>'+t('试车后遇到问题？','Troubleshoot after driving')+'</summary>');
   for(const [key,cn,en] of [['doors','开门不对','Door motion'],['cabin','坐姿不合适','Seating'],['wheels','轮胎不贴合','Tyre fit'],['paint','车漆范围不对','Paint coverage'],['fittings','灯光或排气偏移','Lights or exhaust'],['parts','零件没有跟随','Loose parts']])
     action(issues,t(cn,en)+' → '+modules[key][2],()=>go(key),'os-linkrow');
   // Dispose of the empty rows of the earlier single-page form after moving the original controls.
   for(const node of [...form.children])if(node!==area)node.hidden=true;
   const panelKeys=Object.keys(panels);
   function set(k,v){
     const e=el(k);if(e.disabled)return;e.value=v;
     e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));
   }
   function size(){
     const {bounds:b}=get().model,d=[0,1,2].map(i=>Math.abs(b[i+3]-b[i])*Number(el('scale').value)),x=el('front').value.includes('X');
     const len=d[x?0:2];
     sizeLine.textContent=t('长 × 宽 × 高　','L × W × H　')+[len,d[x?2:0],d[1]].map(n=>n.toFixed(2)).join(' × ')+' m'+
       ((len<1.5||len>8)?t(' · 请检查比例',' · Check scale'):'');
     setupLine.textContent=t('确认车头','Check the front')+'　·　'+el('front').value;
   }
   function focusWheel(key){
     const {groupByKey,removed}=get(),ids=groupByKey.get(key)?.ids.filter(id=>!removed.has(id))||[];selectedWheel=key;look.sync();
     for(const b of wheelRow.children)b.setAttribute('aria-pressed',String(b.dataset.wheel===key));
     if(ids.length){ctx.selectPart('',key);viewer?.focusParts(ids,key.endsWith('f')?'editor':'back')}
     else view('side');
     wheelText.textContent=ids.length?groupLabels.get(key)+' · '+t(ids.length+' 个零件',ids.length+' parts'):t('尚未识别轮组，请在分件里确认。','Assign this wheel in Parts first.');
   }
   function sync(){
     const {grouping:g,model,groupOf,result,removed,allParts}=get(),part=model.parts.find(p=>p.id===el('part').value);
     counts.textContent=el('group-count').textContent;prepared.hidden=!g;quarter.disabled=reverse.disabled=!!g;
     openPart.hidden=!el('group').value&&!part;groupFirst.hidden=!!g;attach.hidden=!g||!part;focusButton.hidden=!part||!viewer;
     partTools.hidden=!part;
     removePart.disabled=model.parts.length<=1;
     removePart.title=removePart.disabled?t('至少保留一个分件。','Keep at least one part.'):part?.name||'';
     deleted.hidden=!removed.size;
     if(removed.size&&(lastRemoval!==removed||removalSource!==groupOf)){
       const names=new Map(allParts.map(p=>[p.id,p.name]));
       removedLabel.textContent=t('已删除的分件','Deleted parts')+' · '+removed.size;
       removedPart.replaceChildren(...[...removed].reverse().map(id=>
         new Option([groupLabels.get(groupOf.get(id)),names.get(id),id].filter(Boolean).join(' · '),id)));
     }
     lastRemoval=removed;removalSource=groupOf;
     if(current==='paint'&&partSource!==groupOf){
       partSource=groupOf;
       const choices=[new Option(t('选择改色部件','Choose a part to paint'),'')];
       for(const p of model.parts){
         const category=groupLabels.get(groupOf.get(p.id))||V.i18n.text(p.role);
         choices.push(new Option(category+' · '+p.name+' · '+p.id,p.id));
       }
       region.replaceChildren(...choices);
     }
     if(current==='paint')region.value=part?.id||'';
     const enabled=ctx.paintEnabled();
     scope.hidden=!enabled;
     const follows=part&&(get().paintIds.includes(part.id)||look.extraIds().includes(part.id));
     paintInfo.hidden=!part||!enabled;
     paintInfo.textContent=el('paint-part').disabled?t('这个部件使用专用材质，保留原色。','This part uses a dedicated material and keeps its original colour.'):
       follows?t('当前随主色变化','Currently follows paint'):t('当前保留原色','Currently keeps its original colour');
     if(part&&follows&&!ctx.eligible(part))paintInfo.textContent+=t(' · 导出时固定',' · Fixed at export');
     if(!enabled)materialOptions.open=true;
     paintChoices.hidden=el('paint-part').disabled;
     for(const b of paintChoices.children)b.setAttribute('aria-pressed',String(el('paint-part').value===b.dataset.paint));
     field('paint-part').classList.add('os-raw-paint');
     selected.hidden=!part||!['parts','paint'].includes(current);
     selected.textContent=part?[groupLabels.get(groupOf.get(part.id)),part.name].filter(Boolean).join('  /  '):'';
     physicsNote.textContent=el('physicsProfile').value==='standard'?
       t('标准轮廓适合先试车。工坊会生成主体碰撞和局部形状。','Start with standard body and local collision shapes.'):
       t('更贴合外板轮廓。请试车检查窄杆和侧窗受击。','Closer to panel shapes. Test narrow posts and side-window hits in game.');
     const built=result?.summary?.layers?.base;
     stats.textContent=built?t('已生成 '+built.physics.slots+' 个碰撞体、'+built.damageCells+' 个车损单元。实际变形与维修需要进游戏确认。',built.physics.slots+' colliders and '+built.damageCells+' damage cells built. Verify damage and repairs in game.'):t('生成后，这里会显示碰撞体和车损单元的数量。','Build to see collider and damage cell counts here.');
     checkpoint.textContent=g?t('已整理 '+g.groups.length+' 组零件。生成只做离线检查。',g.groups.length+' groups. Build checks run offline.'):t('生成时会先自动整理车门和方向盘，保留已设门轴和手动绑定。','Build will group the doors and steering wheel, keeping your hinges and manual assignments.');
     size();controls?.sync();syncStock();look.sync();if(current==='power')bench?.sync();
   }
   function go(key,option){
     if(locked()||disposed||!panels[key])return;
     const keepCockpit=viewer?.inCabin&&['cabin','doors','fittings'].includes(key);
     direct?.leave();ctx.clear();
     current=key;host.dataset.active=key;
     bench?.show(key==='power');
     for(const k of panelKeys){
       panels[k].hidden=k!==key;tabs[k].setAttribute('aria-pressed',String(k===key));
     }
     title.textContent=modules[key][2];config.scrollTop=0;
     views.hidden=key!=='finish'||!get().result;
     if(key==='parts'){bindings.open=true;ctx.selectPart(el('part').value||'',el('group').value)}
     if(key==='setup')view('editor');
     if(key==='wheels')focusWheel(option||selectedWheel||'wheel_lf');
     if(key==='doors'&&option)el('doorSide').value=option;
     if(key==='doors'||key==='cabin'){
       if(!replaying&&!get().grouping){
         const issue=ctx.prepareMotion();
         if(issue)toast(issue,true);
       }
       direct?.enter(key);
     }
     if(key==='fittings')controls?.open(option?.tab||'lamps',option?.choice);
     if(key==='paint'&&el('part').value)ctx.selectPart(el('part').value);
     if(keepCockpit&&!viewer.inCabin)view('cockpit');
     sync();
   }
   function picked(id,key,faceIndex){
     if(!id||current==='parts'||current==='paint'){
       sync();
       if(id&&current==='paint'&&ctx.paintEnabled()){
         const bottom=(paintChoices.hidden?paintInfo:paintChoices).getBoundingClientRect().bottom;
         if(bottom>config.getBoundingClientRect().bottom)config.scrollTop+=bottom-config.getBoundingClientRect().bottom+12;
       }
       return;
     }
     const part=get().model.parts.find(p=>p.id===id);
     const target=part&&controls?.forPart?.(part,faceIndex);
     if(target)return go('fittings',target);
     if(!key&&part){
       if(part.role==='车门')key=part.bounds[0]+part.bounds[3]>0?'door_lf':'door_rf';
       if(part.role==='车轮')key='wheel';
       if(part.role==='灯光'||part.role==='车灯')key='lights';
     }
     if(['door_lf','door_rf'].includes(key))go('doors',key==='door_lf'?'leftDoor':'rightDoor');
     else if(key?.startsWith('wheel'))go('wheels',key==='wheel'?null:key);
     else if(key?.startsWith('lamp')||key==='lights')go('fittings',{choice:({lamp_lf:'headlight_l',lamp_rf:'headlight_r',lamp_lr:'taillight_l',lamp_rr:'taillight_r'})[key]});
     else if(key?.startsWith('seat')||key==='steering'||key==='interior')go('cabin');
     else if(part?.role==='车牌')go('fittings',{tab:'plates'});
     else if(part?.role==='排气')go('fittings',{tab:'outlets'});
     else go(key==='body'||part?.paintable?'paint':'parts');
   }
   function clearOutput(){
     views.hidden=results.hidden=details.hidden=true;review.replaceChildren();delivery?.clear();
     if(el('run'))el('run').textContent=t('生成并检查','Build & check');
   }
   function ready(result,warnings){
     delivery.ready(result);views.hidden=results.hidden=details.hidden=false;details.open=false;
     el('run').textContent=t('重新生成','Rebuild');
     const missing=result.summary.motion?.missing;
     if(missing?.length){
       const names={door_dside_f:t('驾驶侧前门','Driver door'),door_pside_f:t('乘客侧前门','Passenger door'),steeringwheel:t('方向盘','Steering wheel')};
       review.innerHTML='<strong class="oa-motion-warning">'+icon('triangle-alert')+' '+
         esc(missing.map(k=>names[k]||k).join(t('、',', ')))+t('不会随关节运动',' will not move')+'</strong>';
       hint(review,t('门轴只控制方向。请在「分件」把门板或方向盘绑定到对应部位，再生成一次。','A hinge only sets the direction. Assign the panel or wheel in Parts, then rebuild.'));
       action(review,t('检查分件绑定','Check assignments'),()=>go('parts'),'os-action','boxes');
     }else review.innerHTML='<strong>'+icon('circle-check')+' '+t('三档模型已检查','All detail levels checked')+'</strong>';
     if(warnings.length){
       const notes=more(review,t('查看检查提示','View check notes')+' · '+warnings.length);
       const list=add(notes,'ul','os-note-list');
       for(const msg of warnings)add(list,'li','',esc(msg));
     }
     config.scrollTop=0;
   }
   const stack=[],future=[];
   let last='',lastAt=0,previousField='',queued=false;
   const snapshot=()=>JSON.stringify(setup());
   function buttons(){back.disabled=!stack.length;next.disabled=!future.length}
   function record(){
     if(replaying||queued||disposed)return;
     queued=true;queueMicrotask(()=>{
       queued=false;if(disposed||replaying)return;
       try{
         const data=snapshot(),now=performance.now(),key=document.activeElement;
         if(last&&data!==last){
           if(!(key?.matches('input')&&key===previousField&&now-lastAt<520))stack.push(last);
           if(stack.length>24)stack.shift();
           future.length=0;lastAt=now;previousField=key;
         }
         last=data;buttons();
       }catch{/* Keep the last valid state during partial text input. */}
       sync();
     });
   }
   function history(delta){
     const from=delta<0?stack:future,to=delta<0?future:stack;
     if(!from.length||locked())return;
     replaying=true;
     try{
       const option=current==='fittings'?controls?.selection():current==='doors'?el('doorSide').value:undefined;
       const data=from.at(-1);ctx.applyRecipe(JSON.parse(data));from.pop();to.push(last);last=data;previousField=null;
       controls?.reset();direct?.sync();go(current,option);dirty(true);
     }catch(e){toast(V.i18n.text(e.message),true)}finally{replaying=false;buttons()}
   }
   function restored(){
     stack.length=future.length=0;last=snapshot();buttons();controls?.reset();direct?.sync();go('setup');
   }
   function save(){
     if(locked())return;
     try{
       if(!form.reportValidity())return;
       V.ui.oasisProjects.save(ctx.file,ctx.source,setup());dirty(false);toast(t('已导出作品，包含源模型和设置。','Exported project with source and settings.'));
     }catch(e){toast(V.i18n.text(e.message),true)}
   }
   function keys(e){
     if(!(e.ctrlKey||e.metaKey)||document.querySelector('dialog[open]')||host.closest('[inert]'))return;
     const key=e.key.toLowerCase();
     if(key==='s'){e.preventDefault();save()}
     else if(['z','y'].includes(key)&&!e.target.matches('input,textarea')){e.preventDefault();history(key==='y'||e.shiftKey?1:-1)}
   }
   document.addEventListener('keydown',keys);
   form.addEventListener('invalid',e=>{
     const panel=e.target.closest('[data-section]');if(!panel)return;
     if(current!==panel.dataset.section)go(panel.dataset.section);
     for(let n=e.target;n&&n!==panel;n=n.parentElement)if(n.tagName==='DETAILS')n.open=true;
   },true);
   form.addEventListener('change',()=>queueMicrotask(sync));
   form.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT')e.preventDefault()});
   const runGroup=el('group-run').onclick;
   el('group-run').onclick=async()=>{await runGroup();if(!disposed&&get().grouping){ctx.selectPart('','');go('parts')}};
   function busy(value){
     rail.inert=main.inert=value;
     progress.hidden=!value;
     if(value){
       progress.textContent=current==='finish'?t('正在处理成品…','Preparing build…'):t('正在整理…','Organising…');
     }else if(current==='finish'&&!get().result&&el('report').textContent){
       details.hidden=false;details.open=true;
     }
   }
   const observer=new MutationObserver(()=>{if(!progress.hidden&&el('report').childElementCount===0&&el('report').textContent)progress.textContent=el('report').textContent});
   observer.observe(el('report'),{childList:true});
   clearOutput();
   return {go,view,cockpitChanged,look,picked,busy,record,ready,clearOutput,restored,dispose(){disposed=true;bench?.dispose();look.dispose();direct?.dispose();delivery?.dispose();observer.disconnect();document.removeEventListener('keydown',keys)}};
 };
})();
