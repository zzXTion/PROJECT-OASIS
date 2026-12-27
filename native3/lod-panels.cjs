'use strict';

const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const {coordinates}=require('./source-colours.cjs');

const levels=['base','mid','hi'];
const panelRoles=new Set(['车身','前盖','后盖']);
const special=['pane','mirrorLens','lampLens','sourceLens','lampCore','lampHousing','lampUV','lampU','lampEdge','outletEdge',
  'emblem','nativeTire','rimPlane','cabinFinish','interiorKey','cabinZone','panelSupport','liveryInk','auxiliaryDoor'];

function fields(value,required,optional=[]){
  return value&&typeof value==='object'&&!Array.isArray(value)&&required.every(k=>Object.hasOwn(value,k))&&
    Object.keys(value).every(k=>required.includes(k)||optional.includes(k));
}

function floats(values,size,name){
  assert(Array.isArray(values)&&values.length===size,`Invalid LOD panel ${name} length`);
  for(const value of values)assert(Number.isFinite(value),`Invalid LOD panel ${name}`);
  const result=Float32Array.from(values);
  assert(result.every(Number.isFinite),`LOD panel ${name} exceeds Float32 range`);
  return result;
}

function mesh(entry,[maxFaces,maxVertices]){
  const vertices=(entry.positions?.length??0)/3,faces=(entry.indices?.length??0)/3;
  assert(Number.isInteger(vertices)&&vertices>=3&&vertices<=maxVertices&&Number.isInteger(faces)&&faces>0&&faces<=maxFaces,
    'LOD panel exceeds its tier budget');
  const positions=floats(entry.positions,3*vertices,'positions'),normals=floats(entry.normals,3*vertices,'normals');
  assert(positions.every(n=>Math.abs(n)<=4),'LOD panel positions must use native vehicle coordinates within ±4 metres');
  for(let i=0;i<normals.length;i+=3)assert(Math.hypot(normals[i],normals[i+1],normals[i+2])>0,'Zero LOD panel normal');
  assert(Array.isArray(entry.indices),'Invalid LOD panel index stream');
  for(const i of entry.indices)assert(Number.isInteger(i)&&i>=0&&i<vertices,'LOD panel index out of range');
  const indices=Uint32Array.from(entry.indices);
  for(let i=0;i<indices.length;i+=3){
    const a=3*indices[i],b=3*indices[i+1],c=3*indices[i+2];
    const x=positions[b]-positions[a],y=positions[b+1]-positions[a+1],z=positions[b+2]-positions[a+2];
    const u=positions[c]-positions[a],v=positions[c+1]-positions[a+1],w=positions[c+2]-positions[a+2];
    assert(y*w!==z*v||z*u!==x*w||x*v!==y*u,'Degenerate LOD panel triangle');
  }
  const uv=entry.uv===undefined?undefined:floats(entry.uv,2*vertices,'UV');
  return {positions,normals,indices,uv};
}

async function prepare(input,budgets){
  const manifest=input?.lodPanels;
  if(manifest===undefined)return;
  assert(fields(manifest,['version','sourceSha256','panels'])&&manifest.version===1&&Array.isArray(manifest.panels)&&
    manifest.panels.length&&typeof manifest.sourceSha256==='string'&&/^[a-f0-9]{64}$/.test(manifest.sourceSha256),'Invalid LOD panel manifest');
  assert(input.bytes&&await V.io.digest(input.bytes)===manifest.sourceSha256,'LOD panel source GLB SHA-256 differs');
  const byLevel=new Map();
  for(const entry of manifest.panels){
    assert(fields(entry,['level','id','positions','normals','indices'],['uv'])&&levels.includes(entry.level)&&
      typeof entry.id==='string'&&/^n\d+p\d+$/.test(entry.id),'Invalid LOD panel entry');
    if(!byLevel.has(entry.level))byLevel.set(entry.level,new Map());
    const level=byLevel.get(entry.level);
    assert(!level.has(entry.id),`Duplicate LOD panel ${entry.level}/${entry.id}`);
    level.set(entry.id,mesh(entry,budgets[entry.level]));
  }
  return byLevel;
}

function unique(parts,id,allowMissing=false){
  const matches=parts.filter(p=>p.id===id);
  assert(matches.length===1||allowMissing&&matches.length===0,`LOD panel ${id} is missing or ambiguous`);
  return matches[0];
}

function replace(m,part,original,input){
  const id=part.id;
  assert(part.link==='chassis'&&part.bone===0&&panelRoles.has(part.role)&&part.alphaMode==='OPAQUE'&&part.alpha===1&&
    !part.doubleSided&&!special.some(key=>part[key])&&!m.shells?.targets?.has(id)&&!m.doorEdges?.locked?.has(id)&&
    original.positions===part.positions&&original.indices===part.indices,
    `LOD panel ${id} must be an opaque chassis exterior without generated geometry`);
  const {positions,normals,indices,uv}=input;
  const result={...part,positions,normals,indices};
  delete result.uv;
  delete result.badgeUV;
  delete result.cabinVertexColor;
  if(part.sourceAtlas){
    const tile=m.appearance?.tiles?.[id];
    assert(tile&&part.badgeUV?.length===part.positions.length/3*2,`LOD panel ${id} has no source-atlas tile`);
    const box=tile.box;
    if(box)assert(uv&&uv.every((n,i)=>n>=box[i%2]&&n<=box[i%2+2]),`LOD panel ${id} requires UVs within the source tile domain`);
    else assert(!uv,`LOD panel ${id} has a constant atlas tile`);
    result.badgeUV=coordinates({id,positions,uv},tile);
  }else assert(!uv&&!part.badgeUV,`LOD panel ${id} has no source-atlas UV route`);
  return result;
}

function apply(m,level,raw,sections,[maxFaces,maxVertices]){
  const requests=m.lodPanels?.get(level);
  if(!requests)return {sections};
  const panels=[],replacements=new Map(),omitted=[];
  for(const [id,input] of requests){
    const part=unique(raw,id),base=unique(sections,id,true);
    const next=replace(m,part,unique(m.originalParts,id),input);
    replacements.set(id,next);
    if(!base)omitted.push(next);
    panels.push({id,link:part.link,faces:next.indices.length/3,vertices:next.positions.length/3,
      replacedFaces:base?base.indices.length/3:0});
  }
  const final=sections.map(p=>replacements.get(p.id)??p).concat(omitted);
  const triangles=final.reduce((n,p)=>n+p.indices.length/3,0);
  const vertices=final.reduce((n,p)=>n+p.positions.length/3,0);
  assert(triangles<=maxFaces&&vertices<=maxVertices,
    `LOD panels exceed the assembled ${level} budget (${triangles}/${maxFaces} faces, ${vertices}/${maxVertices} vertices)`);
  return {sections:final,triangles,restored:omitted.length,panels};
}

module.exports={prepare,apply};
