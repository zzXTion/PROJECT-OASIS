// Phoenix 1.0.2.1 raw ZFT reader. No game payloads are included here.
// Locations & lengths: github.com/zexrox/vehicle-forge/blob/main/compiler/streams.json
(() => {
  "use strict";
  const V = globalThis.VW ||= {};
  const compiler = V.compiler ||= {};
  const tiers = [
    ["",[
      [72778575888,195531,524288,"d8618f3bfd72ea3a679da305acafa9c33c78a2b9244e1fdc4696e8a7850680fa"],
      [72778771424,17929,57040,"5fbc8186ea47e9c49bd6e3a308c7948e5c7105303f28341247914a72edee5a95"],
      [72778789360,83479,196608,"04fc751d64873df68e8f78b50c73d3f93ab0f32642fc334035ff8797e894d196"],
      [72778872848,4868,9344,"ee859a01a6517cd4ead3d0662b99b6d9f96aae47f81e552ce8e8ecc045fe9804"]
    ]],
    ["_mid",[
      [72793378832,107476,393216,"48ae0941a397b4ed8e867f0c8321bd00814f2a2a3a34c1a60934fafc7298435e"],
      [72793486320,6829,31600,"ace579034fd9a9bb1d66a766a7f3e63fe9bb630284b0d5175514c35b616b83b0"],
      [72793493152,2968867,5898240,"948d5d3eeafcc5c3ce1c3cd26083a7cdadd5c9c8b439cd57f051197b43166d1e"],
      [72796462032,6537,13040,"4237b38730397a581cf7e52824a2e24a21d96b88250e6527b26e7d54b941ce17"]
    ]],
    ["_hi",[
      [72786300944,98600,327680,"93174882de149221e0bcfbbba4f4ec63ced8ff2046efe06cdd05bca21c7db3ff"],
      [72786399552,8246,41456,"31a656dafb99f910629927977df128bf6c6aa65ce42f7e06e7e07b444798a231"],
      [72786407808,3466445,7208960,"786f2cbb06d7193e878ccaee842e453742890cc3386d2df3468ada73c7e1ea81"],
      [72789874256,20888,39968,"5d0ef773b1e5b9e0f18f7c02da0e2184836edd602f5bd0e02722ec1e58a39ea5"]
    ]]
  ];
  const source = "phoenix", virtualBase = 0x50000000;
  function need(ok,msg) { if(!ok) throw new Error(msg); }
  async function unpack(file,row) {
    const [at,stored,expected,digest] = row;
    const data = new Uint8Array(expected);
    let length = 0;
    try {
      const reader = file.slice(at,at+stored).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        if (length + value.length > expected) {await reader.cancel(); throw new Error();}
        data.set(value,length);
        length+=value.length;
      }
    } catch {
      throw new Error("Phoenix 模板读取失败。请选择 1.0.2.1 对应的原始 levels.rpf。");
    }
    need(length===expected,"Phoenix 模板分段被截断。");
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256",data));
    need(Array.from(hash,n=>n.toString(16).padStart(2,"0")).join("")===digest,
      "Phoenix 模板内容与受支持的本机版本不符。");
    return data;
  }
  function identify(data,original,requested,size) {
    const cpu = new DataView(data.buffer,16,size);
    function pointer(at,extent) {
      const ptr = cpu.getUint32(at,true)-virtualBase;
      need(cpu.getUint32(at+4,true)===0 && ptr>=0 && ptr+extent<=size,"模板指针不在原系统段内。");
      return ptr;
    }
    const map = pointer(8,10);
    need(cpu.getUint8(map+8)===2 && cpu.getUint8(map+9)===2,"Phoenix 模板分段数不符。");
    const second = pointer(16,32)+24, tagged = pointer(24,176)+168;
    const expected = new TextEncoder();
    function compare(at,label) {
      const target = expected.encode(label+"\0");
      const pos = pointer(at,target.length);
      need(target.every((n,i)=>cpu.getUint8(pos+i)===n),"Phoenix 模板内部身份不匹配。");
      return pos;
    }
    need(compare(168,original)===compare(second,original),"Phoenix 模板的名称引用不一致。");
    compare(tagged,original+".#ft");
    if (original===requested) return;
    // The extra area belongs to this writer, so no existing string is overwritten.
    for (const [slot,label,fields] of [[size,requested,[168,second]],[size+64,requested+".#ft",[tagged]]]) {
      const text = expected.encode(label+"\0");
      need(text.length<=64,"车辆名称过长。");
      data.set(text,16+slot);
      for (const field of fields) cpu.setBigUint64(field,BigInt(virtualBase+slot),true);
    }
  }
  async function templates(file,id) {
    need(id===source || !V.vise.reservedId(id),"请输入独立车辆名，或使用 phoenix 作为替换目标。");
    need(file && file.size===76155065056 && typeof file.slice==="function" &&
      (!file.name || file.name.toLowerCase()==="levels.rpf"),"请选择 1.0.2.1 对应的原始 levels.rpf，当前文件名或长度不符。");
    need(globalThis.crypto?.subtle && typeof DecompressionStream!=="undefined",
      "浏览器不支持本机解压或校验，请使用新版 Edge 或 Chrome。");
    const files=[];
    for (const [suffix,streams] of tiers) {
      const name = id+suffix;
      const cpuOriginal = streams[0][2]+streams[1][2], gpu = streams[2][2]+streams[3][2];
      const cpu = cpuOriginal + (id===source ? 0 : 128);
      need((cpu&15)===0 && (gpu&15)===0 && (cpu&65535)!==0,"不支持的模板对齐或分段边界。");
      const data = new Uint8Array(16+cpu+gpu);
      const head = new DataView(data.buffer,0,16);
      head.setUint32(0,0x52534338);
      head.setUint32(4,0x1f62,true);
      head.setUint32(8,cpu|6,true);
      head.setUint32(12,gpu|2,true);
      let pos=16;
      for (const [i,row] of streams.entries()) {
        if (i===2) pos=16+cpu;
        data.set(await unpack(file,row),pos);
        pos+=row[2];
      }
      identify(data,source+suffix,name,cpuOriginal);
      const result=new File([data],name+".zft",{type:"application/octet-stream",lastModified:0});
      const audit=await V.vise.probeResource(result);
      need(audit.count===295 && !audit.conflicts,"模板骨架回读失败。");
      V.native.fragment.layout(data.buffer);
      files.push(result);
    }
    return files;
  }
  compiler.templates=templates;
})();
