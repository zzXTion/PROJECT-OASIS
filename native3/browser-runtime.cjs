'use strict';
// This file is a browser-only primitive layer, scoped inside the static bundle.
// It must not replace Buffer or expose require on the page.
function assert(ok,message){
  if(!ok)throw new Error(message||'原生车辆数据未通过检查');
}
assert.ok=assert;
assert.equal=assert.strictEqual=(a,b,msg)=>assert(Object.is(a,b),msg||('数据不匹配 '+String(a)+' / '+String(b)));
assert.notEqual=assert.notStrictEqual=(a,b,msg)=>assert(!Object.is(a,b),msg||'数据意外相同');
function same(a,b){
  if(Object.is(a,b))return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
  if(Object.getPrototypeOf(a)!==Object.getPrototypeOf(b))return false;
  if(a instanceof Uint8Array)return a.length===b.length&&a.every((v,i)=>v===b[i]);
  if(a instanceof Set)return a.size===b.size&&Array.from(a).every(x=>b.has(x));
  if(a instanceof Map)return a.size===b.size&&Array.from(a).every(([k,v])=>b.has(k)&&same(b.get(k),v));
  if(a instanceof ArrayBuffer)return same(new Uint8Array(a),new Uint8Array(b));
  if(Array.isArray(a)&&a.length!==b.length)return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
}
assert.deepEqual=assert.deepStrictEqual=(a,b,msg)=>assert(same(a,b),msg||'读取结果与写入数据不一致');
assert.fail=msg=>assert(false,msg);
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{ignoreBOM:true});
function encode(text,encoding='utf8'){
  if(encoding==='utf8'||encoding==='utf-8')return encoder.encode(text);
  if(encoding==='ascii'||encoding==='latin1'){
    const out=new Uint8Array(text.length);
    for(let i=0;i<text.length;i++)out[i]=text.charCodeAt(i)&255;
    return out;
  }
  if(encoding==='hex'){
    assert(/^(?:[a-f0-9]{2})*$/i.test(text),'无效的十六进制字节串');
    const out=new Uint8Array(text.length/2);
    for(let i=0;i<out.length;i++)out[i]=parseInt(text.slice(2*i,2*i+2),16);
    return out;
  }
  if(encoding==='base64')return Uint8Array.from(atob(text),c=>c.charCodeAt(0));
  throw Error('未支持的文本编码 '+encoding);
}
const cap=n=>{assert(Number.isSafeInteger(n)&&n>=0&&n<=536870912,'缓冲区大小超限');return n};
class Buffer extends Uint8Array {
  static alloc(n,byte=0){const b=new Buffer(cap(n));if(byte)b.fill(byte);return b}
  static isBuffer(b){return b instanceof Buffer}
  static from(v,offset,bytes){
    if(v instanceof ArrayBuffer)return new Buffer(v,offset,bytes);
    if(typeof v==='string')return new Buffer(encode(v,offset));
    assert(ArrayBuffer.isView(v)||Array.isArray(v),'期望二进制数组');
    return new Buffer(v);
  }
  static byteLength(s,e){return typeof s==='string'?encode(s,e).length:s.byteLength}
  static concat(list,n=list.reduce((size,b)=>size+b.byteLength,0)){
    const output=Buffer.alloc(n);
    let at=0;for(const b of list){
      assert(b instanceof Uint8Array);
      if(at>=n)break;
      output.set(b.subarray(0,n-at),at);at+=b.length;
    }
    return output;
  }
  slice(begin,end){return this.subarray(begin,end)}
  copy(target,offset=0,start=0,end=this.length){
    assert(target instanceof Uint8Array&&Number.isInteger(offset)&&offset>=0&&Number.isInteger(start)&&start>=0&&start<=this.length);
    const span=Math.max(0,Math.min(target.length-offset,Math.min(end,this.length)-start));
    if(span)target.set(this.subarray(start,start+span),offset);
    return span;
  }
  equals(other){return other instanceof Uint8Array&&other.length===this.length&&this.every((n,i)=>n===other[i])}
  write(text,offset=0,length,encoding){
    if(typeof offset==='string'){encoding=offset;offset=0}
    if(typeof length==='string'){encoding=length;length=undefined}
    assert(Number.isSafeInteger(offset)&&offset>=0&&offset<=this.length);
    const data=encode(text,encoding),n=Math.min(length??data.length,data.length,this.length-offset);
    assert(n>=0);this.set(data.subarray(0,n),offset);return n;
  }
  toString(encoding='utf8',start=0,end=this.length){
    const view=this.subarray(Math.max(0,start),Math.max(0,end));
    if(encoding==='utf8'||encoding==='utf-8')return decoder.decode(view);
    if(encoding==='hex')return Array.from(view,x=>x.toString(16).padStart(2,'0')).join('');
    const ascii=encoding==='ascii';
    assert(ascii||encoding==='latin1'||encoding==='base64','不支持的二进制文本编码');
    let out='';
    for(let i=0;i<view.length;i+=8192){
      const chunk=view.subarray(i,i+8192);
      out+=String.fromCharCode(...(ascii?chunk.map(x=>x&127):chunk));
    }
    return encoding==='base64'?btoa(out):out;
  }
}
// A DataView over the exact span matters for a nested ZFT or PRD subarray.
const views=new WeakMap();
function view(b){
  if(!views.has(b))views.set(b,new DataView(b.buffer,b.byteOffset,b.byteLength));
  return views.get(b);
}
for(const [name,kind,width] of [
  ['UInt8','Uint8',1],['Int8','Int8',1],['UInt16','Uint16',2],['Int16','Int16',2],
  ['UInt32','Uint32',4],['Int32','Int32',4],['BigUInt64','BigUint64',8],['BigInt64','BigInt64',8],
  ['Float','Float32',4],['Double','Float64',8]
]){
  for(const suffix of width===1?['']:['LE','BE']){
    const little=suffix!=='BE';
    Buffer.prototype['read'+name+suffix]=function(p=0){
      assert(Number.isSafeInteger(p)&&p>=0);
      return view(this)['get'+kind](p,little);
    };
    Buffer.prototype['write'+name+suffix]=function(v,p=0){
      assert(Number.isSafeInteger(p)&&p>=0);
      if(kind.endsWith('64')&&kind.startsWith('Big')){
        assert(typeof v==='bigint'&&(kind==='BigUint64'?BigInt.asUintN(64,v):BigInt.asIntN(64,v))===v,'64 位整数越界');
      }else if(!kind.startsWith('Float')){
        const unsigned=kind.startsWith('Uint'),limit=2**(8*width-Number(!unsigned));
        assert(Number.isInteger(v)&&v>=(unsigned?0:-limit)&&v<limit,'整数越界');
      }
      view(this)['set'+kind](p,v,little);return p+width;
    };
  }
}
const crcTable=Uint32Array.from({length:256},(_,byte)=>{
  let n=byte;
  for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);
  return n>>>0;
});
function crc32(bytes,seed=0){
  if(typeof bytes==='string')bytes=encoder.encode(bytes);
  assert(bytes instanceof Uint8Array);
  let c=(seed^0xffffffff)>>>0;
  for(let i=0;i<bytes.length;i++)c=(c>>>8)^crcTable[(c^bytes[i])&255];
  return (c^0xffffffff)>>>0;
}
