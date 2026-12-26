'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const V=require('./workshop.cjs'),{route,decision,validate}=require('./interior-routing.cjs');
const {measure}=require('./cabin-sample.cjs');

// One primitive, one atlas texel per disconnected rectangle. Vary the widths
// independently of face counts so that area and opacity both matter.
function fixture({name='leather',mode='OPAQUE',alpha=[255],widths=[],selector=43,mr,metal=0}={}){
  const xyz=[],ix=[],uv=[],n=alpha.length;
  for(let k=0;k<n;k++){
    const l=k*10,r=l+(widths[k]??1),i=k*4;
    xyz.push(l,0,0,r,0,0,r,1,0,l,1,0);
    ix.push(i,i+1,i+2,i+2,i+3,i);
    uv.push(k/n,0,(k+1)/n,0,(k+1)/n,1,k/n,1);
  }
  const spec=imageIndex=>({uv:Float32Array.from(uv),imageIndex,magFilter:9728,wrapS:33071,wrapT:33071});
  const pixels=rgb=>({width:n,height:1,rgba:Uint8Array.from(rgb.flat())});
  const images=new Map([[0,pixels(alpha.map(a=>[57,57,57,a]))]]);
  const pbr={baseColorTexture:{index:0},roughnessFactor:.6};
  if(metal!=null)pbr.metallicFactor=metal;
  const material={name,alphaMode:mode,pbrMetallicRoughness:pbr};
  const model={document:{materials:[material]}};
  const p={id:'p',name:'part',materialIndex:0,role:'内饰',alphaMode:mode,cabinFinish:V.cabin.fromSelector(selector),
    positions:Float32Array.from(xyz),indices:Uint32Array.from(ix),textures:{base:spec(0)}};
  if(mr){
    images.set(1,pixels(mr.map(([g,b])=>[0,g,b,255])));
    p.textures.mr=spec(1);
    pbr.metallicRoughnessTexture={index:1};
  }
  if(mode!=='OPAQUE')p.interiorDetail='cutout';
  const row={id:p.id,selector};
  const sample={id:p.id,selector,...measure(p,material,images)};
  return {p,row,sample,images,model};
}
const run=({p,row,sample,images,model})=>{
  const report=route(p,row,sample,images,model,39);
  validate(JSON.parse(JSON.stringify(report)),row);
  return report;
};
const near=(a,b)=>assert(Math.abs(a-b)<1e-6,a+' != '+b);

test('BLEND splits opaque leather from translucent graphics and chooses the dominant visible area',()=>{
  const f=fixture({mode:'BLEND',alpha:[255,128],widths:[2,3],mr:[[255,0],[128,0]]});
  const {p,row,sample}=f;
  const before=structuredClone([p.positions,p.indices,p.textures,f.images,f.model]);
  const r=run(f);
  assert.equal(r.id,p.id);
  assert.equal(r.zones.length,2);
  assert.deepEqual([p.positions,p.indices,p.textures,f.images,f.model],before);
  assert.equal(p.alphaMode,'BLEND');
  assert.equal(p.interiorDetail,'cutout');
  const faces=Array.from(p.cabinFaceSelectors,tag=>r.zones[tag-128]);
  assert.deepEqual(faces.map(z=>z.selector),[40,40,43,43]);
  assert.deepEqual(p.cabinZoneSelectors,r.zones.map(z=>z.selector));
  assert.equal(faces[0].evidence.kind,'leather');
  assert.equal(faces[0].prior,43);
  assert.equal(faces[0].protected,false);
  assert.equal(faces[0].skip,undefined);
  assert.equal(faces[2].protected,true);
  assert.equal(faces[2].skip,'blend');
  assert.equal(faces[2].evidence.kind,'graphic');
  near(r.coverage.partial,3/5);
  near(r.coverage.opaque,2/5);
  assert.deepEqual(row.regions,[{selector:40,faces:2},{selector:43,faces:2}]);
  // The wider piece has less visible surface after applying its alpha.
  assert.equal(row.selector,40);
  assert.equal(sample.selector,40);
  assert.equal(p.cabinFinish,'leather');
  const [a,b]=sample.regionSamples;
  assert.deepEqual([a.selector,b.selector],[40,43]);
  near(a.area,2);near(b.area,3*128/255);
  near(a.roughness,.6);near(b.roughness,.6*128/255);
  near(sample.area,a.area+b.area);
  near(sample.roughness*sample.area,a.area*a.roughness+b.area*b.roughness);
  assert.equal(r.evidence,undefined);
});

