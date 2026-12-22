// An axis edit keeps the closed panel fixed. Moving an assembly translates
// its attached hulls with their local poses intact.
(() => {
 'use strict';
 const H=globalThis.VW.compiler.hinges;
 const {xyz,need,near,dot,sub,cross,row,mul,inverse,quat,transform}=H.math;
 function collisions(r,plan,write){
   const {ref,w,u,vec,set,mat}=r,node=plan.joint;
   const n=w(52),slots=w(54);
   need(n>0&&n<=2048&&slots>0&&slots<=4096,'物理部件数量异常。');
   const parts=ref(32,8+112*n)+8,table=ref(40,80*slots);
   need(parts>=16&&u(parts-16)===n,'物理部件表长度不符。');
   const comp=ref(ref(16,40)+32,168),shapes=ref(comp+112,8*slots);
   const xf=ref(comp+120,64*slots);
   need(w(comp+152)===slots&&w(comp+154)===slots&&xf===ref(comp+128,64*slots),'不支持该碰撞姿态表。');
   let linked=0;
   for(let i=0;i<n;i++){
     const p=parts+i*112;
     if(w(p+8)!==node.index)continue;
     const start=w(p+18),end=w(p+20);
     need(u(p)===u(r.bones+node.index*80+28)&&start<=end&&end<=slots,'物理部件与关节编号不一致。');
     for(let slot=start;slot<end;slot++){
       const a=table+slot*80,world=mat(xf+64*slot);
       need(w(a+72)===i&&w(a+74)===slot&&ref(a+48,112)===ref(shapes+8*slot,112),'碰撞边界与活动件不对应。');
       const prior=vec(a,4),local=transform(prior,vec(a+16));
       need(near(mul(local,node.world),world,4e-5),'碰撞体的静止位置与关节不一致。');
       if(write&&plan.followCollision){
         const shape=ref(a+48,112),at=xf+64*slot;
         need(w(shape+18)===slot&&r.d.getUint8(shape+16)===4&&
           near(node.world.slice(0,12),plan.world.slice(0,12)),'座椅碰撞槽与关节不符。');
         const tree=()=>globalThis.VW.compiler.steering.hierarchy(r,comp,slots,slot,shape,at,{assembly:true});
         const next=mul(local,plan.world),move=tree();
         // Retain the original basis and native fourth words. Refit the
         // actual float32 position, then re-read both tree and joint link.
         if(!near(row(world,3),row(next,3),1e-7)){
           set(at+48,row(next,3));
           move(vec(at+48));
           tree();
         }
         need(near(next,mat(at),4e-5),'调整后碰撞体发生偏移。');
       }else if(write){
         const update=mul(world,inverse(plan.world)),nextQ=quat(update,prior),nextXYZ=row(update,3);
         if(plan.seatOffset&&u(160))H.syncDamageCollision(r,slot,prior,vec(a+16),nextQ,nextXYZ);
         set(a,nextQ);set(a+16,nextXYZ);
         need(near(mul(transform(vec(a,4),vec(a+16)),plan.world),world,4e-5),'调整后碰撞体发生偏移。');
       }
       linked++;
     }
   }
   need(linked||plan.key==='wing'||plan.key==='wingDrive','找不到对应碰撞体，无法安全调整。');
   return linked;
 }
 // Damage-cell corner order is z + 2*y + 4*x. Decode in double precision
 // and quantize only the final answer, checking the *stored* rest error.
 function evaluate(c,t){
   const p=[0,0,0],jac=[[0,0,0],[0,0,0],[0,0,0]];
   for(let i=0;i<8;i++){
     const signs=[i&4?1:-1,i&2?1:-1,i&1?1:-1],a=t.map((x,j)=>signs[j]===1?x:1-x);
     for(const j of xyz){
       const v=c[i][j];
       p[j]+=v*a[0]*a[1]*a[2];
       for(const k of xyz)jac[k][j]+=v*signs[k]*a[(k+1)%3]*a[(k+2)%3];
     }
   }
   return {p,jac};
 }
 function locate(c,target,seed){
   if(xyz.some(i=>target[i]<Math.min(...c.map(p=>p[i]))-.00005||target[i]>Math.max(...c.map(p=>p[i]))+.00005))return;
   for(const init of [seed,[.5,.5,.5]]){
     let t=init;
     for(let k=0;k<20;k++){
       const {p,jac}=evaluate(c,t),err=sub(target,p);
       if(Math.hypot(...err)<1e-7)break;
       const det=dot(jac[0],cross(jac[1],jac[2]));
       if(Math.abs(det)<1e-12)break;
       t=t.map((v,j)=>Math.max(-.05,Math.min(1.05,v+dot(err,cross(jac[(j+1)%3],jac[(j+2)%3]))/det)));
     }
     const q=t.map(v=>Math.round(65535*Math.max(0,Math.min(1,v))));
     if(Math.hypot(...sub(evaluate(c,q.map(x=>x/65535)).p,target))<=.00005)return q;
   }
 }
 // Only an independent, unskinned droop cage with one hinge can extend.
 // Never rewrite another panel, a shared node or a collision hull.
 function support(r,plan,parts,tables,group){
   const {w,vec,count}=r,{slots,small,groups,points,cells}=tables;
   const {joint,axis,pivot,key}=plan,side=key==='leftDoor'?-1:1;
   if(!/Door$/.test(key)||Math.abs(axis[1])<.6||Math.abs(axis[2])>.45||!parts||
      !/^door_droop_[dp]side_f$/.test(plan.parent?.name)||plan.parent.index!==joint.parent||
      parts.some(s=>s.bone===joint.parent))return;
   const g=groups.at+22*group,start=w(g+6),end=start+w(g+4),first=w(g+10),last=first+w(g+8);
   if(w(g+12)!==joint.parent||start>=end||end>points.n)return;
   const other=w(g+20),paired=other!==65535,mate=groups.at+22*other;
   if(paired&&(other>=groups.n||other===group||w(mate+20)!==group||w(mate+12)!==joint.parent||
     w(mate+4)!==w(g+4)||w(mate+8)!==w(g+8)))return;
   for(let i=0;i<count;i++){
     if(i!==joint.index&&w(slots.at+48*i+4)===group)return;
     if(i!==joint.parent&&w(small.at+8*i)===group)return;
     if(paired&&(w(slots.at+48*i+4)===other||w(small.at+8*i)===other))return;
   }
   for(let i=0;i<cells.n;i++)for(let j=0;j<8;j++){
     const v=w(cells.at+32*i+2*j);
     if((i>=first&&i<last)!==(v>=start&&v<end))return;
     if(paired&&((i>=w(mate+10)&&i<w(mate+10)+w(mate+8))!==(v>=w(mate+6)&&v<w(mate+6)+w(mate+4))))return;
   }
   const cloud=Array.from({length:end-start},(_,j)=>vec(points.at+12*(start+j)));
   const xs=cloud.map(p=>side*p[0]),outer=Math.max(...xs),inner=Math.min(...xs);
   const x=pivot[0]*side,z=cloud.map(p=>p[2]);
   if(!(inner>0&&outer>inner&&x>0&&x<outer&&pivot[2]>Math.max(...z)*.35))return;
   // Keep the existing reach and centreline limits. A uniform stretch
   // would strand panel corners outside the mount and shift the roof.
   if(x<.005||outer-x>1.6*(outer-inner))return;
   return H.extendDoor(r,plan,paired?[group,other]:[group],points);
 }
 function damage(r,plan,level,write,inspect=false,parts){
   const {ref,w,u,vec,set,word,count}=r,node=plan.joint;
   if(level!=='base'){
     need((level==='mid'||level==='hi')&&!u(160)&&!u(164)&&!u(232)&&!u(236),'中近景含额外车损数据。');
     return;
   }
   const root=ref(160,112),compact=ref(232,48);
   function array(at,width){
     const n=w(at+8);
     need(n&&w(at+10)>=n,'车损表长度错误。');
     // The group's 22-byte rows and compact anchor words have ushort
     // alignment, unlike the SSE pose and point arrays.
     return {n,at:ref(at,width*n,width===22||width===8?2:4)};
   }
   const slots=array(root+32,48),small=array(compact+32,8);
   need(slots.n===count&&small.n===count,'车损关节数量不符。');
   const a=slots.at+node.index*48,short=small.at+node.index*8;
   need(w(a+2)===node.parent&&w(short+6)===node.parent,'车损父级与骨架不符。');
   const oldQ=vec(a+32,4);
   need(near(transform(oldQ,vec(a+16)),node.world,4e-5),'车损初始姿态与骨架不一致。');
   const group=w(a+4),cell=w(a+8);
   need(!!(w(a)&1)===(cell!==65535)&&(cell===65535)===(group===65535),'车损单元缺失或意外启用。');
   if(cell!==65535){
     const groups=array(root+48,22),points=array(root+64,12),cells=array(root+96,32);
     need(group<groups.n&&cell<cells.n,'车损定位超出表格范围。');
     const g=groups.at+group*22,first=w(g+10),n=w(g+8);
     need(n&&first+n<=cells.n&&cell>=first&&cell<first+n,'关节不属于指定的车损区域。');
     function corners(id){
       return Array.from({length:8},(_,i)=>{
         const index=w(cells.at+32*id+2*i);
         need(index<points.n,'车损单元顶点越界。');
         return vec(points.at+index*12);
       });
     }
     const t=xyz.map(i=>w(a+10+2*i)/65535);
     const original=corners(cell);
     need(near(evaluate(original,t).p,row(node.world,3),.00008),'原车车损锚点无法复原。');
     // Both the optional door preview and the writer must use this joint's
     // own cells, with the same quantization and rest-position tolerance.
     function anchor(point){
       let id=cell,uvw=locate(original,point,t);
       for(let j=first;!uvw&&j<first+n;j++){
         if(j===cell)continue;
         id=j;uvw=locate(corners(id),point,t);
       }
       return {id,uvw};
     }
     const origin=row(node.world,3);
     const extend=pivot=>support(r,pivot?{...plan,pivot}:plan,parts,{slots,small,groups,points,cells},group);
     if(inspect)return point=>near(origin,point,1e-7)||!!anchor(point).uvw||
       !!extend(point);
     if(write&&!near(origin,plan.pivot,1e-7)){
       const direct=anchor(plan.pivot);
       const {id,uvw,commit}=direct.uvw?direct:extend()||direct;
       need(uvw,'转轴超出了原车的车损区域。请把轴移近原铰链，或恢复参考车转轴。');
       commit?.();
       word(a+8,id);uvw.forEach((v,i)=>word(a+10+i*2,v));
     }
   }
   if(inspect)return ()=>true;
   if(!write&&/Door$/.test(plan.key)&&/^door_droop_[dp]side_f$/.test(plan.parent?.name))
     H.verifyDoorLinks(r,[plan]);
   if(write){
     set(a+16,plan.pivot);set(a+32,quat(plan.world,oldQ));
   }
 }
 // A door and its droop support have independent physics and damage cells.
 // Only couple matching front-door pairs that originally share a full basis.
 // A bare chassis or a deliberately offset support must never be retargeted.
 function coupled({joint,parent,key}){
   return /Door$/.test(key)&&/^door_[dp]side_f$/.test(joint.name)&&
     parent?.name===joint.name.replace('door_','door_droop_')&&parent.index===joint.parent&&
     parent.parent>=0&&near(parent.world,joint.world);
 }
 function doorCheck(r,plan,parts){
   const panel=damage(r,plan,'base',false,true,parts);
   if(!plan.coupled)return panel;
   const mount=damage(r,{...plan,joint:plan.parent,parent:null},'base',false,true);
   return point=>mount(point)&&panel(point);
 }
 // Probe a parallel translation towards the original hinges. Return the
 // displacement for the first door only. Its mate must be reflected again,
 // never shifted independently. The original buffers are read-only here.
 function doorFit(r,plans,parts){
   const reflect=([x,y,z])=>[-x,y,z];
   const checks=plans.map(p=>doorCheck(r,p,parts));
   const outside=plans.filter((p,i)=>!checks[i](p.pivot)).map(p=>p.label);
   if(!outside.length)return null;
   const [a,b]=plans.map(p=>sub(row(p.joint.world,3),p.pivot));
   const back=b?reflect(b):a,delta=a.map((x,i)=>(x+back[i])/2);
   // Only movement perpendicular to the line changes its position.
   const axis=plans[0].axis,along=dot(axis,delta);
   const shift=delta.map((x,i)=>x-along*axis[i]),opposite=reflect(shift);
   const valid=t=>plans.every((p,i)=>checks[i](p.pivot.map((x,j)=>x+t*(i?opposite:shift)[j])));
   for(let step=1;step<=32;step++){
     let hi=step/32,lo=(step-1)/32;
     if(!valid(hi))continue;
     for(let j=0;j<10;j++){
       const mid=(hi+lo)/2;
       if(valid(mid))hi=mid;else lo=mid;
     }
     const inset=Math.min(1,hi+.002/Math.hypot(...shift));
     const t=valid(inset)?inset:hi;
     return {outside,shift:shift.map(x=>t*x)};
   }
   return {outside};
 }
 H.doorFit=doorFit;
 // The user chose an infinite rotation line. Where the closest point to
 // the stock pivot misses a tapered cage, slide the *origin* along that
 // exact line. Use this one result in all three levels, including preview.
 H.anchorDoors=async(plans,files,parts)=>{
   const doors=plans.filter(p=>/Door$/.test(p.key));
   if(!doors.length)return;
   const base=Array.from(files).find(f=>!/_(hi|mid)\.zft$/i.test(f.name));
   need(base,'请重新读取三档参考车模型。');
   const buf=await base.arrayBuffer(),rig=globalThis.VW.compiler.readRig(buf);
   const r=H.reader(buf,rig.count);
   for(const plan of doors){
     plan.coupled=coupled(plan);
     // Probe the same independent support extension that the final writer
     // will revalidate against every actual draw. Never move off the user's line.
     const fits=doorCheck(r,plan,parts||[{bone:plan.joint.index}]);
     let best;
     if(plan.segment){
       const [a,b]=plan.segment;
       // Prefer the actual hinge between the handles, nearest its midpoint.
       // Keep the result invariant when the user swaps A and B.
       const sign=a[0]!==b[0]?Math.sign(b[0]-a[0]):a[1]!==b[1]?Math.sign(b[1]-a[1]):Math.sign(b[2]-a[2]);
       for(let step=0;step<=50&&!best;step++)for(const side of step?[1,-1]:[1]){
         const t=.5+sign*side*step/100;
         const v=a.map((x,i)=>x+(b[i]-x)*t);
         if(fits(v)){best=v;break}
       }
     }
     if(!best&&fits(plan.pivot))continue;
     const point=t=>plan.pivot.map((x,i)=>x+plan.axis[i]*t);
     for(let step=1;step<=45&&!best;step++)for(const sign of [-1,1]){
       let lo=(step-1)*.02,hi=step*.02;
       if(!fits(point(sign*hi)))continue;
       for(let i=0;i<12;i++){
         const m=(lo+hi)*.5;
         if(fits(point(sign*m)))hi=m;else lo=m;
       }
       best=point(sign*(fits(point(sign*(hi+.001)))?hi+.001:hi));
       break;
     }
     if(!best)continue;
     plan.pivot=best;
     plan.world=plan.world.slice();
     for(const i of xyz)plan.world[12+i]=best[i];
     plan.distance=Math.hypot(...sub(best,row(plan.joint.world,3)));
   }
 };
 H.coupled=coupled;
 H.damage=damage;
 H.locate=locate;
 H.physical=(r,plan,level,write,parts)=>{
   damage(r,plan,level,write,false,parts);
   return collisions(r,plan,write);
 };
})();
