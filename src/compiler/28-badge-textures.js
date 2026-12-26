// VISE v0.9.0 DGTX v2 ADD for the 1.0.2.1 vehicles pool. As in the
// established loose texture workflow the file has no physical pool offset.
// The loader assigns it a row when constructing the active vehicle pool.
(() => {
  'use strict';
  const V=globalThis.VW ||= {}, C=V.compiler ||= {};
  const SIZE=2048, PAGE=65536, HEADER=512, BAND=4194304, BYTES=4*BAND;
  const POOL=new TextEncoder().encode('data\\ttdb\\vehicles\\ttdb_vehicles.ttpf');
  const STOCK_LAST=0xfffecc003736089bn, RESERVED_LAST=0xffff56e7c92d3d03n;
  const MAX=0xffffffffffffffffn;
  const cache=new Map();
  function need(ok,reason){if(!ok)throw Error('车标贴图 · '+reason+'。')}
  function value(input){
    if(typeof input==='string'&&/^[a-f0-9]{16}$/i.test(input))input=BigInt('0x'+input);
    need(typeof input==='bigint'&&input>STOCK_LAST&&input<MAX,'纹理编号不属于车辆库的新增范围');
    return input;
  }
  // The pool's texture dictionary is in ascending name-key order. Use a
  // stable vehicle and artwork namespace, retaining valid JOAAT name tokens
  // and 64-bit identifiers. Keep the same reserved range for existing packages.
  function keys(id,revision=''){
    need(V.vise.validId(id)&&typeof revision==='string'&&/^[0-9a-f]{0,16}$/i.test(revision),'车型或图案版本不正确');
    const stem='vwb_'+id+'_'+(revision?revision.toLowerCase()+'_':'');
    if(cache.has(stem))return cache.get(stem);
    const entries=[];
    for(let i=0;i<1<<22;i++){
      const name=stem+i.toString(16);
      const key=BigInt('0x'+V.vise.hashId(name));
      if(key<=RESERVED_LAST||key===MAX||key===entries[0]?.key)continue;
      const token=parseInt(V.vise.metaKey(name),16);
      if(!token||token===entries[0]?.token)continue;
      entries.push(Object.freeze({name,key,token}));
      if(entries.length===2){
        const [color,normal]=entries.sort((a,b)=>a.key<b.key?-1:1);
        const result=Object.freeze({color,normal});
        if(cache.size>=64)cache.clear();
        cache.set(stem,result);
        return result;
      }
    }
    throw Error('无法为图集分配独立纹理编号，请更换图案版本。');
  }
  function bytes(a){
    if(a instanceof ArrayBuffer)return new Uint8Array(a);
    need(a instanceof Uint8Array||a instanceof Uint8ClampedArray,'需要 RGBA8 字节数据');
    return new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
  }
  function wordView(a){
    if(a.byteOffset%4)a=a.slice();
    return new Uint32Array(a.buffer,a.byteOffset,a.length/4);
  }
  // Native mode 0 uses rows of 128x128 tiles, with a specific bit pattern
  // within each tile. Four bytes per texel, 4 rows of tiles per 4 MiB band.
  // Each entry maps a physical pixel to its offset in a 2048-wide image.
  const stride=new Uint32Array(PAGE/4);
  for(let pos=0;pos<stride.length;pos++){
    let x=0,y=0;
    for(let bit=13;bit>=0;bit--){
      if('xxyyxyyxyxyxyx'[bit]==='x')x=x*2+((pos>>bit)&1);
      else y=y*2+((pos>>bit)&1);
    }
    stride[pos]=y*SIZE+x;
  }
  function encode({key,kind,rgba}){
    const src=bytes(rgba);
    need(src.length===BYTES,'需要 2048 × 2048 的完整图集');
    need(kind==='color'||kind==='normal','不支持该贴图通道');
    key=value(key);
    const result=new Uint8Array(HEADER+BYTES),d=new DataView(result.buffer);
    const set=(i,n)=>d.setUint32(i,n,true);
    set(0,0x58544744);set(4,2);set(8,2);set(12,PAGE);
    d.setBigUint64(16,key,true);
    set(24,(SIZE-1)|((SIZE-1)<<14));
    set(28,0x200001|((kind==='color'?29:28)<<3));
    set(40,BYTES);set(44,4);
    for(let i=0;i<4;i++)set(48+i*4,BAND);
    d.setUint16(176,POOL.length,true);result.set(POOL,178);
    const pixels=wordView(src),out=wordView(result.subarray(HEADER));
    let at=0;
    for(let y=0;y<SIZE;y+=128)for(let x=0;x<SIZE;x+=128){
      const base=y*SIZE+x;
      for(let i=0;i<stride.length;i++)out[at++]=pixels[base+stride[i]];
    }
    return result;
  }
  function inspect(input){
    const raw=bytes(input);
    need(raw.length===HEADER+BYTES,'图集文件长度错误');
    const data=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
    const u=i=>data.getUint32(i,true);
    need(u(0)===0x58544744&&u(4)===2&&u(8)===2&&u(12)===65536,'需要 DGTX v2 新增贴图');
    const key=value(data.getBigUint64(16,true));
    need(u(24)===0x01ffc7ff&&[0x2000e9,0x2000e1].includes(u(28))&&!u(32)&&!u(36),'纹理格式、尺寸或地址错误');
    need(u(40)===BYTES&&u(44)===4&&[48,52,56,60].every(i=>u(i)===BAND),'图集分块无效');
    need(!raw.subarray(64,176).some(Boolean)&&data.getUint16(176,true)===POOL.length&&
      POOL.every((v,i)=>v===raw[178+i])&&!raw.subarray(178+POOL.length,HEADER).some(Boolean),'需要固定的车辆贴图库路径和空白保留区');
    return {key,kind:u(28)===0x2000e9?'color':'normal'};
  }
  // Separate inverse, based on x/y bit lanes rather than the writer's table.
  function decode(input){
    const info=inspect(input);
    const src=wordView(bytes(input).subarray(HEADER));
    const result=new Uint32Array(SIZE*SIZE);
    const xx=new Uint32Array(SIZE);
    for(let x=0;x<SIZE;x++){
      xx[x]=((x>>>7)<<14)|(x&3)|((x&4)<<2)|((x&8)<<4)|((x&16)<<5)|((x&32)<<6)|((x&64)<<7);
    }
    for(let y=0;y<SIZE;y++){
      const row=((y>>>7)<<18)|((y&3)<<2)|((y&4)<<3)|((y&8)<<3)|((y&16)<<4)|((y&32)<<5)|((y&64)<<6);
      for(let x=0;x<SIZE;x++)result[y*SIZE+x]=src[row|xx[x]];
    }
    return {...info,rgba:new Uint8Array(result.buffer)};
  }
  C.badgeTextures={SIZE,RESERVED_LAST,keys,encode,inspect,decode};
})();
