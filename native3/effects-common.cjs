'use strict';
// Input: the five shared shader layouts in effects.json, or a prior result.
// Calibration: 148 vehicles in the local 1.0.2.1 functional catalogue.
// For each LOD take the first bound instance per effect in the first group.
// This avoids weighting optional variants by how many materials a car has.
// Samples: paint/low/lamp 296 each, trim 587, glass 592. Every replacement
// was observed in a strict majority of the samples for that effect.
// Only common (texture key, token) references are included. No texel data,
// per-car material tables, file paths, or vehicle-specific names are needed.
const assert=require('node:assert/strict');
// Keep a private snapshot so a caller modifying the shared CommonJS JSON
// object later cannot silently change the permitted slot pairs.
const original=JSON.parse(JSON.stringify(require('./effects.json')));
const sharedBody={
  0:['791610a0630895eb',0xf557773d],3:['c519947bda597c29',0xf16081fc],
  6:['8c2357fdd6632efa',0xc9b84a7a],8:['791610a0630895eb',0xf557773d],
  10:['a30a0bf9b5171dae',0xd252767d],13:['ad54f974b44dd962',0x89ae2dd8],
  17:['eec71c7e36e5f055',0x448935d4],18:['c519947bda597c29',0xf16081fc],
  19:['a3f01a6695bbaf51',0x653bca2c],21:['ad54f974b44dd962',0x89ae2dd8]
};
const slots={
  low:sharedBody,
  paint:{...sharedBody,7:['b779c132fe254f7d',0x52f993f3],11:['3efcdaa9ed559fe6',0x58033568],
    12:['2a56e284d28087e1',0x56a14c7c],14:['2a56e284d28087e1',0x56a14c7c],
    15:['c9490fac736ffb5a',0x05ee120c],20:['b779c132fe254f7d',0x52f993f3]},
  trim:{0:['70fdc96dc6b44b63',0x66f23242],1:['2a56e284d28087e1',0x56a14c7c],
    5:['78d93e08a015f5b5',0xd59e55eb],8:['9fdffaaf9a5ea9a3',0x72263158]},
  glass:{17:['c526ca4dfeace569',0xce1d9c0e]}
};
// Byte offsets relative to the material data pointer at shader +8. Its first
// eight bytes are the constant-buffer link, outside the uniforms array.
const scalars={
  low:{132:3.5,136:2.5},
  paint:{20:1,24:1,48:1,108:1,112:1,132:3.5,136:2.5,336:24,340:24},
  trim:{20:.2,120:.01,156:.15,216:1,220:1,224:1,248:.0025,260:.005,
    280:1,296:1.584,320:1,328:.05},
  glass:{152:1,364:1}
};
function sameSlot(a,b){
  return b===null?a===null:
    Array.isArray(a)&&a.length===2&&a[0]===b[0]&&a[1]===b[1];
}
function applyCommon(rules){
  // Public input is closed over known shader signatures and bindings. Refuse
  // unrelated keys even in unmodified slots. Allocate fresh arrays at every level.
  const result={},bits=new DataView(new ArrayBuffer(4));
  assert(rules&&Object.keys(rules).length===Object.keys(original).length);
  for(const [name,layout] of Object.entries(original)){
    const row=rules[name];
    assert(row&&Array.isArray(row.keys)&&Array.isArray(row.uniforms)&&Array.isArray(row.slots));
    assert.deepEqual(row.keys,layout.keys);
    assert.equal(row.uniforms.length,layout.uniforms.length);
    assert.equal(row.slots.length,layout.slots.length);
    const uniforms=Array.from(row.uniforms);
    assert(uniforms.every(x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff));
    for(const [offset,value] of Object.entries(scalars[name]||{})){
      const index=(Number(offset)-8)/4;
      assert.equal(layout.uniforms[index],0);
      if(uniforms[index]!==0)continue;
      bits.setFloat32(0,value,true);
      uniforms[index]=bits.getUint32(0,true);
    }
    const refs=layout.slots.map((base,i)=>{
      const expected=slots[name]?.[i]||base;
      assert(sameSlot(row.slots[i],base)||sameSlot(row.slots[i],expected));
      return expected===null?null:expected.slice();
    });
    result[name]={keys:row.keys.slice(),uniforms,slots:refs};
  }
  return result;
}
module.exports={applyCommon};
