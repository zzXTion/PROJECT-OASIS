'use strict';
// node --test tests/lamp-library.test.cjs
// Full rebuild check against a supplied original game installation:
// node tools/build-lamp-library.cjs <directory> --check
const test=require('node:test'),assert=require('node:assert/strict');
const {measure}=require('../native3/lamp-features.cjs');
const {describe}=require('../tools/build-lamp-library.cjs');
const library=require('../native3/lamp-library.json');
const {lampIndex}=require('../native3/workshop.cjs').compiler;
const quad=[0,1,2,0,2,3];
function rectangle(a,b,depth=0){
  return [a,depth,0,b,depth,0,b,depth,1,a,depth,1];
}
const close=(a,b)=>assert(Math.abs(a-b)<1e-8,a+' != '+b);
test('features reject invalid references, non-finite geometry and empty projections',()=>{
  const points=rectangle(0,1);
  for(const [p,ix,plane] of [[null,quad],[points,null],[points,[]],[points,[0,0,0]],
    [points,[1,2,4]],[points,[0,1,.5]],[points,[0,1,2,3]],[points,quad,'xy'],
    [points,quad,'yz'],[[NaN,...points.slice(1)],quad]])
    assert.equal(measure(p,ix,plane),null);
});
test('bounding box, triangle area and raster are independent of winding and unused vertices',()=>{
  const p=Float32Array.from([...rectangle(-2,2,5),-99,99,0]);
  const a=measure(p,Uint16Array.from(quad)),b=measure([...p],[3,2,1,3,1,0]);
  assert.deepEqual(a.mask,Array(8).fill(4095));
  assert.deepEqual(a.center,[0,5,.5]);assert.deepEqual(a.size,[4,0,1]);
  assert.equal(a.area,4);assert.equal(a.segments,1);
  assert.deepEqual(a.mask,b.mask);a.curve.forEach(x=>close(x,0));
});
test('welded UV seams stay connected and empty spans between separate emitters stay unlit',()=>{
  const p=[...rectangle(0,.5),...rectangle(.5,1),...rectangle(5,6)];
  const ix=[0,4,8].flatMap(x=>quad.map(i=>i+x));
  const r=measure(p,ix);
  assert.equal(r.segments,2);assert.deepEqual(r.mask,Array(8).fill(0xc03));
  assert.deepEqual(r.curve,[0,null,null,null,null,0]);
  const side=measure(p.map((v,i)=>i%3===2?v:p[i+(i%3===0?1:-1)]),ix,'yz');
  assert.deepEqual(side.mask,r.mask);assert.equal(side.area,r.area);
});
test('diagonal masks respect the vehicle axes and normalized depth is scale invariant',()=>{
  const p=[0,0,0,6,3,0,0,0,1],ix=[0,1,2],r=measure(p,ix);
  assert.equal(r.mask[0],4095);assert.equal(r.mask[7],3);
  const mirror=measure(p.map((x,i)=>i%3===0?-x:x),ix);
  assert.equal(mirror.mask[7],0xc00);
  const larger=measure(p.map(v=>v*2+42),ix);
  assert.deepEqual(larger.mask,r.mask);close(larger.area,4*r.area);
  r.curve.forEach((v,i)=>close(v,larger.curve[i]));
  // The first trapezoid and last triangle have different centroid offsets.
  close(r.curve[0],-83/396);close(r.curve[5],7/36);
});
test('a single station does not create a contour, and a cross-island jump does not imply path order',()=>{
  const base={name:'taillight_l',count:1,points:[[-1,0,.5]]};
  const single=describe(base);
  assert.equal(single.source,'single');assert(!single.mask.some(Boolean));assert(!single.pathStart);
  const mesh={positions:rectangle(-1,0),indices:quad,materials:new Set(['addressed']),tier:'hi'};
  const mapped=describe(base,mesh);
  assert.equal(mapped.source,'mesh');assert.equal(mapped.segments,1);assert.deepEqual(mapped.focus,[0,.5,.5]);
  const spaced=describe({...base,count:4,points:[[-1,0,0],[0,0,.8],[0,0,.9],[0,0,1]]},mesh);
  assert(!spaced.pathStart);assert(!spaced.pathNext);
  const strip=describe({...base,count:4,points:[[-1,0,0],[-1,0,.04],[-1,0,.25],[-1,0,.5]]},mesh);
  assert.deepEqual(strip.pathStart,[0,.5,0]);assert.deepEqual(strip.pathNext,[0,.5,.25]);
});
test('all original catalogue entries are represented with their exact group names and counts',()=>{
  assert.equal(library.version,1);
  assert.deepEqual(Object.keys(library.cars),Object.keys(lampIndex.cars).sort());
  assert.equal(Object.keys(library.cars).length,147);
  let total=0,stations=0,meshes=0,singleMeshes=0;
  for(const [id,{groups}] of Object.entries(library.cars)){
    const entries=lampIndex.cars[id][3];
    assert.equal(Object.keys(groups).length,entries.length,id);
    for(const [key,count] of entries){
      const name=lampIndex.names[key],g=groups[name];
      assert.equal(g.n,count,id+' '+name);
      total++;stations+=count;
      if(g.source==='mesh'){
        meshes++;if(g.n===1)singleMeshes++;
        assert(g.segments>0&&g.area>0&&g.mask.some(Boolean));
        assert(g.tier==='hi'||g.tier==='mid');
      }else{
        assert.equal(g.source,g.n===1?'single':'points');
        assert.equal(g.area,0);assert.equal(g.segments,0);assert(!g.pathStart);
      }
    }
  }
  assert.deepEqual({total,stations,meshes,singleMeshes},{total:2102,stations:33359,meshes:2097,singleMeshes:1393});
});
test('library contains only bounded summaries with quantised hints and no geometry or station arrays',()=>{
  const allowed=new Set('n source tier caution plane center size mask segments curve material density distribution focus pathStart pathNext area'.split(' '));
  let hints=0;
  for(const {groups} of Object.values(library.cars))for(const g of Object.values(groups)){
    assert(Object.keys(g).every(k=>allowed.has(k)));
    assert(g.plane==='xz'||g.plane==='yz');
    assert(g.center.length===3&&g.center.every(v=>Number.isFinite(v)&&Math.abs(v)<=8));
    assert(g.size.length===3&&g.size.every(v=>Number.isFinite(v)&&v>=0));
    assert(g.mask.length===8&&g.mask.every(v=>Number.isInteger(v)&&v>=0&&v<4096));
    assert(g.curve.length===6&&g.curve.every(v=>v===null||Number.isFinite(v)));
    assert(Number.isFinite(g.density)&&g.density>=0);
    assert.equal(g.distribution.length,g.n>1?24:0);
    assert(g.distribution.every(v=>v>=0&&v<=1));
    if(g.n>1)assert(Math.abs(g.distribution.reduce((s,v)=>s+v,0)-1)<.0013);
    assert.equal(!!g.pathStart,!!g.pathNext);
    const hintsHere=[g.focus];
    if(g.pathStart){
      assert(g.n>=4&&!g.caution&&g.source==='mesh');
      assert(Math.hypot(...g.pathStart.map((v,i)=>v-g.pathNext[i]))>.1);
      hintsHere.push(g.pathStart,g.pathNext);hints++;
    }
    for(const p of hintsHere)assert(p.length===3&&p.every(v=>v>=0&&v<=1&&Number.isInteger(v*16)));
  }
  assert(hints>500);
});
test('known material, source-tier and ownership exceptions remain explicit',()=>{
  const {emerus,akane,thrax,neon,vectre,furia,vitello}=library.cars;
  assert(Math.abs(emerus.groups.drlight_lf.area-.00788746)<.000001);
  assert.equal(akane.groups.drlight_lf.material,'guide');
  assert.equal(thrax.groups.drlight_lf.n,133);
  assert.equal(neon.groups.headlight_l.tier,'mid');
  assert.equal(vectre.groups.reversinglight_l.caution,'side');
  assert.equal(vectre.groups.reversinglight_r.caution,'side');
  assert.equal(furia.groups.drlight_lf.caution,'shared');
  assert.equal(vitello.groups.headlight_hi_l.source,'points');
});
