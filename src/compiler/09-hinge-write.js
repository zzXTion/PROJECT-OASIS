// Only existing donor joints are retargeted. Leave draw-space coordinates
// unchanged and compensate direct children to preserve the closed assembly.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,H=C.hinges;
 const {xyz,need,near,row,apply,mul,inverse,quat,matrix}=H.math;
 function reader(buffer,count){
   const d=new DataView(buffer,16,new DataView(buffer).getUint32(8,true)-6);
   const u=i=>d.getUint32(i,true),w=i=>d.getUint16(i,true);
   function ref(i,n,alignment=8) {
     const at=u(i)-0x50000000;
     need(!u(i+4)&&at>=0&&at%alignment===0&&at+n<=d.byteLength,'骨骼或物理表越界。');
     return at;
   }
   const vec=(i,n=3)=>Array.from({length:n},(_,j)=>d.getFloat32(i+4*j,true));
   const mat=i=>matrix(xyz.map(j=>vec(i+16*j)),vec(i+48));
   const word=(i,x)=>d.setUint16(i,x,true);
   const set=(i,v)=>v.forEach((x,j)=>{need(Number.isFinite(x),'非法姿态。');d.setFloat32(i+4*j,x,true)});
   const writeMat=(i,m)=>{for(let j=0;j<4;j++)set(i+j*16,row(m,j))};
   const sk=ref(ref(24,112)+24,112);
   return {buffer,d,count,ref,w,u,vec,set,mat,word,writeMat,bones:ref(sk+40,80*count),
     pose:ref(sk+56,64*count),inv:ref(sk+48,64*count)};
 }
 function record(plan,rig){
   const p=H.socket(rig,plan.key);
   need(p.joint.index===plan.joint.index&&p.joint.name===plan.joint.name&&
        p.mesh.index===plan.mesh.index&&p.mesh.name===plan.mesh.name,'三档关节不一致。');
   if(plan.coupled)need(p.parent?.index===plan.parent.index&&H.coupled(p),'车门支架与门板的转轴不一致。');
   return {...plan,joint:p.joint,mesh:p.mesh,parent:p.parent};
 }
 function support(plan,rig){
   const joint=plan.parent;
   return {...plan,joint,parent:rig.bones[joint.parent]};
 }
 function labeled(key,fn){
   try{return fn()}catch(e){throw Error((key==='wingDrive'?'尾翼驱动':H.labels[key]||'部件')+'转轴 · '+e.message)}
 }
 function prepare(rig,frame,edits){
   const used=new Set();
   return Object.entries(edits||{}).map(([key,edit])=>labeled(key,()=>{
     const plan=H.resolve(rig,frame,key,edit);
     if(/Door$/.test(key))plan.coupled=H.coupled(plan);
     need(!used.has(plan.joint.index),'同一关节不能同时使用两条轴线。');
     used.add(plan.joint.index);
     return plan;
   }));
 }
 function verify(buffer,level,plans,original){
   const rig=C.readRig(buffer),r=reader(buffer,rig.count),moved=new Set();
   if(level==='base')H.verifyDamagePoints(r);
   for(const plan of plans)labeled(plan.key,()=>{
     const actual=record(plan,rig),b=actual.joint;
     moved.add(b.index);
     need(near(b.world,plan.world)&&near(row(b.world,plan.index),plan.axis),'成品旋转轴与设置不符。');
     // Both points must remain fixed under a rotation in the recovered
     // local frame. Test a finite excursion, not just zero-angle identity.
     const j=(plan.index+1)%3,k=(plan.index+2)%3;
     for(const scale of [-.5,.5]){
       const at=plan.pivot.map((x,i)=>x+scale*plan.axis[i]),p=apply(at,b.inverse);
       const turned=p.slice();turned[j]=-p[k];turned[k]=p[j];
       need(near(apply(turned,b.world),at,5e-5),'成品转轴有偏摆。');
     }
     H.physical(r,actual,level,false);
     if(actual.coupled){
       const mate=support(actual,rig);
       moved.add(mate.joint.index);
       H.physical(r,mate,level,false);
     }
   });
   if(original)need(rig.count===original.count&&rig.bones.every((b,i)=>moved.has(i)||near(b.world,original.bones[i].world)),
     '转轴改变了其他关节的闭合位置。');
   return rig;
 }
 function write(buffer,level,plans,sections){
   if(!plans.length)return buffer;
   const rig=C.readRig(buffer),out=buffer.slice(0),r=reader(out,rig.count);
   const targets=new Map();
   for(const plan of plans)labeled(plan.key,()=>{
     const actual=record(plan,rig),node=actual.joint;
     need(near(plan.joint.world,node.world),'参考关节已改变，请重新选择底车。');
     need(sections.some(s=>s.bone>=node.index&&s.bone<node.end),
       '这档没有绑定到转轴的分件。请在活动部件中绑定，或恢复参考车转轴。');
     H.physical(r,actual,level,true,sections);
     targets.set(node.index,plan.world);
     if(actual.coupled){
       const mate=support(actual,rig);
       need(!targets.has(mate.joint.index),'同一关节不能同时使用两条轴线。');
       H.physical(r,mate,level,true,sections);
       targets.set(mate.joint.index,plan.world);
     }
   });
   for(const node of rig.bones){
     if(!targets.has(node.index)&&!targets.has(node.parent))continue;
     const i=node.index,world=targets.get(i)||node.world;
     const parent=targets.get(node.parent)||rig.bones[node.parent].world;
     const local=mul(world,inverse(parent)),at=r.bones+80*i;
     r.set(at,quat(local,r.vec(at,4)));
     r.set(at+16,row(local,3));
     r.writeMat(r.pose+i*64,local);
     if(targets.has(i))r.writeMat(r.inv+i*64,inverse(world));
   }
   verify(out,level,plans,rig);
   return out;
 }
 Object.assign(H,{prepare,write,verify,reader});
})();
