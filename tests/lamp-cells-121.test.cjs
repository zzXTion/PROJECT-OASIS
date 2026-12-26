'use strict';
// node --test tests/lamp-cells-121.test.cjs
// For a complete source readback, set VW_GAME to the original installation
// and run node tools/build-lamp-library.cjs --check separately.
const test=require('node:test'),assert=require('node:assert/strict');
const {cells,projectedArea}=require('../native3/lamp-cells.cjs');
const {inventory,stationGroups,relativeFocus}=require('../tools/lamp-cells-stock.cjs');
const input=require('../native3/lamp-library.json'),details=require('../native3/lamp-cells.json');
const almost=(a,b,tol=1e-8)=>assert(Math.abs(a-b)<=tol,a+' != '+b);
function rect(x,z,w,h,y=0){
  return [[x,y,z],[x+w,y,z],[x+w,y,z+h],[x,y,z],[x+w,y,z+h],[x,y,z+h]];
}
function geometry(...parts){
  const points=parts.flat();
  return {positions:Float64Array.from(points.flat()),indices:Uint32Array.from(points.keys())};
}
const split=(g,opt)=>cells(g.positions,g.indices,'xz',{faces:true,...opt});
test('independent projectors sharing only a corner stay separate despite duplicated seam vertices',()=>{
  const g=geometry(rect(1,1,1,1),rect(0,0,1,1)),a=split(g);
  assert.equal(a.length,2);
  assert.deepEqual(a.map(c=>c.faces),[[2,3],[0,1]]);
  assert.deepEqual(a.map(c=>c.relative),[[.25,.5,.25],[.75,.5,.75]]);
  assert.deepEqual(a[0].fraction,[.5,1,.5]);
  assert.equal(a[0].share,.5);
  const p=Array.from(g.positions,(v,i)=>i%3===2?v:g.positions[i+(i%3===0?1:-1)]);
  const side=cells(p,g.indices,'yz');
  assert.equal(side.length,2);assert.equal(side[0].projectedArea,1);assert(!('faces' in side[0]));
  assert.deepEqual(side[0].relative,[.5,.25,.25]);
});
test('a nested optical insert and edge-on vanes belong to their surrounding bowl',()=>{
  const base=rect(0,0,.10,.10),insert=rect(.04,.04,.02,.02,.004);
  const g=geometry(base,insert,[[.04,.001,.05],[.04,.004,.05],[.043,.004,.05]]);
  const rows=split(g);
  assert.equal(rows.length,1);assert.deepEqual(rows[0].faces,[0,1,2,3,4]);
  almost(rows[0].projectedArea,.01);assert(rows[0].area>.0104);
  assert.equal(split(geometry(base,insert),{layers:false}).length,2);
  assert.equal(split(geometry(base,rect(.04,.04,.02,.02,.20))).length,2);
});
test('projected union preserves holes, overlaps, orientation and narrow horizontal strips',()=>{
  const g=geometry(rect(0,0,4,1),rect(0,3,4,1),rect(0,1,1,2),rect(3,1,1,2),
    rect(0,0,2,1,.001),rect(0,4.1,1,.0002));
  almost(projectedArea(g.positions,g.indices),12.0002);
  const tri=geometry([[0,0,0],[1,0,1],[0,0,1]],[[0,.1,1],[1,.1,1],[1,.1,0]]);
  almost(projectedArea(tri.positions,tri.indices),.75);
  almost(projectedArea(tri.positions,tri.indices,'yz'),0);
  almost(projectedArea(g.positions,g.indices.slice().reverse()),12.0002);
});
test('invalid indices and non-finite geometry fail without partial face ownership',()=>{
  const g=geometry(rect(0,0,1,1));
  for(const ix of [[0,1,2,0,2,NaN],[0,1,2,0,2,-1],[0,1,2,0,2,6],[1,2],[1,1,1],[]]){
    assert.deepEqual(cells(g.positions,ix),[]);
    assert.equal(projectedArea(g.positions,ix),0);
  }
  g.positions[0]=Infinity;
  assert.deepEqual(split(g),[]);assert.equal(projectedArea(g.positions,g.indices),0);
});
test('station assignment uses nearest triangle, keeps physical zeroes and quantises per-cell focus',()=>{
  const g=geometry(rect(0,0,1,1),rect(2,0,1,1),rect(4,0,1,1));
  const regions=split(g),points=[[.21,0,.1],[.28,0,.4],[2.7,0,.53]];
  const assigned=stationGroups(g,regions,points);
  assert.deepEqual(assigned.map(a=>a.length),[2,1,0]);
  assert.deepEqual(relativeFocus(regions[0],assigned[0]),[.25,.5,.25]);
  assert.deepEqual(relativeFocus(regions[1],assigned[1]),[.6875,.5,.5]);
  assert.equal(relativeFocus(regions[2],assigned[2]),null);
  // The right-hand triangle's vertex is closer than the diagonal face
  // even though the first triangle's bounding box contains the station.
  const corner=geometry([[0,0,0],[1,0,0],[0,0,1]],rect(.95,.95,.02,.02));
  const picked=stationGroups(corner,split(corner),[[.94,0,.94]]);
  assert.deepEqual(picked.map(r=>r.length),[0,1]);
});
test('an ancestor joint without actual shell geometry supplies no synthetic shell or lens',()=>{
  const bones=[{name:'chassis',parent:-1},{name:'headlightcase_lf',parent:0},{name:'headlight_l',parent:1}];
  const source=inventory(bones,new Set(['headlight_l']));
  const r=source.describe({name:'headlight_l',points:[]},undefined,{plane:'xz'});
  assert.deepEqual(r.cells,[]);assert.equal(r.housing,null);assert.equal(r.lens,null);
  assert.equal(r.index,null);
});
test('stock chambers conserve surface area and stations, with bounded non-reversible summaries',()=>{
  assert.equal(details.version,1);
  assert.deepEqual(Object.keys(details.cars),Object.keys(input.cars));
  let total=0,stations=0,withCase=0,withLens=0,arrays=0;
  const bounded=v=>Number.isFinite(v)&&v>=0&&v<=1;
  const checkSlots=r=>{
    assert(Number.isInteger(r.index)&&r.index>=0);
    assert.equal(r.index,r.slots[0].index);
    almost(r.slots.reduce((sum,x)=>sum+x.share,0),1,.001);
    assert(Object.keys(r.selectors).every(k=>Number.isInteger(+k)&&+k>=0&&+k<=255));
    almost(Object.values(r.selectors).reduce((a,v)=>a+v,0),1,.002);
  };
  for(const [car,{groups}] of Object.entries(details.cars)){
    const prior=input.cars[car].groups;
    assert.deepEqual(Object.keys(groups),Object.keys(prior));
    for(const [name,r] of Object.entries(groups)){
      const g=prior[name],multi=r.cells.length>1;
      if(multi)arrays++;
      if(r.housing){withCase++;checkSlots(r.housing);assert(r.housing.owner.includes('case'))}
      if(r.lens){withLens++;checkSlots(r.lens);assert.equal(r.lens.material,'trim')}
      assert.equal(!!r.cells.length,g.source==='mesh',car+' '+name);
      if(!r.cells.length)continue;
      checkSlots(r);
      almost(r.cells.reduce((a,c)=>a+c.area,0),g.area,1e-8);
      almost(r.cells.reduce((a,c)=>a+c.share,0),1,.002);
      assert.equal(r.cells.reduce((s,c)=>s+c.n,0),g.n);
      for(const cell of r.cells){
        total++;stations+=cell.n;
        assert(cell.area>0&&cell.projectedArea>=0&&cell.projectedArea<=cell.area);
        assert(Number.isInteger(cell.n)&&cell.n>=0&&cell.density>=0);
        if(cell.n)assert(cell.focus?.length===3&&cell.focus.every(v=>bounded(v)&&Number.isInteger(v*16)));
        else assert.equal(cell.focus,null);
        assert(cell.relative.length===3&&cell.relative.every(bounded));
        assert(cell.fraction.length===3&&cell.fraction.every(bounded));
        assert(!['positions','indices','faces','points','uv','addresses','uniforms','textures'].some(k=>k in cell));
        checkSlots(cell);
      }
    }
  }
  assert.deepEqual({total,stations,withCase,withLens,arrays},
    {total:3099,stations:33333,withCase:760,withLens:1983,arrays:380});
});
