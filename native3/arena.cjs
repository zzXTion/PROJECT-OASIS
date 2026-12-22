'use strict';
const assert=require('node:assert/strict');
function align(n,a=16){return Math.ceil(n/a)*a}
class Arena {
  constructor(cap=16*1024*1024) {
    this.bytes=new Uint8Array(cap);
    this.view=new DataView(this.bytes.buffer);
    this.used=512;
    this.gpu=[];this.physical=0;
    for(const name of ['alloc','link','long','word','dword','floats','string','storage','physicalData','pack'])this[name]=this[name].bind(this);
  }
  alloc(n,a=16){
    assert(Number.isSafeInteger(n)&&n>=0&&Number.isSafeInteger(a)&&a>0);
    const p=align(this.used,a);
    assert(p+n<=this.bytes.length,'CPU resource too large');
    this.used=p+n;return p;
  }
  link(at,p){assert(Number.isSafeInteger(p)&&p>=0&&p<this.used);this.long(at,0x50000000+p)}
  long(at,n){this.view.setBigUint64(at,BigInt(n),true)}
  word(at,n){this.view.setUint16(at,n,true)}
  dword(at,n){this.view.setUint32(at,n,true)}
  floats(at,vs){vs.forEach((v,i)=>{assert(Number.isFinite(v));this.view.setFloat32(at+4*i,v,true)})}
  string(text){assert(typeof text==='string'&&!text.includes('\0'));const s=Buffer.from(text+'\0'),at=this.alloc(s.length,1);this.bytes.set(s,at);return at}
  physicalData(bytes,alignment=16){
    assert(bytes instanceof Uint8Array);
    const p=align(this.physical,alignment);
    this.physical=p+bytes.length;
    assert(this.physical<=128*1024*1024);
    this.gpu.push([p,bytes]);return p;
  }
  storage(sample,bytes){throw Error('Storage requires a generated vertex descriptor')}
  pack(){
    const map=this.alloc(48); this.link(8,map);
    this.bytes[map+8]=this.bytes[map+9]=1;
    const cpu=align(this.used,65536),gpu=align(Math.max(1,this.physical),65536);
    assert(16+cpu+gpu<=128*1024*1024);
    const raw=new Uint8Array(16+cpu+gpu),h=new DataView(raw.buffer);
    [0x38435352,0x1f62,cpu|6,gpu|2].forEach((n,i)=>h.setUint32(4*i,n,true));
    raw.set(this.bytes.subarray(0,this.used),16);
    for(const [at,data] of this.gpu)raw.set(data,16+cpu+at);
    return raw.buffer;
  }
}
module.exports={Arena,align};
