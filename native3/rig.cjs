'use strict';
// Native3 skeleton authoring (RSC8 vehicle, build 1.0.2.1). No stock files or
// precompiled car skeletons are accepted by this module. All transforms are
// row-vector matrices, with absolute input joint positions in metres.
const assert=require('node:assert/strict');
const {crc32}=require('node:zlib');
require('../src/vise/01-contract.js');
require('../src/compiler/05-rig.js');
require('../src/compiler/07-hinge-space.js');
const V=globalThis.VW,C=V.compiler,H=C.hinges.math;
const {apply,quat,inverse,matrix,mul,row,transform,unit,dot,cross,sub,near}=H;
const I=[0,0,0,1],ZERO=[0,0,0],XYZ=[0,1,2],axes=[[1,0,0],[0,1,0],[0,0,1]];
const meta=name=>parseInt(V.vise.metaKey(name.toLowerCase()),16);
const numeric=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
const door=/^door_([dp])side_[fr]$/;
const droop=/^door_droop_[dp]side_[fr]$/;
function tag(name,animationTag){
  if(animationTag!==undefined){
    assert(Number.isInteger(animationTag)&&(name==='chassis'?animationTag===0:animationTag>0&&animationTag<0xffff),
      '无效动画标签 '+name);
    return animationTag;
  }
  if(name==='chassis')return 0;
  let v=0;
  for(const c of name.toUpperCase()){
    v=(v<<4)+c.charCodeAt(0);
    const high=v&0xf0000000;
    if(high)v^=high>>>24;
    v&=~high;
  }
  return 0x170+v%0xfe8f;
}
function frames(bones){
  assert(Array.isArray(bones)&&bones.length>=5&&bones.length<=8192&&bones[0].name==='chassis','四轮骨架必须以 chassis 为根');
  const out=[],active=[],names=new Set();
  for(const [index,b] of bones.entries()){
    const {name,parent,position,rotation=I}=b;
    assert(typeof name==='string'&&/^[a-zA-Z0-9_]{1,127}$/.test(name)&&!names.has(name.toLowerCase()),'非法或重名关节 '+name);
    names.add(name.toLowerCase());
    assert(Number.isInteger(parent)&&(index?parent>=0&&parent<index:parent===-1),'无效父关节 '+name);
    while(active.length&&active.at(-1)!==parent)out[active.pop()].end=index;
    assert(!index||active.at(-1)===parent,'骨骼子树必须连续排列 '+name);
    assert(numeric(position,3)&&position.every(x=>Math.abs(x)<=1000),'无效关节位置 '+name);
    assert(numeric(rotation,4)&&Math.abs(Math.hypot(...rotation)-1)<1e-5,'无效旋转 '+name);
    const q=unit(rotation),offset=index?apply(position,out[parent].inverse):position;
    const local=transform(q,offset),world=index?mul(local,out[parent].world):local.slice();
    out.push({name,parent,index,end:bones.length,local,world,inverse:inverse(world),rotation:q,key:meta(name),tag:tag(name,b.animationTag),
      suspensionRole:b.suspensionRole});
    active.push(index);
  }
  for(const key of ['lf','rf','lr','rr'])assert(names.has('wheel_'+key),'缺少 wheel_'+key);
  return out;
}
function hingeIndex(name){
  if(door.test(name))return 2;
  if(name==='steeringwheel')return 1;
  return 0;
}
// The two end points define a line. Its orientation is chosen so mirroring
// a roof door does not flip the swing when an artist swaps the two points.
function orientHinges(bones){
  const original=frames(bones),worlds=[];
  return bones.map((bone,i)=>{
    const {name,parent,position,axis}=bone;
    let target=original[i].world;
    if(axis){
      assert(numeric(axis,3),'铰链轴必须是三元向量');
      let v=unit(axis);
      const k=hingeIndex(name),e=axes[k],roof=k===2&&Math.abs(v[1])>.7&&Math.abs(v[2])<.3;
      const side=position[0]===0?(name.includes('_pside_')?-1:1):-Math.sign(position[0]);
      if((roof?-v[1]:v[k]||(k===2?-v[1]||side*v[0]:v.find(Boolean)))<0)v=v.map(x=>-x);
      const w=cross(e,v),scale=1/(1+dot(e,v));
      const basis=axes.map(a=>{
        const m=cross(w,a),n=cross(w,m);
        return a.map((x,j)=>x+m[j]+scale*n[j]);
      });
      target=matrix(basis,position);
      assert(near(row(target,k),v),'铰链轴转换失败');
    }
    worlds.push(target);
    const local=i?mul(target,inverse(worlds[parent])):target;
    return {...bone,rotation:quat(local,original[i].rotation)};
  });
}
function limits(bone){
  const {name}=bone;
  if(bone.limits===null)return null;
  if(bone.limits!==undefined){
    const {min,max}=bone.limits;
    assert(numeric(min,3)&&numeric(max,3)&&XYZ.every(i=>-Math.PI<=min[i]&&min[i]<=0&&max[i]>=0&&max[i]<=Math.PI),'非法角度范围 '+name);
    return {min,max};
  }
  const angle=door.test(name)?(bone.position[0]===0?(name.includes('_dside_')?-72:72):Math.sign(bone.position[0])*72)
    :droop.test(name)?5:name==='boot'?-60:name==='bonnet'?60:0;
  if(!angle)return null;
  const min=ZERO.slice(),max=ZERO.slice();
  (angle>0?max:min)[hingeIndex(name)]=angle*Math.PI/180;
  return {min,max};
}
function flags(frame,limit){
  const {name,index,end}=frame;
  const variable=name==='chassis'||name==='exhaust_midsec_engineRev'||door.test(name)||['spacer_sus','spacer_driveshaft'].includes(frame.suspensionRole)||
    /^(wheel_[lr][fr](_drive)?|spacer_wheel_[lr][fr]|seat_base_[lr][fr]_mover|window_[lr][fr]_mover)$/.test(name);
  const special=!!limit||/_(lookat|target)$/.test(frame.suspensionRole)||
    /^(wheel_([lr][fr](_drive)?|turn_[lr][fr])|spacer_wheel_[lr][fr])$/.test(name);
  return 0x3c007|(variable?0x70:0)|(special?0x40000:0)|(end>index+1?0x1000:0)|(limit?8:0);
}

