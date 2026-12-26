// Evidence for the preview comes from the active LOD's GPU and CPU records.
// A physical joint on channel 8 is distinct from a deformation cell on 17.
(() => {
 'use strict';
 const V=globalThis.VW,N=V.native;
 const names={chassis:'车身',bodyshell:'外壳',door_dside_f:'驾驶侧车门',door_pside_f:'副驾车门',
  steeringwheel:'方向盘',wing:'活动翼面',active_aero:'主动尾翼',plate_r:'后牌',plate_f:'前牌',
  windscreen:'前风挡',windscreen_r:'后风挡',window_lf:'左侧窗',window_rf:'右侧窗',
  bumper_f:'前保险杠',bumper_r:'后保险杠',bonnet:'前盖',boot:'后盖'};
 // The game draws the numbered plate separately. Display its checked
 // mounting envelope in the plate, exhaust and motion inspectors only.
 function plateBoxes(buffer,rig){
   const boxes=[];
   for(const key of ['前牌','后牌']){
     const b=V.members.socket(key,rig.bones);
     if(!b||!V.compiler.plates?.inspect)continue;
     let space;
     try{space=V.compiler.plates.inspect(buffer,key).collision.space}catch{continue}
     const vertices=[],normals=[],indices=[],bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
     const m=b.world;
     for(let i=0;i<8;i++){
       const [x,y,z]=space.map((v,k)=>i&(1<<k)?v:-v);
       const q=V.compiler.hinges.math.apply([x,y,z],m);
       [q[0],q[2],-q[1]].forEach((v,j)=>{
         vertices.push(v);bounds[j]=Math.min(bounds[j],v);bounds[j+3]=Math.max(bounds[j+3],v);
       });
       const sign=i&2?1:-1;
       normals.push(m[4]*sign,m[6]*sign,-m[5]*sign);
     }
     for(const [a,c,d,e] of [[0,1,5,4],[2,3,7,6],[0,1,3,2],[4,5,7,6],[0,2,6,4],[1,3,7,5]])
       indices.push(a,c,d,a,d,e);
     boxes.push({id:'mount-'+b.name,name:key+'安装包络',role:'车牌',bounds,alpha:1,color:'#eee1bc',roughness:.56,
       positions:new Float32Array(vertices),normals:new Float32Array(normals),indices:new Uint16Array(indices),
       compiled:{plateBox:true,label:key,bone:b.name,owner:V.compiler.plateOwner(rig,b),size:space.map(v=>Math.round(2000*v))}});
   }
   return boxes;
 }
 function describe(buffer,{report,model},spec,build){
   const parsed=N.fragment.layout(buffer),{gpu,draws}=parsed,rig=V.compiler.readRig(buffer);
   // A standalone model may be inspected before its texture files arrive.
   // Preserve the screen's identity without treating it as a daytime lamp.
   let extra;
   if(!model.badgeAtlas&&V.compiler.badgeMaterials?.previewInteriors){
     try{
       const library=V.compiler.badgeMaterials;
       extra=library.previewInteriors(buffer,parsed);
       // Reduced carbon and vehicle lamps share a vertex control value.
       // An intact private atlas table identifies the former without its DDS.
       for(const [i,finish] of library.surfaces(buffer,parsed))
         if(finish&&!extra.has(i))extra.set(i,{finish});
     }
     catch{/* Unsupported stock models retain the ordinary preview. */}
   }
   const cpu=new DataView(buffer,16),paneTable=cpu.getUint32(240,true)-0x50000000;
   const panes=paneTable>=0&&paneTable+12<=cpu.byteLength&&cpu.getUint32(paneTable,true)===0x56475748?cpu.getUint16(paneTable+6,true):0;
   const result={affected:0,vertices:0,glass:0,panes,
     joints:new Map(),atlas:0,groups:0,clusters:0,verified:0};
   result.plateBoxes=plateBoxes(buffer,rig);
   // A plate may be a sibling of the visible lid mesh. Walk its actual
   // parent chain in this tier. The proof viewer alone adds these envelopes,
   // so keep the draw-only axes and counts intact for native file readers.
   result.motionAxes=(model.hingeAxes||[]).map(axis=>{
     const {joint}=V.compiler.hinges.socket(rig,axis.key);
     const ids=axis.ids.slice();
     for(const box of result.plateBoxes){
       let b=V.members.socket(box.compiled.label,rig.bones);
       while(b&&b.index!==joint.index)b=rig.bones[b.parent];
       if(!b)continue;
       box.compiled.hinge=axis.key;
       if(axis.key.endsWith('Lid'))box.compiled.owner=axis.label;
       ids.push(box.id);
     }
     return {...axis,ids,drawCount:axis.ids.length};
   });
   result.beams=V.compiler.beams?.read(rig)||[];
   result.cabinSpace=V.compiler.cabinSpace?.finished(model,rig,build);
   const C=V.compiler;
   result.tireData=C.trackFit?.stock(C.wheelEnvelope?.read(buffer,rig),spec,rig);
   const marks=rig.bones.filter(b=>/^(?:wheel_[lr][fr]|exhaust(?:_\d+)?)$/.test(b.name));
   result.mounts=marks.map(b=>({name:b.name,xyz:b.world.slice(12,15),point:[b.world[12],b.world[14],-b.world[13]]}));
   if(N.traceExhaust&&C.mounts){
     const surfaces=model.parts.concat(result.plateBoxes);
     for(const [i,b] of marks.entries())if(b.name.startsWith('exhaust')){
       const m=result.mounts[i];
       m.direction=C.mounts.direction(b.world);m.angles=C.mounts.angles(b.world);
       m.path=N.traceExhaust(surfaces,m);
     }
   }
   result.track=['f','r'].map(s=>Math.round((rig.mounts['r'+s][0]-rig.mounts['l'+s][0])*1000));
   for(const row of report.draws){
     const d=draws[row.index],{fields,n}=d.vb,f=fields[8],link=fields[17],p=model.parts[row.partIndex];
     const joints=new Set(),colors=new Uint8Array(n*3);
     let affected=0;
     for(let i=0;i<n;i++){
       if(f?.width===1||f?.width===2){
         const b=f.width===1?gpu.getUint8(f.offset+i):gpu.getUint16(f.offset+2*i,true);
         if(b<rig.count)joints.add(b);
       }
       const deform=link?.width===8&&gpu.getUint16(link.offset+8*i,true)<0x8000;
       if(deform)affected++;
       colors.set(deform?[3,85,46]:[24,32,50],3*i);
     }
     const bone=joints.size===1?rig.bones[[...joints][0]]?.name:null;
     const label=names[bone]||Object.entries(V.members.groups.lights).find(([,b])=>b===bone)?.[0]||bone||'多关节';
     if(bone){
       if(!result.joints.has(bone))result.joints.set(bone,[]);
       result.joints.get(bone).push(p.id);
     }
     const cabin=extra?.get(row.index);
     if(cabin?.pane){
       Object.assign(p,{role:'内饰',cabinPane:true,cabinFinish:cabin.finish,color:cabin.color,
         name:'内饰 · 仪表透明盖 · 绘制 '+row.index,alpha:cabin.opacity,alphaMode:'BLEND',metalness:0,roughness:.12});
     }else if(cabin){
       const {label,metalness,roughness}=V.cabin.finishes[cabin.finish];
       Object.assign(p,{role:'内饰',cabinStock:!!cabin.stock,cabinScreen:!!cabin.screen,cabinFinish:cabin.finish,
         name:'内饰 · '+label+'（示意） · 绘制 '+row.index,color:'#414950',metalness,roughness});
     }
     const glass=d.effect===0xfa9cc069,light=!p.cabinFinish&&(d.effect===0x03b27476||d.effect===0x29648098||d.effect===0x5a693bbe||
       d.effect===0x476ac73a&&fields[15]?.width===4&&fields[1]?.width===4&&
       [7,10,11].includes(gpu.getUint8(fields[1].offset+3))&&gpu.getInt16(fields[15].offset+2,true)===8192);
     const isPaint=[0x4aa38282,0x476ac73a].includes(d.effect)&&fields[1]&&gpu.getUint8(fields[1].offset+3)===0;
     if(!row.badge&&!cabin&&!p.cabinStock&&!p.cabinScreen&&!p.cabinPane){
       p.name=label+' · '+row.index;
       p.color=glass?'#7396a5':light?'#f6efda':isPaint?'#a5bdce':'#414950';
       p.metalness=glass?.35:isPaint?.42:.14;p.roughness=glass?.1:isPaint?.31:.55;
       p.alpha=glass?.27:1;p.alphaMode=glass?'BLEND':'OPAQUE';
       p.role=glass?'玻璃':light?'车灯':/^plate_[rf]$/.test(bone)?'车牌':'车身';
     }else if(row.badge)result.atlas++;
     const bind=link?.width===8?new Uint16Array(gpu.buffer,gpu.byteOffset+link.offset,n*4).slice():null;
     p.compiled={label,bone,colors,affected,n,bind,shader:d.shader,index:row.index,light,glass,isPaint};
     result.groups++;result.vertices+=n;result.affected+=affected;
     if(glass)result.glass++;
     result.clusters+=d.ib.clusters;
     if(gpu.getUint32(d.ib.off,true)&0x40000000)result.verified+=d.ib.clusters;
   }
   return result;
 }
 // Installation and native-file previews may have no vehicle catalog.
 // Only pair a known stock build with its own native wheel records.
 async function stockTires(buffer,ctx){
   const p=ctx?.store?.data,C=V.compiler;
   if(!p?.built||p.build?.includeWheels||!C.trackFit)return null;
   const env=C.wheelEnvelope?.read(buffer);
   if(!env)return null;
   const id=p.route==='addon'?p.donor:p.id,L=C.lamps;
   const file=L?.supports(id)&&ctx.files?.find(f=>f.name===L.filename(id));
   const spec=file?C.tireSpecs?.decode(await file.arrayBuffer(),id):
     ctx.inputs?.donors?.id===id?null:await C.tireSpecs?.load(ctx.inputs?.levels,id);
   return C.trackFit.stock(env,spec,C.readRig(buffer));
 }
 async function finished(files,id,name,level,uv={},fallbackSpec,donor=id,build){
   const f=files.find(x=>x.name===name);
   if(!f)throw Error('缺少所选精度模型。');
   const source=await f.arrayBuffer();
   const b=uv[name]?.length?N.adjustUV(source,uv[name]):source;
   const out=V.api.get('importer','zft').read(b,level);
   await N.badgePreview(b,out,id,files);
   N.hingePreview(b,out);
   const L=V.compiler.lamps;
   const catalog=L?.supports(donor)&&files.find(x=>x.name===L.filename(donor));
   const raw=catalog?await catalog.arrayBuffer():null;
   const info=describe(b,out,raw?V.compiler.tireSpecs?.decode(raw,donor):await fallbackSpec?.(),build);
   if(info.affected&&V.compiler._drawable?.cage){
     const base=files.find(x=>x.name===id+'.zft');
     if(base){
       const buffer=base===f?b:await base.arrayBuffer();
       info.cells=V.compiler._drawable.cage(buffer,V.compiler.readRig(buffer)).cells;
     }
   }
   const lamps=raw?await L.preview(raw,donor):[];
   const audit=L?.supports(donor)&&L.audit?await L.audit(catalog||null,donor,files.find(x=>x.name.endsWith('_hi.zft'))):[];
   return {...out,info,lamps,audit};
 }
 Object.assign(N,{finished,describe,stockTires});
})();
