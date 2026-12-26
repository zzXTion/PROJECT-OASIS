// Guided editor interaction. Part and hinge drags commit through separate callbacks.
// All temporary transforms are relative to the current, already edited GLB.
(() => {
 'use strict';
 const V=globalThis.VW,T=THREE;
 const unique=ids=>Array.from(new Set(ids||[]));
 const reduced=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 const finite=v=>v?.length===3&&v.every(Number.isFinite);
 // Build a 3D line in model coordinates. Projection and pointer displacement
 // both use the same camera and group matrix as the model. Never move a mesh
 // when dragging a hinge. A click delegates to the surface picker instead.
 function axisEditor({config,layer,camera,canvas,group,refresh,stopCamera,locked,afterNudge}){
   const {a,b}=config;
   const ends={},svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
   svg.classList.add('vw-hinge-line');svg.setAttribute('aria-hidden','true');layer.append(svg);
   function line(kind){
     const line=document.createElementNS(svg.namespaceURI,'line');
     line.setAttribute('class',kind);svg.append(line);return line;
   }
   const twin=config.mirror?[line('pair-outline'),line('pair-core')]:[];
   const tips=twin.map(()=>{
     const tip=document.createElementNS(svg.namespaceURI,'circle');
     tip.setAttribute('class','pair-tip');tip.setAttribute('r',4);svg.append(tip);return tip;
   });
   const borders=[line('outline'),line('core')];
   const enabled=config.editable!==false&&!config.active;
   let drag=null;
   function plane(point){
     const world=point.clone().applyMatrix4(group.matrixWorld);
     const z=-world.applyMatrix4(camera.matrixWorldInverse).z;
     const k=2*z*Math.tan(camera.fov*Math.PI/360)/Math.max(1,canvas.clientHeight);
     const q=camera.quaternion.clone();
     return (dx,dy,dz=0)=>new T.Vector3(dx,-dy,dz).applyQuaternion(q).multiplyScalar(k).add(point);
   }
   function release(){
     if(!drag)return;
     const {node,pointer}=drag;drag=null;
     node.classList.remove('moving');
     if(node.hasPointerCapture(pointer))node.releasePointerCapture(pointer);
     refresh();
   }
   function act(key,pt){
     try{
       if(!pt)config.onSelect?.(key);
       else if(config.onChange?.(key,pt.toArray())!==false)ends[key].point=pt;
     }catch(error){
       if(V.ui?.toast)V.ui.toast(error.message,true);else throw error;
     }
     refresh();
   }
   function move(e){
     if(!drag||e.pointerId!==drag.pointer)return;
     const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
     if(!drag.next&&Math.hypot(dx,dy)<3)return;
     drag.next=drag.at(dx,dy);refresh();
   }
   for(const [key,pt] of [['a',a],['b',b]]){
     if(!finite(pt))continue;
     const handle=document.createElement('button'),letter=key.toUpperCase();
     handle.textContent=letter;handle.type='button';handle.dataset.endpoint=key;
     handle.className='vw-axis-point';handle.hidden=true;
     handle.setAttribute('aria-pressed',String(config.active===key));
     handle.title='轴点 '+letter+' · 点选后吸附到表面，拖动调整位置，方向键微调';
     handle.setAttribute('aria-label',handle.title);
     layer.append(handle);
     const end=ends[key]={key,handle,point:new T.Vector3().fromArray(pt),guide:line('leader')};
     handle.addEventListener('pointerdown',e=>{
       if(!enabled||locked()||e.button!==0||drag)return;
       e.preventDefault();stopCamera();
       handle.setPointerCapture(e.pointerId);
       drag={node:handle,key,pointer:e.pointerId,x:e.clientX,y:e.clientY,at:plane(end.point)};
       handle.classList.add('moving');
     });
     handle.addEventListener('pointermove',move);
     handle.addEventListener('pointerup',e=>{
       if(!drag||e.pointerId!==drag.pointer)return;
       move(e);
       const {next}=drag;
       release();act(key,next);
     });
     handle.addEventListener('pointercancel',release);
     handle.addEventListener('lostpointercapture',e=>{if(e.pointerId===drag?.pointer)release()});
     handle.addEventListener('click',e=>{if(e.detail===0&&enabled&&!locked())act(key)});
     handle.addEventListener('keydown',e=>{
       if(!enabled||locked()||drag)return;
       const k=e.shiftKey?8:1,delta={ArrowUp:[0,-k],ArrowDown:[0,k],ArrowLeft:[-k,0],ArrowRight:[k,0],
         PageUp:[0,0,-k],PageDown:[0,0,k]}[e.key];
       if(!delta)return;
       e.preventDefault();stopCamera();act(key,plane(end.point)(...delta));afterNudge(key);
     });
   }
   function segment(node,a,b){
     node.style.display=a&&b?'':'none';
     if(!a||!b)return;
     node.setAttribute('x1',a.x);node.setAttribute('y1',a.y);
     node.setAttribute('x2',b.x);node.setAttribute('y2',b.y);
   }
   function project(w,h,x0,y0){
     const pts={},live={};
     const screen=v=>{
       v.applyMatrix4(group.matrixWorld).project(camera);
       if(Math.abs(v.z)<=1)return {x:x0+(v.x+1)*w/2,y:y0+(1-v.y)*h/2};
     };
     for(const {key,point,handle} of Object.values(ends)){
       const v=key===drag?.key&&drag.next||point;
       if(twin.length)live[key]=v.toArray();
       pts[key]=screen(v.clone());
       handle.disabled=!enabled||locked();
     }
     if(twin.length&&live.a&&live.b){
       const mirrored=config.mirror(live);
       const ends=['a','b'].map(k=>screen(new T.Vector3().fromArray(mirrored[k])));
       for(const node of twin)segment(node,...ends);
       tips.forEach((tip,i)=>{
         const p=ends[i];tip.style.display=p?'':'none';
         if(p){tip.setAttribute('cx',p.x);tip.setAttribute('cy',p.y)}
       });
     }
     for(const node of borders)segment(node,pts.a,pts.b);
     // With a side-on hinge both ends can land on the same pixel. Separate
     // the handles only, keeping the line and the coordinates accurate.
     const close=pts.a&&pts.b&&Math.hypot(pts.a.x-pts.b.x,pts.a.y-pts.b.y)<34;
     for(const {key,handle,guide} of Object.values(ends)){
       const p=pts[key];
       handle.hidden=!p||p.x<x0||p.x>x0+w||p.y<y0||p.y>y0+h;
       const label=p&&close?{x:p.x,y:p.y+(key==='a'?-19:19)}:p;
       segment(guide,!handle.hidden&&close&&p,label);
       if(!label)continue;
       handle.style.left=label.x+'px';handle.style.top=label.y+'px';
     }
   }
   return {project,cancel:release,get dragging(){return !!drag},
     preview(key,p){if(ends[key]&&finite(p)){ends[key].point.fromArray(p);refresh()}}};
 }
 function create({canvas,camera,group,refresh,stopCamera,onPick,hitTest}){
   let options,layer,pins=[],highlight=new Set(),movable=new Set(),drag,demo,poseState,direct;
   let markers=[],markerEvents,hover,projected=[],visibleIds,hotMesh,badgeFrame,hinge,badgeFocus;
   const vec=new T.Vector3();
   function members(ids){
     const set=new Set(ids);
     return group.children.filter(m=>m.visible&&m.userData.part&&set.has(m.userData.part.id));
   }
   function bounds(meshes){
     group.updateMatrixWorld();
     const box=new T.Box3();
     for(const m of meshes)box.expandByObject(m);
     return box;
   }
   function center(meshes){return bounds(meshes).getCenter(new T.Vector3())}
   function snapshot(meshes){
     return meshes.map(m=>({m,origin:m.position.clone(),rot:m.quaternion.clone(),auto:m.matrixAutoUpdate}));
   }
   function restore(items){
     for(const {m,origin,rot,auto} of items){
       m.position.copy(origin);m.quaternion.copy(rot);m.matrixAutoUpdate=auto;m.updateMatrix();
     }
     refresh();
   }
   function endPose(){
     if(!poseState)return;
     restore(poseState.items);poseState=null;
     if(layer)layer.classList.remove('posing');
   }
   function pose(ids,pivot,axis,radians,fit,mate){
     if(drag||hinge?.dragging)return false;
     endDemo();
     if(!radians||!Number.isFinite(radians)||!finite(pivot)||!finite(axis)){endPose();return false}
     if(Math.hypot(...axis)<1e-6){endPose();return false}
     const key=JSON.stringify([ids,mate?.ids]);
     if(!poseState||poseState.key!==key){
       endPose();
       const primary=snapshot(members(ids)),secondary=mate?snapshot(members(mate.ids)):[];
       if(!primary.length)return false;
       poseState={key,primary,secondary,items:primary.concat(secondary)};
       if(layer)layer.classList.add('posing');
     }
     rotateParts(poseState.primary,pivot,axis,radians,fit);
     if(mate)rotateParts(poseState.secondary,mate.pivot,mate.axis,-radians,fit);
     refresh();return true;
   }
   function rotateParts(items,pivot,axis,radians,fit){
     const n=new T.Vector3().fromArray(axis);
     const point=new T.Vector3().fromArray(pivot);
     // A GLB can be fitted with different scales along its three axes.
     // Conjugate the rotation into source space so even an oblique hinge
     // and every point on it agree with the recovered vehicle-space pose.
     if(finite(fit)&&fit.every(x=>x>0)&&Math.max(...fit)-Math.min(...fit)>1e-8){
       const [x,y,z]=fit;
       const spin=new T.Matrix4().makeTranslation(...pivot)
          .multiply(new T.Matrix4().makeScale(1/x,1/y,1/z))
          .multiply(new T.Matrix4().makeRotationAxis(n.multiply(new T.Vector3(x,y,z)).normalize(),radians))
          .multiply(new T.Matrix4().makeScale(x,y,z))
          .multiply(new T.Matrix4().makeTranslation(-point.x,-point.y,-point.z));
       for(const {m,origin,rot} of items){
         m.matrixAutoUpdate=false;m.matrix.compose(origin,rot,m.scale).premultiply(spin);m.matrixWorldNeedsUpdate=true;
       }
       return;
     }
     const q=new T.Quaternion().setFromAxisAngle(n.normalize(),radians);
     for(const {m,origin,rot} of items){
       m.position.copy(origin).sub(point).applyQuaternion(q).add(point);
       m.quaternion.copy(q).multiply(rot);
     }
   }
   // Pixel motion in the camera plane at the selected group's actual depth.
   // Convert the camera-plane motion back to editable source lengths.
   function plane(meshes){
     const p=center(meshes);
     const depth=-p.clone().applyMatrix4(camera.matrixWorldInverse).z;
     const units=2*depth*Math.tan(T.MathUtils.degToRad(camera.fov/2))/Math.max(canvas.clientHeight,1);
     const orientation=camera.quaternion.clone();
     return {p,delta:(x,y)=>new T.Vector3(x,-y,0).multiplyScalar(units).applyQuaternion(orientation).divide(group.scale)};
   }
   function translate(items,delta){
     for(const {m,origin} of items)m.position.copy(origin).add(delta);
     refresh();
   }
   function endDemo(){
     if(!demo)return;
     cancelAnimationFrame(demo.frame);demo.hand.remove();restore(demo.items);demo=null;
   }
   function demonstrate(ids){
     endDemo();endPose();
     if(!layer||drag)return false;
     const meshes=members(ids);if(!meshes.length)return false;
     stopCamera();
     const hand=document.createElement('div');hand.className='vw-drag-demo';hand.setAttribute('aria-hidden','true');
     hand.innerHTML='<svg width="30" height="30" viewBox="0 0 28 28" fill="white" stroke="#172330" stroke-width="1.8" stroke-linejoin="round"><path d="M3 2l21 12-10 2 5 8-4 2-5-9-6 6z"/></svg><span>按住拖动</span>';
     layer.append(hand);
     const begin=performance.now(),items=snapshot(meshes),track=plane(meshes),still=reduced();
     demo={hand,items,meshes};
     function tick(now){
       if(!demo||demo.hand!==hand)return;
       const t=(now-begin)/1950;
       if(t>=1||V.ui?.foreground?.active===false){endDemo();return}
       const k=still?0:Math.sin(Math.PI*T.MathUtils.clamp((t-.12)/.8,0,1))**2;
       translate(items,track.delta(k*(track.p.clone().project(camera).x>0?-40:40),-k*25));
       demo.frame=requestAnimationFrame(tick);
     }
     tick(begin);return true;
   }
   function cancel(keepPose=false){
     direct?.cancel();
     hinge?.cancel();endDemo();if(keepPose!==true)endPose();
     if(!drag)return;
     const last=drag;drag=null;
     last.button?.classList.remove('moving');
     if(last.node.hasPointerCapture(last.pointer))last.node.releasePointerCapture(last.pointer);
     restore(last.items);options?.onCancel?.();
   }
   function begin(e,id,pin){
     if(!options||drag||poseState||e.button!==0||e.shiftKey||(!pin&&!movable.has(id)))return false;
     stopCamera();endDemo();
     pin??=pins.find(p=>p.ids.includes(id));
     const meshes=members(pin?.ids||movable);
     if(!meshes.length)return false;
     e.preventDefault();
     const node=e.currentTarget;
     node.setPointerCapture(e.pointerId);
     drag={node,pointer:e.pointerId,id,button:pin?.button,items:snapshot(meshes),
       ids:meshes.map(m=>m.userData.part.id),track:plane(meshes),x:e.clientX,y:e.clientY};
     drag.button?.classList.add('moving');
     return true;
   }
   function move(e){
     if(direct?.move(e))return true;
     if(!drag||drag.pointer!==e.pointerId)return false;
     const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
     if(!drag.delta&&Math.hypot(dx,dy)<3)return true;
     drag.delta=drag.track.delta(dx,dy);
     translate(drag.items,drag.delta);
     options.onDrag?.(drag.ids,drag.delta.toArray());
     return true;
   }
   function commit(items,ids,delta){
     if(!options?.onDrop||!delta.lengthSq())return restore(items);
     try{
       if(options.onDrop(ids,delta.toArray())===false)restore(items);
     }catch(error){
       restore(items);
       if(V.ui?.toast)V.ui.toast(error.message,true);else throw error;
     }
   }
   function finish(e){
     if(direct?.finish(e))return true;
     if(!drag||drag.pointer!==e.pointerId)return false;
     move(e);
     if(!drag)return true;
     const {items,ids,delta,id,button}=drag;drag=null;
     button?.classList.remove('moving');
     if(delta)commit(items,ids,delta);
     else onPick?.(id);
     return true;
   }
   function nudge(e,pin){
     const k=e.shiftKey?8:1;
     const xy={ArrowUp:[0,-k],ArrowDown:[0,k],ArrowLeft:[-k,0],ArrowRight:[k,0]}[e.key];
     if(!xy||drag||poseState)return;
     e.preventDefault();stopCamera();endDemo();
     const meshes=members(pin.ids);if(!meshes.length)return;
     const items=snapshot(meshes),delta=plane(meshes).delta(...xy);
     translate(items,delta);commit(items,meshes.map(m=>m.userData.part.id),delta);
     // A committed edit can rebuild the guide. Focus the replacement handle
     // after its first projection so further arrow keys still reach it.
     const next=pins.find(p=>p.id===pin.id)?.button;
     if(next?.hidden)requestAnimationFrame(()=>{if(next.isConnected&&document.activeElement===document.body)next.focus({preventScroll:true})});
     else next?.focus({preventScroll:true});
   }
   function tint(m){
     const active=highlight.has(m.userData.part.id);
     if(options?.doorView)return active?(m===hotMesh?4:3):0;
     if(options?.coating?.edit&&options.liveryGesture)return 0;
     // Show the lettering even under the cursor. In the badge step the
     // selection is identified by brackets outside the projected surface.
     if(options?.badgeInspect&&(active||m.userData.role==='车标'))return 0;
     return m===hotMesh?2:active?1:0;
   }
   function style(m){
     const p=m.userData.part,mat=m.material,marked=highlight.has(p.id);
     const isolate=options?.isolate&&highlight.size>0;
     m.visible=m.visible&&(!visibleIds||visibleIds.has(p.id))&&(!isolate||marked);
     const glass=options?.throughGlass&&m.userData.role==='玻璃'||options?.skipFaces?.get(p.id)===true;
     const faded=glass||!!options?.dim&&highlight.size>0&&!marked;
     // The native badge route cuts geometry at the prepared image threshold,
     // including for a source GLB that originally used smooth blending.
     const art=m.userData.artwork,alpha=art?1:p.alpha;
     const transparent=faded||!art&&(alpha<1||p.alphaMode==='BLEND');
     if(mat.transparent!==transparent){mat.transparent=transparent;mat.needsUpdate=true}
     mat.opacity=faded?Math.min(glass?.10:.24,alpha*.42):alpha;
     if(art)mat.alphaTest=(art.threshold??.5)*mat.opacity;
     else if(p.alphaMode==='MASK')mat.alphaTest=p.alphaCutoff*(alpha?mat.opacity/alpha:1);
     mat.depthWrite=!faded&&alpha>=.8;
     m.userData.selection.value=tint(m);
   }
   function hoverPart(mesh){
     if(mesh===hotMesh)return;
     const previous=hotMesh;hotMesh=mesh;
     if(previous)previous.userData.selection.value=tint(previous);
     if(mesh)mesh.userData.selection.value=tint(mesh);
     options?.onHover?.(mesh?.userData.part.id??null);
     refresh();
   }
   function pickable(m){
     const p=m.userData.part;
     return m.visible&&!(options?.throughGlass&&m.userData.role==='玻璃')&&
       p.alpha!==0&&!(p.alphaMode==='MASK'&&p.alpha<p.alphaCutoff);
   }
   // A fixed GLB reference is independent of the movable model. Use passive
   // proximity events on the stage so the target and its caption never block
   // selecting or dragging the geometry underneath, even over a handle.
   function updateHover(){
     const nearest=hover&&projected.find(p=>Math.hypot(p.x-hover.x,p.y-hover.y)<=20);
     for(const m of markers)m.node.classList.toggle('hot',m.node===nearest?.node);
   }
   function addMarkers(items){
     for(const item of items){
       if(markers.length>=16)break;
       if(!finite(item?.point))continue;
       const node=document.createElement('span'),caption=document.createElement('span');
       const label=String(item.label||'参考点');
       const short=label.replace(/^(参考车|原车|参考)\s*[·-]?\s*/,'').replace(/轮心$|中心点$/,'');
       node.hidden=true;node.className='vw-marker';node.setAttribute('aria-label',label);node.setAttribute('role','img');
       if(item.selected)node.classList.add('selected');
       caption.textContent=item.short||Array.from(short||label).slice(0,4).join('');
       caption.dataset.full=label;
       node.append(caption);layer.append(node);
       markers.push({node,item,point:new T.Vector3().fromArray(item.point),
         outward:finite(item.outward)?new T.Vector3().fromArray(item.outward):null});
     }
     if(!markers.length)return;
     markerEvents=new AbortController();
     const opt={signal:markerEvents.signal,passive:true};
     canvas.parentElement.addEventListener('pointermove',e=>{
       const r=canvas.getBoundingClientRect();
       hover=e.buttons?null:{x:e.clientX-r.left,y:e.clientY-r.top};
       updateHover();
     },opt);
     canvas.parentElement.addEventListener('pointerleave',()=>{hover=null;updateHover()},opt);
   }
   function set(next){
     hoverPart(null);
     direct?.cancel(true);direct=null;
     cancel();layer?.remove();layer=null;pins=[];badgeFrame=null;hinge=null;
     markerEvents?.abort();markerEvents=null;markers=[];projected=[];hover=null;
     canvas.classList.toggle('vw-pick-point',typeof next?.pickPoint==='function');
     options=next;highlight=new Set(next?.ids);movable=new Set(next?.movable);
     if(!next?.badgeInspect||!highlight.has(badgeFocus?.mesh?.userData.part.id))badgeFocus=null;
     visibleIds=next?.visibleIds?new Set(next.visibleIds):null;
     if(!options||!canvas.parentElement)return;
     layer=document.createElement('div');layer.className='vw-pins';
     canvas.parentElement.append(layer);
     if(next.directPin)direct=V.sceneDirect({options:next.directPin,layer,canvas,camera,group,refresh,stopCamera,hitTest});
     if(options.badgeInspect&&highlight.size){
       badgeFrame=document.createElement('div');badgeFrame.className='vw-badge-frame';
       badgeFrame.hidden=true;badgeFrame.setAttribute('aria-hidden','true');layer.append(badgeFrame);
     }
     if(next.hinge){
       movable.clear();
       // A saved door axis can coexist with entry and stationary-part marks.
       if(!next.hinge.editable)addMarkers(next.markers||[]);
       hinge=axisEditor({config:next.hinge,layer,canvas,camera,group,refresh,stopCamera,
         locked:()=>!!poseState||!!drag||!!demo,
         afterNudge:key=>requestAnimationFrame(()=>{
           if(document.activeElement===document.body)layer?.querySelector('[data-endpoint="'+key+'"]')?.focus({preventScroll:true});
         })});
       return;
     }
     addMarkers(next.markers||[]);
     for(const h of next.handles||[]){
       const ids=unique(h.ids?.length?h.ids:[h.id]);
       // Visibility still belongs to the preceding group until sync() runs.
       const memberIds=new Set(ids);
       const meshes=group.children.filter(m=>m.userData.part&&memberIds.has(m.userData.part.id));
       if(!meshes.length)continue;
       const button=document.createElement('button'),tag=document.createElement('span');
       const pin={id:h.id??ids[0],ids,button,meshes};
       tag.textContent=h.label||'拖动';button.type='button';button.className='vw-pin';
       button.hidden=true;button.dataset.part=pin.id;
       button.title=tag.textContent+'　拖动调整位置，或用方向键微调';
       button.setAttribute('aria-label',button.title);
       button.append(tag);layer.append(button);pins.push(pin);
       button.addEventListener('pointerdown',e=>begin(e,pin.id,pin));
       button.addEventListener('pointermove',move);
       button.addEventListener('pointerup',finish);
       button.addEventListener('lostpointercapture',e=>{if(drag?.pointer===e.pointerId)cancel()});
       button.addEventListener('pointercancel',cancel);
       button.addEventListener('keydown',e=>nudge(e,pin));
       button.addEventListener('click',e=>{if(e.detail===0)onPick?.(pin.id)});
     }
   }
   function project(){
     if(!layer||layer.hidden)return;
     const w=canvas.clientWidth,h=canvas.clientHeight,x0=canvas.offsetLeft,y0=canvas.offsetTop;
     hinge?.project(w,h,x0,y0);
     direct?.project();
     const locate=(node,point)=>{
       const pt=vec.copy(point).project(camera);
       const x=(1+pt.x)*w/2,y=(1-pt.y)*h/2;
       node.hidden=pt.z>1||pt.z< -1||x<0||y<0||x>w||y>h;
       node.style.left=(x0+x)+'px';node.style.top=(y0+y)+'px';
       return {node,x,y,z:pt.z};
     };
     if(badgeFrame)badgeFrame.hidden=true;
     function inspectBadge(node,shown){
       const box=badgeFocus&&shown.length===1&&badgeFocus.mesh===shown[0]?
         badgeFocus.box.clone().applyMatrix4(shown[0].matrixWorld):bounds(shown);
       const pt=locate(node,box.getCenter(new T.Vector3()));
       if(node.hidden)return pt;
       let left=w,top=h,right=0,bottom=0;
       for(let i=0;i<8;i++){
         vec.set((i&1?box.max:box.min).x,(i&2?box.max:box.min).y,(i&4?box.max:box.min).z).project(camera);
         if(Math.abs(vec.z)>1){node.hidden=true;return pt}
         const x=(1+vec.x)*w/2,y=(1-vec.y)*h/2;
         left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
       }
       const pad=8,below=bottom+84<h||top<84;
       badgeFrame.hidden=false;
       Object.assign(badgeFrame.style,{left:(x0+left-pad)+'px',top:(y0+top-pad)+'px',
         width:(right-left+2*pad)+'px',height:(bottom-top+2*pad)+'px'});
       pt.y=below?bottom+pad+20:top-pad-20;
       if(pt.y>h-15||pt.y<15)node.hidden=true;
       node.style.top=(y0+pt.y)+'px';
       pt.below=below;
       return pt;
     }
     // Side and front views can place opposite handles at the same pixel.
     // Keep the nearer handle; the far one reappears as soon as the car rotates.
     const visible=[];
     const ordered=poseState?[]:pins.flatMap(p=>{
       const shown=p.meshes.filter(m=>m.visible);
       if(!shown.length){p.button.hidden=true;return []}
       return [badgeFrame?inspectBadge(p.button,shown):locate(p.button,center(shown))];
     }).sort((a,b)=>a.z-b.z);
     for(const pt of ordered){
       const {node,x,y}=pt;
       if(node.hidden)continue;
       if(node!==drag?.button&&visible.some(q=>Math.hypot(x-q.x,y-q.y)<29)){
         node.hidden=true;continue;
       }
       const below=pt.below??(y>h*.48&&y<h-92||y<80);
       node.classList.toggle('below',below);
       node.classList.toggle('compact',x<40||x>w-40||
         visible.some(q=>Math.abs(x-q.x)<84&&Math.abs(y-q.y)<58));
       visible.push(pt);
     }
     projected=[];
     const direction=camera.getWorldDirection(new T.Vector3());
     const targets=markers.filter(m=>{
       if(!m.outward||m.outward.dot(direction)<.26)return true;
       m.node.hidden=true;return false;
     }).map(m=>locate(m.node,m.point.clone().applyMatrix4(group.matrixWorld))).sort((a,b)=>
       Number(b.node.classList.contains('selected'))-Number(a.node.classList.contains('selected'))||a.z-b.z);
     for(const pt of targets){
       const {node,x,y}=pt;
       if(node.hidden)continue;
       if(projected.some(q=>Math.hypot(x-q.x,y-q.y)<(options?.closeMarkers?22:31))){node.hidden=true;continue}
       const left=x>100&&(x<w*.5||x>w-100);
       node.classList.toggle('left',left);
       const labelX=x+(left?-34:34);
       node.classList.toggle('compact',y<14||y>h-14||
         visible.some(q=>Math.abs(labelX-q.x)<28&&Math.abs(y-q.y)<50)||
         projected.some(q=>Math.abs(labelX-q.x)<43&&Math.abs(y-q.y)<23));
       projected.push(pt);
     }
     updateHover();
     if(demo)locate(demo.hand,center(demo.meshes));
   }
   return {set,style,project,begin,move,finish,cancel,pose,demonstrate,endDemo,hoverPart,pickable,
     beginDirect:e=>direct?.begin(e),
     previewHinge:(key,p)=>hinge?.preview(key,p),
     previewMarker(id,point){
       const marker=markers.find(m=>m.item.id===id);
       if(!marker||!finite(point))return;
       marker.point.fromArray(point);marker.item.point=point;refresh();
     },
     frameBadge(mesh,box){badgeFocus=mesh?{mesh,box}:null},
     get canHover(){return !!options&&!this.dragging&&!demo},
     get onBox(){return !this.pickPoint&&typeof options?.onBox==='function'?options.onBox:null},
     get settings(){return options},
     get pickPoint(){return typeof options?.pickPoint==='function'?options.pickPoint:null},
     get dragging(){return !!drag||!!hinge?.dragging||!!direct?.dragging},get canMove(){return !!movable.size&&!poseState&&!this.pickPoint},
     box:ids=>bounds(members(ids))};
 }
 V.sceneAssist=create;
})();
