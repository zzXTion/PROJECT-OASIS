// One transient 3D anchor in source-model space. Its projection follows the
// same camera as the mesh. Only a completed gesture commits an editor change.
(()=>{
 'use strict';
 const V=globalThis.VW,T=THREE;
 V.sceneDirect=({options,canvas,layer,group,camera,refresh,stopCamera,hitTest})=>{
   const capture=options.capture===true?true:new Set(options.capture||[]);
   let drag,pin,track,point=options.point;
   function screen(p){
     const v=new T.Vector3().fromArray(p).applyMatrix4(group.matrixWorld).project(camera);
     return [(1+v.x)*canvas.clientWidth/2,(1-v.y)*canvas.clientHeight/2,v.z];
   }
   function project(){
     if(pin&&point){
       const [x,y,z]=screen(point);
       pin.hidden=Math.abs(z)>1||x<0||y<0||x>canvas.clientWidth||y>canvas.clientHeight;
       pin.style.left=canvas.offsetLeft+x+'px';pin.style.top=canvas.offsetTop+y+'px';
     }
     if(track&&drag){
       const [x,y]=screen(drag.origin),[u,v]=screen(drag.next||drag.origin);
       track.style.left=canvas.offsetLeft+x+'px';track.style.top=canvas.offsetTop+y+'px';
       track.style.width=Math.hypot(u-x,v-y)+'px';
       track.style.transform='rotate('+Math.atan2(v-y,u-x)+'rad)';
     }
   }
   const read=e=>{
     const hit=hitTest(e);
     if(hit)return {id:hit.object.userData.part.id,p:group.worldToLocal(hit.point.clone()).toArray()};
   };
   function begin(e){
     if(e.button!==0||drag||options.locked?.())return false;
     const node=e.currentTarget;
     let origin=point;
     if(node===canvas){
       if(!capture.size&&capture!==true)return false;
       const hit=read(e);
       if(!hit||capture!==true&&!capture.has(hit.id))return false;
       origin=hit.p;
     }
     e.preventDefault();stopCamera();
     node.setPointerCapture(e.pointerId);
     const context={origin,project:screen,dx:0,dy:0};
     // Unproject in the source frame at the original depth, respecting the
     // camera aspect ratio and any non-uniform source transform.
     const clip=new T.Vector3().fromArray(origin).applyMatrix4(group.matrixWorld).project(camera);
     drag={node,pointer:e.pointerId,origin,context,initial:point,x:e.clientX,y:e.clientY,clip};
     node.classList.add('oa-dragging');
     if(options.line){
       track=document.createElement('i');track.className='oa-direct-stroke';layer.append(track);project();
     }
     return true;
   }
   function move(e){
     if(!drag||drag.pointer!==e.pointerId)return false;
     const {context,clip}=drag;
     context.dx=e.clientX-drag.x;context.dy=e.clientY-drag.y;
     if(!drag.moved&&Math.hypot(context.dx,context.dy)<3)return true;
     drag.moved=true;
     let next;
     if(options.surface)next=read(e)?.p;
     else{
       const v=clip.clone();
       v.x+=2*context.dx/Math.max(1,canvas.clientWidth);
       v.y-=2*context.dy/Math.max(1,canvas.clientHeight);
       next=group.worldToLocal(v.unproject(camera)).toArray();
     }
     const adjusted=next&&options.onMove?.(next,context);
     if(!drag)return true;
     drag.next=adjusted===false?null:Array.isArray(adjusted)?adjusted:next;
     if(drag.next&&pin)point=drag.next;
     refresh();return true;
   }
   function release(){
     const old=drag;drag=null;
     const {node,pointer}=old;
     track?.remove();track=null;node.classList.remove('oa-dragging');
     if(node.hasPointerCapture(pointer))node.releasePointerCapture(pointer);
     refresh();return old;
   }
   function cancel(silent=false){
     if(!drag)return;
     point=release().initial;
     if(!silent)options.onCancel?.();
   }
   function finish(e){
     if(!drag||e.pointerId!==drag.pointer)return false;
     if(options.locked?.()){cancel();return true}
     move(e);if(!drag)return true;
     const {moved,next,initial,context}=release();
     if(!moved)options.onTap?.(context.origin,context);
     else if(!next){point=initial;options.onCancel?.()}
     else options.onDrop?.(next,context);
     return true;
   }
   if(point){
     pin=document.createElement('button');pin.className='oa-direct-pin';pin.type='button';
     pin.hidden=true;pin.setAttribute('aria-label',options.label);
     const caption=document.createElement('span');caption.textContent=options.label;pin.append(caption);
     layer.append(pin);
     pin.onpointerdown=begin;pin.onpointermove=move;pin.onpointerup=finish;
     pin.onpointercancel=pin.onlostpointercapture=e=>{if(drag?.pointer===e.pointerId)cancel()};
     pin.onclick=e=>{if(!e.detail&&!options.locked?.())options.onTap?.(point,{origin:point,project:screen})};
   }
   return {begin,move,finish,cancel,project,get dragging(){return !!drag}};
 };
})();
