'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),I=require('./interior-display-infer.cjs');
const D=require('./interior-display.cjs'),C=require('./cabin-decals.cjs'),B=require('./cabin-budget.cjs');
function fixture(){
  const v=Float32Array.of(-.15,.55,.12,.15,.55,.12,.15,.55,.23,-.15,.55,.12,.15,.55,.23,-.15,.55,.23,
    -.22,.4,.07,-.19,.4,.07,-.19,.4,.10,-.22,.4,.10);
  const uv=Float32Array.of(0,0,1,0,1,1,0,0,1,1,0,1,0,0,.2,0,.2,.2,0,.2);
  const p={id:'one',role:'内饰',link:'chassis',positions:v,indices:Uint16Array.of(0,1,2,3,4,5,6,7,8,6,8,9),
    normals:new Float32Array(v.length),uv,imageIndex:0,alphaMode:'OPAQUE',cabinBaseFactor:[1,1,1,1],
    textures:{base:{imageIndex:0,magFilter:9728,wrapS:33071,wrapT:33071,uv},normal:{uv:uv.map(x=>1-x)}}};
  const m={parts:[p],bounds:[-1,-2.4,-.7,1,2.4,.7],seatFit:{dside:{anchor:[-.35,0,-.15],steeringDelta:[0,.4,.3]}}};
  const rgba=new Uint8Array(128*64*4),img={width:128,height:64,rgba};
  for(let i=0;i<128*64;i++)rgba.set((i%16)<3?[255,125,60,255]:[16,17,18,255],4*i);
  const images=new Map([[0,img]]),parts=m.parts.slice(),run=()=>I.partition(m,parts,images);
  return {p,m,parts,images,rgba,run};
}
test('extracts only the instrument chart from a shared panel and preserves original geometry, UV sets and LOD input',()=>{
  const {p,m,parts,run}=fixture();run();
  const [base,s]=parts;
  assert.equal(m.parts.length,2);assert.deepEqual(parts,m.parts);
  assert.equal(p.indices.length,12);assert.equal(s.inferredDisplay.faces,2);
  assert.equal(base.id,p.id);assert.equal(s.inferredDisplay.source,p.id);assert.equal(s.role,'内饰');
  assert.deepEqual(base.positions,p.positions.slice(18));assert.deepEqual(s.positions,p.positions.slice(0,18));
  assert.deepEqual(s.textures.normal.uv,p.textures.normal.uv.slice(0,12));
  assert.equal(s.textures.base.uv,s.uv);assert.equal(base.displayDomain,p);
  assert(!Object.keys(base).includes('displayDomain'));
  const budget=B.plan(parts,new Map([[p.id,p]]));
  assert.deepEqual(budget.probe,[p]);
  assert.deepEqual(B.fit([p],budget,[20,30]).map(p=>p.id),[base.id,s.id]);
});
test('inferred signal uses only the bright ink on dark diffuse and leaves the rest of the chart untouched',()=>{
  const {parts,run,images,m}=fixture();run();
  const [base,s]=parts;s.cabinFinish='display';
  const tiles={[s.id]:{x:10,y:10,width:128,height:64,box:[0,0,1,1]},[base.id]:{x:164,y:10,width:32,height:32,box:[0,0,1,1]}};
  const a={tiles,cabinParts:[{id:s.id,selector:57}]},normal=new Uint8Array(2048*96*4).fill(111);
  const color=new Uint8Array(normal.length).fill(233);
  C.apply(parts,parts,a,images,m,{tiles,color,normal},{appearance:'source'});
  D.validate(a,normal);assert.equal(a.interiorDisplay.parts[0].signal,'inferred');
  const pixel=(t,x)=>Array.from(t.subarray(4*(x+14*2048),4*(x+14*2048)+3));
  assert.deepEqual(pixel(color,16),[16,17,18]);assert.deepEqual(pixel(normal,16),[0,0,0]);
  assert.equal(pixel(normal,11)[0],128);assert.equal(pixel(color,11)[0],188);
  assert.deepEqual(pixel(normal,165),[111,111,111]);
  a.interiorDisplay.parts[0].evidence.lit=1;
  assert.throws(()=>D.validate(a,normal),/unverified/);
});
test('excludes non-screens, missing signals, flat panels, glass, authored emissive, and manual material edits',()=>{
  for(const opt of [{name:'screen bezel'},{material:'mirror'},{name:'logo'},{name:'dashboard Button'},{name:'仪表玻璃'},
    {role:'车灯'},{link:'steeringwheel'},{alphaMode:'BLEND'},{cabinEdit:{cabinFinish:'metal'}},{cabinPbr:{unlit:true}},
    {cabinPbr:{emissiveFactor:[.01,.04,0]}},{lampU:true,lampName:'drlight_lf'}]){
    const {p,parts,run}=fixture();Object.assign(p,opt);run();assert.deepEqual(parts,[p]);
  }
  for(const i of [0,18,255]){const {p,parts,run,rgba}=fixture();p.name='Infotainment';rgba.fill(i);run();assert.deepEqual(parts,[p])}
  const {p,parts,run}=fixture();p.textures.emission={imageIndex:2,uv:p.uv};run();assert.deepEqual(parts,[p]);
});
