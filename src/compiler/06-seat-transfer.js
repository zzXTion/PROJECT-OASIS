// The game animates the slider for each driver. Keep its stock rest pose
// and fit the seat hulls first. Their safe travel is not the travel of
// the individual sitting, recline and accessory pivots inside those hulls.
// Never translate a chassis cell, a shared region or a cell with mesh weights.
(()=>{
 'use strict';
 const V=globalThis.VW,C=V.compiler,A=C.seatAnchors;
 const need=ok=>{if(!ok)throw Error('座椅联动回读不一致。请恢复乘员位置或更换参考车。')};
 const position=b=>b.world.slice(12,15);
 const add=(p,v)=>p.map((x,i)=>x+v[i]);
 const levelOf=file=>file.name.endsWith('_hi.zft')?'hi':file.name.endsWith('_mid.zft')?'mid':'base';
 function chain(rig,b){
   const parent=rig.bones[b.parent];
   const rail=parent?.name.endsWith('_mover')?parent:rig.bones[parent?.parent];
   const side=/^seat_base_([lr]f)_mover$/.exec(rail?.name)?.[1];
   if(!side||rail.parent<0||b.index<rail.index||b.index>=rail.end)return;
   const accepted=new Set([rail.name,b.name,'mod_'+b.name+'_attach','seat_base_'+side,
     'seat_recline_'+side+'_mover','seat_back_'+side]);
   const nodes=rig.bones.slice(rail.index,rail.end);
   if(nodes.every(x=>accepted.has(x.name)))return nodes;
 }
 function usedCells(tiers){
   const used=new Set();
   for(const {buffer} of tiers){
     const {gpu,draws}=V.native.fragment.layout(buffer);
     for(const {vb} of draws){
       const w=vb.fields[17];
       if(!w)continue;
       if(w.width!==8||w.format!==66)return null;
       for(let i=0;i<vb.n;i++){
         const cell=gpu.getUint16(w.offset+8*i,true);
         if(cell<32768)used.add(cell);
       }
     }
   }
   return used;
 }
 function tables(base,tiers){
   const {rig,buffer}=base,r=C.hinges.reader(buffer,rig.count),{ref,w}=r;
   const root=ref(160,112),full=ref(root+32,48*rig.count,4),small=ref(ref(232,48)+32,8*rig.count,2);
   const rows=ref(root+48,w(root+56)*22,2),points=ref(root+64,w(root+72)*12,4);
   const {cells}=C._drawable.cage(buffer,rig);
   const group=b=>w(full+48*b.index+4);
   let weights;
   function independent(id,members){
     if(id>=w(root+56))return;
     const g=rows+22*id;
     if(!members.has(w(g+12))||rig.bones.some(b=>(group(b)===id||w(small+8*b.index)===id)&&!members.has(b.index)))return;
     const first=w(g+10),end=first+w(g+8),start=w(g+6),last=start+w(g+4);
     if(weights===undefined)weights=usedCells(tiers);
     if(!weights||!cells.slice(first,end).every(c=>!weights.has(c.id)))return;
     for(const cell of cells){
       if(cell&&cell.nodes.some(k=>(cell.id>=first&&cell.id<end)!==(k>=start&&k<last)))return;
     }
     return Array.from({length:last-start},(_,i)=>points+(i+start)*12);
   }
   function privateGroups(chain){
     const members=new Set(chain.map(x=>x.index)),groups=new Map();
     // A group may be used only by a mesh or as the other half of an
     // owner pair. Looking at the locator's anchor alone misses the backrest.
     for(let id=0;id<w(root+56);id++){
       const g=rows+22*id,owner=w(g+12);
       if(!members.has(owner)||groups.has(id))continue;
       const vertices=independent(id,members);
       if(!vertices?.length)continue;
       const other=w(g+20);
       if(other!==65535){
         const mate=rows+22*other;
         if(other>=w(root+56)||w(mate+20)!==id||w(mate+12)!==owner)continue;
         const twin=independent(other,members);
         if(!twin?.length)continue;
         groups.set(other,twin);
       }
       groups.set(id,vertices);
     }
     return groups;
   }
   return {r,full,group,privateGroups};
 }
 function planLink(plan,base,t){
   const {rig}=base,b=A.locator(rig,plan.key),chainBones=chain(rig,b);
   if(!chainBones)return;
   const H=C.hinges,requested=H.math.sub(plan.to,plan.from);
   const groups=t.privateGroups(chainBones);
   // The rail's own anchor stays in the chassis. The private regions it
   // owns describe the child assembly, which still follows rail animation.
   need(!groups.has(t.group(chainBones[0])));
   const project=H.seatProjection(t.r,groups);
   const children=chainBones.slice(1).map(joint=>{
     const group=t.group(joint);
     const accepts=groups.has(group)?null:H.damage(t.r,{joint},'base',false,true);
     return {joint,group,accepts};
   });
   function fit(fraction){
     const delta=requested.map(x=>x*fraction),nodes=[];
     for(const {joint,group,accepts} of children){
       const pivot=add(position(joint),delta);
       if(accepts&&!accepts(pivot))return;
       const world=joint.world.slice();world.splice(12,3,...pivot);
       nodes.push({joint,pivot,world,group});
     }
     const bindings=project(delta);
     if(!bindings)return;
     return {nodes,groups,delta,bindings,plan,partial:fraction<1};
   }
   const exact=fit(1);
   if(exact)return exact;
   // Never partially translate a shared or mesh-weighted region.
   if(!groups.size||children.some(n=>n.accepts))return;
   let lo=0,hi=1,best;
   for(let step=0;step<13;step++){
     const mid=(lo+hi)/2,candidate=fit(mid);
     if(candidate){lo=mid;best=candidate}else hi=mid;
   }
   // Reserve half a millimetre from the edge of the binding volume.
   if(!best||Math.hypot(...best.delta)<.001)return;
   return fit(lo-.0005/Math.hypot(...requested));
 }
 function physicalBones(r){
   const {ref,w}=r,count=w(52),parts=ref(32,8+112*count)+8,physical=new Set();
   for(let i=0;i<count;i++)if(w(parts+112*i+18)<w(parts+112*i+20))physical.add(w(parts+112*i+8));
   return physical;
 }
 // A low seat can run out of room at a single bottom corner. Never
 // extend the chassis through the road. Use each pivot's remaining
 // range in its own translated cell, measured on the finished base tier.
 function fitPivots(r,rig,links){
   const H=C.hinges,{sub}=H.math;
   for(const link of links){
     const {plan,nodes,delta,partial}=link;
     if(!partial)continue;
     const rest=sub(sub(plan.to,plan.from),delta);
     if(rest[2]>=-.001)continue;
     const pairs=new Map();
     for(const {joint,group} of nodes){
       if(joint.index===plan.index)continue;
       const bone=rig.bones[joint.index];
       if(!link.groups.has(group))continue;
       // The recline hinge and its backrest must retain their common axis.
       const part=/^seat_(back|recline)_/.test(bone.name)?'back':
         /^seat_base_/.test(bone.name)?'base':'mount';
       if(!pairs.has(part))pairs.set(part,[]);
       const fits=H.damage(r,{joint:bone},'base',false,true);
       pairs.get(part).push({bone,fits});
     }
     const pivots=new Map(),travel={};
     for(const [key,items] of pairs){
       const fits=t=>items.every(({bone,fits})=>fits(add(position(bone),rest.map(x=>x*t))));
       let lo=0,hi=1;
       if(fits(1))lo=1;
       else{
         for(let i=0;i<15;i++){
           const mid=(lo+hi)/2;
           if(fits(mid))lo=mid;else hi=mid;
         }
         lo=Math.max(0,lo-.0005/Math.hypot(...rest));
       }
       if(!fits(lo))lo=0;
       const extra=rest.map(x=>x*lo);
       travel[key]=add(delta,extra);
       if(lo>0)for(const {bone} of items)pivots.set(bone.index,add(position(bone),extra));
     }
     if(pivots.size){link.pivots=pivots;link.travel=travel}
   }
 }
 function applyPivots(r,rig,level,links,physical){
   const H=C.hinges,{mul,inverse,row,near}=H.math,changed=new Map();
   for(const {pivots,nodes} of links){
     if(!pivots)continue;
     for(const n of nodes){
       const i=n.joint.index,joint=rig.bones[i],pivot=pivots.get(i);
       if(!pivot&&!changed.has(joint.parent))continue;
       const world=joint.world.slice();
       if(pivot){
         world.splice(12,3,...pivot);
         const solve=physical.has(i)?H.physical:H.damage;
         solve(r,{joint,pivot,world,followCollision:false,seatOffset:true},level,true);
       }
       // The occupant already has the exact requested world position.
       // Rebase it under the new seat pivot without applying the edit twice.
       const parent=changed.get(joint.parent)||rig.bones[joint.parent].world;
       const xyz=row(mul(world,inverse(parent)),3);
       r.set(r.bones+i*80+16,xyz);r.set(r.pose+i*64+48,xyz);
       r.set(r.inv+i*64+48,row(inverse(world),3));
       changed.set(i,world);
     }
   }
   if(!changed.size)return;
   for(const joint of C.readRig(r.buffer).bones){
     const i=joint.index;
     need(near(joint.world,changed.get(i)||rig.bones[i].world));
     if(changed.has(i))(physical.has(i)?H.physical:H.damage)(r,{joint},level,false);
   }
 }
 function transferTier(tier,links,single,tables){
   const {buffer,rig,level}=tier,H=C.hinges,{near,row,inverse,mul}=H.math;
   const result=single.length?A.write(buffer,level,single):buffer;
   const r=H.reader(result,rig.count),physical=physicalBones(r);
   const moved=new Map(),isBase=level==='base',pointEdits=[];
   for(const {nodes,groups,delta,bindings} of links){
     for(const n of nodes){
       const i=n.joint.index,joint=rig.bones[i];
       need(joint.name===n.joint.name&&joint.parent===n.joint.parent&&near(joint.world,n.joint.world)&&!moved.has(i));
       const carried=isBase&&groups.has(n.group);
       // First check the original cells against the source bind pose. A
       // translated private region retains its original UVW coordinates.
       const pivot=carried?position(joint):n.pivot;
       const solve=physical.has(i)?H.physical:H.damage;
       solve(r,{joint,pivot,world:n.world,followCollision:true},level,true);
       if(carried)r.set(tables.full+i*48+16,n.pivot);
       const parent=moved.get(joint.parent)||rig.bones[joint.parent].world;
       const local=mul(n.world,inverse(parent)),xyz=row(local,3);
       r.set(r.bones+i*80+16,xyz);r.set(r.pose+i*64+48,xyz);
       r.set(r.inv+i*64+48,row(inverse(n.world),3));
       moved.set(i,n.world);
     }
     if(isBase){
       for(const [at,values] of bindings)values.forEach((v,j)=>r.word(at+2*j,v));
       for(const vertices of groups.values()){
         for(const addr of vertices)pointEdits.push([addr,add(r.vec(addr),delta)]);
       }
     }
   }
   if(pointEdits.length)H.damagePoints(r,pointEdits);
   else if(isBase)H.verifyDamagePoints(r);
   const actual=C.readRig(result);
   for(const joint of actual.bones){
     const target=moved.get(joint.index);
     if(!target){
       if(!single.some(p=>p.index===joint.index))need(near(joint.world,rig.bones[joint.index].world));
       continue;
     }
     need(near(joint.world,target));
     const verify=physical.has(joint.index)?H.physical:H.damage;
     verify(r,{joint},level,false);
   }
   const remainder=links.filter(x=>x.partial).map(({plan})=>({
     ...plan,from:position(actual.bones[plan.index])
   }));
   return remainder.length?A.write(result,level,remainder):result;
 }
 async function readTiers(files){
   const tiers=await Promise.all(files.filter(f=>f.name.endsWith('.zft')).map(async file=>{
     const buffer=await file.arrayBuffer();
     return {file,level:levelOf(file),buffer,rig:C.readRig(buffer)};
   }));
   need(tiers.length===3&&new Set(tiers.map(t=>t.level)).size===3);
   return tiers;
 }
 async function transfer(files,plans,animation=false){
   const H=C.hinges,{near}=H.math;
   const tiers=await readTiers(files);
   const base=tiers.find(t=>t.level==='base');
   for(const {rig} of tiers)for(const p of plans){
     const node=A.locator(rig,p.key);
     need(node&&node.index===p.index&&node.parent===p.parent&&near(position(node),p.from));
   }
   if(animation)return plans.map(plan=>({plan,mode:'animation'}));
   const t=tables(base,tiers),links=[],single=[],rigid=new Set();
   const report=plans.map(plan=>{
     const link=planLink(plan,base,t);
     if(link)links.push(link);else single.push(plan);
     return {plan,mode:link?'linked':'locator',regions:link?.groups.size,
       travel:link?.delta,partial:!!link?.partial};
   });
   // File.arrayBuffer() returned private copies. Commit the replacement
   // files only once every tier and both occupants have passed readback.
   for(const tier of [base,...tiers.filter(t=>t!==base)]){
     const buffer=transferTier(tier,links,single,t),{file,level}=tier;
     if(links.some(l=>l.partial)){
       const rig=C.readRig(buffer),r=H.reader(buffer,rig.count);
       if(level==='base')fitPivots(r,rig,links);
       applyPivots(r,rig,level,links,physicalBones(r));
     }
     const rig=A.verify(buffer,level,plans,rigid);
     if(level==='base')verifyProjection(H.reader(buffer,rig.count),rig,plans.map(p=>p.key));
     tier.out=new File([buffer],file.name,{type:file.type,lastModified:0});
   }
   for(const tier of tiers)files[files.indexOf(tier.file)]=tier.out;
   for(const row of report){
     row.rigid=rigid.has(row.plan.key);
     row.pivotTravel=links.find(l=>l.plan===row.plan)?.travel;
   }
   return report;
 }
 function verifyProjection(r,rig,keys){
   const owners=new Set();
   for(const key of keys){
     const b=A.locator(rig,key);
     if(b)for(const joint of chain(rig,b)||[b])owners.add(joint.index);
   }
   C.hinges.verifySeatProjection(r,owners);
 }
 // A data-only share has no source model. Recover only a proven, uniform
 // legacy translation. The verified donor supplies the unedited reference.
 // Work on private copies and return a candidate, never edit a live install.
 async function repairLegacy(files,donor,levels){
   const H=C.hinges,{near,sub}=H.math,tiers=await readTiers(files);
   const base=tiers.find(t=>t.level==='base'),{rig,buffer}=base,r=H.reader(buffer,rig.count);
   const stale=[];
   for(const key of Object.keys(A.names)){
     const b=A.locator(rig,key),members=b&&chain(rig,b);
     if(!members)continue;
     try{verifyProjection(r,rig,[key])}catch{stale.push({key,b,members})}
   }
   if(!stale.length)return null;
   H.verifyDamagePoints(r);
   const templates=await C.stockTemplates(levels,donor);
   const raw=await templates.find(f=>f.name===donor+'.zft').arrayBuffer();
   const stock=C.readRig(raw),original=H.reader(raw,stock.count);
   need(stock.count===rig.count);
   const t=tables(base,tiers),reverse=[],offsets={};
   const root=original.ref(160,128),count=original.w(root+72);
   const points=original.ref(root+64,12*count,4),rows=original.ref(root+48,original.w(root+56)*22,2);
   for(const {key,b,members} of stale){
     const ref=A.locator(stock,key),rail=members[0];
     need(ref&&ref.index===b.index&&near(rail.world,stock.bones[rail.index].world));
     const delta=sub(position(ref),position(b)),groups=t.privateGroups(members);
     need(groups.size>0&&Math.hypot(...delta)>.0002);
     for(const [id,vertices] of groups){
       const g=rows+22*id,start=original.w(g+6);
       need(id<original.w(root+56)&&original.w(g+4)===vertices.length&&start+vertices.length<=count);
       for(const [i,addr] of vertices.entries())
         need(near(add(r.vec(addr),delta),original.vec(points+12*(start+i))));
     }
     const nodes=members.slice(1).map(joint=>{
       const before=stock.bones[joint.index],group=t.group(joint);
       need(before.name===joint.name&&before.parent===joint.parent&&groups.has(group)&&
         near(before.world.slice(0,12),joint.world.slice(0,12))&&
         near(position(before),add(position(joint),delta)));
       return {joint,group,pivot:position(before),world:before.world};
     });
     reverse.push({nodes,groups,delta,bindings:[]});
     offsets[key]=delta.map(v=>Math.round(-1000*v)/1000);
     need(near(offsets[key],delta.map(v=>-v)));
   }
   const candidate=files.slice();
   for(const tier of tiers){
     const restored=transferTier(tier,reverse,[],t);
     candidate[files.indexOf(tier.file)]=new File([restored],tier.file.name,{lastModified:0});
   }
   const report=await transfer(candidate,A.prepare(stock,offsets));
   await C.motionCheck.verify(candidate,stock);
   return {files:candidate,report};
 }
 Object.assign(A,{transfer,chain,verifyProjection,repairLegacy});
})();
