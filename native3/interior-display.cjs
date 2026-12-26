'use strict';
// Opaque interior screens. This effect has two independent samplers and
// no lamp controller, UV15, lens, projection or exterior lighting state.
// tools/derive-interior-display.cjs checks the stock declaration, constant
// offsets, draw state and shared references against the vehicle index.
const assert=require('node:assert/strict');
const {effect,signature,abi,rule:layout}=require('./lamp-led.cjs');
const channels={0:[8,66],1:[4,38],2:[4,33],3:[4,40],4:[4,40],8:[2,0],12:[4,38],17:[8,66]};
const gains=[1,3,30];
function plan(a,level){
  if(!a?.interiorDisplay?.active)return [];
  assert(['base','mid','hi'].includes(level),'unknown screen tier');
  return a.interiorDisplay.parts.filter(r=>r.mode==='emissive').map(r=>r.id);
}
function ruleFor(a){
  const gain=a?.interiorDisplay?.gain;
  assert(gains.includes(gain)&&a.interiorDisplay.active>0,'missing active screen');
  const {keys,slots,uniforms}=layout;
  const k=keys.findIndex((v,i)=>i>=18&&!(i%2)&&v===0x5eebed48);
  assert(effect===0x5a693bbe&&keys[2]===0xc8e8c282&&keys[16]===0x8e0d63ee&&
    k>=18&&keys[k+1]===((4<<20)|(24<<8)|3)&&slots.length===8&&uniforms.length===80,
    'unexpected screen sampler or emissive parameter layout');
  // 139 verified opaque "interior" draws use the 1x variant. Only GLBs
  // that actually author HDR pixels require additional headroom.
  const bits=Uint32Array.from(uniforms);
  new Float32Array(bits.buffer)[6]=gain;
  return {keys:keys.slice(),uniforms:Array.from(bits),slots:slots.map((v,i)=>i===0||i===7?null:v&&v.slice())};
}
function bindings(refs,rule){
  const {color,normal}=refs;
  assert(color.key!==normal.key&&color.token!==normal.token&&[color,normal].every(v=>
    typeof v.key==='bigint'&&v.key>0n&&v.key<=0xffffffffffffffffn&&Number.isInteger(v.token)&&
    v.token>0&&v.token<=0xffffffff),'invalid screen atlas references');
  // The second physical texture has RGBA8_UNORM format. Only the exclusive
  // display rectangles contain linear emission. The stock normal binding
  // stays in slot 4, so these pixels never feed a surface normal sampler.
  const slots=rule.slots.slice();
  slots[0]=[color.key.toString(16),color.token];
  slots[7]=[normal.key.toString(16),normal.token];
  return slots;
}
function emit(a,refs,rule){
  const sh=a.alloc(64),data=a.alloc(signature[1]),tex=data+signature[0],keys=a.alloc(rule.keys.length*4);
  a.dword(sh,effect);a.dword(sh+4,0x6d657461);a.link(sh+8,data);a.link(data,data+8);
  a.link(sh+16,tex);a.link(sh+32,keys);a.word(sh+58,signature[1]);a.dword(sh+60,0xff01);
  rule.keys.forEach((v,i)=>a.dword(keys+4*i,v));
  rule.uniforms.forEach((v,i)=>a.dword(data+8+4*i,v));
  bindings(refs,rule).forEach((val,i)=>{
    if(!val)return;
    const obj=a.alloc(80),prefix=a.alloc(16),tag=a.alloc(16);
    a.link(tex+8*i,obj);a.dword(obj+16,0x980);a.link(obj+48,tag);
    a.dword(obj+60,0x10001);a.dword(obj+64,0x100ff);a.dword(obj+68,0x10000);
    a.long(prefix,6);a.dword(prefix+8,val[1]);a.link(tag,prefix+5);a.long(tag+8,BigInt('0x'+val[0]));
  });
  return sh;
}
function verifyMaterial(buffer,gpuOffset,slot,refs,rule){
  const b=new DataView(buffer,16,gpuOffset-16),u=p=>b.getUint32(p,true);
  function ref(p,size){
    const q=u(p)-0x50000000;
    assert(!u(p+4)&&q>=512&&q+size<=b.byteLength,'invalid screen pointer');
    return q;
  }
  const group=ref(ref(24,24)+16,28),count=b.getUint16(group+24,true);
  assert(Number.isInteger(slot)&&slot>=0&&slot<count&&count===b.getUint16(group+26,true),
    'invalid screen shader index');
  const sh=ref(ref(group+16,8*count)+8*slot,64),data=ref(sh+8,signature[1]);
  const tex=ref(sh+16,8*rule.slots.length),keys=ref(sh+32,4*rule.keys.length);
  assert(u(sh)===effect&&u(sh+4)===0x6d657461&&!u(sh+24)&&u(sh+56)===(signature[1]<<16)&&
    u(sh+60)===0xff01&&ref(data,rule.uniforms.length*4)===data+8&&tex===data+signature[0],
    'invalid screen material layout');
  assert(rule.keys.every((v,i)=>v===u(keys+4*i))&&rule.uniforms.every((v,i)=>v===u(data+8+4*i)),
    'changed screen material parameters');
  for(const [i,v] of bindings(refs,rule).entries()){
    const p=tex+8*i;
    if(!v){assert(!u(p)&&!u(p+4),'unexpected screen texture');continue}
    const obj=ref(p,80),tag=ref(obj+48,16),prefix=ref(tag,11)-5;
    assert(prefix>=512&&u(obj+16)===0x980&&u(obj+60)===0x10001&&u(obj+64)===0x100ff&&
      u(obj+68)===0x10000&&u(prefix)===6&&u(prefix+8)===v[1]&&
      b.getBigUint64(tag+8,true)===BigInt('0x'+v[0]),'changed screen texture binding');
  }
}
function applyVB(vb,part){
  const uv=part.badgeUV,n=vb.count,gpu=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.byteLength);
  const f=Object.fromEntries(vb.lanes.map(x=>[x.ch,x]));
  assert(uv instanceof Float32Array&&n>0&&uv.length===2*n&&uv.every(x=>x>=0&&x<=1)&&
    [1,3,4,12].every(k=>f[k]?.width===4)&&!f[15],'invalid screen vertex streams');
  for(let i=0;i<n;i++){
    for(const k of [1,12])gpu.setUint32(f[k].start+4*i,0xffffffff,true);
    for(const k of [3,4]){
      gpu.setInt16(f[k].start+4*i,Math.round(8192*uv[2*i]),true);
      gpu.setInt16(f[k].start+4*i+2,Math.round(8192*uv[2*i+1]),true);
    }
  }
  return vb;
}
function verifyDraw(gpu,draw){
  const vb=draw.vb??draw,f=vb.fields;
  assert(vb.n>0&&Object.keys(f).length===Object.keys(channels).length&&
    Object.entries(channels).every(([k,[w,v]])=>f[k]?.width===w&&f[k].format===v),'invalid screen vertex format');
  for(let i=0;i<vb.n;i++){
    const a=f[3].offset+4*i,b=f[4].offset+4*i,u=gpu.getInt16(a,true),v=gpu.getInt16(a+2,true);
    assert(gpu.getUint32(f[1].offset+4*i,true)===0xffffffff&&gpu.getUint32(f[12].offset+4*i,true)===0xffffffff&&
      u>=0&&u<=8192&&v>=0&&v<=8192&&gpu.getUint32(a,true)===gpu.getUint32(b,true),'invalid screen color or UV');
  }
}
const {validate,bake}=require('./interior-display-atlas.cjs');
module.exports={effect,signature,abi,channels,plan,ruleFor,emit,verifyMaterial,applyVB,verifyDraw,bake,validate};
