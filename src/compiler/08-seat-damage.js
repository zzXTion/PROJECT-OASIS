// On deformation the engine can rebuild a child cage from its parent's
// cells. Updating both copies of the rest mesh alone leaves this third
// representation behind. Only rebind private seat regions, never the floor.
(()=>{
 'use strict';
 const H=globalThis.VW.compiler.hinges;
 const seatCheck=ok=>H.math.need(ok,'座椅车损区域无法从上级车身复原。请重新制作车辆。');
 function hierarchy(r,check=seatCheck){
   const {w,ref,vec}=r,root=ref(160,128);
   const n=w(root+56),ng=w(root+72),nc=w(root+104),nr=w(root+120);
   const groups=ref(root+48,n*22,2),points=ref(root+64,ng*12,4);
   const cells=ref(root+96,nc*32,4),skip=w(groups+4);
   check(n>0&&w(groups+6)===0&&w(groups+14)===65535&&skip>0&&
     nr===ng-skip&&w(root+122)>=nr);
   const rows=nr?ref(root+112,nr*8,2):0;
   const list=[];
   let first=0;
   for(let id=0;id<n;id++){
     const g=groups+22*id,start=w(g+6),end=start+w(g+4),parent=w(g+14);
     const cell=w(g+10),limit=cell+w(g+8);
     check(start===first&&end>start&&end<=ng&&cell<limit&&limit<=nc&&
       limit-cell<=128&&(!id||parent<id));
     list.push({id,start,end,cell,limit,parent,owner:w(g+12)});
     first=end;
   }
   check(first===ng);
   const address=i=>rows+8*(i-skip);
   const point=i=>vec(points+i*12);
   function corners(g,id,get){
     check(id>=g.cell&&id<g.limit);
     return Array.from({length:8},(_,j)=>{
       const k=w(cells+32*id+2*j);
       check(k>=g.start&&k<g.end);
       return get(k);
     });
   }
   // Reconstruct from the chassis all the way down. Comparing each child
   // only to the stored parent misses a translated seat base and backrest.
   const cache=new Map();
   function rebuild(g,i){
     if(!g.id)return point(i);
     if(cache.has(i))return cache.get(i);
     const out=resolve(list[g.parent],address(i));
     cache.set(i,out);
     return out;
   }
   function resolve(parent,at){
     const out=[0,0,0],vertices=corners(parent,w(at),k=>rebuild(parent,k));
     for(let j=0;j<8;j++){
       let weight=1;
       for(let a=0;a<3;a++){
         const t=w(at+2+2*a)/65535;
         weight*=j&(4>>a)?t:1-t;
       }
       for(let a=0;a<3;a++)out[a]+=weight*vertices[j][a];
     }
     return out;
   }
   function verify(g){
     for(let i=g.start;i<g.end;i++)check(H.math.near(rebuild(g,i),point(i),.00012));
   }
   return {list,point,address,corners,verify,resolve};
 }
 H.damageHierarchy=hierarchy;
 H.seatProjection=(r,groups)=>{
   if(!groups.size)return ()=>[];
   const {list,point,address,corners,verify}=hierarchy(r),boundary=[];
   for(const g of list){
     // Never pull an unrelated dependent region along with a seat.
     if(!groups.has(g.id)){
       if(groups.has(g.parent))return ()=>null;
       continue;
     }
     seatCheck(g.id>0);
     verify(g);
     // Both ends of this link are translated identically. The original
     // quantized weights are already correct, including mirror regions.
     if(groups.has(g.parent))continue;
     const parent=list[g.parent],candidates=[];
     for(let c=parent.cell;c<parent.limit;c++)candidates.push([c,corners(parent,c,point)]);
     for(let i=g.start;i<g.end;i++){
       const at=address(i),current=r.w(at);
       boundary.push({at,origin:point(i),seed:[2,4,6].map(k=>r.w(at+k)/65535),
         candidates:[candidates[current-parent.cell],...candidates.filter(([c])=>c!==current)]});
     }
   }
   return delta=>{
     const edits=[];
     for(const {at,origin,seed,candidates} of boundary){
       const target=origin.map((v,i)=>Math.fround(v+delta[i]));
       let hit;
       for(const [id,cell] of candidates){
         const q=H.locate(cell,target,seed);
         if(q){hit=[id,...q];break}
       }
       if(!hit)return null;
       edits.push([at,hit]);
     }
     return edits;
   };
 };
 H.verifySeatProjection=(r,owners)=>{
   if(!owners.size)return;
   const {list,verify}=hierarchy(r);
   for(const g of list)if(owners.has(g.owner))verify(g);
 };
})();
