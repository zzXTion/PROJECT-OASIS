'use strict';
// Read-only CPU fragment fixture for physics tests. The caller supplies
// a bounded levels archive reader. No catalogue generation or writes.
const assert=require('node:assert/strict');
const {inflateSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const {stockIndex}=require('../native3/workshop.cjs').compiler;

async function cpu(levels,id,tier){
  const [count,blocks]=stockIndex[id][tier],pages=[];
  for(const [start,length,raw,digest] of blocks.slice(0,count)){
    const compressed=await levels.slice(start,start+length).arrayBuffer();
    assert.equal(compressed.byteLength,length);
    const page=inflateSync(compressed,{maxOutputLength:raw});
    assert.equal(page.length,raw);
    assert.equal(createHash('sha256').update(page).digest('hex'),digest,
      id+' CPU block mismatch at tier '+tier+', offset '+start);
    pages.push(page);
  }
  const data=Buffer.concat(pages),fragment=Buffer.alloc(16+data.length+128);
  [0x38435352,0x1f62,data.length|6,130].forEach((value,i)=>fragment.writeUInt32LE(value,4*i));
  data.copy(fragment,16);
  return fragment.buffer;
}
module.exports={cpu};
