// Partition the real, reduced paint surface into two complementary materials.
// Every clipping edge produces a shared intersection in position, normal and UV
// space. There is no floating second shell, and a door keeps its original joint.
(() => {
 'use strict';
 const A=globalThis.VW.compiler.liveryArt;
 const {width:W,height:H,left,top,size}=A;
 const need=(ok,msg)=>{if(!ok)throw Error('涂装 · '+msg)};
 const complex='轮廓过于复杂，请减少透明碎点或改用实底图案。';
 const counts=ix=>Math.ceil(ix.length/65535);
 function area({indices:ix,positions:p}){
   let sum=0;
   for(let i=0;i<ix.length;i+=3){
     const a=ix[i]*3,b=ix[i+1]*3,c=ix[i+2]*3;
     const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
     const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
     sum+=Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u);
   }
   return sum*.5;
 }
 function split(poly,dx,dy,bias){
   const low=[],high=[];
   let below=false,above=false;
   let a=poly.at(-1),f=dx*a[0]+dy*a[1]+bias;
   for(const b of poly){
     const g=dx*b[0]+dy*b[1]+bias;
     below||=g<0;above||=g>0;
     if(f*g<0){
       const t=f/(f-g),mid=[];
       for(let j=0;j<8;j++)mid.push(a[j]+t*(b[j]-a[j]));
       // Exact pixel boundaries keep thin stripes and cuts on shared edges.
       if(!dy)mid[0]=-bias/dx;
       if(!dx)mid[1]=-bias/dy;
       low.push(mid);high.push(mid);
     }
     if(g<=0)low.push(b);
     if(g>=0)high.push(b);
     a=b;f=g;
   }
   // Tangencies have no area on the other side. This also handles a face
   // with degenerate UVs that lies exactly on a boundary.
   return !below?[[],poly]:!above?[poly,[]]:[low,high];
 }
 function builder(ink,budget){
   const positions=[],normals=[],indices=[],coords=[],seen=new Map();
   function index(v){
     let i=seen.get(v);
     if(i!==undefined)return i;
     i=positions.length/3;seen.set(v,i);
     positions.push(v[2],v[3],v[4]);
     const length=Math.hypot(v[5],v[6],v[7]);
     if(length>1e-12)normals.push(v[5]/length,v[6]/length,v[7]/length);
     else normals.push(0,0,1);
     if(ink)coords.push((left+v[0])/size,(top+v[1])/size);
     return i;
   }
   function add(poly){
     if(poly.length<3)return;
     budget.faces-=poly.length-2;
     need(budget.faces>=0,complex);
     const a=index(poly[0]);
     for(let j=2;j<poly.length;j++)indices.push(a,index(poly[j-1]),index(poly[j]));
   }
   function finish(s,id){
     const part={...s,id,positions:new Float32Array(positions),normals:new Float32Array(normals),
       indices:new Uint32Array(indices)};
     if(ink){
       part.liveryInk=true;part.paintable=false;
       part.badgeUV=new Float32Array(coords);
       need(A.isInk(part.badgeUV),'图案越过可用画布。');
     }
     return part;
   }
   return {add,indices,finish};
 }
 // One separating line suffices for many paint stripes. Accept it only if
 // it classifies every covered texel centre correctly (no skipped holes).
 // Otherwise subdivide and repeat down to one pixel, even for isolated ink.
 function separator(sum,x,y,r,b,swap){
   const w=r-x,h=b-y;
   if(w<2)return;
   const region=swap?(l,t,u,v)=>sum(t,l,v,u):sum;
   let first,firstY,last,lastY,onLeft;
   for(let j=y;j<b;j++){
     const n=region(x,j,r,j+1);
     if(!n||n===w)continue;
     const lower=region(x,j,x+n,j+1)===n;
     if(!lower&&region(r-n,j,r,j+1)!==n)return;
     if(onLeft!==undefined&&lower!==onLeft)return;
     onLeft=lower;
     last=lower?x+n:r-n;lastY=j;
     if(first===undefined){first=last;firstY=j}
   }
   if(first===undefined||firstY===lastY&&h>1)return;
   const slope=h===1?0:(last-first)/(lastY-firstY);
   if(Math.abs(slope)>1)return;
   const intercept=first-slope*(firstY+.5);
   for(let j=y;j<b;j++){
     const n=region(x,j,r,j+1);
     const boundary=onLeft?x+n:r-n,actual=slope*(j+.5)+intercept;
     if(Math.abs(Math.min(r,Math.max(x,actual))-boundary)>=.499)return;
   }
   return swap?[-slope,1,-intercept,onLeft]:[1,-slope,-intercept,onLeft];
 }
 function cut(s,uv,mask,budget){
   const {positions:p,normals:n,indices:ix}=s;
   need(uv?.length===p.length/3*2&&uv.every(Number.isFinite),'「'+s.name+'」缺少完整的投影坐标。');
   const ink=builder(true,budget),paint=builder(false,budget),points=[];
   const {table,stride}=mask;
   const sum=(x,y,r,b)=>table[b*stride+r]-table[b*stride+x]-table[y*stride+r]+table[y*stride+x];
   function vertex(i){
     if(!points[i]){
       const k=i*3;
       points[i]=[uv[i*2]*W,uv[i*2+1]*H,p[k],p[k+1],p[k+2],n[k],n[k+1],n[k+2]];
     }
     return points[i];
   }
   // Delay emission of uniform children. A triangle can intersect a large
   // mixed bounding box while lying entirely outside the printed silhouette.
   // Roll all such subdivisions back into the untouched original triangle.
   const BASE=0,INK=1,MIXED=2;
   function emit(poly,kind){
     if(kind===INK)ink.add(poly);
     if(kind===BASE)paint.add(poly);
   }
   function combine([lo,hi],a,b){
     if(!lo.length)return b;
     if(!hi.length||a===b)return a;
     emit(lo,a);emit(hi,b);
     return MIXED;
   }
   function visit(poly,depth){
     if(poly.length<3)return BASE;
     need(depth<40&&--budget.calls>=0,complex);
     let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity;
     for(const v of poly){
       l=Math.min(l,v[0]);r=Math.max(r,v[0]);
       t=Math.min(t,v[1]);b=Math.max(b,v[1]);
     }
     if(r<0||b<0||l>W||t>H)return BASE;
     // Out-of-canvas coordinates are transparent. Intersect before texel
     // lookup so translating a print never stretches its border to the edge.
     if(l<0||t<0||r>W||b>H){
       if(r<=0||b<=0||l>=W||t>=H)return BASE;
       const sides=split(poly,...(l<0?[1,0,0]:t<0?[0,1,0]:r>W?[-1,0,W]:[0,-1,H]));
       return combine(sides,BASE,visit(sides[1],depth+1));
     }
     l=Math.min(W-1,Math.floor(l));t=Math.min(H-1,Math.floor(t));
     r=Math.max(l+1,Math.ceil(r));b=Math.max(t+1,Math.ceil(b));
     const n=sum(l,t,r,b),w=r-l,h=b-t;
     if(!n)return BASE;
     if(n===w*h)return INK;
     const line=separator(sum,l,t,r,b,false)||separator(sum,t,l,b,r,true);
     if(line){
       const [dx,dy,k,low]=line;
       return combine(split(poly,dx,dy,k),low?INK:BASE,low?BASE:INK);
     }
     const sides=w>=h?split(poly,1,0,-(l+(w>>1))):split(poly,0,1,-(t+(h>>1)));
     return combine(sides,visit(sides[0],depth+1),visit(sides[1],depth+1));
   }
   for(let i=0;i<ix.length;i+=3){
     const poly=[vertex(ix[i]),vertex(ix[i+1]),vertex(ix[i+2])];
     emit(poly,visit(poly,0));
   }
   if(!ink.indices.length)return [s];
   const pieces=paint.indices.length?[paint.finish(s,s.id),ink.finish(s,'livery:'+s.id)]:[ink.finish(s,s.id)];
   // Check the final float32 surface, independently of winding, chart and
   // projection. A split must preserve the original panel's total area.
   const original=area(s),printed=area(pieces.at(-1));
   const actual=printed+(pieces.length===2?area(pieces[0]):0);
   need(Math.abs(original-actual)<=1e-6+original*.0001,'「'+s.name+'」分色前后曲面面积不一致，已停止制作。');
   return printed>0?pieces:[s];
 }
 function apply(sections,atlas,uvFor){
   need(atlas?.ink&&A.hasInk(atlas.color),'缺少可回读的涂装图集。');
   const output=[],budget={calls:1200000,faces:180000};
   let triangles=0,draws=0,total=0;
   for(const section of sections){
     const selected=section.paintable===true&&!section.mirrorLens&&!section.badgeUV;
     if(selected)budget.faces+=section.indices.length/3;
     const pieces=selected?cut(section,uvFor(section),atlas.ink,budget):[section];
     for(const piece of pieces){
       output.push(piece);triangles+=piece.indices.length/3;
       total+=counts(piece.indices);
       if(piece.liveryInk)draws+=counts(piece.indices);
     }
   }
   need(draws,'图案与可喷漆表面没有相交，请在车身上移动图案或调整喷漆范围。');
   need(total<=1024,'绘制组过多，请减少拆分或缩小涂装范围。');
   sections.splice(0,sections.length,...output);
   return {triangles,draws};
 }
 A.apply=apply;
})();
