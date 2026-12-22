// Audit the actual files after every editor (including plates and seats)
// has finished. Decode the compact damage block independently of the writer.
(()=>{
 'use strict';
 const C=globalThis.VW.compiler,H=C.hinges;
 const check=(ok,joint)=>H.math.need(ok,(joint?joint.name+' · ':'')+
   '两份车损数据与关节位置不一致。请使用原工程重新制作车辆。');
 function decode(r){
   const {ref,w,u,count,vec}=r;
   const full=ref(160,112),short=ref(232,48),rows=ref(full+32,count*48,4);
   const packed=ref(short+16,16*w(short+24),16),points=u(packed+8),cells=u(packed+12);
   check(w(full+40)===count&&w(short+24)===2+points+cells&&u(packed+16)===2&&u(packed+20)===2+points);
   const start=packed+32,index=start+16*points;
   return joint=>{
     const a=rows+joint.index*48,id=w(a+8);
     if(id===65535)return vec(a+16);
     check(id<cells,joint);
     const coeff=[10,12,14].map(k=>w(a+k)/65535),p=[0,0,0];
     for(let corner=0;corner<8;corner++){
       const node=w(index+16*id+corner*2);
       check(node<points,joint);
       const v=vec(start+16*node);
       const weight=coeff.reduce((s,t,i)=>s*(corner&(4>>i)?t:1-t),1);
       for(let j=0;j<3;j++)p[j]+=weight*v[j];
     }
     return p;
   };
 }
 async function verify(files,original,targets){
   const tiers=files.filter(f=>f.name.endsWith('.zft'));
   const base=tiers.find(file=>['_mid','_hi'].every(suffix=>
     tiers.some(f=>f.name===file.name.slice(0,-4)+suffix+'.zft')));
   check(tiers.length===3&&base);
   const read=async file=>{
     const buffer=await file.arrayBuffer(),rig=C.readRig(buffer);
     check(rig.count===original.count);
     return {rig,r:H.reader(buffer,rig.count)};
   };
   const {r,rig}=await read(base),changed=[];
   const plan=targets&&Object.keys(targets).length?C.plateSockets.layout(original,targets):null;
   const priorOf=i=>original.bones[plan?plan.order[i]:i];
   H.verifyDamagePoints(r);
   const seats=Object.keys(C.seatAnchors.names).filter(key=>{
     const b=C.seatAnchors.locator(rig,key);
     return b&&!H.math.near(b.world,priorOf(b.index).world,1e-6);
   });
   C.seatAnchors.verifyProjection(r,rig,seats);
   // A gullwing can contain the roof above the driver's head. Its own
   // rest cell can be correct even if the mount rebuilds at the old pivot.
   const doors=['leftDoor','rightDoor'].filter(key=>{
     if(!C.attachmentInfo(rig,key).supported)return false;
     const {joint,parent}=H.socket(rig,key);
     return /^door_droop_[dp]side_f$/.test(parent?.name)&&
       [joint,parent].some(b=>!H.math.near(b.world,priorOf(b.index).world,1e-6));
   });
   if(doors.length)H.verifyDoorProjection(r,rig,doors);
   const reconstruct=decode(r);
   for(const b of rig.bones){
     const prior=priorOf(b.index);
     // Disabling a plate socket or a pop-up lamp deliberately renames
     // animation targets. Compare by index and parent against the donor,
     // and require the final names to match across all three exported tiers.
     check(b.parent===(plan?plan.parents[b.index]:prior.parent),b);
     if(plan&&(!/^(?:plate_[rf]|platelight|headlightcase_|headlight_[lr]_parent)/.test(prior.name)||
       plan.changed.has(prior.index)))check(b.name===prior.name,b);
     if(!plan?.changed.has(prior.index)&&H.math.near(b.world,prior.world,1e-6))continue;
     H.damage(r,{joint:b},'base',false);
     const point=reconstruct(b),rest=b.world.slice(12,15);
     check(H.math.near(point,rest,.00008),b);
     changed.push(b);
   }
   // Also reject a stale base file with two matching edited higher tiers.
   for(const file of tiers){
     if(file===base)continue;
     const {rig:other}=await read(file);
     for(const b of rig.bones){
       const x=other.bones[b.index];
       check(x.name===b.name&&x.parent===b.parent&&H.math.near(x.world,b.world),b);
     }
   }
   return changed.map(b=>b.name);
 }
 C.motionCheck={decode,verify};
})();
