'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const types={paint:0x4aa38282,low:0x476ac73a,lamp:0x03b27476,trim:0x389206d1,glass:0xfa9cc069};
const abi={paint:'d85ed935e93800c8',low:'d85ed935e93800c8',lamp:'d85ed935e93800c8',trim:'b853709f00848796',glass:'acee0541c8de9e14'};
const signature={paint:[360,576,23,98],low:[360,576,23,98],lamp:[360,576,23,98],trim:[392,536,14,83],glass:[408,584,18,90]};
const effects=Object.keys(types);
const neutral=['5d7a3a87cc19967d',0x5c74c225];
function validate(name,rule){
  const [offset,len,n,k]=signature[name];
  assert.equal(rule.keys.length,2*k+2);
  assert.equal(rule.uniforms.length,(offset-8)/4);
  assert.equal(rule.slots.length,n);
  assert(rule.keys.concat(rule.uniforms).every(x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff));
  assert.equal(V.vise.hashBytes(new Uint8Array(Uint32Array.from(rule.keys).buffer)),abi[name]);
  assert(rule.slots.every(x=>!x||(/^[a-f0-9]{16}$/.test(x[0])&&Number.isInteger(x[1]))));
  return len;
}
// Only the common shader ABI and values shared by all samples survive.
// No meshes, vehicle names, resource addresses or car-specific texture handles are saved.
async function infer(file,ids){
  assert(new Set(ids).size>=4);
  const rules={};
  for(const id of ids){
    const files=await V.compiler.stockTemplates(file,id);
    const found=new Set();
    for(const file of [files[0],files[2]]){
      const buf=await file.arrayBuffer(),gpu=V.native.fragment.layout(buf).gpu;
      const b=Buffer.from(buf,16,gpu.byteOffset-16),u=p=>b.readUInt32LE(p),r=p=>{const v=u(p)-0x50000000;assert(!u(p+4)&&v>=0&&v<b.length);return v};
      const sg=r(r(24)+16),table=r(sg+16);
      for(let i=0;i<b.readUInt16LE(sg+24);i++){
        const sh=r(table+8*i),key=effects.find(k=>types[k]===u(sh));
        if(!key)continue;
        const [offset,len,n,k]=signature[key],info=r(sh+32),d=r(sh+8),t=r(sh+16);
        assert.equal(b.readUInt16LE(sh+58),len);assert.equal(t-d,offset);assert.equal(r(d),d+8);
        const words=(at,count)=>Array.from({length:count},(_,j)=>u(at+4*j));
        const row={keys:words(info,2*k+2),uniforms:words(d+8,(offset-8)/4),slots:Array.from({length:n},(_,j)=>{
          const p=t+8*j;if(!u(p))return null;
          const tag=r(r(p)+48),prefix=r(tag)-5;
          assert.equal(u(prefix),6);
          return [b.readBigUInt64LE(tag+8).toString(16).padStart(16,'0'),u(prefix+8)];
        })};
        validate(key,row);found.add(key);
        if(!rules[key])rules[key]=row;
        else{
          const prior=rules[key];assert.deepEqual(row.keys,prior.keys);
          row.uniforms.forEach((v,j)=>{if(v!==prior.uniforms[j])prior.uniforms[j]=0});
          row.slots.forEach((v,j)=>{if(JSON.stringify(v)!==JSON.stringify(prior.slots[j]))prior.slots[j]=neutral});
        }
      }
    }
    assert.deepEqual([...found].sort(),effects.slice().sort());
  }
  return rules;
}
function emit(a,draw,rules,cfg={}){
  const extra=cfg.artRefs?require('./atlas-shader.cjs').atlasRules(rules,cfg.artRefs):null;
  const names=extra?effects.concat(cfg.level==='mid'?['paint','low']:[cfg.level==='base'?'low':'paint']):effects;
  const sg=a.alloc(64),table=a.alloc(8*names.length);
  a.link(draw+16,sg);a.link(sg+16,table);a.word(sg+24,names.length);a.word(sg+26,names.length);
  for(const [i,name] of names.entries()){
    const rule=(i>=effects.length?extra:rules)[name],len=validate(name,rule),sh=a.alloc(64),d=a.alloc(len),t=d+signature[name][0],info=a.alloc(rule.keys.length*4);
    a.link(table+8*i,sh);a.dword(sh,types[name]);a.dword(sh+4,0x6d657461);
    a.link(sh+8,d);a.link(d,d+8);a.link(sh+16,t);a.link(sh+32,info);
    // The two-sided stock variation uses a shared effect. Colour stream
    // 12 distinguishes the exterior (0) and interior (1) in separate draws.
    if(name==='glass')a.dword(sh+24,2);
    const transparent=name==='glass'||name==='trim';
    a.word(sh+56,transparent?256:0);a.word(sh+58,len);a.dword(sh+60,transparent?0xff02:0xff01);
    rule.keys.forEach((x,j)=>a.dword(info+4*j,x));rule.uniforms.forEach((x,j)=>a.dword(d+8+4*j,x));
    rule.slots.forEach((val,j)=>{
      if(!val)return;
      const obj=a.alloc(80),prefix=a.alloc(16),tag=a.alloc(16);
      a.link(t+j*8,obj);a.dword(obj+16,0x980);a.link(obj+48,tag);
      a.dword(obj+60,0x10001);a.dword(obj+64,0x100ff);a.dword(obj+68,0x10000);
      a.long(prefix,6);a.dword(prefix+8,val[1]);a.link(tag,prefix+5);a.long(tag+8,BigInt('0x'+val[0]));
    });
  }
}
function material(part,level){
  if(part.pane){
    assert(part.role==='玻璃'&&!part.badgeUV&&!part.sourceAtlas&&
      (part.paneSide===0||part.paneSide===1),'invalid pane material or side');
    return {index:effects.indexOf('glass'),effect:types.glass};
  }
  // 0x389206d1 uses a transparent pass in the live renderer. Opaque
  // materials use the body shader, independently of the paint selector.
  if(part.sourceLens)assert(part.role==='车灯'&&part.lampHousing&&!part.paintable&&!part.lampU&&!part.badgeUV,
    'invalid source lamp cover surface');
  const key=part.lampLens||part.sourceLens?'trim':part.role==='玻璃'?'glass':part.role==='车灯'&&!part.lampHousing&&level!=='base'?'lamp':
    level==='base'?'low':'paint';
  return {index:effects.indexOf(key),effect:types[key]};
}
module.exports={infer,emit,material,types};
