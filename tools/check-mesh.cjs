'use strict';

const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readBundle}=require('./check-lod.cjs');
const {nondegenerate}=require('./lod-surface.cjs');
const {native,compiler}=globalThis.VW;
const digest=value=>createHash('sha256').update(value).digest('hex');

function topology(positions,ids){
  const faces=new Set(),edges=new Map();
  const result={triangles:ids.length/3,zeroArea:0,duplicate:0,boundary:0,nonManifold:0,sameDirection:0};
  function point(i){return positions.subarray(i*3,i*3+3);}
  function edge(a,b){
    const key=Math.min(a,b)*65536+Math.max(a,b);
    let e=edges.get(key);
    if(!e)edges.set(key,e={count:0,balance:0});
    e.count++;
    e.balance+=a<b?1:-1;
  }
  for(let i=0;i<ids.length;i+=3){
    const a=ids[i],b=ids[i+1],c=ids[i+2];
    if(!nondegenerate([point(a),point(b),point(c)])){
      result.zeroArea++;
      continue;
    }
    // Native indices are uint16. An unordered face fits in 48 bits.
    const [x,y,z]=[a,b,c].sort((u,v)=>u-v),key=(x*65536+y)*65536+z;
    if(faces.has(key))result.duplicate++;
    faces.add(key);
    edge(a,b);edge(b,c);edge(c,a);
  }
  for(const e of edges.values()){
    if(e.count===1)result.boundary++;
    else if(e.count>2)result.nonManifold++;
    else if(e.balance)result.sameDirection++;
  }
  return result;
}

// Expand only one stream at a time in face order. Reindexing vertices with
// identical attributes leaves this digest intact, including at UV seams.
function corners(bytes,width,ids){
  const out=Buffer.allocUnsafe(ids.length*width);
  for(let i=0;i<ids.length;i++){
    const at=ids[i]*width;
    assert(at+width<=bytes.length,'Invalid corner offset');
    for(let j=0;j<width;j++)out[i*width+j]=bytes[at+j];
  }
  return digest(out);
}
function inspect(gpu,draw){
  const {vb}=draw,ids=native.fragment.indices(gpu,draw);
  const {positions}=native._preview.geometry(gpu,vb);
  assert(positions.every(Number.isFinite),'Invalid decoded position');
  const streams={position:corners(new Uint8Array(positions.buffer,positions.byteOffset,positions.byteLength),12,ids)};
  for(const [name,channel] of Object.entries({normal:2,uv:3,normalUV:4,joint:8,paintUV:14})){
    const field=vb.fields[channel];
    if(!field){streams[name]=null;continue;}
    const {offset,width,format}=field;
    const bytes=new Uint8Array(gpu.buffer,gpu.byteOffset+offset,vb.n*width);
    streams[name]=[format,width,corners(bytes,width,ids)].join('/');
  }
  return {draw:draw.index,shader:draw.shader,effect:draw.effect,vertices:vb.n,
    padding:draw.ib.faces-ids.length/3,...topology(positions,ids),streams};
}
function audit(file){
  const {model,files}=readBundle(file),layers=[];
  for(const [tier,bytes] of Object.entries(files)){
    const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
    const {gpu,levels}=native.fragment.layout(buffer);
    const rig=digest(JSON.stringify(compiler.readRig(buffer).bones.map(b=>[b.name,b.parent,b.local])));
    assert.equal(levels.length,tier==='mid'?2:1,'Unexpected native layer count');
    for(const [i,draws] of levels.entries()){
      const layer=tier==='mid'?['mid-near','mid-far'][i]:tier;
      layers.push({layer,rig,draws:draws.map(d=>inspect(gpu,d))});
    }
  }
  return {schema:1,model,layers};
}
function compare(a,b){
  assert.equal(a.model,b.model,'Expected the same model ID');
  const changes=[];
  for(const [i,left] of a.layers.entries()){
    const {layer}=left,right=b.layers[i];
    assert.equal(layer,right.layer);
    if(left.rig!==right.rig)changes.push({layer,changed:['rig']});
    for(let slot=0;slot<Math.max(left.draws.length,right.draws.length);slot++){
      const x=left.draws[slot],y=right.draws[slot];
      const changed=!x?['added']:!y?['removed']:Object.keys(x).filter(k=>k!=='streams'&&x[k]!==y[k])
        .concat(Object.keys(x.streams).filter(k=>x.streams[k]!==y.streams[k]));
      if(changed.length)changes.push({layer,slot,changed});
    }
  }
  return changes;
}
module.exports={audit,compare,topology,corners};
if(require.main===module)try{
  const [file,reference,...extra]=process.argv.slice(2);
  const usage='Usage: node tools/check-mesh.cjs candidate.zip [reference.zip]';
  if(file==='--help'&&!reference)console.log(usage);
  else{
    assert(file&&!extra.length,usage);
    const result=audit(file);
    if(reference)result.changes=compare(audit(reference),result);
    console.log(JSON.stringify(result,null,2));
  }
}catch(error){
  console.error(error.message);
  process.exitCode=1;
}
