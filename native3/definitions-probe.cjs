'use strict';
// Research only. Uses the project's indexed, ordinary zlib pages. No file writes.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const {createHash}=require('node:crypto'), assert=require('node:assert/strict');
require('../src/vise/01-contract.js');
require('../src/vise/04-stock-definitions.js');
const {addonIndex,metaKey,hashId}=globalThis.VW.vise;
const hx=x=>x.toString(16).padStart(8,'0'), hash=data=>createHash('sha256').update(data).digest('hex');
const paths={main:'GarageMainIndex.cs',hull:'GarageHullIndex.cs'};
const catalogs={stream:addonIndex};
for (const [kind,file] of Object.entries(paths)) {
  const txt=fs.readFileSync(path.join(__dirname,'..','desktop',file),'utf8');
  const matches=txt.matchAll(/\{"([a-z0-9_]+)",new Source\((\d+),"([a-f0-9]{64})",new int\[\]\{([\d,]+)\},new int\[\]\{([\d,]+)\}/g);
  const catalog=catalogs[kind]={};
  for(const [,id,pos,digest,pageString,owners] of matches) {
    const sizes=pageString.split(',').map(Number);
    const pages=[];for(let i=0;i<sizes.length;i+=2)pages.push(sizes.slice(i,i+2));
    catalog[id]=[Number(pos),0,pages,digest,owners.split(',').map(Number)];
  }
  assert.equal(Object.keys(catalog).length,98);
}
function load(fd,kind,id) {
  if(kind==='handling') {
    // The corresponding single-model PRD0 handling dictionary occupies the
    // 4096-byte aligned slot directly ahead of the indexed hull on 1.0.2.1.
    const buf=Buffer.alloc(4096);
    assert.equal(fs.readSync(fd,buf,0,4096,catalogs.hull[id][0]-4096),4096);
    const raw=zlib.inflateSync(buf,{maxOutputLength:65536});
    const row=parse(raw).block('b027d799');
    assert(row&&row.size===32&&row.raw.readBigUInt64LE(8)===BigInt('0x'+hashId(id)));
    return raw;
  }
  const [start,total,pages,digest]=catalogs[kind][id];
  let pos=start;
  const data=Buffer.concat(pages.map(([n,size])=>{
    const buf=Buffer.alloc(n);
    assert.equal(fs.readSync(fd,buf,0,n,pos),n);
    pos+=Math.ceil(n/16)*16;
    const raw=n===size?buf:zlib.inflateSync(buf,{maxOutputLength:size});
    assert.equal(raw.length,size);
    return raw;
  }));
  if(kind==='stream'){
    const header=Buffer.alloc(16);
    header.write('RSC8');header.writeUInt32LE(0x1f03,4);header.writeUInt32LE(total-16,8);header.writeUInt32LE(3,12);
    assert.equal(data.length+16,total);
    assert.equal(hash(Buffer.concat([header,data])),digest);
  }else assert.equal(hash(data),digest);
  return data;
}
function parse(raw) {
  const h=i=>raw.readUInt16LE(i),w=i=>raw.readUInt32LE(i),p=i=>w(i)-0x50000000;
  assert.equal(w(16),0x50524430);
  const table=(n,start,width,f)=>Array.from({length:n},(_,i)=>f(start+i*width,i));
  const types=table(h(72),p(40),32,i=>({
    tag:hx(w(i)),schema:hx(w(i+4)),flags:w(i+8),unknown:w(i+12),size:w(i+24),unk:h(i+28),
    fields:table(h(i+30),p(i+16),16,q=>[hx(w(q)),w(q+4),hx(w(q+8)),hx(w(q+12))])
  }));
  const enums=table(h(74),p(48),24,i=>({tag:hx(w(i)),schema:hx(w(i+4)),fields:table(w(i+16),p(i+8),16,q=>{
    assert.equal(w(q+12),0);return [Number(raw.readBigInt64LE(q)),hx(w(q+8))];
  })}));
  const blocks=table(h(76),p(56),16,(i,j)=>({slot:j+1,tag:hx(w(i)),size:w(i+4),at:p(i+8),raw:raw.subarray(p(i+8),p(i+8)+w(i+4))}));
  const type=tag=>types.find(t=>t.tag===tag);
  const block=tag=>blocks.find(t=>t.tag===tag);
  return {raw,types,enums,blocks,type,block,w,p,h};
}
function withPack(cb,game=process.env.VW_GAME) {
  assert(game,'Set VW_GAME to the 1.0.2.1 root directory');
  const fd=fs.openSync(path.join(game,'packs.rpf'),'r');
  try{
    assert.equal(fs.fstatSync(fd).size,4798213264);
    return cb((kind,id)=>parse(load(fd,kind,id)),Object.keys(addonIndex));
  } finally {fs.closeSync(fd)}
}
module.exports={withPack,parse,hx,metaKey,hashId,hash};
if (require.main===module) withPack((read,ids)=>{
  for (const kind of ['hull','stream','main']) {
    const vals=ids.map(id=>read(kind,id));
    const common=vals[0].blocks.filter(b=>vals.every(x=>x.block(b.tag))).map(b=>b.tag);
    const sets=parts=>new Set(vals.map(v=>hash(JSON.stringify(parts(v))))).size;
    console.log(kind,ids.length,'dictionaries',sets(v=>v.types),'schema sets',sets(v=>v.enums),'enum sets');
    console.log('common blocks',common.join(' '));
    for(const tag of common) {
      const counts=vals.map(v=>v.blocks.filter(b=>b.tag===tag).reduce((n,b)=>n+b.size,0)/(v.type(tag)?.size||1));
      console.log(tag,vals[0].type(tag)?.size||'primitive',Math.min(...counts),Math.max(...counts));
    }
  }
});