test('Masked-out triangles retain their owner but have no influence on visible finish statistics',()=>{
  const f=fixture({mode:'MASK',alpha:[0,255],widths:[7,1]});
  const r=run(f);
  const hidden=r.zones.find(z=>z.alpha==='mask');
  assert.equal(hidden.skip,'mask');assert.equal(hidden.protected,true);
  assert.equal(hidden.selector,43);
  near(hidden.coverage.invisible,1);
  near(f.sample.masked,7);near(f.sample.area,1);
  assert.deepEqual(f.sample.regionSamples.map(z=>z.selector),[40]);
  assert.equal(r.selector,40);
  assert.equal(f.p.cabinZoneSelectors[f.p.cabinFaceSelectors[0]-128],43);
  assert.equal(f.p.cabinZoneSelectors[f.p.cabinFaceSelectors[3]-128],40);
});

test('Two regions sharing a selector keep distinct face ownership without stale material aggregates',()=>{
  const f=fixture({name:'plastic',mode:'BLEND',alpha:[255,96]});
  f.row.regions=[{selector:54,faces:4}];f.sample.regionSamples=[{selector:54,area:2}];
  const r=run(f);
  assert.equal(r.zones.length,2);
  assert.deepEqual(f.p.cabinZoneSelectors,[43,43]);
  assert.equal(new Set(f.p.cabinFaceSelectors).size,2);
  assert.equal(r.zones.filter(z=>z.protected).length,1);
  assert.equal(f.row.regions,undefined);
  assert.equal(f.sample.regionSamples,undefined);
  assert.equal(r.skip,undefined);
});

test('A single labelled region removes obsolete face tags and respects a fitted cabin owner on a door',()=>{
  const f=fixture({name:'fabric'});
  f.p.role='车门';
  f.p.cabinOwnership={id:f.p.id,reason:'door-lining',confidence:.95};
  f.p.cabinFaceSelectors=Uint8Array.of(43,43);
  const r=run(f);
  assert.equal(f.p.role,'车门');
  assert.equal(f.p.cabinFinish,'fabric');
  assert.equal(f.p.cabinFaceSelectors,undefined);
  assert.equal(f.row.selector,54);
  assert.equal(r.zones.length,1);
  assert.equal(r.evidence.kind,'fabric');
  assert.equal(r.evidence,r.zones[0].evidence);
  assert.equal(r.skip,undefined);
});

test('Manual colours, explicit bindings, decals, display and exterior trim retain their original selector',()=>{
  for(const [part,selector,skip,decision] of [
    [{cabinEdit:{color:'#112233'}},43,'manual'],
    [{cabinEdit:{cabinFinish:'plastic'}},43,'manual'],
    [{},43,'manual','manual'],
    [{interiorDetail:'legend'},43,'artwork'],
    [{},57,'artwork'],
    [{role:'车门'},43,'trim']
  ]){
    const f=fixture({selector});
    Object.assign(f.p,part);
    if(decision)f.sample.decision=decision;
    const before=structuredClone(f),r=run(f);
    assert.equal(r.skip,skip);
    assert.equal(r.selector,selector);
    assert(r.evidence&&Number.isFinite(r.evidence.confidence));
    assert(!r.zones);
    assert.deepEqual(f,before);
  }
  const f=fixture();
  f.p.cabinEdit={cabinFinish:'auto'};
  assert.equal(run(f).selector,40);
});

test('A white MR blue channel without an explicit metal factor cannot turn trim or a decal into a mirror',()=>{
  for(const selector of [7,9]){
    for(const opacity of [255,127]){
      const f=fixture({name:'part',selector,mode:'BLEND',alpha:[opacity],mr:[[56,255]],metal:null});
      const r=run(f);
      assert.equal(r.evidence.evidence.risk,'unverified-metal');
      assert.equal(r.evidence.evidence.metalExplicit,false);
      near(r.evidence.evidence.mrWhiteFraction,1);
      near(r.evidence.evidence.mrBackgroundWhite,1);
      assert.equal(r.zones[0].prior,selector);
      assert.equal(r.selector,43);
      assert.equal(f.sample.selector,43);
      assert.equal(f.p.cabinFinish,'plastic');
      assert.equal(r.skip,opacity===255?'uncertain':'blend');
      assert(r.evidence.keepGraphic);
    }
  }
  const metal=run(fixture({name:'steel',mr:[[155,255]],metal:1}));
  assert.equal(metal.selector,9);
  assert.equal(metal.evidence.kind,'metal');
  assert.equal(metal.evidence.evidence.risk,null);
  assert.equal(metal.skip,undefined);
});

test('Shared lamp colours, displays, and weak or protected estimates never recruit unsafe slots',()=>{
  const rubber=run(fixture({name:'rubber',selector:40}));
  assert.equal(rubber.skip,'shared-lamp-slot');
  assert.equal(rubber.selector,43);
  const display=run(fixture({name:'screen'}));
  assert.equal(display.evidence.kind,'display');
  assert.equal(display.selector,43);
  assert.equal(display.skip,'authored-detail');
  for(const [kind,target] of Object.entries({wood:43,lacquer:43,metal:9,carbon:7,leather:40,plastic:43,
    fabric:54,suede:54,rubber:43,graphic:40,display:40,unknown:40})){
    assert.equal(decision({kind,confidence:.85},40,false),target,kind);
    assert.equal(decision({kind,confidence:.54},40,false),40,kind);
    assert.equal(decision({kind,confidence:.99},40,true),40,kind);
  }
});

