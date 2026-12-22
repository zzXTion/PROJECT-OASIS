'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');

// Same 98 parameter definitions as the opaque layered shader in
// src/compiler/24-badge-materials.js. The uniforms array starts at data+8.
const layout='d85ed935e93800c8';
function atlasRules(rules,refs){
  const {color,normal}=refs;
  for(const ref of [color,normal]){
    assert(typeof ref?.key==='bigint'&&ref.key>0xffff56e7c92d3d03n&&ref.key<0xffffffffffffffffn,
      '图集纹理编号不在新增范围内');
    assert(Number.isInteger(ref.token)&&ref.token>0&&ref.token<=0xffffffff,'图集纹理名称无效');
  }
  assert(color.key<normal.key&&color.token!==normal.token,'颜色与法线图集标识不匹配');
  function enamel(source){
    const keys=source.keys.slice(),uniforms=source.uniforms.slice(),slots=source.slots.map(s=>s&&s.slice());
    assert(keys.length===198&&uniforms.length===88&&slots.length===23&&
      V.vise.hashBytes(new Uint8Array(Uint32Array.from(keys).buffer))===layout,'图集着色器参数表不匹配');
    for(const i of [0,2,8,13,15,17,21])assert(slots[i]?.length===2,'缺少双层图集贴图槽');
    for(const i of [0,8])slots[i]=[color.key.toString(16),color.token];
    for(const i of [13,21])slots[i]=[normal.key.toString(16),normal.token];
    slots[2]=['5d7a3a87cc19967d',0x5c74c225];
    slots[17]=slots[15].slice();
    const scratch=new DataView(new ArrayBuffer(4));
    for(const [off,value] of [[124,8],[128,5],[180,-1],[208,1]]){
      scratch.setFloat32(0,value,true);
      uniforms[off/4]=scratch.getUint32(0,true);
    }
    return {keys,uniforms,slots};
  }
  return {paint:enamel(rules.paint),low:enamel(rules.low)};
}

function applyUV(vb,part){
  const uv=part.badgeUV,n=vb.count;
  assert(uv instanceof Float32Array&&n>0&&uv.length===2*n&&uv.every(x=>x>=0&&x<=1),
    '图集 UV 数量或范围无效');
  assert(!part.cabinFinish,'独立图集使用车身表面');
  const constant=uv.every((x,i)=>x===uv[i%2]);
  // A single swatch has no UV gradient. Preserve the tangent already built
  // from the normal by mesh.vertices. Textured parts use the real UV frame.
  const lanes=vb.lanes.filter(l=>!constant||l.ch!==11);
  for(const ch of [1,3,4,12])assert(lanes.some(l=>l.ch===ch),'缺少图集顶点通道');
  const source={...part,badgeTangents:constant?new Uint32Array(0):undefined};
  V.compiler._drawable.badgeVertices({...vb,lanes},source);
  return vb;
}
module.exports={atlasRules,applyUV};
