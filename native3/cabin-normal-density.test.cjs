'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {capture,reserve}=require('./cabin-normal-density.cjs');
const {bake}=require('./cabin-source-normal.cjs');
function source(axis){
  const width=axis?64:4096,height=axis?4096:64;
  function panel(id,limit){
    const uv=Float32Array.of(0,0,axis?1:limit,0,0,axis?limit:1);
    return {id,cabinFinish:'fabric',role:'内饰',color:'#ffffff',uv,imageIndex:0,
      positions:Float32Array.of(0,0,0,1,0,0,0,1,0),indices:Uint32Array.of(0,1,2),
      textures:{base:{imageIndex:0,uv},normal:{imageIndex:1,uv,scale:1}}};
  }
  const a=panel('leather',1),b=panel('tape',.25);
  a.cabinFinish='leather';
  const normal=new Uint8Array(width*height*4),color=new Uint8Array(normal.length);
  for(let k=0;k<width*height;k++){
    const even=(axis?Math.floor(k/width):k%width)%2===0;
    normal.set([even?51:204,128,229,255],4*k);
    color.set([38,42,47,255],4*k);
  }
  const images=new Map([[0,{width,height,rgba:color}],[1,{width,height,rgba:normal}]]);
  const zones=[{area:1,base:{kind:'fabric'},alpha:'opaque',evidence:{
    normalRMS:.48,evidence:{spectrum:{normal:{windows:8,support:1,angle:axis?90:0,high:.9,anisotropy:.7,pitchPx:2}}}}}];
  return {a,b,images,zones};
}
function bakePair({a,b,images}){
  return bake([a,b],images,null,images,i=>images.get(i));
}
function pixels(map,t){
  const out=new Uint8Array(4*t.width*t.height);
  for(let i=0;i<t.height;i++){
    const k=4*(2048*(t.y+i)+t.x);
    out.set(map.subarray(k,k+4*t.width),4*i*t.width);
  }
  return out;
}
for(const axis of [0,1])test('directional thread '+axis+' keeps the native phase, existing leather pixels and both gutters',async()=>{
  const f=source(axis),before=await bakePair(f);
  assert.equal(before.tiles.leather,before.tiles.tape);
  const uv=f.b.uv.slice();
  capture(f.b,f.zones,f.images);
  const after=await bakePair(f),tile=after.tiles.tape,old=after.tiles.leather;
  assert.deepEqual(f.b.uv,uv);
  assert.notEqual(tile,old);
  assert.equal(axis?tile.height:tile.width,1025);
  assert.equal(after.report.signals.tape.footprint[axis],1);
  assert(after.report.signals.tape.rms>.58);
  assert(before.report.signals.tape.rms<.1);
  const state=after.allocation.regions.find(r=>r.ids.includes('tape')).normalDensity;
  assert.equal(state.axis,axis);assert(state.previousFootprint[axis]>=2);
  assert(tile.x+tile.width+16<=old.x||old.x+old.width+16<=tile.x||
         tile.y+tile.height+16<=old.y||old.y+old.height+16<=tile.y);
  for(const k of ['color','normal']){
    assert.deepEqual(pixels(before[k],before.tiles.leather),pixels(after[k],old));
  }
  for(let i=0;i<1024;i++){
    const k=4*((tile.y+(axis?i:0))*2048+tile.x+(axis?0:i));
    assert.equal(after.normal[k]>128,i%2===1);
  }
});
test('alpha, mixed material, low frequency, screen, manual, stale and conflicting evidence are protected',()=>{
  const {b,zones,images}=source(0);
  for(const edit of [{cabinGraphic:{}},{alphaMode:'MASK'},{emblem:true},{cabinEdit:{color:'#ffffff'}}]){
    const p={...b,...edit,cabinNormalDensity:{}};
    capture(p,zones,images);assert(!p.cabinNormalDensity);
  }
  for(const z of [{alpha:'blend',area:.03},{base:{kind:'leather'},area:.01},{base:{kind:'unknown'},area:1}]){
    capture(b,[zones[0],{...zones[0],...z}],images);assert(!b.cabinNormalDensity);
  }
  for(const delta of [{angle:45},{anisotropy:.3},{high:.5},{support:.2},{windows:2},{pitchPx:6},{angle:undefined}]){
    const test=structuredClone(zones);
    Object.assign(test[0].evidence.evidence.spectrum.normal,delta);
    capture(b,test,images);assert(!b.cabinNormalDensity);
  }
  capture(b,zones,images);assert(b.cabinNormalDensity);
  capture(b,zones,new Map());assert(!b.cabinNormalDensity);
});
test('a failed reserve trial cannot partially commit or shrink a shared atlas',()=>{
  const {a,b,zones,images}=source(0);
  capture(b,zones,images);
  const old={job:{p:a},ids:[a.id,b.id],box:[0,0,1,1],tile:{x:8,y:8,width:1500,height:64}};
  const layout={items:[old],refs:new Map([[a.id,old],[b.id,old]])};
  const before=structuredClone(layout);
  let attempts=0;
  reserve(layout,[{p:b,image:images.get(0),w:4096,h:64,normal:{},box:[0,0,.25,1]}],
    (items,scale,mode,sizes)=>{attempts++;assert.deepEqual(sizes.get(old),[1516,80])},2048,8);
  assert(attempts>0);
  assert.deepEqual(layout,before);
});
