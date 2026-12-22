// A member is a physical assignment. Unset = suggestion, '' = explicitly detached.
// UI visibility, camera and hover state never enter this file or the project.
(() => {
 'use strict';
 const V=globalThis.VW;
 const groups={
   seat:{左座椅:'seat_dside_f',右座椅:'seat_pside_f',方向盘:'steeringwheel'},
   lights:{左前灯:'headlight_l',右前灯:'headlight_r',左尾灯:'taillight_l',右尾灯:'taillight_r',
     中央尾灯:'brakelight_m',左刹车灯:'brakelight_l',右刹车灯:'brakelight_r',
     左倒车灯:'reversinglight_l',右倒车灯:'reversinglight_r',左后转向灯:'indicator_lr',右后转向灯:'indicator_rr',
     左前转向灯:'indicator_lf',右前转向灯:'indicator_rf',左侧转向灯:'indicator_lm',右侧转向灯:'indicator_rm',
     第二左侧转向灯:'indicator_lm1',第二右侧转向灯:'indicator_rm1',
     左远光:'headlight_hi_l',右远光:'headlight_hi_r',左日行灯:'drlight_lf',右日行灯:'drlight_rf',
     牌照灯:'platelight',第二牌照灯:'platelight1'},
   plate:{前牌:'plate_f',后牌:'plate_r'}
 };
 const stepOf=key=>Object.keys(groups).find(k=>Object.hasOwn(groups[k],key));
 const types={seat:'内饰',lights:'车灯',plate:'车牌'};
 const role=(x,e)=>e?.member==='方向盘'&&(e.role||x.role)==='车标'?'车标':types[stepOf(e?.member)]||e?.role||x.role;
 // Driver/passenger names do not determine geometric left/right on all cars.
 function socket(key,bones){
   const type=stepOf(key);
   if(!type)return;
   let name=groups[type][key];
   if (type==='seat'&&key!=='方向盘'){
     const d=bones.find(x=>x.name==='seat_dside_f'),p=bones.find(x=>x.name==='seat_pside_f');
     if(d&&p)name=((d.world[12]<p.world[12])===(key==='左座椅')?d:p).name;
     else if(d||p){
       const only=d||p;
       return (only.world[12]<0)===(key==='左座椅')?only:undefined;
     }
   }
   return bones.find(x=>x.name===name);
 }
 function assign(q,id,key){
   const e=q.edits[id]??={};
   // Only an explicit reassignment changes the physical parent.
   if(e.member!==key)delete e.attach;
   delete e.windowMode;delete e.glassBinding;
   e.member=key;
   if(key)delete e.detachedFrom;
   if(stepOf(key)!=='plate'){delete e.noPlate;delete e.tilt}
 }
 function restore(q,step){
   if(step==='plate'&&q.build?.plates){
     for(const [side,edit] of Object.entries(q.build.plates)){
       delete edit.model;
       if(!Object.keys(edit).length)delete q.build.plates[side];
     }
     if(!Object.keys(q.build.plates).length)delete q.build.plates;
   }
   for(const [id,e] of Object.entries(q.edits)){
     if((e.member===''&&e.detachedFrom===step)||stepOf(e.member)===step){
       delete e.member;delete e.detachedFrom;delete e.attach;
       if(step==='plate'){delete e.noPlate;delete e.tilt}
       if(!Object.keys(e).length)delete q.edits[id];
     }
   }
 }
 // Removing a visual element from output keeps its classification, assignment
 // and transformations available for restoration, including after reopen.
 function setOmitted(q,ids,omit){
   for(const id of ids){
     if(omit)(q.edits[id]??={}).hidden=true;
     else if(q.edits[id]){
       const e=q.edits[id];
       delete e.hidden;delete e.noPlate;
       if(!Object.keys(e).length)delete q.edits[id];
     }
   }
 }
 function resetPlacement(q,ids){
   for(const id of ids){
     const e=q.edits[id];
     if(!e)continue;
     delete e.offset;delete e.tilt;
     if(!Object.keys(e).length)delete q.edits[id];
   }
 }
 function clearSteering(build){
   delete build.steeringPivot;
   if(build.hinges){
     delete build.hinges.steering;
     if(!Object.keys(build.hinges).length)delete build.hinges;
   }
 }
 const component=id=>id.includes('g')?id:id.split('p')[0];
 // A GLB node can have separate primitives for paint, fasteners, trim and
 // underside. Look at the envelope of the complete node in the current front
 // direction. A tall support can itself be named "wing". Never auto-bind it
 // (or silently change an older project's grouping) on the basis of a name.
 function wingSuggestion(model,p,scan){
   const [x,z,y]=scan.axes,vehicle=model.bounds,byNode=new Map();
   for(const part of scan.visible){
     if(p.edits[part.id]?.noPlate||scan.wheel(part))continue;
     const key=component(part.id);
     if(!byNode.has(key))byNode.set(key,[]);
     byNode.get(key).push(part);
   }
   const candidates=[];
   for(const pieces of byNode.values()){
     if(!pieces.length||pieces.some(x=>!['车身','其他'].includes(scan.role(x))))continue;
     const name=pieces[0].name;
     if(/mirror|strut|mount|bracket|support|hinge|pillar|piston|cover|bumper|diffuser|louver|trunk|boot|window|glass|支架|铰链|镜|玻璃|盖板|保险杠/i.test(name))continue;
     const extent=axis=>{
       const n=Math.abs(axis)-1,lo=vehicle[n],length=vehicle[n+3]-lo;
       if(!(length>0))return [NaN,NaN];
       const a=(Math.min(...pieces.map(piece=>piece.bounds[n]))-lo)/length;
       const b=(Math.max(...pieces.map(piece=>piece.bounds[n+3]))-lo)/length;
       return axis>0?[a,b]:[1-b,1-a];
     };
     const [l,r]=extent(x),[rear,front]=extent(z),[bottom,top]=extent(y);
     const w=r-l,h=top-bottom,length=front-rear;
     const named=/wing|spoiler|flap|aerofoil|airbrake|尾翼|扰流板/i.test(name);
     if(!(w>=(named?.30:.63)&&l<.45&&r>.55&&bottom>.47&&top>.57&&rear<.24&&front<.34&&
       length>.008&&length<.24&&h<.34&&w>h*1.4))continue;
     const score=(named?1:0)+w+.4*bottom-.6*h;
     candidates.push({score,ids:pieces.map(x=>x.id),name});
   }
   candidates.sort((a,b)=>b.score-a.score);
   if(!candidates.length||candidates[1]&&candidates[0].score-candidates[1].score<.13)return null;
   return candidates[0];
 }
 function chooseWing(q,from,to){
   const chosen=new Set(to);
   for(const id of new Set([...from,...chosen])){
     const e=q.edits[id]??={};
     e.attach=chosen.has(id)?'wing':'body';
     delete e.windowMode;delete e.glassBinding;
   }
   V.guideData.invalidate(q,'motion');
 }
 function rotate(a,tilt,isNormal=false){
   if(!tilt)return a;
   const i=(tilt.axis+1)%3,j=(tilt.axis+2)%3,r=tilt.degrees*Math.PI/180;
   const u=isNormal?0:tilt.pivot[i],v=isNormal?0:tilt.pivot[j],c=Math.cos(r),s=Math.sin(r);
   for(let n=0;n<a.length;n+=3){
     const x=a[n+i]-u,y=a[n+j]-v;
     a[n+i]=u+x*c-y*s;a[n+j]=v+x*s+y*c;
   }
   return a;
 }
 function discover(p,model){
   const splits=V.model.islandCandidates(model,p.build.front);
   if(splits.length){
     const expanded=V.model.splitParts(model,splits);
     if(expanded.parts.length<=1024){p.splits=splits;model=expanded}
   }
   return V.glass?V.glass.split(model,p):model;
 }
 function expand(p,m){
   if(p.cuts?.length||p.sets?.length)return V.model.cuts.expand(p,m);
   return p.splits?.length||m._original?V.model.splitParts(m,p.splits||[]):m;
 }
 V.members={groups,role,stepOf,socket,assign,restore,rotate,discover,expand,setOmitted,resetPlacement,clearSteering,component,wingSuggestion,chooseWing};
})();
