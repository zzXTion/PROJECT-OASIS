'use strict';
const check=require('node:assert/strict');
const {crc32}=require('node:zlib');
const {tag,meta,limits,hingeIndex,signature}=require('./rig.cjs');
const {roles}=require('./rig-volumes.cjs');
const {verifySuspension}=require('./suspension.cjs');
const C=globalThis.VW.compiler,H=C.hinges.math;
function validateNames(d,tree,bones){
  const count=d.readUInt16LE(tree),size=d.readUInt16LE(tree+2),limit=tree+size;
  check.equal(count,bones.length);
  check(size>=11&&limit+2*count<=d.length);
  const seen=new Set(),nodes=[],slots=new Set(),indices=new Set();
  let nextSlot=0;
  const todo=[[4,'']];
  while(todo.length){
    const [n,prefix]=todo.pop(),p=tree+n;
    check(n>=4&&n+7<=size&&!seen.has(p),'骨骼名称表存在重叠或越界');
    seen.add(p);
    const sibling=d.readUInt16LE(p),child=d.readUInt16LE(p+2),v=d.readInt16LE(p+4);
    const end=d.indexOf(0,p+6);
    check(end>p+6&&end<limit&&end-p-6<=127,'压缩关节名称越界');
    nodes.push([p,end+1]);
    const name=prefix+d.subarray(p+6,end).toString('ascii');
    check(name.length<=127);
    const dest=p+Math.abs(v);
    check.equal(dest,limit+2*nextSlot,'关节名树指向错误槽位');
    if(v>0){
      const i=d.readUInt16LE(dest);
      check(i<count&&!slots.has(dest)&&!indices.has(i),'关节名树存在重复项');
      check.equal(name.toLowerCase(),bones[i].name.toLowerCase(),'关节名与骨架不一致');
      indices.add(i);slots.add(dest);nextSlot++;
    }else check(child>0,'名称树叶节点未指向关节');
    if(sibling)todo.push([n+sibling,prefix]);
    if(child)todo.push([n+child,name]);
  }
  let cursor=tree+4;
  for(const [at,end] of nodes.sort((a,b)=>a[0]-b[0])){
    check.equal(at,cursor,'名称树有缺失或重叠的节点');cursor=end;
  }
  check.equal(cursor,limit);check.equal(indices.size,count);
  return size+2*count;
}
function directory(d,sk,bones,ref,expected){
  const n=d.readUInt32LE(sk+24),used=d.readUInt32LE(sk+28),keys=new Map();
  check(n>bones.length&&n<=65536&&!(n&(n-1))&&used<n);
  const at=ref(sk+32,8*n);
  for(const {index,name} of bones){
    const k=meta(name),t=tag(name,expected?.[index]?.animationTag);
    if(!keys.has(t))keys.set(t,index);
    check(!keys.has(k),'关节键冲突');keys.set(k,index);
  }
  check.equal(used,keys.size);
  const actual=new Map();
  for(let i=0;i<n;i++){
    const key=d.readUInt32LE(at+i*8),id=d.readUInt32LE(at+i*8+4);
    if(key===0xffffffff)continue;
    check(!actual.has(key)&&keys.get(key)===id,'关节目录键或编号错误');
    for(let j=key%n;j!==i;j=(j+1)%n)check(d.readUInt32LE(at+j*8)!==0xffffffff,'关节目录不可达');
    actual.set(key,id);
  }
  check.equal(actual.size,keys.size);
  return actual;
}
function verifyRig(buffer,spec={}){
  const {bones,count:N}=C.readRig(buffer);
  if(spec.bones)check.equal(spec.bones.length,N);
  const d=Buffer.from(buffer,16,new DataView(buffer).getUint32(8,true)-6);
  const w=i=>d.readUInt16LE(i),u=i=>d.readUInt32LE(i),f=i=>d.readFloatLE(i);
  const vec=(p,n=3)=>Array.from({length:n},(_,j)=>f(p+j*4));
  function ref(i,size){
    const p=u(i)-0x50000000;
    check(!u(i+4)&&p>=0&&p%8===0&&p+size<=d.length,'原生骨架地址越界');return p;
  }
  const draw=ref(24,240),sk=ref(draw+24,120),table=ref(sk+40,N*80);
  const pose=ref(sk+56,N*64),parents=ref(sk+64,N*2),tree=ref(sk+72,4);
  check.equal(u(sk+16),1);check.equal(u(table-16),N);
  for(let i=108;i<=116;i+=2)check.equal(w(sk+i),N,'关节计数不一致');
  validateNames(d,tree,bones);
  const lookup=directory(d,sk,bones,ref,spec.bones);
  // Independent incremental readback. CRC over serialized data avoids
  // re-encoding unusual name-key bit patterns as floating point values.
  const markers=[0,crc32(d.subarray(parents,parents+2*N)),0];
  for(let i=0;i<N;i++){
    const at=table+80*i;
    for(const [offset,n] of [[64,4],[28,4],[16,16],[0,16],[32,16]]){
      const data=d.subarray(at+offset,at+offset+n);
      if(n===4)markers[0]=crc32(data,markers[0]);
      markers[2]=crc32(data,markers[2]);
    }
  }
  markers.forEach((x,i)=>check.equal(u(sk+96+4*i),x,'骨架标识与内容不一致 +'+(96+4*i)));
  const constrained=new Set();
  const lampFrames=spec.lamps?.optics==='native'&&spec.bones&&require('./rig.cjs').frames(spec.bones);
  let special=0,maxPositionError=0,aligned=0;
  for(const {index:i,name,end,parent,world} of bones){
    const p=table+80*i,t=pose+64*i,flags=u(p+64);
    if(flags&0x40000)special++;
    if(flags&8)constrained.add(meta(name));
    check.equal(Boolean(flags&0x1000),end>i+1,'子树标志不一致');
    check.equal(w(p+68),bones[end]?.parent===parent?end:65535,'相邻骨骼跳转错误');
    check.equal(w(p+74),tag(name,spec.bones?.[i]?.animationTag),'关节动画标签错误');check.equal(u(p+28),meta(name));
    check.equal(u(t+60),meta(name));check.deepEqual(vec(p+32,4),[1,1,1,0]);check.equal(u(t+12),0);
    check(Math.abs(f(t+28)-4*f(p+12)**2)<1e-6&&Math.abs(f(t+28)+f(t+44)-1)<1e-6);
    if(spec.bones){
      const original=spec.bones[i];
      check.equal(original.name,name);check.equal(original.parent,parent);
      if(lampFrames&&(spec.lamps.points[name]?.length||original.lampLens||original.plateRole==='light'))
        check(H.near(world,lampFrames[i].world),'灯光节点方向与灯光定义不一致 '+name);
      const delta=Math.hypot(...H.sub(H.row(world,3),original.position));
      check(delta<.00002,'关节位置与输入不一致 '+name);maxPositionError=Math.max(delta,maxPositionError);
      check.equal(!!limits(original),!!(flags&8));
      if(original.axis){
        const direction=H.unit(original.axis),actual=H.row(world,hingeIndex(name));
        check(Math.abs(H.dot(actual,direction))>.999999,'转轴未与输入对齐 '+name);
        aligned++;
      }
    }
  }
  check.equal(w(sk+118),special);
  const joints=constrained.size;
  if(joints||u(draw+144)){
    const header=ref(draw+144,56),at=ref(header+48,48*joints);
    check.equal(u(header+16),1);check.equal(u(header+40),joints);check.equal(u(header+44),joints);
    for(let i=0;i<joints;i++){
      const p=at+48*i,k=u(p+32),min=vec(p,4),max=vec(p+16,4);
      check(constrained.delete(k),'旋转限位与骨架不一致');
      check.equal(min[3],Math.fround(-Math.PI));check.equal(max[3],Math.fround(Math.PI));
      check(min.every((x,i)=>Number.isFinite(x)&&Number.isFinite(max[i])&&x<=0&&0<=max[i]),'旋转限位不含闭合姿态');
      if(spec.bones){
        const expected=limits(spec.bones[lookup.get(k)]);
        check(H.near(min.slice(0,3),expected.min)&&H.near(max.slice(0,3),expected.max),'旋转限位不一致');
      }
    }
  }
  let volumes=0;
  if(w(48)||w(50)||u(56)){
    check.equal(w(48),1);check.equal(w(50),1);
    const head=ref(56,24);volumes=u(head+16);
    check(volumes>0&&volumes<=Object.keys(roles).length);
    const list=ref(head,volumes*64),seen=new Set();
    for(let i=0;i<volumes;i++){
      const at=list+64*i,p=ref(at+32,112),key=u(at+56);
      const owner=bones[lookup.get(key)],kind=d[p+16],size=vec(p+32);
      check(owner&&!seen.has(key)&&meta(owner.name)===key&&roles[owner.name]===u(p+24),'辅助空间体归属错误');seen.add(key);
      check.equal(kind,owner.name.startsWith('wheel_')?14:owner.name.startsWith('door_')?3:0);
      check(size.every(x=>x>0&&Number.isFinite(x))&&H.near(size,vec(p+48).map(x=>-x)));
      check(vec(p+96,4).every(x=>x>0&&Number.isFinite(x)));
      const world=H.mul(H.transform(vec(at,4),vec(at+16)),owner.world);
      check(world.every(Number.isFinite),'辅助空间姿态无效');
      if(kind===14){
        check(Math.abs(world[4])>.99999,'轮胎辅助圆柱轴向错误');ref(at+32,144);
        check(H.near(vec(p+112),[size[0],size[0],2*size[1]]));
      }
    }
  }
  const suspension=verifySuspension(buffer,bones,spec.bones);
  return {count:N,joints,volumes,aligned,lookupKeys:lookup.size,maxPositionErrorMm:1000*maxPositionError,
    markers,signature,...(suspension?{suspension}:{})};
}
module.exports={verifyRig,validateNames,directory};
