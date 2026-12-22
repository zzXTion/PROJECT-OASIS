// Commands from MCP and the user's chat provider are JSON values, never
// method names, paths, selectors or scripts. They use the same project store,
// assignment helpers, geometric partitions and physics checks as the guide.
(()=>{
 'use strict';
 const V=globalThis.VW,C=V.compiler,M=V.model,D=V.guideData,G=V.guideFit;
 const own=(o,k)=>Object.hasOwn(o,k);
 const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
 const need=(x,why='编辑指令无效')=>{if(!x)throw Error(why)};
 const keys=(obj,list)=>need(object(obj)&&Object.keys(obj).length&&Object.keys(obj).every(k=>list.includes(k)));
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const vec=(v,n=3)=>Array.isArray(v)&&v.length===n&&Array.from(v).every(Number.isFinite);
 const bool=v=>typeof v==='boolean';
 const text=v=>typeof v==='string';
 const mm=v=>{need(vec(v)&&v.every(Number.isInteger));return v.map(x=>x/1000)};
 const xyz=[0,0,0];
 function check(value,depth=0){
   need(depth<=9);
   if(value===null||bool(value)||Number.isFinite(value))return;
   if(text(value))return need(value.length<=240);
   if(Array.isArray(value)){
     need(value.length<=40000);
     for(const item of value)check(item,depth+1);
     return;
   }
   need(object(value));
   for(const [k,x] of Object.entries(value)){
     need(k.length<=85&&!(k in Object.prototype)&&k!=='prototype');
     check(x,depth+1);
   }
 }
 const fields={
   fit:'front bodyOffset includeWheels track exhaust exhaustAngles',
   seat:'seatAnchors seatMode cabinMaterials steeringPivot',
   lights:'lampDensity lampPoints lampCleanup autoBeams lampSides lampCenterSplit lampSuggestions beamAim beamOrigins fixedHeadlights',
   paint:'liveryProjection livery',badge:'badgeArtwork',motion:'hinges wingLever wingFixed entryOffset',
   damage:'deformation',plate:'plates plateCleanup rearPlateLift',drive:'independentHandling'
 };
 const stepFor=k=>Object.keys(fields).find(step=>fields[step].split(' ').includes(k));
 const pieceKeys='role member attach color paintable hidden offset cabinFinish mirrorLens damage noPlate tilt glassBinding windowMode'.split(' ');
 const coatKeys='pattern x y scale angle color fill warps'.split(' ');
 const ops={
   track:'frontMm rearMm',alignTrack:'axle',seat:'side offsetMm mode action',donor:'id',
   parts:'ids patch',glass:'ids target mode',plate:'side off offsetMm sourcePoint',hinge:'key a b mirror reverse seam reset',
   group:'ids label target',ungroup:'id',split:'id',cut:'id faces face mode label target mirror contour from',
   livery:'patch',sound:'id volume',tuning:'patch',exhaust:'name point angles mirror',build:'patch',
   uv:'file draw channel du dv',asset:'kind id start seconds volume'
 };
 function describe(){
   return {
     units:'Use absolute settings. Mm = integer millimetres relative to donor [right,forward,up]. All other XYZ use source GLB coordinates unless specified.',
     examples:[
       {type:'track',frontMm:10,rearMm:-10},{type:'alignTrack',axle:'both'},{type:'seat',side:'driver',offsetMm:[0,0,-40],mode:'linked'},
       {type:'parts',ids:['n1p0'],patch:{attach:'leftDoor'}},{type:'glass',ids:['n2p0'],target:'left',mode:'moving'},
       {type:'plate',side:'rear',off:true},{type:'hinge',key:'leftDoor',seam:'roof',mirror:true},
       {type:'group',ids:['n1p0','n2p0'],target:'leftDoor',label:'Door'},{type:'ungroup',id:'n1p0'},
       {type:'split',id:'n1p0'},{type:'cut',id:'n1p0',face:0,mode:'island',label:'Panel',target:'keep'},
       {type:'exhaust',name:'exhaust',point:[0,0,-1],angles:[0,0]},
       {type:'build',patch:{beamAim:{yaw:0,pitch:-2}}},{type:'livery',patch:{pattern:'stripe',color:'#3366ff'}},
       {type:'sound',id:'emerus'},{type:'tuning',patch:{fMass:1620}},{type:'donor',id:'thrax'},
       {type:'asset',kind:'badge',id:'n3p0'},{type:'asset',kind:'livery'},{type:'asset',kind:'sound',start:0,seconds:4,volume:80},
       {type:'uv',file:'example_hi.zft',draw:0,channel:14,du:0.01,dv:0}
     ],
     build:'Partial merge, null resets optional settings. Change front or donor separately, this clears donor-specific calibration. entryOffset is a manual marker in mm only. Track/seatAnchors are vehicle metres. Prefer the named commands.',
     fields,parts:{patch:pieceKeys,roles:M.roles,attach:Object.keys(G.follow),member:V.members.groups,
       detach:'member empty string detaches, null resets auto. Use member key or matching socket name. Changing role clears old assignments. hidden=true removes from output.',
       cabinFinish:Object.keys(V.cabin.finishes)},
     constraints:{
       track:'±300 per axle overall (each wheel moves half). alignTrack axle front/rear/both. Seat driver/passenger ±[220,350,250], mode linked or animation (add-on, shared by both). wheel moves a bound steering wheel ±350.',
       seat:'Use action instead of offsetMm for a cabin measurement: fit (allow headroom), follow (driver to grip), center (wheel pivot), grip (wheel to driver).',
       build:'front +Z/-Z/+X/-X. lampDensity mode adaptive/stock with head high day tail brake center indicator reverse plate percentages 10..150. beamAim pitch/yaw ±20°, beamOrigins l/r. wingLever 25..100. exhaust angles [yaw,pitch] degrees. plates.front/rear.position absolute vehicle metres.',
       glass:'front/rear/body/auto or left/right with optional moving/fixed mode. Use target split without ids to partition mixed panes, then re-read ids. plate side front/rear with off, offsetMm or sourcePoint to snap.',
       exhaust:'Use exact exhaust socket name. point=null restores it. mirror=true also writes the opposite outlet on a two-emitter rig.',
       hinge:'key leftDoor/rightDoor/frontLid/rearLid/wing/steering. Provide a,b vectors or door seam side/roof. Optional reverse and mirror on doors. reset=true restores stock.',
       group:'target is keep, omit, moving, paint, an attach or member. split separates disconnected pieces. cut by faces:[indices] or face and mode face/island/joined/smooth. mirror:true selects opposite side. Re-read IDs after cuts.',
       contour:'Alternative cut: id, from (+X/-X/+Y/-Y/+Z/-Z), contour (3..32 raw source XYZ points). Cuts visible surface of that part alone from this direction. Points include depth. Do not combine with face selection or mirror.',
       livery:'stripe, sides, native, or image already imported by the user. '+coatKeys.join(', '),
       sound:'id=null restores default. volume 1..100 only for a user-imported recording. UV requires current native file and a supported draw/channel.',
       asset:'Asks the user to pick a local file. Never supply a path, URL or bytes. Badge: PNG/JPEG on one visible, unsplit badge with UVs (id or current selection). Livery: PNG/JPEG/WebP. Sound: optional start in seconds, seconds 1..12, volume 1..100. The file is processed in the editor.',
       tuning:'Phoenix add-on only, enables independent handling.',ranges:V.api.get('tuning','phoenix').fields.map(f=>[f.id,f.min,f.max]),
       donor:'Add-ons only. Rebuild, read back and verify in game. User controls file import, installation and test confirmations.'
     }
   };
 }
 function merge(target,delta){
   for(const [k,v] of Object.entries(delta)){
     if(v===null)delete target[k];
     else if(object(v)){
       need(Object.keys(v).length);
       const next=target[k]??={};
       need(object(next));
       merge(next,v);
       if(!Object.keys(next).length)delete target[k];
     }else target[k]=v;
   }
 }
 function maxShift(model,to){
   const limit=Math.max(...[0,1,2].map(i=>model.bounds[i+3]-model.bounds[i]))*.38;
   need(vec(to)&&Math.hypot(...to)<=limit&&to.every(x=>Math.abs(x)<=20),'移得太远了。请先换个角度，或复位后再拖动。');
 }
 function memberName(key){
   need(text(key));
   for(const group of Object.values(V.members.groups)){
     const pair=Object.entries(group).find(([label,socket])=>label===key||socket===key);
     if(pair)return pair[0];
   }
   return key;
 }
 function parts(x,patch){
   const {p,q,model,ids,rig,by}=x;
   keys(patch,pieceKeys);
   if(patch.tilt!=null)keys(patch.tilt,['degrees','axis','pivot']);
   if(patch.offset!=null)maxShift(model,patch.offset);
   if(patch.color!=null)need(text(patch.color));
   if(patch.hidden!=null)need(bool(patch.hidden));
   if(own(patch,'hidden')&&!patch.hidden)need(!patch.noPlate);
   if(patch.member)need(patch.attach==null);
   need(!(patch.glassBinding!=null&&(patch.member!=null||patch.attach!=null)));
   if(patch.role!=null)need(M.roles.includes(patch.role));
   if(patch.attach!=null){
     need(text(patch.attach)&&own(G.follow,patch.attach));
     if(rig)need(C.attachmentInfo(rig,patch.attach).supported,'参考车缺少该活动位置。');
   }
   if(patch.member)need(V.members.stepOf(memberName(patch.member)));
   if(patch.glassBinding!=null)need(text(patch.glassBinding)&&own(V.glass.socket,patch.glassBinding));
   if(patch.glassBinding!=null||patch.windowMode!=null){
     const mixed=new Set(V.glass.mixed(model,q));
     need(!ids.some(id=>mixed.has(id)),'请先拆开混合玻璃。');
   }
   D.changedParts(q,model.parts,ids);
   for(const id of ids){
     const part=by.get(id);
     if(!q.build.includeWheels&&G.wheel(part,p)&&!own(patch,'role'))
       throw Error('车轮正在用于定位。请在车轮步骤选择源轮组，或移除选中的轮胎。');
     let e=q.edits[id]??={};
     if(own(patch,'role')&&patch.role!==e.role){
       for(const k of ['paintable','attach','member','detachedFrom','noPlate','tilt','mirrorLens','windowMode','glassBinding','cabinFinish','damage'])delete e[k];
       if(patch.role===null)delete e.role;else e.role=patch.role;
     }
     if(own(patch,'member')){
       const previous=V.members.stepOf(e.member);
       if(patch.member===null){
         for(const k of ['member','detachedFrom','noPlate','tilt'])delete e[k];
       }else{
         const key=memberName(patch.member);
         if(rig&&key)need(V.members.socket(key,rig.bones),'参考车缺少对应绑定位置。');
         if(key)delete e.attach;
         V.members.assign(q,id,key);
         if(key===''){
           const group=previous||Object.keys(V.members.groups).find(k=>Object.values(x.scan.groups[k]).some(group=>group.includes(id)));
           if(group)e.detachedFrom=group;
         }else x.group=key;
       }
     }
     if(own(patch,'glassBinding')){
       V.glass.assign(q,id,patch.glassBinding??'auto');
       e=q.edits[id]??={};
     }
     if(patch.attach!=null){
       delete e.windowMode;delete e.glassBinding;
       if(patch.attach==='wing')delete q.build.wingFixed;
     }
     for(const [k,v] of Object.entries(patch)){
       if(['member','role','glassBinding'].includes(k))continue;
       if(v===null)delete e[k];else e[k]=v;
     }
     if(e.mirrorLens) e.paintable=false;
     const role=V.members.role(part,e);
     if(patch.mirrorLens!=null)need(role==='后视镜'&&!(patch.mirrorLens&&patch.paintable));
     if(patch.damage!=null){
       need(['车身','车门','前盖','后盖','其他'].includes(role));
       if(patch.damage)q.build.deformation=true;
     }
     if(patch.cabinFinish!=null){
       need(V.cabin.eligible(part,e));
       if(patch.cabinFinish==='auto')delete e.cabinFinish;
       q.build.cabinMaterials=true;
     }
     if(e.paintable)need(M.paintRoles.includes(role),'选区包含玻璃、内饰或其他非漆面。请先移除这些区域。');
     if(e.glassBinding||e.windowMode){
       need(role==='玻璃');
       if(e.glassBinding)need(V.glass.supports(rig,e.glassBinding,e.windowMode),'参考车缺少当前绑定，请选择其他归属。');
     }
     if(e.cabinFinish!=null)need(text(e.cabinFinish)&&own(V.cabin.finishes,e.cabinFinish));
     if(!Object.keys(e).length)delete q.edits[id];
   }
   if(own(patch,'hidden'))V.members.setOmitted(q,ids,patch.hidden===true);
   D.changedParts(q,model.parts,ids);
   x.step=own(patch,'glassBinding')||own(patch,'windowMode')||own(patch,'damage')||own(patch,'mirrorLens')?'damage':
     own(patch,'cabinFinish')?'seat':own(patch,'attach')?'motion':V.members.stepOf(x.group)||
     (own(patch,'paintable')||own(patch,'color')?'paint':patch.role==='车标'?'badge':'fit');
   x.parts=true;
 }
 function group(x,key,label){
   const {q,model,ids,rig}=x;
   key=memberName(key??'keep');
   need(label===undefined||text(label)&&label.trim()&&label.length<=40&&!/[\x00-\x1f<>]/.test(label));
   D.changedParts(q,model.parts,ids);
   M.assembly.assign(q,model,ids,key,label?.trim()||key,rig);
   D.changedParts(q,model.parts,ids);
   x.step=V.members.stepOf(key)||(own(G.follow,key)?'motion':key==='moving'?'damage':key==='paint'?'paint':'fit');
   x.parts=true;
 }
 function split(x,id){
   const {q,model,by}=x;
   need(by.has(id)&&!by.get(id).sourceId&&/^n\d+p\d+$/.test(id),'这块表面已经是独立的连通区域。');
   need(!q.sets?.some(g=>g.ids.includes(id))&&!q.cuts?.some(row=>row.id===id),'请用左侧「拆组」继续拆分已有组合。');
   (q.splits??=[]).push(id);
   x.model=V.members.expand(q,model);
   x.ids=x.model.parts.filter(part=>part.sourceId===id).map(a=>a.id);
   need(x.ids.length>1,'这个零件的三角面相连，无法分成独立区域。没有切开表面。');
   need(x.model.parts.length<=1024,'拆分后会超出游戏编译分件上限，已保留原件。');
   if(q.edits[id])for(const child of x.ids)q.edits[child]=structuredClone(q.edits[id]);
   delete q.edits[id];
   D.changedParts(q,x.model.parts,x.ids);
   x.parts=true;
 }
 // The same depth-aware contour clipper as the editor. Express the path in
 // source space so a moving camera or resized window cannot move an AI cut.
 function contour(part,from,points){
   need(text(from)&&/^[+-][XYZ]$/.test(from)&&Array.isArray(points)&&points.length>=3&&points.length<=32);
   const a='XYZ'.indexOf(from[1]),u=(a+1)%3,v=(a+2)%3,sign=from[0]==='+'?1:-1;
   const b=part.bounds,center=[0,1,2].map(i=>(b[i]+b[i+3])/2);
   const extent=Math.max(...[0,1,2].map(i=>b[i+3]-b[i]));
   need(extent>0&&points.every(p=>vec(p)&&p.every((n,i)=>Math.abs(n-center[i])<=extent)));
   const plane=1024;
   function project(input,output,i){
     const z=3-sign*(input[i+a]-center[a])/extent;
     output[i]=plane*(.5+2*(input[i+u]-center[u])/(extent*z));
     output[i+1]=plane*(.5+2*(input[i+v]-center[v])/(extent*z));
     output[i+2]=z;
     return output;
   }
   const screen=new Float64Array(part.positions.length);
   for(let i=0;i<screen.length;i+=3)project(part.positions,screen,i);
   return M.contour.raster([{part,screen}],plane,plane).cut(points.map(p=>project(p,[],0).slice(0,2)));
 }
 function cut(x,op){
   const {model,q,by}=x;
   need(by.has(op.id));
   const index=M.regions.index(model);
   let selection,edges;
   if(own(op,'contour')||own(op,'from')){
     need(!['face','faces','mode','mirror'].some(k=>own(op,k)));
     ({selection,edges}=contour(by.get(op.id),op.from,op.contour));
   }else if(own(op,'faces')){
     need(!own(op,'face')&&!own(op,'mode')&&Array.isArray(op.faces)&&op.faces.length);
     selection={[op.id]:op.faces};
   }else{
     const mode=op.mode??'face';
     need(['face','island','smooth','joined'].includes(mode));
     selection=index.pick(op.id,op.face,mode);
   }
   need(op.mirror===undefined||bool(op.mirror));
   if(op.mirror)selection=index.mirror(selection,q.build.front);
   const result=M.cuts.divide(q,model,selection,edges);
   x.model=result.model;x.ids=result.ids;
   group(x,op.target,op.label);
 }

 function coating(q,patch){
   keys(patch,coatKeys);
   if(own(patch,'color'))need(text(patch.color));
   const layer=q.build.livery;
   if(!layer||patch.pattern&&patch.pattern!==layer.pattern){
     q.build.livery={...C.coating.defaults(patch.pattern||'stripe'),color:layer?.color||'#ffffff'};
     if(layer?.image)q.build.livery.image=layer.image;
   }
   merge(q.build.livery,patch);
   q.build.liveryProjection=true;
 }
 async function axis(x,op){
   const {p,q,c,model,rig,frame,scan}=x,b=q.build,k=op.key,H=C.hinges;
   need(text(k)&&own(H.labels,k));
   x.step='motion';x.group=k;
   const door=k==='leftDoor'||k==='rightDoor';
   if(op.reset===true){
     keys(op,['type','key','reset']);
     if(k==='wing')delete b.wingLever;
     merge(b,{hinges:{[k]:null}});
     return;
   }
   const groups=scan.groups.motion,ids=groups[k];
   need(rig&&frame&&ids?.length,'请先绑定分件并读取参考车。');
   need(!own(op,'reset')&&(!own(op,'mirror')||door&&bool(op.mirror))&&(!own(op,'reverse')||door&&bool(op.reverse)));
   let {a,b:end}=op;
   const saved=p.build.hinges?.[k];
   if(own(op,'seam')){
     need(door&&['side','roof'].includes(op.seam)&&!own(op,'a')&&!own(op,'b'));
     const cloud=H.seam.doorCloud(ids.map(id=>scan.by.get(id)),p,frame,k);
     const line=H.seam.suggest(cloud,op.seam);
     a=G.sourcePoint(frame,line.a);end=G.sourcePoint(frame,line.b);
   }else if(!own(op,'a')&&!own(op,'b')&&saved){
     a=saved.a;end=saved.b;
   }
   need(vec(a)&&vec(end));
   const line={a,b:end};
   if(op.reverse??(door&&saved?.reverse&&!own(op,'a')&&!own(op,'seam')))line.reverse=true;
   const edits={[k]:line};
   if(op.mirror){
     const mate=M.assembly.opposite(k);
     need(groups[mate]?.length,'请先绑定分件并读取参考车。');
     edits[mate]=H.mirrorDoor(frame,model,b.bodyOffset,line);
   }
   // Same three-tier trial as the physical Apply button, never silently
   // shift the requested axis to squeeze it into another damage cell.
   const fit=await V.hingeUI.validate({p,rig,frame,s:{attach:k},c,ids,groups},edits);
   need(!fit,'转轴超出了原车的车损区域。请把轴移近原铰链，或恢复参考车转轴。');
   if(k==='steering')delete b.steeringPivot;
   Object.assign(b.hinges??={},edits);
   x.ids=Object.keys(edits).flatMap(name=>groups[name]);
 }
 function build(x,patch){
   const {p,q,model,rig,frame}=x,b=q.build;
   keys(patch,Object.values(fields).flatMap(v=>v.split(' ')));
   const names=Object.keys(patch);
   x.controls=names;
   x.step=stepFor(names[0]);
   if(own(patch,'hinges')){
     need(names.length===1&&object(patch.hinges)&&Object.keys(patch.hinges).length===1);
     const [key,line]=Object.entries(patch.hinges)[0];
     if(line!==null)keys(line,['a','b','reverse']);
     return axis(x,line===null?{key,reset:true}:{key,...line});
   }
   if(own(patch,'front'))need(names.length===1);
   if(own(patch,'bodyOffset')){
     need(names.length===1);
     const to=patch.bodyOffset;
     if(to!==null)maxShift(model,to);
     V.guideUI.moveBody(b,(to||xyz).map((v,i)=>v-(b.bodyOffset||xyz)[i]),to);
     return;
   }
   if(patch.livery!=null){
     need(names.length===1);
     return coating(q,patch.livery);
   }
   if(own(patch,'seatMode')&&patch.seatMode==='linked')patch.seatMode=null;
   if(patch.seatAnchors)x.occupant=Object.keys(patch.seatAnchors)[0];
   if(patch.plates?.rear?.position)delete b.rearPlateLift;
   if(patch.plates)x.group=own(patch.plates,'rear')?'后牌':'前牌';
   if(patch.steeringPivot)V.members.clearSteering(b);
   if(patch.fixedHeadlights===false){
     need(!patch.beamAim&&!patch.beamOrigins);
     delete b.beamAim;delete b.beamOrigins;
   }
   if(patch.beamAim)b.beamAim??={pitch:0,yaw:0};
   if(patch.lampDensity?.brake!=null&&b.lampDensity){
     delete b.lampDensity.brakeLeft;delete b.lampDensity.brakeRight;
   }
   if(patch.exhaust===null)delete b.exhaustAngles;
   if(own(patch,'exhaust')||own(patch,'exhaustAngles')){
     x.mount='exhaust';x.emitter=Object.keys(patch.exhaust||patch.exhaustAngles||{})[0];
   }
   if(own(patch,'track'))x.mount='track';
   if(own(patch,'wingFixed')||own(patch,'wingLever'))x.group='wing';
   if(own(patch,'steeringPivot')){x.group='方向盘';x.occupant='wheel'}
   merge(b,patch);
   if(own(patch,'exhaust')&&b.exhaustAngles){
     for(const k of Object.keys(b.exhaustAngles))if(!b.exhaust?.[k])delete b.exhaustAngles[k];
     if(!Object.keys(b.exhaustAngles).length)delete b.exhaustAngles;
   }
   for(const k of names)D.invalidate(q,stepFor(k));
   if(own(patch,'plates')){
     D.invalidate(q,'fit');
     for(const side of Object.keys(b.plates||{}))if(rig)need(C.plates.placement(rig,b,side),'参考车缺少对应绑定位置。');
   }
   if(own(patch,'wingLever')&&b.wingLever!=null){
     need(b.hinges?.wing&&!b.wingFixed,'先把翼面转轴设在支架接触处，再调整刹车时的支点摆幅。');
     if(rig&&frame)C.wingControl.drive(rig,C.hinges.resolve(rig,frame,'wing',b.hinges.wing),b.wingLever);
   }
   if(b.independentHandling)need(p.route==='addon'&&p.donor==='phoenix','仅支持 Phoenix 独立新增车型。');
   if(rig&&frame&&names.some(k=>k==='beamAim'||k==='beamOrigins'||k==='fixedHeadlights'))
     C.beams.plan(rig,b,frame,model,q.edits);
 }
 function seat(x,op){
   const {q,rig,frame,model}=x,side=op.side;
   need(['driver','passenger','wheel'].includes(side));
   need(own(op,'mode')||own(op,'offsetMm')||own(op,'action'));
   if(own(op,'mode')){
     need(side!=='wheel'&&['linked','animation'].includes(op.mode));
     if(op.mode==='animation')q.build.seatMode='animation';
     else delete q.build.seatMode;
   }
   x.step='seat';x.occupant=side;
   if(!own(op,'offsetMm')&&!own(op,'action'))return;
   const space=rig&&frame?C.cabinSpace.measure(model,x.p,rig,frame):null;
   if(side==='wheel')need(space,'请先绑定分件并读取参考车。');
   else if(space)need(space[side]?.supported,'参考车缺少独立乘员定位点。');
   let accepted=false;
   const ctx={...x,space,s:{occupant:side}},change=recipe=>{recipe(q);accepted=true};
   if(own(op,'action')){
     const actions={driver:['fit','follow'],passenger:['fit'],wheel:['grip','center']};
     need(space&&!own(op,'offsetMm')&&actions[side].includes(op.action));
     if(op.action==='fit'&&!space[side].drop)return;
     V.cabinUI.action(ctx,op.action,change);
   }else{
     const delta=mm(op.offsetMm);
     const limits=side==='wheel'?[.35,.35,.35]:C.seatAnchors.limits;
     need(delta.every((n,i)=>Math.abs(n)<=limits[i]),'偏移量超出范围，请检查输入的毫米数。');
     V.cabinUI.setPosition(ctx,change,delta);
   }
   need(accepted,'请先绑定方向盘分件，并使用支持移动转轴的参考车。');
 }
 function plate(x,op){
   const {rig,q,p,frame,scan}=x,k=op.side;
   need(['front','rear'].includes(k)&&Object.keys(op).length>2);
   need(!own(op,'off')||bool(op.off));
   const slot=C.plates.placement(rig,p.build,k);
   if(rig)need(slot,'参考车缺少对应绑定位置。');
   x.group=k==='front'?'前牌':'后牌';x.step='plate';
   if(own(op,'sourcePoint')){
     need(!own(op,'off')&&!own(op,'offsetMm')&&vec(op.sourcePoint)&&slot&&!slot.off&&frame);
     const s={group:x.group},production=V.translation.plan(x.model,p,rig);
     const ctx={...x,scan:{...scan,production},s,c:{draw(){}}};
     return V.plateUI.place(ctx,op.sourcePoint,recipe=>recipe(q));
   }
   const row={};
   if(own(op,'off'))row.off=op.off?true:null;
   if(own(op,'offsetMm')){
     need(slot&&op.off!==true&&(!slot.off||op.off===false));
     row.position=G.sum(slot.joint.world.slice(12,15),mm(op.offsetMm));
   }
   return build(x,{plates:{[k]:row}});
 }
 function uv(x,op){
   const {c,q}=x,a=c.active,{file,draw,channel,du,dv}=op;
   need(a&&file===a.file.name&&a.report.draws.some(d=>d.index===draw&&d.channels.includes(channel)));
   need([du,dv].every(n=>Number.isFinite(n)&&Math.abs(n)<=1),'请输入 -1 到 1 之间的偏移。');
   const rows=(q.uv[file]||[]).filter(e=>e.draw!==draw||e.channel!==channel);
   if(du||dv)rows.push({draw,channel,du,dv});
   if(rows.length)q.uv[file]=rows;else delete q.uv[file];
   const data=rows.length?V.native.adjustUV(a.original,rows):a.original;
   const ready=V.api.get('importer','zft').read(data,a.level);
   V.native.hingePreview?.(data,ready);
   x.step='paint';
   x.after=()=>{
     Object.assign(a,{data,...ready});
     c.channel=channel;
     c.selected=a.model.parts[a.report.draws.find(d=>d.index===draw).partIndex].id;
     c.viewer?.load(a.model,'native');c.viewer?.tires(a.tires);c.draw();
   };
 }
 // The file is selected by the human outside the JSON request. Only the
 // ordinary edit summary is returned to the caller, never file contents.
 async function asset(x,op,file){
   need(file instanceof Blob&&text(file.name)&&file.size>0,'请先选择要导入的文件。');
   const {p,q,scan,c}=x;
   if(op.kind==='badge'){
     keys(op,['type','kind','id']);
     const ctx=c.guide?.context;
     const id=own(op,'id')?op.id:ctx?.selected?.id||(ctx?.ids?.length===1?ctx.ids[0]:!c.active&&c.selected);
     const part=scan.by.get(id);
     need(part&&!p.edits[id]?.noPlate&&V.members.role(part,p.edits[id])==='车标','请先在车标步骤选中一个有贴图的零件。');
     x.step='badge';x.ids=[id];
     x.badge=await V.guideUI.badgeData(c,part,file);
     return;
   }
   if(op.kind==='livery'){
     keys(op,['type','kind']);
     const {data}=await C.coating.importImage(file);
     q.build.livery=V.coatingUI.imageLayer(data);
     q.build.liveryProjection=true;
     x.step='paint';x.controls=['livery'];
     return;
   }
   need(op.kind==='sound');
   keys(op,['type','kind','start','seconds','volume']);
   const {start=0,volume=p.sound?.volume||80}=op,loop=V.soundLoop;
   need(Number.isFinite(start)&&start>=0&&start<=179&&Number.isInteger(volume)&&volume>=1&&volume<=100);
   const samples=await loop.read(file),available=samples.length/loop.rate-start;
   const {seconds=Math.min(12,Math.floor(available*100+.000001)/100)}=op;
   need(Number.isFinite(seconds)&&seconds>=1&&seconds<=12&&seconds<=available+.000001,'请选择 1 到 12 秒的连续片段。');
   const pcm=V.engineSound.encode(loop.trim(samples,start,seconds));
   q.sound={kind:'custom',name:loop.sourceName(file),pcm,volume};
   x.step='drive';
 }
 function command(x,op,file){
   const {q,rig,frame,model,ids,by}=x,b=q.build;
   switch(op.type){
     case 'build':return build(x,op.patch);
     case 'seat':return seat(x,op);
     case 'plate':return plate(x,op);
     case 'parts':return parts(x,op.patch);
     case 'hinge':return axis(x,op);
     case 'uv':return uv(x,op);
     case 'asset':return asset(x,op,file);
     case 'donor':
       need(q.route==='addon'&&text(op.id)&&V.vise.supportsAddon(op.id),'请先选择可独立新增的参考车。');
       q.donor=op.id;return;
     case 'track':{
       const track={};
       for(const name of ['front','rear'])if(own(op,name+'Mm')){
         const n=op[name+'Mm'];
         need(Number.isInteger(n));
         track[name]=n?n/1000:null;
       }
       need(Object.keys(track).length);
       return build(x,{track});
     }
     case 'alignTrack':{
       need(['both','front','rear'].includes(op.axle)&&rig?.tireData&&frame&&!b.includeWheels,'未识别到两侧独立源胎，请手动调整轮距。');
       const F=C.trackFit,targets=F.source(model,q,frame);
       x.mount='track';
       return F.align(b,F.inspect(rig.tireData,targets,null,b.track).rows,op.axle);
     }
     case 'exhaust':{
       need(text(op.name)&&/^exhaust(?:_\d+)?$/.test(op.name));
       need(!own(op,'mirror')||bool(op.mirror));
       const point=own(op,'point')?op.point:b.exhaust?.[op.name];
       need(point===null||vec(point));
       x.emitter=op.name;
       const patch={exhaust:{[op.name]:point}};
       if(own(op,'angles')){
         need(point&&vec(op.angles,2));
         patch.exhaustAngles={[op.name]:op.angles};
       }
       build(x,patch);
       if(op.mirror){
         need(point&&rig&&frame&&C.mounts.emitters(rig).length===2&&C.mounts.emitters(rig).some(n=>n.name===op.name));
         V.calibration.action({...x,p:q,s:{emitter:op.name}},'reflect',recipe=>recipe(q));
       }
       return;
     }
     case 'glass':{
       const k=op.target,side=['left','right'].includes(k);
       if(k==='split'){
         keys(op,['type','target']);
         const sources=new Map();
         x.model=V.glass.split(model,q,sources);
         x.ids=[...new Set([...sources.keys(),...sources.values()])];
         x.step='damage';x.parts=true;
         return;
       }
       need(text(k)&&(k==='auto'||own(V.glass.socket,k))&&(op.mode===undefined||side&&['fixed','moving'].includes(op.mode)));
       const reclassify=ids.filter(id=>V.members.role(by.get(id),q.edits[id])!=='玻璃');
       if(reclassify.length)parts({...x,ids:reclassify},{role:'玻璃'});
       const mixed=new Set(V.glass.mixed(model,q));
       need(!ids.some(id=>mixed.has(id)),'请先拆开混合玻璃。');
       V.glassUI.bind(q,x,k,op.mode);
       x.step='damage';x.parts=true;
       return;
     }
     case 'group':return group(x,op.target,op.label);
     case 'ungroup':{
       const i=q.sets?.findIndex(s=>s.ids.includes(op.id));
       need(i>=0);
       x.ids=q.sets[i].ids;x.parts=true;q.sets.splice(i,1);return;
     }
     case 'split':return split(x,op.id);
     case 'cut':return cut(x,op);
     case 'livery':x.step='paint';x.controls=['livery'];return coating(q,op.patch);
     case 'sound':
       need(own(op,'id')!==own(op,'volume'));
       x.step='drive';
       if(own(op,'volume')){
         need(q.sound?.kind==='custom');
         q.sound.volume=op.volume;
       }else if(op.id===null)delete q.sound;
       else q.sound={kind:'stock',id:op.id};
       return;
     case 'tuning':
       need(q.route==='addon'&&q.donor==='phoenix','仅支持 Phoenix 独立新增车型。');
       keys(op.patch,V.api.get('tuning','phoenix').fields.map(f=>f.id));
       b.independentHandling=true;merge(q.tuning,op.patch);x.step='drive';return;
   }
 }

 function apply(c,input,valid=()=>true,file){
   check(input);
   need(object(input)&&text(input.type)&&own(ops,input.type));
   const op=structuredClone(input);
   keys(op,['type',...ops[op.type].split(' ')]);
   need(valid()&&!c.guide?.pending&&!c.viewer?.busyEditing,'请先完成当前编辑。');
   const store=c.store,p=store.data,generation=store.generation,model=c.model,active=c.active,q=structuredClone(p);
   const live=c.guide?.context;
   need(model||op.type==='uv','请先选择要制作的车辆。');
   const ready=live?.p===p&&live?.c.model===model;
   const rig=ready?live.rig:null,frame=ready?live.frame:null;
   const scan=ready?live.scan:model?G.scan(c):null;
   const by=new Map(model?.parts.map(a=>[a.id,a]));
   const ids=op.ids||[];
   if(op.type==='parts'||op.type==='group'||op.type==='glass'&&op.target!=='split')need(Array.isArray(ids)&&ids.length>0&&
     ids.length<=1024&&new Set(ids).size===ids.length&&ids.every(id=>by.has(id)),'请重新选择分件。');
   const x={c,p,q,model,rig,frame,scan,ids,by,step:'fit'};
   const current=()=>valid()&&store===c.store&&generation===store.generation&&p===store.data&&
     model===c.model&&active===c.active&&!c.guide?.pending&&!c.viewer?.busyEditing;
   function reveal(){
     c.guide?.resetSelection?.();
     if(c.tab!=='guide'&&c.startGuide)c.startGuide();else c.draw?.();
     c.guide?.revealEdit?.(x);
   }
   function finish(){
     const {step,ids,rig,frame}=x;
     const report=changed=>({changed,step,ids,version:store.data.version});
     need(current(),'工程已变化，请重新检查。');
     if(x.badge){
       return c.replaceSource(x.badge,current).then(()=>{
         const applied=c.source===x.badge;
         if(applied)reveal();
         return report(applied);
       });
     }
     const durable=['build','edits','uv','sound','tuning','sets','splits','cuts','donor'];
     if(!durable.some(k=>!equal(p[k],q[k])))return report(false);
     const b=q.build;
     if(x.model)need(x.model.parts.some(a=>!q.edits[a.id]?.hidden&&!q.edits[a.id]?.noPlate&&(b.includeWheels||!G.wheel(a,q))),'请至少保留一个可见分件。');
     if(op.type==='donor'){
       if(q.donor!=='phoenix')b.independentHandling=false;
       delete b.entryOffset;
     }
     if(q.guide||op.type!=='uv'){
       D.invalidate(q,step);
       if(op.type!=='uv')D.choose(q,step);
     }
     V.project.validate(q);
     if(rig&&op.type!=='donor'){
       if(!equal(p.build.seatAnchors,b.seatAnchors)&&b.seatAnchors)C.seatAnchors.prepare(rig,b.seatAnchors);
       if(frame&&['track','exhaust','exhaustAngles'].some(k=>!equal(p.build[k],b[k])))C.mounts.prepare(rig,frame,b);
     }
     // Store applies standard invalidations for donor/orientation changes,
     // clears obsolete trial results and emits the ordinary draft notification.
     const changed=store.commit(next=>{
       for(const k of [...durable,'guide']){
         if(own(q,k))next[k]=q[k];else delete next[k];
       }
     });
     if(!changed)return report(false);
     if(x.after){x.after();return report(true)}
     if(x.model!==model){
       c.model=x.model;
       if(rig)G.rememberRig(c.model,store.data,rig);
       if(!c.active)c.viewer?.load(c.model);
     }
     reveal();
     return report(true);
   }
   function run(){
     const pending=command(x,op,file);
     return pending?.then?pending.then(finish):finish();
   }
   // The human may be inspecting a compiled tier or the guide may still be
   // loading. A tool must not silently bypass the donor checks in those tabs.
   const usesRig=['hinge','seat','plate','track','alignTrack','exhaust','glass','group','parts','cut','build'].includes(op.type);
   if(!rig&&usesRig&&G.rigKey(p)&&(c.inputs?.levels||c.inputs?.donors)){
     return G.readRig(c).then(reference=>{
       need(current(),'工程已变化，请重新检查。');
       x.rig=reference;x.scan=G.scan(c);
       try{
         x.frame=C.fitFrame(model,p.edits,{front:p.build.front,track:p.build.track,
           rig:p.route==='addon'&&p.donor==='phoenix'?null:reference});
       }catch{/* As in the guide, allow orientation and wheel fixes before fitting. */}
       return run();
     });
   }
   return run();
 }
 V.aiEdits={apply,describe};
})();
