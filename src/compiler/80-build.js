// Compiler tasks use the editable project plus user-selected read-only inputs.
// Nothing is committed until all three fragments pass independent readback.
(() => {
 const V=globalThis.VW;
 V.buildKey=p=>JSON.stringify([p.id,p.donor,p.route,p.sourceKey,p.edits,p.build,
    ...(p.build.lampPoints?['exterior-lights-v2']:[]),
    ...(p.build.fixedHeadlights||p.build.beamAim||p.build.beamOrigins||
      p.build.fixedHeadlights!==false&&V.compiler?.beamAuto?.has(p.route==='addon'?p.donor:p.id)?['beam-frame-v1']:[]),
    // Keep untouched historical geometry-only projects readable. Invalidate
    // every export affected by the new transfer and binding rules.
    ...(p.build.deformation||p.build.cabinMaterials||p.build.lampPoints||p.build.lampSuggestions||
      p.build.exhaust||p.build.hinges||p.build.seatAnchors||p.build.rearPlateLift||p.build.plates||p.build.plateCleanup||p.build.fixedHeadlights!==undefined?['native-0.9.1']:[]),
    ...(p.build.seatAnchors?[p.build.seatMode==='animation'?'seat-transfer-v3':'seat-transfer-v5']:[]),
    ...(Object.values(p.build.plates||{}).some(x=>x?.surface&&!x.off&&!x.model)?['native-plate-parent-v1']:[]),
    // A 0.9.4 animation project can contain a linked ZFT. Rebuild it from
    // source before exporting offsets, so that the rig never adds them twice.
    ...(p.build.seatMode==='animation'||V.behavior?.entry(p)?['transport-v2']:[]),
    // Recompile any articulated project made with only one damage point array.
    ...(p.build.hinges&&Object.keys(p.build.hinges).length?['articulation-v4']:[]),
    ...(p.build.hinges?.leftDoor||p.build.hinges?.rightDoor?['door-support-v1']:[]),
    p.build.independentHandling?V.tuneValues(p):null,...(p.splits?.length?[p.splits]:[]),...(p.cuts?.length?[p.cuts]:[]),...(p.sets?.length?[p.sets.map(g=>g.ids)]:[])]);
 const pause=()=>new Promise(r=>setTimeout(r,12));
 const accepts=p=>p.route==='addon'&&p.donor==='phoenix';
 const stockAddon=p=>p.route==='addon'&&p.donor!=='phoenix'&&V.vise.supportsAddon(p.donor);
 const replace=p=>p.route==='replace'&&V.vise.validId(p.id)&&(!V.vehicles.get(p.id)||V.vehicles.get(p.id).type==='Car');
 async function build({project:p,model,inputs,progress=()=>{}}){
   V.validTarget(p);
   if(!model||!(accepts(p)||stockAddon(p)||replace(p)))throw Error('请载入 GLB 并选择兼容的汽车底车。');
   if(p.cuts?.length||p.splits?.length)model=V.members?V.members.expand(p,model):V.model.splitParts(model,p.splits);
   const partIds=new Set(model.parts.map(x=>x.id));
   for(const id of Object.keys(p.edits))if(!partIds.has(id))throw Error('找不到已编辑的分件 '+id+'，请重新载入对应的源模型。');
   const addon=p.route==='addon',independent=addon&&p.build.independentHandling;
   const legacy=accepts(p),source=addon?p.donor:p.id;
   if(independent&&!legacy)throw Error('此底车新增车型沿用原车操控，不支持 Phoenix 独立绑定。');
   const files=[],rows=[],warnings=new Set(),key=V.buildKey(p);
   let receipt;
   const loose=!addon&&inputs.donors?.id===p.id;
   if((!loose&&!inputs.levels)||addon&&!inputs.packs||independent&&!inputs.data)throw Error('请先选齐下方列出的本机数据文件。');
   progress('正在读取 '+source+' 三档原始数据…');
   const raw=legacy?await V.compiler.templates(inputs.levels,p.id):loose?inputs.donors.files:await V.compiler.stockTemplates(inputs.levels,source);
   const target=legacy?null:await V.compiler.inspectDonor(raw,source);
   const memberRig=legacy?V.compiler.readRig(await raw.find(f=>f.name.endsWith('_hi.zft')).arrayBuffer()):undefined;
   const C=V.compiler,skeleton=target?.rig||memberRig;
   const plateTargets=C.plates?.surfaces(p.build.plates);
   const plateMap=plateTargets&&Object.keys(plateTargets).length?C.plateSockets.layout(skeleton,plateTargets).map:null;
   const seats=p.build.seatAnchors?C.seatAnchors.prepare(skeleton,p.build.seatAnchors):[];
   const animateSeats=p.build.seatMode==='animation';
   if(animateSeats&&!addon)throw Error('独立乘员定位仅适用于新增车型。');
   const panes=V.windows?.expand(model,p,skeleton);
   if(panes){
     model=panes.model;p=panes.p;
     if(panes.skipped)warnings.add('分件过多，未自动拆开升降窗片。请在车窗步骤检查。');
   }
   if(p.build.wingFixed)p=C.wingControl.fixed(model,p);
   const translation=V.translation.plan(model,p,skeleton);
   p={...p,edits:translation.edits};
   const stats=[];
   let fixedTiers=0,rigidBeam=false;
   const beams=C.beams?.active(skeleton,p.build)?C.beams.plan(skeleton,p.build,
     C.fitFrame(model,p.edits,{front:p.build.front,rig:target?.rig}),model,p.edits):[];
   if(translation.corrected.length)warnings.add('按车身实际左右校正 '+translation.corrected.length+' 件灯具。可在灯光步骤关闭左右校正。');
   if(translation.omitted.length)warnings.add('车牌已排除 '+translation.omitted.length+' 件源模型遮挡件。请在成品中检查原生牌位。');
   if(translation.suggested.length)warnings.add('已为 '+translation.suggested.length+' 件发光面补充未指定的灯组。请在成品预览核对。');
   if(translation.inferred?.length)warnings.add('其中 '+translation.inferred.length+' 件按灯面形状推断，请核对日行灯与远近光。');
   const canLight=p.build.lampPoints&&!loose&&C.lamps?.supports(source);
   if(p.build.deformation)progress('匹配参考车的车损区域与玻璃…');
   const damage=p.build.deformation&&C.damage?await C.damage.prepare(target?.files||raw):null;
   // Older projects can carry a manual binding from another donor. Never
   // replace such a decision with the automatic body fallback.
   const attachments=new Map();
   for(const [id,e] of Object.entries(p.edits)){
     if(e.attach===undefined||e.hidden||e.noPlate)continue;
     if(!attachments.has(e.attach))attachments.set(e.attach,V.compiler.attachmentInfo(target?.rig,e.attach));
     if(!attachments.get(e.attach).supported)
       throw Error('分件 '+id+' 的跟随对象在这辆底车上不可用。请返回活动部件重新选择跟随对象。');
   }
   for(const note of target?.warnings||[])warnings.add(note);
   const steering=p.build.steeringPivot===undefined?null:V.compiler.steering.fromSource(
     V.compiler.fitFrame(model,p.edits,{front:p.build.front,rig:target?.rig}),p.build.steeringPivot);
   if(steering&&p.build.hinges?.steering)throw Error('方向盘不能同时使用独立支点和两点转轴。');
   const plans=Object.keys(p.build.hinges||{}).length?V.compiler.hinges.prepare(target?.rig||memberRig,
     V.compiler.fitFrame(model,p.edits,{front:p.build.front,rig:target?.rig}),p.build.hinges):[];
   if(plans.length)await C.hinges.anchorDoors(plans,target?.files||raw);
   const mounts=p.build.track||p.build.exhaust?C.mounts.prepare(skeleton,
     C.fitFrame(model,p.edits,{front:p.build.front,rig:target?.rig}),p.build):null;
   let measured;
   let wing=plans.find(x=>x.key==='wing');
   if(!wing&&C.attachmentInfo(skeleton,'wing').supported){
     const socket=C.hinges.socket(skeleton,'wing'),m=socket.joint.world;
     wing={joint:socket.joint,axis:C.hinges.math.unit(m.slice(0,3)),pivot:m.slice(12,15)};
   }
   const drive=p.build.wingFixed||!p.build.hinges?.wing?null:C.wingControl?.drive(skeleton,wing,p.build.wingLever);
   const coating=p.build.liveryProjection?C.coating.projection(model,p,C.fitFrame(model,p.edits,{front:p.build.front,rig:target?.rig})):null;
   const ink=coating&&C.coating.custom(coating.layer);
   let artwork=p.build.badgeArtwork||p.build.cabinMaterials?await V.badges.prepare(model,p,progress,ink):null;
   if(ink){
     progress('正在生成车身涂装、合并贴图…');
     const image=await C.coating.render(coating.layer,'',false,coating.map);
     artwork=await C.liveryArt.prepare(p,artwork,image);
   }
   for(const detail of artwork?.warnings||[])warnings.add(detail);
   const atlas=artwork?.byPart?artwork:null;
   const keepIds=new Set((p.sets||[]).flatMap(g=>g.ids));
   const fitOptions={rig:target?.rig,memberRig,keepEdits:true,keepIds,front:p.build.front,includeWheels:p.build.includeWheels,
     track:p.build.track,bodyOffset:p.build.bodyOffset,badgeParts:atlas?.byPart};
   const hi=canLight?C.fit(model,p.edits,{...fitOptions,level:'hi'}):null;
   const lamps=canLight?await C.lamps.prepare(inputs.levels,source,skeleton,hi.sections,p.build.lampDensity,p.edits,translation.centerSplit,p.build.lampCleanup!==false):null;
   if(p.build.lampPoints&&!lamps)warnings.add('当前底车或文件来源缺少可核对的灯点表。仅写入灯具跟随，原车光点可能偏移。');
   for(const [index,input] of (target?.files||raw).entries()){
     const level=input.name.endsWith('_hi.zft')?'hi':input.name.endsWith('_mid.zft')?'mid':'base';
     progress('拟合和封装 '+input.name+'…');await pause();
     const fitted=level==='hi'&&hi?hi:C.fit(model,p.edits,{...fitOptions,level});
     const {sections}=fitted;
     let triangles=fitted.triangles;
     if(ink){
       progress('正在按车身曲面贴合图案 · '+input.name);await pause();
       const painted=C.liveryArt.apply(sections,atlas,coating.uv);
       triangles=painted.triangles;
       if(!painted.draws)throw Error('图案没有落在可喷漆区域。请移动图案、放大或检查漆面选区。');
     }
     if(lamps)triangles=lamps.apply(sections,level);
     if(plateMap)for(const part of sections)if(plateMap[part.bone]>255)part.wideJoint=true;
     fitted.warnings?.forEach(s=>warnings.add(String(s)));
     let projection=null,drawSources;
     const result=await V.compiler.writeDrawable(await input.arrayBuffer(),sections,{
       wing:C.wingControl?.actuator(skeleton,wing,drive)||wing,onDrawSources:ids=>drawSources=panes?.sourceIds.size?ids.map(id=>panes.sourceIds.get(id)||id):ids,
       damage,onDamage:r=>stats.push({...r,level}),
       donor:target?.profiles[index],badge:atlas?.keys,coating,liveryProjection:!!p.build.liveryProjection,onProjection:r=>projection=r,onMirror:text=>warnings.add(text)
     });
     if(p.build.liveryProjection){
       if(!projection?.draws&&!ink)throw Error('未找到可喷漆的通道 14。请在「外观」中勾选参与投影的车身分件，或关闭连续投影。');
       warnings.add(input.name+' 的 '+projection.draws+' 组绘制已投影，覆盖 '+projection.vertices+' 个顶点。'+projection.collapsed+' / '+projection.triangles+' 面在 UV 图上面积为零。请检查接缝与拉伸。');
     }
     let buffer=result instanceof ArrayBuffer?result:result.buffer;
     if(steering){
       const socket=V.compiler.attachmentInfo(target?.rig,'steering');
       if(!socket.supported||!sections.some(part=>part.bone===socket.index))
         throw Error(input.name+' 缺少有效的方向盘分件，请在活动部件中确认跟随关系，或恢复原车支点。');
       buffer=V.compiler.steering.write(buffer,level,steering,socket.index);
       warnings.add('方向盘支点已写入三档骨架与碰撞数据。转轴方向沿用底车，请试车检查转向和手部位置。');
     }
     if(plans.length){
       progress('正在写入并核对 '+input.name+' 的关节、碰撞与车损锚点…');
       buffer=V.compiler.hinges.write(buffer,level,plans,sections);
     }
     if(drive)buffer=C.hinges.write(buffer,level,[drive],sections);
     if(mounts?.enabled){
       buffer=C.mounts.write(buffer,level,mounts);
       measured=C.mounts.verify(buffer,level,mounts).mounts;
     }
     if(drive||plans.length&&mounts?.enabled)C.hinges.verify(buffer,level,drive?[...plans,drive]:plans);
     if(C.headlights?.stationary(buffer,skeleton,p.build))fixedTiers++;
     if(beams.length&&C.beams.apply(buffer,level,beams))rigidBeam=true;
     lamps?.verify(buffer,sections,level);
     let name=input.name;
     if(addon&&!legacy)({buffer,name}=C.addonIdentity(buffer,name,p.id,source));
     const file=new File([buffer],name,{type:'application/octet-stream',lastModified:0});
     progress('逐层回读 '+file.name+'…');await pause();
     const probe=await V.vise.probeResource(file);
     if(probe.conflicts)throw Error(file.name+' 存在骨骼编号错位。');
     for(let layer=0;layer<probe.levels;layer++){
       const preview=V.native.preview(buffer,{level:layer});
       if(preview.triangles!==triangles||preview.skipped||!(preview.vertices>0))throw Error('回读模型面数不符，已取消。');
       rows.push({name:file.name,layer,triangles:preview.triangles,vertices:preview.vertices,drawSources});
     }
     if(atlas){
       if(sections.filter(s=>s.badgeUV&&!s.liveryInk).length!==atlas.byPart.size)throw Error('已选车标或内饰在减面后缺失，请检查对应分件。');
       V.compiler.badgeMaterials.verify(buffer,sections,atlas.keys);
     }
     const actual=V.compiler.verifyChoices(buffer,sections,p,plans);
     if(receipt&&JSON.stringify(receipt)!==JSON.stringify(actual))throw Error('手动编辑在三档中的结果不一致，已停止制作。');
     receipt=actual;
     files.push(file);
   }
   if(fixedTiers){
     if(fixedTiers!==3)throw Error('前灯机构与灯面绑定回读不符。');
     receipt.push('固定前灯 · 三档已停用灯壳翻转');
     warnings.add('请在游戏中切换远近光，检查固定灯面和光束方向。');
   }
   if(beams.length){
     receipt.push('前灯出光点与方向已逐档回读');
     if(addon)receipt.push('安装时将按成品骨架同步独立车型的远景投射。');
     else if(C.beamSources?.has(source))receipt.push('在工坊独立试车配置安装时同步替换车的远景投射。');
     else warnings.add('替换车已写入出光骨骼，远景投射表仍由原车控制。');
     if(beams.some(x=>x.from==='stock'&&C.beams.low.test(x.name)))warnings.add('部分前灯缺少指定灯面，出光点保留参考车位置。可在车头点选出光点。');
     if(rigidBeam)warnings.add('出光点超出原车变形区域，已随父节点刚性运动。');
   }else if(p.build.lampPoints)warnings.add('前灯光束保留原车位置。请在车灯步骤核对灯面和左右出光点。');
   if(seats.length){
     const report=await C.seatAnchors.transfer(files,seats,animateSeats);
     for(const {plan,mode,rigid,travel,partial,pivotTravel} of report){
       const label=plan.key==='driver'?'驾驶员':'副驾';
       if(mode==='animation'){
         receipt.push(label+' · 独立乘员偏移 '+p.build.seatAnchors[plan.key].map(v=>Math.round(1000*v)).join(' / ')+
           ' mm · 安装时写入三档定位点');
         continue;
       }
       receipt.push(label+' · 三档乘员定位点已核对 '+plan.to.map(v=>Math.round(1000*v)).join(' / ')+
         ' 毫米 · 高度变化 '+Math.round(1000*(plan.to[2]-plan.from[2]))+' mm');
       if(mode==='linked'){
         receipt.push(label+' · 座椅联动、碰撞与车损锚点已回读');
         if(partial){
           const mm=travel.map(v=>Math.round(v*1000));
           const seat=(pivotTravel?.base||travel).map(v=>Math.round(v*1000));
           const extra=p.build.seatAnchors[plan.key].map((v,i)=>Math.round(v*1000)-seat[i]);
           receipt.push(label+' · 座椅行程 '+seat.join(' / ')+' mm · 乘员补偿 '+extra.join(' / ')+' mm');
           if(pivotTravel?.back)receipt.push(label+' · 靠背支点 '+pivotTravel.back.map(v=>Math.round(v*1000)).join(' / ')+
             ' mm · 碰撞体行程 '+mm.join(' / ')+' mm');
           warnings.add(label+'座椅行程受车身限制，实际坐高可能高于设定值。请试车检查头部空间。');
         }
       }else warnings.add(label+'座位缺少可独立移动的骨架，已单独调整乘员定位点。');
       if(rigid)warnings.add(label+'定位超出座椅形变区，已改为随座椅刚性运动。');
     }
     if(animateSeats)warnings.add('独立乘员定位将在桌面版安装时写入。请试车核对驾驶员与副驾的实际坐姿。');
     warnings.add('请试车检查坐高、握位和第一人称视角。');
   }
   if(!p.build.includeWheels&&C.trackFit&&C.wheelEnvelope){
     const hiSource=(target?.files||raw).find(f=>f.name.endsWith('_hi.zft'));
     if(hiSource&&await C.trackFit.verifyFiles(await hiSource.arrayBuffer(),skeleton,p.build.track,files))
       receipt.push('原车轮胎 · 三档四轮的轮心、碰撞中心、倾角和尺寸已核对');
     else warnings.add('底车缺少完整轮胎规格，无法核对三档静态轮胎外沿。');
   }
   if((p.build.plates||p.build.plateCleanup||p.build.rearPlateLift)&&C.plates)await C.plates.mount(files,model,p,skeleton,translation.omitted,receipt,warnings);
   if(plans.length||seats.length||steering||mounts?.enabled||beams.length||p.build.plates||p.build.rearPlateLift){
     const checked=await C.motionCheck.verify(files,skeleton,plateTargets);
     if(checked.length)receipt.push('活动部件的车损数据已核对 · '+checked.length+' 个关节已通过静止位置校验');
   }
   if(keepIds.size){
     const output=new Set(rows[0].drawSources);
     const visible=[...keepIds].filter(id=>output.has(id));
     if(rows.some(row=>{const ids=new Set(row.drawSources);return visible.some(id=>!ids.has(id))}))
       throw Error('三档成品的组合成员不一致。请检查减面设置。');
     receipt.push('拆分与重组 · '+p.sets.length+' 组，三档已回读 '+visible.length+' 个分件的关节'+
       (keepIds.size>visible.length?'，'+(keepIds.size-visible.length)+' 个成员未输出':''));
   }
   if(panes?.n)receipt.push('独立升降窗 · 已分离 '+panes.n+' 件窗片和包边，固定玻璃随车门');
   if(p.build.wingFixed)receipt.push('尾翼 · 固定到车身，保留工程中的转轴设置');
   if(drive)warnings.add('已缩短驱动轴到翼面转轴的距离。若直线升降仍使支架分离，可减小摆幅或固定尾翼。');
   if(drive)receipt.push('主动尾翼 · 驱动轴至翼面轴的垂直距离 '+Math.round(1000*drive.before)+' → '+Math.round(1000*drive.after)+' 毫米');
   if(measured){
     if(mounts.track.front||mounts.track.rear)receipt.push('轮距 · 前 '+Math.round(1000*(measured.rf[0]-measured.lf[0]))+' / 后 '+Math.round(1000*(measured.rr[0]-measured.lr[0]))+' 毫米，轮心和碰撞已核对');
     for(const [name,at] of Object.entries(mounts.exhaust))receipt.push('排气发射点 '+name+' · '+at.map(v=>Math.round(1000*v)).join(' / ')+' 毫米');
     if(mounts.rigid.size)warnings.add('有 '+mounts.rigid.size+' 个排气发射点随父关节刚性运动，请检查碰撞后的排气位置。');
   }
   if(lamps){
     const file=await lamps.finish(receipt,warnings);
     if(file){
       files.push(file);
       if(addon)receipt.push('独立灯点已封装，安装时仅写入新增车型。');
     }
     if(translation.overlap?.length)receipt.push('已排除与发光面完全重合的重复灯面。');
     if(file&&translation.centerSplit?.length)receipt.push('中央灯面已按位置接入左右刹车灯。');
     if(translation.unavailable?.length)warnings.add('参考车缺少部分发光面对应的灯组，已保留未接通的表面。请在灯光步骤检查。');
   }
   if(translation.omitted.length)receipt.push('源车牌覆盖件 · 已剔除 '+translation.omitted.length+' 件');
   if(translation.corrected.length)receipt.push('灯具左右校正 · '+translation.corrected.length+' 件');
   for(const r of stats){
     const label={hi:'近景',mid:'中景',base:'远景'}[r.level];
     receipt.push(label+'车损 · '+r.assigned+' / '+r.eligible+' 个候选顶点随车壳形变，'+(r.panes||0)+' 条玻璃破碎记录');
     if(r.surfaceArea>0)receipt.push(label+'候选面形变覆盖 '+Math.round(100*r.boundArea/r.surfaceArea)+
       '% · '+r.extended+' 个边缘点贴合原车车损区域');
     if(!r.assigned||r.held)warnings.add(label+'有 '+r.held+' 片表面未匹配到完整车损区域，保留刚性。请在成品预览中核对。');
   }
   if(plans.length){
     warnings.add('转轴已写入关节。游戏仍按参考车控制开合角度、升降行程和触发时机。请试车检查连接处、碰撞与开合。');
     if(plans.some(x=>x.key==='wing'))warnings.add('尾翼转轴已调整，保留底车原有主动空气动力机构。液压支架的实际联动需要试车确认。');
   }
   if(atlas){
     progress('正在封装贴图，逐像素回读并核对三档依赖…');
     await V.badges.packageArt(p.id,atlas,files);
     const badges=atlas.badgeCount??atlas.byPart.size;
     if(badges)receipt.push('车标图案 · '+badges+' 件，彩色与法线已回读','车标材质、坐标与三档贴图依赖已核对');
     if(atlas.cabinCount)receipt.push('内饰材质 · '+atlas.cabinCount+' 件，'+atlas.cabinTextures+' 件使用源贴图');
     if(ink)receipt.push('车身涂装 · 三档图案、材质、坐标与随动关节已回读','局部校正 · '+coating.layer.warps.length+' 处');
     if([...atlas.byPart.values()].some(t=>t.relief))receipt.push('已将粗糙度中的文字转为可见明暗');
     if([...atlas.byPart.values()].some(t=>t.alpha&&!t.cabinFinish))receipt.push('车标透明区域已按轮廓裁切');
     warnings.add('游戏照明和材质会影响观感。请用本版 Windows 工坊安装完整车包，进游戏检查图案颜色和位置。');
   }
   let catalog=null;
   if(addon){
     progress('生成独立车型定义…');
     files.push(new File([await V.vise.createVehicleInfo(inputs.packs,p.id,source)],p.id+'_vehicleinfostr.zmt'));
     receipt.push('独立车型 · '+p.id+'，参考 '+source+' 的三档原始骨架和车辆定义');
     if(V.behavior?.entry(p))receipt.push('人物进出使用原生入口。手动标记保留在工程中。');
     if(!independent)warnings.add('沿用 '+source+' 的操控和部件关联。请通过工坊准备启动注册，重启后分别试驾原车与新车。');
     if(independent){
       progress('生成并回读独立操控数据…');
       files.push(new File([await V.handling.createBinding(inputs.packs,p.id,source)],p.id+'_handlinginfo.zmt'));
       catalog=await V.handling.create(inputs.data,p.id,V.tuneValues(p));
       const readback=await V.handling.read(catalog,p.id);
       for(const [name,x] of Object.entries(V.tuneValues(p))){
         if(Math.fround(readback.values[name])!==Math.fround(x))throw Error('操控参数 '+name+' 未准确写入，已停止。');
       }
     }
     files.push(new File([V.vise.indexLine(p.id,p.name)+'\n'],'addons.tsv'));
     files.push(new File([V.vise.resourceList(p.id,independent)],'resources.tsv'));
   }
   const report=await V.api.get('runtime','vise').inspect({route:p.route,id:p.id,donor:p.donor,files});
   if(!report.ok)throw Error(report.checks.filter(r=>r.level==='error').map(r=>r.title+' '+r.detail).join(' / '));
   return {key,files,rows,receipt,compiler:legacy?'phoenix-static-v1':addon?'stock-addon-v1':'stock-rig-v1',warnings:[...warnings],checks:report.checks,catalog};
 }
 V.api.register('compiler',{api:1,id:'stock-rig',label:'按原车骨架制作',accepts:p=>replace(p)||stockAddon(p),build});
 V.api.register('compiler',{api:1,id:'phoenix',label:'Phoenix 静态车身',accepts,build});
})();
