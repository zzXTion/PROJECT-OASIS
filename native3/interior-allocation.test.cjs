'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const chart=require('./cabin-chart.cjs'),budget=require('./cabin-budget.cjs');
const {inventory}=require('./source-colours.cjs'),{allocate}=require('./cabin-atlas.cjs');
test('discovering lining preserves exterior allocation and uses the original topology on the shared LOD grid',()=>{
  const texture={width:512,height:512,rgba:new Uint8Array(512*512*4).fill(255)};
  const images=new Map([[0,texture]]);
  const original={id:'inner',role:'车身',color:'#ffffff',imageIndex:0,link:'chassis',
    positions:Float32Array.of(0,0,0,1,0,0,1,1,0,0,1,0),normals:Float32Array.of(0,0,1,0,0,1,0,0,1,0,0,1),
    indices:Uint32Array.of(0,1,2,0,2,3),uv:Float32Array.of(1,0,.3,0,1,1,1.8,1)};
  const outside=Array.from({length:12},(_,i)=>({...original,id:'outer'+i,color:'#ffffff'.slice(0,5)+(20+i),
    uv:Float32Array.of(0,0,1,0,1,1,0,1)}));
  const before=inventory([...outside,original],images);
  const p={...original,cabinOwnership:{reason:'cabin-group'},cabinFinish:'plastic'};
  const sheet={...chart.prepare(p,images),cabinOriginal:original};
  assert(sheet.cabinChart);
  const tiles=[...outside,sheet];
  const result=allocate(tiles,images,images,new Map(),()=>{});
  for(const q of outside){
    const {width,height}=before.refs.get(q.id).tile;
    assert.equal(result.tiles[q.id].width,width);assert.equal(result.tiles[q.id].height,height);
  }
  const ref=budget.reference([...outside,p],tiles,images,new Map());
  const rendered=chart.render(p,sheet,sheet.uv),plan=budget.plan([...outside,rendered],ref);
  const source=plan.probe.at(-1);
  assert.equal(source.indices,original.indices);
  assert.equal(source.positions,original.positions);
  assert(!source.cabinFinish);
  assert.equal(plan.changed.get(original.id),rendered);
  const final=budget.fit(plan.probe,plan,[1000,1000]);
  assert.equal(final.at(-1),rendered);
  for(const [i,q] of outside.entries())assert.equal(final[i],q);
});
