'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const pane=require('./interior-pane.cjs'),effects=require('./effects.cjs'),diode=require('./diode-strip.cjs');
const {Arena}=require('./arena.cjs');
function fixture(){
  const id='cover',uv=Float32Array.of(.1,.1,.9,.1,.9,.9,.1,.9);
  const p={id,role:'内饰',link:'chassis',indices:Uint16Array.of(0,1,2,0,2,3),uv,
    positions:Float32Array.of(-.15,.55,.12,.15,.55,.12,.15,.55,.23,-.15,.55,.23)};
  const m={parts:[p],bounds:[-1,-2.4,-.7,1,2.4,.7],seatFit:{dside:{anchor:[-.35,0,-.15],steeringDelta:[0,.4,.3]}}};
  const d=new Uint8Array(64*32*4);
  for(let n=0;n<d.length;n+=4)d.set([30,42,48,51],n);
  const row={p,tex:{w:64,h:32,uv,d},blend:true,report:{id,covered:2048,fallback:2048}};
  const evidence={rgb:[30,42,48],roughnessKnown:true,roughness:.10,metallicKnown:true,metallic:0,
    normalRMS:.003,contrast:0,range:0,textureSD:0,missing:[]};
  const a={cabinNative:{group:'auto'},interiorFeatures:[{id,evidence,coverage:{partial:1,min:.2,max:.2,missing:[]},
    selector:43,islands:1,zones:[{alpha:'blend',protected:true}]}],cabinDecals:{parts:[row.report]}};
  const run=(opts={})=>pane.capture([row],a,m,{appearance:'source',...opts});
  return {id,p,row,evidence,run,a};
}
test('requires a uniform planar instrument with unresolved BLEND, no nearby support or authored display',()=>{
  const {a,id,run}=fixture();run();
  assert.equal(pane.get(a,pane.key(id)).color,'#1e2a30');
  assert.equal(pane.get(a,pane.key(id)).opacity,.2);
  for(const modify of [
    ({row})=>row.tex.d[4*(32+16*64)]++,
    ({row})=>row.report.fallback--,
    ({evidence})=>evidence.metallic=.9,
    ({evidence})=>evidence.roughness=.8,
    ({p})=>p.link='door_pside_f',
    ({p})=>p.cabinEdit={color:'#000000'},
    ({p})=>p.name='Interior sticker',
    ({p})=>p.positions[4]=.95,
    ({p})=>p.sourceLens=true,
    ({p})=>p.textures={emission:{}},
    ({p})=>p.role='车灯'
  ]){
    const f=fixture();modify(f);f.run();assert(!f.a.interiorPanes);
  }
  const probe=fixture();probe.run({cabinProbe:'A'});assert(!probe.a.interiorPanes);
});
test('transparent interior uses an independent pass and verifies its tint without reserving a lamp cover',()=>{
  const {a,run,id}=fixture();run();
  const entry=pane.key(id),arena=new Arena(),draw=arena.alloc(272);
  const layers=['base','mid','hi'];
  a.interior={version:3,parts:[{id,path:'atlas'}],tiers:Object.fromEntries(layers.map(x=>[x,{passes:[entry],disabled:false}]))};
  a.cabinFidelity={parts:[{id,translucentPct:100,source:[30,42,48],layers:Object.fromEntries(layers.map(x=>[x,{faces:2,binding:entry}]))}]};
  pane.validate(a);
  a.interior.tiers.base.disabled=true;
  assert.throws(()=>pane.validate(a),/pane layer/);
  a.interior.tiers.base.passes=[];delete a.cabinFidelity.parts[0].layers.base.binding;
  pane.validate(a);
  const common=require('./effects-common.cjs').applyCommon(require('./effects.json'));
  arena.link(24,draw);effects.emit(arena,draw,common,{appearance:a,level:'hi'});
  const buffer=arena.pack(),b=new DataView(buffer),gpuOffset=16+(b.getUint32(8,true)&~15);
  const ref=p=>b.getUint32(16+p,true)-0x50000000;
  const index=5,verify=()=>pane.verifyMaterial(buffer,gpuOffset,index,a,entry);
  assert.deepEqual(verify(),{color:'#1e2a30',opacity:Math.fround(.2)});
  const sh=ref(ref(ref(draw+16)+16)+8*index);
  b.setFloat32(16+ref(sh+8)+56+12,.7,true);
  assert.throws(verify,/uniform/);
  const pass=[{shader:5,effect:pane.effect}];
  assert.equal(diode.atlasStart(pass,{},'hi',a),5);
  assert.equal(diode.atlasStart(pass,{},'hi'),6);
});
test('transparent instrumentation rejects shell, light and window vertices even when sharing a material ABI',()=>{
  const lanes=[1,3,4,12,13,14,15].map((ch,i)=>({ch,width:4,start:16*i}));
  const fields=Object.fromEntries(lanes.map(v=>[v.ch,{width:4,offset:v.start}]));
  const vb={bytes:new Uint8Array(16*lanes.length),lanes,count:4},gpu=new DataView(vb.bytes.buffer);
  const d={effect:pane.effect,shader:5,vb:{fields,n:4}};
  pane.applyVB(vb,{role:'内饰'});
  const body={name:'chassis'};
  pane.verifyDraw(gpu,d,body);
  for(const bone of [{name:'chassis',lampLens:true},{name:'windscreen'},{name:'headlight_l'}])
    assert.throws(()=>pane.verifyDraw(gpu,d,bone),/attached/);
  gpu.setUint32(fields[12].offset,2,true);
  assert.throws(()=>pane.verifyDraw(gpu,d,body),/control/);
});
