// Optional, read-only inspection. No project, guide selection or source model
// participates. A draw moves only when all its vertices belong to this joint's
// verified subtree. Deformable vertices have cell IDs in stream 17, while
// stream 8 continues to identify the joint that moves the whole draw.
(() => {
 'use strict';
 const V=globalThis.VW;
 const display=([x,y,z])=>[x,z,-y]; // same right-handed frame as 02-preview.js
 // In both viewers +Y is up. The initial lift is (axis × (vertex-pivot)).y.
 // Scaling both vectors for a non-uniform fit multiplies this by a positive
 // factor. Use the farther edge, independent of vertex density and A/B order.
 function openingSign(key,{pivot,axis},parts,front='-Z'){
   if(key!=='frontLid'&&key!=='rearLid')return key==='leftDoor'||key==='leftMirror'?-1:1;
   let low=Infinity,high=-Infinity;
   for(const {positions,indices,faces,offset=[0,0,0]} of parts){
     const x=pivot[0]-offset[0],z=pivot[2]-offset[2];
     const sample=i=>{
       const lift=axis[2]*(positions[i]-x)-axis[0]*(positions[i+2]-z);
       low=Math.min(low,lift);high=Math.max(high,lift);
     };
     if(faces){
       for(const face of faces)for(let i=0;i<3;i++)sample(3*indices[3*face+i]);
     }else if(indices){
       // A shared GLB accessor may also contain vertices of other panels.
       for(let i=0;i<indices.length;i++)sample(3*indices[i]);
     }else for(let i=0;i<positions.length;i+=3)sample(i);
   }
   if(Math.abs(low+high)>1e-5*Math.max(Math.abs(low),Math.abs(high)))return Math.sign(low+high);
   // A vertical hatch or a centred axis has no clear leading edge.
   const nose={'+X':axis[2],'-X':-axis[2],'+Z':-axis[0],'-Z':axis[0]}[front];
   return (Math.sign(nose)||1)*(key==='frontLid'?1:-1);
 }
 V.native.openingSign=openingSign;
 function range(gpu,vb,count,cage){
   const f=vb.fields[8],rigid=vb.fields[17];
   if(![1,2].includes(f?.width)||rigid?.width!==8)return null;
   let min=count,max=-1;
   for(let i=0;i<vb.n;i++){
     const offset=f.offset+f.width*i;
     const idx=f.width===1?gpu.getUint8(offset):gpu.getUint16(offset,true);
     const cell=gpu.getUint16(rigid.offset+8*i,true);
     if(idx>=count||cell>=32768&&cell!==(0x8000|idx))return null;
     if(cell<32768&&cage){
       const group=cage.byBone[idx];
       if(!group||cell<group.first||cell>=group.first+group.cells.length)return null;
     }
     min=Math.min(min,idx);max=Math.max(max,idx);
   }
   return max<0?null:{min,max};
 }
 V.native.hingePreview=function(buffer,{model,report}){
   delete model.hingeAxes;
   const C=V.compiler,H=C?.hinges;
   if(!H?.socket||!C.readRig)return;
   let rig;
   try{rig=C.readRig(buffer)}catch{return} // a geometry-only ZFT remains usable
   const {draws,gpu}=V.native.fragment.layout(buffer);
   let cage;
   if(new DataView(buffer,16).getUint32(160,true)&&C._drawable?.cage){
     try{cage=C._drawable.cage(buffer,rig)}catch{return}
   }
   const bounds=report.draws.map(row=>{
     const part=model.parts[row.partIndex],r=range(gpu,draws[row.index].vb,rig.count,cage);
     return r&&{...r,part};
   });
   const entries=[];
   for(const [key,label] of Object.entries({...H.labels,wingDrive:'尾翼驱动轴'})){
     if(key==='wingDrive'&&!rig.bones.some(b=>b.name==='active_aero'))continue;
     let info;
     try{info=H.socket(rig,key)}catch{continue}
     const {joint,index}=info;
     const linked=bounds.filter(r=>r&&r.min>=joint.index&&r.max<joint.end);
     if(!linked.length)continue;
     const pivot=display(joint.world.slice(12,15));
     const axis=display(joint.world.slice(index*4,index*4+3));
     const norm=Math.hypot(...axis);
     if(!Number.isFinite(norm)||Math.abs(norm-1)>.001)continue;
     // A and B show a segment of the recovered infinite line. The modelling
     // handles can slide along that line without changing the game transform.
     let span=.12;
     for(const {part} of linked){
       for(let i=0;i<3;i++)span=Math.max(span,.5*Math.abs(axis[i])*(part.bounds[3+i]-part.bounds[i]));
     }
     const at=k=>pivot.map((x,i)=>x+axis[i]*k*Math.min(.9,span));
     const sign=openingSign(key,{pivot,axis},linked.map(r=>r.part));
     entries.push({key,label,pivot,axis,sign,a:at(-1),b:at(1),ids:linked.map(r=>r.part.id)});
   }
   if(entries.length){
     model.hingeAxes=entries;
     if(!model.badgeAtlas)report.warnings[0]='转轴与绑定来自当前模型层，材质仅用示意色。预览不模拟碰撞变形或玻璃碎裂。';
   }
 };
})();
