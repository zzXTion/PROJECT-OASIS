'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const covers=require('../native3/lamp-lenses.cjs');
const panes=require('../native3/glass-panes.cjs');

const bounds=[-1,-2,-.4,1,2,1.1];
const dimensions=[2,4,1.5];

function sheet(id,name,[x,y,z],width,height,extra={}){
  const left=x-width/2,right=x+width/2,bottom=z-height/2,top=z+height/2;
  return {id,name,material:'',role:'玻璃',link:'chassis',alphaMode:'BLEND',alpha:.5,
    positions:Float32Array.of(left,y,bottom,right,y,bottom,right,y,top,left,y,top),
    normals:Float32Array.of(0,-1,0,0,-1,0,0,-1,0,0,-1,0),
    indices:Uint32Array.of(0,1,2,0,2,3),bounds:[left,y,bottom,right,y,top],...extra};
}

const rear=(name='example_rearglass')=>sheet('rear',name,[0,-1.58,.48],1.32,.31);
const emitter=()=>sheet('emitter','Tail lamp emitter',[.55,-1.50,.48],.14,.12,
  {role:'车灯',alphaMode:'OPAQUE',alpha:1,lampEmitter:true});
const lens=(name,extra)=>sheet('lens',name,[.55,-1.64,.48],.2,.16,extra);

test('rear glass overlapping an emitter remains an independently classified windscreen',()=>{
  for(const name of ['example_rearglass','Rear Glass','rear-glass']){
    const glass=rear(name),indices=glass.indices.slice(),parts=[emitter(),glass];
    const report=covers.prepare(parts,bounds);
    assert.deepEqual(report.parts,[],name);
    assert.equal(parts[1].role,'玻璃');
    assert.deepEqual(parts[1].indices,indices);
    const glazing=panes.classify(parts,dimensions,'sedan',[]);
    assert.equal(glazing.panes.get('windscreen_r')[0].id,glass.id);
  }
});

test('rear lamps with glass labels use the cover route',()=>{
  for(const [name,extra,reason='optical'] of [
    ['Rear light glass',{role:'车灯'}],
    ['Rear light glass',{},'overlap'],
    ['Rear glass',{role:'车灯'}],
    ['Tail lamp rear glass',{}],
  ]){
    const light=lens(name,extra),parts=[emitter(),light];
    const report=covers.prepare(parts,bounds);
    assert.deepEqual(report.parts,[{id:'lens',role:'cover',reason,faces:2,coverFaces:2,split:false}],name);
  }
});

test('an actual lens island can still be separated from shared rear glass geometry',()=>{
  const window=rear(),cover=lens('Integrated rear lens');
  const shared={...window,
    positions:Float32Array.from([...window.positions,...cover.positions]),
    normals:Float32Array.from([...window.normals,...cover.normals]),
    indices:Uint32Array.from([...window.indices,...cover.indices.map(i=>i+4)]),
    bounds:[window.bounds[0],cover.bounds[1],window.bounds[2],cover.bounds[3],window.bounds[4],window.bounds[5]]};
  const parts=[emitter(),shared];
  const report=covers.prepare(parts,bounds);
  assert.deepEqual(report.parts,[{id:'rear',role:'cover',reason:'islands',faces:4,coverFaces:2,split:true}]);
  assert.deepEqual(parts.slice(1).map(p=>[p.id,p.role]),[['rear','玻璃'],['rear@cover','车灯']]);
  assert.deepEqual(parts[1].positions,window.positions);
  assert.deepEqual(parts[2].positions,cover.positions);
  assert.deepEqual(parts[2].coverRemainder,window.indices);
});

test('explicit cover and exclusion choices keep their precedence',()=>{
  for(const mode of ['auto','assist','off'])for(const role of ['cover','exclude']){
    const glass=rear(),parts=[emitter(),glass];
    const report=covers.prepare(parts,bounds,{mode,parts:{rear:role}});
    assert.deepEqual(report.parts.map(p=>[p.id,p.role,p.reason]),[['rear',role,'manual']]);
    assert.equal(parts[1].role,role==='cover'?'车灯':'玻璃');
  }
});
