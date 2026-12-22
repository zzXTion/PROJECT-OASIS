// The application reads only the fixed, regular zlib streams in the supported
// local data.rpf layout. Reject a different layout. Never mutate game files.
(() => {
  "use strict";
  const api = globalThis.VW.handling;
  const {view,bytes,requireThat,identifier,digest,stockDigest} = api._catalog;
  const fromStock = api._fromStock;
  const offset = 473280512;
  // Compressed sizes measured on the validated build. Blocks align to 16 bytes.
  const packed = [
    7503,2705,2801,14174,8968,808,3028,2341,4457,1838,
    2130,1419,4543,874,762,797,709,692,710,731,
    796,932,1879,1507,2435,1432,623,638,633,636,
    627,655,625,620,654,634,628,336,1493,2942,
    3980,6558,5495,8538,6100,5865,5480,5333,4120,3734,
    4548,6397,5288,5734,6480,7561,9362,44446,10102
  ];
  async function create(file,modelId,values={}) {
    identifier(modelId);
    requireThat(file && typeof file.slice === "function" &&
      (!file.name || file.name.toLowerCase()==="data.rpf") && file.size===481544304,
      "请选择本机游戏 1.0.2.1 的原始 data.rpf，文件名或长度与已验证版本不符。");
    requireThat(typeof DecompressionStream!=="undefined",
      "当前浏览器不支持内置解压，请改用较新版本的 Edge 或 Chrome。");
    const raw = new Uint8Array(3811200);
    let p = offset, j = 0;
    for (const length of packed) {
      const chunk = file.slice(p,p+length);
      let used = 0;
      try {
        const reader = chunk.stream().pipeThrough(new DecompressionStream("deflate")).getReader();
        while (true) {
          const {value,done} = await reader.read();
          if (done) break;
          used += value.length;
          if (used>65536 || j+value.length>raw.length) {
            await reader.cancel();
            throw new Error();
          }
          raw.set(value,j);
          j+=value.length;
        }
      } catch {
        throw new Error("无法读取受支持的原厂操控表，请检查游戏版本和文件完整性。");
      }
      p += Math.ceil(length/16)*16;
    }
    requireThat(j===raw.length && await digest(raw)===stockDigest,
      "操控表与支持的版本不匹配，未创建文件。");
    return fromStock(raw,modelId,values);
  }

  async function inspectBinding(buffer,modelId) {
    const key = identifier(modelId), raw = bytes(buffer);
    requireThat(raw.length===17856,"独立绑定文件长度错误。");
    const header = view(raw), data = raw.slice(16), v = view(data);
    requireThat(header.getUint32(0)===0x52534338 && header.getUint32(4,true)===0x1f03 &&
      header.getUint32(8,true)===17840 && header.getUint32(12,true)===3,
      "独立绑定文件不是支持的 RSC8 格式。");
    const slot = 14976 + (key & 128 ? 528 : 0);
    requireThat(data[slot]===(key & 127) && v.getUint32(slot+16,true)===key,
      "独立绑定文件不属于当前车型。");
    const original = 14976+528;
    const copy = data.slice(slot+16,slot+48);
    data[slot] = 128;
    data.fill(0,slot+16,slot+48);
    requireThat(data[original]===128 && data.subarray(original+16,original+48).every(n=>!n),
      "独立绑定包含额外条目。");
    data[original] = 0x831a21d5 & 127;
    data.set(copy,original+16);
    v.setUint32(original+16,0x831a21d5,true);
    requireThat(await digest(data)==="b557fd1a32d332aa91acda45444fd41a4e16cbb54eba9a70c1bfd16eebdd0daa",
      "独立绑定与已验证的 Phoenix 模板不符。");
    return {modelId,key,source:"Phoenix"};
  }
  async function createBinding(file,modelId,sourceId='phoenix') {
    requireThat(sourceId==='phoenix','独立操控绑定只支持 Phoenix。此参考车应保留原厂操控。');
    const key = identifier(modelId);
    requireThat(file && typeof file.slice==="function" &&
      (!file.name || file.name.toLowerCase()==="packs.rpf") && file.size===4798213264,
      "请选择本机游戏 1.0.2.1 的原始 packs.rpf。");
    requireThat(typeof DecompressionStream!=="undefined","浏览器不支持内置解压。");
    let source;
    try {
      const slice = file.slice(190263312,190263312+2415);
      const stream = slice.stream().pipeThrough(new DecompressionStream("deflate"));
      source = new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      throw new Error("无法读取原车的操控绑定模板，请核对 packs.rpf 版本。");
    }
    requireThat(source.length===17840 && await digest(source)==="b557fd1a32d332aa91acda45444fd41a4e16cbb54eba9a70c1bfd16eebdd0daa",
      "仅支持已验证的 Phoenix 操控绑定，当前文件不匹配。");
    const out = new Uint8Array(17856);
    const h = view(out), v = view(source);
    h.setUint32(0,0x52534338);
    h.setUint32(4,0x1f03,true);
    h.setUint32(8,17840,true);
    h.setUint32(12,3,true);
    const donor = 14976+528, dest = 14976+(key&128?528:0);
    const entry = source.slice(donor+16,donor+48);
    source[donor]=128;
    source.fill(0,donor+16,donor+48);
    source[dest]=key&127;
    source.set(entry,dest+16);
    v.setUint32(dest+16,key,true);
    out.set(source,16);
    await inspectBinding(out,modelId);
    return out.buffer;
  }
  Object.assign(api,{create,inspectBinding,createBinding});
  delete api._catalog;
  delete api._fromStock;
})();
