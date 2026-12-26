'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const native=require('./cabin-native.cjs'),L=require('./interior-library.cjs');
const plan=require('./interior-plan.cjs'),routes=require('./interior-routing.cjs');
const palette=require('./substrate-palette.cjs');
const layers=require('./interior-layers.cjs');
function sample(){
  const coverage={opaque:1,partial:0,invisible:0,unknown:0};
  const evidence={kind:'carbon',confidence:.81,reason:'woven-composite',rgb:[41,41,41],samples:100,
    roughnessKnown:true,metallicKnown:true,roughness:.03,metallic:1,detail:'plain',range:18,textureSD:7,contrast:5,
    evidence:{risk:'glossy-weave',weave:{twill:true,plausible:true,periodic:1},spectrum:{base:{windows:8,support:1,strength:.2}}}};
  const pattern={kind:'weave',replaceable:true,reason:'repeated-neutral-weave',texels:8000,span:20,
    sd:6,chroma:2,residual:.21,offset:[4,0],max:9,cluster:0};
  const base={kind:'carbon',selector:7,source:'classifier',supported:true,confidence:.81,reason:'woven-composite',pattern};
  return {selector:7,prior:43,alpha:'opaque',texelSpan:22,faces:88,area:2,islands:1,coverage,
    skip:'authored-weave',protected:false,evidence,base};
}
function build(z){
  const id='test',a={cabinParts:[{id,selector:7}],cabinFinishes:[7],
    interiorFeatures:[{id,selector:7,coverage:z.coverage,skip:z.skip,evidence:z.evidence,zones:[z]}],
    cabinMaterialStudy:{samples:[{id,selector:7,usesMR:true,available:true,metallic:0,roughness:.11,area:2}]}};
  a.cabinNative=native.create(a);plan.prepare(a);
  for(const level of ['base','mid','hi'])a.interior.tiers[level]={passes:[...plan.keys(a,level).values()],disabled:false};
  return a;
}
test('neutral woven surfaces use a complete stock recipe on every tier without importing metallic padding',()=>{
  const z=sample(),a=build(z);
  assert.equal(a.interior.version,3);
  const p=a.interior.parts[0],ref=L.resolve(p.material),profile=a.cabinNative.profiles[0];
  assert.equal(p.detailChannels.color,'native-weave');
  assert.equal(p.path,'stock');
  assert.equal(ref.src.selector,7);assert.equal(ref.src.recipe,profile.recipe);
  for(const tier of ['base','mid','hi'])assert.equal(plan.keys(a,tier).get('test'),'s:'+p.material);
  const summary=JSON.parse(JSON.stringify({tool:'1.2.5',appearance:a}));
  plan.validate(summary);
  summary.appearance.interior.parts[0].detailChannels.color='source';
  assert.throws(()=>plan.validate(summary),/evidence mismatch/);
});
test('a non-transferable numeric optimum preserves a compatible base when a repeat is proven',()=>{
  const z=sample();z.evidence.evidence.risk=null;
  const a=build(z);
  assert.equal(a.interior.parts[0].path,'stock');
  assert.equal(a.interior.parts[0].surface.recipe,a.cabinNative.profiles[0].recipe);
  const control=native.create({...a,interiorFeatures:undefined});
  assert.equal(control.profiles[0].recipe,1);
  assert.equal(L.guidance(7,control.profiles[0].recipe).presets,0);
  const noTransfer=sample();noTransfer.base.pattern={kind:'artwork',replaceable:false,reason:'local-mark'};
  assert.equal(build(noTransfer).interior.parts[0].path,'atlas');
});
test('one selector can carry a neutral native region and a separate printed region on the same source mesh',()=>{
  const z=sample(),a=build(z),b=structuredClone(z);
  b.base.pattern={kind:'artwork',replaceable:false,reason:'local-mark'};
  b.evidence.rgb=[46,47,45];a.interiorFeatures[0].zones.push(b);
  const copy=structuredClone(a);plan.prepare(copy);
  const p=copy.interior.parts[0];
  assert.equal(p.path,'mixed');assert.deepEqual(p.zones.map(x=>x.selector),[7,7]);
  assert.deepEqual(p.zones.map(x=>x.detailChannels.color),['native-weave','source']);
  assert(plan.keys(copy,'hi').has(plan.owner(p.id,0)));
  assert(!plan.keys(copy,'hi').has(plan.owner(p.id,1)));
});
test('alpha, manual and bright accents do not authorize a stock replacement even with a donor',()=>{
  const z=sample();
  assert.equal(layers.channel(z,true,true),'source');
  for(const change of [{protected:true},{alpha:'mask'},{alpha:'blend'},{evidence:{...z.evidence,rgb:[70,50,30]}}])
    assert.equal(layers.channel({...z,...change},false,true),'source');
  const mismatch=structuredClone(z);mismatch.base.selector=9;
  assert.throws(()=>routes.validate({zones:[mismatch],coverage:z.coverage},{selector:9},3),/material slot/);
});
test('dark flat swatches require corroborating cabin geometry, repeated use and a clean footprint',()=>{
  const p={materialIndex:2,cabinFinish:'plastic',textures:{base:{uv:[0,0]},mr:{uv:[0,0]}},
    cabinOwnership:{confidence:.94,reason:'door-lining'}};
  const e={kind:'unknown',reason:'ambiguous-metal-swatch',rgb:[50,51,50],normalRMS:0,roughnessSD:0,
    range:0,evidence:{mrWhiteFraction:1,metalExplicit:false}};
  const g={alpha:'opaque',area:.09,texelSpan:0,faces:new Uint32Array(30)};
  const b={kind:'unknown',reason:'unverified-metal'};
  const counts=palette.census(Array.from({length:5},()=>({...p})));
  assert.equal(palette.palette(p,e,g,b,counts).selector,43);
  assert.equal(palette.palette(p,e,g,b,palette.census([p])),b);
  assert.equal(palette.palette({...p,cabinOwnership:null},e,g,b,counts),b);
  assert.equal(palette.palette(p,e,{...g,texelSpan:55},b,counts),b);
  assert.equal(palette.palette(p,{...e,rgb:[125,40,60]},g,b,counts),b);
});
test('dark elastomer never registers lamp selector 11 and keeps relief where available',()=>{
  const e={rgb:[30,31,31],samples:40,metallicKnown:true,metallic:0,roughnessKnown:true,roughness:.33,normalRMS:.008};
  const b={kind:'rubber',selector:43,confidence:.86,source:'classifier',reason:'rubber-response'};
  const z={base:b,selector:43,alpha:'opaque',evidence:e};
  const p=layers.assign({cabinNormals:{decisions:{x:'baked'}}},'x',z,{recipe:0,surface:L.guidance(43).surface},false,{path:'atlas'});
  assert.equal(p.path,'stock-normal');assert.equal(p.surface.substitute,'plastic');
  assert.equal(L.resolve(p.material).src.selector,43);
});