function textured(name,roughness,woven=false){
  const f=fixture({name});
  const {p,images,model}=f;
  p.positions=p.positions.map(x=>x*.096);
  model.document.materials[0].pbrMetallicRoughness.roughnessFactor=roughness;
  const n=96,rgba=new Uint8Array(4*n*n),normal=new Uint8Array(4*n*n);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const wave=(x,y)=>Math.cos((x-y)*Math.PI/4);
    const v=woven?wave(x,y)+.4*wave(x,-3*y)+.3*wave(3*x,-y):Math.sin(x*x+13*y*y+7*x*y);
    const b=Math.round(65+10*v);
    rgba.set([b,b,b,255],4*(y*n+x));
    normal.set([Math.round(128+9*v),128,254,255],4*(y*n+x));
  }
  images.set(0,{width:n,height:n,rgba});
  images.set(2,{width:n,height:n,rgba:normal});
  p.textures.normal={...p.textures.base,imageIndex:2};
  f.sample=measure(p,model.document.materials[0],images);
  return f;
}
test('Measured weave stays on the atlas while grain reserves only its own source-normal dimensions',()=>{
  const carbon=textured('carbon',.28,true),r=run(carbon);
  assert.equal(r.selector,7);
  assert.equal(r.skip,'authored-weave');
  assert(r.evidence.evidence.weave.twill);
  assert.equal(carbon.p.interiorGrain,undefined);
  for(const detail of ['perforated','small-grain']){
    const f=textured(detail+' leather',.6),report=run(f);
    assert.equal(report.selector,40);
    assert.equal(report.skip,undefined);
    assert.equal(report.evidence.detail,detail);
    assert.deepEqual(f.p.interiorGrain,[96,96]);
  }
});

test('Unavailable, empty, missing-alpha and inconsistent measurements fail closed without relabelling source faces',()=>{
  const missing=fixture({mode:'BLEND'});
  missing.images.clear();
  const unresolved=run(missing);
  assert.equal(unresolved.skip,'missing-alpha');
  assert.equal(unresolved.coverage.unknown,1);
  assert(unresolved.zones[0].protected);
  const empty=fixture();empty.p.indices=new Uint32Array(0);
  const stale=fixture({mode:'BLEND',alpha:[0,0]});
  stale.p.cabinFaceSelectors=Uint8Array.of(40,40,43,43);
  // Force a second measurement after both regions have lost all visible area.
  stale.sample={available:true,id:stale.p.id,selector:43,area:2};
  const unavailable=fixture();unavailable.sample.available=false;
  for(const [f,skip] of [[unavailable,'unavailable'],[empty,'empty'],[stale,'measurement-mismatch']]){
    const before=structuredClone(f);
    assert.deepEqual(run(f),{id:f.p.id,selector:43,skip});
    assert.deepEqual(f,before);
  }
});

test('Report validation rejects tampered labels, broken coverage, unguarded transparency and inconsistent counts',()=>{
  const f=fixture({mode:'BLEND',alpha:[255,64]}),r=run(f);
  for(const alter of [
    v=>{v.zones[0].selector=11},
    v=>{v.zones[0].faces++},
    v=>{v.zones[0].area=-1},
    v=>{v.zones[0].evidence.confidence=1.01},
    v=>{v.zones[0].evidence.kind='other'},
    v=>{v.zones[0].coverage.invisible=2},
    v=>{v.coverage.unknown=.2},
    v=>{v.zones.find(z=>z.alpha==='blend').protected=false},
    v=>{v.zones.find(z=>z.alpha==='blend').skip=true},
    v=>{v.zones.find(z=>z.alpha==='blend').skip=''},
    v=>{delete v.zones.find(z=>z.alpha==='blend').skip}
  ]){
    const copy=structuredClone(r);alter(copy);
    assert.throws(()=>validate(copy,f.row),assert.AssertionError);
  }
  const single=fixture({name:'part',selector:9,mr:[[255,255]],metal:null}),guarded=run(single);
  const copy=JSON.parse(JSON.stringify(guarded));
  copy.zones[0].selector=9;
  assert.throws(()=>validate(copy,single.row),/surface classification mismatch/);
  copy.zones[0].selector=43;
  copy.evidence.confidence=.9;
  assert.throws(()=>validate(copy,single.row),assert.AssertionError);
  for(const skip of [undefined,'','invented-reason','blend','no-compatible-record'])
    assert.throws(()=>validate({id:'p',selector:43,skip},f.row),/unexplained cabin exclusion/);
});
