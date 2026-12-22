// All measurements and edits are in the source model's world coordinates.
// The scene, exported GLB and game compiler use the same offsets.
(() => {
 'use strict';
 const V=globalThis.VW;
 const zero=[0,0,0];
 const sum=(a=zero,b=zero)=>a.map((v,i)=>v+b[i]);
 const center=(b,i)=>(b[i]+b[i+3])*.5;
 const role=(x,p)=>V.members.role(x,p.edits[x.id]);
 const wheel=(x,p)=>role(x,p)==='车轮'||(!p.edits[x.id]?.role&&!p.edits[x.id]?.member&&/^(?:t[iy]re|rim|caliper|rotor|control[ _]arm|wheel)[ _-]?(?:lf|rf|lr|rr|fl|fr|rl)$/i.test(x.name));
 const guides=new WeakMap();
 function rememberRig(model,p,rig){
   if(!model||!rig)return false;
   const key=rigIdentity(p),cache=guides.get(model);
   if(cache?.key===key&&cache?.rig===rig)return false;
   guides.set(model,{key,rig});
   return true;
 }
 function offsets(model,p,preview=false) {
   const e=p.edits;
   if(!model)return e;
   const result={...e};
   const cached=guides.get(model),rig=cached?.key===rigIdentity(p)?cached?.rig:null;
   let placement;
   if((preview||p.build.track)&&(rig||p.route==='addon'&&p.donor==='phoenix')){
     try{
       placement=V.compiler.wheelPlacement(model,e,{rig:p.route==='addon'&&p.donor==='phoenix'?null:rig,track:p.build.track,front:p.build.front});
     }catch{/* Keep the original geometry visible while the source is being calibrated. */}
   }
   for(const x of model.parts){
     const edit=e[x.id];
     if(edit?.member)result[x.id]={...edit,role:role(x,p),...(edit.noPlate?{hidden:true}:{})};
     if(role(x,p)==='后视镜'&&edit?.paintable!==true&&V.compiler.mirrorLens(x,edit))
       result[x.id]={...result[x.id],paintable:false};
     if(placement?.has(x.id)){
       // A source rim's manual offset is inactive while the donor wheel set
       // is selected. Keep the edit in the project for switching back.
       const base=preview&&!p.build.includeWheels?zero:edit?.offset;
       result[x.id]={...result[x.id],offset:sum(base,placement.get(x.id))};
     }
     else if(p.build.bodyOffset&&!wheel(x,p))result[x.id]={...result[x.id],offset:sum(edit?.offset,p.build.bodyOffset)};
   }
   return result;
 }
 const wheelNames={lf:'左前轮',rf:'右前轮',lr:'左后轮',rr:'右后轮'};
 const glassNames={front:'前风挡',rear:'后风挡',left:'左侧窗',right:'右侧窗',body:'固定玻璃'};
 const follow={body:'固定车身',leftDoor:'左门',rightDoor:'右门',wing:'尾翼',frontLid:'前盖',rearLid:'后盖',steering:'方向盘',leftMirror:'左镜',rightMirror:'右镜',frontBumper:'前保险杠',rearBumper:'后保险杠'};
 const classNames={'fit':'车身与车轮','paint':'车漆与涂装','badge':'车标与贴图','lights':'灯光','motion':'活动部件','plate':'定位车牌','damage':'车损、玻璃与后视镜','seat':'驾驶位置','drive':'驾驶手感与声浪','review':'试车检查'};
 const jobs={body:'fit',badge:'badge',lamps:'lights',livery:'paint',enter:'seat',glass:'damage',boot:'motion',plate:'plate',mirror:'damage',drive:'drive'};
 const categories={fit:'车轮位置',paint:'喷漆区域',badge:'车标',lights:'灯罩',motion:'活动部件',plate:'车牌',damage:'车窗或后视镜',seat:'座椅'};
 function scan(c) {
   const p=c.store.data,m=c.model,front=p.build.front;
   const axes={'+Z':[-1,3,2],'-Z':[1,-3,2],'+X':[3,1,2],'-X':[-3,-1,2]}[front];
   const relative=(x,j)=>{const a=axes[j],i=Math.abs(a)-1;return Math.sign(a)*(center(x.bounds,i)-center(m.bounds,i))};
   const visible=m.parts.filter(x=>!p.edits[x.id]?.hidden);
   const cached=guides.get(m),rig=cached?.key===rigIdentity(p)?cached?.rig:null;
   const panes=V.glass?.resolve(m,p,rig)||new Map();
   const by=new Map(visible.map(a=>[a.id,a]));
   const group=(test)=>visible.filter(test).map(x=>x.id);
   const keys=step=>Object.fromEntries(Object.keys(V.members.groups[step]).map(k=>[k,[]]));
   const wheels={},motion={},glass={},seat=keys('seat'),lights=keys('lights'),plate=keys('plate'),badge={},body=group(x=>!wheel(x,p));
   const add=(to,key,x)=>(to[key]??=[]).push(x.id);
   for(const x of visible){
     const left=relative(x,0)<0,nose=relative(x,1)>=0,r=role(x,p);
     if(wheel(x,p)){add(wheels,(left?'l':'r')+(nose?'f':'r'),x);continue}
     const chosen=p.edits[x.id]?.member;
     if(chosen)add(({seat,lights,plate})[V.members.stepOf(chosen)],chosen,x);
     if(chosen===undefined){
       const a=Math.abs(axes[0])-1,mid=center(m.bounds,a);
       const crosses=x.bounds[a]<mid-.001&&x.bounds[a+3]>mid+.001;
       if(r==='车灯'){
         if(!nose&&(crosses||/chmsl/i.test(x.name)))add(lights,'中央尾灯',x);
         else add(lights,nose?(left?'左前灯':'右前灯'):(left?'左尾灯':'右尾灯'),x);
       }else if(r==='车牌')add(plate,nose?'前牌':'后牌',x);
       else if(/seat|座椅/i.test(x.name)&&!/belt|安全带/i.test(x.name))add(seat,left?'左座椅':'右座椅',x);
       else if(/steering[ _-]?wheel|方向盘/i.test(x.name))add(seat,'方向盘',x);
     }
     if(r==='车标')add(badge,/steer|方向盘/i.test(x.name)?'方向盘标志':/floor|地毯/i.test(x.name)?'脚垫标志':nose?'车头标志':'车尾标志',x);
     if(r==='玻璃')add(glass,glassNames[panes.get(x.id)]||'其他玻璃',x);
     if(r==='后视镜'){
       const lens=V.compiler.mirrorLens(x,p.edits[x.id])&&p.edits[x.id]?.paintable!==true;
       const side=/rearview|中央/i.test(x.name)?'中央':left?'左':'右';
       add(glass,side+(lens?'镜片':V.compiler.mirrorMount(x)?'镜座':'镜壳'),x);
     }
     let attachment=p.edits[x.id]?.attach;
     if(!attachment&&r==='玻璃'&&p.edits[x.id]?.windowMode==='fixed'&&['left','right'].includes(panes.get(x.id)))
       attachment=panes.get(x.id)+'Door';
     if(attachment===undefined&&chosen!==undefined)attachment=chosen==='方向盘'?'steering':'body';
     if(!attachment){
       if(r==='车门'||/doorcard|门内衬/i.test(x.name))attachment=left?'leftDoor':'rightDoor';
       else if(V.compiler.isWingPart(x,front,m.bounds))attachment='wing';
       else if(r==='前盖')attachment='frontLid';
       else if(r==='车身'&&/bumperf|前保险杠|前唇/i.test(x.name))attachment='frontBumper';
       else if(r==='车身'&&/bumperr|后保险杠|后扩散器/i.test(x.name))attachment='rearBumper';
       else if(r==='后盖')attachment='rearLid';
       else if(r==='后视镜'&&!/rearview|中央/i.test(x.name))attachment=left?'leftMirror':'rightMirror';
       else if(/steering[ _-]?wheel|方向盘/i.test(x.name))attachment='steering';
     }
     if(attachment&&attachment!=='body')add(motion,attachment,x);
   }
   const paint=group(x=>V.model.isPaintable(x,{...p.edits[x.id],role:role(x,p)})&&!wheel(x,p)&&
     (role(x,p)!=='后视镜'||p.edits[x.id]?.paintable===true||!V.compiler.mirrorLens(x,p.edits[x.id])));
   // Keep a reset path even after the last bound surface has been omitted.
   for(const key of Object.keys(p.build.hinges||{}))motion[key]??=[];
   // Rebinding one pane should not reshuffle all the remaining tabs.
   const panesFirst=Object.values(glassNames).filter(k=>glass[k]).map(k=>[k,glass[k]]);
   const groups={fit:wheels,lights,motion,plate,damage:{...Object.fromEntries(panesFirst),...glass},seat,badge};
   return {by,body,wheels,paint,groups,axes,visible,panes,role:x=>role(x,p),wheel:x=>wheel(x,p)};
 }
 const rigKey=p=>p.route==='replace'?p.id:p.donor;
 const rigIdentity=p=>rigKey(p)?p.route+'|'+rigKey(p):null;
 async function readRig(c) {
   const p=c.store.data,model=c.model;
   c.inputs||={};V.desktop?.attachResources?.(c);
   const key=rigKey(p),identity=rigIdentity(p),inputs=c.inputs,levels=inputs.levels,donors=inputs.donors;
   const remember=async (rig,files)=>{
     const C=V.compiler,hi=files.find(f=>f.name.endsWith('_hi.zft'));
     if(hi&&C.plates?.inspect){
       const spaces={},buf=await hi.arrayBuffer();
       for(const name of ['前牌','后牌'])if(V.members.socket(name,rig.bones)){
         try{spaces[name]=C.plates.inspect(buf,name).collision.space}catch{}
       }
       Object.defineProperty(rig,'plateSpaces',{value:spaces,configurable:true});
     }
     if(C.trackFit&&hi){
       const envelope=C.wheelEnvelope?.read(await hi.arrayBuffer(),rig);
       const spec=envelope&&!(p.route==='replace'&&donors?.id===key)
         ?await C.tireSpecs?.load(levels,key):null;
       Object.defineProperty(rig,'tireData',{value:C.trackFit.stock(envelope,spec,rig),configurable:true});
     }
     if(model===c.model&&identity===rigIdentity(c.store.data)&&levels===c.inputs.levels&&donors===c.inputs.donors)rememberRig(model,p,rig);
     return rig;
   };
   if(!key||!c.inputs.levels&&!c.inputs.donors)throw Error('需要先选取游戏目录里的 levels.rpf 文件。');
   if(p.route==='addon'&&!V.vise.supportsAddon(key))throw Error('请先选择可独立新增的参考车。');
   if(p.route==='addon'&&key==='phoenix'){
     const files=await V.compiler.templates(c.inputs.levels,p.id);
     return remember(V.compiler.readRig(await files.find(f=>f.name.endsWith('_hi.zft')).arrayBuffer()),files);
   }
   const files=c.inputs.donors?.id===key?c.inputs.donors.files:await V.compiler.stockTemplates(c.inputs.levels,key);
   return remember((await V.compiler.inspectDonor(files,key)).rig,files);
 }
 function sourcePoint(frame,point){
   const out=[0,0,0];
   frame.axes.forEach((a,i)=>out[Math.abs(a)-1]=(point[i]-frame.origin[i])/frame.scale[i]*Math.sign(a));
   return out;
 }
 function pose(c,rig,attach) {
   const p=c.store.data,info=V.compiler.attachmentInfo(rig,attach);
   if(!rig||!info.supported)return null;
   const frame=V.compiler.fitFrame(c.model,p.edits,{front:p.build.front,rig:p.route==='addon'&&p.donor==='phoenix'?null:rig});
   const custom=V.hingeUI?.pose(p,rig,frame,attach);
   if(custom)return custom;
   const H=V.compiler.hinges;
   let node=rig.bones[info.index];
   if(H&&Object.hasOwn(H.labels,attach)){
     try{node=H.socket(rig,attach).joint}catch{return null}
   }
   const pivot=sourcePoint(frame,node.world.slice(12,15));
   // An inspection sweep around the actual rest hinge, not a baked game animation.
   const axis=[0,0,0],i=/Door$/.test(attach)?2:attach==='steering'?1:0;
   frame.axes.forEach((a,j)=>axis[Math.abs(a)-1]=node.world[4*i+j]*Math.sign(a)/frame.scale[j]);
   return {pivot:attach==='steering'&&p.build.steeringPivot||pivot,axis};
 }
 function referenceMarks({step,rig,frame,s,p}) {
   if(!rig||!frame)return [];
   if(step==='motion'&&!s.tools&&!s.axisEdit&&!s.picking&&/^(left|right)Door$/.test(s.attach)&&s.showEntry){
     const target=V.behavior?.point(p,s.attach);
     if(target){
       const marks=[{id:'entry',point:sourcePoint(frame,target),label:'入口标记'}];
       const native=V.behavior.nativePoint(p,s.attach);
       if(native&&native.some((n,i)=>Math.abs(n-target[i])>.0005))
         marks.push({id:'native-entry',point:sourcePoint(frame,native),label:'原生入口'});
       return marks;
     }
   }
   if(step==='motion'&&(s.axisEdit||p.build.hinges?.[s.attach]&&s.picking!==true))return [];
   const at=(point,label)=>({point:sourcePoint(frame,point),label});
   if(step==='fit'&&s.mountView==='exhaust'&&V.calibration)return V.calibration.marks({rig,frame,s,p});
   if(step==='fit')return Object.entries(frame.mounts).map(([k,pt])=>{
     const x=frame.axes[0],outward=[0,0,0];
     outward[Math.abs(x)-1]=Math.sign(x)*(k[0]==='l'?-1:1);
     return {...at(pt,wheelNames[k]+'心'),outward};
   });
   if(step==='seat'&&s.group==='方向盘'&&p.build.hinges?.steering){
     const pivot=V.hingeUI.pose(p,rig,frame,'steering').pivot;
     return [{point:pivot,label:'已设支点'}];
   }
   if((step==='seat'&&s.group==='方向盘'||step==='motion'&&s.attach==='steering')&&p.build.steeringPivot)
     return [{point:p.build.steeringPivot,label:'已设支点'}];
   if(step==='motion'&&s.attach!=='body'){
     const info=V.compiler.attachmentInfo(rig,s.attach);
     const H=V.compiler.hinges;
     const node=info.supported&&(H&&Object.hasOwn(H.labels,s.attach)?H.socket(rig,s.attach).joint:rig.bones[info.index]);
     return node?[at(node.world.slice(12,15),'参考车支点')]:[];
   }
   if(step==='plate'&&V.plateUI?.enabled({s,p,rig,frame}))return [];
   if(step==='seat'||step==='plate'){
     const item=V.members.socket(s.group,rig.bones);
     return item?[at(item.world.slice(12,15),step==='plate'?'原车安装点':'参考车位置')]:[];
   }
   return [];
 }
 V.guideFit={offsets,wheel,scan,rigKey,rigIdentity,readRig,rememberRig,pose,referenceMarks,sourcePoint,sum,wheelNames,glassNames,follow,classNames,jobs,categories};
})();
