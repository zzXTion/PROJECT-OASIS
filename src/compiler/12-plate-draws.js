// Remap a fragment in place without changing its vertex declarations,
// damage-cell numbers, cluster geometry, shader selection or draw order.
(()=>{
 'use strict';
 const V=globalThis.VW,C=V.compiler;
 function check(ok){
   if(!ok)throw Error('车牌跟随所需的绘制关节无法核对，请重新制作车辆。');
 }
 function palettes(r,count){
   const {u,w,d,ref}=r,root=ref(24,112),masks=[];
   check(count>0&&count<=144*8);
   for(let i=0;i<4;i++){
     const field=root+80+8*i;
     if(!u(field))continue;
     const lod=ref(field,16),groups=w(lod+8),list=ref(lod,8*groups);
     for(let j=0;j<groups;j++){
       const group=ref(list+8*j,64),n=w(group+16),base=ref(group+40,144*n);
       check(d.getUint8(group+48)===(count&255));
       for(let k=0;k<n;k++)masks.push(base+144*k);
     }
   }
   check(new Set(masks).size===masks.length);
   return masks;
 }
 function relink(r,rig,{map,order}){
   const {gpu,draws}=V.native.fragment.layout(r.buffer),{count}=rig;
   const masks=palettes(r,count);
   check(draws.length===masks.length&&order.length===count);
   for(let i=0;i<count;i++)check(order[map[i]]===i);
   const read=at=>gpu.getUint16(at,true),put=(at,x)=>gpu.setUint16(at,x,true);
   function rewrite({vb,ib},write){
     const lane=vb.fields[8],binding=vb.fields[17],tag=read(ib.off+2);
     const remap=old=>{check(old<count);return map[old]};
     if(lane){
       const {offset,width,format}=lane;
       check(tag===0xc000||tag===0xc002||tag===0x8000);
       check(format===0&&(width===1||width===2)||width===4&&format===37||
         width===8&&format===74||width===16&&format===140);
       // Multi-influence declarations contain four uint8s, four uint16s
       // or eight uint16s. Weights remain in their own, unchanged lane.
       const narrow=width===1||width===4;
       for(let pos=offset;pos<offset+width*vb.n;pos+=narrow?1:2){
         const index=remap(narrow?gpu.getUint8(pos):read(pos));
         if(narrow&&index>255)throw Error('车牌跟随需要更宽的关节通道，请从源模型重新制作。');
         if(write){
           if(narrow)gpu.setUint8(pos,index);
           else put(pos,index);
         }
       }
     }else{
       // Single-joint native draws can encode their owner in the IB header.
       check((tag&0xe001)===0xe000);
       const index=remap((tag&0x1fff)>>>1);
       if(write)put(ib.off+2,0xe000|(index<<1));
     }
     if(binding){
       check(binding.width===8&&binding.format===66);
       for(let i=0;i<vb.n;i++){
         const at=binding.offset+8*i,cell=read(at);
         if(cell<0x8000)continue;
         const index=remap(cell&0x7fff);
         if(write)put(at,0x8000|index);
       }
     }
     if(tag&0x4000){
       const start=ib.off+12+16*ib.clusters+4*ib.faces+2*ib.refs;
       for(let i=0;i<ib.clusters;i++){
         const at=start+2*i,hint=read(at);
         if(hint===65535)continue;
         const index=remap(hint);
         if(write)put(at,index);
       }
     }
   }
   // Reject unsupported layouts and narrow declarations before changing
   // any draw. Each buffer region is disjoint by fragment.layout's check.
   for(const draw of draws)rewrite(draw,false);
   for(const draw of draws)rewrite(draw,true);
   for(const offset of masks){
     const bytes=new Uint8Array(r.d.buffer,r.d.byteOffset+offset,144),before=bytes.slice();
     for(let i=0;i<count;i++){
       const dest=map[i]>>>3,bit=1<<(map[i]&7);
       if(before[i>>>3]&(1<<(i&7)))bytes[dest]|=bit;
       else bytes[dest]&=~bit;
     }
   }
 }
 C.plateDraws={relink};
})();
