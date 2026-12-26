'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');

function prepareFinishes(panels,painted,images){
  const result={},cabinParts=[],selectors=new Set();
  if(painted.length)result.bodyFinish=require('./paint.cjs').finish(painted,images);
  for(const p of panels){
    if((p.role!=='内饰'&&!p.cabinOwnership&&!V.cabin.trim(p))||p.lampHousing||p.nativeTire||p.mirrorLens||
       /^wheel_/.test(p.link)||p.sourceLens||p.liveryInk)continue;
    const finish=V.cabin.finish(p,p.cabinEdit??p.edit);
    // Selector 11 also drives the reduced lamp effect on this engine.
    p.cabinFinish=finish==='rubber'?'plastic':finish;
    const selector=V.cabin.finishes[p.cabinFinish].selector;
    cabinParts.push({id:p.id,selector});
    selectors.add(selector);
  }
  if(cabinParts.length){
    result.cabinParts=cabinParts;
    result.cabinFinishes=[...selectors].sort((a,b)=>a-b);
  }
  return result;
}
function passes(a,parts,level){
  if(a?.cabinNative){
    const external=(a.cabinParts?.length||0)!==Object.keys(a.tiles).length||a.lining;
    return a.cabinNative.tiers[level]||require('./cabin-native.cjs').planPasses(a,external?[120,...a.cabinFinishes]:a.cabinFinishes);
  }
  if(a?.cabinFinishes){
    return (a.cabinParts?.length||0)===Object.keys(a.tiles).length&&!a.lining?[true]:[false,true];
  }
  if(!a&&parts?.some(p=>p.badgeUV&&p.cabinFinish))
    return parts.some(p=>p.badgeUV&&!p.cabinFinish)?[false,true]:[true];
  return [false];
}
// The shader's selector must remain constant throughout a draw. Partition
// the render copy after LOD generation, preserving all original positions,
// atlas coordinates, normals and rigid assignments at duplicate corners.
function partition(p){
  const tags=p.cabinFaceSelectors,{indices,positions,normals,badgeUV}=p;
  assert(tags.length*3===indices.length&&badgeUV?.length*3===positions.length*2,
    'cabin region geometry mismatch');
  const counts=new Map();
  for(const tag of tags)counts.set(tag,(counts.get(tag)||0)+1);
  const out=[];
  for(const [tag,faces] of counts){
    const zone=tag>=128?tag-128:undefined;
    const finish=V.cabin.fromSelector(zone===undefined?tag:p.cabinZoneSelectors?.[zone]);
    assert(finish&&finish!=='rubber'&&V.cabin.finishes[finish].selector===(zone===undefined?tag:p.cabinZoneSelectors[zone]),'unknown cabin region');
    const item={...p,cabinFinish:finish,...(zone===undefined?{}:{cabinZone:zone})};
    delete item.cabinFaceSelectors;
    if(counts.size===1)return [item];
    const ids=new Uint32Array(faces*3),remap=new Uint32Array(positions.length/3);
    let offset=0,count=0;
    for(let i=0;i<tags.length;i++)if(tags[i]===tag)for(let j=i*3;j<i*3+3;j++){
      const src=indices[j];
      if(!remap[src])remap[src]=++count;
      ids[offset++]=remap[src]-1;
    }
    const compact=(values,width)=>{
      const dst=new Float32Array(count*width);
      for(let i=0;i<remap.length;i++)if(remap[i]){
        const at=(remap[i]-1)*width;
        for(let j=0;j<width;j++)dst[at+j]=values[i*width+j];
      }
      return dst;
    };
    out.push({...item,indices:ids,positions:compact(positions,3),normals:compact(normals,3),
      badgeUV:compact(badgeUV,2),vertexCount:count});
  }
  return out;
}
function regionSections(sections,maxVertices,report){
  if(!sections.some(p=>p.cabinFaceSelectors))return sections;
  const batches=p=>Math.ceil(p.indices.length/65535);
  let room=maxVertices-sections.reduce((n,p)=>n+p.positions.length/3,0);
  let draws=1024-sections.reduce((n,p)=>n+batches(p),0);
  const output=[];
  report.mixed=0;report.extraVertices=0;report.fallbacks=0;
  for(const p of sections){
    if(!p.cabinFaceSelectors){output.push(p);continue}
    const groups=partition(p);
    const extra=groups.reduce((n,q)=>n+q.positions.length/3,0)-p.positions.length/3;
    const increase=groups.reduce((n,q)=>n+batches(q),0)-batches(p);
    if(extra>room||increase>Math.max(0,draws)){
      // Keep the dominant material and geometry on a constrained tier.
      report.fallbacks++;output.push(p);continue;
    }
    draws-=increase;room-=extra;report.extraVertices+=extra;
    if(groups.length>1)report.mixed++;
    output.push(...groups);
  }
  return output;
}
function validateStudy(a,parts){
  const study=a.cabinMaterialStudy;
  // Older 1.2.2 experiments recorded measurements without a mode or
  // per-tier fidelity report. They do not claim a region assignment.
  if(!a.cabinFidelity&&!study?.mode&&!parts.some(p=>p.regions))return;
  assert(study?.mode==='source-pbr-discrete'&&Array.isArray(study.samples)&&
    study.samples.length===parts.length,'missing cabin material measurements');
  const samples=study.samples,unit=x=>Number.isFinite(x)&&x>=-1e-7&&x<=1+1e-7;
  for(const [i,s] of samples.entries()){
    const p=parts[i];
    assert(s.id===p.id&&s.selector===p.selector&&V.cabin.fromSelector(s.original)&&
      typeof s.available==='boolean','invalid cabin material assignment');
    if(s.decision==='manual')assert(!p.regions&&s.original===s.selector,'manual cabin finish changed');
    if(s.regionSamples!==undefined||a.cabinNative&&p.regions){
      const q=s.regionSamples;
      assert(s.available&&p.regions&&Array.isArray(q)&&q.length&&q.length<=p.regions.length&&
        new Set(q.map(x=>x.selector)).size===q.length&&
        q.every(x=>p.regions.some(r=>r.selector===x.selector)&&Number.isFinite(x.area)&&
          x.area>0&&unit(x.metallic)&&unit(x.roughness))&&
        Math.abs(q.reduce((n,x)=>n+x.area,0)-s.area)<=s.area*1e-5,'invalid cabin region sample');
    }
    if(!s.available){
      assert(!p.regions&&s.original===s.selector&&typeof s.reason==='string','invalid cabin fallback');
      continue;
    }
    assert(Number.isInteger(s.points)&&s.points>0&&s.points<=24000000&&
      Number.isFinite(s.area)&&s.area>0&&Number.isFinite(s.masked)&&s.masked>=0&&
      [s.opaque,s.metallic,s.roughness,s.metallicSD,s.roughnessSD].every(unit),'invalid cabin PBR values');
    for(const k of ['specular','clearcoat','clearcoatRoughness','transmission','sheen','sheenRoughness','occlusion'])
      if(s[k]!==undefined)assert(unit(s[k]),'invalid cabin map measurement');
    if(s.dielectricF0)assert(Array.isArray(s.dielectricF0)&&s.dielectricF0.length===3&&
      s.dielectricF0.every(unit),'invalid cabin reflection measurement');
  }
  assert(study.mixed===parts.filter(p=>p.regions).length&&
    study.read===samples.filter(s=>s.available&&s.usesMR).length&&
    study.refined===samples.filter(s=>s.original!==s.selector).length&&
    study.authored===samples.filter(s=>s.decision==='manual').length&&
    study.unavailable===samples.filter(s=>!s.available||s.missing?.length).length,
    'cabin material counts mismatch');
}
function validateFinishes(appearance,definitions){
  assert.equal(appearance?.bodyFinish,definitions?.bodyFinish,'body finish mismatch');
  assert.deepEqual(appearance?.cabinFinishes,definitions?.cabinFinishes,'cabin finish mismatch');
  if(appearance?.bodyFinish)assert(appearance.paint?.ids?.length>0,'missing paint for body finish');
  const edge=appearance?.doorEdges;
  const parts=appearance?.cabinParts??(edge?[]:undefined);
  if(!parts&&!appearance?.cabinFinishes)return;
  assert(Array.isArray(parts)&&(parts.length||edge&&V.cabin.fromSelector(edge.selector))&&parts.length<=Object.keys(appearance.tiles||{}).length&&
    new Set(parts.map(p=>p.id)).size===parts.length,'invalid cabin atlas assignments');
  for(const p of parts)assert(Object.hasOwn(appearance.tiles,p.id)&&V.cabin.fromSelector(p.selector)&&
    !appearance.emblems?.some(e=>e.id===p.id),'invalid cabin atlas selector');
  const selectors=parts.map(p=>p.selector);
  for(const p of parts)if(p.regions!==undefined){
    const rows=p.regions;
    assert(Array.isArray(rows)&&rows.length>=2&&rows.length<=6&&rows.some(r=>r.selector===p.selector)&&
      rows.every((r,i)=>V.cabin.fromSelector(r.selector)&&(!i||r.selector>rows[i-1].selector)&&
        Number.isSafeInteger(r.faces)&&r.faces>0)&&rows.reduce((n,r)=>n+r.faces,0)<=8000000,
      'invalid cabin regions');
    selectors.push(...rows.map(r=>r.selector));
  }
  if(edge)selectors.push(edge.selector);
  assert.deepEqual([...new Set(selectors)].sort((a,b)=>a-b),appearance.cabinFinishes,
    'cabin atlas selector mismatch');
  validateStudy(appearance,parts);
}

