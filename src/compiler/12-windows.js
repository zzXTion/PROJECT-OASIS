// A wraparound door may contain a roof panel, fixed lower pane and an
// independently opening insert in the same primitive. Work on whole connected
// islands only. Test the hole in side projection before choosing its insert.
(() => {
 'use strict';
 const V=globalThis.VW,cache=new WeakMap();
 const spans=b=>[0,1,2].map(i=>b[i+3]-b[i]);
 function contains(part,x,y,d){
   const {positions:a,indices:f}=part;
   for(let k=0;k<f.length;k+=3){
     let neg=false,pos=false;
     for(let j=0;j<3;j++){
       const i=f[k+j]*3,h=f[k+(j+1)%3]*3;
       const v=(a[i+d]-x)*(a[h+1]-y)-(a[i+1]-y)*(a[h+d]-x);
       if(v>0)pos=true;else if(v<0)neg=true;
     }
     if(pos!==neg)return true;
   }
   return false;
 }
 function detect(model,front){
   const src=model._original||model,w=front.endsWith('Z')?0:2,d=2-w;
   if(!cache.has(src))cache.set(src,{});
   const saved=cache.get(src);
   if(saved[w])return saved[w];
   const width=spans(src.bounds)[w],center=src.bounds[w]+width/2;
   const groups=[],holes=[];
   for(const part of src.parts){
     if(part.role!=='玻璃'||/lamp|lens|light|灯罩|透镜/i.test(part.name))continue;
     const b=part.bounds,size=spans(b);
     if(b[w]<center-width*.01&&b[w+3]>center+width*.01||size[d]<width*.11||size[1]<width*.04)continue;
     const pieces=V.model.pieces(part);
     if(!pieces||pieces.length<2||pieces.length>24)continue;
     groups.push(pieces);
     for(const a of pieces){
       const box=a.bounds,s=spans(box);
       if(s[d]<.14*width||s[1]<.055*width||s[w]>.23*width)continue;
       const y=box[1]+s[1]/2,x=box[d]+s[d]/2;
       if(!contains(a,x,y,d))continue;
       const frame=pieces.find(b=>b!==a&&spans(b.bounds)[d]>s[d]*1.12&&spans(b.bounds)[1]>s[1]*1.15&&
         [0,1,2].every(i=>box[i]>=b.bounds[i]-.01*width&&box[i+3]<=b.bounds[i+3]+.01*width)&&
         !contains(b,x,y,d)&&[.12,.88].some(t=>contains(b,x,b.bounds[1]+spans(b.bounds)[1]*t,d)));
       if(frame)holes.push(box);
     }
   }
   const modes=new Map(),splits=[],fixed=[];
   for(const pieces of groups){
     const moving=pieces.filter(a=>holes.some(b=>b.every((v,k)=>Math.abs(a.bounds[k]-v)<width*.014)));
     if(!moving.length)continue;
     splits.push(pieces[0].sourceId);
     for(const part of pieces){
       modes.set(part.id,moving.includes(part)?'moving':'fixed');
       if(!moving.includes(part))fixed.push(part.bounds);
     }
   }
   // A separate interior liner may match an exterior roof insert exactly.
   for(const part of src.parts)if(part.role==='玻璃'&&fixed.some(box=>box.every((v,k)=>Math.abs(part.bounds[k]-v)<width*.014)))
     modes.set(part.id,'fixed');
   return saved[w]={modes,splits};
 }
 function expand(model,p,rig){
   const sourceIds=new Map();
   if(V.glass){
     // Old projects are not rewritten when opened. Partition a temporary
     // copy and trace each new draw back to the user's original selection.
     const next={...p};
     const expanded=V.glass.split(model,next,sourceIds);
     if(expanded!==model){model=expanded;p=next}
   }
   const none={model,p,sourceIds,n:0};
   if(!V.model?.pieces||!rig||!['window_lf','window_rf'].every(name=>rig.bones.some(b=>b.name===name)))return none;
   const {modes,splits}=detect(model,p.build.front);
   if(!splits.length)return none;
   const add=splits.filter(id=>!p.edits[id]?.glassBinding&&!p.splits?.includes(id)&&!p.cuts?.some(op=>op.id===id)&&!p.sets?.some(s=>s.ids.includes(id)));
   const list=[...(p.splits||[]),...add];
   const expanded=!add.length?model:p.cuts?.length?V.members.expand({...p,splits:list},model):V.model.splitParts(model,list);
   if(expanded.parts.length>1024)return {...none,skipped:true};
   const edits={...p.edits};
   let n=0;
   for(const x of expanded.parts){
     if(!modes.has(x.id))continue;
     if(add.includes(x.sourceId))sourceIds.set(x.id,x.sourceId);
     const e=edits[x.id]||p.edits[x.sourceId]||{};
     if(e.hidden||e.glassBinding!==undefined||e.windowMode!==undefined||e.attach!==undefined||e.member!==undefined||V.members.role(x,e)!=='玻璃'){
       if(sourceIds.has(x.id)&&p.edits[x.sourceId])edits[x.id]={...e};
       continue;
     }
     const windowMode=modes.get(x.id);
     edits[x.id]={...e,windowMode};
     if(windowMode==='moving')n++;
   }
   for(const id of add)delete edits[id];
   return {model:expanded,p:{...p,edits},sourceIds,n};
 }
 V.windows={detect,expand};
})();
