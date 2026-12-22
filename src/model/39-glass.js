// Glass is classified in the source rest pose. A material may cover several
// windows and even unrelated optics, so classify connected sheets separately.
(() => {
 'use strict';
 const V=globalThis.VW,M=V.model;
 const axes={'+Z':[-1,3],'-Z':[1,-3],'+X':[3,1],'-X':[-3,-1]};
 const socket={front:'windscreen',rear:'windscreen_r',left:'window_lf',right:'window_rf',body:'chassis'};
 const width=(b,k)=>b[k+3]-b[k],center=(b,k)=>(b[k+3]+b[k])/2;
 const cache=new WeakMap();
 const read=(p,id)=>p.edits instanceof Map?p.edits.get(id):p.edits?.[id];
 const role=(part,e)=>V.members?.role(part,e)??e?.role??part.role;
 function measure(model,part,front='+Z'){
   let memo=cache.get(part);
   if(!memo||memo.bounds!==model.bounds){memo={bounds:model.bounds};cache.set(part,memo)}
   if(memo[front])return memo[front];
   const [ax,ay]=axes[front],x=Math.abs(ax)-1,y=Math.abs(ay)-1;
   const b=model.bounds,w=width(b,x),d=width(b,y),mx=center(b,x),my=center(b,y);
   const side=box=>(center(box,x)-mx)*Math.sign(ax)<0?'left':'right';
   const name=part.name||'';
   const namedSide=/glass[ _-]?[lr][fr]|window_[lr][fr]|quarter|三角窗|侧窗/i.test(name);
   function classify(box){
     const across=width(box,x),high=width(box,1),long=width(box,y);
     const along=(center(box,y)-my)*Math.sign(ay);
     const lateral=Math.abs(center(box,x)-mx);
     const crosses=box[x]<mx&&box[x+3]>mx;
     // Small beads, lights and hardware can share the clear material with a
     // windscreen. Their distance from the cabin is not a windscreen label.
     if(/lens|lamp|drl|light|透镜|灯罩/i.test(name))return 'body';
     if(namedSide&&!crosses)return side(box);
     if(Math.max(across,high,long)<w*.045||
       (Math.abs(along)>d*.30&&(lateral>w*.245||Math.max(high,long)<w*.04)))return 'body';
     if(!crosses&&lateral>w*.245)return side(box);
     if(/sunroof|天窗/i.test(name))return 'body';
     return along>=0?'front':'rear';
   }
   // Cache only the island labels, not another copy of the triangle buffers.
   const islands=part.indices&&part.positions&&part.vertices&&part.vertices<=1500000&&part.triangles<=1200000?
     M.pieces(part):null;
   const labels=[],sizes=new Map();
   for(const piece of islands?.length?islands:[part]){
     const box=piece.bounds,key=classify(box);
     const [a,b]=[0,1,2].map(k=>width(box,k)).sort((a,b)=>b-a);
     labels.push(key);
     sizes.set(key,(sizes.get(key)||0)+a*b);
   }
   // Leave the original ID on the largest sheet, even when many tiny parts
   // contain more triangles. Never use the combined box as a location hint.
   const ordered=[...sizes.keys()].sort((a,b)=>sizes.get(b)-sizes.get(a));
   const ahead=(center(part.bounds,y)-my)*Math.sign(ay)>=0;
   return memo[front]={main:ordered[0],side:side(part.bounds),ahead,labels,ordered};
 }
 // A named rear side pane must never borrow a front door's window motor
 // just because the donor only has two movable windows.
 function special(name,key,ahead){
   if(key!=='left'&&key!=='right')return;
   const side=key==='left'?'l':'r';
   if(/glass[ _-]?[lr]r|window_[lr]r|后三角|后侧窗/i.test(name))
     return ['window_'+side+'r','window_quarter_'+side+'r'];
   if(/quarter|三角窗/i.test(name))return ['window_quarter_'+side+(ahead?'f':'r')];
 }
 function supports(rig,key,mode){
   if(!Object.hasOwn(socket,key))return false;
   if(!rig||key==='body')return true;
   if(mode==='fixed'&&(key==='left'||key==='right')){
     if(!rig.bones.some(b=>/^door_[dp]side_f$/.test(b.name)))return false;
     return V.compiler.attachmentInfo(rig,key+'Door').supported;
   }
   return rig.bones.some(b=>b.name===socket[key]);
 }
 function resolve(model,p,rig){
   const result=new Map();
   for(const part of model.parts){
     const e=read(p,part.id)||{};
     if(e.hidden||role(part,e)!=='玻璃')continue;
     let key;
     if(e.attach!==undefined)key=({leftDoor:'left',rightDoor:'right',body:'body'})[e.attach]||'other';
     else if(e.member===''||e.windowMode==='body')key='body';
     else if(e.glassBinding!==undefined)key=e.glassBinding;
     else {
       const m=measure(model,part,p.build.front);
       key=e.windowMode?m.side:m.main;
       if(!e.windowMode&&rig){
         const names=special(part.name,key,m.ahead);
         if(names?!rig.bones.some(b=>names.includes(b.name)):
           !supports(rig,key)&&!supports(rig,key,'fixed'))key='body';
       }
     }
     result.set(part.id,key);
   }
   return result;
 }
 function assign(p,id,key){
   if(key!=='auto'&&!Object.hasOwn(socket,key))throw Error('请选择可用的玻璃归属。');
   const e=p.edits[id]??={};
   if(p.guide){
     if(e.attach!==undefined)V.guideData.invalidate(p,'motion');
     const step=V.members.stepOf(e.member);
     if(step)V.guideData.invalidate(p,step);
     V.guideData.invalidate(p,'damage');
   }
   for(const k of ['attach','member','detachedFrom','windowMode','glassBinding','noPlate','tilt'])delete e[k];
   if(key!=='auto')e.glassBinding=key;
   if(!Object.keys(e).length)delete p.edits[id];
 }
 function partitions(model,p){
   const parts=[],sets=new Set((p.sets||[]).flatMap(g=>g.ids));
   let size=model.parts.length;
   for(const part of model.parts){
     const e=read(p,part.id)||{};
     if(role(part,e)!=='玻璃'||e.hidden||sets.has(part.id)||e.glassBinding||e.windowMode||
       e.attach!==undefined||e.member!==undefined)continue;
     const n=measure(model,part,p.build.front).ordered.length;
     if(n>1){parts.push(part);size+=n-1}
   }
   return {parts,overflow:size>1024};
 }
 function mixed(model,p){
   const {parts,overflow}=partitions(model,p);
   return overflow?[]:parts.map(part=>part.id);
 }
 // Reuse the ordinary cut history. Edits inherit to every extracted child;
 // no source buffers are rewritten, and reopening needs no re-identification.
 function split(model,p,sourceIds){
   const {parts:pending,overflow}=partitions(model,p);
   if(!pending.length)return model;
   // Do not block importing a large model or a manual binding of a complete
   // pane. A build that still needs an impossible partition must stop.
   if(overflow){
     if(sourceIds)throw Error('混合玻璃拆分后分件过多，请先手动分配或减少分件。');
     return model;
   }
   const q={...p,edits:{...p.edits},cuts:[...(p.cuts||[])]};
   let out=model;
   for(const part of pending){
     const id=part.id;
     const {ordered,labels}=measure(model,part,p.build.front);
     const byVertex=new Uint8Array(part.vertices);
     for(const [i,island] of M.pieces(part).entries()){
       const label=ordered.indexOf(labels[i]);
       for(const v of island._sourceVertices)byVertex[v]=label;
     }
     // After each cut the remainder is renumbered in the previous face order.
     for(let k=ordered.length-1;k>0;k--){
       const faces=[];
       for(let i=0,j=0;i<part.indices.length;i+=3){
         const label=byVertex[part.indices[i]];
         if(label>k)continue;
         if(label===k)faces.push(j);
         j++;
       }
       const result=M.cuts.divide(q,out,{[id]:faces});
       out=result.model;
       sourceIds?.set(result.ids[0],id);
     }
   }
   p.cuts=q.cuts;p.edits=q.edits;
   return out;
 }
 function specialSockets(model,part,front,key){
   if(key==='left'||key==='right')return special(part.name,key,measure(model,part,front).ahead);
 }
 V.glass={socket,resolve,supports,assign,mixed,split,specialSockets};
})();
