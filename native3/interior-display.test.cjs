'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const display=require('./interior-display.cjs');
const decals=require('./cabin-decals.cjs');
const {Arena}=require('./arena.cjs');
const {compiler}=require('./workshop.cjs');
const image=(...pixels)=>({width:pixels.length,height:1,rgba:Uint8Array.from(pixels.flat())});
const uv=Float32Array.of(0,0,1,0,1,1,0,1);
const flipped=Float32Array.of(1,0,0,0,0,1,1,1);
const map=(imageIndex,uv)=>({imageIndex,uv,magFilter:9728,wrapS:33071,wrapT:33071});
const at=(x,y=13)=>4*(2048*y+x);
function panel(id='dash'){
  return {id,role:'内饰',cabinFinish:'display',alphaMode:'OPAQUE',indices:Uint16Array.of(0,1,2,0,2,3),
    positions:Float32Array.of(0,0,0,1,0,0,1,1,0,0,1,0),uv,
    cabinBaseFactor:[1,1,1,1],cabinPbr:{emissiveFactor:[.25,.5,1],emissiveStrength:1},
    textures:{base:map(0,uv),emission:map(1,flipped)}};
}
function run(panels=[panel()],options={}){
  const {spec={appearance:'source'},em=image([0,0,0,255],[255,255,255,0]),extra={}}=options;
  const images=new Map([[0,image([32,64,128,255],[200,77,4,255])],[1,em]]);
  const owner={...panel('badge'),role:'车标',cabinFinish:null};
  const all=options.onlyScreens?panels:[...panels,owner];
  const tiles={...extra};
  all.forEach((p,i)=>{tiles[p.id]={x:10+i*32,y:10,width:8,height:8,box:[0,0,1,1]}});
  const a={tiles,cabinParts:panels.map(p=>({id:p.id,selector:57}))};
  const color=new Uint8Array(32*2048*4).fill(255),normal=new Uint8Array(color.length).fill(111);
  decals.apply(all,all,a,images,{parts:all},{tiles,color,normal,masks:options.masks},spec);
  decals.validate(a);
  display.validate(a,normal);
  const read=(tex,x,y)=>Array.from(tex.subarray(at(x,y),at(x,y)+4));
  return {a,color,normal,read,parts:a.interiorDisplay?.parts};
}
test('separate sRGB diffuse and linear emissive RGB with independent UV sets and black pixels',()=>{
  const {a,color,normal,read,parts}=run();
  assert.equal(a.interiorDisplay.active,1);
  for(const level of ['base','mid','hi'])assert.deepEqual(display.plan(a,level),['dash']);
  assert.equal(parts[0].lit,32);
  assert.equal(parts[0].signal,'texture');
  assert.deepEqual(read(color,10),[32,64,128,255]);
  assert.deepEqual(read(color,17),[200,77,4,255]);
  assert.deepEqual(read(normal,10),[64,128,255,255]);
  assert.deepEqual(read(normal,17),[0,0,0,255]);
  assert.deepEqual(read(normal,2,2),read(normal,10));
  assert.deepEqual(read(normal,25,25),read(normal,17));
  for(const x of [1,26])assert.deepEqual(read(normal,x),[111,111,111,111]);
  normal[at(17)]=1;
  assert.throws(()=>display.validate(a,normal),/emission pixels/);
});
test('preserves a static black panel, excludes lamps and leaves a missing emissive map alone',()=>{
  const black=panel('black'),missing=panel('missing'),lens=panel('lens'),blend=panel('blend'),mask=panel('mask');
  black.cabinPbr.emissiveFactor=[0,0,0];missing.textures.emission.imageIndex=3;
  lens.lampName='taillight_r';blend.alphaMode='BLEND';mask.alphaMode='MASK';
  const {parts,a,normal}=run([black,missing,lens,blend,mask]);
  assert.deepEqual(parts.map(p=>p.reason),['no-signal','missing-map','not-cabin','alpha-layer','alpha-layer']);
  assert.equal(a.interiorDisplay.active,0);
  assert(normal.every(x=>x===111));
  assert.equal(run([panel()],{em:image([0,0,0,255])}).parts[0].reason,'black');
});
test('MASK geometry owns the silhouette and transparent emissive RGB remains visible only behind the cutout',()=>{
  const p=panel();p.alphaMode='MASK';p.art={threshold:.5};
  const alpha=Uint8Array.from({length:64},(_,i)=>i%8<3?255:0);
  const masks=new Map([[p.id,alpha]]);
  const {parts,normal,read}=run([p],{masks});
  assert.equal(parts[0].lit,24);
  assert.deepEqual(read(normal,12),[64,128,255,255]);
  assert.deepEqual(read(normal,13),[0,0,0,255]);
  assert.equal(masks.get(p.id),alpha);
  assert.deepEqual(alpha.slice(0,8),Uint8Array.of(255,255,255,0,0,0,0,0));
});
test('handles emissive-only graphics once and ignores a zero GLB emissive alpha',()=>{
  const p=panel();
  p.cabinGraphic=p.textures.emission;delete p.textures.base;
  const {normal,color,read}=run([p]);
  assert.deepEqual(read(color,10),[0,0,0,255]);
  assert.deepEqual(read(normal,10),[64,128,255,255]);
});
test('unlit screen uses its authored colour once, factor-only screens need no emission image',()=>{
  const flat=panel('flat'),light=panel('light');
  flat.cabinPbr={unlit:true};delete flat.textures.emission;
  delete light.textures.emission;
  const {normal,color,parts,read}=run([flat,light]);
  assert.deepEqual(parts.map(p=>p.signal),['unlit','factor']);
  assert.deepEqual(read(color,10),[0,0,0,255]);
  assert.deepEqual(read(normal,10),[4,13,55,255]);
  assert.deepEqual(read(normal,42),[64,128,255,255]);
});
test('HDR uses the smallest matching measured gain and preserves relative colour on overflow',()=>{
  for(const [strength,gain] of [[2,3],[12,30],[48,30]]){
    const p=panel();p.cabinPbr.emissiveStrength=strength;
    const {a,normal,read,parts}=run([p]);
    assert.equal(a.interiorDisplay.gain,gain);
    assert.equal(parts[0].compressed,strength>gain);
    const s=Math.min(1,strength/gain);
    assert.deepEqual(read(normal,10),[.25,.5,1].map(x=>Math.round(x*s*255)).concat(255));
  }
});
test('respects probe builds, edited colour and shared chart padding',()=>{
  for(const spec of [{},{appearance:'source',cabinProbe:'O'},{appearance:'neutral'}]){
    const {a,normal}=run([panel()],{spec});
    assert(!a.interiorDisplay);
    assert.deepEqual(display.plan(a,'hi'),[]);
    assert(normal.every(x=>x===111));
  }
  const extra={body:{x:31,y:10,width:8,height:8}};
  const {parts,normal}=run([panel()],{extra});
  assert.equal(parts[0].reason,'shared-chart');
  assert(normal.every(x=>x===111));
  const p=panel();p.cabinEdit={color:'#fedcba'};
  assert.equal(run([p]).parts[0].reason,'manual-color');
});
test('screen shader round trip rejects altered private handles, external gain and foreign material declarations',()=>{
  const {a}=run(),rule=display.ruleFor(a);
  const refs=compiler.badgeTextures.keys('qa_display');
  const arena=new Arena(),draw=arena.alloc(272),group=arena.alloc(64),table=arena.alloc(8);
  arena.link(24,draw);arena.link(draw+16,group);arena.link(group+16,table);arena.word(group+24,1);arena.word(group+26,1);
  const sh=display.emit(arena,refs,rule);arena.link(table,sh);
  const bytes=arena.pack(),view=new DataView(bytes),ptr=q=>view.getUint32(q+16,true)-0x50000000;
  const verify=(r=refs)=>display.verifyMaterial(bytes,65552,0,r,rule);
  verify();
  assert.throws(()=>verify({color:refs.normal,normal:refs.color}),/texture binding/);
  const constants=ptr(sh+8)+16+8;
  assert.equal(view.getFloat32(constants+24,true),1);
  view.setFloat32(constants+24,30,true);
  assert.throws(verify,/material parameters/);
  view.setFloat32(constants+24,1,true);
  const keys=ptr(sh+32)+16;
  view.setUint32(keys+16*4,0,true);
  assert.throws(verify,/material parameters/);
});
test('a vehicle consisting only of screens preserves the combined atlas, weak signal stays static',()=>{
  const {parts,a,normal}=run([panel('a'),panel('b')],{onlyScreens:true});
  assert.deepEqual(parts.map(p=>p.reason),['no-surface','no-surface']);
  assert.equal(a.interiorDisplay.active,0);
  assert(normal.every(v=>v===111));
  const weak=panel();weak.cabinPbr.emissiveStrength=.00001;
  const q=run([weak]);
  assert.equal(q.parts[0].reason,'below-precision');
  assert(q.normal.every(v=>v===111));
});
test('registration rejects a display pass missing its chart owner or claiming a discarded LOD',()=>{
  const {a,normal}=run();
  a.cabinNative={group:'auto'};
  a.interior={tiers:{base:{passes:[]},mid:{passes:['@display']},hi:{passes:['@display']}}};
  const layers={base:{faces:0},mid:{faces:1,binding:'@display'},hi:{faces:2,binding:'@display'}};
  a.cabinFidelity={parts:[{id:'dash',layers}]};
  display.validate(a,normal);
  layers.base.binding='@display';
  assert.throws(()=>display.validate(a,normal),/screen assignment/);
  delete layers.base.binding;
  a.interior.tiers.mid.passes=[];
  assert.throws(()=>display.validate(a,normal),/screen pass/);
});
test('screen vertices use both atlas UV streams without the vehicle lamp switch',()=>{
  const fields={},lanes=[];let bytes=0;
  for(const [name,[width,format]] of Object.entries(display.channels)){
    fields[name]={width,format,offset:bytes};
    lanes.push({ch:Number(name),start:bytes,width});bytes+=4*width;
  }
  const vb={lanes,count:4,bytes:new Uint8Array(bytes)};
  const gpu=new DataView(vb.bytes.buffer);
  display.applyVB(vb,{badgeUV:uv});
  display.verifyDraw(gpu,{vb:{fields,n:4}});
  gpu.setInt16(fields[4].offset+4,100,true);
  assert.throws(()=>display.verifyDraw(gpu,{fields,n:4}),/color or UV/);
  fields[15]={width:4,format:40,offset:0};
  assert.throws(()=>display.verifyDraw(gpu,{fields,n:4}),/vertex format/);
});
