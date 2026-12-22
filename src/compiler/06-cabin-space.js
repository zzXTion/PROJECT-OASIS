// All public coordinates here are native XYZ metres. Neither the reference
// occupant nor the eye is a decoded character animation or camera transform.
(()=>{
 'use strict';
 const V=globalThis.VW,C=V.compiler;
 const height=.70,reserve=.025;
 const nativeFrame={axes:[1,-3,2],scale:[1,1,1],origin:[0,0,0]};
 const zero=[0,0,0],add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]);
 const xyz=(rig,name)=>rig?.bones?.find(b=>b.name===name)?.world.slice(12,15);
 // Five vertical probes across the head. Use real indexed triangles instead
 // of the whole car's AABB, which can include a roll hoop, antenna or wing.
 function probe(model,p,frame,seat){
   const [sx,sy,sz]=seat,offsets=[[0,0],[.062,0],[-.062,0],[0,.065],[0,-.065]];
   const rays=offsets.map(([x,y])=>({x:sx+x,y:sy+y,top:-Infinity,hits:[]}));
   const {axes,scale,origin}=frame;
   const [xi,yi,zi]=axes.map(a=>Math.abs(a)-1);
   const [xs,ys,zs]=axes.map((a,i)=>Math.sign(a)*scale[i]);
   for(const part of model.parts){
     const e=p?.edits?.[part.id];
     if(e?.hidden||e?.noPlate||!part.positions||!part.indices)continue;
     let pos=part.positions;
     if(e?.tilt){pos=pos.slice();V.members.rotate(pos,e.tilt,false)}
     const shift=add(e?.offset||zero,p?.build?.bodyOffset||zero);
     const x0=origin[0]+xs*shift[xi],y0=origin[1]+ys*shift[yi],z0=origin[2]+zs*shift[zi];
     const f=part.indices;
     for(let i=0;i<f.length;i+=3){
       const a=3*f[i],b=3*f[i+1],c=3*f[i+2];
       const x=x0+xs*pos[a+xi],xb=x0+xs*pos[b+xi],xc=x0+xs*pos[c+xi];
       if(Math.max(x,xb,xc)<sx-.063||Math.min(x,xb,xc)>sx+.063)continue;
       const y=y0+ys*pos[a+yi],yb=y0+ys*pos[b+yi],yc=y0+ys*pos[c+yi];
       if(Math.max(y,yb,yc)<sy-.066||Math.min(y,yb,yc)>sy+.066)continue;
       const ux=xb-x,uy=yb-y,vx=xc-x,vy=yc-y,det=ux*vy-uy*vx;
       if(Math.abs(det)<1e-12)continue;
       for(const ray of rays){
         const dx=ray.x-x,dy=ray.y-y;
         const u=(dx*vy-dy*vx)/det,v=(dy*ux-dx*uy)/det;
         if(u<0||v<0||u+v>1)continue;
         const z=z0+zs*((1-u-v)*pos[a+zi]+u*pos[b+zi]+v*pos[c+zi]);
         if(z<sz-.65||z>sz+1.45)continue;
         ray.hits.push(z);ray.top=Math.max(ray.top,z);
       }
     }
   }
   const roofs=[],floors=[];
   for(const ray of rays){
     if(ray.top>sz+.39)roofs.push(Math.min(...ray.hits.filter(z=>z>=ray.top-.065)));
     if(ray.hits.length&&Math.min(...ray.hits)<sz+.10)floors.push(Math.min(...ray.hits));
   }
   // Reject isolated strikes. An open cockpit must never be assigned an
   // arbitrary height by extrapolating the nearest panel.
   const median=a=>a.length<3?null:a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
   return {roof:median(roofs),floor:median(floors),hits:roofs.length};
 }
 function calculate(model,p,rig,frame,animation){
   const stockWheel=xyz(rig,'steeringwheel');
   const settings=p?.build||{};
   let wheel=stockWheel;
   if(settings.steeringPivot)wheel=C.steering.fromSource(frame,settings.steeringPivot);
   else if(settings.hinges?.steering){
     try{wheel=C.hinges.prepare(rig,frame,{steering:settings.hinges.steering})[0].pivot}
     catch{wheel=null}
   }
   function occupant(key){
     const origin=xyz(rig,C.seatAnchors.names[key]);
     if(!origin)return null;
     const delta=settings.seatAnchors?.[key]||animation?.[key]||zero;
     const seat=add(origin,delta);
     const {roof,floor,hits}=probe(model,p,frame,seat);
     const room=roof==null?null:roof-seat[2],margin=room==null?null:room-height;
     const head=add(seat,[0,0,height-.11]),eye=add(head,[0,.082,.008]);
     const grip=stockWheel&&wheel&&key==='driver'?add(stockWheel,delta):null;
     const gripError=grip&&p?Math.hypot(...sub(wheel,grip)):null;
     const clearance=floor==null?null:seat[2]-floor;
     // A recommendation never drives the locator through the detected
     // underside. A warning remains visible when the available cabin is short.
     const drop=margin==null?0:Math.max(0,Math.min(Math.ceil((reserve-margin)*1000)/1000,
       clearance==null?Infinity:clearance-.045,C.seatAnchors.limits[2]+delta[2]));
     return {key,origin,delta,seat,roof,room,margin,clearance,floor,hits,head,eye,grip,gripError,
       drop:Math.floor(drop*1000+1e-8)/1000,supported:!!C.seatAnchors.locator(rig,key)};
   }
   return {driver:occupant('driver'),passenger:occupant('passenger'),stockWheel,wheel,frame,height,reserve};
 }
 function measure(model,p,rig,frame){
   return calculate(model,p,rig,frame||C.fitFrame(model,p.edits,{front:p.build.front,
     rig:p.route==='addon'&&p.donor==='phoenix'?undefined:rig,track:p.build.track}));
 }
 // Linked seats have already moved in the ZFT. Only the optional private
 // animation offset is external to the model and needs adding here.
 C.cabinSpace={measure,finished:(model,rig,build)=>calculate(model,null,rig,nativeFrame,
   build?.seatMode==='animation'?build.seatAnchors:null)};
})();
