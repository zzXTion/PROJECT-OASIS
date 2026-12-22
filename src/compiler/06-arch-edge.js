// Estimate the outside of the upper wheel opening on the fitted source shell.
// This is a local measurement, not a vehicle-wide maximum or a wheel mesh.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler;
 const keys=['lf','rf','lr','rr'];
 const shell=new Set(['车身','前盖','后盖','车门']);
 const exclude=/mirror|backfac|blackhole|tyre|tire|caliper|rotor|interior|seat|(?:engine|trunk)[ _-]?bay|(?:^|[\W_])rim(?:s|[\W_]|$)|wheel(?![ _-]*(?:arch|flare))|轮胎|轮毂|后视镜|内饰|座椅/i;
 const median=a=>a.sort((x,y)=>x-y)[a.length>>1];
 function opening(tire,side,sourceX){
   const {center,radius:r,halfWidth:h}=tire||{};
   if(center?.length!==3||!center.every(Number.isFinite)||!(r>0&&h>0&&Number.isFinite(r+h)))return;
   const x=side*center[0],step=.05*r;
   return {side,r,step,sourceX,start:center[1]-4*step,top:center[1]+4*step,z:center[2],
     inner:Math.max(0,x-Math.max(.35*r,h)),outer:x+h+.48*r,
     slices:Array.from({length:9},()=>[])};
 }
 // Cut actual indexed triangles by nine planes near the wheel centre.
 // Clipping to the low boundary exposes panels that run down across the
 // whole wheel, even when an edge has no vertices in the search window.
 function scan(part,probe,axis,scale,origin){
   const {side,r,step,start,top,z,outer,slices,sourceX}=probe;
   const [i,j,k]=axis,[sx,sy,sz]=scale,[ox,oy,oz]=origin;
   // If the fender is hidden, avoid using the side of the hood instead.
   // Use the source wheel's calibrated centre here so a later change in
   // track does not move this threshold through a fixed body panel.
   const inner=Number.isFinite(sourceX)?Math.max(probe.inner,side*(ox+sourceX)+.10*r):probe.inner;
   const p=part.positions,t=part.indices,b=part.bounds;
   const min=.48*r,max=1.58*r;
   if(b){
     const low=(a,s,o)=>o+s*b[s>0?a:a+3],high=(a,s,o)=>o+s*b[s>0?a+3:a];
     if(low(j,sy,oy)>top||high(j,sy,oy)<start||low(k,sz,oz)>z+max||high(k,sz,oz)<z+min||
        low(i,sx*side,ox*side)>outer||high(i,sx*side,ox*side)<inner)return;
   }
   for(let q=0;q<t.length;q+=3){
     const a=3*t[q],b=3*t[q+1],c=3*t[q+2];
     const u=oy+p[a+j]*sy,v=oy+p[b+j]*sy,w=oy+p[c+j]*sy;
     const y0=Math.min(u,v,w),y1=Math.max(u,v,w);
     if(y0>top||y1<=start)continue;
     const end=Math.min(8,Math.floor((y1-start)/step));
     for(let n=Math.max(0,Math.ceil((y0-start)/step));n<=end;n++){
       const y=start+n*step;
       let x0,h0;
       for(let e=0;e<3;e++){
         const from=e===0?u:e===1?v:w,to=e===0?v:e===1?w:u;
         if((from>y)===(to>y))continue;
         const l=e===0?a:e===1?b:c,m=e===0?b:e===1?c:a,f=(y-from)/(to-from);
         const x=side*(ox+(p[l+i]*(1-f)+p[m+i]*f)*sx),height=oz-z+(p[l+k]*(1-f)+p[m+k]*f)*sz;
         if(x0===undefined){x0=x;h0=height;continue}
         const row=slices[n];
         if(h0>=min&&h0<=max&&x0>=inner&&x0<=outer)row.push(x0,h0);
         if(height>=min&&height<=max&&x>=inner&&x<=outer)row.push(x,height);
         if((h0<min)!==(height<min)){
           const at=x0+(min-h0)*(x-x0)/(height-h0);
           if(at>=inner&&at<=outer)row.push(at,min);
         }
       }
     }
   }
 }
 function estimate({slices,r,side}){
   const samples=[];
   for(const row of slices){
     let outside=-Infinity,lip=Infinity,edge=-Infinity;
     for(let n=0;n<row.length;n+=2)if(row[n+1]>=.74*r)outside=Math.max(outside,row[n]);
     if(!Number.isFinite(outside))continue;
     // Dismiss an unbroken side wall. A narrow return into the wheel well
     // counts as part of the lip, but a higher shoulder does not.
     for(let n=0;n<row.length;n+=2)if(row[n]>=outside-.09*r)lip=Math.min(lip,row[n+1]);
     if(lip<.74*r)continue;
     for(let n=0;n<row.length;n+=2)if(row[n+1]>=lip&&row[n+1]<=lip+.22*r)edge=Math.max(edge,row[n]);
     if(Number.isFinite(edge))samples.push(edge);
   }
   if(samples.length<6)return null;
   const middle=median(samples);
   // Ignore a narrow protrusion or seam. An isolated triangle or a large
   // variation between neighbouring cuts is not a reliable arch estimate.
   const agree=samples.filter(x=>Math.abs(x-middle)<=.055*r);
   return agree.length<6?null:side*median(agree);
 }
 function measure(model,p,frame,tires){
   const out={lf:null,rf:null,lr:null,rr:null};
   if(!frame?.axes||!frame.scale||!frame.origin||!model?.parts||!tires)return out;
   const axis=frame.axes.map(a=>Math.abs(a)-1),scale=frame.axes.map((a,i)=>Math.sign(a)*frame.scale[i]);
   const body=p?.build?.bodyOffset,edits=p?.edits||{};
   const probes=keys.map(key=>opening(tires[key],key[0]==='l'?-1:1,frame.wheels?.[key]?.[0]*frame.scale[0]));
   if(!probes.some(Boolean))return out;
   for(const part of model.parts){
     const edit=(edits instanceof Map?edits.get(part.id):edits[part.id])||{};
     const role=edit.member?V.members.role(part,edit):edit.role||part.role;
     if(edit.hidden||edit.noPlate||!part.positions||!part.indices||
        !(shell.has(role)||role==='其他'&&/fender|wheel[ _-]?arch|翼子板|轮拱/i.test(part.name))||
        exclude.test(part.name+' '+part.material))continue;
     const origin=axis.map((a,i)=>frame.origin[i]+scale[i]*((body?.[a]||0)+(edit.offset?.[a]||0)));
     for(const probe of probes)if(probe)scan(part,probe,axis,scale,origin);
   }
   probes.forEach((probe,i)=>{if(probe)out[keys[i]]=estimate(probe)});
   return out;
 }
 C.archEdge={measure};
})();
