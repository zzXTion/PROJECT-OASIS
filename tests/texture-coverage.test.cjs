'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {deflateSync,crc32}=require('node:zlib');
const V=require('../native3/workshop.cjs');
const {prepare}=require('../native3/appearance.cjs');
const {bundle}=require('../native3/browser.cjs');
const {loadImages}=require('../native3/colour-input.cjs');
const {artwork}=require('../native3/emblem-art.cjs');
const {reduceImage}=require('../native3/source-colours.cjs');

function chunk(name,data=[]){
  const b=Buffer.alloc(12+data.length);
  b.writeUInt32BE(data.length);b.write(name,4);b.set(data,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);
  return b;
}
function gray(size,left=40,right=220){
  const header=Buffer.alloc(13),bytes=Buffer.alloc(size*(size+1));
  header.writeUInt32BE(size);header.writeUInt32BE(size,4);header[8]=8;
  for(let i=1;i<bytes.length;i+=size+1){
    bytes.fill(left,i,i+(size>>1));
    bytes.fill(right,i+(size>>1),i+size);
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(bytes)),chunk('IEND')]);
}
function fixture(images){
  let byteOffset=0;
  const bufferViews=images.map(bytes=>{
    const view={byteOffset,byteLength:bytes.length};byteOffset+=bytes.length;return view;
  });
  return {document:{bufferViews,images:images.map((_,i)=>({bufferView:i,mimeType:'image/png'}))},
    _source:{binary:Buffer.concat(images)}};
}
function part(id,role,imageIndex){
  const uv=Float32Array.of(0,0,1,0,0,1);
  return {id,name:id,role,material:id,link:'chassis',color:'#ffffff',uv,imageIndex,
    positions:Float32Array.of(0,0,0,1,0,0,0,1,0),indices:Uint16Array.of(0,1,2),
    textures:{base:{imageIndex,uv}}};
}
async function build(images,parts){
  const files={},m={id:'vi_sheets',sourceModel:fixture(images),parts,warnings:[]};
  const a=await prepare(m,{appearance:'source'},files);
  const data=V.compiler.badgeTextures.decode(files['badges/vi_sheets.color.dgtex']).rgba;
  const sample=(id,t)=>{
    const tile=a.tiles[id],x=tile.x+Math.floor(t*tile.width),k=4*(tile.y*2048+x);
    return [...data.slice(k,k+3)];
  };
  return {a,m,sample};
}
test('two 4K sheets cannot displace a small dashboard or trim sheet from the encoded atlas',async()=>{
  const large=gray(4096);
  const {a,sample}=await build([large,large,gray(128),gray(32)],[
    part('sill','其他',0),part('floor','其他',1),part('dash','内饰',2),part('trim','其他',3)]);
  assert.deepEqual(a.missing,[]);
  assert.equal(a.textures.baseDecoded,4);
  assert(a.textures.resized>=2);
  for(const id of ['dash','sill','floor','trim']){
    assert(a.tiles[id].width>4);
    assert.deepEqual(sample(id,.25),[40,40,40]);
    assert.deepEqual(sample(id,.75),[220,220,220]);
  }
});
test('bad 4K inputs leave valid later images intact in the static offline browser decoder',async()=>{
  const bad=gray(4096);bad[32]^=1;
  const source=fixture([bad,bad,gray(16)]),parts=[0,1,2].map(imageIndex=>({imageIndex}));
  const context=vm.createContext({VW:{model:V.model},fflate:globalThis.fflate,
    TextEncoder,TextDecoder,Uint8Array,DataView,ArrayBuffer},{codeGeneration:{strings:false,wasm:false}});
  new vm.Script(bundle('./colour-input.cjs')).runInContext(context);
  for(const load of [loadImages,context.VW.native3engine.loadImages]){
    const audit={},images=await load(source,parts,audit);
    assert.deepEqual([...images.keys()],[2]);
    assert.deepEqual(Array.from(audit.failures,([id,why])=>[id,why]),[[0,'decode'],[1,'decode']]);
    assert.equal(audit.resized,0);
  }
});
test('missing auxiliary maps, incompatible UVs and a missing base UV are distinct in the build report',async()=>{
  const logo=part('logo','车标',0),seat=part('seat','内饰',1),other=part('trim','其他',2);
  logo.textures.normal={imageIndex:2,uv:logo.uv};
  logo.textures.mr={imageIndex:3,uv:logo.uv.map(v=>v/2)};
  seat.uv=null;seat.color='#354658';other.color='#000000';
  const {a,sample,m}=await build([gray(16),gray(4),Buffer.from('broken'),gray(4)],[logo,seat,other]);
  assert.deepEqual(a.missing,[1,2]);assert.deepEqual(a.missingAux,[2]);
  assert.equal(a.textures.baseDecoded,1);assert.equal(a.textures.auxDecoded,1);
  assert.equal(a.textures.fallbackParts,2);assert.equal(a.textures.detailFallbackParts,1);
  assert.equal(a.textures.issueCount,4);
  assert(a.textures.issues.some(x=>x.id==='logo'&&x.slot==='mr'&&x.reason==='incompatible-uv'));
  assert(a.textures.issues.some(x=>x.id==='seat'&&x.reason==='missing-uv'));
  assert(a.textures.issues.some(x=>x.id==='logo'&&x.slot==='normal'&&x.imageIndex===2));
  assert.equal(m.warnings.length,2);
  assert.deepEqual(sample('seat',0),[53,70,88]);assert.deepEqual(sample('trim',0),[0,0,0]);
});
test('repeated large badges share the image but retain independent source coordinates',async()=>{
  const parts=Array.from({length:18},(_,i)=>part('letter_'+i,'车标',0));
  parts[17].uv[0]=.5;
  const {a}=await build([gray(1024)],parts);
  assert(a.emblems.every(e=>e.textured));
  assert.equal(a.tiles.letter_0,a.tiles.letter_17);
  assert.notEqual(parts[0].badgeUV[0],parts[17].badgeUV[0]);
});
test('transparent black around a cutout does not darken its coloured edge',()=>{
  const src={width:2,height:1,rgba:Uint8Array.of(0,0,0,0, 192,80,122,255)};
  const logo=part('badge','车标',0);logo.alphaMode='MASK';
  const art=artwork(logo,new Map([[0,src]]));
  assert.deepEqual([...art.color.rgba],[192,80,122,0,192,80,122,255]);
  assert.deepEqual([...reduceImage(src,2,1,true).rgba],[192,80,122,128]);
  assert.deepEqual([...src.rgba],[0,0,0,0,192,80,122,255]);
});
