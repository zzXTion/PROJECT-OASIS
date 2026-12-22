// Display only. Neither the independent wheel set nor the comparison overlay
// belongs to the pickable source group or to a GLB/ZFT mesh list.
(() => {
 'use strict';
 const V=globalThis.VW,T=THREE,F=V.compiler.trackFit;
 const vector=a=>new T.Vector3(...a);
 const finish=(color,metalness,roughness)=>new T.MeshStandardMaterial({color,metalness,roughness,side:T.DoubleSide});
 const lathe=section=>new T.LatheGeometry(section.map(([r,w])=>new T.Vector2(r,w)),96);
 function tire(){
   const g=new T.Group(),rubber=finish(0x26292e,.02,.76),alloy=finish(0xaeb6c0,.77,.32),dark=finish(0x424953,.66,.4);
   const add=(geo,mat,y=0)=>{
     const m=new T.Mesh(geo,mat);m.position.y=y;g.add(m);return m;
   };
   const side=F.profile.slice(0,-1);
   // The grooves only recess the crown. The shoulder and contact dimensions
   // are exactly the same as in trackFit.outer.
   for(const w of [.56,.20])side.push([1,w+.028],[.983,w+.020],[.983,w-.020],[1,w-.028]);
   add(lathe([...side,[1,0],...side.slice().reverse().map(([r,w])=>[r,-w])]),rubber);
   add(lathe([[.61,-.78],[.66,-.87],[.71,-.87],[.71,.87],[.68,.89],[.63,.85],[.61,-.78]]),dark);
   add(lathe([[.637,.85],[.653,.90],[.701,.91],[.712,.875]]),alloy);
   add(new T.CylinderGeometry(.57,.57,.075,64),dark,.48);
   add(new T.CylinderGeometry(.151,.16,.18,32),alloy,.73);
   add(new T.CylinderGeometry(.091,.091,.03,32),dark,.83);
   const spoke=new T.BoxGeometry(.544,.065,.062),bolt=new T.CylinderGeometry(.018,.018,.024,8);
   for(let i=0;i<10;i++){
     const a=i*Math.PI/5;
     const m=add(spoke,alloy,.763);m.position.x=.39*Math.cos(a);m.position.z=.39*Math.sin(a);
     m.rotation.y=-a;m.rotation.z=.2;
     if(!(i%2)){
       const b=add(bolt,dark,.822);b.position.x=.121*Math.cos(a);b.position.z=.121*Math.sin(a);
     }
   }
   return g;
 }
 function dispose(group){
   const resources=new Set();
   group.traverse(m=>{if(m.geometry)resources.add(m.geometry);if(m.material)resources.add(m.material)});
   resources.forEach(x=>x.dispose());group.clear();
 }
 function create(scene,group){
   // Model space is Y up. Keep the wheel group in native metres and transform
   // the entire basis, including non-uniform source fitting and signed axes.
   const root=new T.Group(),ghost=new T.Group(),wheels={};
   root.matrixAutoUpdate=false;scene.add(root,ghost);
   let previous;
   function overlay(targets,model){
     if(previous===targets)return;
     dispose(ghost);previous=targets;
     if(!targets?.selection.size)return;
     const tint=new T.MeshBasicMaterial({color:0x00bcb6,transparent:true,opacity:.21,depthWrite:false,side:T.DoubleSide});
     for(const part of model.parts)if(targets.selection.has(part.id)){
       const geo=new T.BufferGeometry();
       geo.setAttribute('position',new T.BufferAttribute(part.positions,3));
       geo.setIndex(new T.BufferAttribute(part.indices,1));
       ghost.add(new T.Mesh(geo,tint));
     }
     // Project each source tyre onto its measured outer plane. The reference
     // stays still when the donor track changes, even when hidden by the tread.
     const line=new T.LineDashedMaterial({color:0x008e95,transparent:true,opacity:.92,depthWrite:false,
       dashSize:.023,gapSize:.012,toneMapped:false});
     for(const [k,t] of Object.entries(targets.corners)){
       const pts=[];
       for(let i=0;i<=120;i++){
         const a=i*Math.PI/60;
         pts.push(vector([(k[0]==='l'?-1:1)*t.edge,t.center[1]+Math.sin(a)*t.radius,t.center[2]+Math.cos(a)*t.radius]));
       }
       const ring=new T.Line(new T.BufferGeometry().setFromPoints(pts),line);
       ring.computeLineDistances();ring.renderOrder=3;
       // Rings use native coordinates. Real transparent source surfaces stay in GLB space.
       ring.userData.outer=true;ring.matrixAutoUpdate=false;ghost.add(ring);
     }
   }
   function set(options){
     root.visible=!!options;ghost.visible=!!options?.targets;
     if(!options)return;
     const {frame,tires,targets,model}=options;
     if(!wheels.lf){
       const proto=tire();
       for(const key of F.keys){const m=wheels[key]=proto.clone();root.add(m)}
     }
     const origin=new T.Vector3(),basis=[[1,0,0],[0,0,-1],[0,1,0]].map(vector);
     if(frame){
       origin.add(vector(V.guideFit.sourcePoint(frame,[0,0,0])));
       frame.axes.forEach((a,j)=>basis[j].set(0,0,0).setComponent(Math.abs(a)-1,Math.sign(a)/frame.scale[j]));
     }
     group.updateMatrix();
     root.matrix.makeBasis(...basis).setPosition(origin).premultiply(group.matrix);
     root.matrixWorldNeedsUpdate=true;
     for(const k of F.keys){
       const t=tires[k],m=wheels[k];
       m.scale.set(t.radius,t.halfWidth,t.radius);m.position.fromArray(t.center);
       m.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),vector(t.axis).multiplyScalar(k[0]==='l'?-1:1));
     }
     if(targets){
       overlay(targets,model);ghost.position.copy(group.position);ghost.quaternion.copy(group.quaternion);ghost.scale.copy(group.scale);
       for(const m of ghost.children)if(m.userData.outer){
         m.matrix.makeBasis(...basis).setPosition(origin);m.matrixWorldNeedsUpdate=true;
       }
     }
   }
   function clear(){
     dispose(ghost);dispose(root);previous=null;for(const k of F.keys)delete wheels[k];
   }
   function box(k){
     if(!root.visible||!wheels[k])return;
     root.updateMatrixWorld(true);
     return new T.Box3().setFromObject(wheels[k]);
   }
   return {set,clear,box};
 }
 V.tireView={create};
})();
