'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {report}=require('../native3/geometry-budget.cjs');
function part(id,link,t,v){
  return {id,link,indices:new Uint16Array(3*t),positions:new Float32Array(3*v)};
}
function item(t,v){
  const {indices:ids,positions}=part(null,null,t,v);
  return {ids,positions};
}

test('distinguishes omitted inputs, generated sections, split IDs and actual draw cost',()=>{
  const a=part('a','body',2,4),b=part('b','door',1,3),c=part('a','glass',3,6);
  const r=report([10,18],[1,3],[a,b],[a,a,c],[item(7,15)]);
  assert.deepEqual(r.initialReducerLimit,{triangles:9,vertices:15});
  assert.deepEqual(r.input,{triangles:3,vertices:7});
  assert.deepEqual(r.selected,{triangles:7,vertices:14});
  assert.deepEqual(r.remaining,{triangles:3,vertices:3});
  assert.equal(r.highestUtilization,'vertices');
  assert.deepEqual(r.parts.map(p=>[p.link,p.input.triangles,p.selected.triangles]),
    [['body',2,4],['glass',0,3],['door',1,0]]);
});
test('keeps negative headroom and exact ties visible',()=>{
  const read=(t,v)=>report([10,20],[0,0],[],[],[item(t,v)]);
  assert.equal(read(11,18).remaining.triangles,-1);
  assert.equal(read(11,18).highestUtilization,'triangles');
  assert.equal(read(9,18).highestUtilization,'equal');
});
