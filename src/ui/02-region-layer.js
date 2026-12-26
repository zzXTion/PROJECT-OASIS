// Transient overlays never change the source triangle order or its raycast IDs.
(()=>{
 'use strict';
 const V=globalThis.VW,T=THREE;
 V.regionLayer=({camera,group,canvas,refresh,stopCamera,meshes})=>{
   const overlays=[],restore=[];
   let raster,key,prepareDots,mask;
   function clear(){
     while(restore.length)restore.pop()();
     for(const item of overlays){group.remove(item);item.geometry.dispose();item.material.dispose()}
     overlays.length=0;
     raster=key=prepareDots=mask=null;
   }
   function overlay(m,faces,color,transform,style){
     if(!faces?.length)return;
     const part=m.userData.part,g=new T.BufferGeometry();
     const coords=new Float32Array(faces.length*9),normals=new Float32Array(coords.length);
     let k=0;
     for(const f of faces)for(let j=0;j<3;j++){
       const start=3*part.indices[3*f+j];
       for(let l=start;l<start+3;l++,k++){coords[k]=part.positions[l];normals[k]=part.normals[l]}
     }
     g.setAttribute('position',new T.BufferAttribute(coords,3));
     g.setAttribute('normal',new T.BufferAttribute(normals,3));
     const mat=new T.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.25,roughness:.85,side:T.DoubleSide,
       polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
     const item=new T.Mesh(g,mat);
     if(style==='extra'){
       item.userData.suggestions=faces;
       mat.transparent=true;mat.opacity=.86;mat.depthTest=false;mat.depthWrite=false;item.renderOrder=200;
     }else if(style==='hover'){
       mat.transparent=true;mat.opacity=.55;mat.depthWrite=false;mat.polygonOffsetUnits=-5;item.renderOrder=150;
     }
     item.userData.part=part;m.updateMatrix();item.matrixAutoUpdate=false;item.matrix.copy(m.matrix);
     if(transform)item.matrix.premultiply(transform);
     overlays.push(item);group.add(item);
   }
   function show(selection,extras={},mode='',pose,hover={}){
     const saved=raster,old=key;clear();
     if(!mode){raster=saved;key=old}
     for(const m of meshes()){
       if(!m.visible)continue;
       const part=m.userData.part,id=part.id,faces=selection[id];
       if(mode==='only'||mode&&faces?.length===part.triangles){
         m.visible=false;restore.push(()=>m.visible=true);
       }else if(mode&&faces?.length){
         const skip=new Uint8Array(part.triangles);
         for(const i of faces)skip[i]=1;
         const prev=m.geometry,tmp=prev.clone();
         tmp.setIndex(new T.BufferAttribute(part.indices.filter((v,i)=>!skip[Math.floor(i/3)]),1));
         m.geometry=tmp;restore.push(()=>{m.geometry=prev;tmp.dispose()});
       }
       if(mode!=='hide')overlay(m,faces,0xfb5917,pose);
       if(!mode)overlay(m,hover[id],0x3096ff,null,'hover');
       overlay(m,extras[id],0x00c9c0,null,'extra');
     }
     refresh();
   }
   // Project in CSS coordinates, after the same orientation, fit and edit matrices
   // used for the visible car. Reuse the depth buffer within a camera pose.
   function project(skipped){
     stopCamera();camera.updateMatrixWorld();group.updateMatrixWorld(true);
     const w=canvas.clientWidth,h=canvas.clientHeight;
     const vp=new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
     const signature=[...vp.elements,w,h].join(',');
     if(raster&&key===signature&&mask===skipped)return raster;
     const data=[];
     for(const mesh of meshes()){
       const part=mesh.userData.part;
       if(!mesh.visible||!part||part.alpha===0)continue;
       const skip=skipped?.get(part.id);
       if(skip===true)continue;
       const t=new T.Matrix4().multiplyMatrices(vp,mesh.matrixWorld).elements;
       const a=part.positions,screen=new Float64Array(a.length);
       for(let i=0;i<a.length;i+=3){
         const x=a[i],y=a[i+1],z=a[i+2],d=t[3]*x+t[7]*y+t[11]*z+t[15];
         screen[i]=(1+(t[0]*x+t[4]*y+t[8]*z+t[12])/d)*w/2;
         screen[i+1]=(1-(t[1]*x+t[5]*y+t[9]*z+t[13])/d)*h/2;
         screen[i+2]=d;
       }
       data.push({part,screen,skip});
     }
     raster=V.model.contour.raster(data,w,h);key=signature;mask=skipped;
     return raster;
   }
   function candidate(ray){
     const hit=ray.intersectObjects(overlays.filter(x=>x.userData.suggestions),false)[0];
     if(hit)hit.faceIndex=hit.object.userData.suggestions[hit.faceIndex];
     return hit;
   }
   function direction(){
     camera.updateMatrixWorld();group.updateMatrixWorld(true);
     return camera.getWorldDirection(new T.Vector3()).negate()
       .transformDirection(group.matrixWorld.clone().invert()).toArray();
   }
   function fill(positions,local,points){
     clear();
     if(positions?.length){
       const data=new Float32Array(positions.length);
       for(let k=0;k<positions.length;k+=3)data.set(local(Array.from(positions.subarray(k,k+3))),k);
       const geo=new T.BufferGeometry();
       geo.setAttribute('position',new T.BufferAttribute(data,3));
       const surface=new T.Mesh(geo,new T.MeshBasicMaterial({color:0xffad51,transparent:true,opacity:.85,
         side:T.DoubleSide,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));
       surface.renderOrder=160;overlays.push(surface);group.add(surface);
     }
     // Keep emitted dots on the model and depth-tested. Only edit handles
     // should stay visible through other parts of the car.
     if(points?.length){
       const geo=new T.BufferGeometry();
       geo.setAttribute('position',new T.Float32BufferAttribute(points.flatMap(p=>local(p)),3));
       const dots=new T.Points(geo,new T.ShaderMaterial({
         transparent:true,depthWrite:false,uniforms:{size:{value:5}},
         vertexShader:`uniform float size;
           void main(){
             gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
             gl_PointSize=size;
           }`,
         fragmentShader:`void main(){
             float alpha=1.-smoothstep(.32,.5,length(gl_PointCoord-.5));
             gl_FragColor=vec4(1.,.68,.32,alpha);
           }`
       }));
       // Keep dots distinct when zoomed out. Only the preview index is
       // thinned; zooming in reveals the exact exported sample positions.
       const index=new T.BufferAttribute(new Uint16Array(points.length),1).setUsage(T.DynamicDrawUsage);
       geo.setIndex(index);
       const matrix=new T.Matrix4(),p=new T.Vector3();
       prepareDots=()=>{
         const w=canvas.clientWidth,h=canvas.clientHeight;
         if(!w||!h)return;
         dots.material.uniforms.size.value=5*canvas.width/w;
         camera.updateMatrixWorld();group.updateWorldMatrix(true,false);
         matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(group.matrixWorld);
         const occupied=new Set(),cols=Math.ceil(w/4)+6;
         let n=0;
         for(let i=0;i<points.length;i++){
           p.fromBufferAttribute(geo.attributes.position,i).applyMatrix4(matrix);
           if(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))>1)continue;
           const cell=Math.floor((p.x+1)*w/8)+cols*Math.floor((p.y+1)*h/8);
           if(occupied.has(cell))continue;
           index.array[n++]=i;
           for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++)occupied.add(cell+x+y*cols);
         }
         index.needsUpdate=true;geo.setDrawRange(0,n);
       };
       dots.renderOrder=160;overlays.push(dots);group.add(dots);
     }
     refresh();
   }
   return {clear,show,project,candidate,direction,fill,get prepareDots(){return prepareDots}};
 };
})();
