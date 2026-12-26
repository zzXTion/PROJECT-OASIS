// The body shader is opaque. Cut the support mesh to a binary silhouette
// in UV space rather than drawing the transparent margins as a dark rectangle.
(() => {
 'use strict';
 const V=globalThis.VW;
 function cut(s,t,resolution){
   const {width:w,height:h,alpha,threshold}=t;
   const sums=new Uint32Array((w+1)*(h+1));
   for(let y=0;y<h;y++){
     let n=0;
     for(let x=0;x<w;x++){
       n+=Number(alpha[y*w+x]>=threshold*255);
       sums[(y+1)*(w+1)+x+1]=n+sums[y*(w+1)+x+1];
     }
   }
   const coords=[],positions=[],normals=[],indices=[],seen=new Map();
   const tags=t.cabinFinish&&s.cabinFaceSelectors,regions=tags?[]:null;
   if(tags&&tags.length*3!==s.indices.length)throw Error('内饰遮罩与分区三角面不匹配。');
   // Test a moved exterior tile on the stable source grid, then write
   // interpolated coordinates relative to its actual output origin.
   const grid=t.silhouette??t;
   function vertex(i){
     return [(grid.uv[2*i]*2048-grid.left)/w,(grid.uv[2*i+1]*2048-grid.top)/h,
       ...s.positions.subarray(3*i,3*i+3),...s.normals.subarray(3*i,3*i+3)];
   }
   function add(v){
     if(!seen.has(v)){
       seen.set(v,positions.length/3);
       coords.push((v[0]*w+t.left)/2048,(v[1]*h+t.top)/2048);
       positions.push(v[2],v[3],v[4]);
       const l=Math.hypot(v[5],v[6],v[7])||1;
       normals.push(v[5]/l,v[6]/l,v[7]/l);
     }
     indices.push(seen.get(v));
   }
   const x=u=>Math.max(0,Math.min(w-1,Math.floor(u*w))),y=v=>Math.max(0,Math.min(h-1,Math.floor(v*h)));
   const dist=(a,b)=>((a[0]-b[0])*w)**2+((a[1]-b[1])*h)**2;
   let limit;
   // A decal sheet can place many skinny triangles around transparent
   // holes. A mixed bounding box alone does not mean the triangle touches
   // a hole. For each row, test only the interval swept by its three edges
   // through the full pixel height. Empty UV rows cost no subdivisions.
   let scanBudget;
   function coverage(a,b,c,first,last){
     const edges=[a,b,c];
     let solid=false,clear=false;
     for(let j=first;j<last;j++){
       if(--scanBudget<0)return 0;
       let lo=Infinity,hi=-Infinity;
       for(let i=0;i<3;i++){
         const p=edges[i],q=edges[(i+1)%3],y0=p[1]*h,dy=q[1]*h-y0;
         if(!dy){
           if(y0<j||y0>j+1)continue;
           lo=Math.min(lo,p[0],q[0]);hi=Math.max(hi,p[0],q[0]);continue;
         }
         const s=(j-y0)/dy,t=(j+1-y0)/dy;
         const low=Math.max(0,Math.min(s,t)),high=Math.min(1,Math.max(s,t));
         if(low>high)continue;
         const u=p[0]+(q[0]-p[0])*low,v=p[0]+(q[0]-p[0])*high;
         lo=Math.min(lo,u,v);hi=Math.max(hi,u,v);
       }
       if(lo>hi)continue;
       const left=x(lo),right=x(hi)+1,top=j*(w+1),bottom=top+w+1;
       const count=sums[bottom+right]-sums[bottom+left]-sums[top+right]+sums[top+left];
       if(count)solid=true;
       if(count<right-left)clear=true;
       if(solid&&clear)return 0;
     }
     return solid?1:clear?-1:0;
   }
   // A stitched seam can already contain thousands of triangles and cross
   // many repeats. Bound only the additional splits, not the input geometry.
   const depthLimit=t.cabinFinish?Math.max(0,Math.floor(Math.log2(4096*3/s.indices.length))):19;
   const overflow={},budget=t.wheelDecal?3*1024:Math.max(24000,s.indices.length+3000);
   let splits,discarded;
   function triangle(a,b,c,depth){
     if(!t.cabinFinish&&indices.length>budget)throw overflow;
     const l=x(Math.min(a[0],b[0],c[0])),r=x(Math.max(a[0],b[0],c[0]))+1;
     const top=y(Math.min(a[1],b[1],c[1]))*(w+1),bottom=(y(Math.max(a[1],b[1],c[1]))+1)*(w+1);
     const count=sums[bottom+r]-sums[bottom+l]-sums[top+r]+sums[top+l];
     if(!count){discarded=true;return}
     if(count!==(r-l)*((bottom-top)/(w+1))){
       const ab=dist(a,b),bc=dist(b,c),ca=dist(c,a);
       if(depth<depthLimit&&Math.max(ab,bc,ca)>limit){
         if(!t.cabinFinish){
           const visible=coverage(a,b,c,top/(w+1),bottom/(w+1));
           if(visible<0){discarded=true;return}
           if(visible>0){add(a);add(b);add(c);return}
           if(++splits>24000)throw overflow;
         }
         if(bc>ab&&bc>=ca)[a,b,c]=[b,c,a];
         else if(ca>ab&&ca>bc)[a,b,c]=[c,a,b];
         const mid=a.map((q,i)=>(q+b[i])/2);
         triangle(a,mid,c,depth+1);triangle(mid,b,c,depth+1);return;
       }
       if(alpha[y((a[1]+b[1]+c[1])/3)*w+x((a[0]+b[0]+c[0])/3)]<threshold*255){discarded=true;return}
     }
     add(a);add(b);add(c);
   }
   const input=Array.from({length:t.uv.length/2},(_,i)=>vertex(i));
   // Retry the whole mesh on a coarser grid if a noisy alpha mask exceeds
   // the extra geometry budget. Never truncate the remaining decal islands.
   for(;;){
     limit=(Math.max(w,h)/resolution)**2;splits=0;scanBudget=2000000;discarded=false;
     try{
       for(let i=0;i<s.indices.length;i+=3){
         triangle(input[s.indices[i]],input[s.indices[i+1]],input[s.indices[i+2]],0);
         // Clipping can discard a face entirely or replace it with several
         // smaller ones. Each retained child uses its source selector.
         if(tags)while(regions.length*3<indices.length)regions.push(tags[i/3]);
       }
       if(!t.cabinFinish&&indices.length>budget)throw overflow;
       break;
     }catch(e){
       if(e!==overflow)throw e;
       // Below one cell the entire tile, including its diagonal, fits.
       if(resolution<=.5)throw Error('车标图案的坐标超出图集，请检查贴图坐标。');
       resolution=Math.max(.5,resolution*.75);
       seen.clear();positions.length=normals.length=indices.length=coords.length=0;
       if(regions)regions.length=0;
     }
   }
   // The image can contain both ink and holes while the selected UVs
   // cover only one. Keep the original wheel mesh in either case.
   if(t.wheelDecal&&(!indices.length||!discarded))return {badgeUV:t.uv};
   if(!indices.length&&t.cabinFinish&&resolution<64)return cut(s,t,64);
   if(!indices.length&&t.cabinFinish&&t.onEmpty){t.onEmpty();return {badgeUV:t.uv}}
   if(!indices.length)throw Error((t.cabinFinish?'内饰':'车标')+'「'+s.name+' · '+s.material+'」的可见面全在透明区域，请检查图案和位置。');
   return {...s,positions:new Float32Array(positions),normals:new Float32Array(normals),
     ...(regions?{cabinFaceSelectors:Uint8Array.from(regions)}:{}),
     indices:new Uint32Array(indices),badgeUV:new Float32Array(coords),vertexCount:positions.length/3};
 }
 function apply(raw,atlas){
   if(!atlas)return raw;
   for(const s of raw){
     const t=atlas.get(s.id);
     if(!t)continue;
     if(t.cabinFinish&&t.remap){
       const {source,indices}=t.remap;
       const expand=data=>{
         const result=new Float32Array(source.length*3);
         for(let i=0;i<source.length;i++){
           const j=source[i]*3;
           result[3*i]=data[j];result[3*i+1]=data[j+1];result[3*i+2]=data[j+2];
         }
         return result;
       };
       s.positions=expand(s.positions);s.normals=expand(s.normals);s.indices=indices;
     }
     if(t.uv.length*3!==s.positions.length*2)throw Error('车标缺少完整的贴图坐标。');
     if(t.cabinFinish)s.cabinFinish=t.cabinFinish;
     if(t.alpha)Object.assign(s,cut(s,t,t.cabinFinish?24:t.wheelDecal?48:100));
     else s.badgeUV=t.uv;
     s.paintable=false;
   }
   return raw;
 }
 Object.assign(V.badges||={}, {apply});
})();
