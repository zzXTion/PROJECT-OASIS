// The home page gets its own scene and GPU resources. All vertex arrays are
// read-only views of VW.model.parse() data and stay in the model's coordinates.
(()=>{
 'use strict';
 const V=globalThis.VW,T=THREE,{clamp}=T.MathUtils;
 const profiles={
   compat:{bounce:0,dpr:1,min:1,mirror:.24,aniso:2,fps:30},
   balanced:{bounce:1,dpr:1.3,min:1.1,mirror:.35,aniso:4,fps:45},
   high:{bounce:2,dpr:1.65,min:1.25,mirror:.52,aniso:8,fps:60},
   ultra:{bounce:3,dpr:2,min:1.55,mirror:.68,aniso:16,fps:60}
 };
 const wrap=k=>k===33071?T.ClampToEdgeWrapping:k===33648?T.MirroredRepeatWrapping:T.RepeatWrapping;
 const profile=key=>Object.hasOwn(profiles,key)?profiles[key]:profiles.balanced;
 const up=new T.Vector3(0,1,0);
 function layout(model,options){
   const b=model.bounds,x=b[3]-b[0],z=b[5]-b[2],y=b[4]-b[1];
   const front=options.front||(x>z?'+X':'+Z');
   const heading={'+X':-Math.PI/2,'-X':Math.PI/2,'-Z':Math.PI}[front]??0;
   const scale=4.55/Math.max(x,z,.0001);
   const width=Math.min(x,z)*scale,height=y*scale;
   const basis=new T.Matrix4().makeRotationY(heading).multiply(new T.Matrix4().makeScale(scale,scale,scale))
     .multiply(new T.Matrix4().makeTranslation(-(b[0]+b[3])/2,-b[1],-(b[2]+b[5])/2));
   const inverse=basis.clone().invert();
   const bounds=p=>new T.Box3(new T.Vector3(...p.bounds.slice(0,3)),new T.Vector3(...p.bounds.slice(3))).applyMatrix4(basis);
   const boxes=new Map(model.parts.map(p=>[p,bounds(p)]));
   const tires=[];
   for(const s of [-1,1])for(const f of [-1,1]){
     const a=new T.Box3();
     for(const [p,b] of boxes){
       if(b.min.y>.11||p.role!=='车轮'&&!/tyre|tire|轮胎/i.test(p.material))continue;
       if((b.max.x+b.min.x)*s<.1||(b.max.z+b.min.z)*f<.3)continue;
       a.union(b);
     }
     const c=a.getCenter(new T.Vector3());
     tires.push(new T.Vector2(c.x||s*width*.385,c.z||f*1.41));
   }
   return {basis,inverse,width,height,boxes,tires};
 }
 function bindings(model,options,space){
   const {boxes,width,inverse}=space;
   const byId=new Map(model.parts.map(p=>[p.id,p]));
   const doors=[];
   for(const side of [-1,1]){
     const spec=options.doors?.[doors.length];
     const ids=new Set(spec?.ids);
     const panel=new T.Box3();
     let anchor;
     for(const [p,b] of boxes){
       const center=b.getCenter(new T.Vector3());
       if(spec?!ids.has(p.id):(side*center.x<width*.14||b.max.x-b.min.x>width*.55||b.max.z-b.min.z>3))continue;
       const door=p.role==='车门'||/door(?!jamb|sill)|车门/i.test(p.name);
       if(!spec&&!door)continue;
       ids.add(p.id);
       if(p.role==='车门'||spec){
         panel.union(b);
         if(p._world&&model.document?.nodes?.[p.nodeIndex]?.children?.length){
           anchor=new T.Vector3(p._world[3],p._world[7],p._world[11]).applyMatrix4(space.basis);
         }
       }
     }
     if(panel.isEmpty())for(const id of ids)if(byId.has(id))panel.union(boxes.get(byId.get(id)));
     if(panel.isEmpty())continue;
     if(!spec)for(const [p,b] of boxes){
       const c=b.getCenter(new T.Vector3());
       if(side*c.x<width*.14||c.z<panel.min.z-.16||c.z>panel.max.z+.17||b.max.x-b.min.x>width*.45)continue;
       if(p.role==='后视镜'||/侧窗|车窗框|side.?window|wing.?mirror/i.test(p.name))ids.add(p.id);
     }
     // When the roof skin is part of the door, follow the A-pillar instead
     // of rotating a strip of the roof horizontally through the windshield.
     const wing=!spec&&panel.max.y>space.height*.94&&Math.min(Math.abs(panel.min.x),Math.abs(panel.max.x))<width*.13;
     const point=new T.Vector3(side>0?panel.max.x:panel.min.x,panel.max.y*.62,panel.max.z-.035);
     if(wing)point.x=.38*side*width;
     if(anchor&&Math.abs(anchor.x-point.x)<.33&&Math.abs(anchor.z-point.z)<.32)point.copy(anchor);
     const pivot=spec?.pivot?new T.Vector3(...spec.pivot):point.applyMatrix4(inverse);
     const axis=spec?.axis?new T.Vector3(...spec.axis).normalize():
       wing?new T.Vector3(side*width*.31,-space.height*.25,.62).transformDirection(inverse):up;
     const parts=Array.from(ids,id=>byId.get(id)).filter(Boolean);
     if(parts.length)doors.push({parts,pivot,axis,angle:spec?.angle??(side*(wing?1.05:-1.07))});
   }
   return doors;
 }
 function paintParts(model,options){
   if(options.paintIds)return new Set(options.paintIds);
   const paint=new Set();
   for(const p of model.parts)if((p.paintable||/paint[ _.-]?(?:1\b|primary|main)|^paint$|车漆/i.test(p.material))&&
     !/carbon|roof|trim|secondary|碳纤/i.test(p.material))paint.add(p.id);
   if(paint.size)return paint;
   const candidates=new Map();
   for(const p of model.parts)if(V.model.paintRoles.includes(p.role)&&!/glass|chrome|carbon|plastic|玻璃|碳纤/i.test(p.material)){
     const b=p.bounds,a=b[3]-b[0],c=b[4]-b[1],d=b[5]-b[2];
     candidates.set(p.material,(candidates.get(p.material)||0)+a*c+c*d+d*a);
   }
   const winner=[...candidates].sort((a,b)=>b[1]-a[1])[0]?.[0];
   if(winner)for(const p of model.parts)if(p.material===winner&&V.model.paintRoles.includes(p.role))paint.add(p.id);
   return paint;
 }
 function buildMaterial(p,m,paint,color,quality,space){
   const glass=!!m?.extensions?.KHR_materials_transmission||(!paint&&/glass|window|windshield|车窗|玻璃/i.test(p.material)&&p.role!=='车灯');
   const blend=p.alphaMode==='BLEND'||p.alpha<1||glass;
   const tire=p.role==='车轮'&&/tires?|tyres?|轮胎/i.test(p.material);
   const carbon=/carbon|碳纤/i.test(p.material);
   const body=paint;
   const mat=new T.MeshStandardMaterial({
     color:paint&&color?color:glass?0x1b181b:p.color,side:T.DoubleSide,
     transparent:blend,opacity:glass?clamp(p.alpha,.62,.82):p.alpha,depthWrite:!blend,
     alphaTest:p.alphaMode==='MASK'?p.alphaCutoff:0,
     metalness:body?.38:glass?.34:tire?.03:carbon?.16:Math.min(.78,p.metalness??.25),
     roughness:body?.238:glass?.105:tire?.76:carbon?.39:clamp(p.roughness??.5,.14,.95)
   });
   if(carbon&&p.textures?.base)mat.color.multiplyScalar(3.52);
   if(tire&&p.textures?.base)mat.color.multiplyScalar(1.52);
   // The rim barrel sits in the shade of the wheel well. Measure distance
   // from the exposed face of each wheel instead of painting spokes black.
   const recess=new T.Vector3();
   if(p.role==='车轮'&&!tire){
     const b=space.boxes.get(p),basis=space.basis.elements;
     const sign=Math.sign(b.max.x+b.min.x);
     if(b.max.x-b.min.x<.58&&/rim|wheel.*carbon|轮辋|轮毂/i.test(p.name+' '+p.material)){
       const outer=sign>0?b.max.x:b.min.x;
       recess.set(-sign*basis[0],-sign*basis[8],sign*(outer-basis[12]));
       if(!carbon&&p.textures?.base){
         mat.color.multiplyScalar(.185);mat.roughness=Math.max(.35,mat.roughness);
       }
     }
     if(/disc|rotor|刹车盘/i.test(p.name+' '+p.material)){
       mat.metalness=.62;mat.roughness=.5;
       if(p.textures?.base)mat.color.multiplyScalar(.11);
     }
     if(/caliper|卡钳/i.test(p.name+' '+p.material)&&p.textures?.base){
       mat.color.multiplyScalar(.22);mat.metalness=.36;
     }
   }
   if(glass)mat.forceSinglePass=true;
   if(m?.emissiveFactor&&(!p.paintable||p.textures?.emission))mat.emissive.fromArray(m.emissiveFactor);
   if(p.role==='车灯'&&!p.textures?.emission&&/brakelight|taillight|尾灯|刹车灯/i.test(p.material+' '+p.name)){
     mat.emissive.set(0xff0901);mat.emissiveIntensity=2.3;
   }else if(m?.extensions?.KHR_materials_emissive_strength){
     mat.emissiveIntensity=Math.min(4,m.extensions.KHR_materials_emissive_strength.emissiveStrength);
   }
   V.ui.oasisRay.illuminate(mat,quality,body?1:glass?.83:0,recess);
   return mat;
 }
 function assets(model,store){
   const queue=new Map(),doc=model.document;
   const read=doc&&model._source&&V.model._io.accessorReader(doc,model._source.binary);
   function maps(part,geom,mat,source){
     const slots={...part.textures};
     // VW.model.parse leaves secondary AO coordinates in the GLB document.
     const ao=source?.occlusionTexture;
     if(ao&&read&&ao.strength!==0&&!ao.extensions?.KHR_texture_transform){
       const tex=doc.textures?.[ao.index],img=tex?.source??tex?.extensions?.EXT_texture_webp?.source;
       const prim=doc.meshes[part.meshIndex]?.primitives[part.primitiveIndex];
       const index=prim?.attributes['TEXCOORD_'+(ao.texCoord??0)];
       if(index!=null&&img!=null){
         const uv=read(index,'VEC2');
         if(uv.length*3===part.positions.length*2){
           slots.ao={...doc.samplers?.[tex.sampler],imageIndex:img,uv};
           mat.aoMapIntensity=ao.strength??1;
         }
       }
     }
     const channels=new Map();
     for(const [slot,spec] of Object.entries(slots)){
       if(!spec?.uv||spec.imageIndex==null)continue;
       if(!channels.has(spec.uv))channels.set(spec.uv,channels.size);
       const channel=channels.get(spec.uv);
       if(channel>3)continue;
       geom.setAttribute('uv'+(channel||''),new T.BufferAttribute(spec.uv,2));
       // Some paint materials use a scalar baked light map as their base.
       // Treating this as an sRGB photograph crushes all midtone detail.
       const imageName=doc?.images?.[spec.imageIndex]?.name||'';
       const scalar=part.paintable&&/^(?:ao|occlusion|ambient[ _-]?occlusion)(?:[._ -]|$)/i.test(imageName);
       const color=(slot==='base'&&!scalar)||slot==='emission';
       const weave=/carbon|碳纤/i.test(part.material)&&/carbon|碳纤/i.test(imageName)&&
         !spec.uv.some(n=>n<-.01||n>1.01);
       const key=[spec.imageIndex,channel,spec.wrapS,spec.wrapT,color,weave].join('/');
       if(!queue.has(key))queue.set(key,{spec,channel,color,weave,uses:[]});
       const strength=weave?.12:1;
       queue.get(key).uses.push({mat,slot,scale:(spec.scale??1)*strength});
     }
   }
   async function decode(valid){
     const pending=[...queue.values()];
     async function worker(){
       while(valid()&&pending.length){
         const {spec,channel,color,weave,uses}=pending.shift();
         let bitmap;
         try{
           bitmap=await createImageBitmap(V.model.image(model,spec.imageIndex),{
             premultiplyAlpha:'none',colorSpaceConversion:color?'default':'none'});
         }catch{continue}
         if(!valid()){bitmap.close();return}
         const map=new T.Texture(bitmap);
         map.flipY=false;map.colorSpace=color?T.SRGBColorSpace:T.NoColorSpace;
         map.wrapS=wrap(spec.wrapS);map.wrapT=wrap(spec.wrapT);map.channel=channel;
         // A small seamless weave over full-body UVs is intended to tile.
         if(weave&&bitmap.width<=256&&bitmap.height<=256&&map.wrapS===T.RepeatWrapping&&map.wrapT===T.RepeatWrapping)
           map.repeat.setScalar(84);
         map.needsUpdate=true;store.maps.push(map);
         for(const {mat,slot,scale} of uses){
           if(slot==='base')mat.map=map;
           if(slot==='emission')mat.emissiveMap=map;
           if(slot==='mr')mat.roughnessMap=mat.metalnessMap=map;
           if(slot==='ao')mat.aoMap=map;
           if(slot==='normal'){mat.normalMap=map;mat.normalScale.set(scale,scale)}
         }
       }
     }
     await Promise.all([worker(),worker(),worker()]);
   }
   return {maps,decode};
 }
 function vehicle(model,options,quality){
   const space=layout(model,options),group=new T.Group(),paint=[],maps=[],doors=[];
   const store={group,space,paint,maps,doors};
   const textures=assets(model,store);
   group.matrixAutoUpdate=false;
   group.matrix.copy(space.basis);
   const painted=paintParts(model,options);
   const owners=new Map();
   for(const binding of bindings(model,options,space)){
     const hinge=new T.Group();hinge.position.copy(binding.pivot);group.add(hinge);
     const entry={hinge,axis:binding.axis,angle:binding.angle};
     doors.push(entry);
     for(const p of binding.parts)owners.set(p,entry);
   }
   for(const p of model.parts){
     const geo=new T.BufferGeometry(),source=model.document?.materials?.[p.materialIndex];
     geo.setAttribute('position',new T.BufferAttribute(p.positions,3));
     geo.setAttribute('normal',new T.BufferAttribute(p.normals,3));
     geo.setIndex(new T.BufferAttribute(p.indices,1));
     const mat=buildMaterial(p,source,painted.has(p.id),options.color,quality,space);
     textures.maps(p,geo,mat,source);
     if(painted.has(p.id))paint.push(mat);
     const mesh=new T.Mesh(geo,mat),owner=owners.get(p);
     if(owner){mesh.position.sub(owner.hinge.position);owner.hinge.add(mesh)}
     else group.add(mesh);
   }
   store.decode=textures.decode;
   store.release=()=>{
     group.traverse(o=>{o.geometry?.dispose();o.material?.dispose()});
     for(const m of maps){m.dispose();m.image.close()}
     group.removeFromParent();
   };
   return store;
 }

 // The origin is the centre of the turntable at tire height. Fit the
 // entire circular sweep once on resize, independent of yaw and open doors.
 const start=-2.27,tilt=.14,distance=10.4,radius=2.57;
 function frameTable(camera,mirrorCamera){
   const s=Math.sin(tilt),c=Math.cos(tilt);
   const halfWidth=radius/Math.sqrt(distance**2-(radius*c)**2);
   const nearDrop=radius*s/(distance-radius*c);
   const scale=Math.min(.947*camera.aspect/halfWidth,.301/nearDrop);
   camera.position.set(0,distance*s,distance*c);
   camera.lookAt(0,0,0);
   camera.fov=2*Math.atan(1/scale)*180/Math.PI;
   camera.updateProjectionMatrix();
   camera.projectionMatrix.elements[9]=.238;
   camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
   mirrorCamera.position.copy(camera.position);mirrorCamera.position.y*=-1;
   mirrorCamera.lookAt(0,0,0);
   mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);
   mirrorCamera.projectionMatrix.elements[9]*=-1;
   mirrorCamera.projectionMatrixInverse.copy(mirrorCamera.projectionMatrix).invert();
 }
 function setup(scene,bounce){
   const lamp=(color,intensity,x,y,z)=>{
     const l=new T.DirectionalLight(color,intensity);l.position.set(x,y,z);scene.add(l);return l;
   };
   const sky=new T.HemisphereLight(),key=lamp(0xffffff,1,-3,1,-5);
   const fill=lamp(0xffffff,1,-5,3,.7),rim=lamp(0xffffff,1,5,.6,-2.5);
   lamp(0xe4ecff,.85,2,5,3);scene.add(sky);
   const uniform=()=>({value:new T.Vector3()});
   const uniforms={oasisBounce:bounce,oasisSky:uniform(),oasisSun:uniform(),oasisHorizon:uniform(),oasisAmbient:uniform()};
   const times={
     dawn:{sun:[-.32,.13,-1],sky:[1.04,.97,1.09],horizon:[2.3,1.04,.69],ambient:[.97,.89,.98],
       key:[0xffac79,3.55],fill:[0xffdaba,1.23],skyLight:[0xdde7ff,0x815e61,1.13]},
     noon:{sun:[-.25,.98,-1],sky:[1.23,1.92,2.55],horizon:[2.22,2.14,2.08],ambient:[1.07,1.12,1.19],
       key:[0xffefdc,4.5],fill:[0xf2f8ff,1.41],skyLight:[0xdfefff,0xa19792,1.48]},
     sunset:{sun:[-.36,.145,-1],sky:[1.27,.75,.53],horizon:[2.32,.65,.17],ambient:[1,.92,.89],
       key:[0xff8a43,3.3],fill:[0xffdbbd,1.39],skyLight:[0xfff2ed,0x7e5440,1.14]},
     dusk:{sun:[-.39,.015,-1],sky:[.14,.16,.47],horizon:[.91,.31,.32],ambient:[.61,.67,.93],
       key:[0xfd7860,1.35],fill:[0xb7cdfd,.72],skyLight:[0xaaaee7,0x614965,.76]}
   };
   function setTime(keyName){
     const t=Object.hasOwn(times,keyName)?times[keyName]:times.sunset;
     uniforms.oasisSun.value.fromArray(t.sun).normalize();
     uniforms.oasisSky.value.fromArray(t.sky);
     uniforms.oasisHorizon.value.fromArray(t.horizon);
     uniforms.oasisAmbient.value.fromArray(t.ambient);
     key.position.copy(uniforms.oasisSun.value);
     key.color.set(t.key[0]);key.intensity=t.key[1];
     fill.color.set(t.fill[0]);fill.intensity=t.fill[1];
     rim.color.copy(key.color);rim.intensity=key.intensity*.16;
     sky.color.set(t.skyLight[0]);sky.groundColor.set(t.skyLight[1]);sky.intensity=t.skyLight[2];
   }
   return {uniforms,setTime};
 }
 V.ui.oasisRenderer=(canvas,{quality='balanced',time='sunset',onDrag}={})=>{
   const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
   renderer.setClearColor(0,0);
   const resolve=V.ui.oasisResolve(renderer);
   const scene=new T.Scene(),hull=new T.Group(),camera=new T.PerspectiveCamera(22,1,.08,38);
   const mirrorCamera=camera.clone(),mirror=new T.WebGLRenderTarget(1,1);
   let config=profile(quality);
   const bounce={value:config.bounce},floor=V.ui.oasisRay.floor(mirror.texture,bounce,radius);
   const uniforms=floor.material.uniforms;
   scene.add(hull);hull.add(floor);
   const lighting=setup(scene,bounce);
   lighting.setTime(time);
   let car,pending,dead=false,drag,frame=0,prev=0,spin=false,open=false,door=0,hingeTime=0;
   let yaw=start,currentColor;
   const visible=()=>V.ui.foreground.stage&&canvas.isConnected;
   function size(){
     if(dead||!visible())return;
     const w=canvas.clientWidth,h=canvas.clientHeight;
     if(!w||!h)return;
     const ratio=Math.min(config.dpr,Math.max(config.min,devicePixelRatio),Math.sqrt(4200000/(w*h)));
     if(canvas.width!==Math.floor(w*ratio)||canvas.height!==Math.floor(h*ratio))
       renderer.setDrawingBufferSize(w,h,ratio);
     camera.aspect=w/h;
     frameTable(camera,mirrorCamera);
     mirror.setSize(Math.max(1,Math.round(canvas.width*config.mirror)),Math.max(1,Math.round(canvas.height*config.mirror)));
     uniforms.resolution.value.set(canvas.width,canvas.height);
     uniforms.viewportWidth.value=w;
     request();
   }
   function textures(){
     if(!car)return;
     const n=Math.min(config.aniso,renderer.capabilities.getMaxAnisotropy());
     for(const map of car.maps)if(map.anisotropy!==n){map.anisotropy=n;map.needsUpdate=true}
   }
   function draw(){
     hull.rotation.y=yaw;
     if(car.openness!==door)for(const {hinge,axis,angle} of car.doors){
       hinge.quaternion.setFromAxisAngle(axis,door*door*(3-2*door)*angle);
     }
     car.openness=door;
     floor.visible=false;renderer.setRenderTarget(mirror);
     try{renderer.render(scene,mirrorCamera)}
     finally{floor.visible=true;renderer.setRenderTarget(null)}
     if(drag?.active||spin||door!==Number(open))renderer.render(scene,camera);
     else resolve.render(scene,camera,uniforms.resolution.value,config.bounce);
   }
   function request(){
     if(!dead&&car&&!frame&&visible())frame=requestAnimationFrame(animate);
   }
   function animate(now){
     frame=0;
     if(dead||!car||!visible()||!canvas.clientWidth||!canvas.clientHeight)return;
     const motion=spin||door!==Number(open);
     if(motion&&now-prev<1000/config.fps-1){request();return}
     const dt=prev?Math.min(.09,(now-prev)*.001):0;prev=now;
     if(spin)yaw=(yaw+dt*.145)%(2*Math.PI);
     if(door!==Number(open)){
       const elapsed=Math.max(0,now-hingeTime)*.001;
       hingeTime=now;door=clamp(door+elapsed*(open?1.24:-1.35),0,1);
     }
     draw();
     if(spin||door!==Number(open))request();
   }
   function setColor(hex){
     currentColor=hex;
     if(car)for(const mat of car.paint)mat.color.set(hex);
     request();
   }
   async function load(model,options={}){
     if(dead)return;
     const next=vehicle(model,options,lighting.uniforms);
     pending?.release();pending=next;
     currentColor=options.color;
     await next.decode(()=>pending===next&&!dead);
     if(pending!==next||dead)return;
     delete next.decode;
     pending=null;car?.release();car=next;
     hull.add(car.group);
     yaw=start;open=false;door=0;
     uniforms.extent.value.set(car.space.width*.5,2.28);
     uniforms.tires.value=car.space.tires;
     if(currentColor)setColor(currentColor);
     textures();size();
     if(visible()&&canvas.clientWidth&&canvas.clientHeight){
       draw();
       if(!spin){cancelAnimationFrame(frame);frame=0}
     }
     return {hasDoors:!!car.doors.length,hasPaint:!!car.paint.length};
   }
   function setQuality(key){
     if(dead||config===profile(key))return;
     config=profile(key);bounce.value=config.bounce;
     textures();size();
   }
   const events=new AbortController(),listen=(target,key,fn)=>target.addEventListener(key,fn,{signal:events.signal});
   const previousTouch=canvas.style.touchAction;canvas.style.touchAction='none';
   listen(canvas,'pointerdown',e=>{
     if(e.button!==0||drag||!car)return;
     drag={x:e.clientX,id:e.pointerId};canvas.setPointerCapture(e.pointerId);
   });
   listen(canvas,'pointermove',e=>{
     if(!drag||e.pointerId!==drag.id)return;
     if(!drag.active){
       if(Math.abs(e.clientX-drag.x)<2)return;
       drag.active=true;spin=false;onDrag?.();
     }
     yaw+=(e.clientX-drag.x)*.008;
     drag.x=e.clientX;
     request();
   });
   const lift=e=>{if(drag?.id===e.pointerId){drag=null;request()}};
   for(const key of ['pointerup','pointercancel','lostpointercapture'])listen(canvas,key,lift);
   listen(canvas,'keydown',e=>{
     if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
     e.preventDefault();spin=false;onDrag?.();
     yaw+=(e.key==='ArrowLeft'?-1:1)*.18;
     request();
   });
   listen(window,'oasis-stage',()=>{
     cancelAnimationFrame(frame);frame=0;prev=0;drag=null;
     hingeTime=performance.now();
     if(visible())size();
   });
   listen(canvas,'webglcontextrestored',size);
   const observer=new ResizeObserver(size);
   observer.observe(canvas);
   function dispose(){
     if(dead)return;
     dead=true;cancelAnimationFrame(frame);observer.disconnect();events.abort();
     canvas.style.touchAction=previousTouch;
     car?.release();pending?.release();car=pending=null;
     floor.geometry.dispose();floor.material.dispose();mirror.dispose();resolve.dispose();renderer.dispose();
   }
   return {load,setColor,setQuality,setTime:key=>{lighting.setTime(key);request()},setSpin:value=>{spin=!!value;request()},
     setOpen:value=>{open=!!value;hingeTime=performance.now();request()},dispose};
 };
})();
