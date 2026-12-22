// Native numbered plates are generated at run time by a named socket.
// Keep the native identity when moving a socket. Explicitly disabled sockets
// instead receive unused identities in all native name indexes.
(()=>{
 'use strict';
 const V=globalThis.VW,C=V.compiler,H=C.hinges;
 if(!H)return; // geometry-only module consumers do not load the rig writer
 const {need,near}=H.math;
 const key=name=>parseInt(V.vise.metaKey(name),16);
 function tag(name){
   let n=0;
   for(const ch of name.toUpperCase()){
     n=(n<<4)+ch.charCodeAt(0);
     const high=n&0xf0000000;
     if(high)n^=high>>>24;
     n&=~high;
   }
   return 0x170+n%0xfe8f;
 }
 // The compressed name table is a radix tree. The first two words at a
 // node are relative sibling and child offsets, the third points to the
 // bone index. Record the location of each character including prefixes.
 function spellings(r,sk){
   const {d,ref,w,count}=r,base=ref(sk+72,8),size=w(base+2);
   need(w(base)===count&&size>4,'牌位名称表长度不匹配。');
   ref(sk+72,size+count*2);
   const names=new Map(),seen=new Set();
   const queue=[[4,'',[]]];
   while(queue.length){
     const [n,prefix,offsets]=queue.pop(),p=base+n;
     need(n>=4&&n+7<=size&&!seen.has(n),'牌位名称表越界。');
     seen.add(n);
     let name=prefix,i=p+6;
     const path=offsets.slice();
     while(i<base+size&&d.getUint8(i)){
       need(name.length<128,'牌位名称表格式不符。');
       name+=String.fromCharCode(d.getUint8(i));path.push(i++);
     }
     need(i<base+size,'牌位名称表未终止。');
     const slot=n+w(p+4);
     if(slot>=size&&slot<size+count*2&&(slot-size)%2===0)names.set(name,{path,index:w(base+slot),address:base+slot});
     if(w(p))queue.push([n+w(p),prefix,offsets]);
     if(w(p+2))queue.push([n+w(p+2),name,path]);
   }
   return names;
 }
 // Both the 32-bit name key and the 16-bit animation tag are registered.
 // Rebuild linear-probe clusters after a removal to avoid masking any
 // unrelated joint behind a newly empty slot.
 function directory(r,sk){
   const {u,ref,d,count}=r,n=u(sk+24),base=ref(sk+32,n*8);
   need(n>count&&n<=65536&&!(n&(n-1)),'牌位关节索引容量异常。');
   const entries=new Map(),empty=0xffffffff;
   function slot(k){
     let i=k%n;
     for(let j=0;j<n;j++,i=(i+1)%n){
       const p=base+8*i;
       if(u(p)===empty||u(p)===k)return p;
     }
     throw Error('牌位关节索引已满。');
   }
   for(let i=base;i<base+8*n;i+=8){
     const k=u(i),idx=u(i+4);
     if(k===empty)continue;
     need(idx<count&&slot(k)===i,'牌位关节索引与原车不一致。');
     entries.set(k,idx);
   }
   need(entries.size===u(sk+28)&&entries.size<n,'牌位关节索引数量不符。');
   function save(){
     for(let i=base;i<base+8*n;i+=8){
       d.setUint32(i,empty,true);d.setUint32(i+4,0,true);
     }
     for(const [k,index] of entries){
       const p=slot(k);
       d.setUint32(p,k,true);d.setUint32(p+4,index,true);
     }
   }
   return {entries,save};
 }
 function aliases(rig,entries,off){
   const jobs=[...(off.housings||[])];
   if(off.front)jobs.push('plate_f');
   if(off.rear){
     jobs.push('plate_r');
     if(!off.keepLights)jobs.push('platelight');
   }
   const reserved=new Set(entries.keys()),changes=new Map();
   for(const prefix of jobs){
     const bones=rig.bones.filter(b=>b.name.startsWith(prefix));
     if(!bones.length)continue;
     const at=prefix.length-1;
     // Replacing a fixed-width prefix also covers its light lenses and
     // optional simulation child. Do not rename skidplates or police readers.
     for(const c of 'xyzuvwqk0123456789'){
       const batch=bones.map(b=>({b,name:b.name.slice(0,at)+c+b.name.slice(at+1)}));
       const keys=batch.flatMap(t=>[key(t.name),tag(t.name)]);
       if(keys.some(k=>k===0xffffffff||reserved.has(k))||new Set(keys).size!==keys.length)continue;
       keys.forEach(k=>reserved.add(k));
       for(const {b,name} of batch)changes.set(b.index,{b,name,at});
       break;
     }
     need(changes.has(bones[0].index),'无法为停用车牌分配独立名称。');
   }
   return changes;
 }
 function disable(buffer,off){
   const rig=C.readRig(buffer),r=H.reader(buffer,rig.count),{ref,w,u,d,word}=r;
   const sk=ref(ref(24,112)+24,112),{entries,save}=directory(r,sk);
   const changes=aliases(rig,entries,off);
   if(!changes.size)return 0;
   const tree=spellings(r,sk);
   const patch=new Map();
   // Never change text shared by an unrelated compressed name.
   for(const [i,{b,at}] of changes){
     const p=tree.get(b.name)?.path[at];
     for(const rec of tree.values())if(rec.path.includes(p))
       need(changes.has(rec.index),'共享名称不能单独修改。');
   }
   for(const [i,{b,name,at}] of changes){
     const bone=r.bones+80*i,pose=r.pose+64*i,old=key(b.name),id=tag(b.name),rec=tree.get(b.name);
     need(rec?.index===i&&u(bone+28)===old&&u(pose+60)===old&&w(bone+74)===id&&
       entries.get(old)===i&&entries.get(id)===i,'未能核对原生牌位名称与关节。');
     entries.delete(old);entries.delete(id);
     entries.set(key(name),i);entries.set(tag(name),i);
     const pos=ref(bone+48,name.length+1,1);
     for(const ptr of [pos+at,rec.path[at]]){
       need(d.getUint8(ptr)===b.name.charCodeAt(at),'牌位名称与前缀表不一致。');
       patch.set(ptr,name.charCodeAt(at));
     }
     d.setUint32(bone+28,key(name),true);d.setUint32(pose+60,key(name),true);
     word(bone+74,tag(name));
   }
   save();
   for(const [ptr,value] of patch)d.setUint8(ptr,value);
   const n=w(52),slots=w(54),parts=ref(32,8+n*112)+8,links=ref(40,slots*80);
   const comp=ref(ref(16,40)+32,168);
   // A dedicated plate hull retains its index in the collision tree. Its
   // two collision filters are disabled in both the link and the composite.
   for(let i=0;i<n;i++){
     const at=parts+i*112,change=changes.get(w(at+8));
     if(!change)continue;
     need(u(at)===key(change.b.name),'牌位碰撞编号不匹配。');
     d.setUint32(at,key(change.name),true);
     if(!/^plate_[rf]$/.test(change.b.name))continue;
     const start=w(at+18),end=w(at+20);
     need(start<=end&&end<=slots&&w(comp+152)===slots,'车牌碰撞槽范围无效。');
     const masks=ref(comp+136,slots*16);
     for(let j=start;j<end;j++){
       const link=links+j*80,flags=masks+j*16;
       need(w(link+72)===i&&w(link+74)===j,'牌位碰撞槽与关节不符。');
       for(let k=0;k<16;k+=4){
         need(u(link+56+k)===u(flags+k),'牌位碰撞掩码不一致。');
         d.setUint32(flags+k,0,true);d.setUint32(link+56+k,0,true);
       }
     }
   }
   const after=C.readRig(buffer),actual=directory(r,sk).entries,spell=spellings(r,sk);
   need(after.bones.every((node,i)=>{
     const change=changes.get(i),prior=rig.bones[i];
     return node.name===(change?.name??prior.name)&&node.parent===prior.parent&&near(node.world,prior.world)&&
       (!change||spell.get(node.name)?.index===i&&!spell.has(prior.name)&&
         !actual.has(key(prior.name))&&!actual.has(tag(prior.name)));
   })&&entries.size===actual.size&&Array.from(entries).every(([k,v])=>actual.get(k)===v),
   '停用车牌后关节回读不符。');
   return changes.size;
 }
 // A manual plate or its lamp can be outside the authored deformation
 // cage. Preserve attachment to the parent in that case. Never extend the
 // bumper's cage or alter its reference points just to fit an accessory.
 function rest(r,level,joint,world){
   const plan={joint,world,pivot:world.slice(12,15)};
   let rigid=false;
   if(level==='base'&&!H.damage(r,plan,level,false,true)(plan.pivot)){
     const {ref,w,word,count}=r;
     const a=ref(ref(160,112)+32,48*count,4)+48*joint.index;
     const b=ref(ref(232,48)+32,8*count,2)+8*joint.index;
     const flags=w(a);
     need([1,3,513,515].includes(flags)&&w(a+6)===65535&&
       (w(b)===65535||w(b)===w(a+4)),'牌位车损定位格式无效。');
     word(a,512|(flags&2));
     for(const k of [4,6,8])word(a+k,65535);
     for(const k of [10,12,14])word(a+k,0);
     for(const k of [0,2,4])word(b+k,65535);
     rigid=true;
   }
   H.damage(r,plan,level,true);
   return rigid;
 }
 // Stock lamp sockets are usually siblings of the plate. Move their glass
 // descendants by the same amount while retaining the local child poses.
 function moveLights(buffer,level,delta){
   const {inverse,mul,row}=H.math,rig=C.readRig(buffer),r=H.reader(buffer,rig.count);
   const moved=new Map(),parts=r.ref(32,8+112*r.w(52))+8;
   const physical=new Set(Array.from({length:r.w(52)},(_,j)=>r.w(parts+112*j+8)));
   let rigid=false;
   for(const b of rig.bones){
     if(!/^platelight(?:\d*|_[lr]s?)$/.test(b.name)||moved.has(b.index))continue;
     const family=rig.bones.slice(b.index,b.end);
     need(family.every(n=>/^platelight/.test(n.name)&&!physical.has(n.index)),
       '牌照灯与其他活动件共用支架，无法独立移动。');
     for(const node of family){
       const i=node.index,world=node.world.slice();
       delta.forEach((v,j)=>world[12+j]+=v);
       if(rest(r,level,node,world))rigid=true;
       if(i===b.index){
         const local=mul(world,inverse(rig.bones[node.parent].world)),point=row(local,3);
         r.set(r.bones+80*i+16,point);
         r.set(r.pose+64*i+48,point);
       }
       r.writeMat(r.inv+64*i,inverse(world));
       moved.set(i,world);
     }
   }
   const after=C.readRig(buffer);
   need(after.bones.every((b,i)=>near(b.world,moved.get(i)||rig.bones[i].world)),
     '牌照灯位置与牌面偏移不一致。');
   for(const i of moved.keys())H.damage(r,{joint:after.bones[i]},level,false);
   return {rigid,count:moved.size};
 }
 // Native subtrees occupy contiguous ranges. Keep unrelated siblings in
 // donor order and append the selected leaves to their new assemblies.
 function layout(rig,surfaces={}){
   const {bones,count}=rig,changed=new Map();
   for(const side of ['front','rear']){
     const key=surfaces[side];
     if(!key)continue;
     const plate=bones.find(b=>b.name==='plate_'+side[0]);
     need(plate&&plate.end===plate.index+1,'牌照不是独立末端关节。');
     if(C.plates.owner(rig,plate)===key)continue;
     const info=C.attachmentInfo(rig,key);
     need([side+'Lid',side+'Bumper','body'].includes(key)&&info.supported,
       '底车没有这个活动位置。请重新选择跟随对象。');
     const parent=key.endsWith('Lid')?H.socket(rig,key).joint.index:info.index;
     if(parent!==plate.parent)changed.set(plate.index,parent);
   }
   const children=bones.map(()=>[]),order=[],map=[],parents=[],ends=[];
   for(const b of bones)if(b.index&&!changed.has(b.index))children[b.parent].push(b.index);
   for(const [old,parent] of changed)children[parent].push(old);
   function visit(old,parent){
     const index=order.length;
     map[old]=index;order.push(old);parents.push(parent);
     for(const child of children[old])visit(child,index);
     ends[index]=order.length;
   }
   visit(0,-1);
   need(order.length===count,'牌位关节索引与原车不一致。');
   return {changed,order,map,parents,ends};
 }
 function permute(r,at,stride,order){
   const bytes=new Uint8Array(r.buffer,r.d.byteOffset+at,stride*order.length),before=bytes.slice();
   order.forEach((old,i)=>{
     if(i!==old)bytes.set(before.subarray(stride*old,stride*(old+1)),stride*i);
   });
 }
 function damage(r,rig,{changed,order,map,parents}){
   const {count,ref,w,word}=r,root=ref(160,112),small=ref(232,48);
   const a=ref(root+32,count*48,4),b=ref(small+32,count*8,2);
   const n=w(root+56),groups=ref(root+48,n*22,2);
   need(w(root+40)===count&&w(small+40)===count,'车损关节数量不符。');
   // A numbered plate has a full anchor in the parent's mesh group, but
   // no independent compact mesh group. Reproject only into that assembly.
   const cage=C._drawable.cage(r.buffer,rig);
   for(const [old,parent] of changed){
     const full=a+48*old,short=b+8*old,group=cage.byBone[parent];
     const flags=512|(w(a+48*parent)&2),point=r.vec(full+16);
     need(w(full+6)===65535&&[0,2,4].every(k=>w(short+k)===65535),'牌位车损定位格式无效。');
     // An authored point outside the receiving cage must stay rigidly
     // attached to the hinge. Never borrow cells from the former parent.
     word(full,flags);word(full+4,65535);word(full+8,65535);
     for(const k of [10,12,14])word(full+k,0);
     for(const cell of group?.cells||[]){
       const uvw=H.locate(cell.corners,point,[.5,.5,.5]);
       if(!uvw||C._drawable.cageError(cell,...point,...uvw)>.00005)continue;
       word(full,flags|1);word(full+4,w(b+8*parent));word(full+8,cell.id);
       uvw.forEach((v,i)=>word(full+10+2*i,v));
       break;
     }
   }
   for(let j=0;j<n;j++){
     const p=groups+j*22+12;
     need(w(p)<count,'车损定位超出表格范围。');
     word(p,map[w(p)]);
   }
   permute(r,a,48,order);permute(r,b,8,order);
   order.forEach((old,i)=>{
     const full=a+48*i,short=b+8*i,parent=rig.bones[old].parent&65535;
     need(w(full+2)===parent&&w(short+6)===parent,'车损父级与骨架不符。');
     word(full+2,parents[i]);word(short+6,parents[i]);
   });
 }
 function skeleton(r,rig,{changed,order,map,parents,ends}){
   const {count,ref,w,word}=r,sk=ref(ref(24,112)+24,112),table=ref(sk+64,count*2);
   const tree=spellings(r,sk),dir=directory(r,sk);
   need(tree.size===count&&new Set(Array.from(tree.values(),v=>v.index)).size===count&&
     Array.from(tree).every(([name,v])=>rig.bones[v.index]?.name.toLowerCase()===name.toLowerCase()),'牌位名称表长度不匹配。');
   for(const rec of tree.values())word(rec.address,map[rec.index]);
   for(const [k,i] of dir.entries)dir.entries.set(k,map[i]);
   dir.save();
   for(const [at,stride] of [[r.bones,80],[r.pose,64],[r.inv,64]])permute(r,at,stride,order);
   order.forEach((old,i)=>{
     const b=rig.bones[old],at=r.bones+80*i,end=ends[i],parent=parents[i];
     const sibling=end<count&&parents[end]===parent?end:65535;
     need(w(at+68)===(rig.bones[b.end]?.parent===b.parent?b.end:65535),'牌位关节索引与原车不一致。');
     word(at+64,(w(at+64)&~4096)|(end>i+1?4096:0));
     word(at+68,sibling);word(at+70,parent);word(table+i*2,parent);
     word(at+72,i);word(at+76,i);word(at+78,end);
     if(!changed.has(old))return;
     const {mul,inverse,quat,row}=H.math,pose=r.pose+64*i;
     const local=mul(b.world,inverse(rig.bones[changed.get(old)].world));
     const q=quat(local,r.vec(at,4)),basis=4*q[3]*q[3];
     r.set(at,q);r.set(at+16,row(local,3));r.writeMat(pose,local);
     r.set(pose+28,[basis]);r.set(pose+44,[1-basis]);
   });
   const actual=directory(r,sk).entries,names=spellings(r,sk);
   need(Array.from(tree).every(([name,v])=>names.get(name)?.index===map[v.index])&&
     Array.from(dir.entries).every(([k,v])=>actual.get(k)===v),'牌位关节索引与原车不一致。');
 }
 function relink(buffer,level,surfaces){
   const rig=C.readRig(buffer),plan=layout(rig,surfaces);
   if(!plan.changed.size)return plan;
   const r=H.reader(buffer,rig.count);
   C.plateDraws.relink(r,rig,plan);
   C.platePhysics.relink(r,rig,plan,level);
   if(level==='base')damage(r,rig,plan);
   skeleton(r,rig,plan);
   const after=C.readRig(buffer);
   need(after.bones.every((b,i)=>{
     const prior=rig.bones[plan.order[i]];
     return prior.name===b.name&&b.parent===plan.parents[i]&&b.end===plan.ends[i]&&near(prior.world,b.world);
   }),'牌位回读与选择不一致。');
   for(const [old,parent] of plan.changed){
     const joint=after.bones[plan.map[old]];
     need(joint.parent===plan.map[parent],'牌位回读与选择不一致。');
     H.damage(r,{joint},level,false);
   }
   return plan;
 }
 C.plateSockets={disable,rest,moveLights,layout,relink};
 // Some hinges turn the casing itself. Only infer this from matching steep
 // downward rest poses on both sides, never a housing name in isolation.
 function mechanism(rig){
   const housings=[],aims=[];
   let pivot=false;
   for(const side of ['l','r']){
     const name='headlight_'+side,light=rig?.bones?.find(b=>b.name===name);
     if(!light)continue;
     const link=rig.bones[light.parent],articulated=link?.name===name+'_parent';
     const shell=articulated?rig.bones[link.parent]:link;
     if(!shell||!['headlightcase_'+side+'f','headlightcase_'+side].includes(shell.name))continue;
     housings.push(shell.name);
     if(light.world)aims.push(light.world.slice(4,7));
     if(articulated){pivot=true;housings.push(link.name)}
   }
   if(aims.length===2&&aims.every(a=>a[2]<-.25)&&Math.abs(aims[0][2]-aims[1][2])<.05&&
      Math.abs(aims[0][1]-aims[1][1])<.05)pivot=true;
   return {housings,pivot};
 }
 function stationary(buffer,rig,build){
   const {housings,pivot}=mechanism(rig);
   if(!housings.length||!(build.fixedHeadlights??pivot))return false;
   // Leave the lamp and its lighting control intact. Remove only the
   // animation targets in the intermediate articulated casing.
   const previous=C.readRig(buffer);
   const count=disable(buffer,{housings});
   const actual=C.readRig(buffer);
   need(count>0&&housings.every(name=>!actual.bones.some(b=>b.name===name))&&
     previous.bones.every((b,i)=>!/^headlight_[lr]$/.test(b.name)||actual.bones[i].name===b.name),
     '前灯机构与灯面绑定回读不符。');
   return true;
 }
 C.headlights={mechanism,stationary};
})();
