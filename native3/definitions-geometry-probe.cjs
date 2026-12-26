'use strict';
// Optional research-only input: a workspace-produced, already plain sports
// catalogue. Never touches the live archive, invokes an extractor or opens an
// executable. Only generic type descriptors are shared with the writer.
const fs=require('node:fs'),z=require('node:zlib'),assert=require('node:assert/strict');
const {parse,hx}=require('./definitions-probe.cjs');
function sample(file){
  const fd=fs.openSync(file,'r');
  try{
    function read(at,n){
      const b=Buffer.alloc(n);assert.equal(fs.readSync(fd,b,0,n,at),n);return b;
    }
    const d=read(0,176128),u=p=>d.readUInt32LE(p),w=p=>d.readUInt16LE(p);
    assert.equal(d.toString('ascii',0,4),'9FPR');assert.equal(u(36),1697);
    const start=25296,n=u(36);
    const desc=Array.from({length:7},(_,i)=>{
      const p=1344+24*i;return [u(p+8),u(p+12),w(p+16)];
    });
    assert.deepEqual(desc.map(r=>r[2]),[24,8,8,4,20,8,8]);
    const result=[];
    for(let i=0;i<n;i++){
      const slot=k=>{
        const [count,off,width]=desc[k],index=w(1536+i*14+k*2);
        if(index===65535)return;
        assert(index<count&&start+off+(index+1)*width<=d.length);
        return start+off+index*width;
      };
      const entry=slot(4);
      if(!entry||u(entry+16)!==11)continue;
      const len=u(entry),p=16*u(entry+12),size=u(entry+8)*16-16;
      assert(p>=176128&&len>0&&len<65536&&size>0&&size<65536&&slot(3));
      const packed=read(p+16,size);assert.equal(packed[0],120);
      const raw=z.inflateSync(packed,{maxOutputLength:len});assert.equal(raw.length,len);
      const parsed=parse(raw);assert.equal(parsed.w(parsed.p(64)),0);assert.equal(parsed.w(32),4);
      assert.equal(parsed.enums.length,0);assert.equal(parsed.types.length,8);
      result.push({key:hx(u(slot(3))),...parsed});
    }
    assert.equal(result.length,11);
    for(const row of result)assert.deepEqual(row.types,result[0].types);
    return result;
  }finally{fs.closeSync(fd)}
}
function schema(records){
  return {groups:{geometry:{types:records[0].types.map(t=>t.tag),enums:[],root:'ec238d86'}},
    types:Object.fromEntries(records[0].types.map(t=>['geometry_'+t.tag,t]))};
}
module.exports={sample,schema};
