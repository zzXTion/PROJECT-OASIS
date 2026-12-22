// The two handles describe an unoriented line in source space. Resolve its
// direction in the fitted vehicle before comparing it to a donor basis.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,xyz=[0,1,2];
 const labels={leftDoor:'左门',rightDoor:'右门',frontLid:'前盖',rearLid:'后盖',wing:'尾翼',steering:'方向盘'};
 const need=(ok,msg)=>{if(!ok)throw Error(msg)};
 const near=(a,b,eps=2e-5)=>a.length===b.length&&a.every((v,i)=>Math.abs(v-b[i])<=eps);
 const dot=(u,v)=>u[0]*v[0]+u[1]*v[1]+u[2]*v[2];
 const sub=(a,b)=>a.map((v,i)=>v-b[i]);
 const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
 const unit=a=>{const n=Math.hypot(...a);need(n>1e-8&&Number.isFinite(n),'两点太近，无法确定方向。');return a.map(v=>v/n)};
 const row=(m,i)=>m.slice(4*i,4*i+3);
 const matrix=(rot,t)=>[...rot[0],0,...rot[1],0,...rot[2],0,...t,1];
 const rotate=(v,m)=>xyz.map(i=>v[0]*m[i]+v[1]*m[i+4]+v[2]*m[i+8]);
 const apply=(v,m)=>rotate(v,m).map((w,i)=>w+m[i+12]);
 const mul=(a,b)=>matrix(xyz.map(i=>rotate(row(a,i),b)),apply(row(a,3),b));
 function inverse(m){
   const rot=xyz.map(i=>[m[i],m[i+4],m[i+8]]);
   return matrix(rot,xyz.map(i=>-dot(row(m,i),row(m,3))));
 }
 // Native unit quaternions act on row vectors. Keep the same hemisphere as
 // the donor quaternion when possible, even around 180 degrees.
 function quat(m,original){
   const q=[0,0,0,0],tr=m[0]+m[5]+m[10];
   if(tr>0){
     const s=Math.sqrt(1+tr)*2;
     q[0]=(m[6]-m[9])/s;q[1]=(m[8]-m[2])/s;q[2]=(m[1]-m[4])/s;q[3]=s/4;
   }else{
     const i=xyz.reduce((a,b)=>m[a*5]>=m[b*5]?a:b),j=(i+1)%3,k=(i+2)%3;
     const s=Math.sqrt(1+m[5*i]-m[5*j]-m[5*k])*2;
     q[i]=s/4;q[j]=(m[4*i+j]+m[4*j+i])/s;q[k]=(m[4*i+k]+m[4*k+i])/s;
     q[3]=(m[4*j+k]-m[4*k+j])/s;
   }
   const sign=original&&q.reduce((sum,x,i)=>sum+x*original[i],0)<0?-1:1;
   return unit(q).map(v=>v*sign);
 }
 function transform([x,y,z,w],t){
   need(Math.abs(Math.hypot(x,y,z,w)-1)<2e-5,'关节旋转记录无效。');
   return matrix([[1-2*y*y-2*z*z,2*x*y+2*z*w,2*x*z-2*y*w],
     [2*x*y-2*z*w,1-2*x*x-2*z*z,2*y*z+2*x*w],
     [2*x*z+2*y*w,2*y*z-2*x*w,1-2*x*x-2*y*y]],t);
 }
 function socket(rig,key){
   if(key==='wingDrive'){
     const mesh=socket(rig,'wing').joint,joint=rig.bones[mesh.parent];
     need(joint?.name==='active_aero'&&joint.parent>=0,'底车没有可单独调整的尾翼驱动轴。');
     return {key,label:'尾翼驱动',index:0,joint,mesh};
   }
   need(rig&&Object.hasOwn(labels,key),'需要支持活动部件的参考车。');
   const info=C.attachmentInfo(rig,key);
   need(info?.supported,'底车没有这个活动位置。请重新选择跟随对象。');
   const mesh=rig.bones[info.index];
   let joint=mesh;
   // The surface is skinned to the mesh child on many vehicles. Its parent
   // owns the actual hinge and collision, even on a front storage lid.
   if(/Lid$/.test(key)&&/_mesh$/.test(mesh.name)){
     joint=rig.bones[mesh.parent];
     need(joint&&joint.name.toLowerCase()+'_mesh'===mesh.name.toLowerCase(),'盖板没有可核对的父关节。');
   }
   need(joint.index>0&&joint.parent>=0,'活动关节无父级。');
   const index=/Door$/.test(key)?2:key==='steering'?1:0;
   return {key,label:labels[key],index,joint,mesh,parent:rig.bones[joint.parent]};
 }
 function line(info,a,b,reverse=false){
   const base=info.joint.world,origin=row(base,3),old=unit(row(base,info.index));
   need([a,b].every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)),'两点位置无效。');
   const d=sub(b,a),length=Math.hypot(...d);
   need(length>=.005,'两点应至少相距 5 毫米。');
   let axis=unit(d);
   const align=dot(axis,old);
   // At 90° to the stock axis, give mirrored doors matching directions.
   // A roof hinge runs towards the rear so the lower edge swings out.
   const tie=/Door$/.test(info.key)?-axis[1]||(info.key==='rightDoor'?-axis[0]:axis[0])||axis[2]:axis.find(x=>x!==0);
   // A real roof seam has a small slope. Selecting the opposite end or
   // sampling on the other side of its crown must not reverse the swing.
   const roof=/Door$/.test(info.key)&&Math.abs(axis[1])>.7&&Math.abs(axis[2])<.3&&Math.abs(align)<.35;
   if(roof?tie<0:align<0||align===0&&tie<0)axis=axis.map(x=>-x);
   // Sliding along an infinite line cannot change the hinge. Retain the
   // donor's axial coordinate so a point on the far edge cannot shift the
   // hinge laterally, and swapping A/B gives the same opening direction.
   const t=dot(sub(origin,a),axis),pivot=axis.map((n,i)=>a[i]+t*n);
   const v=cross(old,axis),cos=dot(old,axis);
   const spin=r=>{
     const u=cross(v,r),w=cross(v,u);
     return r.map((x,i)=>x+u[i]+w[i]/(1+cos));
   };
   const basis=xyz.map(i=>spin(row(base,i)));
   // A/B order is deliberately immaterial. Reverse the stored local Z axis
   // only on explicit request. Flip local Y too to keep a proper rotation
   // even for a 180° turn, without changing either endpoint or reflecting a mesh.
   if(reverse){
     need(/Door$/.test(info.key)&&info.index===2,'只有车门支持反向开合。');
     axis=axis.map(x=>-x);
     for(const i of [1,2])basis[i]=basis[i].map(x=>-x);
   }
   const world=matrix(basis,pivot);
   need(near(row(world,info.index),axis),'转轴方向无法应用。');
   return {...info,axis,pivot,world,length,distance:Math.hypot(...sub(pivot,origin)),reverse};
 }
 // Wheel coordinates use the signed fit axes. Handles and offsets live in
 // the original model's coordinate system, including any body translation.
 function mirrorDoor(frame,model,bodyOffset,points){
   const axis=frame.axes[0],i=Math.abs(axis)-1;
   const xs=['lf','rf','lr','rr'].map(k=>frame.wheels?.[k]?.[0]);
   const center=(frame.method==='wheels'&&xs.every(Number.isFinite)
     ? Math.sign(axis)*xs.reduce((a,b)=>a+b,0)/4
     : (model.bounds[i]+model.bounds[i+3])/2)+(bodyOffset?.[i]??0);
   need(xyz.includes(i)&&Number.isFinite(center),'无法确定车身中线，请检查车头方向与车身位置。');
   const flip=p=>{
     need(Array.isArray(p)&&p.length===3&&p.every(Number.isFinite),'两点位置无效。');
     return p.map((v,j)=>j===i?2*center-v:v);
   };
   return {a:flip(points.a),b:flip(points.b),...(points.reverse?{reverse:true}:{})};
 }
 function resolve(rig,frame,key,edit){
   const info=socket(rig,key);
   const at=point=>C.steering.fromSource(frame,point);
   const a=at(edit.a),end=at(edit.b);
   const plan=line(info,a,end,edit.reverse===true);
   if(/Door$/.test(key))plan.segment=[a,end];
   const b=rig.bounds;
   need(plan.pivot.every((x,i)=>x>=b[i]-.5&&x<=b[i+3]+.5),'转轴超出车身范围。请在连接处重新选点。');
   return plan;
 }
 C.hinges={labels,resolve,line,socket,mirrorDoor,math:{xyz,need,near,dot,sub,cross,unit,row,matrix,apply,mul,inverse,quat,transform}};
})();
