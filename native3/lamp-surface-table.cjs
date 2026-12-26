'use strict';
// Light surface extension of a vehicle skeleton (1.0.2.1). The catalogue
// addresses stations, this object addresses the actual rendering joints.
// Units are square metres. Each file accumulates its own draw levels.
const assert=require('node:assert/strict');
const {crc32}=require('node:zlib');
const V=require('./workshop.cjs');
const prefix=40,headerBytes=184,base=0x50000000;
const lit=effect=>effect===0x03b27476||effect===0x29648098||effect===0x476ac73a;
function add(rows,bone,p,ids){
  let area=0;
  assert(ids.length%3===0&&bone>0&&Number.isInteger(bone),'invalid lamp triangles');
  for(let i=0;i<ids.length;i+=3){
    const a=3*ids[i],b=3*ids[i+1],c=3*ids[i+2];
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
    const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
    area+=.5*Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u);
  }
  assert(Number.isFinite(area),'non-finite lamp surface');
  if(area>0)rows.set(bone,(rows.get(bone)||0)+area);
}
function collect(rows,part,vb,effect){
  // Use quantised positions, including split draws. Do not count covers,
  // the housing, a steady LED overlay, or the number of sampled stations.
  if(!lit(effect)||!(part.lampU||part.diodeStrip))return;
  const {bytes,lanes,count}=vb,position=lanes.find(l=>l.ch===0);
  const gpu=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const record={n:count,off:0,fields:{0:{...position,offset:position.start}}};
  add(rows,part.bone,V.native._preview.geometry(gpu,record).positions,part.ids);
}
function encode(rows,p){
  const n=rows.size;
  assert(n>0&&n<=1152,'invalid lamp surface count');
  const out=new Uint8Array(headerBytes+8*n),view=new DataView(out.buffer);
  const u=(offset,v)=>view.setUint32(offset,v,true);
  // Self link, two relative array descriptors, then parallel ID and area lists.
  for(const [offset,v] of [[24,1],[28,1],[32,8],[64,1],[72,2],[76,2],[80,40],[88,base+p],
    [96,0xffff0001],[104,0xdb82b1cc],[120,0xdb82b1cc],[124,0xffff0018],
    [136,n],[140,n],[144,40],[152,0xfae1878f],[156,0xffff0017],[168,n],[172,n],[176,8+4*n]])u(offset,v);
  let at=headerBytes;
  for(const [bone,value] of rows){
    assert(Number.isInteger(bone)&&bone>0&&bone<1152&&Math.fround(value)>0&&Number.isFinite(Math.fround(value)));
    u(at,bone);view.setFloat32(at+n*4,value,true);at+=4;
  }
  // Local deterministic identifier for this ordered joint list. The
  // original exporter's identifier algorithm is not established.
  u(100,crc32(out.subarray(headerBytes,at)));
  return out;
}
function write(arena,sk,rows){
  if(!rows.size)return;
  assert(arena.view.getBigUint64(sk+80,true)===0n,'duplicate lamp surface table');
  // Keep the owner descriptor immediately before the payload. Its runtime
  // pointer at -8 is left null. The ID array starts on a 16-byte boundary.
  const p=arena.alloc(prefix+headerBytes+8*rows.size)+prefix;
  arena.dword(p-40,0x40ccff40);arena.dword(p-36,1);
  arena.dword(p-16,1);arena.dword(p-12,1);
  arena.bytes.set(encode(rows,p),p);
  arena.link(sk+80,p);
}
function verify({buffer,gpu,levels},bones,level,required=true){
  const b=new DataView(buffer,16,gpu.byteOffset-16),u=p=>b.getUint32(p,true);
  const ref=(p,size)=>{
    const q=u(p)-base;
    assert(!u(p+4)&&q>=512&&q%8===0&&q+size<=b.byteLength,'invalid lamp surface reference');
    return q;
  };
  const sk=ref(ref(24,32)+24,128),present=b.getBigUint64(sk+80,true)!==0n;
  if(level==='base'){assert(!present,'unexpected base lamp surface table');return}
  if(!present&&!required)return;
  const rows=new Map();
  for(const draws of levels)for(const d of draws){
    if(!lit(d.effect))continue;
    const j=d.vb.fields[8],bone=gpu.getUint16(j.offset,true);
    if(!bones[bone]?.lampControl)continue;
    assert(j.width===2,'invalid lamp joint format');
    const ids=V.native.fragment.indices(gpu,d);
    assert(ids.every(i=>gpu.getUint16(j.offset+2*i,true)===bone),'mixed lamp surface owners');
    add(rows,bone,V.native._preview.geometry(gpu,d.vb).positions,ids);
  }
  if(!rows.size){assert(!present,'orphan lamp surface table');return}
  assert(present,'missing lamp surface table '+level);
  const p=ref(sk+80,headerBytes+rows.size*8),expected=encode(rows,p);
  assert(p>=512+prefix&&(p+headerBytes)%16===0&&u(p-40)===0x40ccff40&&u(p-36)===1&&
    !b.getBigUint64(p-32,true)&&!b.getBigUint64(p-24,true)&&u(p-16)===1&&u(p-12)===1&&
    !b.getBigUint64(p-8,true),'invalid lamp surface descriptor');
  const data=new Uint8Array(buffer,16+p,expected.length);
  assert(expected.every((v,i)=>data[i]===v),'invalid lamp surface table '+level);
  return {joints:rows.size,levels:levels.length,areaM2:Object.fromEntries(
    [...rows].map(([i,value])=>[bones[i].name,Math.fround(value)]))};
}
module.exports={collect,write,verify};
