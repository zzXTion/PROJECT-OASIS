'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const {coordinates}=require('./source-colours.cjs');
const {pack}=require('./paint-damage.cjs');
const shell=require('./damage-shell.cjs');
const finishes={matte:'plastic',satin:'carbon',metal:'metal'};
const door=/^door_[dp]side_[fr]$/;
const sides=['front','rear','bottom'];

function style(spec){
  const color=spec.doorEdgeColor??'#000000',material=spec.doorEdgeMaterial??'matte';
  assert(typeof color==='string'&&/^#[a-f\d]{6}$/i.test(color)&&typeof material==='string'&&
    Object.hasOwn(finishes,material),'车门补边颜色或材质无效。');
  return {color:color.toLowerCase(),material,selector:V.cabin.finishes[finishes[material]].selector};
}

// Derive normals after the rigid change of basis. The planner already
// supplies outward winding. A reversed copy would Z-fight on a closed door.
function strip(plan,convert,offset,owner,finish,seen){
  const {positions:p,indices:ix}=plan;
  assert(p.length%3===0&&ix.length%3===0&&ix.length>0,'车门补边网格无效。');
  const positions=new Float32Array(p.length),normals=new Float32Array(p.length),ids=[];
  const points=[];
  for(let j=0;j<p.length;j+=3){
    positions.set(convert(offset.map((v,k)=>p[j+k]+v)),j);
    points.push(positions.subarray(j,j+3).join(','));
  }
  for(let j=0;j<ix.length;j+=3){
    const face=[ix[j],ix[j+1],ix[j+2]];
    assert(face.every(i=>Number.isInteger(i)&&i>=0&&i<points.length),'车门补边索引越界。');
    const key=face.map(i=>points[i]).sort().join('/');
    if(seen.has(key))continue;
    const [a,b,c]=face.map(i=>3*i);
    const [x,y,z]=[0,1,2].map(k=>positions[b+k]-positions[a+k]);
    const [u,v,w]=[0,1,2].map(k=>positions[c+k]-positions[a+k]);
    const n=[y*w-z*v,z*u-x*w,x*v-y*u],length=Math.hypot(...n);
    if(length<1e-12)continue;
    for(const i of [a,b,c])for(let k=0;k<3;k++)normals[i+k]+=n[k]/length;
    ids.push(...face);seen.add(key);
  }
  if(!ids.length)return;
  for(let j=0;j<normals.length;j+=3){
    const length=Math.hypot(normals[j],normals[j+1],normals[j+2])||1;
    for(let k=0;k<3;k++)normals[j+k]/=length;
  }
  return {id:plan.id+'@edge-'+plan.edge,name:'Door edge',role:'内饰',paintable:false,doorEdge:true,
    bone:owner.bone,link:owner.link,positions,normals,indices:Uint32Array.from(ids),cabinFinish:finish};
}

// A folded lip with a different material can own the last few millimetres
// of the opening. Preserve it only when two distinct seam vertices touch.
function lockLips(generated,parts,locked){
  const contacts=new Map();
  const key=(p,i)=>[0,1,2].map(k=>Math.round(p.positions[3*i+k]*1e6)).join(',');
  for(const p of generated){
    if(!contacts.has(p.link))contacts.set(p.link,new Set());
    const keys=contacts.get(p.link);
    for(const i of p.indices)keys.add(key(p,i));
  }
  for(const p of parts){
    const keys=contacts.get(p.link);
    if(!keys||locked.has(p.id)||p.pane||p.role==='玻璃')continue;
    let first;
    for(const i of p.indices){
      const point=key(p,i);
      if(!keys.has(point))continue;
      if(first&&point!==first){locked.add(p.id);break}
      first=point;
    }
  }
}

// Generated surfaces are render-only. They must never participate in
// source assignments, hinge fitting, panel classification or collision.
function prepare(model,spec,parts,edits,convert,warnings){
  const report={...style(spec),panels:[]},generated=[],locked=new Set();
  const byId=new Map(parts.map(p=>[p.id,p])),seen=new Map();
  for(const plan of V.model.doorEdgePlans(model,spec)){
    const {id,innerId,edge,link}=plan;
    const outer=byId.get(id),inner=byId.get(innerId);
    const offset=i=>edits[i]?.offset??[0,0,0],shift=offset(id),other=offset(innerId);
    if(!door.test(link)||!sides.includes(edge)||
       ![outer,inner].every(p=>p?.link===link&&!p.pane&&p.role!=='玻璃')||
       shift.some((v,k)=>v!==other[k])){
      warnings.push(link+' 门板绑定或位置已改变，已跳过不匹配的补边。');continue;
    }
    if(!seen.has(link))seen.set(link,new Set());
    const part=strip(plan,convert,shift,outer,finishes[report.material],seen.get(link));
    if(!part)continue;
    locked.add(id);locked.add(innerId);
    generated.push(part);
    report.panels.push({id,innerId,link,edge,triangles:part.indices.length/3});
  }
  if(!generated.length){
    warnings.push('未识别到可安全连接的车门内外板边界，已保留原网格。');return;
  }
  lockLips(generated,parts,locked);
  return {parts:generated,locked,report};
}

