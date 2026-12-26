'use strict';
// Offline only. Run: node tools/build-lamp-library.cjs <game folder>
// Or set VW_GAME and run: node tools/build-lamp-library.cjs --check
// Read verified stock fragments and lamp catalogues, never the current
// garage. No triangles, original station lists, UVs or textures are saved.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {inflateSync}=require('node:zlib'),{createHash}=require('node:crypto');
const V=require('../native3/workshop.cjs'),{measure}=require('../native3/lamp-features.cjs');
const {inventory}=require('./lamp-cells-stock.cjs');
const destination=path.resolve(__dirname,'../native3/lamp-library.json');
const chamberFile=path.resolve(__dirname,'../native3/lamp-cells.json');
const effects=new Map([[0x03b27476,'addressed'],[0x29648098,'strip'],[0x59c1d684,'guide']]);
const round=(x,scale)=>Math.round(x*scale)/scale||0;
const clamp=v=>Math.min(1,Math.max(0,v));
const ids=Object.keys(V.compiler.lampIndex.cars).sort();
// The legacy research donor index was captured with four modified high
// detail pages. Pin those pages to independently audited original hashes.
// A corrected source index will use its own hashes without any override.
const originalHashes=new Map([
  ['a76f5d5ec4578f481a85d7583549eb00242ad1d6758a4659ade4245d37970c72','c5049ead0f280b64ec59e4dbb841746a8901e177434ff538af5b314322320634'],
  ['eb5a1011f102a4cfb81b5fbc48ca5cedf4ac9fec17cbfa7ad9f38b813e83378c','923c8a23a0e8a62667a46b8a7b49a9b89d7a87e1f33a0c1a69a06fee3e7c2ad8'],
  ['d9435c6c4e328c8a8bfaed48bbbc73cb0709b663178eba4324c44cb695b66569','4826d8c5e32f13471b771cd11d19878877342b93b2945945467988e0cd08953c'],
  ['bd0b510eee77307f84135d8ad43281d4c3dac2cf44743012aeecebf699395a2c','85ea36e15c23afc89c92622a2b14129a47c330c57eceb7dc2a18aa34a562338f']
]);
function levelsFile(game){
  assert(game,'Specify the 1.0.2.1 game directory or set VW_GAME');
  const name='levels.rpf',file=path.join(game,name),size=fs.statSync(file).size;
  assert.equal(size,76155065056,'Expected original 1.0.2.1 levels.rpf');
  const fd=fs.openSync(file,'r');
  function read(at,bytes){
    assert(Number.isSafeInteger(at)&&Number.isSafeInteger(bytes)&&at>=0&&bytes>0&&bytes<=128*1024*1024&&at+bytes<=size);
    const b=Buffer.allocUnsafe(bytes);
    assert.equal(fs.readSync(fd,b,0,bytes,at),bytes,'Incomplete archive read');
    return b;
  }
  return {name,size,read,slice:(a,b)=>new Blob([read(a,b-a)]),close:()=>fs.closeSync(fd)};
}
// Start with hi. A missing joint can be present on the first mid layer.
// Do not combine overlapping geometry from different LODs.
function readTier(file,id,tier){
  const [nc,blocks]=V.compiler.stockIndex[id][tier];
  const sum=list=>list.reduce((n,r)=>n+r[2],0);
  const cpu=sum(blocks.slice(0,nc)),gpu=sum(blocks.slice(nc));
  assert(cpu>0&&gpu>0&&!(cpu%16||gpu%16)&&cpu+gpu<128*1024*1024);
  const out=Buffer.alloc(16+cpu+gpu);
  [0x38435352,0x1f62,cpu|6,gpu|2].forEach((v,i)=>out.writeUInt32LE(v,i*4));
  let cursor=16;
  for(const [start,bytes,plain,digest] of blocks){
    const block=inflateSync(file.read(start,bytes),{maxOutputLength:plain});
    assert.equal(block.length,plain,id+' block length');
    const expected=originalHashes.get(digest)??digest;
    assert.equal(createHash('sha256').update(block).digest('hex'),expected,id+' block mismatch');
    cursor+=block.copy(out,cursor);
  }
  assert.equal(cursor,out.length);
  return out.buffer;
}
function emitters(buffer,groups,tier,capture=false,addresses=false){
  const {gpu,levels}=V.native.fragment.layout(buffer),{bones}=V.compiler.readRig(buffer);
  assert.equal(levels.length,tier==='hi'?1:2);
  const meshes=new Map(),parts=capture?inventory(bones,groups):null;
  for(const draw of levels[0]){
    parts?.collect(gpu,draw);
    const kind=effects.get(draw.effect);
    if(!kind)continue;
    const f=draw.vb.fields,j=f[8];
    if(!j&&kind==='strip')continue; // no control owner on decorative strips
    assert(([1,2].includes(j?.width)||kind==='guide'&&j?.width===4)&&f[1]?.width===4,
      'Missing joint or selector channel');
    const joint=i=>j.width===1?gpu.getUint8(j.offset+i):j.width===2?gpu.getUint16(j.offset+i*2,true):
      gpu.getUint32(j.offset+i*4,true);
    const selector=i=>gpu.getUint8(f[1].offset+4*i+3);
    const ix=V.native.fragment.indices(gpu,draw);
    let vertices;
    const remap=new Map();
    for(let i=0;i<ix.length;i+=3){
      const a=ix[i],b=ix[i+1],c=ix[i+2],bone=joint(a),name=bones[bone]?.name;
      if(!groups.has(name))continue;
      const code=selector(a);
      // The stock dynamic shader uses several selectors on one emitter.
      // Some centre stops are entirely selector 203 or 255. Keep the
      // joint's whole emitter, never the glass or ordinary body shaders.
      assert(joint(b)===bone&&joint(c)===bone,'Mixed lamp owners');
      const tag=kind==='addressed'&&code===23?'insert':kind;
      if(!meshes.has(name))meshes.set(name,{positions:[],indices:[],materials:new Set(),attributes:[],tier});
      const mesh=meshes.get(name);
      mesh.materials.add(tag);
      mesh.attributes.push({index:draw.shader,material:tag,selectors:[code,selector(b),selector(c)]});
      vertices??=V.native._preview.geometry(gpu,draw.vb).positions;
      for(const v of [a,b,c]){
        if(!remap.has(v)){
          remap.set(v,mesh.positions.length/3);
          mesh.positions.push(vertices[3*v],-vertices[3*v+2],vertices[3*v+1]);
          // The offline address audit needs the actual UV15 bins, including
          // missing, interpolated and exceptional addresses. Never infer a
          // one-to-one link from the number of catalogue stations alone.
          if(addresses){
            const field=kind==='addressed'&&f[15],p=field&&field.offset+4*v;
            const u=field?.width===4&&field.format===40&&gpu.getInt16(p+2,true)===8192?
              gpu.getInt16(p,true):-1;
            (mesh.addresses??=[]).push(u>=0&&u<8192?u:-1);
          }
        }
        mesh.indices.push(remap.get(v));
      }
    }
  }
  return {meshes,parts};
}
// Two very coarse hints for the seam and direction of a continuous strip.
// The station order is not always a path. Do not step across disconnected
// sections, or assign a direction to a pair of discrete bulbs.
function directionHint(points,span,relative){
  if(points.length<4||span<.001)return {};
  const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
  const distances=points.slice(1).map((p,i)=>distance(p,points[i]));
  const median=[...distances].sort((a,b)=>a-b)[Math.floor(distances.length/2)];
  const limit=Math.min(span*.3,Math.max(span*.035,3*median));
  const quantized=p=>p.map((v,i)=>round(relative(v,i),16));
  const pathStart=quantized(points[0]);
  for(let i=1;i<points.length;i++){
    if(distances[i-1]>limit)break;
    const pathNext=quantized(points[i]);
    if(distance(pathStart,pathNext)>.1)return {pathStart,pathNext};
  }
  return {};
}
function describe(group,mesh){
  const {name,count:n,points}=group,side=/^indicator_[lr]m1?$/.test(name);
  const plane=side?'yz':'xz',x=side?1:0;
  const projection=mesh&&measure(mesh.positions,mesh.indices,plane);
  const source=projection?'mesh':n>1?'points':'single';
  const axes=[0,1,2],range=axes.map(i=>points.map(p=>p[i]));
  // An absent drawable gives at most a station distribution. Do not
  // interpolate an imaginary light surface between unrelated bulbs.
  const size=projection?.size??range.map(v=>Math.max(...v)-Math.min(...v));
  const center=projection?.center??range.map(v=>(Math.max(...v)+Math.min(...v))/2);
  const relative=(value,i)=>size[i]>1e-6?clamp(.5+(value-center[i])/size[i]):.5;
  const focus=range.map((v,i)=>round(relative(v.reduce((a,b)=>a+b,0)/n,i),16));
  const distribution=n>1?Array(24).fill(0):[];
  const mask=projection?.mask??Array(8).fill(0);
  for(const p of points){
    const u=relative(p[x],x),v=relative(p[2],2);
    if(n>1){
      distribution[Math.min(3,Math.floor(v*4))*6+Math.min(5,Math.floor(u*6))]++;
      if(!projection)mask[Math.min(7,Math.floor(v*8))]|=1<<Math.min(11,Math.floor(u*12));
    }
  }
  const span=Math.hypot(...size);
  // Keep the original side and ownership. An opposite-side control, or
  // stations spanning several emitters, is unsafe for automatic placement.
  const label=name.match(/_([lr])[fm1r]*$/)?.[1],sign=label==='l'?-1:label==='r'?1:0;
  const gap=points.reduce((sum,p)=>sum+Math.hypot(...p.map((v,i)=>Math.max(0,Math.abs(v-center[i])-.5*size[i]))),0)/n;
  const caution=sign*center[0]<-.01?'side':gap>.03?'shared':null;
  // Metres. Keep only a coarse box, 12x8 projection, normalised depth
  // and a 6x4 station histogram. Area is true triangle area in m².
  return {n,source,...(projection&&{tier:mesh.tier}),...(caution&&{caution}),plane,
    center:center.map(v=>round(v,projection?1000:100)),size:size.map(v=>round(v,1000)),
    mask,segments:projection?.segments??0,curve:projection?.curve.map(v=>v===null?null:round(v,1000))??Array(6).fill(null),
    material:mesh?[...mesh.materials].sort().join('+'):'unknown',
    density:span>1e-4?round(n/span,10):0,distribution:distribution.map(v=>round(v/n,10000)),
    focus,...(projection&&!caution&&directionHint(points,span,relative)),
    area:projection?round(projection.area,1e8):0};
}
async function vehicle(file,id,details){
  const {groups}=await V.native.lamps.load(file,id);
  const {meshes,parts}=emitters(readTier(file,id,2),groups,'hi',!!details),rows={};
  assert.equal(groups.size,V.compiler.lampIndex.cars[id][3].length,id+' catalogue');
  if(meshes.size<groups.size){
    const missing=new Set([...groups.keys()].filter(name=>!meshes.has(name)));
    for(const [name,mesh] of emitters(readTier(file,id,1),missing,'mid').meshes)meshes.set(name,mesh);
  }
  for(const name of [...groups.keys()].sort()){
    const group=groups.get(name);
    assert.equal(group.changed,false,id+' '+name+' station mismatch');
    rows[name]=describe(group,meshes.get(name));
    if(details)details[name]=parts.describe(group,meshes.get(name),rows[name]);
  }
  return {groups:rows};
}
async function build(game,details){
  const file=levelsFile(game),cars={};
  try{
    for(const id of ids){
      const groups=details?{}:undefined;
      cars[id]=await vehicle(file,id,groups);
      if(details)details.cars[id]={groups};
    }
  }finally{file.close()}
  return {version:1,cars};
}
async function main(){
  const args=process.argv.slice(2),check=args.includes('--check');
  assert(args.every(s=>!s.startsWith('-')||s==='--check')&&args.filter(s=>s!=='--check').length<=1,
    'Usage: node tools/build-lamp-library.cjs [game directory] [--check]');
  const details={version:1,cars:{}};
  const library=await build(args.find(s=>s!=='--check')||process.env.VW_GAME,details);
  const groups=Object.values(library.cars).flatMap(car=>Object.values(car.groups));
  const counts={};
  for(const g of groups)counts[g.source]=(counts[g.source]||0)+1;
  assert(counts.mesh>0,'No usable light emitters');
  for(const [file,data] of [[destination,library],[chamberFile,details]]){
    if(check)assert.deepEqual(data,JSON.parse(fs.readFileSync(file,'utf8')));
    else fs.writeFileSync(file,JSON.stringify(data)+'\n');
  }
  console.log(check?'Verified':'Built',ids.length,'cars,',groups.length,'groups',counts);
  const stats=Object.values(details.cars).flatMap(c=>Object.values(c.groups));
  console.log('Chambers',stats.reduce((sum,r)=>sum+r.cells.length,0),
    'groups with case',stats.filter(r=>r.housing).length,'with cover',stats.filter(r=>r.lens).length);
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={build,describe,vehicle,levelsFile,readTier,emitters};
