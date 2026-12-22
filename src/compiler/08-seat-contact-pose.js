// The base fragment repeats the local collision pose in its damage
// shapes. Slot numbers index a lookup, not the 48-byte shape array.
(()=>{
 'use strict';
 const H=globalThis.VW.compiler.hinges,{need,near}=H.math;
 const check=ok=>need(ok,'车损表与骨架不兼容。');
 const sameQ=(a,b)=>near(a,b)||near(a,b.map(x=>-x));
 H.syncDamageCollision=(r,slot,oldQ,oldXYZ,nextQ,nextXYZ)=>{
   const {u,w,ref,vec,set}=r;
   if(!u(160)&&!u(164)&&!u(232)&&!u(236))return false;
   const root=ref(160,208),slots=w(54),count=w(root+152),owners=w(root+136);
   check(Number.isInteger(slot)&&slot>=0&&slot<slots&&slots<=4096);
   if(!count&&!w(root+200))return false;
   check(w(root+200)===slots&&w(root+202)>=slots&&count<=slots&&w(root+154)>=count);
   const lookup=ref(root+192,slots*2,2),index=w(lookup+2*slot);
   const shapes=count?ref(root+144,count*48,16):0;
   // A rigid physical part can have no corresponding damage shape.
   // Reject an orphaned or duplicated row before changing either pose.
   for(let i=0;i<count;i++)check((w(shapes+48*i+12)===slot)===(i===index));
   if(index===65535)return false;
   check(index<count&&owners>0&&owners<=w(52)&&w(52)<=2048&&w(root+138)>=owners);
   for(let i=0;i<slots;i++)if(i!==slot)check(w(lookup+2*i)!==index);
   const q=shapes+48*index,parts=ref(root+128,12*owners,2);
   const links=ref(40,80*slots),link=links+80*slot,owner=w(link+72);
   const body=ref(32,8+112*w(52))+8;
   check(owner<w(52)&&w(link+74)===slot);
   const part=body+112*owner;
   check(w(part+18)<=slot&&slot<w(part+20)&&w(part+8)<r.count);
   let found=false;
   for(let i=0;i<owners;i++){
     const p=parts+12*i,start=w(p+10);
     if(index<start||index>=start+w(p+8))continue;
     check(!found&&w(p+2)===owner&&w(p+4)===w(part+8));
     found=true;
   }
   check(found&&sameQ(vec(link,4),oldQ)&&near(vec(link+16),oldXYZ)&&
     sameQ(vec(q+16,4),oldQ)&&near(vec(q),oldXYZ));
   check(nextQ.length===4&&Math.abs(Math.hypot(...nextQ)-1)<.00002&&
     nextXYZ.length===3&&nextXYZ.every(v=>Math.abs(v)<100));
   // Preserve the slot, shape flags and all sample/primitive data.
   set(q,nextXYZ);set(q+16,nextQ);
   check(near(vec(q),nextXYZ)&&near(vec(q+16,4),nextQ));
   return true;
 };
})();
