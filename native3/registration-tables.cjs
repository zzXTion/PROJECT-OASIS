'use strict';
// Offline reader/writer for shared PSIN catalogues only. All mutations target
// private buffers; no write path is opened, including in the game's directory.
const assert=require('node:assert/strict');
const {index,open}=require('./registration-source.cjs');
const {descriptors}=require('./definitions-lsns.cjs');
const align=n=>Math.ceil(n/16)*16;
const hex=n=>n.toString(16).padStart(8,'0');
const addr=(i,p=0)=>(BigInt(p)<<20n)+BigInt(i);
const pair=n=>BigInt(n)*0x100000001n;
async function sha(bytes){
  return Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
}
async function openFile(file,[filename,size,at,groups,total,digest,packedDigest]){
  assert(file&&file.size===size&&typeof file.slice==='function',filename+' 与受支持的 1.0.2.1 版本不匹配。');
  const length=groups.reduce((n,x)=>align(n)+Math.abs(x),0);
  const packed=Buffer.from(await file.slice(at,at+length).arrayBuffer());
  assert.equal(packed.length,length);assert.equal(await sha(packed),packedDigest,filename+' 片段校验失败。');
  let pos=0,offset=0;
  const raw=Buffer.alloc(total);
  for(const x of groups){
    const b=packed.subarray(pos,pos+Math.abs(x)),n=Math.min(65536,total-offset);
    const part=x<0?b:globalThis.fflate.unzlibSync(b,{out:new Uint8Array(n+1)});
    assert.equal(part.length,n,filename+' 解压片段长度异常。');
    raw.set(part,offset);offset+=n;
    pos+=align(b.length);
  }
  assert.equal(offset,total);assert.equal(await sha(raw),digest,filename+' 解压内容校验失败。');
  return raw;
}
function vehicleContent(game){
  return typeof game==='string'?open(game,index.vehiclecontent):openFile(game.packs,index.vehiclecontent);
}
function componentSource(game,file){
  assert(Object.hasOwn(index,file)&&file!=='vehiclecontent','Unknown vehicle class');
  return typeof game==='string'?open(game,index[file]):openFile(game.levels,index[file]);
}
function checksum(data) {
  // Same signed-byte, framed PSIN checksum as GarageCatalog.cs.
  let h=0x3fac7125;
  for(let i=0;i<data.length;i++){
    const byte=i>=data.length-12&&i<data.length-4?0:data.readInt8(i);
    h=Math.imul(h+byte,1025);h^=h>>>6;
  }
  h=Math.imul(h,9);return Math.imul(h^(h>>>11),32769)>>>0;
}
function parse(data) {
  assert(Buffer.isBuffer(data)&&data.length>=100);
  const sections={};let cursor=0;
  for(const name of ['PSIN','LSCH','LENM','LSNS','LGID','LRSC','CHKS']){
    assert.equal(data.toString('ascii',cursor,cursor+4),name);
    const n=data.readUInt32BE(cursor+4);
    assert(n>=8&&cursor+n<=data.length);
    sections[name]=data.subarray(cursor+8,cursor+n);cursor+=n;
  }
  assert.equal(cursor,data.length);assert.equal(sections.CHKS.length,12);
  assert.equal(data.toString('ascii',cursor-4),'zppp');
  assert.equal(data.readUInt32BE(cursor-12),data.length);
  assert.equal(data.readUInt32BE(cursor-8),checksum(data));
  assert.equal(descriptors(sections.LSNS).end,sections.LSNS.length,'invalid LSNS directory');
  const end=data.readUInt32BE(4),blocks=[null],tags={};
  let pos=8;
  while(pos+16<=end&&data.readBigUInt64LE(pos+8)===0xaaaaaaaaaaaaaaaan){
    const tag=hex(data.readUInt32LE(pos)),length=data.readUInt32LE(pos+4);
    assert(length>0&&!tags[tag]);tags[tag]=blocks.length;
    blocks.push({tag,length});pos+=16;
  }
  const start=align(pos);pos=start;
  for(const b of blocks.slice(1)){
    b.pos=pos;b.data=data.subarray(pos,pos+b.length);pos+=align(b.length);
  }
  assert.equal(pos,end);
  function resolve(ref,tag,n){
    const i=Number(ref&0xfffffn),off=Number(ref>>20n),block=blocks[i];
    assert(block&&block.tag===tag&&off+n<=block.length,'cross-reference '+tag);
    return block.data.subarray(off,off+n);
  }
  return {data,start,end,sections,blocks,tags,resolve};
}
function encode(table,pools) {
  const {data,start,end,blocks}=table;
  assert.equal(pools.length,blocks.length);
  const stop=pools.slice(1).reduce((n,b)=>n+align(b.length),start);
  const out=Buffer.alloc(stop+data.length-end);
  data.copy(out,0,0,start);out.writeUInt32BE(stop,4);
  let p=start;
  for(let i=1;i<pools.length;i++){
    const block=pools[i];
    out.writeUInt32LE(block.length,12+16*(i-1));block.copy(out,p);p+=align(block.length);
  }
  assert.equal(p,stop);data.copy(out,stop,end);
  out.writeUInt32BE(out.length,out.length-12);out.writeUInt32BE(checksum(out),out.length-8);
  const reread=parse(out);
  assert(reread.sections.LSNS.equals(table.sections.LSNS),'shared LSNS changed');
  for(let i=1;i<pools.length;i++){
    assert.equal(reread.blocks[i].tag,blocks[i].tag);assert(reread.blocks[i].data.equals(pools[i]));
  }
  return out;
}
module.exports={vehicleContent,componentSource,parse,encode,sha,addr,pair,hex};
