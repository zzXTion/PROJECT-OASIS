// RSC8 append-only virtual and physical segments. Old bytes remain available to
// the skeleton, physics, wheel and material references that we do not relink.
(() => {
  'use strict';
  const V=globalThis.VW, mesh=V.compiler._drawable;
  const {check}=mesh;
  const align=(n,unit=16)=>Math.ceil(n/unit)*unit;
  const profiles=[
    [581328,205952,'3'],
    [424816,5911280,'29/28'],
    [369136,7248928,'31']
  ];
  mesh.resource=function resource({buffer,gpu,levels},donor) {
    const cpuSize=gpu.byteOffset-16;
    check(donor || profiles.some(([c,g,l])=>(cpuSize===c || cpuSize===c+128) &&
      gpu.byteLength===g && levels.map(x=>x.length).join('/')===l),
      '请使用已核验的底车三档模板或从原始 levels.rpf 提取 Phoenix。');
    const bytes=new Uint8Array(Math.min(cpuSize+4*1024*1024,32*1024*1024));
    bytes.set(new Uint8Array(buffer,16,cpuSize));
    const view=new DataView(bytes.buffer);
    const u16=i=>view.getUint16(i,true), u32=i=>view.getUint32(i,true);
    const word=(i,n)=>view.setUint16(i,n,true), dword=(i,n)=>view.setUint32(i,n,true);
    const long=(i,n)=>view.setBigUint64(i,BigInt(n),true), link=(i,p)=>long(i,0x50000000+p);
    const floats=(i,a)=>a.forEach((v,k)=>view.setFloat32(i+4*k,v,true));
    let used=cpuSize, physical=gpu.byteLength;
    const chunks=[];
    function ptr(i,n) {
      const p=u32(i)-0x50000000;
      check(u32(i+4)===0 && p>=0 && p%8===0 && p+n<=cpuSize,'模板指针超出系统段。');
      return p;
    }
    function alloc(n) {
      const p=align(used);
      used=p+n;
      check(used<=bytes.length,'模型元数据过多，请合并分件。');
      return p;
    }
    function clone(p,n) {
      check(p>=0 && p+n<=cpuSize,'模板记录不完整。');
      const i=alloc(n);
      bytes.copyWithin(i,p,p+n);
      return i;
    }
    function storage(sample,data) {
      const at=clone(sample,80);
      link(at+40,clone(ptr(sample+40,32),32));
      dword(at+8,data.length/4);
      const start=align(physical);
      physical=start+data.length;
      check(physical<128*1024*1024,'图形数据超出 128 MiB，请先减面。');
      chunks.push([start,data]);
      long(at+24,0x60000000+start);
      return at;
    }
    function pack() {
      const map=alloc(48);
      link(8,map);
      // One continuous page run in each segment, no short tail.
      bytes[map+8]=bytes[map+9]=1;
      const c=align(used,65536),g=align(physical,65536);
      check(16+c+g<=128*1024*1024,'生成的 ZFT 超出 128 MiB，请先减面。');
      const result=new Uint8Array(16+c+g), header=new DataView(result.buffer);
      [0x38435352,0x1f62,c|6,g|2].forEach((n,i)=>header.setUint32(i*4,n,true));
      result.set(bytes.subarray(0,used),16);
      result.set(new Uint8Array(buffer,gpu.byteOffset,gpu.byteLength),16+c);
      for(const [start,data] of chunks) result.set(data,16+c+start);
      return result.buffer;
    }
    return {bytes,u16,u32,word,dword,long,link,floats,ptr,alloc,clone,storage,pack};
  };
})();
