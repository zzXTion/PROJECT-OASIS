// A base fragment contains two rest grids. Bones reference cells in the
// full grid. The game's compact deformation block repeats all points in
// padded XYZX form followed by the corner IDs of every cell. Reconstructing
// the edited UVW against stale compact points causes a jump on first damage.
(()=>{
 'use strict';
 const H=globalThis.VW.compiler.hinges,{need,xyz}=H.math;
 const check=ok=>need(ok,'车损表与骨架不兼容。');
 function grid({count,u,w,ref,vec}){
   const root=ref(160,224),compact=ref(232,64);
   function table(at,stride,alignment){
     const n=w(at+8);
     check(n&&w(at+10)>=n);
     return {off:ref(at,n*stride,alignment),n};
   }
   const group=table(root+48,22,2),point=table(root+64,12,4);
   const cell=table(root+96,32,4),bound=table(root+208,32,16);
   const block=table(compact+16,16,16),lookup=table(compact+48,8,2),p=block.off;
   check(count===u(root+4)&&group.n===u(root+8)&&group.n===lookup.n&&cell.n===bound.n&&
     block.n===point.n+cell.n+2&&
     u(p)===count&&u(p+4)===group.n&&u(p+8)===point.n&&u(p+12)===cell.n&&
     u(p+16)===2&&u(p+20)===point.n+2);
   const packed=p+32,indices=packed+point.n*16,twins=new Map();
   for(let i=0;i<group.n;i++){
     const a=group.off+22*i,b=lookup.off+8*i;
     check(w(b+2)===w(a+20)&&w(b+4)===w(a+8)&&w(b+6)===w(a+10)&&
       w(a+4)+w(a+6)<=point.n&&w(a+8)+w(a+10)<=cell.n);
     // Some components own two separate, mutually indexed grids. Match
     // both owner and topology before treating any points as counterparts.
     const other=w(a+20);
     if(other===65535)continue;
     check(other<group.n&&other!==i);
     const m=group.off+22*other;
     check(w(m+20)===i&&w(m+12)===w(a+12)&&w(m+4)===w(a+4)&&w(m+8)===w(a+8));
     if(other<i)continue;
     for(let j=0;j<w(a+4);j++){
       const x=point.off+12*(w(a+6)+j),y=point.off+12*(w(m+6)+j);
       check(x!==y&&!twins.has(x)&&!twins.has(y)&&xyz.every(k=>u(x+4*k)===u(y+4*k)));
       twins.set(x,y);twins.set(y,x);
     }
     for(let j=0;j<w(a+8);j++)for(let k=0;k<8;k++){
       const corner=g=>w(cell.off+32*(w(g+10)+j)+2*k)-w(g+6);
       check(corner(a)===corner(m));
     }
   }
   for(let i=0;i<point.n;i++){
     const a=point.off+12*i,b=packed+16*i;
     check(vec(a).every(x=>Math.abs(x)<100)&&u(a)===u(b)&&u(a+4)===u(b+4)&&
       u(a+8)===u(b+8)&&u(a)===u(b+12));
   }
   const corners=[];
   for(let i=0;i<cell.n;i++){
     const row=cell.off+32*i,copy=indices+16*i;
     const ids=Array.from({length:8},(_,j)=>{
       const k=w(row+2*j);
       check(k<point.n&&k===w(copy+2*j));
       return point.off+12*k;
     });
     const box=bound.off+32*i;
     const [lo,hi]=limits(ids.map(a=>vec(a)));
     check(vec(box,4).every((v,k)=>v===lo[k])&&vec(box+16,4).every((v,k)=>v===hi[k]));
     corners.push({ids,box});
   }
   return {point,packed,corners,twins};
 }
 function limits(vertices){
   return [Math.min,Math.max].map(f=>{
     const p=xyz.map(axis=>f(...vertices.map(v=>v[axis])));
     return [...p,p[0]];
   });
 }
 function damagePoints(r,changes){
   const {point,packed,corners,twins}=grid(r),pending=new Map();
   // Validate the whole batch before changing either representation.
   for(const [at,value] of changes){
     const id=(at-point.off)/12;
     check(Number.isInteger(id)&&id>=0&&id<point.n&&!pending.has(at)&&
       value.length===3&&value.every(x=>Number.isFinite(x)&&Math.abs(Math.fround(x))<100));
     pending.set(at,value.map(Math.fround));
   }
   for(const [at,p] of pending)if(twins.has(at)){
     const paired=pending.get(twins.get(at));
     check(paired&&p.every((x,i)=>x===paired[i]));
   }
   for(const [at,p] of pending){
     r.set(at,p);
     r.set(packed+16*((at-point.off)/12),[...p,p[0]]);
   }
   for(const {ids,box} of corners){
     if(!ids.some(at=>pending.has(at)))continue;
     const [lo,hi]=limits(ids.map(at=>r.vec(at)));
     r.set(box,lo);r.set(box+16,hi);
   }
   grid(r);
 }
 H.damagePoints=damagePoints;
 H.verifyDamagePoints=r=>{grid(r)};
})();
