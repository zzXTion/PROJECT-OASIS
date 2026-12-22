// Validate the *finished* file against the user's choices, by the actual joint
// name in this tier. This check runs after every optional rig modification.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler;
 // Ask the player to check the parent found in the compiled file. A plate
 // socket and its lamps may be attached to different parts on the same car.
 function plateTrial(s,rig,targets){
   const joint=rig.bones[s.bone];
   const label=['前牌','后牌','牌照灯','第二牌照灯'].includes(s.member)?s.member:
     joint?.name==='plate_r'?'后牌':joint?.name==='plate_f'?'前牌':null;
   if(!label||!joint)return;
   const surface=label==='后牌'?targets?.rear:label==='前牌'?targets?.front:null;
   const place=({rearLid:'后盖',frontLid:'前盖',rearBumper:'后保险杠',frontBumper:'前保险杠',body:'车身'})[surface]||C.plateOwner(rig,joint);
   if(!place)return;
   const hatch=place==='后盖'||place==='前盖';
   return '试车核对 · '+(hatch?'打开'+place+'，'+label+'应随盖抬起。':
     label+'应留在'+place+'上。轻碰后检查是否错位。');
 }
 function verifyChoices(buffer,sections,p,plans=[]){
   const rig=C.readRig(buffer),input=V.native.fragment.layout(buffer),{levels,gpu}=input;
   const checked=C.damage?.verify(input,sections);
   const draws=sections.flatMap(x=>Array(Math.ceil(x.indices.length/65535)).fill(x));
   const parts=new Map(sections.map(x=>[x.id,x]));
   const targets=new Map(),choices=new Map(),add=k=>choices.set(k,(choices.get(k)||0)+1);
   for(const [id,e] of Object.entries(p.edits)){
     const section=parts.get(id);
     if(e.hidden||e.noPlate){
       if(section)throw Error('回读时仍有已停用的分件 '+id);
       if(e.noPlate)add(e.member+'不安装');
       else add('隐藏分件');
       continue;
     }
     if(!section&&e.glassBinding!==undefined)throw Error('成品缺少手动指定的玻璃 '+id);
     if(!section)continue; // stock wheels used only as alignment references
     let node;
     if(e.attach!==undefined){
       const info=C.attachmentInfo(rig,e.attach);
       node=rig.bones[info.index];
       if(!info.supported)throw Error('成品缺少指定的跟随对象。');
     }else if(e.member!==undefined){
       node=e.member?V.members.socket(e.member,rig.bones):rig.bones[0];
       if(!node)throw Error('成品缺少「'+e.member+'」节点。');
     }else if(e.glassBinding!==undefined){
       const key=e.glassBinding;
       const name=e.windowMode==='fixed'?C.attachmentInfo(rig,key+'Door').name:V.glass.socket[key];
       const window=rig.bones.find(b=>b.name===name);
       if(!window||section.bone!==window.index)throw Error('成品的玻璃归属与所选位置不符。');
       targets.set(id,window.index);
       const label={front:'前风挡',rear:'后风挡',left:'左侧窗',right:'右侧窗',body:'玻璃移出分组并固定在车身'}[key];
       add(label+(['left','right'].includes(key)?e.windowMode==='fixed'?'随门固定':'独立升降':''));
     }else if(e.windowMode){
       const window=rig.bones[section.bone];
       const expected={fixed:/^door_[dp]side_f$/,body:/^chassis$/,moving:/^window_[lr]f$/}[e.windowMode];
       if(!expected?.test(window?.name))throw Error('成品的车窗运动与指定的跟随对象不符。');
       targets.set(id,window.index);
       add({fixed:'车窗随门固定',moving:'车窗独立升降',body:'车窗固定在车身'}[e.windowMode]);
     }
     if(node){
       targets.set(id,node.index);
       const group=e.member||'';
       if(e.attach)add((group||'部件')+'跟随'+(V.guideFit?.follow[e.attach]||node.name));
       else add(group?group+'绑定':'移出分组并固定在车身');
     }
     if(e.tilt?.degrees)add(e.member+'倾角 '+e.tilt.degrees+'°');
     if(e.offset?.some(Boolean))add('调整位置');
     if(e.damage===false)add('碰撞后保持刚性');
     if(e.damage===true&&checked)add('已尝试匹配底车形变');
     if(e.paintable!==undefined)add(section.paintable||section.liveryInk?'加入喷漆范围':'排除喷漆');
   }
   // Geometry-only groups keep their individual owners. Verify those bindings
   // too, even when no explicit follow operation was necessary.
   for(const group of p.sets||[])for(const id of group.ids){
     const part=parts.get(id);
     if(part&&!targets.has(id))targets.set(id,part.bone);
   }
   const tasks=new Set();
   for(const s of sections){
     if(s.role==='玻璃'&&!targets.has(s.id))targets.set(s.id,s.bone);
     if(s.liveryInk)targets.set(s.id,s.bone);
     if(s.mirrorLens){
       targets.set(s.id,targets.get(s.id)??s.bone);
       add('后视镜镜片'+(s.mirrorSocket?'独立绑定':'跟随总成'));
     }
     if(plans.some(plan=>s.bone>=plan.joint.index&&s.bone<plan.joint.end))
       targets.set(s.id,targets.get(s.id)??s.bone);
     const task=plateTrial(s,rig,C.plates?.surfaces(p.build.plates));
     if(task){tasks.add(task);targets.set(s.id,targets.get(s.id)??s.bone)}
   }
   for(const level of levels){
     if(draws.length!==level.length)throw Error('成品绘制数量与模型不符。');
     for(const [i,{vb}] of level.entries()){
       const s=draws[i],joint=vb.fields[8],mask=vb.fields[1],index=targets.get(s.id);
       const rigidOnly=p.edits[s.id]?.damage===false;
       if(index===undefined&&p.edits[s.id]?.paintable===undefined&&!rigidOnly)continue;
       for(let v=0;v<vb.n;v++){
         const at=joint.offset+joint.width*v;
         const actual=joint.width===1?gpu.getUint8(at):gpu.getUint16(at,true);
         if(index!==undefined&&actual!==index)throw Error('成品中「'+(s.member||s.name)+'」的跟随对象有误。');
         const selector=s.badgeUV?C._drawable.surfaceSelector(s):s.paintable?0:255;
         const value=gpu.getUint8(mask.offset+mask.width*v+3);
         if(!s.lampU&&(s.mirrorLens?value!==34&&value!==255:value!==selector))throw Error('成品喷漆范围未生效。');
         if(rigidOnly||!checked&&index!==undefined&&plans.length){
           const rigid=vb.fields[17];
           if(!rigid||gpu.getUint16(rigid.offset+rigid.width*v,true)!==(0x8000|(index??s.bone)))
             throw Error('成品的活动关节与车损绑定不同步。');
         }
       }
     }
   }
   const lines=Array.from(choices,([key,n])=>key+' · '+n+' 件');
   if(p.build.steeringPivot)lines.push('方向盘旋转支点与碰撞位置');
   for(const plan of plans)lines.push(plan.label+'转轴'+(plan.coupled?' · 支架与门板同轴':'')+
     (plan.reverse?' · 反向开合':'')+' · 三档关节与闭合姿态已核对，试车检查开合');
   if(p.build.bodyOffset?.some(Boolean))lines.push('车身整体位置');
   if(p.build.liveryProjection)lines.push('跨部件涂装坐标');
   return lines.sort().concat([...tasks].sort());
 }
 C.verifyChoices=verifyChoices;
})();
