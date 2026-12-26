// Ordered partitions of triangle lists. Untouched faces keep their parent ID.
// A boundary vertex is stored as barycentric coordinates in a source triangle.
(()=>{
 'use strict';
 const V=globalThis.VW,M=V.model,unit=1000000;
 const need=(v,msg='分区记录无效，请重新选择表面。')=>{if(!v)throw Error(msg)};
 const name=(id,i)=>id.split('g')[0]+'g'+(i+1);
 const regular=/^n\d+p\d+(?:i\d+)?(?:g\d+)?$/;
 const sourceOf=id=>id.split(/[ig]/)[0];
 const tri=(a,i)=>((a[i+2]-a[i])*(a[i+5]-a[i+1])-(a[i+3]-a[i+1])*(a[i+4]-a[i]))/(unit*unit);
 function validate(p){
   const cuts=p.cuts||[],created=new Set(),sp=new Set(p.splits);
   need(Array.isArray(cuts)&&cuts.length<=1024);
   let cost=0,points=0;
   const idOK=id=>typeof id==='string'&&regular.test(id)&&sp.has(sourceOf(id))===id.split('g')[0].includes('i')&&
     (!id.includes('g')||created.has(id));
   for(const [i,op] of cuts.entries()){
     need(op&&idOK(op.id)&&Number.isSafeInteger(op.n)&&op.n>0&&op.n<=8000000&&
       Array.isArray(op.spans)&&op.spans.length%2===0&&Array.isArray(op.edge)&&
       (cost+=op.n)<=40000000,'拆分记录过大或与源模型不匹配。');
     let end=0,count=0;
     for(let j=0;j<op.spans.length;j+=2){
       const x=op.spans[j],len=op.spans[j+1];end=x+len;
       need(Number.isInteger(x)&&Number.isInteger(len)&&len>0&&x>=(j?op.spans[j-2]+op.spans[j-1]:0)&&end<=op.n);count+=len;
     }
     let pos=-1,r=0;
     for(const entry of op.edge){
       need(Array.isArray(entry)&&entry.length===3);
       const [face,inside,outside]=entry;
       need(Number.isInteger(face)&&face>pos&&face<op.n);pos=face;
       while(r<op.spans.length&&face>=op.spans[r]+op.spans[r+1])r+=2;
       need(r>=op.spans.length||face<op.spans[r]);
       let sum=0;
       for(const a of [inside,outside]){
         need(Array.isArray(a)&&a.length&&a.length%6===0&&(points+=a.length)<600000);
         for(let k=0;k<a.length;k+=2)need(Number.isInteger(a[k])&&Number.isInteger(a[k+1])&&a[k]>=0&&a[k+1]>=0&&a[k]+a[k+1]<=unit);
         for(let k=0;k<a.length;k+=6){const area=tri(a,k);need(area>0);sum+=area}
       }
       need(Math.abs(sum-1)<.00003,'切割边界不完整，请减少描点或换个视角。');
     }
     need(op.edge.length||count>0&&count<op.n);created.add(name(op.id,i));
   }
   if(p.sets!==undefined){
     need(Array.isArray(p.sets)&&p.sets.length<=1024);
     const seen=new Set();
     for(const s of p.sets){
       need(s&&typeof s.label==='string'&&s.label.trim()&&s.label.length<=40&&Array.isArray(s.ids)&&s.ids.length>0);
       for(const k of s.ids){need(idOK(k)&&!seen.has(k));seen.add(k)}
     }
   }
   return created;
 }
 function subset(part,op,mask,inside,id,label){
   const {indices:src}=part,verts=[],ids=new Map(),mix=new Map(),out=[];
   const add=(key,v,weights)=>{
     if(!ids.has(key)){ids.set(key,verts.length);if(weights)mix.set(verts.length,weights);verts.push(v)}
     out.push(ids.get(key));
   };
   const whole=v=>add(v,v);
   let edgeIndex=0;
   for(let face=0;face<op.n;face++){
     const edge=op.edge[edgeIndex];
     if(edge&&edge[0]===face){
       edgeIndex++;
       const pts=edge[inside?1:2];
       for(let i=0;i<pts.length;i+=2){
         const b=pts[i],c=pts[i+1],a=unit-b-c;
         if(a===unit||b===unit||c===unit){whole(src[face*3+(a===unit?0:b===unit?1:2)]);continue}
         const w=[a,b,c].map((n,j)=>[src[face*3+j],n/unit]).filter(x=>x[1]).sort((a,b)=>a[0]-b[0]);
         add(w.map(([i,x])=>i+'@'+x).join('/'),w[0][0],w);
       }
     }else if(label===undefined?!!mask[face]===inside:mask[face]===label){
       whole(src[3*face]);whole(src[3*face+1]);whole(src[3*face+2]);
     }
   }
   need(out.length>0);
   const compact=(data,size,normal=false)=>{
     if(!data)return null;
     const a=new Float32Array(verts.length*size);
     for(let i=0;i<verts.length;i++){
       const w=mix.get(i);
       for(let j=0;j<size;j++)a[i*size+j]=w?w.reduce((s,[v,f])=>s+f*data[v*size+j],0):data[verts[i]*size+j];
       if(normal&&w){
         const n=i*3,l=Math.hypot(a[n],a[n+1],a[n+2])||1;
         for(let j=0;j<3;j++)a[n+j]/=l;
       }
     }
     return a;
   };
   const positions=compact(part.positions,3),normals=compact(part.normals,3,true),uvs=new Map();
   const uv=data=>{if(!uvs.has(data))uvs.set(data,compact(data,2));return uvs.get(data)};
   const textures=Object.fromEntries(Object.entries(part.textures||{}).map(([k,t])=>[k,{...t,uv:uv(t.uv)}]));
   const child={...part,sourceId:sourceOf(id),id,vertices:verts.length,triangles:out.length/3,indices:new Uint32Array(out),
     positions,normals,uv:uv(part.uv),textures,cabinVertexColor:compact(part.cabinVertexColor,4),
     bounds:M._space.transformPositions(positions)};
   const original=i=>part._sourceVertices?.[i]??i,weights=new Map();
   for(let i=0;i<verts.length;i++){
     const w=mix.get(i),prior=part._mix?.get(verts[i]);
     if(!w){if(prior)weights.set(i,prior);continue}
     const acc=new Map();
     for(const [j,q] of w)for(const [v,r] of part._mix?.get(j)||[[original(j),1]])acc.set(v,(acc.get(v)||0)+q*r);
     weights.set(i,[...acc]);
   }
   Object.defineProperties(child,{_inverse:{value:part._inverse},_flipped:{value:part._flipped},_world:{value:part._world},
     _sourceVertices:{value:Uint32Array.from(verts,original)},_mix:{value:weights}});
   return child;
 }
 // Clip in barycentric space. One quantised intersection per edge is used
 // by both doors, even when adjacent source faces traverse it in reverse.
 // row = [original face, front label, rear label, signed offsets at A/B/C].
 function linerTriangles(row){
   need(Array.isArray(row)&&row.length===6);
   const d=row.slice(3),corners=[[0,0],[unit,0],[0,unit]],polys=[[],[]];
   need(d.every(x=>Number.isFinite(x)&&Math.abs(x)<=2)&&Math.min(...d)<0&&Math.max(...d)>0);
   for(let i=0;i<3;i++){
     const j=(i+1)%3;
     if(d[i]>=0)polys[0].push(corners[i]);
     if(d[i]<=0)polys[1].push(corners[i]);
     if(d[i]===0||d[j]===0||(d[i]>0)===(d[j]>0))continue;
     const pos=d[i]>0?i:j,neg=d[i]<0?i:j;
     const t=Math.max(1,Math.min(unit-1,Math.round(unit*d[pos]/(d[pos]-d[neg]))));
     const xy=corners[pos].map((v,k)=>v+(corners[neg][k]-v)*t/unit);
     for(const poly of polys)poly.push(xy);
   }
   let sum=0;
   const triangles=polys.map(poly=>{
     const pts=[];
     for(let i=2;i<poly.length;i++){
       pts.push(...poly[0],...poly[i-1],...poly[i]);
       const area=tri(pts,pts.length-6);
       need(area>0);sum+=area;
     }
     need(pts.length===6||pts.length===12);
     return pts;
   });
   need(Math.abs(sum-1)<1e-9);
   return triangles;
 }
 function partitionLiners(part,labels,count,rows){
   need(Array.isArray(rows)&&rows.length>0&&rows.length<=Math.min(part.triangles,32768));
   const edges=Array.from({length:count},()=>[]);
   let last=-1;
   for(const row of rows){
     const [front,rear]=linerTriangles(row),[f,a,b]=row;
     need(Number.isInteger(f)&&f>last&&f<part.triangles&&a!==b&&
       [a,b].every(x=>Number.isInteger(x)&&x>=0&&x<count)&&(labels[f]===a||labels[f]===b));
     last=f;
     // Preserve the original face numbers in saved spans. During expansion
     // neither target may receive the unsplit source triangle as well.
     labels[f]=255;
     edges[a].push([f,front]);
     edges[b].push([f,rear]);
   }
   return edges.map((edge,j)=>subset(part,{n:part.triangles,edge},labels,true,j?part.id+'g'+j:part.id,j));
 }
 function apply(base,cuts,offset=0){
   const parts=base.parts.slice();
   need(parts.length+cuts.length<=1024,'本次拆分会超出 1024 个分件，请缩小选区。');
   for(const [index,op] of cuts.entries()){
     const slot=parts.findIndex(x=>x.id===op.id),part=parts[slot];
     need(part&&op.n===part.triangles,'拆分记录与模型不匹配。');
     const mask=new Uint8Array(op.n);
     for(let i=0;i<op.spans.length;i+=2)mask.fill(1,op.spans[i],op.spans[i]+op.spans[i+1]);
     parts.splice(slot,1,subset(part,op,mask,false,op.id),subset(part,op,mask,true,name(op.id,index+offset)));
   }
   const model={...base,parts,vertices:parts.reduce((n,t)=>n+t.vertices,0),triangles:parts.reduce((n,t)=>n+t.triangles,0)};
   need(model.vertices<=8000000&&model.triangles<=8000000,'切割后模型过大，请缩小选区。');
   Object.defineProperties(model,{_original:{value:base._original||base},_source:{value:base._source}});
   return model;
 }
 function expand(p,m){
   const base=M.splitParts(m,p.splits||[]);
   if(!p.cuts?.length&&!p.sets?.length)return base;
   validate(p);
   const model=p.cuts?.length?apply(base,p.cuts):base;
   const ids=new Set(model.parts.map(a=>a.id));
   for(const group of p.sets||[])need(group.ids.every(id=>ids.has(id)),'组合记录与分件不一致。');
   return model;
 }
 // A whole selected primitive needs no extra geometry. Otherwise the new
 // primitive inherits appearance and all source channels before assignment.
 function divide(p,model,selection,edges={}){
   const offset=p.cuts?.length||0,ops=[],ids=[];
   const active=new Set(model.parts.map(x=>x.id));
   need([...Object.keys(selection),...Object.keys(edges)].every(id=>active.has(id)),'选区与当前分件不一致。');
   for(const part of model.parts){
     const id=part.id,edge=edges[id]||[],list=[...new Set(selection[id]||[])].sort((a,b)=>a-b);
     if(!edge.length&&!list.length)continue;
     need(list.every(i=>Number.isSafeInteger(i)&&i>=0&&i<part.triangles),'选区与当前模型不一致，请重新点选。');
     if(!edge.length&&list.length===part.triangles){ids.push(id);continue}
     const spans=[];
     for(const i of list){
       if(spans.length&&spans.at(-2)+spans.at(-1)===i)spans[spans.length-1]++;
       else spans.push(i,1);
     }
     const target=name(id,offset+ops.length);
     ops.push({id,n:part.triangles,spans,edge});ids.push(target);
     if(p.edits[id])p.edits[target]=structuredClone(p.edits[id]);
   }
   need(ids.length,'没有选中表面。');
   if(!ops.length)return {model,ids};
   (p.cuts??=[]).push(...ops);
   validate(p);
   return {model:apply(model,ops,offset),ids};
 }
 M.cuts={validate,expand,divide,unit,linerTriangles,partitionLiners};
})();
