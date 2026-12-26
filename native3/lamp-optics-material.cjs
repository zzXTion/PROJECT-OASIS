'use strict';
const assert=require('node:assert/strict');
const {tubeChart}=require('./diode-strip.cjs');
const shared=require('./effects-common.cjs').applyCommon(require('./effects.json'));
// Differences between ordinary transparent trim and the measured narrow
// lamp cover with identical sampler bindings. Offsets include the link.
function coverRule(trim){
  const words=Uint32Array.from(trim.uniforms),values=new Float32Array(words.buffer);
  for(const [offset,x] of [[32,.1],[140,1],[144,1],[152,1],[156,.3],[312,.26],[316,.91],[344,.15],[348,1]])
    values[(offset-8)/4]=x;
  return {...trim,uniforms:Array.from(words)};
}
const rules={trim:coverRule(shared.trim),lamp:shared.lamp};
function verifyMaterial(buffer,gpuOffset,slot,kind){
  const b=new DataView(buffer,16,gpuOffset-16),u=p=>b.getUint32(p,true);
  const ref=p=>{
    const q=u(p)-0x50000000;
    assert(!u(p+4)&&q>=512&&q<b.byteLength,'invalid lamp material reference');
    return q;
  };
  const group=ref(ref(24)+16),count=b.getUint16(group+24,true);
  assert(slot<count&&count===b.getUint16(group+26,true),'invalid lamp material slot');
  const sh=ref(ref(group+16)+8*slot),data=ref(sh+8),tex=ref(sh+16),keys=ref(sh+32);
  const rule=rules[kind],glass=kind==='trim';
  assert(u(sh)===(glass?0x389206d1:0x03b27476)&&u(sh+4)===0x6d657461&&!u(sh+24)&&
    u(sh+56)===(glass?0x2180100:0x2400000)&&u(sh+60)===(glass?0xff02:0xff01)&&
    ref(data)===data+8&&tex===data+8+4*rule.uniforms.length,'invalid lamp material layout');
  assert(rule.keys.every((v,i)=>v===u(keys+4*i))&&rule.uniforms.every((v,i)=>v===u(data+8+4*i)),
    'changed lamp material parameters');
  for(const [i,v] of rule.slots.entries()){
    const p=tex+8*i;
    if(!v){assert(!u(p)&&!u(p+4),'unexpected lamp texture');continue}
    const obj=ref(p),tag=ref(obj+48),prefix=ref(tag)-5;
    assert(u(obj+16)===0x980&&u(prefix)===6&&u(prefix+8)===v[1]&&
      b.getBigUint64(tag+8,true)===BigInt('0x'+v[0]),'changed lamp texture binding');
  }
}
// The narrow channel in the shared 1024px lens chart occupies rows
// 75..106. Neither a car's paint atlas nor its emitter UVs select that band.
// UV4/14 are compact independent charts. UV15 here does not address lamps.
function applyCover(vb,part){
  const b=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.byteLength);
  const f=Object.fromEntries(vb.lanes.map(x=>[x.ch,x.start]));
  for(const [i,{s,t,u,v}] of tubeChart(part).entries()){
    b.setUint32(f[12]+4*i,(0x14+Math.round(9*(1-t)))*0x1000000,true);
    b.setUint32(f[13]+4*i,0x00808080+Math.round(7*s),true);
    b.setInt16(f[3]+4*i,Math.round(128+7936*s),true);
    b.setInt16(f[3]+4*i+2,Math.round(600+250*t),true);
    b.setInt16(f[4]+4*i,Math.round(1320+u),true);
    b.setInt16(f[4]+4*i+2,Math.round(7100+v),true);
    b.setInt16(f[14]+4*i,Math.round(-5000+1.28*u),true);
    b.setInt16(f[14]+4*i+2,Math.round(5700+1.28*v),true);
    b.setUint32(f[15]+4*i,(8174<<16)|27,true);
  }
}
function verifyCover(gpu,{n,fields:f},bone){
  assert(bone?.lampLens&&[1,3,4,12,13,14,15].every(k=>f[k]?.width===4),'invalid channel glazing');
  for(let i=0;i<n;i++){
    const word=k=>gpu.getUint32(f[k].offset+4*i,true),a=word(12),b=word(13),uv=word(4);
    assert(word(1)===0xffffff3f&&!(a&0xffffff)&&a>>>24>=0x14&&a>>>24<=0x1d&&
      b>=0x00808080&&b<=0x00808087&&word(15)===((8174<<16)|27)&&
      (uv&65535)<=8192&&uv>>>16<=8192,'invalid channel glazing attributes');
  }
}
module.exports={coverRule,verifyMaterial,applyCover,verifyCover};
