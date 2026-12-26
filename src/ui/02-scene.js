// Rendering is isolated. No project state is changed in this adapter.
(() => {
 const V=globalThis.VW,T=THREE;
 function studio() {
   const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=512;
   const g=canvas.getContext('2d'),grad=g.createLinearGradient(0,0,0,512);
   for(const [t,c] of [[0,'#fafcfe'],[.26,'#d9e0e6'],[.42,'#aeb5bf'],[.48,'#454b56'],[.55,'#222734'],[.72,'#a1a7b3'],[1,'#858790']])grad.addColorStop(t,c);
   g.fillStyle=grad;g.fillRect(0,0,1024,512);
   for(const [x,y,w,h] of [[10,115,400,55],[580,102,160,90],[760,115,250,60],[300,195,350,12],[200,230,80,40]]){
     g.fillStyle='#ffffff';g.fillRect(x,y,w,h);
   }
   const tx=new T.CanvasTexture(canvas);tx.mapping=T.EquirectangularReflectionMapping;tx.colorSpace=T.SRGBColorSpace;return tx;
 }
 function ground() {
   const c=document.createElement('canvas');c.width=512;c.height=256;
   const g=c.getContext('2d');g.scale(2,1);const mask=g.createRadialGradient(128,128,0,128,128,128);
   mask.addColorStop(0,'rgba(23,30,41,.50)');mask.addColorStop(.55,'rgba(23,30,41,.32)');mask.addColorStop(.8,'rgba(23,30,41,.09)');mask.addColorStop(1,'rgba(23,30,41,0)');
   g.fillStyle=mask;g.fillRect(0,0,256,256);
   const m=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:new T.CanvasTexture(c),transparent:true,depthWrite:false}));
   m.rotation.x=-Math.PI/2;m.renderOrder=-1;return m;
 }
 function create(canvas,onPick,onCabinChange){
   const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,preserveDrawingBuffer:!onPick});
   const quality=V.ui?.room?.prefs?.quality;
   const floorRatio=quality==='ultra'?1.85:quality==='high'?1.45:1;
   renderer.setPixelRatio(Math.min(quality==='ultra'?2:1.7,Math.max(floorRatio,window.devicePixelRatio)));renderer.setClearColor(0,0);
   const scene=new T.Scene(),group=new T.Group(),camera=new T.PerspectiveCamera(26,1,.01,1000),sun=new T.DirectionalLight(0xfff9eb,2.05),rim=new T.DirectionalLight(0xd6e8ff,1.15);
   const env=studio(),floor=ground(),grid=new T.GridHelper(30,60,0x8591a1,0x9ba8b9);
   const stripe={value:0};
   grid.material.transparent=true;grid.material.opacity=.25;grid.visible=false;scene.environment=env;
   sun.position.set(4,8,3);rim.position.set(-5,3,-3);
   scene.add(group,floor,grid,sun,rim,new T.HemisphereLight(0xf6faff,0xb5bac0,1.5));
   const ray=new T.Raycaster(),target=new T.Vector3(),basePosition=new T.Vector3(),drag={};
   let texturesReady=Promise.resolve();
   let az=.88,el=.25,distance=1,zoom=1,model,meshList=[],maps=[],wire=false,iso=false,sid=null,epoch=0,frame=0,night=false,dead=false;
   let cameraFrame=0,lastSync=[],cockpit=false,hoverFrame=0,exterior,userCamera=false,cutaway;
   function setCockpit(active){
     if(cockpit===active)return;
     cockpit=active;
     onCabinChange?.(active);
   }
   const travelKeys=new Set();
   let travelFrame=0,lastTravel=0;
   const tireView=V.tireView?.create(scene,group);
   const helper=V.sceneAssist({canvas,camera,group,refresh,stopCamera,onPick,hitTest});
   const ink={value:null},coating=onPick&&V.liveryGesture?.({canvas,hitTest,
     begin(){stopCamera();clearHover();helper.endDemo()},get:()=>helper.settings?.liveryGesture});
   let paintRequest=0,paintStyle;
   const background=()=>V.ui?.foreground?.active===false;
   function stopCamera(){cancelAnimationFrame(cameraFrame);cameraFrame=0}
   function draw(snapshot=false){
     if(dead||!model||(!snapshot&&background()))return;
     const w=canvas.clientWidth||650,h=canvas.clientHeight||370;
     const ratio=renderer.getPixelRatio();
     if(canvas.width!==Math.floor(w*ratio)||canvas.height!==Math.floor(h*ratio))renderer.setSize(w,h,false);
     camera.aspect=w/h;
     const r=distance/zoom*Math.max(1,1.93/camera.aspect);
     const direction=new T.Vector3(Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el));
     camera.fov=cockpit?T.MathUtils.clamp(67/zoom,22,100):26;
     camera.near=Math.max(.00001,(cockpit?distance:r)/5000);camera.far=Math.max(r*20,distance*40);
     if(cutaway)camera.near=Math.max(camera.near,cutaway.depth);
     if(cockpit){
       // Interior orbit uses the eye as its fixed point. Looking behind must
       // not carry the camera through the dashboard or out of the windscreen.
       camera.position.copy(target);camera.lookAt(target.clone().sub(direction));
     }else{
       camera.position.copy(target).addScaledVector(direction,r);camera.lookAt(target);
     }
     camera.updateProjectionMatrix();regionLayer?.prepareDots?.();
     if(inspection)renderInspection();else renderer.render(scene,camera);
     helper.project();
   }
   function refresh(){
     if(!dead&&!frame&&!background())frame=requestAnimationFrame(()=>{frame=0;draw()});
   }
   let lightDots,regionLayer,clearOccupant,clearPlate;
   const occupant=new T.Group();
   scene.add(occupant);
   const paths=[];
   function exhaustPaths(lines){
     for(const arrow of paths){
       group.remove(arrow);arrow.traverse(o=>{o.geometry?.dispose();o.material?.dispose()});
     }
     paths.length=0;
     for(const [start,end,blocked] of lines||[]){
       const a=new T.Vector3().fromArray(start),direction=new T.Vector3().fromArray(end).sub(a);
       const len=direction.length();if(!(len>1e-6))continue;
       const arrow=new T.ArrowHelper(direction.normalize(),a,len,blocked?0xf35028:0x098ac0,.17*len,.085*len);
       arrow.traverse(o=>{
         if(!o.material)return;
         o.geometry=o.geometry.clone();o.material.depthTest=false;o.material.depthWrite=false;
         o.material.transparent=true;o.material.toneMapped=false;o.renderOrder=980;
       });
       paths.push(arrow);group.add(arrow);
     }
   }
   function lampPoints(points){
     if(lightDots){
       scene.remove(lightDots);lightDots.geometry.dispose();lightDots.material.dispose();lightDots=null;
     }
     if(points?.length){
       const geo=new T.BufferGeometry();
       geo.setAttribute('position',new T.Float32BufferAttribute(points.flatMap(([x,y,z])=>[x,z,-y]),3));
       lightDots=new T.Points(geo,new T.PointsMaterial({color:0xff6a18,size:5*renderer.getPixelRatio(),sizeAttenuation:false,
         depthTest:false,depthWrite:false,transparent:true,opacity:.9,toneMapped:false}));
       lightDots.renderOrder=1000;lightDots.position.copy(group.position);scene.add(lightDots);
     }
     refresh();
   }
   // A return follows the parent skin through a trial opening. Its triangles
   // are never added to the pick list or to the editable source geometry.
   let returns=[],inspection=null;
   function renderInspection(){
     const hidden=[];
     try{
       for(const m of [...meshList,...scene.children]){
         if(!m.visible||m===group||m.isLight||inspection.parents.has(m))continue;
         hidden.push(m);m.visible=false;
       }
       renderer.render(scene,camera);
     }finally{for(const m of hidden)m.visible=true}
   }
   function doorEdges(plans=[],index=-1,original=false,style={}){
     const selected=plans[index],key=selected&&selected.id+'/'+selected.edge;
     if(inspection&&!selected){
       const c=inspection.saved;
       target.copy(c.point);az=c.az;el=c.el;zoom=c.zoom;userCamera=c.user;
       inspection=null;
     }
     if(returns.length!==plans.length||returns.some((r,i)=>r.plan!==plans[i])){
       for(const {mesh,outline} of returns){
         mesh.removeFromParent();outline.geometry.dispose();outline.material.dispose();
         mesh.geometry.dispose();mesh.material.dispose();
       }
       returns=[];
       const byId=new Map(meshList.map(m=>[m.userData.part.id,m]));
       for(const plan of plans){
         const parent=byId.get(plan.id),inner=byId.get(plan.innerId);
         if(!parent||!inner)continue;
         const g=new T.BufferGeometry();
         g.setAttribute('position',new T.BufferAttribute(plan.positions,3));
         g.setIndex(new T.BufferAttribute(plan.indices,1));g.computeVertexNormals();
         const mesh=new T.Mesh(g,new T.MeshStandardMaterial({side:T.DoubleSide}));
         const outline=new T.LineSegments(new T.EdgesGeometry(g,35),
           new T.LineBasicMaterial({color:0xffbe35,depthTest:false,transparent:true}));
         outline.renderOrder=90;
         mesh.add(outline);parent.add(mesh);returns.push({mesh,outline,plan,parent,inner});
       }
     }
     const [metalness,roughness]=style.doorEdgeMaterial==='metal'?[.72,.39]:
       style.doorEdgeMaterial==='satin'?[.15,.62]:[.03,.70];
     for(const {mesh,outline,plan} of returns){
       mesh.visible=!original;
       mesh.material.color.set(style.doorEdgeColor||'#000000');
       mesh.material.metalness=metalness;mesh.material.roughness=roughness;
       outline.visible=selected===plan;
     }
     const item=selected&&returns.find(e=>e.plan===selected);
     if(item&&inspection?.key!==key){
       stopCamera();stopTravel();clearDrag();helper.endDemo();cutaway=null;
       if(cockpit)view('exitCockpit');
       const saved=inspection?.saved||{point:target.clone(),az,el,zoom,user:userCamera};
       const {mesh,parent,inner}=item;
       inspection={key,saved,parents:new Set([parent,inner])};
       group.updateMatrixWorld(true);
       const normal=new T.Vector3(),u=new T.Vector3(),v=new T.Vector3(),w=new T.Vector3();
       const {positions:p,indices:f}=selected;
       for(let t=0;t<f.length;t+=3){
         u.fromArray(p,3*f[t]);v.fromArray(p,3*f[t+1]);w.fromArray(p,3*f[t+2]);
         normal.add(v.sub(u).cross(w.sub(u)));
       }
       // Blend the face normal with the outward direction to make both
       // neighbouring sheets visible. Compare does not reset a user's orbit.
       const center=g=>{g.computeBoundingBox();return g.boundingBox.getCenter(new T.Vector3())};
       const outer=center(parent.geometry),inside=center(inner.geometry);
       normal.normalize().addScaledVector(outer.clone().sub(inside).normalize(),.61).transformDirection(mesh.matrixWorld);
       az=Math.atan2(normal.x,normal.z);el=T.MathUtils.clamp(Math.asin(normal.y),-1.24,1.24);
       const box=new T.Box3().setFromObject(mesh),span=box.getSize(v).length();
       target.copy(box.getCenter(u)).lerp(outer.applyMatrix4(parent.matrixWorld),.24);
       const aspect=(canvas.clientWidth||650)/(canvas.clientHeight||370);
       zoom=T.MathUtils.clamp(distance*Math.max(1,1.93/aspect)*Math.min(1,aspect)/Math.max(span*3.85,.00001),.35,24);
       userCamera=true;
     }
     refresh();
   }
   function clear(){
     if(returns.length||inspection)doorEdges();
     exhaustPaths(null);
     clearOccupant?.();clearOccupant=null;
     clearPlate?.();clearPlate=null;
     regionLayer?.clear();
     tireView?.clear();
     lampPoints(null);
     coating?.cancel();paintRequest++;paintStyle=null;ink.value?.dispose();ink.value=null;
     abort();helper.set(null);lastSync=[];setCockpit(false);exterior=null;userCamera=false;cutaway=null;
     epoch++;
     for(const m of meshList){
       m.geometry.dispose();m.userData.paintMap?.dispose();m.userData.sourceMaterial.dispose();
       disposeBadge(m);
     }
     maps.forEach(m=>{m.image?.close?.();m.dispose()});maps=[];group.clear();meshList=[];
   }
   let nativeView=false;
   const wrap=value=>value===33071?T.ClampToEdgeWrapping:value===33648?T.MirroredRepeatWrapping:T.RepeatWrapping;
   function texture(image,slot,spec,channel){
     const t=new T.Texture(image);
     t.flipY=false;t.colorSpace=slot==='base'||slot==='emission'?T.SRGBColorSpace:T.NoColorSpace;
     t.wrapS=wrap(spec?.wrapS);t.wrapT=wrap(spec?.wrapT);
     t.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
     t.channel=channel;t.needsUpdate=true;
     return t;
   }
   function assign(mat,slot,t,spec){
     if(slot==='base')mat.map=t;
     if(slot==='normal'){
       mat.normalMap=t;
       const scale=spec?.scale??1;
       mat.normalScale.set(scale,scale);
     }
     if(slot==='ao')mat.aoMap=t;
     if(slot==='emission')mat.emissiveMap=t;
     if(slot==='mr')mat.roughnessMap=mat.metalnessMap=t;
     mat.needsUpdate=true;
   }
   function disposeBadge(m){
     const data=m.userData;
     if(!data.artwork)return;
     for(const t of data.artwork.maps)t.dispose();
     data.artwork.mat.dispose();
     data.artwork=null;
   }
   function applyBadge(m,edit,enabled){
     const data=m.userData,p=data.part,source=data.sourceMaterial;
     const task=enabled&&V.badgeView&&V.badges?.preview?V.badgeView.artwork(model,p,edit):null;
     if(data.task===task)return;
     m.material=source;
     data.proof.value=p.badgeNormalUV&&!p.cabinFinish?1:0;
     disposeBadge(m);
     data.task=task;
     if(!task)return;
     const token=epoch;
     task.then(result=>{
       if(!result?.image||token!==epoch||data.task!==task)return;
       const mat=source.clone(),local=[];
       mat.onBeforeCompile=source.onBeforeCompile;
       mat.map=mat.normalMap=mat.roughnessMap=mat.metalnessMap=null;
       // Composited art already includes the source tint. Never tint twice.
       mat.color.set(0xffffff);
       // The atlas carries color and normals. Roughness contrast is baked
       // into prepared pixels; the normal canvas already includes its scale.
       mat.metalness=0;mat.roughness=.55;
       for(const [slot,image] of [['base',result.image],['normal',result.normal]]){
         if(!image)continue;
         const spec=slot==='normal'?result.normalSampler:result.sampler;
         const t=texture(image,slot,spec,0);
         local.push(t);assign(mat,slot,t);
       }
       data.proof.value=1;
       data.artwork={mat,maps:local,threshold:result.threshold};m.material=mat;
       helper.style(m);refresh();
     }).catch(()=>{/* The inspector reports unavailable artwork. Keep the source PBR view. */});
   }
   function load(data,variant='editor',keepView=false){
     clear();model=data;nativeView=variant==='native';sid=null;iso=false;wire=false;
     if(!data){if(!background())renderer.clear();return}
     const token=epoch,b=data.bounds,[x,y,z]=[b[3]-b[0],b[4]-b[1],b[5]-b[2]],size=Math.max(x,y,z,.00001);
     basePosition.set(-(b[0]+b[3])/2,-(b[1]+b[4])/2,-(b[2]+b[5])/2);
     group.position.copy(basePosition);group.scale.setScalar(1);
     floor.position.y=-y/2-.0001*size;grid.position.y=floor.position.y-.003*size;grid.scale.setScalar(size/4);
     floor.scale.set(Math.max(.28*size,x)*1.68,Math.max(.28*size,z)*1.42,1);
     const byImage=new Map(),atlas=data.badgeAtlas;
     let colorMap,normalMap;
     if(atlas){
       const clamp={wrapS:33071,wrapT:33071};
       colorMap=texture(atlas.color,'base',clamp,0);
       normalMap=texture(atlas.normal,'normal',clamp,1);
       maps.push(colorMap,normalMap);
     }
     for(const p of data.parts) {
       const geom=new T.BufferGeometry();
       geom.setAttribute('position',new T.BufferAttribute(p.positions,3));
       geom.setAttribute('normal',new T.BufferAttribute(p.normals,3));
       if(p.uv)geom.setAttribute('uv',new T.BufferAttribute(p.uv,2));
       else if(p.textures?.normal?.uv)geom.setAttribute('uv',new T.BufferAttribute(p.textures.normal.uv,2));
       geom.setIndex(new T.BufferAttribute(p.indices,1));
       const mat=new T.MeshStandardMaterial({color:p.color,side:T.DoubleSide,metalness:Math.min(.8,p.metalness??.22),
         roughness:Math.max(.12,p.roughness??.42),envMapIntensity:1.35,transparent:p.alpha<1||p.alphaMode==='BLEND',
         depthWrite:p.alpha>=.8,opacity:p.alpha,alphaTest:p.alphaMode==='MASK'?p.alphaCutoff:0});
       if(!p.compiled&&p.cabinVertexColor?.length===4*p.positions.length/3){
         mat.vertexColors=true;
         geom.setAttribute('color',new T.BufferAttribute(p.cabinVertexColor,4));
       }
       mat.aoMapIntensity=p.cabinPbr?.occlusionStrength??1;
       const m=new T.Mesh(geom,mat);m.userData.part=p;m.userData.sourceMaterial=mat;meshList.push(m);group.add(m);
       m.userData.calibration={value:0};m.userData.selection={value:0};m.userData.livery={value:0};
       // Keep the cabin under the same lights as its GLB. The flat colour
       // proof is for enamel labels and their artwork, not upholstery.
       m.userData.proof={value:atlas&&p.badgeNormalUV&&!p.cabinFinish?1:0};
       if(atlas&&p.badgeNormalUV){
         geom.setAttribute('uv1',new T.BufferAttribute(p.badgeNormalUV,2));
         assign(mat,'base',colorMap);
         // The second atlas is linear. Only a verified private screen draw
         // may sample it as emission. Garage cards only carry the base map.
         if(!p.cabinScreen)assign(mat,'normal',normalMap);
         else if(p.screenGain)assign(mat,'emission',normalMap);
       }
       mat.onBeforeCompile=shader=>{
         shader.uniforms.vwStripe=stripe;
         shader.uniforms.vwShow=m.userData.calibration;
         shader.uniforms.vwSelection=m.userData.selection;
         shader.uniforms.vwProof=m.userData.proof;
         shader.uniforms.vwTestPaint=m.userData.livery;
         shader.uniforms.vwArt=ink;
         shader.vertexShader='varying float vwX;\n'+shader.vertexShader.replace('#include <begin_vertex>',
           '#include <begin_vertex>\nvwX = (modelMatrix * vec4(position,1.)).x;');
         if(geom.attributes.vwLivery){
           shader.vertexShader='attribute vec2 vwLivery; varying vec2 vwUV;\n'+shader.vertexShader.replace('#include <begin_vertex>',
             '#include <begin_vertex>\nvwUV = vwLivery;');
           shader.fragmentShader='uniform float vwTestPaint; uniform sampler2D vwArt; varying vec2 vwUV;\n'+shader.fragmentShader;
         }
         shader.fragmentShader='varying float vwX; uniform float vwStripe; uniform float vwShow;\n'+shader.fragmentShader.replace('#include <color_fragment>',
           '#include <color_fragment>\nif(vwShow>0.){float lane=abs(vwX/vwShow-vwStripe); if(lane<.085&&lane>.012) diffuseColor.rgb=vec3(1.,.45,.015);}');
         // Selection is a view-only overlay, after texture and lighting. Give
         // a black material and a polished white one the same readable tint.
         shader.fragmentShader='uniform float vwSelection; uniform float vwProof;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
           // Compare source and packed pixels under the same neutral light.
           // Limit studio glare while retaining the normal map relief.
           if(vwProof>0.5)outgoingLight=mix(diffuseColor.rgb,clamp(outgoingLight,0.,1.),.24);
           // Directly opening a door must preserve the difference between a
           // painted panel, its glazing and its dark lining.
           if(vwSelection>2.5){
             float hot=vwSelection>3.5 ? .48 : .26;
             outgoingLight=mix(clamp(outgoingLight,0.,1.),vec3(.09,.89,.63),hot+.25*(1.-abs(normal.z)));
             diffuseColor.a=max(diffuseColor.a,.29);
           }else if(vwSelection>0.5){
             vec3 tint=vwSelection>1.5?vec3(.012,.46,1.):vec3(1.,.192,.016);
             float shade=.63+.37*abs(normal.z);
             outgoingLight=tint*shade+clamp(outgoingLight,0.,1.)*.045;
             diffuseColor.a=max(diffuseColor.a,.88);
           }
           ${geom.attributes.vwLivery?`
           if(vwTestPaint>1.5){
             vec4 sampleInk=texture2D(vwArt,vwUV);
             if(sampleInk.a>=.5 && all(greaterThanEqual(vwUV,vec2(0.))) && all(lessThanEqual(vwUV,vec2(1.))) && (vwSelection<.5 || vwTestPaint>2.5))
               outgoingLight=sampleInk.rgb*(.92+.08*abs(normal.z));
           }else if(vwTestPaint>0.5){
             float u=abs(vwUV.x-.5);
             float lane=min(abs(u-.048)-.032,abs(u-.098)-.005);
             // Side views cannot see stripes near the vehicle centreline.
             // Repeat a wider diagonal pair across the outer panel seams.
             float rib=abs(fract((vwUV.y-.5)*4.5+u*1.16+.12)-.5);
             lane=min(lane,max(.17-u,min(rib-.055,abs(rib-.112)-.014)/4.5));
             float aa=max(fwidth(lane)*.5,.0003);
             outgoingLight=mix(outgoingLight,vec3(.98),1.-smoothstep(-aa,aa,lane));
           }`:''}
           #include <opaque_fragment>`);
       };
       const textures=p.textures||(p.imageIndex!=null?{base:p}:{});
       const channels=new Map();
       const baseUV=p.uv||p.textures?.normal?.uv;
       if(baseUV)channels.set(baseUV,0);
       for(const slot of ['base','normal','mr','emission','ao']){
         const spec=textures[slot];
         if(!spec)continue;
         if(spec.imageIndex==null||!spec.uv)continue;
         if(!channels.has(spec.uv))channels.set(spec.uv,channels.size);
         const channel=channels.get(spec.uv);
         if(channel>3)continue;
         if(!channel&&!baseUV)geom.setAttribute('uv',new T.BufferAttribute(spec.uv,2));
         if(channel)geom.setAttribute('uv'+channel,new T.BufferAttribute(spec.uv,2));
         const key=[spec.imageIndex,slot,channel,spec.wrapS,spec.wrapT].join('/');
         if(!byImage.has(key))byImage.set(key,{id:spec.imageIndex,channel,slot,spec,list:[],priority:0});
         const target=byImage.get(key);
         target.list.push({mat,spec,mesh:m});
         target.priority=Math.max(target.priority,p.role==='车标'?2:slot==='base'?1:0);
       }
     }
     // Limit simultaneous image decoding when a vehicle references hundreds of maps.
     const queue=[...byImage.values()].sort((a,b)=>b.priority-a.priority);
     async function decode(){
       while(queue.length&&token===epoch){
         const {id,list,channel,slot,spec}=queue.shift();
         try{
           const image=await createImageBitmap(V.model.image(data,id),{premultiplyAlpha:'none',
             colorSpaceConversion:slot==='base'||slot==='emission'?'default':'none'});
           if(token!==epoch){image.close();return}
           const t=texture(image,slot,spec,channel);maps.push(t);
           for(const {mat,spec,mesh} of list){
             if(slot==='base'){
               mesh.userData.originalMap=t;
               if(mesh.userData.paintMap||mesh.userData.lensOverride)continue;
             }
             assign(mat,slot,t,spec);
           }
           refresh();
         }catch{/* Missing or unsupported image. Retain the material factor. */}
       }
     }
     texturesReady=Promise.all([decode(),decode(),decode()]);
     distance=Math.max(size*1.4,y*2.8);
     if(keepView)draw();else view(variant);
   }
   function heading(front=helper.settings?.front){
     if(nativeView)return Math.PI;
     return ({'+Z':0,'-Z':Math.PI,'+X':Math.PI/2,'-X':-Math.PI/2})[front]??0;
   }
   function angle(which){
     const preset={opposite:[-Math.PI/2,.04],side:[Math.PI/2,.04],front:[0,.08],back:[Math.PI,.08],top:[0,Math.PI/2-.001]};
     const [a,e]=preset[which]||[.9,.28];
     // The axis chooser labels the source GLB's top view (+Z is down).
     return [a+(which==='top'&&!nativeView?0:heading()),e];
   }
   function enterCabin(opts=helper.settings||{}){
     const yaw=heading(opts.front),forward=new T.Vector3(Math.sin(yaw),0,Math.cos(yaw));
     if(opts.cabinEye){
       group.localToWorld(target.fromArray(opts.cabinEye));
       az=yaw+Math.PI;el=.16;return;
     }
     const size=Math.max(...[0,1,2].map(i=>model.bounds[i+3]-model.bounds[i]));
     const boxFor=(ids,pattern)=>{
       const chosen=new Set(ids);
       const box=new T.Box3();
       group.updateMatrixWorld(true);
       for(const m of meshList){
         const part=m.userData.part;
         if(!lastSync[0]?.[part.id]?.hidden&&(chosen.size?chosen.has(part.id):pattern?.test(part.name)))box.expandByObject(m);
       }
       return box;
     };
     const wheel=boxFor(opts.steeringIds,/steering[ _-]?wheel|方向盘/i),seat=boxFor(opts.seatIds);
     az=yaw+Math.PI;el=.27;
     if(!wheel.isEmpty()){
       const mid=wheel.getCenter(new T.Vector3());
       target.copy(mid).addScaledVector(forward,-.116*size);
       target.y+=.061*size;
     }else if(!seat.isEmpty()){
       seat.getCenter(target);target.y=seat.max.y-.02*size;
     }else{
       target.set(0,.06*size,0).addScaledVector(forward,-.05*size);
     }
   }
   // Surface normals are useful even for interior emblems attached to a
   // vertical sill. Two symmetric badges can share a primitive. Look at
   // the one closest to the driver, never at the gap between the two.
   function inspectFromCabin(ids){
     if(!helper.settings?.badgeInspect||ids?.length!==1)return;
     const m=meshList.find(x=>x.visible&&x.userData.part.id===ids[0]);
     if(!m)return;
     const {positions,normals}=m.userData.part,box=new T.Box3().setFromObject(m);
     const span=box.getSize(new T.Vector3()),mid=box.getCenter(new T.Vector3());
     const i=span.x>span.z?0:2,side=mid.getComponent(i),half=span.getComponent(i)/2;
     const v=new T.Vector3(),n=new T.Vector3(),avg=new T.Vector3();
     const local=new T.Box3(),world=new T.Box3();
     let separate=half>distance*.035;
     for(let j=0;separate&&j<positions.length;j+=3){
       v.fromArray(positions,j).applyMatrix4(m.matrixWorld);
       if(Math.abs(v.getComponent(i)-side)<half*.4)separate=false;
     }
     for(let j=0;j<positions.length;j+=3){
       v.fromArray(positions,j).applyMatrix4(m.matrixWorld);
       if(separate&&(target.getComponent(i)>side)!==(v.getComponent(i)>side))continue;
       world.expandByPoint(v);local.expandByPoint(v.fromArray(positions,j));
       avg.add(n.fromArray(normals,j));
     }
     if(world.isEmpty())return;
     if(separate)helper.frameBadge(m,local);
     world.getCenter(mid);world.getSize(span);
     if(avg.lengthSq()<1e-8)avg.copy(target).sub(mid);
     else avg.transformDirection(m.matrixWorld);
     if(avg.lengthSq()<1e-8)return;
     avg.normalize();
     az=Math.atan2(avg.x,avg.z);el=T.MathUtils.clamp(Math.asin(avg.y),-1.56,1.56);
     zoom=1.8;
     const aspect=(canvas.clientWidth||650)/(canvas.clientHeight||370);
     const radius=Math.max(distance*.004,span.length()*1.54/Math.min(1,aspect));
     target.copy(mid).addScaledVector(avg,radius);
     // Closed doors can cover both sills. If the sight line crosses a panel
     // before the badge, clip the foreground at the badge's near edge. This
     // affects rendering and picking equally and never changes visibility in
     // the project. Free movement always clears this inspection cutaway.
     const depth=radius*.98-.5*span.dot(new T.Vector3(Math.abs(avg.x),Math.abs(avg.y),Math.abs(avg.z)));
     const probe=new T.Raycaster(target,avg.clone().negate(),0,depth);
     if(depth>0&&probe.intersectObjects(meshList.filter(helper.pickable),false).some(covered))
       cutaway={id:m.userData.part.id,depth};
   }
   function view(which,cabin){
     stopCamera();clearDrag();helper.endDemo();if(helper.dragging)helper.cancel();
     stopTravel();helper.frameBadge(null);cutaway=null;
     if(which==='exitCockpit'&&cockpit&&exterior){
       setCockpit(false);({az,el,zoom,userCamera}=exterior);target.copy(exterior.target);exterior=null;
       draw();return;
     }
     if(!cockpit&&which==='cockpit')exterior={target:target.clone(),az,el,zoom,userCamera};
     else if(which!=='cockpit')exterior=null;
     userCamera=false;
     setCockpit(which==='cockpit'&&!!model);
     zoom=1;target.set(0,0,0);[az,el]=angle(which);
     if(nativeView&&which==='top')az=-Math.PI/2;
     if(cockpit)enterCabin(cabin);
     if(which==='replace'||which==='addon'){
       az=which==='addon'?-1.04:1.01;el=.225;zoom=1.035;target.y=-distance*.009;
     }
     if(which==='focus'){
       const m=meshList.find(m=>m.userData.part.id===sid);if(m){
         const bb=new T.Box3().setFromObject(m);bb.getCenter(target);zoom=Math.min(32,distance/(bb.getSize(new T.Vector3()).length()*1.7+.00001));
       }
     }
     draw();
   }
   function focusParts(ids,which='editor'){
     if(dead||!model)return;
     if(cockpit||which==='cockpit'||which==='exitCockpit'){
       view(which);
       if(which==='cockpit'){inspectFromCabin(ids);draw();return}
       if(which==='exitCockpit'||!ids?.length)return;
     }
     userCamera=false;
     stopCamera();helper.endDemo();if(helper.dragging)helper.cancel();clearDrag();
     const key=which.startsWith('wheel-')&&which.slice(6);
     const wheel=key&&tireView?.box(key);
     const box=wheel||helper.box(ids),to=box.getCenter(new T.Vector3());
     let [a,e]=angle(which),z=1;
     if(wheel){
       const rear=key[1]==='r',left=key[0]==='l';
       a=heading()+(rear?Math.PI:0)+(left!==rear ? .44 : -.44);e=.10;
       to.y+=box.getSize(new T.Vector3()).y*.08;
     }
     if(!box.isEmpty()){
       const inspect=!!helper.settings?.badgeInspect||nativeView&&ids?.length===1&&
         meshList.some(m=>m.userData.part.id===ids[0]&&m.userData.part.badgeNormalUV);
       if(inspect&&ids.length===1){
         const part=meshList.find(m=>m.userData.part.id===ids[0])?.userData.part;
         // Front badges often lie on a sloping bonnet; face the actual
         // surface. A closed 3D emblem has no dominant normal, so use the view.
         const n=new T.Vector3(),v=new T.Vector3(),u=new T.Vector3(),w=new T.Vector3();
         if(part){
           // Alpha clipping adds vertices around the border. Weight by area
           // so this added density cannot tilt the camera toward one corner.
           let total=0;
           for(let i=0;i<part.indices.length;i+=3){
             const x=3*part.indices[i],y=3*part.indices[i+1],z=3*part.indices[i+2];
             v.fromArray(part.positions,x);
             const area=u.fromArray(part.positions,y).sub(v).cross(w.fromArray(part.positions,z).sub(v)).length();
             n.addScaledVector(v.fromArray(part.normals,x),area);
             n.addScaledVector(v.fromArray(part.normals,y),area);
             n.addScaledVector(v.fromArray(part.normals,z),area);
             total+=area;
           }
           if(n.length()>total){
             n.normalize();a=Math.atan2(n.x,n.z);
             e=T.MathUtils.clamp(Math.asin(n.y),-1.48,1.48);
           }
         }
       }
       if(which==='side'&&to.x*Math.sin(a)+to.z*Math.cos(a)< -distance*.03)a+=Math.PI;
       if(helper.settings?.nativeMotion)e=which==='side'?.42:.25;
       if(helper.settings?.doorView){
         // A slight rear angle separates the door's initial outward travel
         // from the camera ray. Leave headroom for a lifting door.
         // A perpendicular camera sees only the edge of a fully opened
         // side door. For that hinge, look from further behind the car.
         a=heading()+helper.settings.doorView*(helper.settings.sideHinge?2.37:1.96);e=.29;
         to.y+=box.getSize(new T.Vector3()).y*.18;
       }
       const size=box.getSize(new T.Vector3());
       // Project the box extents onto the destination camera axes to avoid
       // clipping tall doors or zooming far away from a pair of wheel hubs.
       const aspect=(canvas.clientWidth||650)/(canvas.clientHeight||370);
       const depth=Math.abs(Math.sin(a))*size.x+Math.abs(Math.cos(a))*size.z;
       const span=Math.abs(Math.cos(a))*size.x+Math.abs(Math.sin(a))*size.z;
       const height=Math.cos(e)*size.y+Math.abs(Math.sin(e))*depth;
       const radius=Math.max(height,span/aspect)*(inspect?1.08:.68)/Math.tan(camera.fov*Math.PI/360)+
                    (Math.cos(e)*depth+Math.abs(Math.sin(e))*size.y)/2;
       const padding=wheel?1.35:helper.settings?.sideHinge?1.36:helper.settings?.doorView?1.66:helper.settings?.nativeMotion?1.24:1;
       z=T.MathUtils.clamp(distance*Math.max(1,1.93/aspect)/Math.max(radius*padding,.0001),.35,inspect?80:18);
     }
     const start=performance.now(),from=target.clone(),old={az,el,zoom};
     const da=Math.atan2(Math.sin(a-az),Math.cos(a-az));
     const quick=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
     function tick(now){
       const t=quick||background()?1:T.MathUtils.clamp((now-start)/460,0,1),k=t*t*(3-2*t);
       az=old.az+da*k;el=old.el+(e-old.el)*k;zoom=old.zoom*Math.pow(z/old.zoom,k);
       target.lerpVectors(from,to,k);
       cameraFrame=t<1?requestAnimationFrame(tick):0;
       draw();
     }
     tick(start);
   }
   // Use the same channel-14 projection as the game-file writer. Cache it per
   // mesh until its rest transform changes. This is a seam inspection pattern.
   function paintPreview(m,frame,style){
     const data=m.userData;
     data.livery.value=0;
     if(!frame||!m.visible||!V.compiler?.liveryUV)return;
     const {axes,scale,origin}=frame;
     m.updateMatrix();
     const key=[...axes,...scale,...origin,...m.matrix.elements].join('/');
     const g=m.geometry;
     if(key!==data.paintKey||data.projectionMap!==style?.map){
       const positions=new Float32Array(data.part.positions.length),v=new T.Vector3();
       for(let n=0;n<positions.length;n+=3){
         v.fromArray(data.part.positions,n).applyMatrix4(m.matrix);
         for(let i=0;i<3;i++){
           const a=axes[i];
           positions[n+i]=origin[i]+Math.sign(a)*scale[i]*v.getComponent(Math.abs(a)-1);
         }
       }
       const uv=style?V.compiler.surfaceMap.uv(style.map,positions):V.compiler.liveryUV({positions},true);
       if(g.attributes.vwLiveryBase)g.attributes.vwLiveryBase.array.set(uv);
       else g.setAttribute('vwLiveryBase',new T.BufferAttribute(uv.slice(),2));
       if(g.attributes.vwLivery){
         g.attributes.vwLivery.array.set(uv);g.attributes.vwLivery.needsUpdate=true;
       }else{
         g.setAttribute('vwLivery',new T.BufferAttribute(uv,2));
         const source=data.sourceMaterial;
         source.defines={...source.defines,VW_LIVERY_UV:1};source.needsUpdate=true;
       }
       data.paintKey=key;data.projectionMap=style?.map;data.warpKey=null;
     }
     data.livery.value=style?(style.edit?3:2):1;
   }
   function paintLayer(layer,quick=false,style=helper.settings?.coating){
     if(!style){paintRequest++;paintStyle=null;return}
     const {map,proof}=style,warpKey=JSON.stringify(layer.warps);
     for(const mesh of meshList){
       const data=mesh.userData;
       if(!data.livery.value||warpKey===data.warpKey)continue;
       const {vwLiveryBase:base,vwLivery:out}=mesh.geometry.attributes;
       out.array.set(V.compiler.coating.corrected(base.array,layer.warps));out.needsUpdate=true;
       data.warpKey=warpKey;
     }
     const previous=paintStyle;
     if(previous&&previous.map===map&&previous.proof===proof&&(!previous.quick||quick)&&
       ['x','y','scale','angle','color','pattern','image','fill'].every(k=>previous.layer[k]===layer[k])){
       refresh();return;
     }
     paintStyle={map,layer,proof,quick};
     const ticket=++paintRequest;
     V.compiler.coating.render(layer,proof,quick,map).then(image=>{
       if(ticket!==paintRequest||dead)return;
       if(!ink.value||ink.value.image.width!==image.width){
         ink.value?.dispose();ink.value=texture(image,'base',{wrapS:33071,wrapT:33071},0);
       }else{ink.value.image=image;ink.value.needsUpdate=true}
       refresh();
     }).catch(error=>{
       if(ticket!==paintRequest||dead)return;
       paintStyle=null;ink.value?.dispose();ink.value=null;
       V.ui.toast('无法预览涂装。'+error.message,true);refresh();
     });
   }
   function sync(edits={},selected=null,effect=null,offset=0,badgeArtwork=false){
     helper.cancel();
     lastSync=[edits,selected,effect,offset,badgeArtwork];
     sid=selected;if(!sid)iso=false;
     stripe.value=offset/100;
     const guide=helper.settings;
     let paintFrame=guide?.liveryProjection&&guide.liveryFrame;
     if(guide?.liveryProjection&&!paintFrame&&model&&V.compiler?.fitFrame){
       try{paintFrame=V.compiler.fitFrame(model,edits,{front:guide.front})}catch{/* No usable rest frame yet. */}
     }
     for(const m of meshList){
       const p=m.userData.part,e=edits[p.id]||{},focus=sid===p.id;
       const role=e.role||p.role,light=effect==='车灯'&&focus,badge=effect==='车标'&&role==='车标';
       m.userData.role=role;
       applyBadge(m,e,!nativeView&&role==='车标'&&(helper.settings?.badgeArtwork??badgeArtwork));
       m.userData.calibration.value=effect==='涂装'&&V.model.isPaintable(p,e)?model.bounds[3]-model.bounds[0]:0;
       m.visible=!e.hidden&&(!iso||focus);m.position.fromArray(e.offset||[0,0,0]);
       m.quaternion.identity();
       if(e.tilt?.degrees){
         const {axis,pivot,degrees}=e.tilt;
         const origin=new T.Vector3().fromArray(pivot);
         m.quaternion.setFromAxisAngle(new T.Vector3().setComponent(axis,1),T.MathUtils.degToRad(degrees));
         m.position.add(origin).sub(origin.applyQuaternion(m.quaternion));
       }
       m.material.color.set(m.userData.artwork?0xffffff:e.color||p.color);m.material.wireframe=wire;
       if(!p.compiled&&(e.lensOpacity!==undefined||m.userData.lensOverride)){
         const mat=m.material,override=e.lensOpacity!==undefined;
         // The lens shader uses the selected solid tint. Keep the source
         // map alive for reset, including maps that finish decoding later.
         if(override!==!!m.userData.lensOverride){
           m.userData.lensOverride=override;
           mat.map=override?null:m.userData.originalMap||null;
           mat.metalness=override?0:Math.min(.8,p.metalness??.22);
           mat.roughness=override?.13:Math.max(.12,p.roughness??.42);
           mat.transparent=override||p.alpha<1||p.alphaMode==='BLEND';
           mat.needsUpdate=true;
         }
         mat.opacity=e.lensOpacity??p.alpha;mat.depthWrite=override?false:p.alpha>=.8;
         mat.alphaTest=!override&&p.alphaMode==='MASK'?p.alphaCutoff:0;
       }
       if(!p.compiled&&(e.bodyFinish||m.userData.finishOverride)){
         const finish=V.model.paintFinishes[e.bodyFinish];
         m.material.roughness=finish?.roughness??Math.max(.12,p.roughness??.42);
         m.material.metalness=finish?.metalness??Math.min(.8,p.metalness??.22);
         m.userData.finishOverride=!!finish;
       }
       if(p.name.startsWith('绘制 ')&&!p.compiled)m.material.color.multiplyScalar(.33);
       if(p.compiled){
         const impulse=guide?.impact,weights=impulse?.weights.get(p.id);
         if(weights||m.userData.pressure){
           const geo=m.geometry,pos=geo.attributes.position;
           if(!m.userData.pressure){
             pos.array=p.positions.slice();
             geo.attributes.normal.array=p.normals.slice();
           }
           pos.array.set(p.positions);
           if(weights){
             for(let j=0;j<weights.length;j++)pos.array[3*j+impulse.axis]+=weights[j]*impulse.strength;
             geo.computeVertexNormals();
           }else{
             geo.attributes.normal.array.set(p.normals);geo.attributes.normal.needsUpdate=true;
           }
           m.userData.pressure=!!weights;pos.needsUpdate=true;geo.computeBoundingSphere();
         }
         const color=guide?.damageMap&&p.compiled.colors;
         const mat=m.material;
         if(!!color!==mat.vertexColors){
           if(color)m.geometry.setAttribute('color',new T.BufferAttribute(color,3,true));
           else m.geometry.deleteAttribute('color');
           mat.vertexColors=!!color;
           mat.map=color?null:m.userData.compiledMap||null;
           mat.normalMap=color?null:m.userData.compiledNormals||null;
           mat.needsUpdate=true;
         }
         if(color)mat.color.set(0xffffff);
         else{m.userData.compiledMap=mat.map;m.userData.compiledNormals=mat.normalMap}
       }
       if(!nativeView&&V.cabin?.eligible(p,e)){
         const finish=V.cabin.finishes[V.cabin.finish(p,e)];
         m.material.metalness=e.cabinFinish?finish.metalness:(p.metalness??finish.metalness);
         m.material.roughness=e.cabinFinish?finish.roughness:(p.roughness??finish.roughness);
       }
       m.material.emissive.set(light?0xfff5cc:badge?0xff4603:focus&&!effect&&role!=='车标'?0xff560c:0);
       m.material.emissiveIntensity=light?2.0:badge?.85:.18;
         if(p.cabinScreen&&p.screenGain&&m.material.emissiveMap&&!light&&!badge&&!focus){
           m.material.emissive.set(0xffffff);
           m.material.emissiveIntensity=p.screenGain;
         }
       if(!nativeView&&!p.compiled&&p.cabinPbr&&!light&&!badge&&!focus&&V.cabin?.eligible(p,e)){
         m.material.emissive.fromArray(p.cabinPbr.emissiveFactor);
         m.material.emissiveIntensity=p.cabinPbr.emissiveStrength;
       }
       helper.style(m);
       paintPreview(m,paintFrame&&V.model.isPaintable(p,e)&&paintFrame,guide?.coating);
     }
     if(guide?.coating)paintLayer(guide.coating.layer,false,guide.coating);
     const motion=nativeView&&guide?.nativeMotion;
     if(motion?.radians)helper.pose(motion.ids,motion.pivot,motion.axis,motion.radians);
     refresh();
   }
   function assist(options){
     if(dead)return;
     exhaustPaths(options?.exhaustPaths);
     coating?.cancel();
     if(!options?.coating&&paintStyle){paintStyle=null;paintRequest++;ink.value?.dispose();ink.value=null}
     if(cutaway&&(!options?.badgeInspect||!options.ids?.includes(cutaway.id)))cutaway=null;
     const oldEye=helper.settings?.cabinEye;
     clearDrag();helper.set(options);
     if(!nativeView){
       // Show fitted proportions on the wheel page. Calibration may scale
       // width independently of length, e.g. when changing wheelbase.
       const fit=options?.fitScale;
       group.scale.setScalar(1);
       fit?.axes.forEach((a,i)=>group.scale.setComponent(Math.abs(a)-1,fit.scale[i]/fit.scale[2]));
       group.position.copy(basePosition).multiply(group.scale);
       group.updateMatrixWorld(true);
       tireView?.set(options?.tirePreview);
     }
     clearOccupant?.();
     occupant.position.set(0,0,0);
     clearOccupant=V.cabinUI?.overlay(occupant,group,options?.referenceBody);
     clearPlate?.();
     clearPlate=V.plateUI?.overlay(scene,group,options?.nativePlate);
     if(cockpit&&options?.cabinEye?.some((v,i)=>v!==oldEye?.[i]))enterCabin();
     sync(...lastSync);
     canvas.style.cursor=helper.onBox||options?.liveryGesture?.local?'crosshair':options?.liveryGesture?'grab':'';
     if(cockpit&&!options)view('editor');
     if(!options)stopCamera();
   }
   const ctrl=new AbortController();
   const listen=(type,cb)=>canvas.addEventListener(type,cb,{signal:ctrl.signal,passive:false});
   let alphaProbe;
   function covered(hit){
     const {map,alphaTest,opacity}=hit.object.material;
     if(!map?.image||!hit.uv||!alphaTest)return true;
     // Three's raycaster intersects geometry, including the transparent holes
     // in a cutout. Test the source alpha at the same transformed texture UV.
     if(!alphaProbe){
       const probe=document.createElement('canvas');probe.width=probe.height=1;
       alphaProbe=probe.getContext('2d',{willReadFrequently:true});
     }
     const uv=map.transformUv(hit.uv.clone()),img=map.image;
     const pixel=(v,n)=>T.MathUtils.clamp(Math.floor(v*n),0,n-1);
     alphaProbe.clearRect(0,0,1,1);
     alphaProbe.drawImage(img,pixel(uv.x,img.width),pixel(uv.y,img.height),1,1,0,0,1,1);
     return alphaProbe.getImageData(0,0,1,1).data[3]*opacity/255>=alphaTest;
   }
   function hitTest(e){
     group.updateMatrixWorld();
     const r=canvas.getBoundingClientRect();
     if(!r.width||!r.height)return;
     ray.setFromCamera({x:2*(e.clientX-r.left)/r.width-1,y:1-2*(e.clientY-r.top)/r.height},camera);
     const cosine=ray.ray.direction.dot(camera.getWorldDirection(new T.Vector3()));
     ray.near=camera.near/cosine;ray.far=camera.far/cosine;
     const skipped=helper.settings?.skipFaces;
     return regionLayer?.candidate(ray)||ray.intersectObjects(meshList.filter(m=>(!inspection||inspection.parents.has(m))&&helper.pickable(m)),false).find(hit=>{
       const skip=skipped?.get(hit.object.userData.part.id);
       return skip!==true&&!skip?.[hit.faceIndex]&&covered(hit);
     });
   }
   // Render opaque, unique IDs into an offscreen depth buffer only on release.
   // A box takes the nearest surface at each sampled pixel, not all triangles
   // in a 3D frustum. Subpixel features are easier to select after zooming in.
   function visibleInRect(rect){
     const bounds=canvas.getBoundingClientRect(),w=canvas.width,h=canvas.height;
     const x=Math.floor(rect.left*w/bounds.width),y=Math.floor(rect.top*h/bounds.height);
     const width=Math.ceil(rect.right*w/bounds.width)-x,height=Math.ceil(rect.bottom*h/bounds.height)-y;
     if(width<=0||height<=0)return [];
     const buffer=new T.WebGLRenderTarget(width,height,{minFilter:T.NearestFilter,magFilter:T.NearestFilter});
     const previous=renderer.getRenderTarget(),ids=new Set(),pickScene=new T.Scene();
     const crop=camera.clone();crop.setViewOffset(w,h,x,y,width,height);
     group.updateMatrixWorld(true);
     try{
       for(const [i,m] of meshList.entries()){
         if(!helper.pickable(m))continue;
         const code=i+1,mat=new T.MeshBasicMaterial({side:T.DoubleSide,toneMapped:false});
         mat.color.setRGB((code&255)/255,((code>>>8)&255)/255,((code>>>16)&255)/255);
         if(m.material.map&&m.material.alphaTest){
           mat.alphaTest=m.material.alphaTest;mat.map=m.material.map;mat.opacity=m.material.opacity;
           mat.onBeforeCompile=shader=>{
             shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',
               'outgoingLight=diffuse;\n#include <opaque_fragment>');
           };
         }
         const proxy=new T.Mesh(m.geometry,mat);
         proxy.matrixAutoUpdate=false;proxy.matrix.copy(m.matrixWorld);
         pickScene.add(proxy);
       }
       renderer.setRenderTarget(buffer);renderer.render(pickScene,crop);
       const pixels=new Uint8Array(width*height*4);
       renderer.readRenderTargetPixels(buffer,0,0,width,height,pixels);
       for(let i=0;i<pixels.length;i+=4){
         const code=pixels[i]|(pixels[i+1]<<8)|(pixels[i+2]<<16);
         if(code)ids.add(code-1);
       }
       return meshList.filter((m,i)=>ids.has(i)).map(m=>m.userData.part.id);
     }finally{
       renderer.setRenderTarget(previous);
       for(const m of pickScene.children)m.material.dispose();
       buffer.dispose();
     }
   }
   function outline(e){
     const b=canvas.getBoundingClientRect();
     const limit=(v,end)=>T.MathUtils.clamp(v,0,end);
     const left=limit(Math.min(drag.x,e.clientX)-b.left,b.width);
     const top=limit(Math.min(drag.y,e.clientY)-b.top,b.height);
     const right=limit(Math.max(drag.x,e.clientX)-b.left,b.width);
     const bottom=limit(Math.max(drag.y,e.clientY)-b.top,b.height);
     if(!drag.outline){
       const box=document.createElement('div');box.className='vw-box-select';
       box.style.cssText='pointer-events:none;position:absolute;z-index:5;border:1px solid #0877c5;background:#198fec23;box-shadow:inset 0 0 0 1px #fff8';
       canvas.parentElement.append(box);drag.outline=box;
     }
     Object.assign(drag.outline.style,{left:canvas.offsetLeft+left+'px',top:canvas.offsetTop+top+'px',
       width:right-left+'px',height:bottom-top+'px'});
     return {left,top,right,bottom};
   }
   function clearHover(){
     cancelAnimationFrame(hoverFrame);hoverFrame=0;
     helper.hoverPart(null);helper.settings?.surfaceHover?.(null);
   }
   function clearDrag(){
     clearHover();
     const id=drag.id;drag.id=null;
     drag.outline?.remove();drag.outline=null;drag.box=null;
     if(id!=null&&canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
   }
   function stopTravel(){
     travelKeys.clear();cancelAnimationFrame(travelFrame);travelFrame=0;
   }
   function canTravel(){
     return cockpit&&!dead&&!background()&&canvas.isConnected&&canvas.clientHeight&&
       !document.activeElement?.matches('input,textarea,select,[contenteditable]')&&
       !document.querySelector('dialog[open],#busy:not([hidden])')&&!document.hidden;
   }
   function travel(now){
     if(!canTravel()||!travelKeys.size||helper.dragging||drag.id!=null&&(drag.m||drag.box)){stopTravel();return}
     const axis=(p,n)=>Number(travelKeys.has(p))-Number(travelKeys.has(n));
     const delta=new T.Vector3(axis('d','a'),0,axis('s','w')).applyQuaternion(camera.quaternion);
     delta.y+=axis('e','q');
     target.addScaledVector(delta.normalize(),distance*.000115*Math.min(65,Math.max(now-lastTravel,0)));
     lastTravel=now;userCamera=true;cutaway=null;refresh();
     travelFrame=requestAnimationFrame(travel);
   }
   function abort(){
     clearDrag();stopCamera();stopTravel();helper.cancel(true);
   }
   window.addEventListener('blur',abort,{signal:ctrl.signal});
   window.addEventListener('oasis-foreground',()=>{
     if(!background())return model?refresh():renderer.clear();
     cancelAnimationFrame(frame);frame=0;
     cancelAnimationFrame(hoverFrame);hoverFrame=0;
     stopCamera();stopTravel();helper.endDemo();
   },{signal:ctrl.signal});
   window.addEventListener('keydown',e=>{if(e.key==='Escape')abort()},{signal:ctrl.signal});
   document.addEventListener('visibilitychange',()=>{if(document.hidden)abort()},{signal:ctrl.signal});
   if(onPick){
     window.addEventListener('keydown',e=>{
       const key=e.key.toLowerCase();
       if(e.defaultPrevented||e.metaKey||e.altKey||e.ctrlKey||e.isComposing||
          !/^[wasdqe]$/.test(key)||!canTravel())return;
       e.preventDefault();travelKeys.add(key);
       if(!travelFrame){
         stopCamera();clearHover();lastTravel=performance.now()-24;travel(lastTravel+24);
       }
     },{signal:ctrl.signal});
     window.addEventListener('keyup',e=>{
       if(travelKeys.delete(e.key.toLowerCase())&&!travelKeys.size)stopTravel();
     },{signal:ctrl.signal});
     listen('pointerdown',e=>{
       if(helper.dragging||drag.id!=null)return;
       stopCamera();helper.endDemo();clearHover();
       const pan=e.button!==0||e.shiftKey,box=!pan&&helper.onBox;
       if(!pan&&helper.beginDirect(e))return;
       if(!box&&helper.canMove&&!pan&&helper.begin(e,hitTest(e)?.object.userData.part.id))return;
       canvas.setPointerCapture(e.pointerId);Object.assign(drag,{id:e.pointerId,x:e.clientX,y:e.clientY,a:az,e:el,m:pan,box,t:target.clone(),moved:false});
     });
     listen('pointermove',e=>{
       if(helper.move(e))return;
       if(!background()&&!e.buttons&&e.pointerType!=='touch'&&drag.id==null&&helper.canHover&&!cameraFrame&&!helper.settings?.liveryGesture){
         cancelAnimationFrame(hoverFrame);
         hoverFrame=requestAnimationFrame(()=>{
           hoverFrame=0;
           if(helper.canHover){
               const hit=hitTest(e);
               if(helper.settings?.surfaceHover)helper.settings.surfaceHover(hit);
               else helper.hoverPart(hit?.object||null);
             }
         });
         return;
       }
       if(drag.id!==e.pointerId)return;
       const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
       if(Math.abs(dx)+Math.abs(dy)>3)drag.moved=true;
       if(drag.box){if(drag.moved)outline(e);return}
       if(!drag.moved)return;
       userCamera=true;cutaway=null;
       if(drag.m){
         const v=distance/(canvas.clientHeight*zoom)*(cockpit?.095:.5);
         target.copy(drag.t).add(new T.Vector3(-dx*v,dy*v,0).applyQuaternion(camera.quaternion));
       }else{az=drag.a-dx*.009;el=T.MathUtils.clamp(drag.e+dy*.009,-1.56,1.56)}refresh();
     });
     listen('pointerleave',clearHover);
     listen('pointerup',e=>{
       if(helper.finish(e))return;
       if(e.pointerId!==drag.id)return;
       const box=drag.box,rect=box&&drag.moved&&outline(e);
       clearDrag();
       if(rect){
         if(background())return;
         try{box(visibleInRect(rect))}
         catch(err){if(V.ui?.toast)V.ui.toast(err.message,true);else throw err}
         return;
       }
       if(drag.moved||drag.m||helper.settings?.liveryGesture)return;
       const hit=hitTest(e);
       if(helper.pickPoint){
         if(hit)helper.pickPoint(hit.object.userData.part.id,group.worldToLocal(hit.point).toArray(),hit.faceIndex);
         return;
       }
       onPick(hit?.object.userData.part.id||null,hit?.faceIndex);
     });
     listen('pointercancel',abort);
     listen('lostpointercapture',e=>{if(drag.id===e.pointerId||helper.dragging)abort()});
     listen('wheel',e=>{
       e.preventDefault();if(helper.dragging||drag.box)return;
       stopCamera();helper.endDemo();clearHover();userCamera=true;
       zoom=T.MathUtils.clamp(zoom*Math.exp(-e.deltaY*.001),cockpit?.67:.35,cockpit?3:helper.settings?.badgeInspect?100:36);refresh();
     });
     listen('contextmenu',e=>e.preventDefault());
   }
   const ro=new ResizeObserver(refresh);ro.observe(canvas);
   function dispose(){dead=true;coating?.dispose();ro.disconnect();ctrl.abort();cancelAnimationFrame(frame);clear();env.dispose();grid.dispose();floor.material.map.dispose();floor.geometry.dispose();floor.material.dispose();renderer.dispose();renderer.forceContextLoss()}
   // Textures are scoped to a source mesh. Never tint a shared tyre or badge map in place.
   function paintMaps(overrides){
     if(dead||!model||nativeView)return;
     for(const m of meshList){
       const u=m.userData,p=u.part,image=overrides.get(p.id);
       if((u.paintMap?.image||null)===(image||null))continue;
       u.paintMap?.dispose();
       u.paintMap=image?texture(image,'base',p.textures?.base,0):null;
       assign(u.sourceMaterial,'base',u.paintMap||u.originalMap||null);
     }
     refresh();
   }
   function thumbnail(){
     if(!model||dead)return null;
     // A requested image is part of a capture/export job, even while hidden.
     draw(true);
     const crop=document.createElement('canvas');
     crop.width=480;crop.height=270;
     const ctx=crop.getContext('2d'),s=Math.min(crop.width/canvas.width,crop.height/canvas.height);
     ctx.drawImage(canvas,(crop.width-canvas.width*s)/2,(crop.height-canvas.height*s)/2,canvas.width*s,canvas.height*s);
     return crop.toDataURL('image/png');
   }
   return {doorEdges,lampBenchSource(){return {meshes:meshList,group,env}},get surface(){return regionLayer??=V.regionLayer({camera,group,canvas,refresh,stopCamera,meshes:()=>meshList})},load,view,sync,dispose,thumbnail,whenTextured:()=>texturesReady,paintMaps,assist,tires(options){tireView?.set(options);refresh()},paintLayer,focusParts,lampPoints,pose:helper.pose,demonstrate:helper.demonstrate,
     previewRays(lines){exhaustPaths(lines);refresh()},
     redraw:refresh,previewMarker:helper.previewMarker,previewHinge:helper.previewHinge,
     previewSeatOffset(delta){occupant.position.fromArray(delta).multiply(group.scale);refresh()},
     previewPlate(config){clearPlate?.();clearPlate=V.plateUI?.overlay(scene,group,config);refresh()},
     get userCamera(){return userCamera},get inCabin(){return cockpit},
     get busyEditing(){return !!coating?.active||!!helper.dragging||drag.id!=null},toggle(name){
     if(name==='grid')return grid.visible=!grid.visible;
     if(name==='wire')return wire=!wire;
     if(name==='only')return iso=!!sid&&!iso;
     if(name==='night'){night=!night;renderer.toneMappingExposure=night?.5:1;sun.intensity=night?.32:2.05;return night}
   }};
 }
 V.viewer={create};
})();
