// Native windshield UV0 has separate mirrored islands for the clear pane,
// opaque border and dotted shade. Select one connected clear region by its
// actual glass area. Higher UVs are continuous across the whole donor panel.
(() => {
 'use strict';
 const V=globalThis.VW,M=V.compiler._drawable;
 const cross=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x);
 function chart(input,layer,xy){
   const ix=V.native.fragment.indices(input.gpu,layer.sample.draw);
   const ids=layer.ids,parent=new Map(ids.map(i=>[i,i])),area=new Map();
   function root(i){
     while(parent.get(i)!==i){parent.set(i,parent.get(parent.get(i)));i=parent.get(i)}
     return i;
   }
   for(let j=0;j<ix.length;j+=3){
     const i=ix[j],k=ix[j+1],l=ix[j+2];
     if(!parent.has(i)||!parent.has(k)||!parent.has(l))continue;
     parent.set(root(k),root(i));parent.set(root(l),root(i));
     area.set(i,(area.get(i)||0)+Math.abs(cross(xy(i),xy(k),xy(l))));
   }
   const total=new Map();
   for(const [i,s] of area)total.set(root(i),(total.get(root(i))||0)+s);
   let best=0,key;
   for(const [i,s] of total)if(s>best){best=s;key=i}
   return ids.filter(i=>root(i)===key);
 }
 function hull(uv){
   const p=uv.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
   const half=a=>{
     const s=[];
     for(const t of a){
       while(s.length>=2&&cross(s.at(-2),s.at(-1),t)<=0)s.pop();
       s.push(t);
     }
     s.pop();return s;
   };
   return [...half(p),...half(p.reverse())];
 }
 function center(a){
   let x=0,y=0;
   for(const [u,v] of a){x+=u;y+=v}
   return [x/a.length,y/a.length];
 }
 function middle(a){
   let u=Infinity,v=Infinity,w=-Infinity,h=-Infinity;
   for(const [x,y] of a){u=Math.min(u,x);v=Math.min(v,y);w=Math.max(w,x);h=Math.max(h,y)}
   return [(u+w)*.5,(v+h)*.5];
 }
 // Least squares recovers swaps, rotations and reflections of local XY on
 // each chart. Scale about the hull centre and reserve a quantization margin.
 function projection(src,uv,dest,unit){
   const outer=hull(uv);
   if(outer.length<3)return;
   const [mx,my]=center(src),[mu,mv]=center(uv);
   let xx=0,yy=0,xy=0,xu=0,xv=0,yu=0,yv=0;
   for(let i=0;i<src.length;i++){
     const x=src[i][0]-mx,y=src[i][1]-my,u=uv[i][0]-mu,v=uv[i][1]-mv;
     xx+=x*x;yy+=y*y;xy+=x*y;xu+=x*u;xv+=x*v;yu+=y*u;yv+=y*v;
   }
   const d=xx*yy-xy*xy;
   if(d<1e-12)return;
   const a=(yy*xu-xy*yu)/d,b=(xx*yu-xy*xu)/d,c=(yy*xv-xy*yv)/d,e=(xx*yv-xy*xv)/d;
   if(Math.abs(a*e-b*c)<1e-10)return;
   const delta=dest.map(([x,y])=>[a*x+b*y,c*x+e*y]);
   const [x0,y0]=middle(delta),o=middle(outer);
   if(outer.some((q,i)=>cross(q,outer[(i+1)%outer.length],o)<=0))o.splice(0,2,...center(outer));
   for(const t of delta){t[0]-=x0;t[1]-=y0}
   let scale=Infinity;
   for(let j=0;j<outer.length;j++){
     const p=outer[j],q=outer[(j+1)%outer.length];
     const x=q[1]-p[1],y=p[0]-q[0],margin=cross(p,q,o)-(Math.abs(x)+Math.abs(y))*unit;
     let support=0;
     for(const t of delta)support=Math.max(support,t[0]*x+t[1]*y);
     if(support>0)scale=Math.min(scale,margin/support);
   }
   if(!(scale>0&&Number.isFinite(scale)))return;
   return {uv:delta.map(([x,y])=>[o[0]+.96*scale*x,o[1]+.96*scale*y]),outer};
 }
 // Offset every sample equally by a fraction of one grid step. Preserve
 // orientation and favour the phase with the fewest degenerate triangles.
 function quantize({uv,outer},ids){
   let best=Infinity,values;
   for(const dx of [0,.25,-.25,.5])for(const dy of [0,.25,-.25,.5]){
     const q=uv.map(([x,y])=>[Math.round(x*8192+dx),Math.round(y*8192+dy)]);
     let errors=0;
     for(let j=0;j<ids.length&&errors<best;j+=3){
       const a=ids[j],b=ids[j+1],c=ids[j+2];
       if(cross(q[a],q[b],q[c])*cross(uv[a],uv[b],uv[c])<=0)errors++;
     }
     if(errors<best){best=errors;values=q}
     if(!best)return values;
   }
   // Rolled edges can be much thinner than a single packed texel. Assign
   // nearby grid points to adjacent vertices, constrained to this chart.
   // Never alter vertex positions, indices or the native stream format.
   const links=uv.map(()=>[]),done=new Set(),border=outer.map(t=>t.map(x=>x*8192));
   for(let i=0;i<ids.length;i+=3)for(let j=0;j<3;j++)
     links[ids[i+j]].push([ids[i+(j+1)%3],ids[i+(j+2)%3]]);
   const order=links.map((_,i)=>i).sort((a,b)=>links[b].length-links[a].length);
   for(const i of order){
     const [x,y]=values[i];
     let min=Infinity,choice;
     for(let r=0;r<=3&&min>=r*r;r++)for(let u=-r;u<=r;u++)for(let v=-r;v<=r;v++){
       if(Math.max(Math.abs(u),Math.abs(v))!==r)continue;
       const point=[x+u,y+v];
       if(r&&border.some((p,k)=>cross(p,border[(k+1)%border.length],point)<0))continue;
       let cost=u*u+v*v;
       for(const [j,k] of links[i])if(done.has(j)){
         const a=values[j];
         if(a[0]===point[0]&&a[1]===point[1])cost+=10000;
         if(!done.has(k))continue;
         const area=cross(point,a,values[k]);
         if(!area)cost+=1000;
         else if(area*cross(uv[i],uv[j],uv[k])<0)cost+=4;
       }
       if(cost<min){min=cost;choice=point}
     }
     values[i]=choice;done.add(i);
   }
   return values;
 }
 M.projectPane=(input,part,layer,data)=>{
   const {ids,p,normal}=layer;
   const axis=[0,1,2].sort((i,j)=>Math.abs(normal[i])-Math.abs(normal[j]));
   const plane=a=>[a[axis[0]],a[axis[1]]];
   const xy=i=>plane([p[3*i],-p[3*i+2],p[3*i+1]]);
   const dest=Array.from({length:part.positions.length/3},(_,i)=>plane(part.positions.subarray(3*i,3*i+3)));
   for(const {ch,width,bytes,out} of data){
     if(![3,4,14,15].includes(ch))continue;
     const packed=width===4,format=layer.sample.draw.vb.fields[ch].format;
     if(!(packed&&format===40||width===8&&format===66))continue;
     const use=ch===3?chart(input,layer,xy):ids;
     const src=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
     const uv=use.map(i=>[0,1].map(j=>packed?src.getInt16(4*i+2*j,true)/8192:src.getFloat32(8*i+4*j,true)));
     const fit=projection(use.map(xy),uv,dest,packed?1/8192:1e-7);
     if(!fit)continue;
     const values=packed?quantize(fit,part.ids):fit.uv;
     const dst=new DataView(out.buffer);
     for(let i=0;i<values.length;i++)for(let j=0;j<2;j++){
       if(packed)dst.setInt16(4*i+2*j,values[i][j],true);
       else dst.setFloat32(8*i+4*j,values[i][j],true);
     }
   }
 };
})();
