'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const glazing=require('./lamp-glazing.cjs');
const {side,valid}=V.model.lensTint;
// Keep the original five passes (including the clear synthetic cover).
// Imported lenses get independent tintoverride values before the atlas.
const first=5;
function configure(lamps,parts,bounds,overrides={}){
  assert(overrides&&typeof overrides==='object'&&!Array.isArray(overrides)&&
    Object.entries(overrides).every(([key,t])=>(key==='front'||key==='rear')&&valid(t)),'Invalid lens tint');
  if(!lamps.sourceLenses?.length)return;
  const imported=new Map(parts.filter(p=>p.sourceLens).map(p=>[p.id,p])),slots=new Map();
  const selected=glazing.choices(lamps),manual=lamps.coverReport?.overrides??{};
  for(const cover of lamps.sourceLenses){
    const p=imported.get(cover.id);
    assert(p&&p.link===cover.link,'Missing source lens');
    const end=side(p.bounds,bounds),tone=overrides[end]??{color:p.color,opacity:p.alpha};
    assert(valid(tone),'Invalid lens material');
    // vehicle() drops p.edit before appearance.prepare() samples textures
    // and configures the same source lenses again.
    if(p.edit)p.manualLensMaterial=!!p.edit.color||p.edit.lensOpacity!==undefined;
    const edited=overrides[end]||p.manualLensMaterial||
      Object.hasOwn(manual,p.id)||Object.hasOwn(manual,p.coverSourceId??p.id);
    const profile=edited?undefined:selected.get(p.id)?.profile;
    if(profile===undefined)delete cover.glazing;
    else cover.glazing=profile;
    const color=tone.color.toLowerCase(),alpha=tone.opacity,key=color+'/'+Math.fround(alpha)+'/'+(profile??'');
    if(!slots.has(key))slots.set(key,first+slots.size);
    p.lensShader=slots.get(key);
    Object.assign(cover,{side:end,color,alpha,shader:p.lensShader});
  }
  glazing.report(lamps,selected,true);
}
function shades(lamps){
  const covers=lamps?.sourceLenses??[],list=[];
  // Packages made before 1.0.5 share the clear trim in slot 3.
  if(covers.every(c=>c.shader===undefined&&c.color===undefined&&c.glazing===undefined))return list;
  for(const {shader,color,alpha,side,glazing:profile} of covers){
    const i=shader-first,tint={color,opacity:alpha};
    if(profile!==undefined)tint.glazing=profile;
    assert(Number.isInteger(shader)&&i>=0&&i<=list.length&&i<4096&&
      (side==='front'||side==='rear')&&valid(tint),'Invalid cover shader');
    if(i===list.length)list.push(tint);
    else assert(color===list[i].color&&Math.fround(alpha)===Math.fround(list[i].opacity)&&
      profile===list[i].glazing,'Conflicting cover tints');
  }
  return list;
}
const atlasStart=lamps=>first+shades(lamps).length;
function withTint(rule,tint){
  if(tint?.glazing!==undefined)rule=glazing.rule(tint.glazing);
  const i=rule.keys.indexOf(0xf08653a5);
  assert(valid(tint)&&i>=2&&!(i%2)&&rule.keys[i+1]===0x01003003,'Invalid lens tint layout');
  const rgba=Float32Array.from([...V.model._materials.linearColor(tint.color),tint.opacity]);
  const uniforms=rule.uniforms.slice();
  uniforms.splice(12,4,...new Uint32Array(rgba.buffer));
  return {...rule,uniforms};
}
let template;
function read(buffer,gpuOffset,slot,expected){
  const cpu=new DataView(buffer,16,gpuOffset-16),u=p=>cpu.getUint32(p,true);
  function ref(p){
    const q=u(p)-0x50000000;
    assert(!u(p+4)&&q>=512&&q<cpu.byteLength,'Invalid lens pointer');
    return q;
  }
  const group=ref(ref(24)+16);
  assert(Number.isInteger(slot)&&slot>=first&&slot<cpu.getUint16(group+24,true),'Invalid lens slot');
  const shader=ref(ref(group+16)+8*slot),data=ref(shader+8),keys=ref(shader+32),slots=ref(shader+16);
  assert(u(shader)===0x389206d1&&u(shader+4)===0x6d657461&&!u(shader+24)&&u(shader+56)===(536<<16|256)&&
    u(shader+60)===0xff02&&ref(data)===data+8&&slots===data+392,'invalid transparent lamp cover pass');
  const rgba=[0,1,2,3].map(i=>cpu.getFloat32(data+56+i*4,true));
  const tint={color:V.model._materials.colorHex(rgba),opacity:rgba[3]};
  template??=require('./effects-common.cjs').applyCommon(require('./effects.json')).trim;
  const rule=withTint(template,expected??{...tint,glazing:glazing.identify(i=>u(data+8+4*i))});
  assert(rule.keys.every((x,i)=>u(keys+4*i)===x)&&rule.uniforms.every((x,i)=>u(data+8+4*i)===x),'Invalid lens uniforms');
  for(const [i,entry] of rule.slots.entries()){
    const at=slots+8*i;
    if(!entry){assert(!u(at)&&!u(at+4),'Unexpected lens texture');continue}
    const tag=ref(ref(at)+48),prefix=ref(tag)-5;
    assert(u(prefix)===6&&u(prefix+8)===entry[1]&&cpu.getBigUint64(tag+8,true)===BigInt('0x'+entry[0]),'Invalid lens texture');
  }
  return tint;
}
function verify(buffer,gpuOffset,lamps){
  glazing.report(lamps,glazing.choices(lamps),false);
  shades(lamps).forEach((tone,i)=>read(buffer,gpuOffset,first+i,tone));
}
module.exports={configure,shades,atlasStart,withTint,read,verify};
