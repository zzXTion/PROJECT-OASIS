// Rest-pose tyre collision cylinders, in vehicle metres. The compound's
// transform includes the wheel-to-shape offset and the complete axle tilt.
// This is a physical envelope, independent of the rendered wheel meshes.
(() => {
 'use strict';
 const C=globalThis.VW.compiler;
 const keys=['lf','rf','lr','rr'];
 function read(buffer,knownRig){
   try{
     const rig=knownRig||C.readRig(buffer);
     const {ref,w,u,vec,mat,bones}=C.hinges.reader(buffer,rig.count);
     const {near,mul,transform,apply,row,unit}=C.hinges.math;
     const n=w(52),slots=w(54);
     if(!n||n>2048||!slots||slots>4096)return null;
     const parts=ref(32,8+112*n)+8,links=ref(40,80*slots);
     const comp=ref(ref(16,40)+32,168);
     const shapes=ref(comp+112,8*slots),table=ref(comp+120,64*slots);
     if(parts<16||u(parts-16)!==n||w(comp+152)!==slots||w(comp+154)!==slots||
        table!==ref(comp+128,64*slots))return null;
     const wheels=new Map(keys.map(k=>[rig.bones.find(b=>b.name==='wheel_'+k).index,k]));
     const result={};
     for(let i=0;i<n;i++){
       const part=parts+i*112,index=w(part+8),key=wheels.get(index);
       if(!key)continue;
       const slot=w(part+18),link=links+80*slot;
       if(result[key]||slot>=slots||w(part+20)!==slot+1||u(part)!==u(bones+80*index+28)||
          w(link+72)!==i||w(link+74)!==slot)return null;
       const shape=ref(shapes+8*slot,112),world=mat(table+64*slot);
       if(shape!==ref(link+48,112)||w(shape+18)!==slot||w(shape+16)!==0x0108)return null;
       const local=transform(vec(link,4),vec(link+16));
       if(!near(mul(local,rig.bones[index].world),world,.00004))return null;
       // The type-8 cylinder runs along local X. Confirm its two scalar
       // dimensions against all six local bounds before using either one.
       const radius=vec(shape+20,1)[0],halfWidth=vec(shape+44,1)[0];
       const origin=vec(shape+64),extent=[halfWidth,radius,radius];
       if(!(radius>0&&halfWidth>0)||
          !near(vec(shape+32),origin.map((v,j)=>v+extent[j]),1e-6)||
          !near(vec(shape+48),origin.map((v,j)=>v-extent[j]),1e-6))return null;
       result[key]={center:apply(origin,world),axis:unit(row(world,0)),radius,halfWidth};
     }
     return keys.every(k=>result[k])?result:null;
   }catch{
     // Optional preview only. Unsupported rigs and truncated resources must
     // not prevent the rest of the editor from opening a model.
     return null;
   }
 }
 C.wheelEnvelope={read};
})();
