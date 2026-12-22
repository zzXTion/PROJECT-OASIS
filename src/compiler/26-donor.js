// User-supplied, loose RSC8 donors. A per-file profile is valid only following
// whole-set inspection. No model identity, skeleton or vehicle-info rewrite.
(() => {
  'use strict';
  const V=globalThis.VW, C=V.compiler, mesh=C._drawable;
  const {check}=mesh, inspected=new WeakMap();
  const tiers=['base','mid','hi'];
  function orderedFiles(files,id) {
    check(V.vise.validId(id),'底车内部名只支持小写英文字母、数字和下划线。');
    const names=V.vise.required('replace',id);
    const candidates=Array.from(files||[]).filter(f=>/\.zft$/i.test(f?.name));
    check(candidates.length===3,'请仅选中同一底车的三档 ZFT，包含 '+names.join('、')+'。');
    return names.map(name=>{
      const file=candidates.find(f=>f.name===name);
      check(file,'缺少 '+name+'，请确认选择的是同一底车的完整三档文件。');
      check(file.size>=256 && file.size<=128*1024*1024 && typeof file.arrayBuffer==='function',
        name+' 的文件大小不在支持范围内。请选未压缩的散装 ZFT。');
      return file;
    });
  }
  function compatibleRig(a,b) {
    check(a.count===b.count && a.bones.every((bone,i)=>{
      const other=b.bones[i];
      return bone.name===other.name && bone.parent===other.parent &&
        bone.inverse.every((x,j)=>Math.abs(x-other.inverse[j])<.00001);
    }),'三档底车的骨架绑定姿态不一致。请勿混用不同车型或版本。');
    for(const key of ['lf','rf','lr','rr'])
      check(a.mounts[key].every((x,i)=>Math.abs(x-b.mounts[key][i])<.00001),
        '三档底车轮心不一致。请从同一版本获取完整文件。');
  }
  // Some stock draws (e.g. Thrax's front lid) omit rigid joints from a
  // non-empty source mask. Accept this only for the exact indexed fragment.
  // Check one block at a time so a full extra copy of the donor isn't needed.
  async function originalFragment(buffer,id,tier) {
    if(!C.stockIndex || !Object.hasOwn(C.stockIndex,id) || !V.io?.digest)return false;
    const [cpuBlocks,blocks]=C.stockIndex[id][tier];
    const header=new DataView(buffer,0,16);
    const size=rows=>rows.reduce((n,row)=>n+row[2],0);
    if(header.getUint32(0,true)!==0x38435352 || header.getUint32(4,true)!==0x1f62 ||
       header.getUint32(8,true)!==(size(blocks.slice(0,cpuBlocks))|6) ||
       header.getUint32(12,true)!==(size(blocks.slice(cpuBlocks))|2))return false;
    let at=16;
    for(const [,,length,digest] of blocks) {
      if(await V.io.digest(new Uint8Array(buffer,at,length))!==digest)return false;
      at+=length;
    }
    return at===buffer.byteLength;
  }
  async function structures(input,profile,warnings,id,tier) {
    const {r,root,levels}=mesh.analyze(input,profile);
    const {cpu,gpu}=profile;
    const map=r.ptr(8,10), pages=n=>Number(n>=65536)+Number(n%65536!==0);
    // A complete final page can leave the original second CPU slot empty.
    // Match the exact archived fragment before accepting this boundary case.
    const emptyTail=cpu%65536===0 && r.bytes[map+8]===2 && await originalFragment(input.buffer,id,tier);
    check((r.bytes[map+8]===pages(cpu)||emptyTail) && r.bytes[map+9]===pages(gpu),
      '底车页表数量和数据段长度不一致。');
    if(r.u32(240)) {
      const glass=r.ptr(240,12);
      check(r.u16(glass+4)===112 && r.u32(glass+8)>=16 &&
        r.u32(glass+8)<=cpu-glass,'底车玻璃记录版本或长度不符。');
    }
    const stream=r.ptr(root+176,80);
    let models=0,missing=false;
    for(const [i,lod] of levels.entries()) {
      models+=r.u16(r.ptr(lod.field,16)+8);
      // Independently confirm the 144-byte stride on the donor itself. The
      // existing mask may also include ancestor bones not present in the VB.
      const masks=r.ptr(lod.group+40,144*r.u16(lod.group+16));
      for(const {draw,slot} of lod.sources) {
        const base=masks+144*slot;
        let populated=false;
        for(let j=0;j<profile.count;j++){
          if(r.bytes[base+(j>>>3)]&(1<<(j&7))){populated=true;break}
        }
        check(populated,'底车的骨骼掩码为空。');
        const {offset,width}=draw.vb.fields[8];
        for(let j=0;j<draw.vb.n;j++) {
          const joint=width===2?input.gpu.getUint16(offset+j*2,true):input.gpu.getUint8(offset+j);
          check(joint<profile.count,'底车的刚性关节超出骨架范围。');
          if(!(r.bytes[base+(joint>>>3)]&(1<<(joint&7))))missing=true;
        }
      }
      if(!lod.sources.some(s=>s.draw.effect===0x389206d1))
        warnings.add(profile.name+' 第 '+(i+1)+' 层缺少独立饰板材质，内饰、车标和无独立灯材质的灯具将借用车身材质。');
    }
    const expected=[4*profile.draws,profile.levels,models,profile.draws,null];
    for(let i=0;i<5;i++) {
      const f=stream+i*16, count=r.u16(f+8), offset=r.u32(f)-0x50000000;
      // Some native index arrays have only two-byte alignment.
      check(count>0 && (expected[i]===null || count===expected[i]) && count<=r.u16(f+10) &&
        r.u32(f+4)===0 && offset>=0 && !(offset%2) && offset+count*(i===4?80:4)<=cpu,
        '底车流送表与模型层级不一致。');
    }
    return missing;
  }
  mesh.requireDonor=function requireDonor(input,profile) {
    check(inspected.has(profile),'请重新检查完整三档底车，再开始生成。');
    check(inspected.get(profile)===V.native._preview.sourceId(input.buffer),
      '当前 ZFT 与核验过的底车文件不同，请重新选择三档底车。');
    return profile;
  };
  C.inspectDonor=async function inspectDonor(files,id) {
    const sorted=orderedFiles(files,id), profiles=[], warnings=new Set();
    let rig, key;
    for(const [i,file] of sorted.entries()) {
      try {
        const info=await V.vise.probeResource(file);
        check(!info.conflicts,'骨骼编号与子树次序冲突，请更换底车。');
        check(info.count<=1152,'底车骨骼数量超出当前刚性掩码容量。');
        check(key===undefined || key===info.skeletonKey,'三档底车的骨骼名称或父子关系不一致。');
        key=info.skeletonKey;
        const buf=await file.arrayBuffer(), input=V.native.fragment.layout(buf);
        check(input.levels.length===info.levels && input.draws.length===info.draws,
          '绘制层和底车模型记录不匹配。');
        const current=C.readRig(buf);
        check(current.count===info.count,'底车骨架数量不一致。');
        if(rig) compatibleRig(rig,current);
        rig=current; // Highest detail bounds win. All rest transforms agree.
        for(const note of current.warnings||[]) warnings.add(note);
        const profile=Object.freeze({name:file.name,count:info.count,level:tiers[i],
          levels:info.levels,draws:info.draws,cpu:info.cpu,gpu:info.gpu});
        if(await structures(input,profile,warnings,id,i)){
          check(await originalFragment(buf,id,i),'底车的刚性关节与骨骼掩码不一致，文件也与已核验的原车模板不同。');
          warnings.add(file.name+' 原厂掩码未覆盖所有刚性关节。已核对原始文件，将按新分件的实际关节重建掩码。');
        }
        for(const draw of input.draws) V.native.fragment.indices(input.gpu,draw);
        inspected.set(profile,V.native._preview.sourceId(buf));
        profiles.push(profile);
      } catch(error) {
        const detail=error instanceof RangeError?'内部地址或数据长度超出范围。':
          error?.name==='NotReadableError'?'无法读取文件，请重新选择。':error.message;
        throw Error(file.name+' · '+detail);
      }
    }
    return {files:sorted,rig,profiles,warnings:[...warnings]};
  };
})();
