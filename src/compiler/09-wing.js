// The brake actuator and the visible blade are separate on some donors.
// Change the perpendicular lever, not the rest position or the time curve.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,H=C.hinges;
 function drive(rig,blade,percent){
   if(percent===undefined||percent===100)return null;
   H.math.need(blade&&Number.isInteger(percent)&&percent>=0&&percent<=100,'尾翼驱动范围无效。');
   const info=H.socket(rig,'wingDrive'),old=info.joint.world.slice(12,15);
   const a=blade.pivot.map((v,i)=>v+(old[i]-v)*percent/100);
   const plan=H.line(info,a,a.map((v,i)=>v+blade.axis[i]*.4));
   const radial=p=>{
     const delta=H.math.sub(p,blade.pivot),axial=H.math.dot(delta,blade.axis);
     return Math.hypot(...delta.map((v,i)=>v-axial*blade.axis[i]));
   };
   plan.before=radial(old);plan.after=radial(plan.pivot);
   return plan;
 }
 function actuator(rig,blade,drive){
   if(!blade)return null;
   const parent=rig.bones[blade.joint.parent];
   if(parent?.name!=='active_aero')return blade;
   return {...(drive||{joint:parent,pivot:parent.world.slice(12,15),axis:H.math.unit(parent.world.slice(0,3))}),blade};
 }
 function fixed(model,p){
   if(!p.build.wingFixed)return p;
   const edits={...p.edits},hinges={...p.build.hinges};
   delete hinges.wing;
   for(const x of model.parts){
     const e=edits[x.id],r=V.members.role(x,e);
     if(e?.attach==='wing'||e?.attach===undefined&&e?.member===undefined&&['其他','车身'].includes(r)&&C.isWingPart(x,p.build.front,model.bounds))
       edits[x.id]={...e,attach:'body'};
   }
   return {...p,edits,build:{...p.build,hinges}};
 }
 C.wingControl={drive,fixed,actuator};
})();
