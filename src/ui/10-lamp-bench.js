// An inspection session owns a separate camera, renderer and GPU resources.
// Vehicle coordinates are in metres, X right, Y forward, Z up.
(()=>{
 'use strict';
 const V=globalThis.VW,T=THREE,{esc,icon}=V.ui;
 const compact={'高位刹车灯有部分遮挡，请核对后视角':'Check the partially obstructed centre stop lamp from the rear','高位刹车灯':'Centre stop lamp','高位刹车灯随制动点亮':'Centre stop lamp follows the brakes','发光投影':'Lit area','日行灯':'Daytime','刹车灯':'Brake','尾灯':'Tail','倒车灯':'Reverse','左侧':'Left','右侧':'Right','左转':'Left','右转':'Right'};
 const t=s=>V.i18n.locale==='en'&&Object.hasOwn(compact,s)?compact[s]:V.i18n.text(s);
 const local=(zh,en)=>V.i18n.locale==='en'?en:zh;
 const vec=([x,y,z])=>new T.Vector3(x,z,-y);
 const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
 const colours={day:0xdceaff,low:0xfff2d8,high:0xe5f3ff,tail:0xcd1621,brake:0xff3530,reverse:0xfffcf0,turn:0xff9a14};
 function channel(name){
   if(name.startsWith('indicator_'))return 'turn';
   if(name.startsWith('drlight_'))return 'day';
   if(name.startsWith('headlight_hi_'))return 'high';
   if(name.startsWith('headlight_'))return 'low';
   if(name.startsWith('taillight_'))return 'tail';
   if(name.startsWith('brakelight_'))return 'brake';
   if(name.startsWith('reversinglight_'))return 'reverse';
 }
 // Start from the resolved output controls. An explicitly empty group stays dark.
 function plan(lamps,optics=[]){
   const groups=[],rays=[],available=new Set();
   // A shared DRL owns the front turn action, including on cars without
   // separate mirror or rear indicators. It is the same group in both states.
   const turns=lamps.daytimeIndicators===true?{l:'shared',r:'shared'}:
     V.native3engine.turnModes?.(lamps)??lamps.turnModes??{};
   for(const [name,points] of Object.entries(lamps.points)){
     const kind=channel(name),side=name.split('_').at(-1)[0];
     if(!points?.length||!kind)continue;
     if(kind==='low'||kind==='high')rays.push({...V.ui.adaptiveLights.projector(lamps,name),kind});
     // The engine retains the projection origin even when no luminous face exists.
     if(lamps.sources?.[name]==='estimated')continue;
     groups.push({name,kind,points,side});
     available.add(kind==='turn'?side:kind);
     if(kind==='day'&&turns[side]==='shared')available.add(side);
     if(kind==='tail'&&lamps.sharedBrake)available.add('brake');
     if(kind==='low'&&lamps.sharedHigh)available.add('high');
   }
   // Each independent high beam projects from its own joint. A disabled
   // side must not inherit a ray from a different light on that side.
   function raysFor(beam){
     const kind=beam==='high'&&lamps.sharedHigh?'low':beam;
     if(kind)return rays.filter(ray=>ray.kind===kind);
     return rays.filter(ray=>ray.kind==='low'||!rays.some(r=>r.side===ray.side&&r.kind==='low'));
   }
   function active({kind,side},s){
     const turning=s.turn===side||s.turn==='hazard';
     if(kind==='turn')return s.phase&&turning?'turn':null;
     if(kind==='day'&&turning&&turns[side]==='off')return null;
     if(kind==='day'&&turning&&turns[side]==='shared')return s.phase?'turn':null;
     if(kind==='low'&&lamps.sharedHigh&&s.beam==='high')return 'high';
     if(kind==='low'||kind==='high')return s.beam===kind?kind:null;
     if(kind==='tail'&&lamps.sharedBrake&&s.brake)return 'brake';
     return s[kind]?kind:null;
   }
   const cached=optics.map(({pose,preset})=>({preset,origin:pose.slice(0,3),direction:pose.slice(4,7),up:pose.slice(8,11)}));
   return {groups,available,rays,raysFor,active,turns,cached};
 }
 function hitWall(ray,y){
   const {origin:p,direction:d}=ray,k=(y-p[1])/d[1];
   return [p[0]+d[0]*k,p[2]+d[2]*k];
 }
 function bodyTransform(coords){
   const o=vec(coords.convert([0,0,0]));
   const axis=(...p)=>vec(coords.convert(p)).sub(o);
   return new T.Matrix4().makeBasis(axis(1,0,0),axis(0,1,0),axis(0,0,1)).setPosition(o);
 }
 function geometry(positions,indices){
   const geo=new T.BufferGeometry(),a=new Float32Array(positions.length);
   for(let i=0;i<a.length;i+=3){a[i]=positions[i];a[i+1]=positions[i+2];a[i+2]=-positions[i+1]}
   geo.setAttribute('position',new T.BufferAttribute(a,3));
   if(indices?.length)geo.setIndex(new T.BufferAttribute(indices instanceof Uint16Array?indices:Uint32Array.from(indices),1));
   return geo;
 }
 // A vertex may be shared across chambers. Keep each triangle once, grouping
 // its indices by the fitted chamber so neither normals nor colours bleed.
 function splitCells({positions,indices,cellIds},cells){
   const count=indices?.length||positions.length/3;
   if(!cells?.length||!cellIds?.length||cellIds.length*3!==count)return;
   const buckets=new Map();
   for(let i=0;i<cellIds.length;i++){
     const id=cellIds[i],key=Number.isInteger(id)&&id>=0&&id<cells.length?id:-1;
     if(!buckets.has(key))buckets.set(key,[]);
     const group=buckets.get(key),j=3*i;
     if(indices?.length)group.push(indices[j],indices[j+1],indices[j+2]);
     else group.push(j,j+1,j+2);
   }
   if(buckets.size===1&&buckets.has(-1))return;
   const result=new Uint32Array(count),parts=[];
   let offset=0;
   for(const [id,list] of buckets){
     result.set(list,offset);
     parts.push({id,offset,count:list.length});
     offset+=list.length;
   }
   return {indices:result,parts};
 }
 const gainOf=cell=>Number.isFinite(cell?.gain)&&cell.gain>=0?cell.gain:1;
 function softSpot(){
   const image=document.createElement('canvas');image.width=image.height=128;
   const c=image.getContext('2d'),g=c.createRadialGradient(64,64,0,64,64,64);
   for(const [f,a] of [[0,1],[.16,.72],[.42,.32],[.72,.08],[1,0]])g.addColorStop(f,'rgba(255,255,255,'+a+')');
   c.fillStyle=g;c.fillRect(0,0,128,128);
   return new T.CanvasTexture(image);
 }
 // The chart is a geometric projection, not a measured beam intensity map.
 function plot(canvas,rays,depth,floor,s,cached){
   const w=canvas.clientWidth,h=canvas.clientHeight;
   if(w<=68||h<=14)return;
   const ratio=Math.min(window.devicePixelRatio||1,2);
   canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
   const c=canvas.getContext('2d');c.scale(ratio,ratio);
   const hits=rays.map(r=>({side:r.side,p:hitWall(r,depth+s.range),estimated:r.estimated}));
   const span=Math.max(2.5,...hits.map(({p})=>Math.abs(p[0])+.6));
   const top=Math.max(1.6,...hits.map(({p})=>p[1]-floor+.45)),bottom=Math.min(-.3,...hits.map(({p})=>p[1]-floor-.35));
   const scale=Math.min((w-68)/(2*span),(h-14)/(top-bottom)),x=v=>w/2+v*scale,y=v=>7+(top-v)*scale;
   function line(a,b,d,e,color){
     c.beginPath();c.moveTo(a,b);c.lineTo(d,e);c.strokeStyle=color;c.stroke();
   }
   const step=scale>44?.25:scale>19?.5:1;
   for(let i=0;i*step*scale<w/2;i++)for(const sign of [-1,1]){
     const u=x(sign*i*step);line(u,0,u,h,i?'#ffffff16':'#ffffff55');
   }
   c.font='11px "Segoe UI",sans-serif';c.textBaseline='middle';
   for(let i=Math.ceil(bottom/step);i*step<=top;i++){
     const v=y(i*step);line(0,v,w,v,i?'#ffffff16':'#c6b39288');
     if(i===0||i*step%1===0){c.fillStyle='#cebdac';c.fillText(i*step+' m',6,v)}
   }
   for(const {p,estimated} of hits){
     const a=x(p[0]),b=y(p[1]-floor);
     if(s.beam&&!estimated){
       const r=scale*s.range*(s.beam==='high'?.108:.18);
       c.save();c.translate(a,b);c.scale(1,s.beam==='high'?.72:.4);
       const g=c.createRadialGradient(0,0,0,0,0,r);
       g.addColorStop(0,s.beam==='high'?'#e5f3fff0':'#fff2d8c5');g.addColorStop(.64,'#fce6cc33');g.addColorStop(1,'#fce6cc00');
       c.fillStyle=g;c.fillRect(-r,-r,2*r,2*r);c.restore();
     }
   }
   // Only the low beams have matching headlight rows in the distant cache.
   if(s.cached&&s.beam==='low')for(const ray of cached){
     if(ray.preset!==0x8857e9a0)continue;
     const p=hitWall(ray,depth+s.range);
     c.strokeStyle='#ffba70';c.lineWidth=1.5;
     c.beginPath();c.arc(x(p[0]),y(p[1]-floor),8,0,Math.PI*2);c.stroke();
   }
   for(const {side,p} of hits){
     const a=x(p[0]),b=y(p[1]-floor),left=side==='l';
     const ink=p[1]<floor?'#ff9076':'#7bfbff';
     c.lineWidth=3;
     line(a-6,b,a+6,b,'#12212c');line(a,b-6,a,b+6,'#12212c');
     c.lineWidth=1.2;
     line(a-6,b,a+6,b,ink);line(a,b-6,a,b+6,ink);
     c.fillStyle='#111920d9';c.fillRect(left?a-22:a+8,b-7,14,14);
     c.fillStyle=ink;c.textAlign=left?'right':'left';c.fillText(left?'L':'R',a+(left?-10:10),b);
   }
 }
 // The resolved colour and opacity include the author's edits. Only a
 // generated pane or a purely geometric reference may lack these fields.
 function coverTint(row){
   return /^#[0-9a-f]{6}$/i.test(row?.color)&&Number.isFinite(row.alpha)&&row.alpha>=0&&row.alpha<=1?
     {color:row.color,opacity:row.alpha}:{color:0xb6c8d8,opacity:.22};
 }
 function setupScene({viewer,lamps,coords,bounds,ground,covers=[],emitters=[]},model,canvas,s,clean){
   const src=viewer.lampBenchSource(),scene=new T.Scene(),camera=new T.PerspectiveCamera(29,1,.01,100);
   const inspection=new T.OrthographicCamera(-1,1,1,-1,.01,100);
   const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
   const owned=new Set(),own=o=>(owned.add(o),o),maps=new Map(),body=[],glass=[],layers=[],axes=[];
   clean.push(()=>{
     scene.clear();
     for(const item of owned)item.dispose();
     owned.clear();maps.clear();renderer.dispose();renderer.forceContextLoss();
   });
   renderer.setPixelRatio(Math.min(1.65,window.devicePixelRatio||1));
   const [x0,y0,z0,x1,y1,z1]=bounds,width=x1-x0,length=y1-y0,height=z1-z0;
   const floor=Number.isFinite(ground)?ground:z0,centre=vec([(x0+x1)/2,(y0+y1)/2,(z0+z1)/2]);
   const target=centre.clone(),transform=bodyTransform(coords),stage=new T.Group();
   stage.matrixAutoUpdate=false;stage.matrix.copy(transform);scene.add(stage);
   const texture=map=>{
     if(!maps.has(map))maps.set(map,own(map.clone()));
     return maps.get(map);
   };
   if(src.env)scene.environment=texture(src.env);
   const dome=new T.HemisphereLight(0xe3ebff,0x837466);
   const key=new T.DirectionalLight(0xfff2da),rim=new T.DirectionalLight(0xb9d7ff);
   key.position.set(3,6,-3);rim.position.set(-4,3,4);scene.add(dome,key,rim);
   const bySource=new Map(covers.filter(c=>c.sourceId!=null).map(c=>[c.sourceId,c]));
   const lensData=new Map((lamps.sourceLenses??[]).map(lens=>[lens.id,lens]));
   const sourceIds=new Set([...lensData.keys(),...(lamps.coverReport?.preserved??[])]);
   const split=new Set((lamps.coverReport?.parts??[]).filter(p=>p.split).map(p=>p.id));
   for(const m of src.meshes){
     if(!m.visible)continue;
     const id=m.userData?.part?.id,cover=bySource.get(id);
     if(cover&&!cover.remainingIndices?.length&&!split.has(id))continue;
     const isLens=sourceIds.has(id)&&!cover;
     const g=own(new T.BufferGeometry());
     // Share immutable CPU arrays. The GPU attribute owners belong only to this dialog.
     for(const [k,a] of Object.entries(m.geometry.attributes))
       g.setAttribute(k,new T.BufferAttribute(a.array,a.itemSize,a.normalized));
     const idx=cover?.remainingIndices?.length?cover.remainingIndices:m.geometry.index?.array;
     if(idx)g.setIndex(new T.BufferAttribute(idx instanceof Uint16Array||idx instanceof Uint32Array?idx:Uint32Array.from(idx),1));
     const mat=own(m.material.clone());
     for(const [name,value] of Object.entries(mat))if(value?.isTexture)mat[name]=texture(value);
     if(isLens&&lensData.has(id)){
       const tone=coverTint(lensData.get(id));
       mat.color?.set(tone.color);mat.opacity=tone.opacity;mat.transparent=true;mat.depthWrite=false;
     }
     mat.emissive?.set(0);mat.wireframe=false;
     const mesh=new T.Mesh(g,mat);
     mesh.position.copy(m.position);mesh.quaternion.copy(m.quaternion);mesh.scale.copy(m.scale);
     stage.add(mesh);(isLens?glass:body).push(mesh);
   }
   for(const c of covers){
     if(!c.positions?.length)continue;
     const mat=own(new T.MeshStandardMaterial({...coverTint(lensData.get(c.id)??lensData.get(c.sourceId)),
       roughness:.13,metalness:.16,side:T.DoubleSide,transparent:true,depthWrite:false}));
     const geo=own(geometry(c.positions,c.indices));geo.computeVertexNormals();
     const mesh=new T.Mesh(geo,mat);mesh.renderOrder=3;
     scene.add(mesh);glass.push(mesh);
   }
   const spot=own(softSpot());
   function pool(x,y,w,h,color,opacity){
     const mesh=new T.Mesh(own(new T.PlaneGeometry(w,h)),own(new T.MeshBasicMaterial({
       color,map:spot,opacity,transparent:true,depthWrite:false,toneMapped:false})));
     mesh.rotation.x=-Math.PI/2;mesh.position.set(x,floor-.008,-y);mesh.renderOrder=-3;
     scene.add(mesh);return mesh;
   }
   const shadow=pool(centre.x,-centre.z,width*1.9,length*1.68,0x000000,.95);
   const floorGrid=new T.GridHelper(28,56,0x928779,0x928779);
   own(floorGrid.geometry);own(floorGrid.material);
   floorGrid.material.transparent=true;floorGrid.material.opacity=.09;floorGrid.material.depthWrite=false;
   floorGrid.position.y=floor-.012;floorGrid.renderOrder=-4;scene.add(floorGrid);
   // The base, walls and separate islands may be emitted as several draws
   // under one joint. Keep every draw, but count the control group once.
   const sheets=new Map(),mapped=new Map();
   // Use one fixed exposure for the two views. Highlights above 1 would
   // otherwise be clipped to the same white on standard displays.
   let peak=1;
   const led=V.ui.adaptiveLights.ledPreview(lamps);
   for(const e of emitters){
     const name=e.name??e.lampName;
     if(!sheets.has(name))sheets.set(name,[]);
     sheets.get(name).push(e);
   }
   for(const group of model.groups){
     const {points,name}=group,fills=sheets.get(name)??[lamps.fills?.[name]];
     const pg=own(geometry(points.flat())),dot=own(new T.PointsMaterial({size:4.3,sizeAttenuation:false,
       color:0x72edff,depthWrite:false,transparent:true,toneMapped:false}));
     const markers=new T.Points(pg,dot);markers.renderOrder=7;scene.add(markers);
     const surfaces=[],fit=lamps.match?.groups?.[name]?.layers,cells=fit?.cells,used=new Set();
     for(const fill of fills)if(fill?.positions?.length){
       const split=splitCells(fill,cells);
       const geo=own(geometry(fill.positions,split?.indices??fill.indices));
       if(fill.wall||fill.floor)geo.computeVertexNormals();
       const material=()=>own(fill.wall||fill.floor?new T.MeshStandardMaterial({
         side:T.FrontSide,color:0x303238,roughness:.37,metalness:.25,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
         toneMapped:false}):new T.MeshBasicMaterial({
         side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,toneMapped:false,
         transparent:true,depthWrite:false}));
       const draws=split?split.parts.map(({id,offset,count},i)=>{
         geo.addGroup(offset,count,i);
         const cell=cells[id];
         if(cell){used.add(id);peak=Math.max(peak,gainOf(cell))}
         return {mat:material(),cell};
       }):[{mat:material()}];
       const surface=new T.Mesh(geo,split?draws.map(d=>d.mat):draws[0].mat);
       surface.userData.wall=!!fill.wall;
       surface.userData.steady=!!fill.floor&&V.ui.adaptiveLights.steadyDRL(lamps,name);
       surface.userData.controlled=!!fill.floor&&V.ui.adaptiveLights.switchedDRL(lamps,name);
       scene.add(surface);surfaces.push({surface,draws});
     }
     if(used.size)mapped.set(name,cells);
     const glows=[];
     if(fit?.effects?.includes('halo'))for(const id of used){
       const cell=cells[id];
       if(!Number.isFinite(cell.halo)||cell.center?.length!==3||!cell.center.every(Number.isFinite))continue;
       const sprite=new T.Sprite(own(new T.SpriteMaterial({map:spot,transparent:true,depthWrite:false,
         blending:T.AdditiveBlending,toneMapped:false})));
       const size=cell.size?.length===3&&cell.size.every(Number.isFinite)?Math.max(...cell.size):.08;
       // The per-cell catalogue is authoritative for the point position.
       // Do not add a second glow at the projected road-beam origin.
       const station=lamps.opticalFaces?.[name]?.perCell?points[id]:null;
       sprite.position.copy(vec(station??(cell.focus?.length===3&&cell.focus.every(Number.isFinite)?cell.focus:cell.center)));
       sprite.scale.setScalar(clamp(size*2.5,.06,.65));
       sprite.renderOrder=5;
       scene.add(sprite);glows.push({sprite,cell});
     }
     // Depth-tested halos follow the retained light points, without adding any controls.
     const halo=new T.Points(pg,own(new T.PointsMaterial({map:spot,size:.11,transparent:true,depthWrite:false,
       blending:T.AdditiveBlending,toneMapped:false})));
     halo.renderOrder=5;scene.add(halo);
     layers.push({group,halo,surfaces,markers,glows});
   }
   for(const ray of model.rays){
     const origin=vec(ray.origin),d=vec(ray.direction);
     const marker=new T.Mesh(own(new T.SphereGeometry(.026,12,8)),own(new T.MeshBasicMaterial({
       color:0x7bfbff,transparent:true,depthWrite:false,depthTest:false})));
     marker.position.copy(origin);marker.renderOrder=9;
     const line=new T.Line(own(new T.BufferGeometry().setFromPoints([origin,origin.clone().addScaledVector(d,1.45)])),
       own(new T.LineBasicMaterial({color:0x7bfbff,transparent:true,depthTest:false,depthWrite:false})));
     line.renderOrder=8;scene.add(marker,line);
     const wash=pool(origin.x+d.x*1.7,ray.origin[1]+ray.direction[1]*1.7,1.85,4.8,0xf5ebce,.15);
     wash.rotation.order='YXZ';wash.rotation.y=Math.atan2(-d.x,-d.z);
     axes.push({marker,line,wash,ray});
   }
   const cacheLayer=new T.Group();scene.add(cacheLayer);
   const amber=own(new T.LineBasicMaterial({color:0xffb562,transparent:true,depthTest:false,depthWrite:false}));
   for(const ray of model.cached){
     const o=vec(ray.origin),d=vec(ray.direction),u=vec(ray.up);
     const end=o.clone().addScaledVector(d,1.15),side=new T.Vector3().crossVectors(d,u).multiplyScalar(.035);
     const stem=end.clone().addScaledVector(d,-.08);
     const lines=[o,end,o,o.clone().addScaledVector(u,.1),end,stem.clone().add(side),end,stem.clone().sub(side)];
     const frame=new T.LineSegments(own(new T.BufferGeometry().setFromPoints(lines)),amber);
     frame.renderOrder=10;cacheLayer.add(frame);
   }
   const angles={front:Math.PI,left:-Math.PI/2,right:Math.PI/2,rear:0,orbit:-Math.PI*.76};
   let az,elevation,zoom;
   function pose(which){
     az=angles[which];elevation=which==='orbit'?.20:.075;zoom=which==='orbit'?1.14:1;target.copy(centre);
   }
   function focus(name){
     const group=layers.find(l=>l.group.name===name);
     if(!group||!resizeView())return;
     const box=new T.Box3(),point=new T.Vector3();
     for(const {surface} of group.surfaces){
       const geo=surface.geometry,p=geo.getAttribute('position'),idx=geo.index;
       for(let i=0;i<(idx?.count??p.count);i++)box.expandByPoint(point.fromBufferAttribute(p,idx?idx.getX(i):i));
     }
     if(box.isEmpty())return;
     const size=box.getSize(point),span=Math.max(.14,size.x/camera.aspect,size.y);
     const distance=span/Math.tan(camera.fov*Math.PI/360)+size.z*.5;
     elevation=.03;
     zoom=clamp(camera.position.distanceTo(target)/distance,1,12);
     box.getCenter(target);
   }
   // A normal perspective view can show a sliver of even a perfectly
   // edge-on wall. Use parallel rays for the addressed-surface check.
   const pitch=()=>s.uvWalls&&s.view&&s.view!=='orbit'?0:elevation;
   pose(s.view);
   function orbit(dx,dy,pan){
     elevation=pitch();
     if(pan){
       const half=s.uvWalls?inspection.top:camera.position.distanceTo(target)*Math.tan(camera.fov*Math.PI/360);
       const unit=2*half/Math.max(canvas.clientHeight,1);
       target.addScaledVector(new T.Vector3(1,0,0).applyQuaternion(camera.quaternion),-dx*unit)
         .addScaledVector(new T.Vector3(0,1,0).applyQuaternion(camera.quaternion),dy*unit);
     }else{az-=dx*.008;elevation=clamp(elevation+dy*.006,-.42,1.48)}
   }
   function resizeView(){
     const w=canvas.clientWidth,h=canvas.clientHeight;
     if(!w||!h)return false;
     if(Math.abs(canvas.width-w*renderer.getPixelRatio())>=1||Math.abs(canvas.height-h*renderer.getPixelRatio())>=1)
       renderer.setSize(w,h,false);
     camera.aspect=w/h;camera.updateProjectionMatrix();
     const angle=pitch(),sn=Math.abs(Math.sin(az)),cs=Math.abs(Math.cos(az)),hh=Math.abs(Math.sin(angle));
     const extent=sn*width+cs*length,across=cs*width+sn*length;
     const fit=Math.max(across/camera.aspect,height+hh*extent);
     const distance=(.52*extent+.59*fit/Math.tan(camera.fov*Math.PI/360))/zoom;
     camera.position.set(Math.sin(az)*Math.cos(angle),Math.sin(angle),Math.cos(az)*Math.cos(angle))
       .multiplyScalar(distance).add(target);
     camera.lookAt(target);
     if(s.uvWalls){
       const half=.59*fit/zoom;
       inspection.left=-half*camera.aspect;inspection.right=-inspection.left;
       inspection.top=half;inspection.bottom=-half;
       inspection.position.copy(target).addScaledVector(camera.position.clone().sub(target).normalize(),extent+height+1);
       inspection.quaternion.copy(camera.quaternion);inspection.updateProjectionMatrix();
     }
     return true;
   }
   function draw(){
     if(!resizeView())return;
     const night=s.night,solo=s.solo;
     dome.intensity=night?.21:1.24;key.intensity=night?.32:2.1;rim.intensity=night?.63:1.15;
     for(const m of body){m.visible=!solo;m.material.envMapIntensity=night?.22:1.05}
     for(const m of glass){m.visible=s.covers;m.material.envMapIntensity=night?.58:1.2}
     shadow.visible=!solo;floorGrid.visible=!solo;
     for(const {group,halo,surfaces,markers,glows} of layers){
       const mode=model.active(group,s),lit=!!mode,power=mode==='high'||mode==='brake';
       const colour=colours[mode]??0x171412;
       for(const {surface,draws} of surfaces)for(const {mat,cell} of draws){
         const gain=cell&&lit?(s.weighted?gainOf(cell):1)/peak:1;
         if(mat.emissive){
           // A switched floor and its walls share the same resolved action.
           // Keep the passive floor subdued. Wall inspection masks all floors.
           const {wall,steady,controlled}=surface.userData;
           if(s.uvWalls){
             mat.emissive.set(wall&&lit?0x42f6ff:0);
             mat.emissiveIntensity=1;
           }else{
             if(steady)mat.emissive.setRGB(...led.rgb);
             else mat.emissive.set(lit?colour:0);
             mat.emissiveIntensity=steady?led.power:(wall||controlled ? .78 : .12)*gain;
           }
           continue;
         }
         // Other light sheets can sit in front of the addressed walls.
         // Show their conservative opaque footprint, including unlit ones.
         // Hide body removes this mask for a second, isolated comparison.
         mat.depthWrite=s.uvWalls;
         if(s.uvWalls){
           surface.visible=!solo;mat.color.set(0x31343b);
           mat.opacity=1;surface.renderOrder=1;continue;
         }
         surface.visible=lit||solo;
         mat.color.set(lit?colour:0x7a8791).multiplyScalar(gain);
         mat.opacity=lit?(mode==='tail'?.72:1):.23;
         surface.renderOrder=mode==='turn'?4:lit?2:1;
       }
       markers.visible=s.points;markers.material.opacity=lit?1:.44;
       // A continuous DRL is one luminous surface. The point overlay still
       // exposes the individual controls without simulating separate bulbs.
       const ribbon=lamps.ribbon?.[group.name];
       halo.visible=!glows.length&&!s.uvWalls&&lit&&!lamps.opticalFaces?.[group.name]&&!(surfaces.length&&(ribbon?.emitter==='tube'||group.kind==='day'&&['strip','surface'].includes(ribbon?.mode)));
       halo.material.color.set(colour);
       halo.material.size=power?.16:mode==='tail'?.075:.105;
       halo.material.opacity=(night?.65:.33)*(power?1.5:1)/Math.max(1,Math.sqrt(group.points.length)/2);
       // The halo budget is separate from surface radiance. Overlap control
       // can deliberately leave part of it unused, so never normalise it.
       for(const {sprite,cell} of glows){
         sprite.visible=lit&&!s.uvWalls;
         sprite.material.color.set(colour);
         sprite.material.opacity=(night?.63:.32)*(power?1.45:1)*(s.weighted?clamp(cell.halo,0,1):1/glows.length);
       }
     }
     cacheLayer.visible=s.cached;
     const projected=model.raysFor(s.beam);
     for(const {marker,line,wash,ray} of axes){
       marker.visible=line.visible=s.axes&&projected.includes(ray);
       wash.visible=!s.uvWalls&&!!s.beam&&!solo&&projected.includes(ray)&&!ray.estimated;
       wash.material.opacity=(s.beam==='high'?.29:.14)*(night?1:.4);
     }
     renderer.render(scene,s.uvWalls?inspection:camera);
   }
   const project=point=>vec(point).project(s.uvWalls?inspection:camera);
   return {draw,pose,focus,mapped,project,orbit,zoom:factor=>{zoom=clamp(zoom*factor,.65,12)},floor,glassCount:glass.length};
 }
 const glyphs={
   low:'M12 6C22 3 23 21 12 18Q8 12 12 6ZM7 7 2 10M7 11 2 14M7 15 2 18',
   high:'M12 6C22 3 23 21 12 18Q8 12 12 6ZM7 8H2M7 12H2M7 16H2',
   day:'M5 17h14M7 14a5 5 0 0 1 10 0M12 4v2M4 7l2 2M20 7l-2 2M2 13h2M20 13h2',
   brake:'M12 9v4M12 16v.1M5 5Q-1 12 5 19M19 5Q25 12 19 19M18 12a6 6 0 1 0-12 0 6 6 0 1 0 12 0Z',
   tail:'M7 8a4 4 0 0 1 0 8H4V8h3ZM17 8a4 4 0 0 0 0 8h3V8h-3ZM4 5v-1M20 5v-1M4 19v1M20 19v1',
   reverse:'M9 18V6h4a3.5 3.5 0 0 1 0 7H9m3 0 4 5M4 8v8M20 8v8',
   hazard:'M12 3 2 20h20ZM12 10v3m0 3v.2',
   zoomOut:'M5 12H19'
 };
 function pictogram(name){
   return glyphs[name]?'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+glyphs[name]+'"/></svg>':icon(name,17);
 }
 function markup(){
   const b=(key,label,img='',cls='')=>'<button type="button" class="'+cls+'" data-lb="'+key+'">'+
     (img?pictogram(img):'')+esc(t(label))+'</button>';
   const tag=(key,label,shape)=>'<button type="button" data-lb="'+key+'" aria-label="'+esc(t(label))+'" title="'+esc(t(label))+'">'+pictogram(shape)+'</button>';
   const title=label=>'<h3>'+esc(t(label))+'</h3>';
   return '<header class="lb-top"><div class="lb-heading">'+pictogram('high')+
     '<h2 id="lb-title">'+t('全车试灯')+'</h2><span>'+t('几何示意')+'</span></div>'+
     '<div class="lb-segment">'+b('daylight','白天','sun')+b('night','夜间','moon')+'</div>'+
     b('close','返回编辑','x','lb-close')+'</header>'+
     '<div class="lb-grid"><section class="lb-left"><div class="lb-stage">'+
     '<canvas class="lb-vehicle" tabindex="0" aria-label="'+t('试灯视图，方向键旋转，加减键缩放')+'"></canvas>'+
     '<span class="lb-cell-marker" hidden aria-hidden="true"></span>'+
     '<div class="lb-views lb-segment">'+b('orbit','斜前')+b('front','正面')+b('left','左侧')+b('right','右侧')+b('rear','车尾')+'</div>'+
     '<div class="lb-zoom">'+tag('zoomIn','放大视图','plus')+tag('zoomOut','缩小视图','zoomOut')+tag('reset','重置视角','rotate-ccw')+'</div>'+
     '<div class="lb-overlay"><span class="lb-count" role="status"></span><span>'+t('拖动旋转 · 滚轮缩放 · Shift 拖动平移')+'</span></div></div>'+
     '<div class="lb-wall" hidden><div class="lb-wall-top"><strong>'+t('前灯投影墙')+'</strong><span class="lb-height"></span>'+
     '<div class="lb-segment">'+b('near','5 m')+b('far','10 m')+b('long','25 m')+'</div></div>'+
     '<canvas class="lb-plot" aria-hidden="true"></canvas><small>'+t('从车头量起。十字标出左右光轴落点，数值为离地高度。光斑仅示意方向。')+'</small></div>'+
     '</section><aside class="lb-panel">'+
     '<div class="lb-row">'+title('灯光组合')+b('off','全部熄灭','','lb-clear')+'</div>'+
     '<div class="lb-channels">'+b('day','日行灯','day')+b('tail','尾灯','tail')+
     b('low','近光灯','low')+b('high','远光灯','high')+b('brake','刹车灯','brake')+b('reverse','倒车灯','reverse')+'</div>'+
     '<div class="lb-turn">'+b('l','左转','arrow-left')+b('hazard','双闪','hazard')+b('r','右转','arrow-right')+'</div>'+
     '<div class="lb-row lb-flash">'+b('hold','保持常亮','','lb-switch')+'</div>'+
     '<div class="lb-distribution" hidden><div class="lb-row"><h3>'+local('灯室分配','Cell lighting')+'</h3>'+
     '<div class="lb-segment">'+b('uniform',local('均匀','Uniform'))+b('weighted',local('分层','Layered'))+'</div></div>'+
     '<strong></strong><div class="lb-optics" role="status"></div><div class="lb-allocation"></div><small></small></div>'+
     '<div class="lb-front" hidden><strong></strong><div class="ol-report"></div><small class="lb-drl"></small></div>'+
     '<details class="lb-tubes" hidden><summary>'+t('灯腔路径与深度')+'</summary><p></p></details>'+
     '<p class="lb-summary"></p><hr>'+title('检查图层')+'<div class="lb-layers">'+
     b('uvWalls','只看寻址壁','','lb-switch')+'<div class="lb-uv-note lb-note" hidden>'+t('青色标出已开启灯管的寻址壁。保守估计遮挡时，其他灯面按不透明处理。隐藏车身可移除遮挡。')+'</div>'+
     b('points','显示灯点','','lb-switch')+b('solo','隐藏车身','','lb-switch')+
     b('covers','透明灯罩','','lb-switch')+b('axes','投射位置与方向','','lb-switch')+
     b('cached','远景投射光轴','','lb-switch')+'<small class="lb-cache-note" hidden></small>'+
     b('wall','前灯投影墙','','lb-switch')+'</div><div class="lb-lens"></div>'+
     '<details class="lb-inspect"><summary>'+t('检查灯面遮挡')+'</summary><div aria-live="polite"></div></details>'+
     '<p class="lb-note">'+t('按当前独立新增方案演示。实际亮度、照射范围和开关联动请进游戏确认。替换车沿用原车灯点和开关。')+'</p>'+
     '</aside></div>';
 }
 V.ui.lampBench=options=>{
   const {lamps,bounds,onClose}=options,model=plan(lamps,options.optics),can=k=>model.available.has(k);
   const steady=model.groups.filter(g=>V.ui.adaptiveLights.steadyDRL(lamps,g.name)).length;
   const root=document.createElement('dialog'),focus=document.activeElement,clean=[],ctrl=new AbortController();
   const $=selector=>root.querySelector(selector),button=k=>$('[data-lb="'+k+'"]');
   const listen=(node,event,fn,opts={})=>node.addEventListener(event,fn,{...opts,signal:ctrl.signal});
   root.className='lb-bench';root.setAttribute('aria-labelledby','lb-title');root.innerHTML=markup();
   const canvas=$('.lb-vehicle'),chart=$('.lb-plot'),front=$('.lb-front'),report=$('.ol-report');
   const marker=$('.lb-cell-marker'),block=$('.lb-distribution');
   let frame=0,cycle=0,disposed=false,drag,scene;
   function close(){
     if(disposed)return;
     disposed=true;ctrl.abort();clearInterval(cycle);cancelAnimationFrame(frame);
     try{for(const fn of clean.reverse())fn()}
     finally{
       if(root.open)root.close();
       root.remove();if(focus?.isConnected)focus.focus({preventScroll:true});onClose?.();
     }
   }
   const s={night:true,day:can('day'),beam:can('low')?'low':can('high')?'high':'',tail:can('tail'),brake:false,reverse:false,
     turn:'',hold:!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,phase:true,view:'orbit',
     points:false,covers:true,solo:false,axes:false,cached:false,wall:false,uvWalls:false,range:5,weighted:true,locate:-1};
   function positionMarker(){
     const name=block.dataset.group;
     const position=lamps.opticalFaces?.[name]?.perCell?lamps.points[name]?.[s.locate]:scene.mapped.get(name)?.[s.locate]?.center;
     marker.hidden=true;
     if(!position||block.hidden)return;
     const {x,y,z}=scene.project(position);
     if(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))>1)return;
     marker.hidden=false;
     marker.textContent='#'+(s.locate+1);
     marker.style.left=(x+1)*50+'%';marker.style.top=(1-y)*50+'%';
   }
   function draw(){
     if(disposed||frame||document.hidden)return;
     frame=requestAnimationFrame(()=>{
       frame=0;if(disposed)return;
       try{
         scene.draw();
         positionMarker();
         if(s.wall)plot(chart,model.raysFor(s.beam),bounds[4],scene.floor,s,model.cached);
       }catch(error){close();console.error(error);V.ui.toast(t('试灯画面无法显示，请关闭其他预览后重试。'),true)}
     });
   }
   function highlight(){
     if(front.hidden)return;
     V.ui.adaptiveLights.markFront(report,name=>{
       const kind=channel(name),target=kind==='high'&&lamps.sharedHigh?'headlight_'+name.at(-1):name;
       const group=model.groups.find(g=>g.name===target);
       const mode=group&&model.active(group,s);
       return mode===kind||lamps.daytimeIndicators===true&&kind==='day'&&mode==='turn';
     });
   }
   function blink(){
     clearInterval(cycle);s.phase=true;
     if(!document.hidden&&s.turn&&!s.hold)cycle=setInterval(()=>{s.phase=!s.phase;highlight();draw()},520);
   }
   const directions=['orbit','front','left','right','rear'];
   function pressed(k,v){button(k).setAttribute('aria-pressed',String(!!v))}
   function viewButtons(){for(const k of directions)pressed(k,s.view===k)}
   function distribution(groups){
     const active=groups.filter(g=>scene.mapped.has(g.name));
     block.hidden=s.uvWalls||!active.length;
     if(block.hidden){s.locate=-1;return}
     pressed('uniform',!s.weighted);pressed('weighted',s.weighted);
     const name=(active.find(g=>g.name===options.focusLight)??active[0]).name;
     if(block.dataset.group!==name){
       s.locate=-1;
       block.dataset.group=name;
       $('.lb-distribution strong').textContent=(options.labels?.[name]??name)+local(' · 分层参数',' · Layer settings');
       $('.lb-allocation').innerHTML=V.ui.lampMatch?.allocation(scene.mapped.get(name),true)??'';
     }
     for(const b of block.querySelectorAll('[data-lb-cell]'))b.setAttribute('aria-pressed',String(+b.dataset.lbCell===s.locate));
     const out=V.native3engine.lightChannel?.(lamps,name),station=out?.addresses?.[s.locate];
     const optical=[V.ui.lampMatch?.pointLabel?.(out)];
     for(const q of out?.groups??[])if(q.car){
       const key=s.beam==='high'&&q.high?q.high:q.preset;
       optical.push([V.ui.lampMatch.slotLabel(q.slot),V.vehicles?.get?.(q.car)?.name||q.car,key].join(' · '));
     }
     if(station!==undefined)optical.push('#'+(s.locate+1)+' · UV15 '+station+' / 8192');
     $('.lb-optics').textContent=optical.filter(Boolean).join('\n');
     $('.lb-distribution small').textContent=s.weighted?
       local('点编号定位灯室。份额和光晕仅供相对预览，无法据此推算实际流明。切换对比不会修改设置。','Select a cell number to locate it. Shares and halos are relative previews. Actual lumens cannot be inferred. Comparing views leaves settings unchanged.'):
       local('对比视图统一面亮度、均分光晕。上表为当前分层方案。','Comparison uses uniform radiance and equal halo weights. The table shows the configured values.');
   }
   function sync(){
     root.dataset.light=s.night?'night':'day';
     for(const k of ['day','tail','brake','reverse','night','points','solo','covers','hold','wall','axes','cached','uvWalls'])pressed(k,s[k]);
     $('.lb-cache-note').hidden=!s.cached;
     $('.lb-uv-note').hidden=!s.uvWalls;
     for(const k of ['l','r','hazard'])pressed(k,s.turn===k);
     for(const k of ['low','high'])pressed(k,s.beam===k);
     highlight();
     pressed('daylight',!s.night);pressed('near',s.range===5);pressed('far',s.range===10);pressed('long',s.range===25);
     button('hold').disabled=!s.turn;
     viewButtons();$('.lb-wall').hidden=!s.wall;
     const groups=model.groups.filter(g=>model.active(g,{...s,phase:true}));
     distribution(groups);
     const total=groups.reduce((n,g)=>n+g.points.length,0);
     const cells=V.ui.adaptiveLights.fittedCells(lamps,groups.map(g=>g.name));
     $('.lb-count').textContent=s.uvWalls?t('寻址壁 · 正交投影'):t('已选灯组')+' '+groups.length+' / '+model.groups.length+'　·　'+
       (cells?local('拟合灯室 ','Fitted cells ')+cells+'　·　'+local('控制点 ','Control points '):t('灯点数')+' ')+total;
     if(steady&&!s.uvWalls)$('.lb-count').textContent+='　·　'+t('常亮灯底')+' '+steady;
     $('.lb-height').textContent=model.raysFor(s.beam).map(ray=>{
       const p=hitWall(ray,bounds[4]+s.range),v=p[1]-scene.floor;
       return ray.side.toUpperCase()+' '+v.toFixed(2)+' m'+(v<0?' '+t('低于地面'):'');
     }).join('　');
     if(s.wall&&!s.beam)$('.lb-height').textContent=t('前灯已熄灭')+'　'+$('.lb-height').textContent;
     draw();
   }
   function move(key){
     if(key==='close'){close();return}
     if(key==='off')Object.assign(s,{beam:'',turn:'',tail:false,brake:false,day:false,reverse:false});
     else if(key==='uniform'||key==='weighted')s.weighted=key==='weighted';
     else if(key==='night'||key==='daylight')s.night=key==='night';
     else if(['l','r','hazard'].includes(key))s.turn=s.turn===key?'':key;
     else if(key==='low'||key==='high')s.beam=s.beam===key?'':key;
     else if(['near','far','long'].includes(key))s.range=key==='near'?5:key==='far'?10:25;
     else if(key==='zoomIn'||key==='zoomOut')scene.zoom(key==='zoomIn'?1.25:.8);
     else if(directions.includes(key)||key==='reset'){
       s.view=key==='reset'?'orbit':key;scene.pose(s.view);
     }else s[key]=!s[key];
     if(['l','r','hazard','hold','off'].includes(key))blink();
     sync();
   }
   try{
     document.body.append(root);root.showModal();
     scene=setupScene(options,model,canvas,s,clean);
     const setDisabled=(k,disabled,reason)=>{
       button(k).disabled=disabled;if(disabled)button(k).title=t(reason);
     };
     const ui=V.ui.adaptiveLights;
     for(const k of ['day','tail','low','high','brake','reverse','l','r']){
       const controls=Object.keys(options.labels??{}).filter(n=>channel(n)===k||
         channel(n)==='turn'&&n.split('_').at(-1)[0]===k);
       const states=controls.map(n=>ui.lightState(lamps,n,options.manual));
       const reason=states.length&&states.every(r=>r.disabled)?local('已手动停用。','Disabled manually.'):
         states.some(r=>r.grouped)?local('已识别灯组，请按功能圈选灯面。','Assembly found. Draw an area for this function.'):
           '当前方案没有此灯组，请返回编辑灯位。';
       setDisabled(k,!can(k),reason);
     }
     setDisabled('hazard',!can('l')&&!can('r'),'当前方案没有转向灯。');
     setDisabled('axes',!model.rays.length,'当前方案没有前灯投射器。');
     setDisabled('cached',!model.cached.length,'当前方案没有可验证的远景光轴。');
     $('.lb-cache-note').textContent=model.cached.length+' · '+t('橙色箭头显示全部远景光轴，短线标出上方。近光墙上的橙圈为远景落点。');
     setDisabled('wall',!model.rays.length,'当前方案没有前灯投射器。');
     setDisabled('points',!model.groups.length,'当前方案没有可用灯点。');
     button('uvWalls').hidden=!options.emitters?.some(e=>e.wall&&e.indices?.length);
     setDisabled('covers',!scene.glassCount,'当前方案没有透明灯罩。');
     if(!scene.glassCount)s.covers=false;
     const split=lamps.lampSeparation??options.lampSeparation;
     if(split||lamps.separation||lamps.recognition){
       const value=lamps.style==='dots'?(V.i18n.locale==='en'?'Dot matrix':'点阵灯'):ui.separationModes()[split??'auto'];
       front.hidden=false;
       front.querySelector('strong').textContent=(V.i18n.locale==='en'?'Front lights':'前灯方案')+' · '+value;
       ui.frontReport(report,lamps,options.manual);
       if(can('day'))$('.lb-drl').textContent=(V.i18n.locale==='en'?'DRL material · L / R　':'日行灯材质 · 左 / 右　')+ui.drlMaterials(lamps);
     }
     const notes=[];
     if(steady){
       button('off').textContent=t('关闭受控灯');
       notes.push(t('常亮灯底')+' · '+V.ui.adaptiveLights.ledPreview(lamps).label);
     }
     if(lamps.drlSurface==='led')notes.push(V.ui.adaptiveLights.ledNote(lamps));
     if((lamps.drlSurface==='switched'||lamps.daytimeIndicators===true)&&can('day'))notes.push(V.ui.adaptiveLights.switchedNote(lamps));
     if(options.invalidPaths?.length)notes.push(t('路径已失效，当前预览使用自动路径。生成前请重新选择或重置。'));
     const info=[V.ui.adaptiveLights.tubeInfo(lamps),V.ui.adaptiveLights.tubeInfo(lamps,options.labels??{})].filter(Boolean);
     if(info.length){
       $('.lb-tubes').hidden=false;$('.lb-tubes p').textContent=info.join('\n');
       notes.push(t('灯底和侧壁仅示意几何范围，亮度与灯态以游戏为准'));
     }
     if(lamps.drlSurface!=='switched'&&Object.values(model.turns).includes('off'))notes.push(steady?t('转向时同侧日行灯的受控部分退让'):t('共用灯面转向时模拟同侧日行灯退让'));
     if(lamps.daytimeIndicators!==true&&Object.values(model.turns).includes('shared'))notes.push(t('模拟同侧日行灯参与转向闪烁'));
     if(!can('day'))notes.push(t('未设置独立日行灯'));
     if(model.rays.some(ray=>ray.estimated))notes.push(t('未识别的前灯只显示预估投射位置'));
     const cluster=ui.clusterNote(lamps),bar=ui.barNote(lamps);
     if(lamps.sharedHigh&&!cluster)notes.push(t('远近光共用灯面'));
     if(lamps.headlampFallback)notes.push(t('共用未生效，请检查两侧灯位、停用状态和自定义关节。'));
     if(lamps.centreStop)notes.push(t('高位刹车灯随制动点亮'));
     if(lamps.centreStop?.obstruction>10)notes.push(t('高位刹车灯有部分遮挡，请核对后视角')+' ('+Math.round(lamps.centreStop.obstruction)+'%)');
     if(lamps.sharedBrake){if(!cluster)notes.push(t('刹车时整条尾灯增亮'))}
     else if(lamps.rearLampMode==='combined'&&(can('tail')||can('brake')))notes.push(t('整条增亮未生效，尾灯和刹车灯分开控制'));
     if(lamps.sideIndicators)notes.push(t('侧转向随前转向闪烁'));
     if(!model.groups.length)notes.splice(0,notes.length,t('没有可预览的发光面。请返回编辑并指定实际灯位。'));
     if(cluster)notes.push(cluster);
     if(bar)notes.push(bar);
     const pending=V.ui.fittings?.unplaced?.(lamps,true);
     if(pending?.length)notes.push(local('灯组待分配 · ','Unassigned functions · ')+pending.join(local('、',', ')));
     if(options.geometryOnly)notes.push(t('当前仅预览几何布局，完成分件后请重新检查'));
     $('.lb-summary').textContent=notes.join(' · ');
     const mode=lamps.coverReport?.mode;
     const lens=$('.lb-lens');
     const generated=lamps.coverReport?.generated?.length??0;
     lens.textContent=(lamps.coverReport||ui.lensCounts(lamps).reference?ui.lensSummary(lamps):
       t('原有灯罩')+' '+scene.glassCount)+
       (mode==='assist'?' · '+t('辅助补面')+' '+generated:'')+
       (lamps.sourceLenses?.some(q=>q.glazing!==undefined)?
         local(' · 保留灯罩色透，反射效果为预览估算。',' · Lens tint and opacity are retained. Reflections are approximate.'):'');
     const inspect=$('.lb-inspect'),output=inspect.querySelector('div');
     inspect.hidden=!options.diagnose||!options.emitters?.length;
     const format=value=>Number.isFinite(value)?value.toFixed(1)+'%':'—';
     function lightView(g){
       return g.name.endsWith('m')?(g.side==='l'?'left':'right'):
         (g.kind==='turn'?g.name.endsWith('f'):['low','high','day'].includes(g.kind))?'front':'rear';
     }
     listen(block,'click',e=>{
       const b=e.target.closest('[data-lb-cell]');
       if(!b)return;
       const id=Number(b.dataset.lbCell),name=block.dataset.group;
       s.locate=s.locate===id?-1:id;
       if(s.locate===id){
         s.view=lightView(model.groups.find(g=>g.name===name));
         scene.pose(s.view);scene.focus(name);
       }
       sync();
     });
     function inspectLight(g){
       const kind=g.kind;
       if(!options.emitters?.some(e=>e.wall&&(e.name??e.lampName)===g.name))s.uvWalls=false;
       Object.assign(s,{turn:'',beam:'',brake:false,reverse:false,tail:false,day:false,solo:false,covers:!!scene.glassCount});
       if(kind==='low'||kind==='high')s.beam=kind;
       else if(kind==='turn')s.turn=g.side;
       else s[kind]=true;
       s.view=lightView(g);
       scene.pose(s.view);blink();sync();
     }
     if(options.focusLight){
       const name=options.focusLight,kind=channel(name),side=name.split('_').at(-1)[0];
       if(can(kind==='turn'?side:kind)){
         inspectLight({name,kind,side});
         if(!options.wholeCar)scene.focus(name);
       }else if(options.wholeCar){
         // Stay on the selected end. Showing the default low beams here
         // would suggest the user's missing light was actually working.
         s.view=lightView({name,kind,side});
         scene.pose(s.view);move('off');
         const note=document.createElement('div');
         note.className='lb-match-preview';
         note.textContent=options.labels[name]+local(' 暂时无法试亮。可切换其他灯光，或返回编辑核对灯位。',
           ' is unavailable. Choose another light or return to check its position.');
         $('.lb-panel').prepend(note);
       }
     }else if(options.candidate){
       const {name,label}=options.candidate,kind=channel(name),side=name.split('_').at(-1)[0];
       const note=document.createElement('div');
       note.className='lb-match-preview';
       note.textContent=local('仅预览 · ','Preview only · ')+label;
       $('.lb-panel').prepend(note);
       // Start on the requested action, including a shared high beam,
       // tail/brake or DRL/indicator that has no separate point array.
       if(can(kind==='turn'?side:kind))inspectLight({name,kind,side});
     }
     listen(inspect,'toggle',async()=>{
       if(!inspect.open||output.childNodes.length)return;
       output.textContent=t('正在检查灯面…');
       await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
       if(disposed)return;
       try{
         const metrics=options.diagnose(),labels={brakelight_m1:t('高位刹车灯'),indicator_lm:t('左侧转向灯'),indicator_rm:t('右侧转向灯'),...options.labels};
         const table=document.createElement('table'),header=table.createTHead().insertRow(),body=table.createTBody();
         for(const title of ['灯组','发光投影','罩面覆盖','实体遮挡']){
           const th=document.createElement('th');th.scope='col';th.textContent=t(title);header.append(th);
         }
         let limited=false;
         for(const g of model.groups){
           const m=metrics[g.name];
           if(!m)continue;
           const row=body.insertRow(),b=document.createElement('button');
           row.dataset.lamp=g.name;b.type='button';b.textContent=labels[g.name]??g.name;
           listen(b,'click',()=>inspectLight(g));row.insertCell().append(b);
           row.insertCell().textContent=m.areaMm2>0?(m.areaMm2/100).toFixed(1)+' cm²':'—';
           row.insertCell().textContent=format(m.coverage);
           row.insertCell().textContent=format(m.obstruction);
           limited||=m.limited;
         }
         const note=document.createElement('p');
         note.textContent=t('点灯名试亮。按正前或正后投影估算，覆盖与遮挡可重叠，不代表亮度。横向灯面可能无法测量。');
         output.replaceChildren(note,table);
         if(limited)note.textContent+=' '+t('部分灯组达到采样上限。');
         if(inspect.open)inspect.scrollIntoView({block:'nearest'});
       }catch{output.textContent=t('无法估算遮挡，请切换车身与灯罩图层检查。')}
     });
     listen(root,'cancel',e=>{e.preventDefault();close()});
     listen(root,'close',close);
     listen(root,'click',e=>{
       const b=e.target.closest('[data-lb]');
       if(b&&!b.disabled)move(b.dataset.lb);
     });
     listen(root,'keydown',e=>{
       e.stopPropagation();
       if(e.key==='Escape'){e.preventDefault();close();return}
       if(e.target!==canvas)return;
       const delta={ArrowLeft:[25,0],ArrowRight:[-25,0],ArrowUp:[0,17],ArrowDown:[0,-17]}[e.key];
       if(delta){e.preventDefault();scene.orbit(...delta,e.shiftKey);s.view='';viewButtons();draw()}
       else if(['+','=','-'].includes(e.key)){e.preventDefault();move(e.key==='-'?'zoomOut':'zoomIn')}
     });
     listen(canvas,'pointerdown',e=>{
       if(drag||e.button!==0&&e.button!==2)return;
       canvas.setPointerCapture(e.pointerId);drag={id:e.pointerId,x:e.clientX,y:e.clientY,pan:e.shiftKey||e.button===2};
     });
     listen(canvas,'pointermove',e=>{
       if(!drag||drag.id!==e.pointerId)return;
       scene.orbit(e.clientX-drag.x,e.clientY-drag.y,drag.pan);
       drag.x=e.clientX;drag.y=e.clientY;
       if(s.view){s.view='';viewButtons()}draw();
     });
     for(const ev of ['pointerup','pointercancel','lostpointercapture'])listen(canvas,ev,e=>{if(e.pointerId===drag?.id)drag=null});
     listen(canvas,'contextmenu',e=>e.preventDefault());
     listen(canvas,'wheel',e=>{e.preventDefault();scene.zoom(Math.exp(-clamp(e.deltaY,-300,300)*.0015));draw()},{passive:false});
     listen(canvas,'webglcontextlost',()=>{close();V.ui.toast(t('试灯画面无法显示，请关闭其他预览后重试。'),true)});
     listen(document,'visibilitychange',()=>{blink();highlight();draw()});
     listen(window,'pagehide',close);
     const resize=new ResizeObserver(draw);resize.observe(canvas);resize.observe(chart);clean.push(()=>resize.disconnect());
     button('close').focus({preventScroll:true});sync();
   }catch(error){close();throw error}
   return {close};
 };
})();
