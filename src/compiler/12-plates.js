// The game supplies a separate numbered plate, even when the source GLB
// supplies an opaque base or a blank shadow. Never change the user's model.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,H=C.hinges;
 function label(x,e,model,p){
   if(V.members.stepOf(e.member)==='plate')return e.member;
   const {front}=p.build,i=front.endsWith('Z')?2:0;
   const delta=x.bounds[i]+x.bounds[i+3]-model.bounds[i]-model.bounds[i+3];
   return delta*(front[0]==='+'?1:-1)>0?'前牌':'后牌';
 }
 const names={front:'前牌',rear:'后牌'};
 function placement(rig,build,side){
   if(!rig?.bones||!Object.hasOwn(names,side))return null;
   const joint=V.members.socket(names[side],rig.bones);
   if(!joint?.world||joint.end!==joint.index+1)return null;
   const edit=build.plates?.[side],world=joint.world.slice();
   if(edit?.position)world.splice(12,3,...edit.position);
   else if(side==='rear')world[14]+=(build.rearPlateLift||0)/1000;
   return {joint,world,position:world.slice(12,15),off:edit?.off===true||!!edit?.model,
     model:!!edit?.model,surface:edit?.surface};
 }
 // The named native socket is a leaf of a contiguous skeleton subtree.
 // Translation alone can never change the moving assembly above it.
 function owner(rig,joint){
   const labels={后盖:'rearLid',前盖:'frontLid',后保险杠:'rearBumper',前保险杠:'frontBumper',车身:'body'};
   return labels[C.plateOwner(rig,joint)];
 }
 const follows={rearLid:'后盖',frontLid:'前盖',rearBumper:'后保险杠',frontBumper:'前保险杠',body:'车身'};
 function surfaces(plates){
   const targets={};
   for(const side of Object.keys(names)){
     const edit=plates?.[side];
     if(edit?.surface&&!edit.off&&!edit.model)targets[side]=edit.surface;
   }
   return targets;
 }
 // A global plate switch must also work for GLBs without a numbered face.
 // Detached geometry and full body panels are not part of that switch.
 function suppressed(x,e,model,p){
   if(!p.build.plates||e.member===''||V.members.role(x,e)!=='车牌')return false;
   const side=label(x,e,model,p)==='前牌'?'front':'rear';
   if(!p.build.plates[side]?.off)return false;
   return V.members.stepOf(e.member)==='plate'||V.translation.placeholder(x,e)||panel(x,model,p);
 }
 function panel(x,model,p){
   if(!x.bounds||!model.bounds||/platelight|plate[_ -]?lamp|灯|支架|bracket/i.test(x.name+' '+x.material))return false;
   const i=p.build.front.endsWith('Z')?0:2,j=2-i;
   const width=model.bounds[i+3]-model.bounds[i],span=k=>x.bounds[k+3]-x.bounds[k];
   return width>0&&span(i)<width*.43&&Math.max(span(1),span(j))<width*.19;
 }
 function omit(x,e,rig,model,p){
   if(!rig?.bones||V.members.role(x,e)!=='车牌'||e.member==='')return false;
   if(e.attach&&p.build.plates?.[e.member==='后牌'?'rear':'front']?.model&&V.members.stepOf(e.member)==='plate')return false;
   const b=V.members.socket(label(x,e,model,p),rig.bones);
   // A complete bumper or hatch can be manually attached to this socket.
   // Omit only plate-sized components, including a plate's own hardware.
   return !!b?.world&&b.end===b.index+1&&panel(x,model,p);
 }
 // Fit the physical panel in exactly the same rest frame as the drawable.
 // Use the largest broad face rather than a name or a reflected GLB normal.
 function source(x,e,p,frame,name){
   const {sub,cross,dot,unit,matrix}=H.math;
   const sign=name==='后牌'?-1:1,positions=V.members.rotate(x.positions.slice(),e.tilt);
   const a=Array.from({length:positions.length/3},(_,i)=>frame.axes.map((axis,k)=>{
     const j=Math.abs(axis)-1;
     return frame.origin[k]+Math.sign(axis)*frame.scale[k]*(positions[3*i+j]+(e.offset?.[j]||0)+(p.build.bodyOffset?.[j]||0));
   }));
   const lo=[Infinity,Infinity,Infinity],hi=lo.map(v=>-v);
   for(const pt of a)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],pt[k]);hi[k]=Math.max(hi[k],pt[k])}
   const pivot=lo.map((v,k)=>(hi[k]+v)*.5);
   if(hi[0]-lo[0]<.17||Math.hypot(hi[1]-lo[1],hi[2]-lo[2])<.06||pivot[1]*sign<.4)return;
   let best=0,normal;
   const ix=x.indices;
   for(let j=0;j<ix.length;j+=3){
     const o=a[ix[j]],u=sub(a[ix[j+1]],o),v=sub(a[ix[j+2]],o);
     const n=cross(u,v),area=dot(n,n);
     if(area<=best||Math.abs(n[1])<.4*Math.sqrt(area))continue;
     best=area;
     normal=unit(n[1]*sign<0?n.map(x=>-x):n);
   }
   if(!normal)return;
   const right=unit(cross(normal,[0,0,1])),up=cross(right,normal);
   const world=matrix([right,normal,up],pivot);
   const score=(e.member?8:0)+(e.tilt||e.offset?4:0)+(x.alphaMode==='OPAQUE'?2:0)+hi[0]-lo[0];
   return {name,world,score,id:x.id,offset:!!e.offset?.some(Boolean),tilt:e.tilt?.degrees};
 }
 // Clip triangles to the plate's projected rectangle. A centre ray misses
 // edges of the frame. Triangle AABBs alone include unrelated bumper lips.
 function clip(poly,k,sign,limit){
   const out=[];let a=poly.at(-1),u=sign*a[k]-limit;
   for(const b of poly){
     const v=sign*b[k]-limit;
     if((u<=0)!==(v<=0))out.push(a.map((x,j)=>x+(b[j]-x)*u/(u-v)));
     if(v<=0)out.push(b);
     a=b;u=v;
   }
   return out;
 }
 function surface(buffer,world,space){
   const {gpu,draws}=V.native.fragment.layout(buffer);
   let depth=-Infinity;
   const m=H.math.inverse(world);
   for(const d of draws){
     const p=V.native._preview.geometry(gpu,d.vb).positions;
     const a=new Float64Array(p.length);
     let high=-Infinity;
     for(let j=0;j<a.length;j+=3){
       for(let i=0;i<3;i++)a[j+i]=p[j]*m[i]-p[j+2]*m[i+4]+p[j+1]*m[i+8]+m[12+i];
       high=Math.max(high,a[j+1]);
     }
     if(high<=depth)continue;
     const ids=V.native.fragment.indices(gpu,d);
     for(let t=0;t<ids.length;t+=3){
       const i=3*ids[t],j=3*ids[t+1],k=3*ids[t+2];
       if(Math.max(a[i+1],a[j+1],a[k+1])<=depth||
          Math.min(a[i],a[j],a[k])>space[0]||Math.max(a[i],a[j],a[k])< -space[0]||
          Math.min(a[i+2],a[j+2],a[k+2])>space[2]||Math.max(a[i+2],a[j+2],a[k+2])< -space[2])continue;
       let poly=[i,j,k].map(o=>[a[o],a[o+1],a[o+2]]);
       for(const axis of [0,2])for(const sign of [-1,1])if(poly.length)poly=clip(poly,axis,sign,space[axis]);
       for(const pt of poly)depth=Math.max(depth,pt[1]);
     }
   }
   return depth;
 }
 function physical(r,b,track){
   const {w,u,ref,mat,d,vec}=r,{need,near}=H.math;
   const n=w(52),slots=w(54),parts=ref(32,8+n*112)+8,comp=ref(ref(16,40)+32,168);
   const xf=ref(comp+120,64*slots),shapes=ref(comp+112,8*slots),links=ref(40,80*slots);
   need(xf===ref(comp+128,64*slots)&&slots===w(comp+152)&&slots===w(comp+154),'牌位碰撞表不匹配。');
   for(let i=0;i<n;i++){
     const at=parts+112*i;
     if(w(at+8)!==b.index)continue;
     const slot=w(at+18),link=links+80*slot;
     need(slot<slots&&w(at+20)===slot+1&&u(at)===u(r.bones+80*b.index+28)&&
       w(link+72)===i&&w(link+74)===slot,'牌位没有单独碰撞槽。');
     const shape=ref(shapes+8*slot,112),pose=xf+64*slot;
     need(d.getUint8(shape+16)===4&&w(shape+18)===slot&&ref(link+48,112)===shape&&
       near(mat(pose),b.world)&&near(vec(link+16),[0,0,0])&&near(vec(link),[0,0,0]),'牌面碰撞与绑定姿态不同。');
     const lo=vec(shape+48),hi=vec(shape+32);
     const space=[.16,.004,.08].map((x,j)=>Math.max(x,-lo[j],hi[j])+.0015);
     need(space[0]<.34&&space[1]<.12&&space[2]<.16,'牌照碰撞尺寸异常。');
     return {space,pose,slot,move:C.steering.hierarchy(r,comp,slots,slot,shape,pose,{track,plate:true})};
   }
   // A few templates have a valid leaf socket but no collision record.
   // The standard plate envelope is only used for the surface check.
   return {space:[.1615,.0055,.0815],slot:null};
 }
 function inspect(buffer,name,track=false){
   const rig=C.readRig(buffer),joint=V.members.socket(name,rig.bones);
   H.math.need(joint&&joint.end===joint.index+1,'牌照不是独立末端关节。');
   const r=H.reader(buffer,rig.count);
   return {r,rig,joint,collision:physical(r,joint,track)};
 }
 function write(buffer,name,level,world,track){
   const {row,mul,inverse,quat,xyz,near,need}=H.math;
   const {joint,rig,r,collision}=inspect(buffer,name,track),i=joint.index;
   const local=mul(world,inverse(rig.bones[joint.parent].world)),at=r.bones+i*80;
   const pivot=row(world,3);
   const rigid=C.plateSockets.rest(r,level,joint,world);
   if(collision.move){
     collision.move(pivot,xyz.map(j=>row(world,j)));
     r.writeMat(collision.pose,world);
   }
   r.set(at,quat(local,r.vec(at,4)));r.set(at+16,row(local,3));
   r.writeMat(r.pose+i*64,local);r.writeMat(r.inv+i*64,inverse(world));
   const check=inspect(buffer,name,track);
   H.damage(check.r,{joint:check.joint},level,false);
   need(near(check.joint.world,world)&&check.collision.slot===collision.slot&&
     check.rig.bones.every((b,j)=>i===j||near(b.world,rig.bones[j].world)),'牌位回读与选择不一致。');
   return rigid;
 }
 async function mount(output,model,p,rig,omitted,receipt,warnings){
   const lift=p.build.rearPlateLift,plates=p.build.plates;
   if(!lift&&!plates&&(!p.build.plateCleanup||!omitted.length))return;
   const files=output.slice(),chosen=new Map(),ids=new Set(omitted);
   let frame;
   for(const x of model.parts)if(p.build.plateCleanup&&ids.has(x.id)){
     const e=p.edits[x.id]||{};
     if(!omit(x,e,rig,model,p))continue;
     frame??=C.fitFrame(model,p.edits,{front:p.build.front,rig});
     const name=label(x,e,model,p),part=source(x,e,p,frame,name);
     if(part&&(!chosen.has(name)||part.score>chosen.get(name).score))chosen.set(name,part);
   }
   const {near,need,row}=H.math;
   if(lift&&!plates?.rear?.off){
     const name='后牌',b=V.members.socket(name,rig.bones);
     need(b&&Number.isInteger(lift)&&Math.abs(lift)<=300,'后牌高度超出范围');
     const world=b.world.slice();
     world[14]+=lift/1000;
     chosen.set(name,{name,world,explicit:true});
   }
   const off={},models=[],targets=surfaces(plates);
   const reparent=Object.keys(targets).length?C.plateSockets.layout(rig,targets).changed:null;
   for(const [side,name] of Object.entries(names)){
     const edit=plates?.[side];
     if(edit?.model){
       const parts=model.parts.filter(x=>{
         const e=p.edits[x.id];
         return e?.member===name&&!e.hidden&&!e.noPlate;
       });
       const hidden=model.parts.some(x=>p.edits[x.id]?.member===name&&p.edits[x.id].noPlate);
       need((parts.length||hidden)&&parts.every(x=>p.edits[x.id].attach),
         name+'缺少已绑定的模型牌。请在定位车牌中选择跟随对象或切回游戏牌。');
       if(parts.length)models.push(name);
       off[side]=true;chosen.delete(name);
     }else if(edit?.off){
       off[side]=true;chosen.delete(name);
     }else if(edit?.position){
       const at=placement(rig,p.build,side);
       need(at&&edit.position.length===3&&Array.from(edit.position).every(Number.isFinite),
         name+'没有可用的原生安装点或坐标无效。请检查参考车。');
       chosen.set(name,{name,world:at.world,explicit:true,manual:true});
     }
   }
   const track=!!(p.build.track?.front||p.build.track?.rear);
   const lampEdit=Object.values(p.edits).some(e=>!e.hidden&&['牌照灯','第二牌照灯'].includes(e.member));
   for(const {name,world,tilt,offset,explicit,manual} of chosen.values()){
     const tiers=[],b=V.members.socket(name,rig.bones);
     let gap,lights=0,rigid=false;
     try{
       for(const [index,f] of files.entries())if(f.name.endsWith('.zft')){
         const buffer=await f.arrayBuffer(),{joint,collision}=inspect(buffer,name,track);
         need(near(joint.world,b.world)&&joint.parent===b.parent,'三档参考牌位不同。');
         const level=f.name.endsWith('_hi.zft')?'hi':f.name.endsWith('_mid.zft')?'mid':'base';
         tiers.push({buffer,level,space:collision.space,index});
       }
       need(tiers.length===3&&new Set(tiers.map(t=>t.level)).size===3,'缺少原生牌位层级。');
       const depth=m=>Math.max(...tiers.map(t=>surface(t.buffer,m,t.space)+t.space[1]));
       gap=depth(world);
       // A taller frame can catch the recess lip. Try the two edge-aligned
       // positions before spacing a plate far away from the bumper.
       if(!explicit&&!offset&&!tilt&&gap>.025){
         const center=row(world,3),up=row(world,2);
         for(const amount of [-.025,.025]){
           const test=world.slice();
           up.forEach((v,k)=>test[12+k]=center[k]+amount*v);
           const candidate=depth(test);
           if(candidate>=-.035&&candidate<gap-.015){gap=candidate;world.splice(12,3,...row(test,3))}
         }
       }
       // Absolute edits are authoritative. The old height-only control and
       // automatic source fit may still resolve depth from the body surface.
       if(!manual){
         need(Number.isFinite(gap)&&gap<.32,'牌框未找到合适的安装面。');
         const delta=explicit?gap+.0005:Math.max(offset||gap<-.045?0:-.045,gap+.0005);
         need(!explicit||Math.abs(delta)<.24,'牌框未找到合适的安装面。');
         row(world,1).forEach((n,i)=>world[12+i]+=n*delta);
       }
       for(const {buffer,level,space} of tiers){
         if(write(buffer,name,level,world,track)&&!reparent?.has(b.index))rigid=true;
         if(manual&&name==='后牌'&&!lampEdit){
           const moved=C.plateSockets.moveLights(buffer,level,H.math.sub(row(world,3),row(b.world,3)));
           rigid||=moved.rigid;lights=moved.count;
         }
         if(!manual)need(surface(buffer,world,space)<-space[1],'牌面或牌框仍被遮挡。');
       }
     }catch(err){
       const reason=err.message.replace(/^方向盘支点 · /,'').replace(/请检查支点或恢复原车支点。$/,'');
       if(explicit)throw Error(name+'调整未写入，请改变位置或恢复原位。'+reason);
       warnings.add(name+'已清除源模型覆盖件，沿用原生牌位，请试车检查。'+reason);
       continue;
     }
     for(const {index,buffer} of tiers){
       const f=files[index];
       files[index]=new File([buffer],f.name,{type:f.type,lastModified:0});
     }
     const owner=follows[targets[name==='后牌'?'rear':'front']]||C.plateOwner(rig,b)||rig.bones[b.parent].name;
     if(manual){
       receipt.push(name+' · 三档原生牌位已核对 '+row(world,3).map(x=>Math.round(x*1000)).join(' / ')+' 毫米，跟随'+owner+
         (lights?'，已同步参考车牌照灯':''));
       if(gap>=0)warnings.add(name+'按指定位置安装，牌框可能与车身重叠。请在成品预览检查。');
       if(gap<-.045)warnings.add(name+'按指定位置安装，牌面可能悬空。请在成品预览检查。');
       if(name==='后牌'&&lampEdit)warnings.add('保留单独指定的牌照灯位置。请核对灯光与牌面距离。');
     }else{
       receipt.push(name+' · 原生牌位随'+owner+'，三档牌面与牌框无遮挡'+(tilt?'，倾角调整 '+tilt+'°':''));
       if(!near(world,b.world,.001))warnings.add(name+'已按实际安装面重定位。请试车检查牌照、牌照灯与'+owner+'的联动。');
     }
     if(rigid)warnings.add(name+'或牌照灯超出原车形变区域，已改为随父部件刚性运动。');
   }
   if(off.front||off.rear){
     const levels=new Set(),label=Object.keys(off).map(side=>names[side]).filter(n=>!models.includes(n)).join('、');
     const keepLights=models.includes('后牌');
     for(const [i,f] of files.entries())if(f.name.endsWith('.zft')){
       const buffer=await f.arrayBuffer();
       C.plateSockets.disable(buffer,{...off,keepLights});
       const after=C.readRig(buffer);
       need(Object.keys(off).every(side=>!V.members.socket(names[side],after.bones))&&
         (!off.rear||keepLights||!after.bones.some(b=>b.name.startsWith('platelight'))),'成品仍有启用的车牌关节。');
       levels.add(f.name.endsWith('_hi.zft')?'hi':f.name.endsWith('_mid.zft')?'mid':'base');
       files[i]=new File([buffer],f.name,{type:f.type,lastModified:0});
     }
     need(levels.size===3,'缺少原生牌位层级。');
     if(label)receipt.push(label+' · 不安装，三档原生牌位'+(off.rear&&!keepLights?'及专用牌照灯':'')+'已停用');
     if(models.length)receipt.push(models.join('、')+' · 已安装模型牌，三档原生牌位已停用，不生成游戏号码。');
     if(keepLights)warnings.add('模型牌不改变牌照灯的绑定。请在灯光步骤核对牌照灯。');
   }
   // The preceding operations use the donor indices. Commit the hierarchy
   // last, staging all tiers until the socket and its collision read back.
   if(Object.keys(targets).length){
     const levels=new Set();
     for(const [i,f] of files.entries())if(f.name.endsWith('.zft')){
       const buffer=await f.arrayBuffer(),level=f.name.endsWith('_hi.zft')?'hi':f.name.endsWith('_mid.zft')?'mid':'base';
       const plan=C.plateSockets.relink(buffer,level,targets);
       for(const [side,target] of Object.entries(targets)){
         const name=names[side],slot=inspect(buffer,name,track);
         const world=chosen.get(name)?.world||V.members.socket(name,rig.bones)?.world;
         need(owner(slot.rig,slot.joint)===target&&world&&near(slot.joint.world,world),'牌位回读与选择不一致。');
         if(level==='base'&&plan.changed.has(plan.order[slot.joint.index])){
           const {w,ref,count}=slot.r,at=ref(ref(160,112)+32,48*count,4)+48*slot.joint.index;
           if(w(at+8)===65535)warnings.add(name+'超出原车形变区域，已改为随父部件刚性运动。');
         }
       }
       levels.add(level);
       if(plan.changed.size)files[i]=new File([buffer],f.name,{type:f.type,lastModified:0});
     }
     need(levels.size===3,'缺少原生牌位层级。');
     for(const [side,target] of Object.entries(targets)){
       const name=names[side];
       if(!chosen.has(name))receipt.push(name+' · 原生牌位随'+follows[target]);
       if(target.endsWith('Lid')){
         const trial='试车核对 · 打开'+follows[target]+'，'+name+'应随盖抬起。';
         if(!receipt.includes(trial))receipt.push(trial);
       }
     }
   }
   for(const [i,f] of files.entries())output[i]=f;
 }
 C.plates=V.plates={omit,mount,surface,inspect,suppressed,placement,owner,surfaces};
})();
