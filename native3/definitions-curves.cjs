'use strict';
// Reduce 98 individual models to a generic, editable curve set.
// This is separate from the global vehiclehandling PSIN data and cannot
// substitute for game measurements of a newly authored model.
const assert=require('node:assert/strict');
const {metaKey,hashId}=require('./definitions-probe.cjs');
function readCurves(d,id){
  const root=d.block('b027d799').raw,table=d.block('00000101').raw,samples=d.block('00000103').raw;
  const key=parseInt(metaKey(id),16),slot=key&128?528:0;
  assert.equal(root.readBigUInt64LE(8),BigInt('0x'+hashId(id)));
  assert.equal(root.readUInt32LE(16),2);
  assert.equal(root.readBigUInt64LE(24),BigInt(d.block('00000101').slot));
  assert.equal(table[slot],key&127);
  assert.equal(table.readUInt32LE(slot+16),key);
  assert.equal(table.readUInt32LE(slot+24),2);
  assert.equal(table.readUInt32LE(slot+28),6);
  const ptr=table.readBigUInt64LE(slot+32);
  assert.equal(Number(ptr&0xfffffn),d.block('00000103').slot);
  const start=Number(ptr>>20n);
  assert(start+14880<=samples.length);
  const rows=[];
  for(let bucket=0;bucket<2;bucket++) {
    const p=start+7440*bucket;
    for(let i=0;i<16;i++){
      const k=p+16+i*464,code=samples.readUInt32LE(k);
      if(samples[p+i]===128)continue;
      assert.equal(samples[p+i],code&127);assert.equal((code>>7)&1,bucket);
      const b=samples.subarray(k+8,k+464);
      assert.equal(b.readUInt32LE(0),code);
      const scalars=Array.from({length:8},(_,j)=>b.readFloatLE(4+4*j));
      const curves=Array.from({length:10},(_,j)=>{
        const n=b.readUInt32LE(40+40*j+32);assert(n<=4);
        return Array.from({length:n},(_,a)=>b.readDoubleLE(40+40*j+8*a));
      });
      assert(b.subarray(440).every(x=>x===0));
      rows.push({code,scalars,curves});
    }
  }
  assert.equal(rows.length,6);
  return rows;
}
function aggregate(ds,ids){
  const rows=ds.map((d,i)=>readCurves(d,ids[i]));
  const median=values=>{
    assert(values.length===98&&values.every(Number.isFinite));values.sort((a,b)=>a-b);
    return +((values[48]+values[49])/2).toPrecision(7);
  };
  return rows[0].map(({code,scalars,curves},i)=>{
    const section=rows.map(group=>group[i]);
    assert(section.every(r=>r.code===code));
    return {code,scalars:scalars.map((_,j)=>median(section.map(r=>r.scalars[j]))),
      curves:curves.map((curve,j)=>{
        assert(section.every(r=>r.curves[j].length===curve.length));
        return curve.map((_,k)=>median(section.map(r=>r.curves[j][k])));
      })};
  });
}
module.exports={aggregate,readCurves};