// Prefixes store NEGATED relative addresses of the first leaf in their
// subtree. Real keys (even those with descendants) have a positive address.
function radix(names){
  const root={children:new Map()};
  names.forEach((name,index)=>{
    let n=root;
    for(const c of name){
      const folded=c.toLowerCase();
      if(!n.children.has(folded))n.children.set(folded,{text:c,children:new Map()});
      n=n.children.get(folded);
    }
    assert(n.index===undefined,'重复的压缩名称');
    n.index=index;
  });
  const slots=[];
  function pack(node){
    while(node.index===undefined&&node.children.size===1){
      const child=node.children.values().next().value;
      node.text+=child.text;
      node.children=child.children;
      node.index=child.index;
    }
    node.slot=slots.length;
    if(node.index!==undefined)slots.push(node.index);
    node.kids=[...node.children.values()].map(pack);
    return node;
  }
  const groups=[[...root.children.values()].map(pack)];
  let length=4;
  for(const group of groups)for(const n of group){
    n.offset=length;length+=7+n.text.length;
    if(n.kids.length)groups.push(n.kids);
  }
  assert(length+2*slots.length<32768,'名称树超出带符号的 16 位偏移范围');
  const data=Buffer.alloc(length+2*slots.length);
  data.writeUInt16LE(slots.length);data.writeUInt16LE(length,2);
  for(const group of groups)group.forEach((n,j)=>{
    const at=n.offset;
    if(group[j+1])data.writeUInt16LE(group[j+1].offset-at,at);
    if(n.kids.length)data.writeUInt16LE(n.kids[0].offset-at,at+2);
    data.writeInt16LE((n.index===undefined?-1:1)*(length+2*n.slot-at),at+4);
    data.write(n.text,at+6,'ascii');
  });
  slots.forEach((index,i)=>data.writeUInt16LE(index,length+2*i));
  return data;
}
function nameTable(rows){
  const keys=new Map(),aliases=[];
  for(const {key,tag,index,name} of rows){
    assert(key>65535&&key!==0xffffffff&&!keys.has(key),'关节名称键冲突 '+name);
    if(keys.has(tag))aliases.push({tag,index,primary:keys.get(tag)});
    else keys.set(tag,index);
    keys.set(key,index);
  }
  let capacity=8;
  while(capacity<keys.size*4/3)capacity*=2;
  const data=Buffer.alloc(capacity*8);
  for(let j=0;j<capacity;j++)data.writeUInt32LE(0xffffffff,8*j);
  for(const [key,index] of keys){
    let j=key%capacity;
    while(data.readUInt32LE(8*j)!==0xffffffff)j=(j+1)%capacity;
    data.writeUInt32LE(key,8*j);data.writeUInt32LE(index,8*j+4);
  }
  return {capacity,used:keys.size,data,aliases};
}
function writeLimits(arena,draw,rows,ranges){
  const {alloc,link,dword,floats}=arena;
  const constrained=rows.filter(x=>ranges[x.index]),n=constrained.length;
  if(!n)return 0;
  const header=alloc(112),target=alloc(n*48);
  link(draw+144,header);dword(header+16,1);dword(header+40,n);dword(header+44,n);link(header+48,target);
  constrained.forEach(({key,index},i)=>{
    const {min,max}=ranges[index],at=target+48*i;
    floats(at,[...min,-Math.PI,...max,Math.PI]);dword(at+32,key);
  });
  return n;
}

