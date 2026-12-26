'use strict';
// Offline diagnostics for numerical model identifiers. Only compares the
// usual CRC32 of selected whole words, in the +104 serialization order.
const assert=require('node:assert/strict');
const {crc32}=require('node:zlib');
const words=[64,28,16,20,24,28,0,4,8,12,32,36,40,44];
function wordSubsets(data,sk){
  const n=data.readUInt16LE(sk+108),table=data.readUInt32LE(sk+40)-0x50000000;
  assert(n>0&&n<=8192&&table>=0&&table+80*n<=data.length);
  const target=[96,100,104].map(k=>data.readUInt32LE(sk+k));
  const columns=Array.from({length:n},(_,i)=>words.map(at=>data.readUInt32LE(table+80*i+at)));
  const out=Buffer.alloc(n*56),matches={96:[],100:[],104:[]};
  for(let mask=1;mask<1<<words.length;mask++){
    const keep=[];
    for(let bit=0;bit<words.length;bit++)if(mask&(1<<bit))keep.push(bit);
    let cursor=0;
    for(const row of columns)for(const j of keep){
      out.writeUInt32LE(row[j],cursor);cursor+=4;
    }
    const value=crc32(out.subarray(0,cursor));
    target.forEach((id,j)=>{
      if(value===id)matches[96+4*j].push(keep.map(k=>words[k]));
    });
  }
  return {n,subsets:(1<<words.length)-1,matches};
}
async function study(game){
  const {compiler:C}=require('./workshop.cjs'),file=require('../tests/template-fixture.cjs').readLocal(game);
  const summary={};
  for(const id of ['trailerbaggage1','infernus2','thrax']){
    const [base]=await C.stockTemplates(file,id),d=Buffer.from(await base.arrayBuffer(),16);
    const ptr=at=>d.readUInt32LE(at)-0x50000000;
    summary[id]=wordSubsets(d,ptr(ptr(24)+24));
  }
  return summary;
}
if(require.main===module){
  study(process.env.VW_GAME).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(e);process.exitCode=1});
}
module.exports={study,wordSubsets};
