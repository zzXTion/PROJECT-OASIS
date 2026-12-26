'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const V=require('./workshop.cjs'),engine=require('./assemble.cjs');
const id='pv_fixture',B=V.compiler.badgeMaterials;
function fixture(){
  const src=Buffer.from(V.demo.create('addon')),n=src.readUInt32LE(12);
  const doc=JSON.parse(src.subarray(20,20+n));
  const head=doc.nodes.find(x=>x.name==='右座椅头枕'),p=doc.meshes[head.mesh].primitives[0];
  const trim=doc.materials[p.material];
  trim.name='interior leather';trim.pbrMetallicRoughness.baseColorFactor=[.01,.01,.01,1];
  head.name='后排座椅屏幕';
  p.material=doc.materials.push({...trim,name:'Media display',emissiveFactor:[.2,.4,.7]})-1;
  const json=Buffer.from(JSON.stringify(doc));
  const payload=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
  const bytes=Buffer.concat([src.subarray(0,20),payload,src.subarray(20+n)]);
  bytes.writeUInt32LE(bytes.length,8);bytes.writeUInt32LE(payload.length,12);
  return Uint8Array.from(bytes).buffer;
}
let job;
const sample=()=>job??=engine.build({bytes:fixture()},{id,front:'+Z',appearance:'source',paintMode:'native',tires:'native'});
class ImageData{
  constructor(data,width,height){Object.assign(this,{data,width,height})}
}
function view(file,overrides={}){
  const VW={...V,native:{...V.native},native3engine:engine,ui:{},desktop:{available:true},...overrides};
  const document={createElement:()=>({getContext:()=>({putImageData(){}})})};
  const code=fs.readFileSync(path.join(__dirname,'../src',file),'utf8');
  vm.runInNewContext(code,{VW,ImageData,document,Uint8Array,Uint8ClampedArray,THREE:require('../vendor/three-0.160.1.js')},
    {codeGeneration:{strings:false,wasm:false}});
  return VW;
}
function assertPart(model,card=false){
  const screen=model.parts.find(p=>p.cabinScreen),stock=model.parts.find(p=>p.cabinStock);
  assert.equal(screen?.cabinFinish,'display');
  assert.equal(screen.screenGain,card?undefined:1);
  assert(!screen.compiled?.light&&screen.badgeNormalUV&&screen.uv.every(x=>x>=0&&x<=1));
  assert.equal(stock?.cabinFinish,'leather');
  assert(!stock.badgeNormalUV&&!stock.compiled?.light);
}
test('private screen, stock finish and editable ordinary surfaces remain disjoint on each LOD',async()=>{
  const {files,summary}=await sample();
  await require('./appearance.cjs').validate(summary,files);
  for(const tier of ['','_mid','_hi']){
    const buffer=files['models/'+id+tier+'.zft'].buffer,layout=V.native.fragment.layout(buffer);
    const before=await V.io.digest(buffer),keys=summary.appearance.keys;
    const ids=B.surfaces(buffer,layout,keys),extra=B.previewInteriors(buffer,layout,keys);
    assert(ids.size>0&&Array.from(extra.keys()).every(i=>!ids.has(i)));
    const name=tier.slice(1)||'base';
    for(const [layer,draws] of layout.levels.entries())for(const d of draws){
      const binding=require('./interior-render.cjs').binding(buffer,summary.appearance,name,layer,d.shader);
      assert.equal(extra.has(d.index),!!binding);
    }
    for(const level of layout.levels){
      assert(level.some(d=>extra.get(d.index)?.screen));
      assert(level.some(d=>extra.get(d.index)?.stock));
    }
    assert.equal(await V.io.digest(buffer),before);
    assert.equal(B.previewInteriors(buffer,layout,keys.slice().reverse()).size,0);
    const d=layout.draws.find(x=>extra.get(x.index)?.screen);
    const broken=buffer.slice(0),b=new DataView(broken,16);
    const ptr=o=>b.getUint32(o,true)-0x50000000;
    const sh=ptr(ptr(ptr(ptr(24)+16)+16)+8*d.shader);
    const tag=ptr(ptr(ptr(sh+16)+7*8)+48);
    b.setBigUint64(tag+8,0x123456789n,true);
    assert(!B.previewInteriors(broken,V.native.fragment.layout(broken),keys).has(d.index));
  }
});
test('workshop and garage assign the screen base and never sample stock patches as private artwork',async()=>{
  const result=await sample(),{files}=result,buffer=files['models/'+id+'_hi.zft'].buffer;
  const editor=view('ui/09-oasis-build-materials.js');
  assertPart(editor.ui.buildPreview(result,buffer,0));
  const car=view('desktop/03-garage-render.js');
  car.desktop.independentAtlas=async()=>files['badges/'+id+'.color.dgtex'];
  const {model}=await car.desktop.renderGarageModel(buffer,{id});
  assertPart(model,true);
});
test('finished model recognises both kinds even without the original GLB and never flags a screen as a lamp',async()=>{
  const {files}=await sample(),buffer=files['models/'+id+'_hi.zft'].buffer;
  const pkg=Object.entries(files).filter(([name])=>name.startsWith('badges/'))
    .map(([name,bytes])=>new File([bytes],path.basename(name)));
  const api=view('native/06-badge-preview.js');
  const read=()=>V.api.get('importer','zft').read(buffer,0);
  const out=read();
  await api.native.badgePreview(buffer,out,id,pkg,{packageView:true});
  V.native.describe(buffer,out);
  assertPart(out.model);
  const bare=read();
  V.native.describe(buffer,bare);
  assert(bare.model.parts.some(p=>p.cabinScreen&&!p.compiled.light&&!p.badgeNormalUV));
});
