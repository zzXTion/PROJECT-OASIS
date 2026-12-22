'use strict';
// Strict experimental PRD0 / resource version 122 writer.
// No donor bytes, game archive access, relocations copied from another vehicle or installation.
const assert=require('node:assert/strict');
const {groups,types,enums}=structuredClone(require('./definitions-schema.cjs'));
// Additional trusted authoring modules may describe new dictionary families.
// A common structure must have exactly the same layout for every family.
function registerSchema(extra){
  const additions=[];
  for(const [table,items] of [[types,extra.types],[enums,extra.enums],[groups,extra.groups]]){
    for(const [tag,entry] of Object.entries(items||{})){
      assert(/^[a-z0-9_]{1,48}$/.test(tag)&&!Object.hasOwn(Object.prototype,tag));
      if(Object.hasOwn(table,tag))assert.deepEqual(table[tag],entry,'conflicting schema '+tag);
      else additions.push([table,tag,structuredClone(entry)]);
    }
  }
  for(const [table,tag,row] of additions)table[tag]=row;
}
const align=n=>Math.ceil(n/16)*16;
const hex=n=>n.toString(16).padStart(8,'0');
const B=0x50000000, DICT='d25ffb01', ENTRIES='00000007';
const VIRTUAL=0x100000;
const schema=(kind,tag)=>types[kind+'_'+tag]||types[tag];
function u(b,p,v){b.writeUInt32LE(v,p)}
function q(b,p,v){b.writeBigUInt64LE(BigInt(v),p)}
function w(b,p,v){b.writeUInt16LE(v,p)}
function f(b,p,v){assert(Number.isFinite(Math.fround(v)));b.writeFloatLE(v,p)}
function words(b,p,values){values.forEach((v,i)=>u(b,p+4*i,v))}
function floats(b,p,values){values.forEach((v,i)=>f(b,p+4*i,v))}
function array(b,p,count,ref,short=false){
  assert(Number.isSafeInteger(ref)&&ref>0&&Number.isInteger(count)&&count>0&&count<65536);
  if(short){q(b,p,ref);w(b,p+8,count);w(b,p+10,count)}
  else{u(b,p,count);u(b,p+4,count);q(b,p+8,ref)}
}
function describe(kind,n){
  const t=groups[kind].types.map(tag=>schema(kind,tag)),e=groups[kind].enums.map(tag=>enums[kind+'_'+tag]||enums[tag]);
  const td=128+16*n,ed=td+32*t.length;
  let at=align(ed+24*e.length);
  const descSize=at+16+t.concat(e).reduce((sum,r)=>sum+16*r.fields.length,0);
  assert(descSize<=1048576);
  const meta=Buffer.alloc(descSize);
  q(meta,8,B+96);u(meta,16,0x50524430);u(meta,20,122);
  q(meta,40,B+td);if(e.length)q(meta,48,B+ed);q(meta,56,B+128);
  w(meta,72,t.length);w(meta,74,e.length);w(meta,76,n);
  meta[104]=1; // one aligned virtual run, never GPU pages
  t.forEach((r,i)=>{
    const p=td+i*32;
    words(meta,p,[parseInt(r.tag,16),parseInt(r.schema,16),r.flags,r.unknown]);
    q(meta,p+16,B+at);u(meta,p+24,r.size);w(meta,p+28,r.unk);w(meta,p+30,r.fields.length);
    for(const [key,offset,mode,link] of r.fields){
      words(meta,at,[parseInt(key,16),offset,parseInt(mode,16),parseInt(link,16)]);
      at+=16;
    }
  });
  e.forEach((r,i)=>{
    const p=ed+i*24;
    words(meta,p,[parseInt(r.tag,16),parseInt(r.schema,16)]);q(meta,p+8,B+at);u(meta,p+16,r.fields.length);
    for(const [value,key] of r.fields){
      meta.writeBigInt64LE(BigInt(value),at);u(meta,at+8,parseInt(key,16));at+=16;
    }
  });
  // The per-file LSNS payload is not a reusable schema. Emit an empty list.
  q(meta,64,B+at);at+=16;
  return meta.subarray(0,at);
}
class Dictionary {
  constructor(kind){this.kind=kind;this.parts=[];this.records=[]}
  add(tag,bytes,isRecord=false){
    if(typeof tag==='number')tag=hex(tag);
    assert(!this.parts.some(o=>o.tag===tag),'one typed pool per tag');
    const b=typeof bytes==='number'?Buffer.alloc(bytes):bytes;
    assert(Buffer.isBuffer(b)&&b.length>0);
    const slot=this.parts.push({tag,b});
    const t=schema(this.kind,tag);
    if(t)assert.equal(b.length%t.size,0);
    if(isRecord)for(let i=0;i<b.length;i+=t.size)this.records.push(slot+i*VIRTUAL);
    return {b,slot};
  }
  row(tag){return this.add(tag,schema(this.kind,tag).size,true).b}
  finish(){
    const direct=groups[this.kind].root;
    if(direct){
      const slot=this.parts.findIndex(x=>x.tag===direct)+1;
      assert(slot&&this.records.length===0&&this.parts[slot-1].b.length===schema(this.kind,direct).size);
      return this.pack(slot);
    }
    assert(this.records.length);
    const {b:refs,slot}=this.add(ENTRIES,8*this.records.length);
    this.records.forEach((v,i)=>q(refs,i*8,v));
    const root=this.add(DICT,184);
    array(root.b,40,this.records.length,slot);
    return this.pack(root.slot);
  }
  pack(root){
    const metadata=describe(this.kind,this.parts.length);
    u(metadata,32,root);
    const size=this.parts.reduce((sum,{b})=>sum+align(b.length),metadata.length);
    const length=size>65536?Math.ceil(size/65536)*65536:size;
    const packed=Buffer.alloc(16+length);
    words(packed,0,[0x38435352,0x1f03,length,3]);
    const raw=packed.subarray(16);metadata.copy(raw);
    let next=metadata.length;
    this.parts.forEach(({tag,b},i)=>{
      const p=128+16*i;
      words(raw,p,[parseInt(tag,16),b.length]);q(raw,p+8,B+next);
      b.copy(raw,next);next+=align(b.length);
    });
    assert.equal(next,size);
    return packed;
  }
}
const sizes={1:1,7:8,16:1,17:1,19:2,20:4,21:4,23:8,33:4,51:16,74:4,92:16};
function inspect(kind,input){
  assert(Buffer.isBuffer(input)||input instanceof Uint8Array);
  const data=Buffer.from(input.buffer,input.byteOffset,input.byteLength);
  assert(data.length>=144&&data.length<=1048576&&data.length%16===0);
  const raw=data.subarray(16);
  assert.equal(data.readUInt32LE(0),0x38435352);assert.equal(data.readUInt32LE(4),0x1f03);
  assert.equal(data.readUInt32LE(8),raw.length);assert.equal(data.readUInt32LE(12),3);
  const n=raw.readUInt16LE(76);assert(n>=3&&n<=64);
  const direct=groups[kind].root,rootSlot=direct?raw.readUInt32LE(32):n;
  assert(rootSlot>=1&&rootSlot<=n);
  const metadata=describe(kind,n);u(metadata,32,rootSlot);
  // schema, enum identifiers, field widths, ownership of the page table
  const start=128+n*16;
  assert(raw.subarray(0,128).equals(metadata.subarray(0,128))&&
    raw.subarray(start,metadata.length).equals(metadata.subarray(start)),'unexpected resource schema');
  const blocks=[null],byTag={};
  let pos=metadata.length;
  for(let i=1;i<=n;i++){
    const d=128+16*(i-1),tag=hex(raw.readUInt32LE(d)),len=raw.readUInt32LE(d+4);
    assert.equal(raw.readBigUInt64LE(d+8),BigInt(B+pos));
    assert(!byTag[tag]&&len>0&&pos+len<=raw.length);
    const width=schema(kind,tag)?.size||sizes[parseInt(tag,16)];
    assert(width&&len%width===0,tag+' invalid stride');
    if(schema(kind,tag))assert(groups[kind].types.includes(tag));
    const b=raw.subarray(pos,pos+len);
    blocks.push({tag,width,b});byTag[tag]=b;
    assert(raw.subarray(pos+len,pos+align(len)).every(x=>!x),'alignment data');
    pos+=align(len);
  }
  assert.equal(raw.length,pos<=65536?pos:Math.ceil(pos/65536)*65536);
  assert(raw.subarray(pos).every(x=>!x),'unexpected trailing data');
  function resolve(value,count,tag){
    const i=Number(value&0xfffffn),offset=Number(value>>20n),block=blocks[i];
    assert(block&&Number.isSafeInteger(offset)&&offset%block.width===0,'unknown or unaligned resource pointer');
    if(tag)assert.equal(block.tag,tag);
    assert(count>0&&count*block.width<=block.b.length-offset,'resource span exceeds block');
    return {tag:block.tag,offset,b:block.b.subarray(offset,offset+count*block.width)};
  }
  function list(b,p,short=false,tag){
    const count=short?b.readUInt16LE(p+8):b.readUInt32LE(p);
    const cap=short?b.readUInt16LE(p+10):b.readUInt32LE(p+4);
    const v=b.readBigUInt64LE(p+(short?0:8));assert.equal(count,cap);
    if(!count){assert.equal(v,0n);return Buffer.alloc(0)}
    return resolve(v,count,tag).b;
  }
  assert.equal(blocks[rootSlot].tag,direct||DICT);
  const root=blocks[rootSlot].b;assert.equal(root.length,direct?schema(kind,direct).size:184);
  const rows=new Map();
  if(direct)rows.set(BigInt(rootSlot),{tag:direct,b:root});
  else{
    const refs=list(root,40,false,ENTRIES);
    assert(refs.length&&refs.length===byTag[ENTRIES].length);
    for(let j=0;j<refs.length;j+=8){
      const value=refs.readBigUInt64LE(j),{tag,b}=resolve(value,1);
      assert(schema(kind,tag)&&tag!==DICT&&!rows.has(value));
      rows.set(value,{tag,b});
    }
  }
  function walk(b,t){
    for(const [name,off,modeHex,link] of t.fields){
      if(name==='00000100')continue;
      const mode=parseInt(modeHex,16),code=mode&255;
      if(code===5)walk(b.subarray(off,off+schema(kind,link).size),schema(kind,link));
      if(code===0x52||code===0x5c){
        const entry=t.fields[mode>>>16];
        assert.equal(entry[0],'00000100');
        const elem=entry[2]==='00000005'?entry[3]:entry[2];
        list(b,off,code===0x52,elem);
      }
      if(code===0x42){
        const value=b.readBigUInt64LE(off);
        if(value!==0n)resolve(value,1,'00000010');
      }
    }
  }
  for(const {tag,b,width} of blocks.slice(1)){
    if(schema(kind,tag))for(let i=0;i<b.length;i+=width)walk(b.subarray(i,i+width),schema(kind,tag));
  }
  return {byTag,rows:[...rows.values()],resolve,list};
}
module.exports={registerSchema,Dictionary,inspect,u,q,w,f,words,floats,array,hex};
