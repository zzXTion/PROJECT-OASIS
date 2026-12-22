// Beam emitters are separate from the emissive material's numbered samples.
// Resolve user picks in the fitted car frame, then express that world pose
// through the actual parent chain, even when a casing is stowed nose-down.
(()=>{
 'use strict';
 const V=globalThis.VW,C=V.compiler,H=C.hinges;
 if(!C.headlights||!H)return;
 const {near,need,row,inverse,mul,quat,matrix,cross}=H.math;
 const low=/^headlight_[lr]$/,emitter=/^headlight(_hi)?_[lr]$/;
 const sides=['l','r'];
 function editable(rig,build){
   if(!sides.every(side=>rig?.bones?.some(b=>b.name==='headlight_'+side&&b.world)))return false;
   const {pivot}=C.headlights.mechanism(rig);
   return !(pivot&&build.fixedHeadlights===false);
 }
 function active(rig,build){
   const {pivot,housings}=C.headlights.mechanism(rig);
   return !!(build.beamAim||build.beamOrigins||housings.length&&(build.fixedHeadlights??pivot)||
     build.lampPoints&&build.autoBeams!==false&&editable(rig,build));
 }
 function orientation(aim,side){
   const pitch=aim?.pitch??0,yaw=aim?.yaw??0;
   need([pitch,yaw].every(n=>Number.isFinite(n)&&Math.abs(n)<=20),'前灯出光点或角度无效。');
   const p=pitch*Math.PI/180,y=(side==='l'?-1:1)*yaw*Math.PI/180;
   const right=[Math.cos(y),-Math.sin(y),0];
   const forward=[Math.sin(y)*Math.cos(p),Math.cos(y)*Math.cos(p),Math.sin(p)];
   return [right,forward,cross(right,forward)];
 }
 // Nearest actual surface vertex to the bounds centre. This does not
 // depend on lighting density, preview triangulation or LOD reduction.
 function centers(rig,build,frame,model,edits){
   const collected=new Map(),out=new Map(),body=build.bodyOffset||[0,0,0];
   for(const part of model?.parts||[]){
     const e=edits[part.id];
     if(!e?.member||e.hidden||e.attach!==undefined||e.noPlate||V.members.role(part,e)!=='车灯')continue;
     const node=V.members.socket(e.member,rig.bones);
     if(!node||!emitter.test(node.name)&&!/^drlight_[lr]f$/.test(node.name))continue;
     const pos=e.tilt?.degrees?V.members.rotate(part.positions.slice(),e.tilt):part.positions;
     if(!collected.has(node.name))collected.set(node.name,[]);
     const move=body.map((v,i)=>v+(e.offset?.[i]||0));
     // GLB primitives may share the entire POSITION accessor. Only vertices
     // referenced by this primitive form its optical surface.
     const indices=part.indices;
     if((indices?.length??pos.length)>0)collected.get(node.name).push({pos,move,indices});
   }
   for(const [name,parts] of collected){
     const min=[Infinity,Infinity,Infinity],max=min.map(()=>-Infinity);
     for(const {pos,move,indices} of parts)for(let j=0;j<(indices?.length??pos.length/3);j++){
       const i=3*(indices?.[j]??j);
       for(let k=0;k<3;k++){
         const x=pos[i+k]+move[k];min[k]=Math.min(min[k],x);max[k]=Math.max(max[k],x);
       }
     }
     const center=min.map((v,i)=>(v+max[i])*.5),scale=[];
     frame.axes.forEach((v,i)=>scale[Math.abs(v)-1]=frame.scale[i]);
     let best=Infinity,pt;
     for(const {pos,move,indices} of parts)for(let j=0;j<(indices?.length??pos.length/3);j++){
       const i=3*(indices?.[j]??j);
       let d=0;
       for(let k=0;k<3;k++)d+=((pos[i+k]+move[k]-center[k])*scale[k])**2;
       if(d<best){best=d;pt=move.map((v,k)=>v+pos[i+k])}
     }
     if(pt)out.set(name,C.steering.fromSource(frame,pt));
   }
   return out;
 }
 function plan(rig,build,frame,model,edits={}){
   if(!active(rig,build))return [];
   need(editable(rig,build),'当前参考车不支持固定光束。请先固定翻盖前灯或恢复光束设置。');
   const auto=centers(rig,build,frame,model,edits);
   if(!auto.size&&!build.beamAim&&!build.beamOrigins&&!active(rig,{fixedHeadlights:build.fixedHeadlights}))return [];
   return rig.bones.filter(b=>emitter.test(b.name)).map(b=>{
     const side=b.name.at(-1),pt=build.beamOrigins?.[side];
     const manual=pt&&C.steering.fromSource(frame,pt);
     const measured=auto.get(b.name)||auto.get('headlight_'+side)||auto.get('headlight_hi_'+side)||auto.get('drlight_'+side+'f');
     const origin=manual||measured||row(b.world,3);
     need(origin.every((n,i)=>Number.isFinite(n)&&Math.abs(n)<=(i===1?8:4))&&origin[1]>0&&
         origin[0]*(side==='l'?-1:1)>0,'请把出光点放在车头对应侧的灯面上。');
     const rotation=orientation(build.beamAim,side);
     return {name:b.name,origin,forward:rotation[1],up:rotation[2],world:matrix(rotation,origin),
       from:manual?'manual':measured?'surface':'stock'};
   });
 }
 function read(rig){
   return rig.bones.filter(b=>emitter.test(b.name)).map(b=>({
     name:b.name,origin:row(b.world,3),forward:row(b.world,1),up:row(b.world,2)
   }));
 }
 function apply(buffer,level,plans){
   if(!plans.length)return false;
   const rig=C.readRig(buffer),r=H.reader(buffer,rig.count),moved=new Map();
   const parts=r.w(52)?r.ref(32,8+112*r.w(52))+8:0;
   const physical=new Set(Array.from({length:r.w(52)},(_,i)=>r.w(parts+112*i+8)));
   let rigid=false;
   for(const {name,world,origin} of plans){
     const joint=rig.bones.find(b=>b.name===name);
     need(joint&&joint.parent>=0&&emitter.test(name),'成品缺少前灯出光节点。');
     if(physical.has(joint.index))H.physical(r,{joint,world,pivot:origin},level,true);
     else if(C.plateSockets.rest(r,level,joint,world))rigid=true;
     moved.set(joint.index,world);
   }
   // Hold lenses and every unedited descendant fixed in the closed pose.
   for(const b of rig.bones){
     if(!moved.has(b.index)&&!moved.has(b.parent))continue;
     const world=moved.get(b.index)||b.world,parent=moved.get(b.parent)||rig.bones[b.parent].world;
     const local=mul(world,inverse(parent)),at=r.bones+80*b.index;
     r.set(at,quat(local,r.vec(at,4)));r.set(at+16,row(local,3));
     r.writeMat(r.pose+b.index*64,local);
     if(moved.has(b.index))r.writeMat(r.inv+b.index*64,inverse(world));
   }
   const after=C.readRig(buffer);
   need(after.bones.every((b,i)=>near(b.world,moved.get(i)||rig.bones[i].world)),
     '前灯位置或方向与预览不符，已停止制作。');
   for(const i of moved.keys()){
     const joint=after.bones[i];
     if(physical.has(i))H.physical(r,{joint},level,false);
     else H.damage(r,{joint},level,false);
   }
   return rigid;
 }
 C.beams={editable,active,plan,read,apply,low};
})();
