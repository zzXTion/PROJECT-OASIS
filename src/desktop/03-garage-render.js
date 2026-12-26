// Card preview from the registered model. Material fallbacks affect only
// this decoded copy. No source project, game scripts or live entity required.
(()=>{
 'use strict';
 const V=globalThis.VW,D=V.desktop,C=V.compiler;
 if(!D.available)return;
 const body=d=>d.effect===0x4aa38282||d.effect===0x476ac73a;
 const isAtlas=r=>body(r.draw)&&r.part.uv&&(r.selector===120||V.cabin?.fromSelector(r.selector));
 async function readAtlas(data,car,alive,layout,rows){
   if(!rows.some(isAtlas))return;
   const B=C.badgeMaterials,T=C.badgeTextures,keys=B.keys(data).slice(-2);
   if(!(keys[0]>T.RESERVED_LAST.toString(16)))return;
   const surfaces=B.surfaces(data,layout,keys);
   const extras=B.previewInteriors(data,layout,keys);
   for(const {draw,part} of rows){
     const hit=extras.get(draw.index);
     if(!hit)continue;
     part.cabinFinish=hit.finish;part.role='内饰';
     if(hit.pane)Object.assign(part,{cabinPane:true,color:hit.color,alpha:hit.opacity});
     if(hit.stock)part.cabinStock=true;
     if(hit.screen)part.cabinScreen=true;
   }
   const source=car.compatible?await D.packageAtlas(car,alive):await D.independentAtlas(car,alive);
   if(!alive()||!source)return;
   const bytes=new Uint8Array(source),info=T.inspect(bytes);
   if(info.kind!=='color'||info.key.toString(16)!==keys[0])return;
   const {rgba}=T.decode(bytes);
   const color=new ImageData(new Uint8ClampedArray(rgba.buffer,rgba.byteOffset,rgba.length),T.SIZE,T.SIZE);
   // The studio uses a two-map material. One neutral normal texel lets the
   // model's actual vertex normals light the card without fetching 16 MB more.
   const normal=new ImageData(new Uint8ClampedArray([128,128,255,255]),1,1);
   for(const r of rows)if(r.part.uv&&(r.part.cabinScreen||isAtlas(r)&&surfaces.has(r.draw.index))){
     r.part.badgeNormalUV=r.part.uv;
     if(surfaces?.get(r.draw.index))r.part.cabinFinish=surfaces.get(r.draw.index);
   }
   return {color,normal,keys};
 }
 function finish({part:p,draw,selector,bone},paint,stockModel,neutral,details){
   const glass=draw.effect===0xfa9cc069,lens=draw.effect===0x389206d1;
   const lamp=!p.cabinFinish&&(draw.effect===0x03b27476||draw.effect===0x29648098||draw.effect===0x5a693bbe||draw.effect===0x476ac73a&&selector===11);
   const wheel=/^wheel_[lr][fr]$/.test(bone);
   const main=body(draw)&&!wheel&&(selector===0||
     stockModel&&(draw.shader===0&&![7,9,11,31].includes(selector)||selector===2&&/^bumper_[fr]$/.test(bone))||
     neutral&&selector===255&&/^(chassis|door_|bumper_|wing_|bonnet|boot)/.test(bone));
   p.compiled={bone,index:draw.index,glass,light:lamp,isPaint:main};
   function surface(color,metalness,roughness,alpha=1){
     Object.assign(p,{color,metalness,roughness,alpha,alphaMode:alpha<1?'BLEND':'OPAQUE'});
   }
   if(p.cabinPane)return surface(p.color,0,.12,p.alpha);
   if(p.cabinFinish){
     const {metalness,roughness}=V.cabin.finishes[p.cabinFinish];
     return surface(p.badgeNormalUV?'#ffffff':'#414950',metalness,roughness);
   }
   if(p.badgeNormalUV)return surface('#ffffff',wheel?.55:.19,wheel?.32:.45);
   if(glass)return surface('#4b7387',.48,.13,.36);
   if(lens){
     const tint=details.lenses.get(draw.shader);
     return tint?surface(tint.color,.1,.14,tint.opacity):surface('#e7f6ff',.24,.12,.17);
   }
   if(lamp){
     const rear=/tail|brake/.test(bone)||!bone&&p.bounds[2]>0;
     return surface(/indicator/.test(bone)?'#ee8820':rear?'#b20c19':'#d9f1ff',.18,.18);
   }
   if(wheel)return surface('#646b76',.76,.27);
   // Without a saved palette, tint only the body material. Do not apply
   // paint to the glass, rubber, metal trim or the atlas lettering.
   if(main){
     const preset=V.model.paintFinishes?.[details.bodyFinish];
     return surface(paint,preset?.metalness??.52,preset?.roughness??.21);
   }
   if(/^plate_[fr]$/.test(bone))return surface('#d8d6c9',.18,.45);
   if(selector===2||selector===9)return surface('#8f99a1',.77,.25);
   return surface('#232832',.26,.44);
 }
 // Some older meshes batch all four corners in one draw. Split that draw
 // only for display, using the bound lamp joint of each indexed face.
 function lampParts(row,rig,gpu){
   const {part,draw}=row,joint=draw.vb.fields[8];
   if(!rig||part.cabinScreen||![0x03b27476,0x29648098,0x5a693bbe].includes(draw.effect)||![1,2].includes(joint?.width))return [row];
   const labels=new Uint8Array(part.indices.length/3),kinds=[];
   for(let i=0;i<labels.length;i++){
     const at=joint.offset+joint.width*part.indices[3*i];
     const bone=rig.bones[joint.width===2?gpu.getUint16(at,true):gpu.getUint8(at)]?.name;
     const kind=/indicator/.test(bone)?'indicator':/tail|brake/.test(bone)?'tail':'head';
     let index=kinds.indexOf(kind);
     if(index<0)index=kinds.push(kind)-1;
     labels[i]=index;
   }
   if(kinds.length<2)return [row];
   return V.model.partitionFaces(part,labels,kinds.length).map((p,i)=>({...row,part:p,bone:kinds[i]}));
 }
 // Independent builds can stream only the rubber. Keep the real spokes
 // and add a revolved sidewall only when the four meshes stop at the bead.
 function rubber(model,t,key,bead){
   const T=globalThis.THREE,profile=C.trackFit.profile;
   const side=profile.map(([r,w])=>[bead+(r-.70)*(1-bead)/.30,w]);
   const section=[...side,...side.slice(0,-1).reverse().map(([r,w])=>[r,-w]),side[0]];
   const g=new T.LatheGeometry(section.map(([r,w])=>new T.Vector2(r*t.radius,w*t.halfWidth)),48);
   const [x,y,z]=t.center,[a,b,c]=t.axis;
   g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),new T.Vector3(a,c,-b)));
   g.translate(x,z,-y);g.computeBoundingBox();
   model.parts.push({id:'tread-'+key,name:'Tyre '+key,positions:g.attributes.position.array,
     normals:g.attributes.normal.array,indices:g.index.array,color:'#171a1e',metalness:.02,roughness:.79,
     alpha:1,alphaMode:'OPAQUE',bounds:[...g.boundingBox.min.toArray(),...g.boundingBox.max.toArray()]});
   g.dispose();
 }
 // Standalone game mounts turn the two right wheels by half a revolution.
 // A saved ZFT has no rightMount flag. Compare the distribution of indexed
 // points across the hub to the opposite wheel, so an older source-oriented
 // export is never turned back inward just because it is on the right.
 function orientRims(rig,env,rows,gpu){
   const turns=V.native3engine.previewTurns({bones:rig.bones,wheels:env,rightMount:'game'});
   const section=key=>rows.filter(r=>r.bone==='wheel_'+key);
   function profile(key){
     const {center:[x],halfWidth}=env[key],bins=new Float64Array(33);
     let count=0;
     for(const {part:p} of section(key))for(const i of p.indices){
       const dx=(p.positions[i*3]-x)*Math.sign(x);
       bins[16+Math.max(-16,Math.min(16,Math.round(12*dx/halfWidth)))]++;
       count++;
     }
     return count?bins.map(n=>n/count):null;
   }
   for(const axle of ['f','r']){
     const left=profile('l'+axle),right=profile('r'+axle);
     if(!left||!right)continue;
     const distance=b=>left.reduce((sum,x,i)=>sum+Math.abs(x-b[i]),0);
     const direct=distance(right),turned=distance(right.reverse());
     if(turned+.02>=direct)continue;
     for(const {part:p,draw} of section('r'+axle)){
       const {positions,normals,min,max}=V.native._preview.geometry(gpu,draw.vb,turns);
       if(positions.length!==p.positions.length||!normals)continue;
       Object.assign(p,{positions,normals,bounds:[...min,...max]});
     }
   }
 }
 function wheels(model,data,rig,rows,stockModel,gpu){
   const env=C.wheelEnvelope.read(data,rig),stock=C.trackFit.stock(env,null,rig);
   if(!stock)return;
   if(!stockModel&&V.native3engine?.previewTurns)orientRims(rig,env,rows,gpu);
   const separate=stockModel&&!rows.some(r=>/^wheel_[lr][fr]$/.test(r.bone));
   if(!separate){
     const beads={};
     for(const [key,{center:[,y,z],radius}] of Object.entries(env)){
       let edge=0;
       for(const {part:p,bone} of rows)if(bone==='wheel_'+key){
         const v=p.positions;
         for(const i of p.indices)edge=Math.max(edge,(v[3*i+1]-z)**2+(v[3*i+2]+y)**2);
       }
       const ratio=Math.sqrt(edge)/radius;
       if(!(ratio>=.5&&ratio<.93))return; // Source tyres are already visible.
       beads[key]=ratio;
     }
     for(const [key,t] of Object.entries(env))rubber(model,t,key,beads[key]-.02);
   }
   for(const {center:[,,z],radius} of Object.values(env))model.bounds[1]=Math.min(model.bounds[1],z-radius);
   if(separate)return stock;
 }
 D.renderGarageModel=async function renderGarageModel(data,car,alive=()=>true){
   if(!alive())return;
   const {report,model}=V.api.get('importer','zft').read(data,0);
   const layout=V.native.fragment.layout(data),{gpu}=layout;
   let rig,paint;
   try{rig=C.readRig(data)}catch{/* A static mesh may have no supported wheel rig. */}
   const rows=report.draws.map(({index,partIndex})=>{
     const draw=layout.draws[index],fields=draw.vb.fields,joint=fields[8],colour=fields[1];
     const n=joint?.width===2?gpu.getUint16(joint.offset,true):joint?.width===1?gpu.getUint8(joint.offset):-1;
     const selector=colour?.width===4?gpu.getUint8(colour.offset+3):-1;
     return {draw,part:model.parts[partIndex],selector,bone:rig?.bones[n]?.name};
   });
   const stockModel=car.compatible;
   const details={lenses:new Map()};
   for(const {draw,bone} of rows){
     if(bone?.endsWith('_glass'))continue;
     if(draw.effect!==0x389206d1||draw.shader<5||details.lenses.has(draw.shader))continue;
     try{details.lenses.set(draw.shader,V.native3engine.lensTint?.(data,gpu.byteOffset,draw.shader))}
     catch{details.lenses.set(draw.shader,null)}
   }
   if(!stockModel&&rows.some(r=>body(r.draw)&&r.selector===0)){
     try{
       const bytes=await D.independentPaint(car,alive);
       if(!alive())return;
       if(bytes)paint=V.native3engine.garagePaint(bytes,car.id,details);
     }catch{/* No matching palette. Use the studio paint sample. */}
   }
   if(!alive())return;
   try{model.badgeAtlas=await readAtlas(data,car,alive,layout,rows)}
   catch{/* Missing or mismatched textures must never hide the geometry. */}
   if(!alive())return;
   const atlas=!!model.badgeAtlas,neutral=!paint&&!atlas&&!stockModel;
   const tint=paint||(stockModel&&rows.some(r=>body(r.draw)&&r.draw.shader===0&&r.selector===0)?'#b11723':'#186297');
   const parts=stockModel?rows.flatMap(r=>lampParts(r,rig,gpu)):rows;
   for(const row of parts)finish(row,tint,stockModel,neutral,details);
   if(stockModel)model.parts=parts.map(row=>row.part);
   const tires=rig&&wheels(model,data,rig,rows,stockModel,gpu);
   return {model,atlas,paint,tires};
 };
})();
