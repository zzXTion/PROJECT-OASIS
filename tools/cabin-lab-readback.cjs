'use strict';
// Independent verification of the *written* draw bindings. Do not infer
// a test's result from the ID, the editor summary or the native load log.
const assert=require('node:assert/strict');
const V=require('../native3/workshop.cjs'),F=V.native.fragment;
const {hash}=require('../native3/definitions-probe.cjs');
const WHITE='e2a94fec5fcbceb5',CONTROL='791610a0630895eb';
const chart=[
  ...[32,64,96,128,160,192,224,255].map(x=>[x,x,x]),
  [192,64,64],[64,192,64],[64,64,192],[192,192,64],
  [64,192,192],[192,64,192],[128,128,128],[240,240,240]
];
const rgb=(r,g,b)=>r*65536+g*256+b;
const swatches=new Set(chart.map(c=>rgb(...c)));
function readShader(b,index,keys){
  const u=p=>b.readUInt32LE(p);
  function ptr(p){
    const address=u(p)-0x50000000;
    assert(u(p+4)===0&&address>=0&&address<b.length,'Invalid shader pointer');
    return address;
  }
  const table=ptr(ptr(ptr(24)+16)+16),sh=ptr(table+8*index);
  const params=ptr(sh+32),data=ptr(ptr(sh+8)),bindings=ptr(sh+16);
  assert([0x4aa38282,0x476ac73a].includes(u(sh))&&b[params+1]===23&&b[params+4]===98);
  const values=new Map();
  for(let i=0;i<98;i++)values.set(u(params+8+8*i),u(params+12+8*i));
  const tint=[0x52d8a564,0x6f07eed1].map((k,i)=>{
    const fmt=values.get(k),off=16+i*32;
    assert((fmt&3)===3&&(fmt>>>8&511)===off&&(fmt>>>22&7)===1,'Wrong tint layout');
    const x=b.readFloatLE(data+off);
    assert(x===1||x===0,'Unexpected cabin tint coefficient');
    return x;
  });
  const key=i=>b.readBigUInt64LE(ptr(ptr(bindings+i*8)+48)+8).toString(16).padStart(16,'0');
  const a=key(0),b8=key(8);
  assert(key(13)===keys[1]&&key(21)===keys[1],'Wrong surface normal references');
  assert((a===keys[0]&&[keys[0],WHITE].includes(b8))||
    ([WHITE,CONTROL].includes(a)&&b8===keys[0]),'Unexpected surface colour references');
  return {white:a===WHITE?0:b8===WHITE?8:null,baseControl:a===CONTROL,tint};
}
function inspectModel(layout,bindings,keys,rgba){
  const {buffer,gpu,draws}=layout;
  const cpu=Buffer.from(buffer,16,gpu.byteOffset-16);
  const normalized=Buffer.from(new Uint8Array(buffer,gpu.byteOffset,gpu.byteLength));
  const byShader=new Map(),bySlot=new Map();
  const n=V.compiler.badgeTextures.SIZE;
  let samples=0,hits=0,alphaZero=0,alphaFull=0;
  const colors=new Set();
  for(const [index,finish] of bindings){
    const draw=draws[index],vb=draw.vb,f=vb.fields;
    if(!byShader.has(draw.shader))byShader.set(draw.shader,readShader(cpu,draw.shader,keys));
    const layer=byShader.get(draw.shader);
    if(!finish){
      assert(layer.white===null&&!layer.baseControl&&layer.tint.every(v=>v===1),'Exterior shader changed');
      continue;
    }
    const selector=gpu.getUint8(f[1].offset+3);
    let auxY;
    for(const ch of [14,15]){
      const field=f[ch];
      assert(field?.width===4&&field.format===40,'Unsupported auxiliary UV');
      auxY??=gpu.getInt16(field.offset+2,true)/8192;
      assert(auxY===0||auxY===1,'Unexpected auxiliary coordinate');
      for(let i=0;i<vb.n;i++)
        assert.equal(gpu.getUint32(field.offset+4*i,true),auxY*0x20000000,'Inconsistent auxiliary UV');
      // A and B should be identical outside these two explicit lanes.
      normalized.fill(0,field.offset,field.offset+4*vb.n);
    }
    const row={selector,...layer,auxY};
    if(bySlot.has(selector))assert.deepEqual(row,bySlot.get(selector),'Conflicting per-slot binding');
    bySlot.set(selector,row);
    if(!rgba)continue;
    const uv=F.readUV(gpu,draw,3),ix=F.indices(gpu,draw);
    for(let j=0;j<ix.length;j+=3){
      const [a,b,c]=[ix[j]*2,ix[j+1]*2,ix[j+2]*2];
      const pixel=k=>Math.min(n-1,Math.max(0,Math.floor(n*(uv[a+k]+uv[b+k]+uv[c+k])/3)));
      const at=4*(pixel(0)+n*pixel(1)),color=rgb(rgba[at],rgba[at+1],rgba[at+2]);
      samples++;
      if(swatches.has(color)){
        hits++;colors.add(color);
        if(rgba[at+3]===0)alphaZero++;
        if(rgba[at+3]===255)alphaFull++;
      }
    }
  }
  return {profiles:[...bySlot.values()].sort((a,b)=>a.selector-b.selector),geometryDigest:hash(normalized),
    ...(rgba?{chartSample:{method:'hi-triangle-centroids',samples,hits,alphaZero,alphaFull,distinct:colors.size}}:{})};
}
module.exports={inspectModel};
