// A roof hinge can sit inside the cabin, beyond the factory door mount.
// Deformation rebuilds the mount from the body and the panel from the
// mount. Both sets of parent coordinates must survive that round trip.
(()=>{
 'use strict';
 const H=globalThis.VW.compiler.hinges;
 const {need,near,dot,cross,sub,row}=H.math;
 const check=ok=>need(ok,'车门支架或门板无法从上级车损区域复原。请重新制作车辆。');
 function verify(r,plans){
   const grid=H.damageHierarchy(r,check),{list,resolve}=grid;
   const slots=r.ref(r.ref(160,128)+32,r.count*48,4);
   for(const {joint,parent} of plans){
     if(!/^door_droop_[dp]side_f$/.test(parent?.name))continue;
     for(const g of list)if(g.owner===parent.index||g.owner===joint.index)grid.verify(g);
     for(const bone of [parent,joint]){
       const a=slots+bone.index*48,region=list[r.w(a+4)];
       check(region&&(bone!==joint||region.owner===parent.index));
       check(near(resolve(region,a+8),row(bone.world,3),.00012));
     }
   }
 }
 H.verifyDoorProjection=(r,rig,keys)=>verify(r,Array.from(keys,key=>H.socket(rig,key)));
 H.verifyDoorLinks=verify;

 // Each column of a trilinear cell's Jacobian is a convex combination
 // of its four parallel edges. Check every combination. This also catches
 // an inversion inside the cell that a corner-only test could miss.
 function oriented(before,after){
   const edges=(p,bit)=>p.flatMap((v,k)=>k&bit?[sub(v,p[k^bit])]:[]);
   const sign=Math.sign(dot(sub(before[4],before[0]),cross(sub(before[2],before[0]),sub(before[1],before[0]))));
   const a=edges(after,4),b=edges(after,2),c=edges(after,1);
   return a.every(x=>b.every(y=>c.every(z=>sign*dot(x,cross(y,z))>1e-6)));
 }
 H.extendDoor=(r,plan,ids,points)=>{
   const {pivot,joint}=plan,side=plan.key==='leftDoor'?-1:1;
   const {list,point,address,corners,verify}=H.damageHierarchy(r,check);
   const mounts=ids.map(i=>list[i]),panels=list.filter(g=>ids.includes(g.parent));
   if(mounts.some(g=>g.parent!==0||g.owner!==joint.parent)||
      panels.length!==mounts.length||panels.some(g=>g.owner!==joint.index)||
      mounts.some(m=>!panels.some(g=>g.parent===m.id)))return;
   for(const g of [...mounts,...panels])verify(g);
   const mount=mounts[0],cells=[];
   for(let c=mount.cell;c<mount.limit;c++)cells.push(corners(mount,c,i=>i));
   const seed=[.5,.5,.5];
   function project(g,target,get,at){
     const first=at?r.w(at):g.cell;
     const start=at?[2,4,6].map(k=>r.w(at+k)/65535):seed;
     for(let j=g.cell-1;j<g.limit;j++){
       if(j===first)continue;
       const id=j<g.cell?first:j,uvw=H.locate(corners(g,id,get),target,start);
       if(uvw)return {id,uvw};
     }
   }
   function fit(a,b,pad){
     const changes=new Map(),links=[];
     const x=side*Math.max(.005,side*pivot[0]-.005);
     for(const g of mounts)for(const i of [a,b]){
       const id=g.start+i-mount.start,p=point(id);
       if(side*p[0]<=side*x)return;
       changes.set(id,[x,p[1]+(i===a?-pad:pad),pivot[2]].map(Math.fround));
     }
     const get=i=>changes.get(i)||point(i);
     const fitted=project(mount,pivot,get);
     if(!fitted||cells.some(c=>c.some(i=>changes.has(i))&&!oriented(c.map(point),c.map(get))))return;
     // Preserve every original panel point, including the roof skin.
     // Rebind only rows whose point or parent cell has actually changed.
     for(const g of [...mounts,...panels]){
       const parent=list[g.parent];
       for(let i=g.start;i<g.end;i++){
         const at=address(i);
         if(!changes.has(i)&&!corners(parent,r.w(at),k=>changes.has(k)).some(Boolean))continue;
         const hit=project(parent,get(i),get,at);
         if(!hit)return;
         links.push([at,[hit.id,...hit.uvw]]);
       }
     }
     return {...fitted,commit(){
       H.damagePoints(r,Array.from(changes,([i,p])=>[points.at+12*i,p]));
       for(const [at,values] of links)values.forEach((v,i)=>r.word(at+2*i,v));
     }};
   }
   // Only use an inner longitudinal edge shared by upper and lower
   // cells. Leave the top, sill and outer corners at their donor positions.
   // A tapered panel may need a little more room fore and aft.
   const k=side<0?0:2;
   for(const cell of cells){
     const a=cell[k+1],b=cell[k+5];
     if(!cells.some(c=>c[k]===a&&c[k+4]===b))continue;
     const rear=point(a)[1],front=point(b)[1];
     if(front<=rear||pivot[1]<rear-.12||pivot[1]>front+.12)continue;
     for(const pad of [0,.005,.015,.03,.06,.12]){
       const result=fit(a,b,pad);
       if(result)return result;
     }
   }
 };
})();
