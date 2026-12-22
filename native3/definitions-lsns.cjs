'use strict';
// Structural inspection only. Opaque section payloads are never interpreted,
// derived, re-encoded or copied into standalone resources.
const assert=require('node:assert/strict');
const types={'0000004a':'101','00000e4d':'10f','0000014f':'203','0000024f':'204','0000054f':'207'};
function descriptors(buffer,at=0){
  const n=buffer.readUInt32LE(at),entries={};
  assert(n<=64);
  let end=at+4+n*8;
  for(let j=0;j<n;j++){
    const type=buffer.readUInt32LE(at+4+8*j).toString(16),length=buffer.readUInt32LE(at+8+8*j);
    assert(!Object.hasOwn(entries,type)&&length>0&&length%16===0&&end+length<=buffer.length);
    entries[type]={at:end,length};end+=length;
  }
  return {at,end,entries};
}
function fieldNames(d){
  const found=new Set();
  function value(mode,b,pos){
    const q=mode.endsWith('4f'),v=q?b.readBigUInt64LE(pos):BigInt(b.readUInt32LE(pos));
    if(v!==0n&&v!==(q?0xffffffffffffffffn:0xffffffffn))found.add(types[mode]);
  }
  function step(b,t,recursion=0){
    assert(recursion<16&&b.length>=t.size);
    for(const [name,pos,mode,link] of t.fields){
      if(name==='00000100')continue;
      const code=mode.slice(-2);
      if(types[mode])value(mode,b,pos);
      if(code==='05')step(b.subarray(pos),d.type(link),recursion+1);
      if(code==='50'){
        const row=t.fields[parseInt(mode.slice(0,4),16)];
        if(row[2]!=='00000005')continue;
        const k=d.type(row[3]),n=parseInt(link,16);
        assert(pos+n*k.size<=t.size);
        for(let j=0;j<n;j++)step(b.subarray(pos+j*k.size),k,recursion+1);
      }
    }
  }
  for(const {tag,raw} of d.blocks){
    const t=d.type(tag);
    if(t){
      assert.equal(raw.length%t.size,0);
      for(let i=0;i<raw.length;i+=t.size)step(raw.subarray(i),t);
    }else if(tag==='0000004a')for(let i=0;i<raw.length;i+=4)value(tag,raw,i);
  }
  return Array.from(found).sort();
}
function audit(d){
  const {at,end,entries}=descriptors(d.raw,d.p(64));
  assert(!d.blocks.some(b=>b.at<end&&b.at+b.size>at));
  let headerPointers=0,scalarMatches=0;
  // A virtual page pointer is an aligned 64-bit value. Two incidental
  // 32-bit scalar values are in range in this build. Check their real type.
  for(let p=0;p+8<=d.raw.length;p+=8){
    if(p>=at&&p<end)continue;
    const q=d.p(p);
    if(q<at||q>=end||d.w(p+4)!==0)continue;
    if(p===64){headerPointers++;continue}
    const owner=d.blocks.find(b=>p>=b.at&&p<b.at+b.size);
    assert(owner,'Unexpected reference outside typed pools');
    const t=d.type(owner.tag);
    assert(t&&t.fields.some(r=>r[1]===(p-owner.at)%t.size&&r[2]==='0000004a'),'Unexpected LSNS reference');
    scalarMatches++;
  }
  assert.equal(headerPointers,1);
  const fields=fieldNames(d),sections=Object.keys(entries).sort();
  return {fields,sections,at,end,entries,scalarMatches,headerPointers};
}
module.exports={audit,descriptors,fieldNames};
