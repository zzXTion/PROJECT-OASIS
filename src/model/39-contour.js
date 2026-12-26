// Screen-space selection uses one frontmost triangle per CSS pixel. Geometry
// intersections are solved in the original triangle, never on the pixel grid.
(()=>{
 'use strict';
 const M=globalThis.VW.model;
 const cross=(a,b,x,y)=>(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]);
 const first=x=>Math.ceil(x-.5);
 const last=x=>Math.floor(x-.5);
 function fill(screen,indices,base,width,height,depth,owner,skip){
   for(let j=0;j<indices.length;j+=3){
     if(skip?.[j/3])continue;
     const i=3*indices[j],k=3*indices[j+1],l=3*indices[j+2];
     const wa=screen[i+2],wb=screen[k+2],wc=screen[l+2];
     if(!(wa>0&&wb>0&&wc>0))continue;
     const x=screen[i],y=screen[i+1],bx=screen[k],by=screen[k+1],cx=screen[l],cy=screen[l+1];
     const x0=Math.max(0,first(Math.min(x,bx,cx))),x1=Math.min(width-1,last(Math.max(x,bx,cx)));
     const y0=Math.max(0,first(Math.min(y,by,cy))),y1=Math.min(height-1,last(Math.max(y,by,cy)));
     if(x1<x0||y1<y0)continue;
     const det=(bx-x)*(cy-y)-(by-y)*(cx-x);
     if(!Number.isFinite(det)||Math.abs(det)<1e-10)continue;
     const db=(cy-y)/det,dc=(y-by)/det,qa=1/wa,qb=1/wb-qa,qc=1/wc-qa;
     for(let v=y0;v<=y1;v++){
       const dy=v+.5-y,dx=x0+.5-x;
       let b=db*dx-(cx-x)*dy/det,c=dc*dx+(bx-x)*dy/det;
       for(let u=x0,p=v*width+x0;u<=x1;u++,p++,b+=db,c+=dc){
         if(b< -1e-9||c< -1e-9||b+c>1+1e-9)continue;
         const z=qa+b*qb+c*qc;
         if(z>depth[p]){depth[p]=z;owner[p]=base+j/3}
       }
     }
   }
 }
 function inside(points,x,y){
   let yes=false;
   for(let i=0,j=points.length-1;i<points.length;j=i++){
     const a=points[j],b=points[i];
     if((a[1]>y)!==(b[1]>y)&&x<a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]))yes=!yes;
   }
   return yes;
 }
 // A line evaluated in CSS pixels is linear in model barycentrics after
 // multiplying each vertex value by its clip W. A=(0,0), B=(1,0), C=(0,1).
 const line=(t,a,b,sign=1)=>t.map(p=>sign*p[2]*cross(a,b,p[0],p[1]));
 const value=(d,p)=>d[0]+p[0]*(d[1]-d[0])+p[1]*(d[2]-d[0]);
 function split(poly,d){
   const yes=[],no=[],eps=1e-12*Math.max(Math.abs(d[0]),Math.abs(d[1]),Math.abs(d[2]));
   if(poly.every(p=>value(d,p)>=-eps))return [poly,null];
   if(poly.every(p=>value(d,p)<=eps))return [null,poly];
   let a=poly.at(-1),x=value(d,a);
   for(const b of poly){
     const y=value(d,b);
     if(x>eps&&y< -eps||x< -eps&&y>eps){
       const s=x/(x-y),p=[a[0]+s*(b[0]-a[0]),a[1]+s*(b[1]-a[1])];
       yes.push(p);no.push(p);
     }
     if(y>=-eps)yes.push(b);
     if(y<=eps)no.push(b);
     a=b;x=y;
   }
   return [yes.length>=3?yes:null,no.length>=3?no:null];
 }
 function selected(t,cell,points){
   let x=0,y=0,w=0;
   for(const p of cell){
     const a=(1-p[0]-p[1])*t[0][2],b=p[0]*t[1][2],c=p[1]*t[2][2];
     x+=a*t[0][0]+b*t[1][0]+c*t[2][0];
     y+=a*t[0][1]+b*t[1][1]+c*t[2][1];w+=a+b+c;
   }
   return inside(points,x/w,y/w);
 }
 // Remove the portion of a selected cell hidden by a nearer face. The
 // occluder's three edge half-planes and its reciprocal-depth plane define
 // a convex polygon, even where the two triangles intersect in space.
 function subtract(t,occluder,cells,outside){
   const [a,b,c]=occluder,area=cross(a,b,c[0],c[1]),sign=Math.sign(area);
   const planes=[line(t,a,b,sign),line(t,b,c,sign),line(t,c,a,sign)];
   const delta=t.map(p=>{
     const u=cross(b,c,p[0],p[1])/area,v=cross(c,a,p[0],p[1])/area;
     return (u/a[2]+v/b[2]+(1-u-v)/c[2])*p[2]-1;
   });
   if(delta.some(d=>d< -1e-10))planes.push(delta);
   const kept=[];
   for(let cell of cells){
     if(planes.some(d=>cell.every(p=>value(d,p)<=0))){kept.push(cell);continue}
     for(const plane of planes){
       const [front,rest]=split(cell,plane);
       if(rest)kept.push(rest);
       cell=front;
       if(!cell)break;
     }
     if(cell)outside.push(cell);
   }
   return kept;
 }
 function triangles(cells){
   const unit=M.cuts.unit,out=[];
   for(const cell of cells){
     const points=cell.map(([x,y])=>{
       const b=Math.max(0,Math.min(unit,Math.round(unit*x)));
       return [b,Math.abs(1-x-y)<1e-10?unit-b:Math.max(0,Math.min(unit-b,Math.round(unit*y)))];
     });
     for(let i=2;i<points.length;i++){
       const a=points[0],b=points[i-1],c=points[i];
       if(cross(a,b,c[0],c[1])>0)out.push(...a,...b,...c);
     }
   }
   return out;
 }
 function raster(items,width,height){
   width=Math.ceil(width);height=Math.ceil(height);
   if(!(width>0&&height>0&&width*height<=16777216))throw Error('请在尺寸合适的三维视图中选取表面。');
   const depth=new Float64Array(width*height),owner=new Uint32Array(width*height),parts=[];
   let base=1;
   for(const {part,screen,skip} of items){
     if(!part.indices.length)continue;
     parts.push({part,screen,base});
     fill(screen,part.indices,base,width,height,depth,owner,skip);
     base+=part.indices.length/3;
   }
   function find(id){
     let lo=0,hi=parts.length;
     while(lo+1<hi){
       const mid=(lo+hi)>>1;
       if(parts[mid].base<=id)lo=mid;else hi=mid;
     }
     return parts[lo];
   }
   function triangle(id){
     const {base,part,screen}=find(id),n=(id-base)*3;
     return [0,1,2].map(i=>{
       const v=3*part.indices[n+i];
       return [screen[v],screen[v+1],screen[v+2]];
     });
   }
   function brush(x,y,radius){
     const hits=new Set(),result={};
     if(![x,y,radius].every(Number.isFinite)||radius<0)return result;
     const lo=Math.max(0,first(y-radius)),hi=Math.min(height-1,last(y+radius));
     for(let v=lo;v<=hi;v++){
       const r=Math.sqrt(Math.max(0,radius*radius-(v+.5-y)**2));
       const end=Math.min(width-1,last(x+r));
       for(let u=Math.max(0,first(x-r));u<=end;u++){
         const id=owner[v*width+u];if(id)hits.add(id);
       }
     }
     for(const id of [...hits].sort((a,b)=>a-b)){
       const {part,base}=find(id);
       (result[part.id]??=[]).push(id-base);
     }
     return result;
   }
   function cut(input){
     const points=input.filter((p,i)=>!i||p[0]!==input[i-1][0]||p[1]!==input[i-1][1]);
     if(points.length>1&&points[0][0]===points.at(-1)[0]&&points[0][1]===points.at(-1)[1])points.pop();
     if(points.length<3||points.length>32||!points.every(p=>Number.isFinite(p[0])&&Number.isFinite(p[1])))
       throw Error('请沿分件轮廓选择 3 至 32 个点。');
     const selection={},edges={},hits=new Set(),rows=[];
     const segments=points.map((a,i)=>[a,points[(i+1)%points.length]]);
     const y0=Math.max(0,Math.floor(Math.min(...points.map(p=>p[1]))));
     const y1=Math.min(height-1,Math.floor(Math.max(...points.map(p=>p[1]))));
     const crop=points.some(([x,y])=>x<0||y<0||x>width||y>height);
     for(let v=y0;v<=y1;v++){
       const xs=[],y=v+.5,ranges=[];
       // Include the boundary pixels even if the path misses their centres.
       // The subsequent geometric test decides which side of the path to keep.
       for(const [a,b] of segments){
         if(Math.min(a[1],b[1])>v+1||Math.max(a[1],b[1])<v)continue;
         const at=z=>a[0]+(b[0]-a[0])*Math.min(1,Math.max(0,(z-a[1])/(b[1]-a[1])));
         if((a[1]>y)!==(b[1]>y))xs.push(at(y));
         const x0=a[1]===b[1]?a[0]:at(v),x1=a[1]===b[1]?b[0]:at(v+1);
         ranges.push([Math.min(x0,x1),Math.max(x0,x1)]);
       }
       xs.sort((a,b)=>a-b);
       for(let i=0;i<xs.length;i+=2)ranges.push([xs[i],xs[i+1]]);
       const spans=rows[v]=[];
       for(const [a,b] of ranges.sort((a,b)=>a[0]-b[0])){
         const l=Math.max(0,Math.floor(a)),r=Math.min(width,Math.floor(b)+1);
         if(l>=r)continue;
         if(spans.length&&l<=spans.at(-1))spans[spans.length-1]=Math.max(spans.at(-1),r);
         else spans.push(l,r);
       }
       for(let j=0;j<spans.length;j+=2)for(let u=spans[j];u<spans[j+1];u++){
         const id=owner[v*width+u];if(id)hits.add(id);
       }
     }
     let cost=0;
     for(const id of [...hits].sort((a,b)=>a-b)){
       const {part,base}=find(id),face=id-base,t=triangle(id),[a,b,c]=t;
       const minX=Math.min(a[0],b[0],c[0]),maxX=Math.max(a[0],b[0],c[0]);
       const minY=Math.min(a[1],b[1],c[1]),maxY=Math.max(a[1],b[1],c[1]);
       const sign=Math.sign(cross(a,b,c[0],c[1])),occluders=new Set();
       for(let v=Math.max(y0,first(minY));v<=Math.min(y1,last(maxY));v++){
         const spans=rows[v];
         for(let j=0;j<spans.length;j+=2){
           const l=Math.max(spans[j],first(minX)),r=Math.min(spans[j+1],last(maxX)+1);
           for(let u=l;u<r;u++){
             const q=owner[v*width+u];
             if(q&&q!==id&&sign*cross(a,b,u+.5,v+.5)>1e-8&&sign*cross(b,c,u+.5,v+.5)>1e-8&&
                sign*cross(c,a,u+.5,v+.5)>1e-8)occluders.add(q);
           }
         }
       }
       let cells=[[[0,0],[1,0],[0,1]]];
       for(const [p,q] of segments){
         if(Math.max(p[0],q[0])<minX||Math.min(p[0],q[0])>maxX||
            Math.max(p[1],q[1])<minY||Math.min(p[1],q[1])>maxY)continue;
         const d=line(t,p,q);
         if(Math.min(...d)>=0||Math.max(...d)<=0)continue;
         const next=[];
         for(const cell of cells){
           const [yes,no]=split(cell,d);
           if(yes)next.push(yes);
           if(no)next.push(no);
         }
         cells=next;
       }
       const outside=[];let visible=[];
       for(const cell of cells)(selected(t,cell,points)?visible:outside).push(cell);
       if(crop&&(minX<0||minY<0||maxX>width||maxY>height)){
         for(const d of [t.map(p=>p[0]*p[2]),t.map(p=>p[1]*p[2]),
             t.map(p=>(width-p[0])*p[2]),t.map(p=>(height-p[1])*p[2])]){
           const kept=[];
           for(const cell of visible){
             const [yes,no]=split(cell,d);
             if(yes)kept.push(yes);
             if(no)outside.push(no);
           }
           visible=kept;
         }
       }
       for(const q of occluders){
         if(!visible.length)break;
         visible=subtract(t,triangle(q),visible,outside);
       }
       if(!visible.length)continue;
       if(outside.length){
         const inner=triangles(visible),outer=triangles(outside);
         if(!inner.length)continue;
         if(outer.length){
           cost+=inner.length+outer.length;
           if(cost>=600000)throw Error('切割边界过于复杂，请放大局部并分次描边。');
           (edges[part.id]??=[]).push([face,inner,outer]);continue;
         }
       }
       (selection[part.id]??=[]).push(face);
     }
     return {selection,edges};
   }
   return {brush,cut};
 }
 // Subtract areas already covered by earlier strokes on the same source
 // triangle. Coordinates here are integer barycentrics on a common plane.
 function uncovered(tri,previous){
   const unit=M.cuts.unit,t=[[0,0,1],[unit,0,1],[0,unit,1]];
   const vertices=(a,i)=>[[a[i],a[i+1]],[a[i+2],a[i+3]],[a[i+4],a[i+5]]];
   let cells=[vertices(tri,0).map(([x,y])=>[x/unit,y/unit])];
   for(const list of previous)for(let i=0;i<list.length;i+=6){
     const q=vertices(list,i);
     if(!cross(q[0],q[1],...q[2]))continue;
     cells=subtract(t,q.map(v=>[...v,1]),cells,[]);
     if(!cells.length)return [];
     if(cells.length>6000)throw Error('切割边界过于复杂，请放大局部并分次描边。');
   }
   return triangles(cells);
 }
 M.contour={raster,uncovered};
})();
