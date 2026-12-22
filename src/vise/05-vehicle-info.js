// A viCAR carries the single-owner PRD0 streaming parts table. The desktop
// installer builds the separate CAR and hull and resolves private part links.
(() => {
  "use strict";
  const vise = globalThis.VW.vise;
  const index=vise.addonIndex,addonDonors=Object.freeze(Object.keys(index));
  const supportsAddon=id=>typeof id==='string'&&Object.hasOwn(index,id);
  async function digest(bytes){
    const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
    return Array.from(hash,b=>b.toString(16).padStart(2,"0")).join("");
  }
  function need(ok,message) {
    if (!ok) throw new Error(message);
  }
  function identity(data) {
    const u16 = i => data.getUint16(i,true);
    const u32 = i => data.getUint32(i,true);
    const pointer = (i,n) => {
      const at = u32(i)-0x50000000;
      need(u32(i+4)===0 && at>=0 && at+n<=data.byteLength,"车辆定义中存在越界的资源引用。");
      return at;
    };
    need(data.byteLength>=112 && u32(16)===0x50524430,"车辆定义缺少 PRD0 标记。");
    const count = u16(76);
    need(count>0 && count<=4095,"车辆定义分段数无效。");
    const dir = pointer(56, count*16);
    let slot = null;
    for (let i=dir;i<dir+16*count;i+=16) {
      const size = u32(i+4), at = pointer(i+8,size);
      if (u32(i)===0xf14244fd) {
        need(size===192 && slot===null,"需要一个且仅一个车型身份记录。");
        slot = at+8;
      }
    }
    need(slot!==null,"车辆定义缺少当前支持的车型身份。");
    return slot;
  }
  function verifyInfo(buffer,id) {
    const data = new DataView(buffer,16);
    const slot = identity(data);
    need(data.getBigUint64(slot,true)===BigInt("0x"+vise.hashId(id)),
      "定义内的车型编号与项目不符，请从本车模板重新导出。");
    return slot;
  }
  async function definitionDonor(buffer,id){
    const slot=verifyInfo(buffer,id)+16;
    const candidates=addonDonors.filter(k=>index[k][1]===buffer.byteLength&&index[k][4]===slot);
    need(candidates.length,'车辆定义布局与支持的参考车不匹配。');
    const masked=new Uint8Array(buffer.slice(0));
    masked.fill(0,slot,slot+8);
    const hash=await digest(masked),donor=candidates.find(k=>index[k][5]===hash);
    need(donor,'车辆定义含原车关联改动，请从原始 packs.rpf 重新制作。');
    return donor;
  }
  async function checkAddonRig(donor,skeletonKey){
    need(supportsAddon(donor),'不支持以此车为参考新增车型。');
    const text=JSON.parse(skeletonKey).map(([name,parent])=>name+'\t'+parent+'\n').join('');
    const value=await digest(new TextEncoder().encode(text));
    need(value===index[donor][6]||vise.mountRigs?.[donor]?.includes(value),
      '三档模型骨架与 '+donor+' 的车辆定义不一致。');
  }
  async function createVehicleInfo(file,id,sourceId='phoenix') {
    need(!vise.reservedId(id),"内部名无效或占用原车资源，请选择独立车型名。");
    need(supportsAddon(sourceId),"此参考车缺少已验证的独立定义，无法新增。");
    need(file && typeof file.slice==="function" && file.size===4798213264 &&
      (!file.name || file.name.toLowerCase()==="packs.rpf"),"请选择本机游戏 1.0.2.1 的原始 packs.rpf。");
    need(globalThis.crypto?.subtle && typeof DecompressionStream!=="undefined",
      "当前浏览器不支持本机解压或摘要校验，请换用新版 Edge 或 Chrome。");
    const [offset,total,pages,sha,identityAt]=index[sourceId];
    const size=total-16,data=new Uint8Array(total),v=new DataView(data.buffer);
    v.setUint32(0,0x52534338);
    v.setUint32(4,0x1f03,true);
    v.setUint32(8,size,true);
    v.setUint32(12,3,true);
    let at=16,start=offset;
    for (const [length,plain] of pages) {
      const limit=at+plain;
      try {
        const reader=file.slice(start,start+length).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
        for(;;){
          const {done,value}=await reader.read();
          if(done)break;
          if(at+value.length>limit){await reader.cancel();throw Error()}
          data.set(value,at);at+=value.length;
        }
      } catch {
        throw new Error("无法读取 "+sourceId+" 原始车辆定义，请核对 packs.rpf 版本。");
      }
      need(at===limit,sourceId+" 车辆定义分段长度不匹配。");
      start+=(length+15)&~15;
    }
    need(at===total&&await digest(data)===sha,"本机 "+sourceId+" 定义与已验证版本不同，未生成文件。");
    const slot = verifyInfo(data.buffer,sourceId);
    need(slot+16===identityAt,'车辆身份位置不匹配。');
    v.setBigUint64(16+slot, BigInt("0x"+vise.hashId(id)),true);
    need(await definitionDonor(data.buffer,id)===sourceId,'成品车辆定义的原始关联不符。');
    return data.buffer;
  }
  Object.assign(vise,{createVehicleInfo,verifyInfo,definitionDonor,checkAddonRig,addonDonors,supportsAddon});
})();