// Reserve the two receiving panels as well as the strip. Clustering either
// panel separately can move its boundary off the strip even if it survives.
function reduce(raw,shells,edges,faces,vertices){
  if(!edges)return shell.reduce(raw,shells,faces,vertices);
  const fixed=edges.parts.slice(),rest=[];
  for(const p of raw)(edges.locked.has(p.id)?fixed:rest).push(p);
  assert.equal(fixed.length,edges.parts.length+edges.locked.size,'车门补边缺少对应的门板。');
  const f=fixed.reduce((s,p)=>s+p.indices.length/3,0),v=fixed.reduce((s,p)=>s+p.positions.length/3,0);
  assert(f<faces&&v<vertices,'车门补边所需的原门板超出模型预算，请简化门板或关闭补边。');
  const result=shell.reduce(rest,shells,faces-f,vertices-v);
  result.sections=result.sections.concat(fixed);
  result.triangles+=f;result.vertices+=v;
  return result;
}

function applyAtlas(edges,detail,tile){
  detail.doorEdges={...edges.report,tile};
  detail.cabinFinishes=[...new Set([...(detail.cabinFinishes||[]),edges.report.selector])].sort((a,b)=>a-b);
  for(const p of edges.parts){
    p.sourceAtlas=true;
    p.badgeUV=coordinates(p,tile);
  }
}

function checkAtlas(info,rgba,assignments){
  const {x,y,width,height}=info.tile,offset=4*(2048*(y+2)+x+2);
  const expected=style({doorEdgeColor:info.color,doorEdgeMaterial:info.material});
  const rgb=[1,3,5].map(i=>parseInt(expected.color.slice(i,i+2),16));
  assert(width===4&&height===4&&Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&x<=2044&&y>=0&&y<=2044&&
    [...rgb,255].every((c,i)=>rgba[offset+i]===c)&&info.selector===expected.selector,'车门补边颜色或材质回读不一致。');
  const parts=new Map(assignments.map(p=>[p.id,p]));
  assert(info.panels.length&&info.panels.every(({id,innerId,link,edge,triangles})=>
    door.test(link)&&sides.includes(edge)&&Number.isSafeInteger(triangles)&&triangles>0&&
    [id,innerId].every(key=>parts.get(key)?.link===link&&!parts.get(key).pane)),'车门补边归属不一致。');
}

// Read every indexed corner from the actual GPU buffer, including the
// second pass in the mid resource. checkMotion checks the deformation cage
// and hinge of every door vertex in the same layout.
function verify({levels,gpu},bones,level,appearance,motion,lamps){
  const info=appearance.doorEdges,{x,y}=info.tile,uv=pack((x+2)/2048,(y+2)/2048);
  const expected={},passes=require('./atlas-shader.cjs').passes(appearance,null,level);
  for(const {link,triangles} of info.panels)expected[link]=(expected[link]||0)+triangles;
  const layers=levels.map((draws,i)=>{
    const counts={},low=level==='base'||i===1;
    const seams=new Map(),panels=new Map();
    for(const link of Object.keys(expected)){seams.set(link,new Set());panels.set(link,new Set())}
    const effect=require('./effects.cjs').types[low?'low':'paint'];
    const shader=require('./diode-strip.cjs').atlasStart(draws,lamps,level,appearance)+require('./interior-plan.cjs').extra(appearance,level)+i*passes.length+passes.indexOf(require('./cabin-native.cjs').material(appearance,info.selector));
    for(const draw of draws){
      const fields=draw.vb.fields,joint=fields[8],lane=fields[3],color=fields[1];
      if(!lane||!joint||!color||draw.effect!==effect)continue;
      const link=bones[gpu.getUint16(joint.offset,true)]?.name;
      if(!seams.has(link))continue;
      const indices=V.native.fragment.indices(gpu,draw);
      for(let j=0;j<indices.length;j+=3){
        const edge=draw.shader===shader&&gpu.getUint32(lane.offset+4*indices[j],true)===uv;
        const keys=(edge?seams:panels).get(link);
        for(let k=j;k<j+3;k++)keys.add(gpu.getBigUint64(fields[17].offset+8*indices[k],true));
        if(!edge)continue;
        assert(motion[link]?.follows,'补边没有跟随可动车门。');
        for(let k=j;k<j+3;k++){
          const index=indices[k];
          assert(gpu.getUint32(lane.offset+4*index,true)===uv&&
            gpu.getUint8(color.offset+4*index+3)===info.selector,'车门补边的表面或纹理不一致。');
        }
        counts[link]=(counts[link]||0)+1;
      }
    }
    assert.deepEqual(counts,expected,'车门补边面数或归属不一致。');
    const contacts={};
    for(const [link,keys] of seams){
      contacts[link]=[...keys].filter(k=>panels.get(link).has(k)).length;
      assert(contacts[link]>=4,'车门补边的端点未与原板共用形变坐标。');
    }
    return {counts,contacts};
  });
  return {triangles:info.panels.reduce((s,p)=>s+p.triangles,0),layers};
}
module.exports={prepare,reduce,applyAtlas,checkAtlas,verify};
