'use strict';
// 1.0.2.1 single-owner handlinginfo dictionary. Not a complete PSIN catalogue.
// The key/row maps use two 16-slot buckets with 7-bit control bytes.
// Their binary references are block IDs in the current dictionary, not addresses
// into another car or another process.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs').vise;
const {Dictionary,inspect,u,q,words,floats,hex}=require('./definitions-prd.cjs');
const {controls}=require('./definitions-schema.cjs');
const HANDLING='b027d799',TOP='00000101',INNER='00000103';
function identity(id){
  assert(V.validId(id)&&!V.reservedId(id),'expected private vehicle name');
  const key=parseInt(V.metaKey(id),16);
  assert(key&&key!==0xffffffff);
  return {owner:BigInt('0x'+V.hashId(id)),key};
}
function buckets(d,tag,stride) {
  const pool=d.add(tag,2*stride);
  for(let bucket=0;bucket<2;bucket++)pool.b.fill(128,bucket*stride,bucket*stride+16);
  return pool;
}
function putIndex(pool,stride,width,key) {
  const p=(key&128)?stride:0;
  const i=pool.b.subarray(p,p+16).indexOf(128);
  assert(i>=0,'binding bucket overflow');
  pool.b[p+i]=key&127;
  const at=p+16+width*i;
  u(pool.b,at,key);
  return at+8;
}
function writeData(b,at,values,shape) {
  assert(values.length===shape&&values.every(Number.isFinite),'invalid finite handling coefficients');
  for(let i=0;i<values.length;i++)b.writeDoubleLE(values[i],at+8*i);
  u(b,at+32,shape);
}
function binding(id,curves=controls) {
  const {owner,key}=identity(id);
  assert(Array.isArray(curves)&&curves.length===6);
  const d=new Dictionary('handling');
  const top=buckets(d,TOP,528),r=d.row(HANDLING),inner=buckets(d,INNER,7440);
  q(r,8,owner);words(r,16,[2,1]);q(r,24,top.slot);
  const offset=putIndex(top,528,32,key);
  words(top.b,offset,[2,6]);q(top.b,offset+8,inner.slot);top.b[offset+16]=1;
  for(let i=0;i<6;i++) {
    const {code,scalars,curves:rows}=curves[i],spec=controls[i];
    assert(code===spec.code&&scalars.length===8&&rows.length===10);
    const row=putIndex(inner,7440,464,code);
    u(inner.b,row,code);floats(inner.b,row+4,scalars);
    rows.forEach((v,j)=>writeData(inner.b,row+40+40*j,v,spec.curves[j].length));
  }
  const result=d.finish();
  inspectBinding(result,id);
  return result;
}
function readTable(b,stride,width) {
  assert.equal(b.length,2*stride);
  const records=new Map();
  for(let base=0;base<b.length;base+=stride){
    let end=false;
    for(let j=0;j<16;j++) {
      const tag=b[base+j],p=base+16+j*width,row=b.subarray(p,p+width);
      if(tag===128){assert(row.every(x=>x===0),'nonzero vacant binding');end=true;continue}
      const k=row.readUInt32LE(0);
      assert(!end&&k!==0&&(k&127)===tag&&(k&128?stride:0)===base&&!records.has(k));
      assert.equal(row.readUInt32LE(4),0);
      records.set(k,row.subarray(8));
    }
  }
  return records;
}
function inspectBinding(buffer,id){
  const {owner,key}=identity(id);
  const d=inspect('handling',buffer);
  assert.equal(d.rows.length,1);assert.equal(d.rows[0].tag,HANDLING);
  const row=d.rows[0].b;
  assert.equal(row.readBigUInt64LE(8),owner);
  assert.equal(row.readUInt32LE(16),2);assert.equal(row.readUInt32LE(20),1);
  const map=readTable(d.resolve(row.readBigUInt64LE(24),2,TOP).b,528,32);
  assert.equal(map.size,1);assert(map.has(key));
  const link=map.get(key);
  assert.equal(link.readUInt32LE(0),2);assert.equal(link.readUInt32LE(4),6);
  assert.equal(link.readBigUInt64LE(16),1n);
  const inner=readTable(d.resolve(link.readBigUInt64LE(8),2,INNER).b,7440,464);
  assert.equal(inner.size,6);
  for(const {code,curves} of controls){
    assert(inner.has(code));
    const b=inner.get(code);assert.equal(b.readUInt32LE(0),code);
    for(let j=0;j<8;j++)assert(Number.isFinite(b.readFloatLE(4+j*4)));
    assert.equal(b.readUInt32LE(36),0);
    for(let j=0;j<10;j++){
      const at=40+40*j,n=curves[j].length;
      for(let k=0;k<n;k++)assert(Number.isFinite(b.readDoubleLE(at+8*k)));
      assert(b.subarray(at+8*n,at+32).every(x=>!x));
      assert.equal(b.readBigUInt64LE(at+32),BigInt(n));
    }
    assert(b.subarray(440).every(x=>!x));
  }
  return {id,key,handlingKey:hex(key),owner:V.hashId(id),profiles:inner.size,structuralReadback:true,inGameVerified:false};
}
module.exports={binding,inspectBinding};
