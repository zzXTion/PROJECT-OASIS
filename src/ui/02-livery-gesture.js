// Pick the same per-vertex paint coordinates that the preview samples. Drag
// offsets are measured in the common vehicle map, even across mesh boundaries.
(() => {
 'use strict';
 const V=globalThis.VW;
 const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
 function at(layer,x,y,options){
   const {minCoord=-1,maxCoord=2}=options;
   return {...layer,x:clamp(x,minCoord,maxCoord),y:clamp(y,minCoord,maxCoord)};
 }
 function around(options,[u,v],step,rotate){
   const {layer,aspect=1,minScale=.05,maxScale=6}=options;
   const scale=rotate?layer.scale:clamp(layer.scale*Math.pow(1.1,step),minScale,maxScale);
   const change=rotate?step*5:0;
   const angle=rotate?((layer.angle+change+540)%360)-180:layer.angle;
   // Use physical map distances for rotation. Keep the point under the
   // pointer still when zooming or rotating a decal away from its centre.
   const a=change*Math.PI/180,c=Math.cos(a),s=Math.sin(a),k=scale/layer.scale;
   const x=(layer.x-u)*aspect,y=layer.y-v;
   return at({...layer,scale,angle},u+(x*c-y*s)*k/aspect,v+(x*s+y*c)*k,options);
 }
 function bind({canvas,hitTest,get,begin}){
   const T=globalThis.THREE,controller=new AbortController();
   const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),p=new T.Vector3(),weights=new T.Vector3();
   function pick(e,options){
     const hit=hitTest(e),m=hit?.object;
     // A formerly painted part may still have a cached UV attribute.
     if(!hit?.face||!m?.visible||!(m.userData.livery?.value>0))return;
     const uv=m.geometry.attributes[options.uvAttribute||'vwLivery'];
     if(!uv)return;
     const f=hit.face;
     m.worldToLocal(p.copy(hit.point));
     m.getVertexPosition(f.a,a);m.getVertexPosition(f.b,b);m.getVertexPosition(f.c,c);
     if(!T.Triangle.getBarycoord(p,a,b,c,weights))return;
     const {x,y,z}=weights;
     const u=x*uv.getX(f.a)+y*uv.getX(f.b)+z*uv.getX(f.c);
     const v=x*uv.getY(f.a)+y*uv.getY(f.b)+z*uv.getY(f.c);
     if(Number.isFinite(u)&&Number.isFinite(v))return [u,v];
   }
   let drag=null,frame=0;
   const listen=(target,name,fn)=>target.addEventListener(name,fn,{signal:controller.signal,capture:true,passive:false});
   const consume=e=>{e.preventDefault();e.stopImmediatePropagation()};
   function release(){
     cancelAnimationFrame(frame);frame=0;
     const {id,cursor}=drag;drag=null;
     canvas.style.cursor=cursor;
     if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
   }
   function restore({options,layer}){
     if(options.local)options.onWarpPreview?.(null,null);
     else options.onPreview?.(layer);
   }
   function cancel(){
     if(!drag)return;
     const d=drag;release();
     if(d.preview)restore(d);
   }
   function report(err){
     if(V.ui?.toast)V.ui.toast(err.message,true);else throw err;
   }
   function finish(d,point){
     const {layer,start,options}=d;
     const dx=point[0]-start[0],dy=point[1]-start[1];
     if(Math.hypot(dx,dy)<1e-7){if(d.preview)restore(d);return}
     const ok=options.local?options.onWarpCommit(start,point):
       options.onCommit(at(layer,layer.x+dx,layer.y+dy,options));
     if(ok===false)restore(d);
   }
   function update(){
     frame=0;
     if(!drag)return;
     const d=drag,{options,layer,start,last}=d;
     try{
       const point=pick(last,options);
       // Gaps, trim and glass are occluders. Preserve the last valid
       // preview until another paint surface comes under the pointer.
       if(!point)return;
       d.preview=true;
       if(options.local)options.onWarpPreview?.(start,point);
       else options.onPreview?.(at(layer,layer.x+point[0]-start[0],layer.y+point[1]-start[1],options));
     }catch(err){cancel();report(err)}
   }
   listen(canvas,'pointerdown',e=>{
     if(drag){consume(e);return}
     if(e.button!==0||e.shiftKey||e.isPrimary===false)return;
     const options=get();
     if(!options||!(options.local?options.onWarpCommit:options.layer&&options.onCommit))return;
     const start=pick(e,options);
     if(!start)return;
     consume(e);begin?.();
     canvas.setPointerCapture(e.pointerId);
     // Only proposed edits are cloned. Restoring the actual starting layer
     // also tells the renderer to return from the draft to full resolution.
     drag={id:e.pointerId,x:e.clientX,y:e.clientY,options,layer:options.layer,start,cursor:canvas.style.cursor};
     canvas.style.cursor='grabbing';
   });
   listen(canvas,'pointermove',e=>{
     if(!drag||drag.id!==e.pointerId)return;
     consume(e);
     if(!drag.last&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<3)return;
     drag.last=e;
     if(!frame)frame=requestAnimationFrame(update);
   });
   listen(canvas,'pointerup',e=>{
     if(!drag||drag.id!==e.pointerId)return;
     consume(e);
     const d=drag;release();
     if(!d.last&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<3){
       if(d.options.onPlace)try{d.options.onPlace(d.start)}catch(err){report(err)}
       return;
     }
     try{
       // Sample the release location synchronously, even if the last move
       // has not rendered yet. Dropping outside the paint cancels the edit.
       const point=pick(e,d.options);
       if(point)finish(d,point);
       else if(d.preview)restore(d);
     }catch(err){restore(d);report(err)}
   });
   listen(canvas,'wheel',e=>{
     if(drag){consume(e);return}
     const o=get();
     if(!o?.layer||o.local||!o.onCommit)return;
     const point=pick(e,o);
     if(!point)return;
     consume(e);
     // Chromium can translate Shift+wheel into horizontal wheel events.
     const delta=e.deltaY||(e.shiftKey?e.deltaX:0);
     if(!delta)return;
     const step=clamp(-delta*(e.deltaMode===1?16:e.deltaMode===2?100:1)/100,-3,3);
     const next=around(o,point,step,e.shiftKey);
     if(next.scale===o.layer.scale&&next.angle===o.layer.angle)return;
     begin?.();
     try{o.onCommit(next)}catch(err){report(err)}
   });
   for(const name of ['pointercancel','lostpointercapture'])listen(canvas,name,e=>{if(e.pointerId===drag?.id)cancel()});
   listen(window,'blur',cancel);
   listen(document,'visibilitychange',()=>{if(document.hidden)cancel()});
   listen(window,'keydown',e=>{
     if(drag&&(e.key==='Escape'||(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z')){
       consume(e);cancel();
     }
   });
   return {cancel,get active(){return !!drag},dispose(){controller.abort();cancel()}};
 }
 V.liveryGesture=bind;
})();