// Same 98 parameter definitions as the opaque layered shader in
// src/compiler/24-badge-materials.js. The uniforms array starts at data+8.
const layout='d85ed935e93800c8';
function atlasRules(rules,refs,cabin=false,recipe){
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
    // Match src/compiler/24-badge-materials.js for both branches. The
    // diffuse/normal maps remain shared, but the uniforms must not be.
    const profile=cabin?[[124,3.5],[128,2.5],[180,0],[208,0]]:[[124,8],[128,5],[180,-1],[208,1]];
    for(const [off,value] of profile){
      scratch.setFloat32(0,value,true);
      uniforms[off/4]=scratch.getUint32(0,true);
    }
    if(recipe){
      const {white,control}=require('./cabin-native.cjs');
      if(recipe.white!==null)slots[recipe.white]=white.slice();
      if(recipe.baseControl)slots[0]=control.slice();
      for(const [j,h] of [0x52d8a564,0x6f07eed1].entries()){
        const at=keys.indexOf(h),offset=16+32*j;
        assert(at>=2&&at%2===0&&keys[at+1]===(0x400003|(offset<<8)),'layer tint ABI mismatch');
        uniforms[offset/4]=recipe.tint[j]?0x3f800000:0;
      }
    }
    return {keys,uniforms,slots};
  }
  return {paint:enamel(rules.paint),low:enamel(rules.low)};
}

