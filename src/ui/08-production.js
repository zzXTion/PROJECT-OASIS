(() => {
 'use strict';
 const V=globalThis.VW,{esc,btn,oz}=V.ui;
 const densityLabels={head:'近光',high:'远光',day:'日行灯',brake:'两侧刹车灯',center:'中央刹车灯',tail:'尾灯',indicator:'转向灯',reverse:'倒车灯',plate:'牌照灯'};
 function slider(key,label,value,min,max){
   return '<label class="g-density">'+label+'<input type="range" min="'+min+'" max="'+max+'" value="'+value+'" id="g-range-'+key+'"><output>'+value+'%</output></label>';
 }
 function density({p,s}){
   const d=p.build.lampDensity||{},defaults=V.compiler.lamps.defaults;
   const stock=d.mode==='stock';
   return '<details id="g-density" '+(s.densityOpen?'open':'')+'><summary>灯点密度 · '+(stock?'原车数量':'按灯面适配')+'</summary>'+
     '<label class="g-check"><input id="g-original-points" type="checkbox" '+(stock?'checked':'')+'>保留原车灯点数量</label>'+
     '<p class="g-small">只调整已连接的灯面。百分比越高，灯点越密。亮度和光晕请进游戏检查。</p>'+
     (stock?'':Object.entries(densityLabels).map(([key,label])=>slider(key,label,d[key]??defaults[key],10,150)).join('')+
       '<button class="button g-link" type="button" id="g-density-reset">恢复推荐密度</button>')+'</details>';
 }
 function motion({s,p,rig,ids,frame}){
   if(!rig)return '';
   if(/Door$/.test(s.attach)){
     const special=V.doorLayouts.includes(p.route==='addon'?p.donor:p.id);
     return '<details><summary>人物动作 · '+(special?'原生特殊门':'沿用底车')+'</summary>'+
       '<p class="g-small">可直接设置门轴和开合方向。人物伸手、上下车姿势与开门时序仍由参考车动画控制。切换参考车会同时更换座位和操控。</p>'+
       btn('walk:specialDoors','查看特殊门底车','car','g-option g-fill')+'</details>';
   }
   if(s.attach!=='wing'||!ids.length||!frame)return '';
   const b=p.build,H=V.compiler.hinges;
   let range='';
   try{
     const blade=b.hinges?.wing?H.resolve(rig,frame,'wing',b.hinges.wing):null;
     H.socket(rig,'wingDrive');
     if(blade){
       const test=V.compiler.wingControl.drive(rig,blade,50);
       range=slider('lever','支点摆幅',b.wingLever??100,25,100)+
         '<p class="g-small">驱动轴到翼面轴约 '+Math.round(test.before*10*(b.wingLever??100))+' 毫米。数值越小，刹车转动时支点扫过的距离越短。角度和直线升降仍由游戏控制。</p>';
     }else range='<p class="g-small">先把翼面转轴设在支架接触处，再调整刹车时的支点摆幅。</p>';
   }catch{}
   return '<label class="g-check"><input type="checkbox" id="g-wing-fixed" '+(b.wingFixed?'checked':'')+'>固定尾翼到车身</label>'+
     (b.wingFixed?'<p class="g-small">翼面不参与主动升降，取消固定可恢复转轴和摆幅设置。</p>':range);
 }
 function lampCoverage({p,rig,scan}){
   const index=V.compiler.lampIndex,plan=scan.production;
   if(!rig||!index||!plan)return '';
   const slots=index.cars[p.route==='addon'?p.donor:p.id]?.[3];
   if(!slots)return '';
   const bound=new Set();
   for(const part of scan.visible){
     const e=plan.edits[part.id];
     if(!e?.member||e.hidden||e.noPlate||e.attach!==undefined||V.members.role(part,e)!=='车灯')continue;
     const name=V.members.socket(e.member,rig.bones)?.name;
     if(name)bound.add(name);
   }
   const names=slots.map(([i])=>index.names[i]),labels=Object.entries(V.members.groups.lights);
   const unused=names.filter(name=>!bound.has(name));
   if(unused.length===names.length)return '<p class="g-note caution">尚未接入发光面，原车灯点会保留。请先选中灯面并指定灯组。</p>';
   if(!unused.length)return '';
   const text=unused.map(k=>labels.find(([,name])=>name===k)?.[0]||k).join('、');
   return '<p class="g-note caution">'+(p.build.lampCleanup===false?'将保留原车点位':'将清除未连接的可编辑灯组')+' · '+esc(text)+'</p>';
 }
 function settings(ctx){
   const {p,step,rig,c}=ctx;
   const toggle=(key,label)=>'<label class="g-check pf-choice"><input type="checkbox" id="g-'+key+'" '+(p.build[key]?'checked':'')+'>'+esc(label)+'</label>';
   const note=s=>'<p class="g-small">'+esc(s)+'</p>';
   if(step==='damage'){
     const split=V.windows?.detect(c.model,p.build.front).splits.some(id=>ctx.scan.by.has(id));
     return toggle('deformation','继承车壳形变与匹配的破窗记录')+
       V.glassUI.splitNotice(ctx)+
       (split?note('识别到独立小窗。底车有左右升降节点时，制作会分离窗片和固定玻璃。可展开后手动调整。')+
       btn('walk:splitWindows','展开独立窗片','layers','g-option g-fill'):'')+
       btn('walk:proof','检查升降窗与车损','box','g-option g-fill');
   }
   if(step==='seat')return toggle('cabinMaterials','制作内饰材质与贴图')+
     (p.build.cabinMaterials?note('用左侧「选件」点选座椅、仪表台或门内衬，可指定皮革、金属等材质。'):'');
   if(step==='plate'){
     if(p.build.plates?.[ctx.s.group==='后牌'?'rear':'front']?.model)return '';
     const n=ctx.scan.production?.omitted.length||0;
     return toggle('plateCleanup','清理源车牌并定位游戏车牌'+(n?' · '+n+' 件':''))+
       (n?note(p.build.plateCleanup?'源底板用作定位参考。制作时清除遮挡件并检查牌框间距，请在成品中核对。':'关闭后，源模型中的透明占位层也会生成实体。'):'');
   }
   if(step==='lights'){
     const supported=V.compiler.lamps?.supports(p.route==='addon'?p.donor:p.id)&&
       (p.route==='addon'||c.inputs?.donors?.id!==p.id);
     const plan=ctx.scan.production;
     const joint=V.compiler.headlights?.mechanism(rig);
     const mounting=joint?.housings.length?
       '<label class="g-check pf-choice"><input type="checkbox" id="g-fixedHeadlights" '+
       ((p.build.fixedHeadlights??joint.pivot)?'checked':'')+'>固定前灯，取消参考车翻盖</label>'+
       note('保留灯光开关和灯点。模型需要翻灯时请取消勾选。'):'';
     return mounting+(supported?toggle('lampPoints','沿发光面重建灯点'):note('当前底车或文件来源仅支持部件跟随。'))+
       (supported&&p.build.lampPoints?
         '<label class="g-check pf-choice"><input type="checkbox" id="g-lampCleanup" '+(p.build.lampCleanup!==false?'checked':'')+'>清除未接入的原车外灯点位</label>'+
         note(p.build.lampCleanup!==false?'至少接入一组新灯后生效。请把刹车灯、倒车灯和转向灯分别指定到发光面。':'保留原车外灯点位，可能与新灯重叠。')+
         lampCoverage(ctx)+density(ctx):note('未重建灯点，原车光点可能偏移。'))+
       (V.beamUI?.panel(ctx)||'')+
       toggle('lampSides','按车身实际位置校对左右')+
       toggle('lampSuggestions','补齐未指定的发光面')+
       (supported&&p.build.lampPoints&&plan?.centerCount?
         (plan.paired?(plan.centerCount===plan.crossing?'':p.build.lampDensity?.mode==='stock'?
           note('切换到按灯面适配后可借用左右刹车灯。'):toggle('lampCenterSplit','中央灯面按位置接入左右刹车灯'))+
           (plan.crossing?note('跨中线的整片灯面请先拆成左右两件。'):''):
           note('底车没有中央或成对的刹车灯槽。请换参考车，或手动指定现有灯组。')):'')+
       (plan?.unavailable?.length?note('底车缺少灯组 · '+[...new Set(plan.unavailable.map(a=>a.to))].join('、')):'')+
       (plan?.corrected.length?note('成品会校正 '+plan.corrected.length+' 件左右交叉的灯具，关闭校对可保留原分组。'):'')+
       (plan?.inferred.length?note('其中 '+plan.inferred.length+' 件根据形状推断，请核对日行灯、远光与近光。'):'')+
       (plan?.suggested.length?'<details><summary>建议补齐 '+plan.suggested.length+' 件灯面</summary>'+
         plan.suggested.map(x=>note(x.to+' · '+ctx.scan.by.get(x.id)?.name+' / '+ctx.scan.by.get(x.id)?.material)).join('')+'</details>':'');
   }
   return '';
 }
 function parts(ctx){
   const {ids,scan,p}=ctx;
   if(!ids.length)return '';
   const items=ids.map(id=>scan.by.get(id));
   if(items.some(x=>!x))return '';
   function field(id,label,key,pairs){
     const value=id=>p.edits[id]?.[key];
     const first=value(ids[0]);
     const same=ids.every(id=>value(id)===first);
     return '<label class="g-select">'+esc(label)+'<select id="g-'+id+'">'+
       (!same?'<option selected disabled>多种设置</option>':'')+
       pairs.map(([k,v])=>oz(k,v).replace('<option ',same&&k===String(first??'auto')?'<option selected ':'<option ')).join('')+
       '</select></label>';
   }
   let html='';
   if(V.cabin&&items.every(x=>V.cabin.eligible(x,p.edits[x.id]||{}))){
     const choices=Object.entries(V.cabin.finishes).map(([k,v])=>[k,v.label]);
     if(!choices.some(x=>x[0]==='auto'))choices.unshift(['auto','按源材质']);
     html+=field('finish','内饰材质','cabinFinish',choices);
   }
   if(items.every(x=>scan.role(x)==='玻璃')){
     html+=V.glassUI.panel(ctx);
   }
   if(items.every(x=>['车身','车门','前盖','后盖','其他'].includes(scan.role(x)))){
     const canOptIn=items.some(x=>scan.role(x)==='其他'||p.edits[x.id]?.damage===true)||!p.build.deformation;
     html+=field('damage','碰撞后的外壳','damage',[['auto',p.build.deformation?'按底车匹配':'沿用整车设置 · 形变已关闭'],
       ...(canOptIn?[['true','开启并尝试接入形变']]:[]),['false','保持刚性']]);
   }
   return html;
 }
 function wire(ctx,listen,change){
   const {ids,s}=ctx;
   listen('#g-density',el=>{s.densityOpen=el.open},'ontoggle');
   const densityChange=fn=>{s.densityOpen=true;change(q=>fn(q.build))};
   listen('#g-original-points',el=>densityChange(b=>{(b.lampDensity??={}).mode=el.checked?'stock':'adaptive'}));
   listen('#g-density-reset',()=>densityChange(b=>b.lampDensity={mode:'adaptive'}),'onclick');
   for(const k of [...Object.keys(densityLabels),'lever']){
     const id='#g-range-'+k;
     listen(id,el=>{el.nextElementSibling.textContent=el.value+'%'},'oninput');
     listen(id,el=>{
       if(k==='lever')return change(q=>{q.build.wingLever=el.valueAsNumber});
       densityChange(b=>{
         const d=b.lampDensity??={mode:'adaptive'};d[k]=el.valueAsNumber;
         if(k==='brake'){delete d.brakeLeft;delete d.brakeRight}
       });
     });
   }
   listen('#g-wing-fixed',el=>{s.sweep=0;change(q=>{q.build.wingFixed=el.checked})});
   V.beamUI?.wire(ctx,listen,change);
   for(const key of ['plateCleanup','lampSides','lampSuggestions','lampPoints','lampCleanup','lampCenterSplit','cabinMaterials','deformation']){
     listen('#g-'+key,el=>change(q=>q.build[key]=el.checked));
   }
   for(const [id,key,step] of [['damage','damage','damage'],['finish','cabinFinish','seat']]){
     listen('#g-'+id,el=>change(q=>{
       for(const part of ids){
         const edit=q.edits[part]??={};
         if(el.value==='auto')delete edit[key];
         else edit[key]=key==='damage'?el.value==='true':el.value;
         if(key==='damage'&&edit.damage)q.build.deformation=true;
         if(key==='cabinFinish')q.build.cabinMaterials=true;
       }
     },step));
   }
 }
 V.productionUI={parts,settings,wire,motion};
})();
