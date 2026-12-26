// The only public geometry writer. Each request is isolated from the donor and
// from previous builds. Formats are checked again after linking the resource.
(() => {
  'use strict';
  const V=globalThis.VW ||= {}, C=V.compiler ||= {};
  const mesh=C._drawable ||= {};
  const check=mesh.check=(ok,msg)=>{if(!ok) throw Error('ZFT · '+msg);};
  const MAX_INDICES=65535; // Worst case: each meshlet needs three new IDs per face.

  function split(sections,levels,boneCount=295) {
    check(Array.isArray(sections) && sections.length>0 && sections.length<=1024,'请选择 1 到 1024 个可见分件。');
    const parts=[];
    let vertices=0,faces=0;
    for (const source of sections) {
      const {positions:p,normals:n,indices:ix,bone,badgeUV,lampU,lampName}=source||{};
      check(p instanceof Float32Array && p.length>=9 && p.length%3===0 &&
        n instanceof Float32Array && n.length===p.length,'分件的顶点与法线数量不匹配。');
      check((ix instanceof Uint32Array || ix instanceof Uint16Array) && ix.length>0 &&
        ix.length%3===0,'分件需要完整的三角面。');
      check(Number.isInteger(bone) && bone>=0 && bone<boneCount,'分件骨骼超出底车骨架。');
      if(lampU!=null)check(lampU instanceof Int16Array&&lampU.length===p.length/3&&
        !!lampName&&!badgeUV&&!source.paintable,'车灯通道或绑定不完整。');
      if(source.diodeStrip)check(source.diodeStrip===true&&(/^drlight_[lr]f$/.test(lampName)||
        source.tubeFloor&&/^(?:(?:taillight|brakelight|reversinglight)_[lr]|indicator_[lr][fr])$/.test(lampName))&&
        !badgeUV&&!source.paintable&&source.lampUV instanceof Float32Array&&
        source.lampUV.length===p.length/3*2&&source.lampUV.every(Number.isFinite),'日行灯带的表面坐标或绑定无效。');
      if(badgeUV!=null){
        check(badgeUV instanceof Float32Array&&badgeUV.length===p.length/3*2&&
          badgeUV.every(v=>v>=0&&v<=1),'车标图案坐标无效，请检查源模型的 UV。');
        check(!source.paintable,'车标图案不能同时参与车漆换色，请先移出喷漆范围。');
      }
      faces+=ix.length/3;
      check(levels*faces<=2400000,'三角面总数过多，请简化模型。');
      for (let start=0;start<ix.length;start+=MAX_INDICES) {
        const end=Math.min(start+MAX_INDICES,ix.length);
        const remap=new Map(),ids=new Uint16Array(end-start);
        const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
        for (let j=start;j<end;j++) {
          const id=ix[j];
          let local=remap.get(id);
          if (local===undefined) {
            check(id<p.length/3,'三角面引用了不存在的顶点。');
            local=remap.size;
            remap.set(id,local);
            for (let axis=0;axis<3;axis++) {
              const x=p[3*id+axis];
              check(Math.abs(x)<=4,'顶点超出刚性绑定范围，请检查车身比例及分件偏移。');
              lo[axis]=Math.min(lo[axis],x);
              hi[axis]=Math.max(hi[axis],x);
            }
          }
          ids[j-start]=local;
        }
        vertices+=remap.size;
        check(vertices*levels<=1800000 && parts.length<1024,'分件或顶点总数过多，请合并分件或简化模型。');
        const positions=new Float32Array(3*remap.size), normals=new Float32Array(positions.length);
        const uv=badgeUV?new Float32Array(2*remap.size):null;
        const lamp=lampU?new Int16Array(remap.size):null;
        const cellPower=lamp&&source.cellPower?new Array(remap.size):null;
        const lightUV=source.lampUV?new Float32Array(2*remap.size):null;
        for(const [id,local] of remap) {
          if(uv){uv[2*local]=badgeUV[2*id];uv[2*local+1]=badgeUV[2*id+1]}
          if(lamp)lamp[local]=lampU[id];
          if(cellPower)cellPower[local]=source.cellPower[id];
          if(lightUV){lightUV[2*local]=source.lampUV[2*id];lightUV[2*local+1]=source.lampUV[2*id+1]}
          for(let axis=0;axis<3;axis++) {
            positions[3*local+axis]=p[3*id+axis];
            normals[3*local+axis]=n[3*id+axis];
          }
        }
        // Preserve chart ownership across the 16-bit index batch boundary.
        const cabinRanges=source.cabinRanges?.filter(r=>r.first<end&&r.end>start)
          .map(r=>({id:r.id,first:Math.max(start,r.first)-start,end:Math.min(end,r.end)-start,...(r.zone==null?{}:{zone:r.zone})}));
        const mirrorLens=source.mirrorLens===true;
        check(!mirrorLens||(!source.paintable&&!uv&&source.role==='后视镜'),'镜片不能同时作为车漆或车标。');
        const {name,member,id,material,role,damage,cabinFinish,liveryInk,paintable,pane,paneSide}=source;
        parts.push({positions,normals,ids,bone,...(cabinRanges?{cabinRanges}:{}),lo,hi,role,paintable,badgeUV:uv,mirrorLens,
          ...(source.interiorKey?{interiorKey:source.interiorKey}:{}),
          ...(source.cabinOwnership?{cabinOwnership:source.cabinOwnership}:{}),
          ...(source.cabinZone==null?{}:{cabinZone:source.cabinZone}),
          ...(source.nativePaint?{nativePaint:true}:{}),
          ...(source.sourceLens?{sourceLens:true,lensShader:source.lensShader}:{}),
          ...(source.diodeStrip?{diodeStrip:true}:{}),
          ...(source.ledFloor?{ledFloor:true}:{}),
          ...(source.tubeFloor?{tubeFloor:true}:{}),
          ...(source.tubeWall?{tubeWall:true}:{}),
          ...(source.tubeCover?{tubeCover:true}:{}),
          ...(lightUV?{lampUV:lightUV}:{}),
          ...(cellPower?{cellPower}:{}),
          ...(lamp&&source.surfaceUV==='mapped'?{surfaceUV:'mapped'}:{}),
          name,member,id,material,damage,cabinFinish,liveryInk,pane,paneSide,lampU:lamp,lampName,lampHousing:source.lampHousing,lampLens:source.lampLens});
      }
    }
    return parts;
  }
  mesh.split=split;

  // The writer emits one group per level and one joint per draw. Deformation
  // coordinates never replace the per-vertex joint or the CPU visibility mask.
  // Validate the linked mask itself, plus both vertex streams, after packing.
  mesh.verifyBindings=function verifyBindings({buffer,gpu,levels},parts){
    const cpu=new DataView(buffer,16,gpu.byteOffset-16);
    function ptr(at,size) {
      const p=cpu.getUint32(at,true)-0x50000000;
      check(cpu.getUint32(at+4,true)===0 && p>=0 && p%8===0 && p+size<=cpu.byteLength,
        '回读时绘制组或骨骼掩码超出范围。');
      return p;
    }
    const root=ptr(24,112);
    for(const [k,level] of levels.entries()){
      const lod=ptr(root+80+k*8,16),group=ptr(ptr(lod,8),64);
      check(cpu.getUint16(lod+8,true)===1 && cpu.getUint16(group+16,true)===parts.length &&
        level.length===parts.length,'回读时绘制组数量不符。');
      const masks=ptr(group+40,144*level.length);
      for(const [i,{vb}] of level.entries()){
        const {bone}=parts[i],joint=vb.fields[8],bind=vb.fields[17];
        mesh.verifyClusters(gpu,level[i],bone);
        check((joint?.width===1||joint?.width===2)&&bind?.width===8,'回读时缺少刚性关节数据。');
        for(let j=0;j<144;j++) {
          const expected=(j===0?1:0)|(j===(bone>>>3)?1<<(bone&7):0);
          check(cpu.getUint8(masks+144*i+j)===expected,'回读时绘制组骨骼掩码不符。');
        }
        for(let j=0;j<vb.n;j++){
          const id=joint.width===2?gpu.getUint16(joint.offset+2*j,true):gpu.getUint8(joint.offset+j);
          check(id===bone,'回读时顶点的刚性关节不符。');
          const words=parts[i].bind,at=bind.offset+8*j;
          for(let k=0;k<4;k++){
            const value=words?words[4*j+k]:k?Math.round((parts[i].positions[3*j+k-1]/8+.5)*65535):0x8000|bone;
            check(gpu.getUint16(at+2*k,true)===value,'回读时顶点的刚性关节或车损坐标不符。');
          }
        }
      }
    }
  };

  C.writeDrawable=function writeDrawable(template,sections,options={}) {
    const {layout,indices}=V.native.fragment;
    const input=layout(template);
    const projection=options.liveryProjection===true ? mesh.livery(options.coating) : null;
    const donor=options.donor==null?null:mesh.requireDonor(input,options.donor);
    const parts=split(sections,input.levels.length,donor?.count);
    const badges=parts.some(part=>part.badgeUV);
    check(badges===!!options.badge,'车标分件与图集不匹配，无法生成。');
    const damage=options.damage?C.damage.bind(options.damage,input,parts):null;
    const art=options.badge&&{...options.badge,cabin:parts.some(p=>p.cabinFinish),enamel:parts.some(p=>p.badgeUV&&!p.cabinFinish)};
    const glazing=damage||donor&&parts.some(p=>p.role==='玻璃'&&!p.badgeUV);
    if(glazing)for(const part of parts)part.breakable=!!damage&&part.damage!==false;
    const out=mesh.open(input,projection,donor,art,options.onMirror,glazing?parts:null,options.wing);
    for(const part of parts) {
      const ib=mesh.meshlets(part);
      out.add(part,ib);
    }
    const buffer=out.finish();
    const readback=layout(buffer);
    check(readback.levels.length===input.levels.length,'回读时模型层数不符。');
    mesh.verifyBindings(readback,parts);
    for(const [layer,level] of readback.levels.entries()) {
      level.forEach((draw,i)=>{
        const actual=indices(readback.gpu,draw), {ids,positions}=parts[i];
        check(draw.vb.n===positions.length/3 &&
          actual.length===ids.length && actual.every((x,j)=>x===ids[j]),'回读时网格或骨骼数据不符。');
        // Decode the actual packed positions via the independent preview reader.
        // Its axes are X, Z, -Y. The shortest native extent uses 16 bits.
        const decoded=V.native._preview.geometry(readback.gpu,draw.vb).positions;
        const mirror=parts[i].mirrorLens&&out.mirror(layer,i);
        if(mirror)mesh.verifyMirror(readback.gpu,draw,mirror);
        const color=draw.vb.fields[1],paint=parts[i].badgeUV?mesh.surfaceSelector(parts[i]):mirror?mesh.mirrorSelector:parts[i].paintable?0:255;
        for(let v=0;v<draw.vb.n;v++){
          const j=v*3;
          check(Math.abs(decoded[j]-positions[j])<.000065 &&
            Math.abs(decoded[j+1]-positions[j+2])<.000065 &&
            Math.abs(decoded[j+2]+positions[j+1])<.000065,'回读时分件顶点位置与编辑结果不符。');
          if(!parts[i].lampU)check(readback.gpu.getUint8(color.offset+v*color.width+3)===paint,'回读时喷漆遮罩不符。');
        }
        projection?.verify(readback.gpu,draw,parts[i]);
      });
    }
    if(badges){
      const report=mesh.verifyBadgeParts(readback,parts,options.badge);
      if(typeof options.onBadge==='function')options.onBadge(report);
    }
    if(projection && typeof options.onProjection==='function')
      options.onProjection(projection.report());
    if(damage){
      const report=damage.confirm(readback,sections);
      if(typeof options.onDamage==='function')options.onDamage(report);
    }else{
      if(glazing)mesh.verifyGlass?.(readback,parts);
      C.damage?.forget(sections);
    }
    options.onDrawSources?.(parts.map(part=>part.id));
    return buffer;
  };
})();