function applyUV(vb,part,a){
  const uv=part.badgeUV,n=vb.count;
  assert(uv instanceof Float32Array&&n>0&&uv.length===2*n&&uv.every(x=>x>=0&&x<=1),
    '图集 UV 数量或范围无效');
  const constant=uv.every((x,i)=>x===uv[i%2]);
  // A single swatch has no UV gradient. Preserve the tangent already built
  // from the normal by mesh.vertices. Textured parts use the real UV frame.
  const lanes=vb.lanes.filter(l=>!constant||l.ch!==11);
  for(const ch of [1,3,4,12])assert(lanes.some(l=>l.ch===ch),'缺少图集顶点通道');
  const source={...part,badgeTangents:constant?new Uint32Array(0):undefined};
  V.compiler._drawable.badgeVertices({...vb,lanes},source);
  if(a?.cabinNative&&part.cabinFinish){
    const selector=V.compiler._drawable.surfaceSelector(part);
    const y=require('./cabin-native.cjs').profile(a,selector).auxY;
    const d=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.byteLength);
    for(const ch of [14,15]){
      const l=lanes.find(l=>l.ch===ch);assert(l?.width===4,'invalid auxiliary UV');
      for(let i=0;i<n;i++)d.setUint32(l.start+i*4,y*0x20000000,true);
    }
  }
  return vb;
}
module.exports={atlasRules,applyUV,prepareFinishes,passes,validateFinishes,regionSections};
