// Static wheel fitting in native vehicle metres. The source target is taken
// BEFORE wheel snap and track translation. A second alignment is a no-op.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,keys=['lf','rf','lr','rr'];
 const sides={front:['lf','rf'],rear:['lr','rr']};
 const sign=k=>k[0]==='l'?-1:1;
 const axle=k=>k[1]==='f'?'front':'rear';
 // Fractions of radius and half width. The renderer revolves this exact
 // section. A canted tyre's outermost point is usually on the shoulder.
 const profile=[[.70,.84],[.71,.94],[.74,.975],[.79,.995],[.84,1],[.90,.99],
   [.94,.965],[.973,.927],[.991,.875],[1,.792],[1,0]];
 function outer(t,k){
   const u=Math.abs(t.axis[0]),v=Math.hypot(t.axis[1],t.axis[2]);
   return sign(k)*t.center[0]+Math.max(...profile.map(([r,w])=>r*t.radius*v+w*t.halfWidth*u));
 }
 function stock(envelope,spec,rig){
   if(!envelope||!rig?.mounts)return null;
   const verified=spec&&keys.every(k=>spec[k]&&envelope[k]&&Math.abs(envelope[k].halfWidth-spec[k].halfWidth)<.001&&
     Math.abs(envelope[k].radius-spec[k].radius)<.001);
   const tires={};
   for(const k of keys){
     const raw=envelope[k],hub=rig.mounts[k];
     if(!raw||!hub)return null;
     const {radius,halfWidth}=verified?spec[k]:raw;
     tires[k]={...raw,radius,halfWidth,hub,offset:Math.hypot(...raw.center.map((n,i)=>n-hub[i]))};
   }
   return {tires,verified:!!verified};
 }
 function shifted(tires,track){
   const result={};
   for(const k of keys){
     const t=tires[k],dx=sign(k)*(track?.[axle(k)]||0)*.5;
     result[k]={...t,center:[t.center[0]+dx,...t.center.slice(1)],hub:[t.hub[0]+dx,...t.hub.slice(1)]};
   }
   return result;
 }
 // Some meshes are just named Wheel_01. Only accept an unnamed tyre if
 // it forms a substantial annular shoulder and tread on both sides. A
 // broad flat rim, a filled disc and an isolated sidewall fail this check.
 function isTread(part,indices){
   const {positions:v,bounds:b}=part;
   if(!v||v.length<144)return false;
   const [i,j,k]=indices,c=indices.map(n=>(b[n+3]+b[n])/2),s=indices.map(n=>(b[n+3]-b[n])/2);
   if(s[0]<s[2]*.18||s[0]>s[2]*.80)return false;
   const bands=[new Set(),new Set(),new Set(),new Set()];
   for(let n=0;n<v.length;n+=3){
     const x=(v[n+i]-c[0])/s[0],y=(v[n+j]-c[1])/s[1],z=(v[n+k]-c[2])/s[2];
     const r=Math.hypot(y,z);
     if(r<.42||r>1.08)return false;
     const band=r>=.965&&Math.abs(x)>=.40&&Math.abs(x)<.98?0:r>=.61&&r<=.935&&Math.abs(x)>=.86?2:-1;
     if(band!==-1)bands[band+(x>0?1:0)].add(Math.floor((Math.atan2(y,z)+Math.PI)*8/Math.PI)%16);
   }
   return bands.every(a=>a.size>=12);
 }
 function source(model,p,frame){
   // Require an actual tyre surface. A rim, caliper, hub, or ambiguous
   // merged axle alone does not provide a tyre width.
   const result={},groups={},candidates={},axes=frame.axes,selection=new Set();
   if(frame.method==='bounds')return {corners:result,selection};
   const map=(x,i)=>frame.origin[i]+x*Math.sign(axes[i])*frame.scale[i];
   const indices=axes.map(n=>Math.abs(n)-1);
   const mid=i=>map((model.bounds[indices[i]]+model.bounds[indices[i]+3])*.5,i);
   const mx=mid(0),my=mid(1);
   for(const part of model.parts){
     const e=p.edits instanceof Map?p.edits.get(part.id):p.edits?.[part.id];
     if(e?.hidden||V.members.role(part,e)!=='车轮')continue;
     const name=part.name+' '+(part.material||'');
     const named=/t[iy]re|tread|sidewall|pneu|reifen|轮胎|胎面|胎壁/i.test(name);
     if(/caliper|rotor|卡钳|刹车盘|steering|方向盘/i.test(name)||
       !named&&/rim|alloy|disc|brake|hub|spoke|轮辋|轮毂|刹车|制动/i.test(name))continue;
     const lo=[],hi=[];
     indices.forEach((j,i)=>{
       const a=map(part.bounds[j],i),b=map(part.bounds[j+3],i);
       lo[i]=Math.min(a,b);hi[i]=Math.max(a,b);
     });
     const key=(hi[0]<mx?'l':lo[0]>mx?'r':'')+(lo[1]>my?'f':hi[1]<my?'r':'');
     const width=hi[0]-lo[0],length=hi[1]-lo[1],h=hi[2]-lo[2];
     if(key.length!==2||h<.24||h>2||width>h*.92||length/h<.80||length/h>1.25)continue;
     if(named)(groups[key]??=[]).push({part,lo,hi,h});
     else if(isTread(part,indices))(candidates[key]??=[]).push({part,lo,hi,h});
   }
   for(const [key,list] of Object.entries(candidates)){
     if(!groups[key]&&list.length===1)groups[key]=list;
   }
   for(const [k,list] of Object.entries(groups)){
     const main=list.reduce((a,b)=>a.h>b.h?a:b);
     const middle=(a,j)=>(a.lo[j]+a.hi[j])/2;
     const matches=list.filter(a=>a.h>=main.h*.7&&[1,2].every(j=>Math.abs(middle(a,j)-middle(main,j))<main.h*.10));
     if(matches.length!==list.length)continue;
     const low=Math.min(...matches.map(a=>a.lo[0])),high=Math.max(...matches.map(a=>a.hi[0]));
     if(high-low<.06||high-low>main.h*.9)continue;
     const edge=k[0]==='l'?-low:high;
     const ids=matches.map(a=>a.part.id);
     ids.forEach(id=>selection.add(id));
     result[k]={edge,ids,center:[(low+high)/2,middle(main,1),middle(main,2)],radius:main.h/2,halfWidth:(high-low)/2};
   }
   return {corners:result,selection};
 }
 function inspect(data,targets,arches,track){
   if(!data)return null;
   const tires=shifted(data.tires,track),rows={};
   for(const [name,pair] of Object.entries(sides)){
     const values=pair.map(k=>{
       const at=outer(tires[k],k),target=targets?.corners[k]?.edge,arch=arches?.[k];
       return {key:k,at,diff:Number.isFinite(target)?(at-target)*1000:null,
         arch:Number.isFinite(arch)?(at-sign(k)*arch)*1000:null};
     });
     const ready=values.every(v=>v.diff!==null);
     // One symmetric degree of freedom per axle. Minimise both side
     // residuals, then quantise only once to the slider's 1 mm step.
     const wanted=ready?Math.round(pair.reduce((sum,k)=>sum+1000*(targets.corners[k].edge-outer(data.tires[k],k)),0)):null;
     const valid=ready&&Math.abs(wanted)<=300;
     rows[name]={values,wanted,valid,asymmetric:ready&&Math.abs(values[0].diff-values[1].diff)>1};
   }
   return {tires,rows};
 }
 function align(build,rows,key='both'){
   const names=key==='both'?['front','rear']:[key];
   for(const name of names){
     if(!rows[name]?.valid)throw Error(rows[name]?.wanted==null?'未识别到两侧独立源胎，请手动调整轮距。':'所需调整超过 ±300 毫米，请检查轮胎识别和底车。');
   }
   const track={...build.track};
   for(const name of names){
     if(rows[name].wanted)track[name]=rows[name].wanted/1000;
     else delete track[name];
   }
   if(Object.keys(track).length)build.track=track;
   else delete build.track;
 }
 // Use the original high-detail wheel set as the reference for all three
 // final fragments. This catches double application and later native edits.
 function verify(expected,actual,label){
   const close=(a,b)=>a.every((n,i)=>Math.abs(n-b[i])<.00001);
   for(const k of keys){
     const a=expected[k],b=actual?.tires[k];
     if(!b||!close(a.center,b.center)||!close(a.hub,b.hub)||!close(a.axis,b.axis)||
         a.halfWidth!==b.halfWidth||a.radius!==b.radius)
       throw Error(label+' 的 '+k.toUpperCase()+' 轮位、倾角或轮胎尺寸与校准结果不一致，已停止制作。');
   }
 }
 async function verifyFiles(original,rig,track,files){
   const data=stock(C.wheelEnvelope.read(original,rig),null,rig);
   if(!data)return false;
   const expected=shifted(data.tires,track);
   for(const file of files){
     const buffer=await file.arrayBuffer(),output=C.readRig(buffer);
     verify(expected,stock(C.wheelEnvelope.read(buffer,output),null,output),file.name);
   }
   return true;
 }
 C.trackFit={keys,sides,profile,outer,stock,shifted,source,inspect,align,verify,verifyFiles};
})();
