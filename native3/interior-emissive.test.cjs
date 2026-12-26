'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {classify,apply}=require('./cabin-source-material.cjs');

// No material, mesh or texture names. Two separate surfaces share one
// primitive, a tilted portrait screen and a near-vertical landscape screen.
function fixture(){
  const width=256,height=128,rgba=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const on=x%32<2&&y>20&&y<100||y%24===12;
    rgba.set(on?[140,195,228,255]:[0,0,0,255],4*(width*y+x));
  }
  const emission={imageIndex:1,uv:[1,0,1.5,0,1.5,1,1,1,.5,0,1,0,1,1,.5,1],magFilter:9728};
  const mat={emissiveTexture:{index:1},emissiveFactor:[.4,.5,.6],
    pbrMetallicRoughness:{roughnessFactor:.31,metallicFactor:.11}};
  const p={role:'内饰',link:'chassis',id:'test',materialIndex:0,cabinFinish:'plastic',
    positions:[-.06,.1,.0,.06,.1,.0,.06,.215,.16,-.06,.215,.16,
      .2,.25,.16,.43,.25,.16,.43,.25,.26,.2,.25,.26],
    indices:[0,1,2,0,2,3,4,5,6,4,6,7],textures:{emission}};
  return {p,mat,images:new Map([[1,{width,height,rgba}]])};
}
test('nameless multi-panel emission promotes the original primitive without changing its data',()=>{
  const {p,mat,images}=fixture(),before=structuredClone({p,mat,images});
  const result=classify(p,mat,images);
  assert.deepEqual({p,mat,images},before);
  assert.equal(result.primary,57);
  assert.equal(result.reason,'graphic');
  assert.equal(result.sample.screen.panels,2);
  assert.equal(result.sample.screen.source,'emission-map');
  assert(result.sample.screen.lit>0&&result.sample.screen.lit<result.sample.screen.samples);
  assert(!result.tags&&!result.regions);
});
test('apply records emission evidence and preserves the semantic choice of authored display surfaces',async()=>{
  const {p,mat,images}=fixture();
  const model={document:{materials:[mat]}},detail={cabinParts:[{id:p.id,selector:43}]};
  await apply([p],model,detail,images);
  assert.equal(p.cabinFinish,'display');
  assert.deepEqual(detail.cabinFinishes,[57]);
  assert.equal(detail.cabinMaterialStudy.samples[0].screen.panels,2);
  const named=classify({...p,material:'GaugeDisplay'},mat,images);
  assert.equal(named.primary,57);
  assert.equal(named.sample.screen,undefined);
});
test('hidden, missing, uniform and inactive signal maps cannot identify a display',()=>{
  for(const change of [
    ({images})=>images.clear(),
    ({images})=>images.get(1).rgba.fill(0),
    ({images})=>images.get(1).rgba.fill(255),
    ({mat})=>mat.emissiveFactor=[0,0,0],
    ({mat})=>mat.extensions={KHR_materials_emissive_strength:{emissiveStrength:0}},
    ({mat})=>mat.extensions={KHR_materials_transmission:{transmissionFactor:.45}},
    ({p})=>p.textures.emission.uv[0]=NaN,
    ({p})=>p.textures.emission.uv.fill(.5),
    ({p})=>delete p.textures.emission,
    ({images})=>{
      const img=images.get(1);
      for(let i=0;i<img.height;i++)img.rgba.fill(0,(i+.5)*img.width*4,(i+1)*img.width*4);
    }
  ]){
    const data=fixture();change(data);
    const result=classify(data.p,data.mat,data.images);
    assert.notEqual(result.primary,57,change.toString());
    assert.equal(result.sample.screen,undefined);
  }
});
test('manual overrides, non-cabin bindings, lights, glass and labels cannot be recruited',()=>{
  const {p,mat,images}=fixture();
  for(const patch of [
    {cabinEdit:{cabinFinish:'plastic'}},{edit:{color:'#ffee33'}},{role:'车门'},
    {link:'steeringwheel'},{alphaMode:'BLEND'},{alphaMode:'MASK'},{alpha:.5},
    {lampName:'trim'},{diodeStrip:true},{mirrorLens:true},{nativePaint:true},
    {name:'Switch'},{material:'Instrument_Label'},{name:'Illuminated_Logo'}
  ])assert.notEqual(classify({...p,...patch},mat,images).primary,57,JSON.stringify(patch));
});
test('small controls, long strips, sideways panels and mixed geometries retain their base finish',()=>{
  const {p,mat,images}=fixture();
  const bad=[
    p.positions.map(x=>x*.15),
    p.positions.map((x,k)=>k%3===2?x*.22:x),
    p.positions.map((x,k)=>k%3===1?p.positions[k+1]:k%3===2?p.positions[k-1]:x),
    p.positions.map((x,k)=>k===4?x+.10:x),
    p.positions.map((x,k)=>k>=12?x*.3:x)
  ];
  for(const positions of bad)assert.notEqual(classify({...p,positions},mat,images).primary,57);
});
test('a fitted cockpit screen gets an emissive binding only with both independent proofs',async()=>{
  const {p,mat,images}=fixture();
  const model={document:{materials:[mat]}};
  const uv=Float32Array.of(0,0,1,0,1,1,0,1);
  p.role='其他';p.cabinOwnership={id:p.id,reason:'cockpit-zone',confidence:.93};
  p.cabinPbr=require('./workshop.cjs').model._materials.materialProfile(mat);
  p.indices=p.indices.slice(0,6);p.positions=p.positions.slice(0,12);p.uv=uv;
  p.textures.emission.uv=uv;p.textures.base={imageIndex:1,uv};
  const detail={cabinParts:[{id:p.id,selector:43}]};
  await apply([p],model,detail,images);
  assert.equal(p.role,'其他');assert.equal(p.cabinFinish,'display');
  const other={...p,id:'second',role:'内饰',cabinFinish:'plastic',textures:{base:p.textures.base}};
  const tiles={test:{x:10,y:10,width:40,height:32,box:[0,0,1,1]},second:{x:80,y:10,width:40,height:32,box:[0,0,1,1]}};
  function render(part,report=detail){
    const a={...report,tiles},panels=[part,other],color=new Uint8Array(64*2048*4),normal=new Uint8Array(color.length);
    require('./cabin-decals.cjs').apply(panels,panels,a,images,{parts:panels},{tiles,color,normal},{appearance:'source'});
    require('./interior-display.cjs').validate(a,normal);
    return a.interiorDisplay.parts[0];
  }
  assert.equal(render(p).mode,'emissive');
  assert.equal(render(p,{...detail,cabinMaterialStudy:undefined}).reason,'not-cabin');
  for(const patch of [{confidence:.5},{reason:'door-lining'},{id:'different'}]){
    const weak={...p,cabinOwnership:{...p.cabinOwnership,...patch},cabinFinish:'plastic'};
    assert.equal(classify(weak,mat,images).primary,43);
    assert.equal(render({...weak,cabinFinish:'display'}).reason,'not-cabin');
  }
  assert.equal(render({...p,lampName:'light'}).reason,'not-cabin');
});
