// Windows 1.0.2.1, PSIN vehiclehandling.zmt. No game data is bundled.
// Layout reference: github.com/zexrox/vehicle-forge/blob/main/compiler/handling_catalog.py
(() => {
  "use strict";
  const api = ((globalThis.VW ||= {}).handling ||= {});
  const baseCount = 1097, headerSize = 0x790, maxExtra = 256;
  const stockDigest = "4d7adac9aba0ed0e68e7f182caefe062a41176b8456ab84312cb376aaef8becd";
  const lengths = {
    7:36624, 20:5232, 62:16, 63:13328, 65:80704, 79:78984,
    86:177408, 93:115456, 96:22176, 105:144720, 111:68944, 112:5000
  };
  const align = n => Math.ceil(n / 16) * 16;
  const view = data => new DataView(data.buffer,data.byteOffset,data.byteLength);
  function bytes(data) {
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer,data.byteOffset,data.byteLength);
    throw new Error("请提供操控目录的二进制内容。");
  }
  function requireThat(ok, reason) {
    if (!ok) throw new Error(reason);
  }
  function identifier(id) {
    requireThat(typeof id === "string" && /^[a-z0-9_]{1,48}$/.test(id),
      "请填写 1–48 个小写英文字母、数字或下划线作为内部名。");
    const key = checksum(new TextEncoder().encode(id), false);
    requireThat(globalThis.VW.vise?.reservedId, "请先载入受支持的原车身份检查模块。");
    requireThat(key && !globalThis.VW.vise.reservedId(id), "请使用独立车型名称，不能修改原车记录。");
    return key;
  }
  function checksum(data, framed=true) {
    // The CHKS frame uses signed bytes and zeroes the two result fields.
    let n = framed ? 0x3fac7125 : 0;
    const bytes = framed ? new Int8Array(data.buffer,data.byteOffset,data.byteLength) : data;
    const zeroFrom = framed ? bytes.length - 12 : bytes.length;
    for (let i=0;i<bytes.length;i++) {
      const value = i >= zeroFrom && i < zeroFrom + 8 ? 0 : bytes[i];
      n = Math.imul(n + value,1025);
      n ^= n >>> 6;
    }
    n = Math.imul(n,9);
    return Math.imul(n ^ (n >>> 11),32769) >>> 0;
  }
  async function digest(data) {
    requireThat(globalThis.crypto?.subtle, "浏览器无法核对资源摘要，请使用支持本地安全上下文的浏览器。");
    const hash = await globalThis.crypto.subtle.digest("SHA-256",data);
    return Array.from(new Uint8Array(hash), n=>n.toString(16).padStart(2,"0")).join("");
  }
  function parse(raw) {
    const v = view(raw);
    if (raw.length >= 4 && v.getUint32(0) === 0x52534338)
      throw new Error("这是独立绑定文件。五项实值在 vehiclehandling.zmt 中，请改选该文件。");
    requireThat(raw.length >= 3811200 && raw.length < 8*1024*1024 && v.getUint32(0) === 0x5053494e,
      "请选择完整的 1.0.2.1 版 vehiclehandling.zmt。");
    const blocks = [];
    let pos = headerSize;
    for (let i=1;i<=120;i++) {
      pos = align(pos);
      const n = v.getUint32(12+(i-1)*16,true);
      requireThat(pos+n<=raw.length && n >= (lengths[i]||0), "操控目录分段不完整。");
      blocks[i] = raw.subarray(pos,pos+n);
      pos += n;
    }
    requireThat(pos === v.getUint32(4) && raw.length-pos === 82144 &&
      v.getUint32(raw.length-20) === 0x43484b53 &&
      v.getUint32(raw.length-12) === raw.length &&
      v.getUint32(raw.length-8) === checksum(raw), "操控目录长度或校验值异常，请重新提供未损坏的文件。");
    const count = view(blocks[62]).getUint16(8,true);
    requireThat(count>=baseCount && count<=baseCount+maxExtra && count*72===blocks[79].length,
      "当前仅支持 1,097 条原车记录及最多 256 条已编译的独立车型记录。");
    return {header:raw.subarray(0,headerSize),blocks,tail:raw.subarray(pos),count};
  }
  function encode({header,blocks,tail}) {
    const n = blocks.reduce((s,b)=>align(s)+b.length, headerSize);
    const out = new Uint8Array(n + tail.length);
    const v = view(out);
    out.set(header);
    v.setUint32(4,n);
    let pos = headerSize;
    blocks.forEach((block,i)=>{
      pos = align(pos);
      v.setUint32(12+(i-1)*16,block.length,true);
      out.set(block,pos);
      pos += block.length;
    });
    out.set(tail,n);
    v.setUint32(out.length-12,out.length);
    v.setUint32(out.length-8,checksum(out));
    return out;
  }
  async function stockOf(catalog) {
    // Strip only the documented per-car appendices and restore the original root.
    // Comparing the resulting digest excludes other revisions and changed stock cars.
    const blocks = catalog.blocks.map((block,i)=>block.subarray(0,lengths[i] ?? block.length));
    blocks[62] = blocks[62].slice();
    const root = view(blocks[62]);
    root.setBigUint64(0,7n,true);
    root.setUint16(8,baseCount,true);
    root.setUint16(10,baseCount,true);
    const stock = {header:catalog.header,blocks,tail:catalog.tail,count:baseCount};
    requireThat(await digest(encode(stock)) === stockDigest,
      "原厂操控表与已验证的 1.0.2.1 版本不同，已停止以保护其他车辆。");
    return stock;
  }
  api._catalog = {view,bytes,requireThat,identifier,digest,parse,encode,stockOf,baseCount,maxExtra,stockDigest};
})();
