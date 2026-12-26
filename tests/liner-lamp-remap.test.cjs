'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const model=require('../native3/workshop.cjs').model;
const VW={ui:{},model,i18n:{locale:'zh-CN'}};
vm.runInNewContext(fs.readFileSync(require.resolve('../src/ui/10-independent.js'),'utf8'),{VW});
const remap=VW.ui.remapGroupedLamps;

// Each source triangle lies in the plane x = its face index. Read the actual
// emitted order from geometry, independently of the UI's numbering logic.
const id='n4p1i2',cut={id,n:12,spans:[[1,1,3,1,7,1,9,1,11,1],[2,1,5,2,10,1]],
  liners:[[1,0,1,1,-1,-1],[5,2,1,1,1,-1],[8,2,0,0,-1,1]]};
const labels=Uint8Array.of(0,1,2,1,0,2,2,1,0,1,2,1);
const indices=Uint32Array.from({length:cut.n*3},(_,i)=>i);
const mesh={id,indices,triangles:cut.n,vertices:indices.length,
  positions:Float32Array.from(Array.from({length:cut.n},(_,x)=>[x,0,0,x,1,0,x,0,1]).flat())};
const pieces=model.cuts.partitionLiners(mesh,labels,3,cut.liners);
const emitted=pieces.map(p=>Array.from({length:p.triangles},(_,j)=>p.positions[p.indices[j*3]*3]));
const inside=[0,0,500000,0,0,500000];
const row=(id,count,i,edge)=>({id,count,faces:edge?[]:[i],edges:edge?[[i,inside]]:[]});
const patch=(...parts)=>({view:[0,0,1],parts});
const areas=(...patches)=>({headlight_l:{spacing:30,patches}});

test('ordinary and clipped selections keep the same face through real liner cuts and undo',()=>{
  assert.deepEqual(emitted,[[0,1,4,8],[1,1,3,5,7,9,11],[2,5,5,6,8,10]]);
  const other=row('n8p0',3,1,true);
  for(const [j,order] of emitted.entries())for(const [k,f] of order.entries()){
    if(cut.liners.some(([face])=>face===f))continue;
    for(const clipped of [false,true]){
      const data=areas(patch(row(id,cut.n,f,clipped),other)),before=structuredClone(data);
      remap(data,[cut]);
      assert.deepEqual(structuredClone(data),areas(patch(row(pieces[j].id,order.length,k,clipped),other)));
      const saved=JSON.parse(JSON.stringify(data));
      remap(saved,[JSON.parse(JSON.stringify(cut))],true);
      assert.deepEqual(structuredClone(saved),before);
    }
  }
});

test('interleaved whole faces and clipped edges merge back in source order',()=>{
  const data=areas(patch({id,count:12,faces:[0,2,3,4,6,7],edges:[[9,inside],[10,inside],[11,inside]]}));
  const before=structuredClone(data);
  remap(data,[cut]);
  assert.deepEqual(structuredClone(data),areas(patch(
    {id,count:4,faces:[0,2],edges:[]},
    {id:id+'g2',count:6,faces:[0,3],edges:[[5,inside]]},
    {id:id+'g1',count:7,faces:[2,4],edges:[[5,inside],[6,inside]]}
  )));
  remap(data,[cut],true);
  assert.deepEqual(structuredClone(data),before);
});

test('a selected seam or any generated fragment aborts every patch without partial changes',()=>{
  function reject(valid,invalid,undo){
    const data=areas(patch(valid),patch(invalid)),before=structuredClone(data);
    assert.throws(()=>remap(data,[cut],undo),e=>e.linerLampConflict&&/灯面.*接缝/.test(e.message));
    assert.deepEqual(structuredClone(data),before);
  }
  for(const clipped of [false,true])for(const [f] of cut.liners){
    reject(row(id,cut.n,3,false),row(id,cut.n,f,clipped),false);
    for(const [j,order] of emitted.entries())for(const [k,source] of order.entries())if(source===f)
      reject(row(pieces[1].id,emitted[1].length,2,false),row(pieces[j].id,order.length,k,clipped),true);
  }
});

test('older whole-face partitions still split and merge mixed lamp selections',()=>{
  const cuts=[{id,n:5,spans:[[1,2]]}];
  const data=areas(patch({id,count:5,faces:[0,1],edges:[[2,inside]]})),before=structuredClone(data);
  remap(data,cuts);
  assert.deepEqual(structuredClone(data),areas(patch(row(id,3,0,false),
    {id:id+'g1',count:2,faces:[0],edges:[[1,inside]]})));
  remap(data,cuts,true);
  assert.deepEqual(structuredClone(data),before);
});
