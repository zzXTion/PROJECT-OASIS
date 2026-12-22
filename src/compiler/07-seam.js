// Measure a door in the fitted car frame, including the user's placement.
// A suggested hinge is still an editable line in the original model space.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,H=C.hinges;
 const {xyz,need,unit,sub,cross,dot}=H.math;
 const length=a=>Math.hypot(...a);
 const at=(p,d,t)=>p.map((v,i)=>v+d[i]*t);
 const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
 const distance=(v,p,d)=>length(cross(sub(v,p),d));
 const sorted=(xs)=>xs.slice().sort((a,b)=>a-b);
 const median=xs=>sorted(xs)[Math.floor(xs.length/2)];
 function doorCloud(parts,p,frame,key){
   const side=key==='leftDoor'?-1:1,unique=new Map();
   const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
   const zero=[0,0,0],body=p.build.bodyOffset||zero;
   for(const part of parts){
     const edit=p.edits[part.id],offset=edit?.offset||zero;
     const points=edit?.tilt?.degrees?V.members.rotate(part.positions.slice(),edit.tilt):part.positions;
     for(let i=0;i<points.length;i+=3){
       const v=C.steering.fromSource(frame,xyz.map(j=>points[i+j]+offset[j]+body[j]));
       const cell=v.map(x=>Math.round(x*1000)).join(',');
       if(unique.has(cell))continue;
       unique.set(cell,v);
       for(const k of xyz){lo[k]=Math.min(lo[k],v[k]);hi[k]=Math.max(hi[k],v[k])}
     }
   }
   need(unique.size>=6,'车门选区太小，请先选完整的门板。');
   return {points:Array.from(unique.values()),lo,hi,span:sub(hi,lo),side};
 }
 function fitLine(list,k){
   const center=xyz.map(i=>list.reduce((a,p)=>a+p[i],0)/list.length);
   let dir=xyz.map(i=>list.reduce((a,p)=>a+(p[i]-center[i])*(p[k]-center[k]),0));
   dir=unit(dir);
   return {center,dir};
 }
 // Each slice contributes one point, so a dense patch of upholstery or a
 // highly tessellated window cannot dominate the line. Trim isolated tabs.
 function seam(cloud,mode,hit){
   const {points,lo,hi,span,side}=cloud,roof=mode==='roof',k=roof?1:2;
   const inward=side<0?-hi[0]:lo[0];
   const range=span[k],width=Math.max(.01,span[0]);
   const rows=new Map();
   for(const v of points){
     const x=v[0]*side;
     if(roof){
       if(v[2]<hi[2]-.24*span[2]||x>inward+.17*width)continue;
     }else if(v[1]<hi[1]-.22*span[1]||v[2]>lo[2]+.8*span[2])continue;
     const j=Math.floor(24*(v[k]-lo[k])/range);
     const score=roof?x-.08*v[2]:-v[1]-.03*x;
     if(!rows.has(j)||rows.get(j).score>score)rows.set(j,{v,score});
   }
   let samples=Array.from(rows.values(),a=>a.v);
   if(samples.length<3)return;
   if(roof){
     const inner=Math.min(...samples.map(v=>side*v[0]));
     const top=samples.filter(v=>side*v[0]-inner<clamp(width*.025,.009,.025));
     if(top.length>=4)samples=top;
   }
   let fit=fitLine(samples,k);
   for(let r=0;r<2;r++){
     const errors=samples.map(v=>distance(v,fit.center,fit.dir));
     const cut=clamp(2*median(errors),.012,.055);
     const trimmed=samples.filter((_,i)=>errors[i]<=cut);
     if(trimmed.length<3||trimmed.length===samples.length)break;
     samples=trimmed;fit=fitLine(samples,k);
   }
   const {dir,center}=fit;
   const ts=samples.map(v=>dot(sub(v,center),dir)),min=Math.min(...ts),max=Math.max(...ts);
   if(Math.abs(dir[k])<.72||(roof&&Math.abs(dir[2])>.3)||max-min<Math.max(.07,.16*range))return;
   const nearest=hit?at(center,dir,clamp(dot(sub(hit,center),dir),min,max)):center;
   const error=hit?length(sub(hit,nearest)):0;
   return {mode,samples,a:at(center,dir,min),b:at(center,dir,max),error};
 }
 function suggest(cloud,mode,hit){
   const list=(mode==='pick'?['roof','side']:[mode]).map(m=>seam(cloud,m,hit)).filter(Boolean);
   const candidate=list.sort((a,b)=>a.error-b.error)[0];
   need(candidate,'未找到连续门缝。请检查选区，或改用手动微调。');
   need(candidate.error<.15,'请点在这扇门的前缘或顶部内侧，靠近门缝。');
   return candidate;
 }
 // Distance travelled by the actual selected seam samples. This is not
 // clearance to an imaginary stock door or a prediction of game physics.
 function travel(plan,edge,radians){
   const factor=2*Math.abs(Math.sin(radians/2));
   const gaps=edge.samples.map(p=>factor*distance(p,plan.pivot,plan.axis));
   return {mean:gaps.reduce((s,v)=>s+v,0)/gaps.length,max:Math.max(...gaps)};
 }
 H.seam={doorCloud,suggest,travel};
})();
