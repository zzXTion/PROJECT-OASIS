'use strict';

const mesh=require('./workshop.cjs').compiler._drawable;
const exterior=new Set(['车身','车门','前盖','后盖','前杠','后杠','翼子板']);
const streams={positions:3,normals:3,badgeUV:2};
const metadata=new Set(['bounds','ancestorNames','cabinBaseFactor']);
const special=['cabinFinish','cabinFaceSelectors','cabinOwnership','interiorKey','cabinZone','displayDomain',
  'inferredDisplay','liveryInk','emblem','doorEdge','badgeTangents',
  'nativePaint','paintable','damage','bind','pane','paneSide','mirrorLens','sourceLens','lampLens',
  'lampHousing','lampU','lampUV','lampName','diodeStrip','ledFloor','tubeFloor','tubeWall','tubeCover',
  'nativeTire','tyreProfile','rimPlane','outletEdge'];

function eligible(part){
  return part.sourceAtlas===true&&part.alpha===1&&part.alphaMode==='OPAQUE'&&exterior.has(part.role)&&
    !special.some(k=>part[k])&&Object.entries(part).every(([key,value])=>{
      if(ArrayBuffer.isView(value))return Object.hasOwn(streams,key)||key==='indices'||key==='uv';
      return !Array.isArray(value)||metadata.has(key);
    });
}

function compact(part){
  if(!eligible(part))return part;
  const {positions,normals,badgeUV,indices,uv}=part;
  if(!(positions instanceof Float32Array)||positions.length<9||positions.length%3)return part;
  const count=positions.length/3;
  if(!Object.entries(streams).every(([key,width])=>{
    const a=part[key];
    return a instanceof Float32Array&&a.length===count*width&&a.every(Number.isFinite);
  })||!((indices instanceof Uint16Array||indices instanceof Uint32Array)&&indices.length>0&&indices.length%3===0&&
    indices.every(i=>i<count)))return part;
  if(normals.some((v,i)=>i%3===0&&Math.abs(v)+Math.abs(normals[i+1])+Math.abs(normals[i+2])<=1e-12))return part;
  if(!badgeUV.every(v=>v>=0&&v<=1))return part;
  if(uv!=null&&!(uv instanceof Float32Array))return part;
  // The reducer may retain the source UV array as metadata. Only an array
  // aligned to this render mesh participates in the vertex remap.
  const alignedUV=uv instanceof Float32Array&&uv.length===count*2;
  const lanes=Object.entries(alignedUV?{...streams,uv:2}:streams).map(([key,width])=>{
    const a=part[key];
    return {key,width,bits:new Uint32Array(a.buffer,a.byteOffset,a.length)};
  });
  const keys=Array.from({length:count},(_,i)=>lanes.map(({bits,width})=>
    bits.subarray(i*width,(i+1)*width).join(',')).join('/'));
  if(new Set(keys).size===count)return part;

  // Equal position, normal and UV can have different tangent frames when
  // their original face fans are different. Preserve the word the GPU uses.
  const before=mesh.atlasTangents({...part,ids:indices});
  const vertices=[],mapped=new Map(),remap=new Uint32Array(count);
  for(const [i,key] of keys.entries()){
    const corner=key+'/'+before[i];
    if(!mapped.has(corner)){
      mapped.set(corner,vertices.length);
      vertices.push(i);
    }
    remap[i]=mapped.get(corner);
  }
  if(vertices.length===count)return part;
  const ids=indices.map(i=>remap[i]);
  for(let i=0;i<ids.length;i+=3){
    if([0,1,2].some(j=>ids[i+j]===ids[i+(j+1)%3]&&indices[i+j]!==indices[i+(j+1)%3]))return part;
  }
  const next={...part,indices:ids,vertexCount:vertices.length};
  for(const {key,width,bits} of lanes){
    const compacted=new Uint32Array(vertices.length*width);
    vertices.forEach((i,j)=>compacted.set(bits.subarray(i*width,(i+1)*width),j*width));
    next[key]=new Float32Array(compacted.buffer);
  }
  // Different accumulation order or magnitudes can still change a rounded
  // tangent after merging vertices with equal original tangent words.
  const after=mesh.atlasTangents({...next,ids});
  return indices.every((i,j)=>before[i]===after[ids[j]])?next:part;
}

module.exports={compact};
