// Occupant locators are leaves below the physical seat or chassis. A seat mesh, its
// mover and the camera/animation resources stay independent of the locator.
(()=>{
 'use strict';
 const C=globalThis.VW.compiler;
 const names={driver:'seat_dside_f',passenger:'seat_pside_f'};
 const limits=[.22,.35,.25];
 const fail=()=>{throw Error('座位定位点缺失、超出范围或三档结构不一致。请恢复乘员位置或更换参考车。')};
 const need=ok=>{if(!ok)fail()};
 const same=(a,b)=>a.every((x,i)=>Math.abs(x-b[i])<.00008);
 const point=(v,m,vector=false)=>[0,1,2].map(i=>Math.fround(v[0]*m[i]+v[1]*m[i+4]+v[2]*m[i+8]+(vector?0:m[i+12])));
 function locator(rig,key){
   const b=rig?.bones?.find(x=>x.name===names[key]);
   if(!b||b.end!==b.index+1)return;
   const parent=rig.bones[b.parent]?.name;
   if(!(b.parent===0&&parent==='chassis')&&!/^seat_base_[lr]f(?:_mover)?$/.test(parent))return;
   return b;
 }
 function prepare(rig,changes){
   return Object.entries(changes||{}).map(([key,offset])=>{
     need(Object.hasOwn(names,key)&&Array.isArray(offset)&&offset.length===3&&
       limits.every((max,i)=>Number.isFinite(offset[i])&&Math.abs(offset[i])<=max));
     const b=locator(rig,key);
     need(b);
     const from=b.world.slice(12,15);
     return {key,name:b.name,index:b.index,parent:b.parent,from,to:from.map((v,i)=>v+offset[i])};
   });
 }
 function process(buffer,level,plans,write,rigid){
   need(['hi','mid','base'].includes(level));
   const rig=C.readRig(buffer),n=rig.count;
   const data=new DataView(buffer,16,new DataView(buffer).getUint32(8,true)-6);
   const u=i=>data.getUint32(i,true),w=i=>data.getUint16(i,true);
   function ref(i,size,alignment=8){
     const base=u(i)-0x50000000;
     need(!u(i+4)&&base>=0&&base%alignment===0&&base+size<=data.byteLength);
     return base;
   }
   const sk=ref(ref(24,112)+24,112);
   const bones=ref(sk+40,n*80),pose=ref(sk+56,n*64),inverse=ref(sk+48,n*64);
   const count=w(52),parts=ref(32,8+112*count)+8;
   const put=(i,v)=>v.forEach((x,k)=>data.setFloat32(i+4*k,x,true));
   for(const plan of plans){
     const b=locator(rig,plan.key),i=plan.index;
     need(b&&b.index===i&&b.parent===plan.parent&&b.name===plan.name&&same(b.world.slice(12,15),write?plan.from:plan.to));
     for(let j=0;j<count;j++)need(w(parts+112*j+8)!==i);
     const parent=rig.bones[b.parent];
     const local=point(plan.to,parent.inverse),world=point(local,parent.world);
     if(level==='base'){
       // The base layer reconstructs each deformable locator from a cell
       // and three local coordinates. Moving only XYZ leaves a stale seat.
       const H=C.hinges,r=H.reader(buffer,n),root=ref(160,112);
       const f=ref(root+32,n*48,4)+48*i,s=ref(ref(232,48)+32,n*8,2)+8*i;
       need(w(f+2)===b.parent&&w(s+6)===b.parent&&w(f+6)===65535&&w(s+4)===65535&&
         w(f+4)===w(s)&&same(r.vec(f+16),b.world.slice(12,15)));
       const at={joint:b,pivot:world,world:b.world.slice()};
       at.world.splice(12,3,...world);
       const flags=b.parent===0?1:3;
       if(w(f)===flags){
         const group=w(s),groups=w(root+56);
         need(group<groups&&w(ref(root+48,22*groups,2)+22*group+10)===w(s+2));
         if(write&&!H.damage(r,at,level,false,true)(world)){
           // Outside that seat's cage, follow the physical seat rigidly.
           // Do not borrow a cell from the floor or the other occupant.
           r.word(f,512|(flags&2));
           for(const k of [4,6,8])r.word(f+k,65535);
           for(const k of [10,12,14])r.word(f+k,0);
           for(const k of [0,2,4])r.word(s+k,65535);
         }
       }else{
         need(!write&&w(f)===(512|(flags&2))&&w(s)===65535&&w(s+2)===65535&&w(f+8)===65535&&
           [10,12,14].every(k=>!w(f+k)));
         rigid?.add(plan.key);
       }
       H.damage(r,at,level,write);
     }else need(!u(160)&&!u(232));
     if(write){
       put(bones+80*i+16,local);
       put(pose+64*i+48,local);
       put(inverse+64*i+48,point(world,b.inverse,true).map(x=>-x));
     }
   }
   return rig;
 }
 function write(buffer,level,plans){
   const out=buffer.slice(0),before=process(out,level,plans,true),after=process(out,level,plans,false);
   for(const b of before.bones){
     if(!plans.some(p=>p.index===b.index))need(same(b.world,after.bones[b.index].world));
   }
   return out;
 }
 C.seatAnchors={names,limits,locator,prepare,write,verify:(buffer,level,plans,rigid)=>process(buffer,level,plans,false,rigid)};
})();
