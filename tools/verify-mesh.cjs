'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {topology,corners,compare}=require('./check-mesh.cjs');

test('indexed edge incidence distinguishes boundaries, winding and non-manifold edges',()=>{
  const p=Float32Array.of(0,0,0,1,0,0,1,1,0,0,1,0,2,0,0);
  const inspect=(...ids)=>topology(p,Uint16Array.from(ids));
  assert.deepEqual(inspect(0,1,2,0,2,3),{triangles:2,zeroArea:0,duplicate:0,boundary:4,nonManifold:0,sameDirection:0});
  assert.equal(inspect(0,1,2,2,0,3).sameDirection,1);
  assert.equal(inspect(0,1,2,0,2,3,2,0,4).nonManifold,1);
  assert.equal(inspect(0,1,2,2,1,0).duplicate,1);
  assert.equal(inspect(0,1,4).zeroArea,1);
  assert.equal(inspect(0,1,4).boundary,0);
});
test('corner digests tolerate reindexing and expose a single changed seam',()=>{
  const a=corners([1,2,3,4,5,6],2,[0,1,2,0]);
  assert.equal(a,corners([5,6,3,4,1,2,1,2],2,[2,1,0,3]));
  assert.notEqual(a,corners([5,6,3,4,1,2,1,7],2,[2,1,0,3]));
});
test('diff reports missing draw, rig and independent attribute changes',()=>{
  const draw={streams:{joint:'a',uv:'b',normal:null}};
  const a={model:'example',layers:[{layer:'base',rig:'before',draws:[draw,draw]}]};
  const b={model:'example',layers:[{layer:'base',rig:'after',draws:[{streams:{joint:'b',uv:'b',normal:'c'}}]}]};
  assert.deepEqual(compare(a,b),[
    {layer:'base',changed:['rig']},{layer:'base',slot:0,changed:['joint','normal']},
    {layer:'base',slot:1,changed:['removed']}]);
  assert.throws(()=>compare(a,{...b,model:'other'}),/same model/);
});