// Serialized little-endian bytes, including packed metadata in position.w.
// +96 agrees with 148/148 stock base skeletons, +104 with 147/148.
// +100 remains a local deterministic placeholder until its meaning is known.
const signature='crc32-flags-key/experimental-parents/crc32-bind';
function skeletonMarkers(bytes,table,parents,count){
  const keys=new Uint8Array(8*count),bind=new Uint8Array(56*count);
  for(let i=0;i<count;i++){
    const p=table+80*i;
    keys.set(bytes.subarray(p+64,p+68),8*i);
    keys.set(bytes.subarray(p+28,p+32),8*i+4);
    bind.set(keys.subarray(8*i,8*i+8),56*i);
    bind.set(bytes.subarray(p+16,p+32),56*i+8);
    bind.set(bytes.subarray(p,p+16),56*i+24);
    bind.set(bytes.subarray(p+32,p+48),56*i+40);
  }
  return [crc32(keys),crc32(bytes.subarray(parents,parents+2*count)),crc32(bind)];
}

function writeRig(arena,{bones,draw,parts=[],auxiliary=true}){
  const {alloc,link,dword,word,floats,string,bytes}=arena;
  assert(Number.isSafeInteger(draw)&&draw>=256&&draw+240<=arena.used,'drawable 缓冲区过短');
  const rows=frames(bones),N=rows.length,ranges=bones.map(limits);
  const tree=radix(rows.map(x=>x.name)),dir=nameTable(rows);
  const sk=alloc(128),table=alloc(16+N*80)+16,pose=alloc(64*N),inv=alloc(64*N);
  const parents=alloc(2*N),text=alloc(tree.length),directory=alloc(dir.data.length);
  link(draw+24,sk);link(draw+232,string('skel'));dword(sk+16,1);
  dword(sk+24,dir.capacity);dword(sk+28,dir.used);
  [directory,table,inv,pose,parents,text].forEach((p,i)=>link(sk+32+8*i,p));
  bytes.set(tree,text);bytes.set(dir.data,directory);dword(table-16,N);
  for(let i=108;i<=116;i+=2)word(sk+i,N);
  let special=0;
  for(const node of rows){
    const {index:i,parent,name,rotation:q,local,inverse,key,tag,end}=node;
    const a=table+80*i,t=pose+64*i,f=flags(node,ranges[i]);
    const sibling=rows[end]?.parent===parent?end:0xffff;
    floats(a,q);floats(a+16,row(local,3));dword(a+28,key);
    floats(a+32,[1,1,1]);link(a+48,string(name));dword(a+64,f);
    if(f&0x40000)special++;
    [sibling,parent,i,tag,i,end].forEach((n,j)=>word(a+68+2*j,n));
    word(parents+2*i,parent);
    for(let k=0;k<4;k++){
      floats(t+16*k,row(local,k));floats(inv+64*i+16*k,row(inverse,k));
    }
    const basis=4*q[3]*q[3];
    floats(t+28,[basis]);floats(t+44,[1-basis]);dword(t+60,key);
  }
  word(sk+118,special);
  skeletonMarkers(bytes,table,parents,N).forEach((v,i)=>dword(sk+96+4*i,v));
  const joints=writeLimits(arena,draw,rows,ranges);
  const volumes=auxiliary?require('./rig-volumes.cjs').writeVolumes(arena,rows,parts):0;
  const unaligned=rows.filter(({index:i,name,world})=>{
    const axis=bones[i].axis;
    return axis&&Math.abs(dot(unit(axis),row(world,hingeIndex(name))))<.999999;
  }).map(b=>b.name);
  const result={sk,table,pose,inv,parents,text,directory,count:N,joints,volumes,aliases:dir.aliases,unaligned,
    signature};
  Object.defineProperty(result,'rows',{value:rows});
  return result;
}
function verifyRig(buffer,spec){return require('./rig-verify.cjs').verifyRig(buffer,spec)}
module.exports={frames,orientHinges,writeRig,verifyRig,radix,nameTable,tag,meta,limits,hingeIndex,skeletonMarkers,signature};
