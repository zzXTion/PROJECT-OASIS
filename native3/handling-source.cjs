'use strict';
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const catalog=require('./workshop.cjs').nativeCatalog;
const sizes=require('./handling-pages.json');
function readStock(dir){
  const f=fs.openSync(path.join(dir,'data.rpf'),'r');
  let pos=473280512;
  try{
    assert.equal(fs.fstatSync(f).size,481544304,'需要匹配的 1.0.2.1 data.rpf。');
    const bytes=Buffer.concat(sizes.map(length=>{
      const chunk=Buffer.alloc(length);
      assert.equal(fs.readSync(f,chunk,0,length,pos),length);
      pos+=Math.ceil(length/16)*16;
      return zlib.inflateSync(chunk,{maxOutputLength:65536});
    }));
    assert.equal(require('node:crypto').createHash('sha256').update(bytes).digest('hex'),catalog.stockDigest);
    return catalog.parse(Uint8Array.from(bytes));
  }finally{fs.closeSync(f)}
}
module.exports={readStock};
