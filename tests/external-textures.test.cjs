'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const V=require('../native3/workshop.cjs');
const {read,write}=V.model._io;
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2xoAAAAASUVORK5CYII=','base64');
const webp=Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==','base64');
const relative='cars/Blue/car.glb';
const item=(path,data=png)=>({path,file:new File([data],path.split('/').at(-1))});
const folder=(...items)=>({relative,items});
const pack=(source,...items)=>V.texturePack.embed(source,folder(...items));
function sample(...uris){
  const positions=new Float32Array([0,0,0,1,0,0,0,1,0]),indices=Uint8Array.of(0,1,2);
  // The binary payload ends on an unaligned index, before the texture bytes.
  return write({
    asset:{version:'2.0'},scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    buffers:[{byteLength:39}],
    bufferViews:[{buffer:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:3}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3'},
      {bufferView:1,componentType:5121,count:3,type:'SCALAR'}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],
    materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0}}}],
    images:uris.map(uri=>({uri})),textures:uris.map((_,source)=>({source}))
  },[new Uint8Array(positions.buffer),indices]);
}
test('pack referenced images once, preserve source, mesh, materials, inline images and alignment',async()=>{
  const inline='data:image/png;base64,'+png.toString('base64');
  const input=sample('..\\shared\\车%20门.PNG','trim.webp','../shared/车 门.png',inline);
  const original=input.slice(0);
  assert.throws(()=>V.model.parse(input),{code:'GLB_IMAGE_REFERENCE'});
  const result=await pack(input,item('cars/shared/车 门.png'),item('cars/Blue/trim.webp',webp));
  assert.equal(result.count,2);
  assert.deepEqual(input,original);
  const parsed=V.model.parse(result.source),doc=parsed.document,old=read(input);
  assert.deepEqual(doc.meshes,old.doc.meshes);
  assert.deepEqual(doc.materials,old.doc.materials);
  assert.deepEqual(doc.textures,old.doc.textures);
  assert.equal(doc.bufferViews.length,4);
  assert.equal(doc.images[0].bufferView,doc.images[2].bufferView);
  assert.equal(doc.images[3].uri,inline);
  assert(doc.bufferViews.slice(2).every(b=>b.byteOffset%4===0));
  assert.deepEqual(read(result.source).binary.slice(0,39),old.binary);
  for(const [i,expected] of [png,webp,png,png].entries()){
    assert.deepEqual(Buffer.from(await V.model.image(parsed,i).arrayBuffer()),expected);
  }
  assert.equal((await pack(result.source)).source,result.source);
});
test('match by local path, then unambiguous name, never a different car by accident',()=>{
  const a=item('cars/Blue/body/a.jpg'),b=item('cars/Blue/seat/a.jpg');
  const find=V.texturePaths.create([a,b,item('cars/Blue/one.png')],relative);
  assert.equal(find('seat/a.jpg?cache=1').file,b.file);
  assert.equal(find('BODY\\A.JPG').file,a.file);
  assert.equal(find('file:///C:/legacy/one.png').file.name,'one.png');
  assert.equal(find('a.jpg').error,'ambiguous');
  const collection=V.texturePaths.create([item(relative),item('cars/Red/red.glb'),item('cars/Red/one.png')],relative);
  assert.equal(collection('one.png').error,'missing');
  for(const uri of ['https://example.invalid/one.png','//share/one.png','/one.png','..%2f..%2fone.png','one%00.png','%zz.png']){
    assert.ok(['invalid','external'].includes(find(uri).error),uri);
  }
});
test('report all missing, ambiguous and unsupported slots before reading any bytes',async()=>{
  const unused={file:{name:'exists.png',getFile(){assert.fail('unexpected read')}},path:'cars/Blue/exists.png'};
  const result=await pack(sample('exists.png','lost.png','lost.png','duplicate.jpeg','seat.dds','data:text/html,xyz'),
    unused,item('x/duplicate.jpeg'),item('y/duplicate.jpeg'));
  assert.equal(result.source,undefined);
  assert.deepEqual(result.issues.map(r=>r.error),['missing','ambiguous','unsupported','inline']);
  assert.equal(result.issues[0].name,'lost.png');
});
test('reject damaged images, unreadable files and oversize inputs without returning a partial GLB',async()=>{
  const input=sample('a.png');
  for(const [error,f] of [
    ['invalidImage',item('a.png','not an image').file],
    ['unreadable',{name:'a.png',getFile(){throw Error('denied')}}],
    ['size',{name:'a.png',size:210*1024*1024,arrayBuffer(){assert.fail('oversize read')}}]
  ]){
    const result=await pack(input,f);
    assert.deepEqual(result,{issues:[{error,name:'a.png'}]});
  }
});
test('drop traversal opens only the selected model and the referenced image',async()=>{
  const reads=[];
  const entry=(name,data)=>({name,isFile:true,file(ok){reads.push(name);ok(new File([data],name))}});
  const entries=[entry('blue.glb',sample('trim.webp')),entry('ignored.png',png),entry('trim.webp',webp)];
  const items=await V.discovery.walk(entries);
  const {file,relative}=V.discovery.candidates(items)[0].variants[0];
  assert.deepEqual(reads,['blue.glb']);
  const result=await V.texturePack.embed(await file.arrayBuffer(),{items,relative});
  assert.equal(result.count,1);
  assert.deepEqual(reads,['blue.glb','trim.webp']);
});
