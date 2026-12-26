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
 // A precise joint assignment takes precedence over the display group.
 // Door labels are physical left/right, joints are driver/passenger.
 V.ui.doorSelection=(key,bound,right,cabin)=>{
   if(bound&&bound!=='mixed'){
     const joint=/^door_([dp])side_([fr])$/.exec(bound);
     if(!joint)return;
     key='door_'+((joint[1]==='d')===right?'r':'l')+joint[2];
   }
   if(!/^door_[lr][fr]$/.test(key)||key.endsWith('r')&&cabin==='coupe')return;
   return (key[5]==='l'?'left':'right')+(key[6]==='r'?'Rear':'Door');
 };
 V.ui.oasisStudio=ctx=>{
   const {el,host,viewer,form,groupLabels,locked,get,setup,dirty,change,installable}=ctx;
   const field=k=>el(k).closest('label'), find=sel=>host.querySelector(sel);
   const modules={
     setup:['car',t('整车','Vehicle'),t('整车设置','Vehicle setup')],
     parts:['boxes',t('分件','Parts'),t('零件归属','Part assignments')],
     doors:['move-3d',t('车门','Doors'),t('车门开合','Door motion')],
     paint:['sun',t('外观','Paint'),t('外观与车漆','Paint & finish')],
     wheels:['disc-3',t('车轮','Wheels'),t('轮拱间隙与轮位','Wheel gap & position')],
     fittings:['focus',t('灯光/排气\n车牌','Lights\nExhaust · Plates'),t('灯光、排气与车牌','Lights, exhaust & plates')],
     cabin:['scan-eye',t('座舱','Cabin'),t('驾驶位置与内饰','Driving position & trim')],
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
     if(['setup','physics','power','finish'].includes(current))viewer.assist({front:el('front').value});
     if(current==='paint'||current==='parts')ctx.release();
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
   const identity=V.ui.vehicleIdentity(ctx,{base,commands,rail,main,title,config,field,action,add,go});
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
   el('scale').min=V.model.vehicleSize.minScale;
   let suggestedScale;
   const fitSize=action(base,'',()=>{
     if(!locked()&&suggestedScale){set('scale',suggestedScale);size()}
   });
   fitSize.hidden=true;sizeLine.after(fitSize);
   for(const [value,label] of [[1,'m'],[.01,'cm'],[.001,'mm']])action(sizeOptions,label,()=>{set('scale',value);size()});
   const sizing=more(base,t('调整尺寸与车型','Adjust dimensions and class'),field('front'),sizeOptions,field('scale'),field('vehicleClass'));
   hint(sizing,t('导入时根据车身尺寸推测单位。车辆类别默认跟随座舱，可在这里单独指定。','Units are estimated from the model dimensions. Vehicle class follows the cabin unless you select one here.'));
   const sizeSummary=sizing.querySelector('summary');
   sizeLine.classList.add('os-dimensions');
   const settingsLine=el('save').parentElement;
   const utilities=more(base,t('工程设置与工具','Project tools'),settingsLine);
   utilities.id='nv-project-tools';
   const legacy=action(settingsLine,t('旧版适配','Original rig'),null);
   legacy.dataset.do='standalone-back';
   const bindings=el('bindings');
   parts.append(bindings);bindings.open=true;bindings.querySelector('summary').hidden=true;
   const partsHelp=hint(parts,'');
   parts.prepend(partsHelp);
   const groupFirst=action(parts,t('整理并查看归属','Group & review parts'),()=>el('group-run').click(),'os-action os-good','layers');
   partsHelp.after(groupFirst);
   let beforeHover;
   function partHover(id){
     const caption=el('viewname');
     if(!id){
       if(beforeHover!=null)caption.textContent=beforeHover;
       beforeHover=null;return;
     }
     const {groupOf,model}=get();
     const name=groupLabels.get(groupOf.get(id))||V.i18n.text(model.parts.find(p=>p.id===id)?.role||'');
     beforeHover??=caption.textContent;
     caption.textContent=[t('悬停','Hover'),name,id].filter(Boolean).join(' · ');
   }
   const partChecks=add(parts,'div','os-options os-part-checks');
   const allPartsButton=action(partChecks,t('全部','All'),()=>{ctx.selectPart('','');sync()});
   const partGroups=[['glass',t('玻璃','Glass')],['lamp_rear',t('尾灯带','Rear bar')]].map(([key,label])=>{
     const button=action(partChecks,label,()=>{
       ctx.selectPart('',key);viewer?.view('back');sync();
     });
     button.dataset.reviewGroup=key;
     return {key,button,label};
   });
   const fixBar=action(parts,t('改为尾灯带','Assign to rear light bar'),()=>set('move','lamp_rear'),'os-text','arrow-right');
   fixBar.id='nv-part-rear-bar';
   const lampNote=hint(parts,t('这里仅改零件归属。发光范围请到灯光页检查。','This changes the group only. Check the lit area in Lights.'));
   const doorReview=V.ui.partDoorPreview(ctx);
   const posePartDoor=()=>doorReview.pose();
   const reviewDoor=action(el('door-live'),t('开门选内衬和饰条','Pick liner or trim with door open'),()=>{
     if(!ctx.doors.openState())ctx.doors.preview();
     if(ctx.doors.openState())go('parts');
   },'os-action','boxes');
   reviewDoor.id='nv-door-parts';
   el('door-info').before(reviewDoor);
   el('door-tools').prepend(el('door-live'));
   const doorBox=add(parts,'div','os-part-door');
   const doorHead=add(doorBox,'div','os-part-door-head');
   const doorLabel=add(doorHead,'strong','');
   const toggleDoor=action(doorHead,'',()=>{doorReview.toggle();sync()},'os-text');
   toggleDoor.id='nv-part-door-toggle';
   action(doorHead,t('返回车门','Back to Doors'),()=>go('doors',doorReview.active.key),'os-text');
   const doorNote=hint(doorBox,'');
   doorNote.setAttribute('role','status');
   const followDoor=action(doorBox,'',()=>assignPart(followDoor.dataset.group),'os-action os-good');
   followDoor.id='nv-part-follow';
   const stayFixed=action(doorBox,t('固定到车身','Attach to body'),()=>assignPart('body'),'os-action');
   bindings.before(partChecks,doorBox);
   const partById=()=>get().model.parts.find(p=>p.id===el('part').value);
   let assigning=false;
   function assignPart(key){
     const {grouping}=get();
     if(!grouping||!el('part').value||locked())return;
     if(key.startsWith('door_')&&!confirmDoorPart(partById()))return;
     assigning=true;
     try{
       set('move',key);
       if(el('move').value!==key)return;
       // A group can have a custom joint. An explicit follow action always
       // means the physical door indicated, including on right-hand-drive cars.
       const link=V.model.groupLink(key,grouping.rightHandDrive);
       if(el('binding').value!==link)set('binding',link);
     }finally{assigning=false}
     sync();
   }
   for(const id of ['binding','group-link','winding'])el(id).addEventListener('change',()=>doorReview.invalidate());
   function spansBody(p){
     if(!p?.bounds)return false;
     const a=p.bounds,b=get().model.bounds,x=el('front').value.endsWith('Z')?0:2,z=2-x;
     const mid=(b[x]+b[x+3])/2;
     return a[x]<mid&&a[x+3]>mid||a[z+3]-a[z]>(b[z+3]-b[z])/2;
   }
   // A large selection can include the opposite door or the fixed cabin.
   // Warn before committing, while the original highlighting is still visible.
   function confirmDoorPart(part){
     return !spansBody(part)||confirm(t('高亮分件跨过车身中线或超过半个车长。要让整块随门移动吗？若只想移动内衬，请取消后检查能否拆开。','This part crosses the centreline or spans over half the car’s length. Move the entire part with the door? To move only the liner, cancel and check if it can be split.'));
   }
   for(const id of ['move','binding'])el(id).addEventListener('change',e=>{
     const input=e.currentTarget,p=partById();
     if(assigning||!p||!input.value.startsWith('door_'))return;
     const prior=(id==='move'?get().groupOf.get(p.id):get().bindings[p.id])||'';
     if(input.value===prior||confirmDoorPart(p))return;
     e.stopImmediatePropagation();input.value=prior;
   },true);
   function syncDoorReview(part){
     doorReview.pose(true);
     const state=doorReview.active;
     doorBox.hidden=!state;
     if(!state)return;
     const key='door_'+(state.key.startsWith('left')?'l':'r')+(state.key.endsWith('Rear')?'r':'f');
     const name=groupLabels.get(key),follows=part&&state.fit?.ids.includes(part.id);
     const bound=part&&el('binding').value===V.model.groupLink(key,get().grouping.rightHandDrive);
     doorLabel.textContent=name+(state.error?'':' · '+state.degrees+'°');
     toggleDoor.textContent=state.degrees?t('关门','Close'):t('开门','Open');
     toggleDoor.disabled=!!state.error;
     followDoor.hidden=!part||!!follows||!!bound;
     followDoor.dataset.group=key;
     followDoor.textContent=t('随'+name+'移动','Follow '+name);
     stayFixed.hidden=!part||(!follows&&el('binding').value==='chassis');
     doorNote.classList.toggle('os-part-warning',!!state.error||!follows&&(!!bound||spansBody(part)));
     doorNote.textContent=state.error||(!part?t('点选留在原处的内衬或饰条。','Pick a liner or trim piece that stayed behind.'):
       follows?t('这个分件已随门移动。可关门再打开检查。','This part follows the door. Close and reopen to check.'):
       bound?t('已绑定，但预览无法单独移动它。请检查是否与其他部位连成一块。','Assigned, but the preview cannot move it separately. Check whether it is joined to other parts.'):
       spansBody(part)?t('高亮范围较大。若包含车身，请先检查能否拆开。','Large selection. If it includes the body, check whether it can be split first.'):
       t('这个分件没有随门移动。绑定会移动整块高亮区域。','This part stays behind. Binding moves the whole highlighted piece.'));
   }
   function doorTarget(key,part,face){
     let id=part?.id;
     if(!key&&part?.role==='车门'&&!get().grouping){
       const issue=ctx.prepareMotion();
       if(issue){toast(issue,true);return}
       // A grouped primitive keeps its largest section under the old ID.
       // Resolve an actual click using the source triangle before routing.
       const cut=get().grouping?.cuts.find(c=>c.id===id);
       if(cut&&Number.isInteger(face)){
         const section=cut.spans.findIndex(runs=>runs.some((a,i)=>!(i%2)&&face>=a&&face<a+runs[i+1]));
         if(section>=0)id+='g'+(section+1);
       }
       key=get().groupOf.get(id);
     }
     const {bindings,grouping}=get();
     const bound=id?bindings[id]:el('group-link').value;
     return V.ui.doorSelection(key,bound,grouping?.rightHandDrive??(el('side').value==='right'),el('cabin').value);
   }
   const partTools=add(parts,'div','os-part-tools');
   const focusButton=action(partTools,t('放大所选零件','Focus selection'),()=>{
     const key=el('group').value,door=doorReview.active?.key;
     let side=/^lamp_(?:[lr]r|rear)$/.test(key)?'back':'editor';
     if(door)side=door.startsWith('left')?'side':'opposite';
     else if(key==='glass'){
       const a=partById().bounds,b=get().model.bounds,front=el('front').value,i=front.endsWith('Z')?2:0;
       side=(a[i]+a[i+3]-b[i]-b[i+3])*(front.startsWith('-')?-1:1)<0?'back':'front';
     }
     viewer?.focusParts([el('part').value],side);
   },'os-text','focus');
   const removePart=action(partTools,t('删除所选分件','Delete selected part'),()=>{
     ctx.changeRemoval(el('part').value,true);
   },'os-action os-remove-part','x');
   const deleted=add(parts,'div','os-deleted');
   deleted.dataset.osInput='';
   const removedCount=add(deleted,'label','');
   const removedLabel=add(removedCount,'span','');
   const removedPart=add(removedCount,'select','');
   action(deleted,t('恢复','Restore'),()=>ctx.changeRemoval(removedPart.value,false),'os-text','rotate-ccw');
   el('individual').after(fixBar,lampNote,partTools,deleted);
   let lastRemoval,removalSource;
   const openPart=action(parts,t('编辑所选部件','Edit selected part'),()=>{
     const key=el('group').value,part=get().model.parts.find(p=>p.id===el('part').value);
     if(part&&key==='lamp_rear'){
       const b=part.bounds,centre=[0,1,2].map(i=>(b[i]+b[i+3])/2);
       return go('fittings',{tab:'lamps',choice:{centre,id:part.id}});
     }
     const target=part&&controls?.forPart?.(part);
     if(target)return go('fittings',target);
     const door=doorTarget(key,part);
     if(door)go('doors',door);
     else if(part?.role==='车牌'||part?.role==='排气')go('fittings',{tab:part.role==='车牌'?'plates':'outlets'});
     else if(/^wheel_/.test(key))go('wheels',key);
     else if(/^lamp|lights/.test(key)||part?.role==='车灯')go('fittings',{choice:({lamp_lf:'headlight_l',lamp_rf:'headlight_r',lamp_lr:'taillight_l',lamp_rr:'taillight_r'})[key]});
     else if(/seat|interior|steering/.test(key))go('cabin');
     else go('paint');
   },'os-action os-good','arrow-right');
   const groupPanel=el('group-panel');
   groupPanel.querySelector('p')?.remove();
   const checkSplit=more(parts,t('选中了一整块，能拆开吗？','Can I split this selection?'));
   const splitHelp=hint(checkSplit,'');
   splitHelp.setAttribute('role','status');
   let checkedPart;
   const inspectSplit=action(checkSplit,t('检查选中的网格','Check selected mesh'),()=>{
     const p=partById(),{grouping}=get();
     if(!p||!grouping||locked())return;
     checkedPart=p;
     // A group cut can leave several visible islands even when they are
     // joined on the original part. Check both before offering to ungroup.
     const base=grouping.cuts.find(c=>p.id.startsWith(c.id+'g'))?.id||p.id;
     const source=ctx.original.parts.find(q=>q.id===base);
     const islands=V.model.pieces(p);
     const original=islands?.length&&source?V.model.pieces(source):null;
     if(original?.length){
       ungroupForSplit.dataset.source=base;
       splitHelp.textContent=t('原件含 '+original.length+' 块独立网格。可撤销整理，定位原件再拆开。建议先保存作品。','The source contains '+original.length+' separate meshes. Save your work, then ungroup to select the source and split it.');
     }else{
       splitHelp.textContent=!islands||islands.length&&source&&!original?
         t('区域过多，请在源模型中分件。','Too many regions. Separate the parts in the source model.'):
         t('这部分在原网格里连在一起，不能在这里沿轮廓切开。请在源模型中单独分件，再导入。','These surfaces are connected in the source mesh. Separate them in the source model and import it again.');
     }
     ungroupForSplit.hidden=!original?.length;
   });
   inspectSplit.id='nv-part-connectivity';
   const ungroupForSplit=action(checkSplit,t('撤销整理并选中原件','Ungroup & select original'),()=>{
     const id=ungroupForSplit.dataset.source;
     if(locked()||!get().grouping||!checkedPart||checkedPart!==partById()||!id)return;
     undoGrouping();
     if(get().grouping)return;
     ctx.selectPart(id);sync();
     if(el('part').value!==id||el('split').disabled)return;
     checkSplit.open=true;
     el('split').focus();
   },'os-text');
   ungroupForSplit.id='nv-part-source';
   checkSplit.append(el('splitting'));
   const groups=more(parts,t('高亮大件与整组绑定','Highlight & bind groups'),groupPanel);
   const advanced=more(parts,t('精确绑定与面朝向','Joint & face settings'),field('binding'),field('winding'));
   el('group-undo').textContent=t('撤销整理','Ungroup');
   el('group-run').textContent=t('确认并查看分件','Confirm & inspect parts');
   el('group-start').querySelector('p').textContent=t('也可直接调整车门、车轮或坐姿，需要时会自动整理零件。','You can also go straight to doors, wheels or seats. Parts will be grouped as needed.');
   paint.append(el('paint-scope'));
   const editPaint=t('选择改色部件','Choose parts to recolour');
   const scope=more(paint,editPaint);
   scope.classList.add('os-paint-choice');
   scope.dataset.osInput='';
   hint(scope,t('点选车上的部件，或从列表中选择。','Pick a part on the car or from the list.'));
   const region=add(scope,'select','os-paint-select');
   region.setAttribute('aria-label',t('选择部件','Choose a part'));
   region.onchange=()=>{ctx.selectPart(region.value);sync()};
   let partSource,lastCovers;
   const paintInfo=add(scope,'p','os-paint-info');
   paintInfo.role='status';
   field('paint-part').classList.add('os-raw-paint');
   scope.append(field('paint-part'));
   const paintChoices=add(scope,'div','os-options');
   for(const [value,cn,en] of [['yes','随主色','Match paint'],['no','保留原色','Keep original'],['','自动','Auto']]){
     const b=action(paintChoices,t(cn,en),()=>{set('paint-part',value);sync()});b.dataset.paint=value;
   }
   const modeNote=hint(paint,t('游戏主漆已关闭。需要改色时，请选择「原色图集」和「游戏主漆 + 保留其他原色」。','Game paint is off. To enable it, choose Source atlas and Game paint + source details.'));
   const materialOptions=more(paint,t('贴图和车漆设置','Textures and paint settings'),field('appearance'),field('paintMode'),el('colour-note'));
   const wheelRow=add(wheels,'div','os-wheel-grid');
   for(const [key,cn,en] of [['lf','左前','Front left'],['rf','右前','Front right'],['lr','左后','Rear left'],['rr','右后','Rear right']]){
     const b=action(wheelRow,t(cn,en),()=>focusWheel('wheel_'+key),'os-action','disc-3');b.dataset.wheel='wheel_'+key;
   }
   const wheelText=hint(wheels,t('选择轮位，检查轮拱、轮辋和胎壁。','Pick a wheel to inspect the arch, rim and sidewall.'));
   wheels.append(field('tires'),el('tyre-note'));
   action(wheels,t('检查选中轮组的零件','Review wheel parts'),()=>{go('parts');if(selectedWheel){ctx.selectPart('',selectedWheel);sync()}},'os-text','boxes');
   more(wheels,t('轮面与方向','Wheel orientation'),field('wheelMode'),field('rightMount'));
   const look=V.ui.oasisLook(ctx,panels,()=>selectedWheel,()=>{if(!disposed){sync();if(!locked()&&current==='paint')viewer?.sync(look.edits(),null)}},focusWheel);
   if(ctx.initialLook)try{look.restore(ctx.initialLook)}catch(e){toast(e.message,true)}
   const overrides=add(panels.cabin,'div','os-look');
   const count=add(overrides,'strong','');count.id='nv-cabin-overrides-count';
   const choiceHint=hint(overrides,'');
   const resetChoices=action(overrides,t('全部恢复自动','Reset all to automatic'),()=>applyChoices([]),'os-text');
   resetChoices.id='nv-cabin-overrides-reset';
   function syncChoices(){
     const n=look.cabinOverrides().length;
     count.textContent=t('手动内饰分区','Manual cabin regions')+' · '+n;
     overrides.hidden=!n;
     resetChoices.hidden=!n;
     choiceHint.textContent=el('appearance').value==='source'?
       t('可在生成过程中重新选择各区的材质与颜色。','Use Build & check to review each region’s material, colour or source texture.'):
       t('切换至「外观 → 原色图集」并重新生成，才能应用内饰分区选择。','Switch to the source atlas in Paint and rebuild to use cabin choices.');
   }
   function applyChoices(rows){
     if(locked()||disposed)return;
     look.applyCabinOverrides(rows);
     syncChoices();
     const note=rows.length?
       t('已更新内饰分区选择。请重新生成并检查。','Cabin choices updated. Build again to check them.'):
       t('内饰分区已恢复自动。请重新生成并检查。','Automatic cabin choices restored. Build again to check them.');
     toast(note);
     if(current==='finish'){
       hint(review,note).setAttribute('role','status');
       el('run').focus({preventScroll:true});
       el('run').scrollIntoView({block:'nearest'});
     }
   }
   panels.doors.append(el('doors'));panels.fittings.append(el('fittings'));
   const handling=el('brake').closest('details');handling.append(field('massKg'));
   power.append(el('motor-bar'),el('power-panel'),handling);
   controls=V.ui.oasisControls?.({el,power:ctx.power,change,locked,get,look,groupLenses:async()=>{
     if(locked()||disposed)return;
     const option=controls.selection();
     await runGroup();
     if(!disposed&&get().grouping)go('fittings',option);
   }});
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
   // Position is the first task. Keep the texture picker below the nudges.
   const seatPanel=panels.cabin.querySelector('.oa-direct-panel');
   if(seatPanel)panels.cabin.prepend(seatPanel);
   const trim=add(panels.cabin,'div','os-paint-choice');
   trim.id='nv-steering-trim';trim.hidden=true;
   add(trim,'strong','',t('方向盘同漆饰件','Steering wheel accents'));
   hint(trim,t('这些小件与外板共用漆料。隐藏后不参与导出，随时可以恢复。','These pieces share an exterior paint material. Hide them to omit them from the build. You can restore them here.'));
   const trimOptions=add(trim,'div','os-options');
   let trimState;
   function syncTrim(state){
     if(current!=='cabin'||trimState===state.groupOf)return;
     trimState=state.groupOf;
     const items=V.model.steeringTrim(state);
     trim.hidden=!items.length;
     trimOptions.replaceChildren();
     for(const p of items){
       const show=state.removed.has(p.id);
       const button=action(trimOptions,(show?t('恢复','Restore'):t('隐藏','Hide'))+' · '+p.id,()=>{
         if(locked())return;
         if(!show)ctx.selectPart(p.id);
         ctx.changeRemoval(p.id,!show);
         sync();
       });
       button.title=[p.name,p.material,p.color].join(' · ');
     }
   }
   const profile=el('physicsProfile');
   profile.options[0].textContent=t('标准 · 日常驾驶','Standard · everyday driving');
   profile.options[1].textContent=t('精细轮廓 · 贴合复杂外形','Contour · closer fit for complex shapes');
   physics.append(field('physicsProfile'));
   const physicsNote=hint(physics,'');
   const checks=add(physics,'div','os-checklist');
   const impact=more(checks,t('碰撞和车损怎么检查？','How to check collision and damage'));
   hint(impact,t('先低速轻碰车身，观察外板和玻璃的反应。再开关车门，转动方向盘，看看车门和轮胎会不会穿过车身。','Start with a light, low-speed impact. Check the panels and glass, then open the doors and turn the wheels to look for clipping.'));
   const stats=add(impact,'p','os-physics-result');
   utilities.insertAdjacentHTML('beforeend',V.ui.oasisEngineBrand());
   const steps=add(output,'ol','os-build-steps');
   for(const label of [t('检查模型','Check'),t('内饰','Finishes'),t('交付','Delivery')])add(steps,'li','',label);
   function step(index){
     for(const [i,li] of [...steps.children].entries()){
       li.classList.toggle('is-done',i<index);
       if(i===index)li.setAttribute('aria-current','step');else li.removeAttribute('aria-current');
     }
   }
   const editName=action(output,'',identity.edit,'os-edit-name os-linkrow');
   const buildInfo=add(output,'p','os-hint');
   const checkpoint=add(output,'div','os-preflight');
   const edgeReview=action(output,'',()=>{
     go('doors');
     el('door-edges').scrollIntoView({block:'nearest'});
     el('edge-location').focus({preventScroll:true});
     ctx.edgeControl?.inspect();
   });
   edgeReview.hidden=true;
   if(installable){el('auto').checked=false;el('auto').onchange();el('auto').closest('.nv-auto').hidden=true}
   output.append(el('run'));
   const notice=add(output,'p','os-build-error');notice.setAttribute('role','alert');
   const materialStep=add(output,'div','os-material-step');materialStep.dataset.osInput='';
   const review=add(output,'div','os-feedback');
   // The review holds draft choices. Only Apply commits them to the project.
   review.dataset.osInput='';
   const results=add(output,'div','os-results');results.hidden=true;
   const experiments=more(utilities,t('内饰材质对照实验','Cabin material comparisons'));
   experiments.hidden=true;
   const lab=add(experiments,'section','lab-run');lab.id='nv-lab';lab.dataset.osInput='';
   const reportView=add(utilities,'div','os-report-view');reportView.dataset.osInput='';
   const details=more(utilities,t('查看技术报告','Technical report'),el('report'),reportView,el('shared'));details.id='nv-technical';details.hidden=true;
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
     identity.sync();
     setupLine.textContent=get().grouping?t('车头方向已锁定','Orientation locked'):t('车头朝向对吗？','Is the car facing forward?');
     const cls=el('vehicleClass'),derived=({coupe:'3',sedan:'1',suv:'2'})[el('cabin').value];
     const selectedClass=Array.from(cls.options).find(op=>op.value===(cls.value||derived));
     sizeSummary.textContent=t('调整比例与车型','Scale & class')+' · '+(selectedClass?.textContent||'');
     const scale=Number(el('scale').value),x=el('front').value.includes('X');
     const {dimensions:d,issue,offset,offer}=V.model.vehicleSize.measure(get().model,scale,scale>0?look.edits():{});
     suggestedScale=offer?.scale;fitSize.hidden=!offer;
     sizeLine.classList.toggle('os-attention',!!issue||!!offset||!!d&&d[x?0:2]<1.5);
     if(!d){sizeLine.textContent=t('请检查比例','Check scale');return}
     const format=n=>n>0&&n<.01?n.toPrecision(2):n.toFixed(2);
     const dims=a=>[a[x?0:2],a[x?2:0],a[1]].map(format).join(' × ')+' m';
     sizeLine.textContent=t('长 × 宽 × 高　','L × W × H　')+dims(d)+(scale===1?'':' · ×'+scale);
     if(issue==='offset'||offset)
       sizeLine.textContent+=t(' · 可见分件偏离原中心。请检查远处分件，必要时在源模型中移除后重新导入。',' · Visible parts are off-centre. Check for distant parts and remove them from the source before reimporting.');
     else if(issue==='large')
       sizeLine.textContent+=t(' · 超过 ±4 米。请检查单位和远处分件。',' · Outside ±4 m. Check units and distant parts.');
     else if(issue==='small')
       sizeLine.textContent+=t(' · 每个方向的尺寸都必须大于 0.1 米。请检查单位和网格。',' · All dimensions must exceed 0.1 m. Check units and geometry.');
     else if(d[x?0:2]<1.5)sizeLine.textContent+=t(' · 请检查比例',' · Check scale');
     if(offer)fitSize.textContent=(offer.fit?t('等比缩小至 ','Scale down to '):t('调整比例至 ','Set size to '))+dims(offer.dimensions);
   }
   function focusWheel(key){
     const {groupByKey,removed}=get(),ids=groupByKey.get(key)?.ids.filter(id=>!removed.has(id))||[];selectedWheel=key;look.sync();
     for(const b of wheelRow.children)b.setAttribute('aria-pressed',String(b.dataset.wheel===key));
     if(ids.length)ctx.selectPart('',key);
     viewer?.assist({front:el('front').value});
     if(ids.length)viewer?.focusParts(ids,key[6]==='l'?'side':'opposite');
     else view('side');
     wheelText.textContent=ids.length?groupLabels.get(key)+' · '+t(ids.length+' 个零件',ids.length+' parts'):t('尚未识别轮组，请在分件里确认。','Assign this wheel in Parts first.');
   }
   function sync(){
     const {grouping:g,model,groupOf,result,removed,allParts}=get(),part=model.parts.find(p=>p.id===el('part').value);
     syncTrim(get());syncChoices();
     counts.textContent=el('group-count').textContent;prepared.hidden=!g;quarter.disabled=reverse.disabled=!!g;
     if(current==='parts'){
       syncDoorReview(part);
       const live=!!doorReview.active,key=el('group').value;
       const grouped=!!g&&!!key;
       partsHelp.hidden=live;
       partsHelp.textContent=!g?t('如需拆开不相连的网格，请在整理前选中原件。','To split loose meshes, select the original part before grouping.'):
         viewer&&part&&key==='glass'?t('只有尾灯带高亮时可直接改归属。若车窗也高亮，请先检查能否拆开。','Reassign only if the light bar alone is highlighted. If windows light up too, check whether the part can be split.'):
         viewer&&get().groupByKey.get('glass')?.ids.some(id=>!removed.has(id))?t('悬停看归属，点选后修改。点「玻璃」检查车尾高亮范围里有没有尾灯带。','Hover to see groups. Click to edit. Check Glass from the rear for a misplaced light bar.'):
         viewer?t('悬停看归属，点选后修改。','Hover to see groups. Click to edit.'):
         t('从列表选择分件，检查或修改归属。','Select a part to review or change its group.');
       partChecks.hidden=!g||live;
       allPartsButton.setAttribute('aria-pressed',String(!key&&!part));
       for(const {key:id,button,label} of partGroups){
         const n=get().groupByKey.get(id)?.ids.filter(p=>!removed.has(p)).length||0;
         button.textContent=label+' · '+n;button.disabled=!n;
         button.setAttribute('aria-pressed',String(key===id&&!part));
       }
       field('part').firstChild.textContent=grouped?groupLabels.get(key)+' · '+t('分件列表','Parts'):
         viewer?t('点选模型或从列表选择','Pick on the model or use the list'):t('分件列表','Parts');
       el('individual').hidden=!g||!part;
       fixBar.hidden=live||!part||!g||key!=='glass';
       lampNote.hidden=live||!part||key!=='lamp_rear';
       groups.hidden=!g;advanced.hidden=!part;
       checkSplit.hidden=!part&&el('undo').disabled;
       inspectSplit.hidden=!g;
       if(!g||checkedPart!==part){
         checkedPart=null;
         ungroupForSplit.hidden=true;
         splitHelp.textContent=g?t('绑定会移动整块高亮区域。只有互不相连的网格才能手动拆开。','Binding moves the entire highlighted part. You can only split disconnected meshes.'):
           part&&!el('split').disabled?t('拆开后可重新整理，再开门点选内衬。共用顶点的部分需在源模型里分件。','After splitting, regroup and pick the liner with the door open. Separate joined meshes in the source model.'):
           t('可撤销上次拆分，或重新整理后逐件检查归属。','Undo the last split or regroup to inspect individual parts.');
       }
       openPart.hidden=live||!part;
       openPart.lastChild.textContent=key==='lamp_rear'?t('去灯光页检查','Check in Lights'):t('编辑所选部件','Edit selected part');
     }
     reviewDoor.hidden=!g;
     groupFirst.hidden=!!g;focusButton.hidden=!part||!viewer;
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
     const enabled=ctx.paintEnabled(),{paintIds}=get();
     if(enabled&&current==='paint'&&(partSource!==paintIds||lastCovers!==look.coverCount())){
       partSource=paintIds;lastCovers=look.coverCount();
       const [body,fixed,others]=[t('可设为主漆','Available for game paint'),t('可随选色，导出后固定','Fixed colour at export'),
         t('保留原材质','Original materials')].map(label=>{
           const group=document.createElement('optgroup');group.label=label;return group;
         });
       for(const p of model.parts){
         const category=groupLabels.get(groupOf.get(p.id))||V.i18n.text(p.role);
         const group=ctx.eligible(p)?body:look.canTint(p)?fixed:others;
         group.append(new Option(category+' · '+p.name+' · '+p.id,p.id));
       }
       scope.querySelector('summary').textContent=body.childElementCount||fixed.childElementCount?editPaint:t('查看部件用色','Inspect part colours');
       region.replaceChildren(new Option(t('选择部件','Choose a part'),''),...[body,fixed,others].filter(g=>g.childElementCount));
       if(!paintIds.length&&body.childElementCount)scope.open=true;
     }
     if(current==='paint')region.value=part?.id||'';
     modeNote.hidden=enabled;
     scope.hidden=!enabled;
     if(!enabled)materialOptions.open=true;
     paintInfo.hidden=!part||!enabled;
     paintChoices.hidden=!part||el('paint-part').disabled;
     if(part&&enabled){
       const body=ctx.eligible(part),follows=paintIds.includes(part.id)||look.extraIds().includes(part.id);
       let note=paintChoices.hidden?t('该部件保留原材质，不能随主色变化。','This part keeps its original material and cannot follow paint.'):
         follows?t('随主色变化','Follows paint'):t('保留原色','Keeps original colour');
       if(!paintChoices.hidden&&!body&&follows)note+=t(' · 导出后颜色固定',' · Fixed at export');
       if(body&&Number.isInteger(part.imageIndex))note+=t(' · 使用主漆会替换原贴图',' · Game paint replaces this texture');
       if(paintInfo.textContent!==note)paintInfo.textContent=note;
     }
     for(const b of paintChoices.children)b.setAttribute('aria-pressed',String(el('paint-part').value===b.dataset.paint));
     selected.hidden=!part||!['parts','paint'].includes(current);
     selected.textContent=part?[groupLabels.get(groupOf.get(part.id)),part.name].filter(Boolean).join('  /  '):'';
     physicsNote.textContent=profile.value==='standard'?
       t('通常选标准就够了。若车身还没碰到障碍物就被挡住，可以试试精细轮廓。','Use Standard for most cars. If the car hits obstacles before the body touches them, try Contour.'):
       t('用更多局部形状贴合车身、车门和前后盖。改变的是碰撞边界，车损程度不由这里设置。','Fits local shapes more closely around the body, doors and lids. This changes collision boundaries, not damage intensity.');
     const built=result?.summary?.layers?.base;
     stats.textContent=built?t('已生成 '+built.physics.slots+' 个碰撞体、'+built.damageCells+' 个车损单元。实际变形与维修需要进游戏确认。',built.physics.slots+' colliders and '+built.damageCells+' damage cells built. Verify damage and repairs in game.'):t('生成后，这里会显示碰撞体和车损单元的数量。','Build to see collider and damage cell counts here.');
     editName.textContent=identity.accessibleName()+'  ·  '+t('更改名称或 ID','Edit name or ID');
     buildInfo.textContent=el('appearance').value==='source'?
       t('先检查整车。拿不准的内饰材质，可以在交付前调整。','Check the car, then review uncertain cabin finishes before delivery.'):
       t('按当前外观设置生成，不使用内饰原色图集。','Build with current paint settings. Source atlas is off.');
     checkpoint.textContent=g?t('已整理 '+g.groups.length+' 组零件。',g.groups.length+' groups ready.'):t('车门、方向盘等零件会自动整理。','Doors and steering are grouped automatically.');
     const edges=ctx.edgeControl?.summary();
     edgeReview.hidden=!!pendingReview||!!result||!edges?.labels.length;
     if(!edgeReview.hidden)edgeReview.textContent=t('核对门边','Review door edges')+' · '+edges.labels.length+
       (edges.enabled?t(' 处将补齐',' to fill'):t(' 处保留原样',' left as modelled'));
     size();look.sync();controls?.sync();syncStock();if(current==='power')bench?.sync();
   }
   function go(key,option){
     if(locked()||disposed||!panels[key]||identity.starting&&key!=='setup')return;
     if(current==='finish'&&key!=='finish'&&draftCount&&!replaying){
       toast(t('请先应用或撤销内饰修改，再离开这一步。','Apply or discard cabin changes before leaving this step.'));
       el('cabin-choices').open=true;
       el('cabin-choice-undo')?.focus();
       return;
     }
     if(key==='doors'&&!option&&doorReview.active)option=doorReview.active.key;
     const degrees=doorReview.transition(current,key,option);
     const enteringDoorReview=key==='parts'&&current==='doors'&&!!doorReview.active;
     const clearPartFilter=key==='parts'&&current!=='parts'&&(!el('part').value||current==='doors');
     const keepCockpit=viewer?.inCabin&&(enteringDoorReview||['cabin','doors','fittings'].includes(key));
     direct?.leave();ctx.clear();
     current=key;host.dataset.active=key;
     bench?.show(key==='power');
     for(const k of panelKeys){
       panels[k].hidden=k!==key;tabs[k].setAttribute('aria-pressed',String(k===key));
     }
     title.textContent=modules[key][2];config.scrollTop=0;identity.sync();
     views.hidden=key!=='finish'||!get().result;
     if(key==='parts'){
       bindings.open=true;
       if(clearPartFilter)ctx.selectPart('','');
       else ctx.selectPart(el('part').value||'',el('group').value);
     }
     if(key==='setup')view('editor');
     if(!replaying&&['wheels','doors','cabin'].includes(key)&&!get().grouping){
       const issue=ctx.prepareMotion();
       if(issue)toast(issue,true);
     }
     if(key==='wheels')focusWheel(option||selectedWheel||'wheel_lf');
     if(key==='doors'&&option)el('doorSide').value=el('cabin').value==='coupe'?option.replace('Rear','Door'):option;
     if(key==='doors'||key==='cabin')direct?.enter(key,degrees);
     if(key==='fittings')controls?.open(option?.tab||'lamps',option?.choice);
     if(key==='paint'&&el('part').value)ctx.selectPart(el('part').value);
     if(keepCockpit&&!viewer.inCabin)view('cockpit');
     sync();
   }
   function picked(id,key,faceIndex){
     if(id&&current==='finish'&&reviewToken?.pick&&(pendingReview||el('cabin-choices')?.open)){
       if(reviewToken.pick(id)){
         highlightFinish(id);
         el('cabin-choice-region').scrollIntoView({block:'nearest'});
       }else{
         highlightFinish();
         toast(t('这里没有可调整的内饰区域。请点选座舱内的其他部件。','No editable finishes here. Pick another cabin part.'));
       }
       return;
     }
     if(!id||current==='parts'||current==='paint'){
       sync();
       if(id&&current==='parts')config.scrollTop=0;
       if(id&&current==='paint'&&ctx.paintEnabled()){
          scope.open=true;
          scope.scrollIntoView({block:'nearest'});
       }
       return;
     }
     const part=get().model.parts.find(p=>p.id===id);
     const target=part&&controls?.forPart?.(part,faceIndex);
     if(target)return go('fittings',target);
     const door=doorTarget(key,part,faceIndex);
     if(door)return go('doors',door);
     if(!key&&part){
       if(part.role==='车轮')key='wheel';
       if(part.role==='灯光'||part.role==='车灯')key='lights';
     }
     if(key?.startsWith('wheel')){
       if(key==='wheel'&&!get().grouping){
         const issue=ctx.prepareMotion();
         if(issue){toast(issue,true);return}
         key=get().bindings[id]||get().groupOf.get(id);
       }
       go('wheels',/^wheel_[lr][fr]$/.test(key)?key:null);
     }
     else if(key?.startsWith('lamp')||key==='lights')go('fittings',{choice:({lamp_lf:'headlight_l',lamp_rf:'headlight_r',lamp_lr:'taillight_l',lamp_rr:'taillight_r'})[key]});
     else if(key?.startsWith('seat')||key==='steering'||key==='interior')go('cabin');
     else if(part?.role==='车牌')go('fittings',{tab:'plates'});
     else if(part?.role==='排气')go('fittings',{tab:'outlets'});
     else go(key==='body'||part?.paintable?'paint':'parts');
   }
   let pendingReview,reviewToken,applying=false,draftCount=0;
   function handleSubmit(){
     if(identity.starting){identity.accept();return true}
     if(pendingReview||draftCount){go('finish');el('material-next')?.focus();return true}
     return false;
   }
   function highlightFinish(id){
     if(current!=='finish')return;
     viewer?.assist({front:el('front').value,ids:id?[id]:[]});
     el('viewname').textContent=id?t('高亮整个零件 · 分区位置见右侧','Whole part highlighted · see area details'):'';
   }
   function reviewMaterials(candidate){
     const token=reviewToken={};
     const stale=()=>disposed||locked()||reviewToken!==token;
     const status=add(materialStep,'p','os-material-note');status.setAttribute('role','status');
     const proceed=action(materialStep,'',()=>{
       if(stale())return;
       if(draftCount){el('cabin-choice-apply')?.click();return}
       pendingReview?.(true);
     },'os-action os-good','arrow-right');
     proceed.id='nv-material-next';
     let needsReview=false;
     const panel=V.ui.cabinReview(materialStep,candidate.summary,{
       get:look.cabinOverrides,locked:stale,choicesOnly:true,rebuild:true,
       bindPick:viewer?pick=>{token.pick=pick}:undefined,
       highlight:id=>{if(!stale())highlightFinish(id)},
       apply:rows=>{
         if(stale())return;
         look.applyCabinOverrides(rows);
         syncChoices();
         // Let the prior, cancelled submit release its promise before rebuilding.
         queueMicrotask(()=>{
           if(disposed||locked())return;
           applying=true;
           try{form.requestSubmit(el('run'))}finally{applying=false}
         });
       },
       onStatus:({changes,unmatched,pendingReview:uncertain,edited})=>{
         if(token!==reviewToken)return;
         needsReview=!!(unmatched||uncertain);
         draftCount=changes;
         status.hidden=!changes&&!!get().result;
         status.textContent=changes?changes+t(' 处已修改。可以继续挑选，最后一起应用。',' edits pending. Apply them together when ready.'):
           unmatched?unmatched+t(' 处旧设置找不到对应位置，将沿用自动结果。',' saved choices no longer match. Automatic results will be used.'):
           uncertain?t('部分内饰材质需要估算。可以直接使用推荐材质，也可以只调整在意的部位。','Some finishes are estimates. Use the suggestions or adjust individual areas.'):
           edited?t('已按你的选择处理 '+edited+' 个内饰区域。','Applied your choices to '+edited+' areas.'):t('内饰已自动匹配。','Cabin finishes matched automatically.');
         proceed.textContent=changes?t('应用修改并重新生成','Apply changes & rebuild'):
           edited||unmatched?t('保留当前选择，继续','Keep choices & continue'):t('使用推荐材质，继续','Continue with suggested finishes');
         proceed.hidden=!changes&&!pendingReview;
         results.hidden=!!changes||!!pendingReview||!get().result;
         el('run').hidden=!!changes||!!pendingReview;
       }
     });
     materialStep.hidden=!panel;
     if(!panel||!needsReview||resumeAfterEdit)return;
     step(1);
     buildInfo.hidden=checkpoint.hidden=editName.hidden=edgeReview.hidden=issues.hidden=true;
     el('run').hidden=true;proceed.hidden=false;
     config.scrollTop=0;
     return new Promise(resolve=>{
       pendingReview=ok=>{
         pendingReview=null;
         proceed.hidden=true;
         resolve(ok);
       };
     });
   }
   let resumeAfterEdit=false;
   function clearOutput(){
     if(reviewToken)highlightFinish();
     pendingReview?.(false);reviewToken=null;draftCount=0;
     materialStep.replaceChildren();materialStep.hidden=true;reportView.replaceChildren();
     review.before(el('run'),materialStep);
     step(0);notice.hidden=true;notice.textContent='';
     buildInfo.hidden=checkpoint.hidden=editName.hidden=false;
     issues.hidden=true;el('run').hidden=false;
     experiments.hidden=true;experiments.open=false;lab.replaceChildren();
     views.hidden=results.hidden=details.hidden=true;review.replaceChildren();delivery?.clear();
     if(el('run'))el('run').textContent=t('开始生成','Start build');
   }
   function textureReview(summary){
     const a=summary.appearance?.textures;
     if(!a?.issueCount&&!a?.fallbackParts&&!a?.detailFallbackParts)return;
     add(review,'strong','oa-motion-warning',icon('triangle-alert')+' '+t('请检查贴图','Check textures'));
     hint(review,t('使用底色的分件','Parts using fallback colour')+' × '+a.fallbackParts+' · '+
       t('缺失细节的车标','Emblems missing detail')+' × '+a.detailFallbackParts);
     const slots={base:t('主色','Base colour'),normal:t('法线','Normal'),mr:t('金属与粗糙度','Metallic / roughness'),mask:t('遮罩','Mask')};
     const reasons={
       'missing-uv':t('缺少 UV','Missing UVs'),'incompatible-uv':t('UV 不一致','UVs do not match'),
       'no-artwork':t('图案不可用','Artwork unavailable'),missing:t('找不到图片','Image missing'),
       'image-limit':t('图片数量超限','Too many images'),'size-limit':t('单边超过 4096 像素','Over 4096 pixels per side'),
       'byte-limit':t('文件大小超限','File size limit'),'work-limit':t('总像素超限','Total pixel limit'),
       format:t('格式不支持','Unsupported format'),codec:t('缺少解码器','Codec unavailable'),decode:t('解码失败','Decode failed')
     };
     const parts=new Map([...get().model.parts,...summary.assignments].map(p=>[p.id,p.name]));
     const textureNotes=more(review,t('查看受影响的贴图','Affected textures'));
     const list=add(textureNotes,'ul','os-note-list');
     for(const item of a.issues){
       const {id,slot,imageIndex,reason}=item;
       add(list,'li','',esc([parts.get(id)||id,slots[slot]+' #'+imageIndex,reasons[reason]||reason].join(' · ')));
     }
     if(a.issueCount>a.issues.length)hint(textureNotes,t('另有未列出的问题','Additional issues')+' × '+(a.issueCount-a.issues.length));
     hint(textureNotes,t('贴图单独存放时，请从包含 GLB 和贴图的文件夹导入。再确认分件使用的 UV 通道。','For external images, import the folder containing both the GLB and its textures. Check the UV channels used by each part.'));
   }
   function ready(result,warnings){
     step(2);
     delivery.ready(result);views.hidden=results.hidden=details.hidden=issues.hidden=false;details.open=false;
     checkpoint.hidden=editName.hidden=edgeReview.hidden=buildInfo.hidden=true;
     el('run').hidden=false;
     const chooser=el('cabin-choices');
     if(chooser)chooser.open=false;
     if(el('part').value&&el('view').value==='source')ctx.selectPart('','');
     const status=materialStep.querySelector('.os-material-note');
     if(status)status.hidden=true;
     output.append(materialStep,el('run'),issues);
     V.ui.cabinReview(reportView,result.summary);
     el('run').textContent=t('重新生成','Rebuild');
     const missing=result.summary.motion?.missing;
     if(missing?.length){
       const names={door_dside_f:t('驾驶侧前门','Driver door'),door_pside_f:t('乘客侧前门','Passenger door'),
         door_dside_r:t('驾驶侧后门','Driver-side rear door'),door_pside_r:t('乘客侧后门','Passenger-side rear door'),steeringwheel:t('方向盘','Steering wheel')};
       review.innerHTML='<strong class="oa-motion-warning">'+icon('triangle-alert')+' '+
         esc(missing.map(k=>names[k]||k).join(t('、',', ')))+t('不会随关节运动',' will not move')+'</strong>';
       hint(review,t('门轴只控制方向。请在「分件」把门板或方向盘绑定到对应部位，再生成一次。','A hinge only sets the direction. Assign the panel or wheel in Parts, then rebuild.'));
       action(review,t('检查分件绑定','Check assignments'),()=>go('parts'),'os-action','boxes');
     }else review.innerHTML='<strong>'+icon('circle-check')+' '+t('三档模型已检查','All detail levels checked')+'</strong>';
     const edges=ctx.edgeControl?.report(result.summary);
     if(edges?.labels.length){
       const note=more(review,edges.title);
       const list=add(note,'ul','os-note-list');
       for(const name of edges.labels)add(list,'li','',esc(name));
     }else if(edges)hint(review,edges.title);
     textureReview(result.summary);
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
     if(!from.length||locked()||identity.starting)return;
     if(draftCount){toast(t('请先应用或撤销内饰修改。','Apply or discard cabin changes first.'));return}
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
     if(locked()||identity.starting)return;
     if(draftCount){go('finish');toast(t('请先应用或撤销内饰修改。','Apply or discard cabin changes first.'));return}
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
     rail.inert=main.inert=value||identity.starting;
     progress.hidden=!value;
     if(value){
       if(current==='finish'&&!get().result&&!pendingReview)resumeAfterEdit=applying;
       progress.textContent=current==='finish'?t('正在处理成品…','Preparing build…'):t('正在整理…','Organising…');
     }else if(current==='finish'&&!get().result&&el('report').textContent){
       if(pendingReview){
         queueMicrotask(()=>{if(pendingReview)el('material-next')?.focus({preventScroll:true})});
       }else{
         notice.textContent=el('report').textContent;notice.hidden=false;config.scrollTop=0;
       }
     }
   }
   const observer=new MutationObserver(()=>{if(!progress.hidden&&el('report').childElementCount===0&&el('report').textContent)progress.textContent=el('report').textContent});
   observer.observe(el('report'),{childList:true});
   clearOutput();
   return {go,view,cockpitChanged,look,picked,partHover,posePartDoor,busy,record,ready,clearOutput,restored,handleSubmit,reviewMaterials,dispose(){disposed=true;pendingReview?.(false);bench?.dispose();look.dispose();direct?.dispose();delivery?.dispose();observer.disconnect();document.removeEventListener('keydown',keys)}};
 };
})();
