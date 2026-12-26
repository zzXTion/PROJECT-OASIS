'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const F=require('../native3/lamp-fitted.cjs'),L=require('../native3/lamps.cjs');
const k='headlight_l',centre='brakelight_m1';
const tri=[0,2,0,.1,2,0,0,2,.1],other=[.1,2,.1,.1,2,0,0,2,.1];
function fixture(p=tri){
  const positions=Float32Array.from(p);
  return {positions,indices:Uint32Array.from([0,1,2]),points:[[0,2,0]],faces:1,
    reference:[{positions:Float32Array.from(tri),targetMm2:6400}],stations:[0,0,0],targetMm2:6400};
}
function resolve(fit){
  const h={style:'surface',sources:{[k]:'model'},points:{[k]:[[0,2.1,0]]},parents:{[k]:'chassis'},
    recognition:{[k]:{optical:true,id:'a'}},opticalCandidates:{[k]:{id:'a',q:[0,2.1,0],fit}},surfaces:{}};
  F.attach(h,{parts:[]},{});
  return h;
}
test('a surface must match the visible source before packing, not merely itself',()=>{
  const h=resolve(fixture()),ref=h.opticalFaces[k];
  assert.deepEqual(ref.sourceCells,[{targetMm2:6400,visibleMm2:5000,emittedMm2:5000,outlineMatch:100}]);
  assert.deepEqual(L.originFor(h,k),[0,2.1,0]);
  assert.deepEqual(h.points[k][0],[0,2,0]);
  F.verify(JSON.parse(JSON.stringify(h)),{});
  assert.equal(F.verifyShape(ref,tri,k).outlineMatch,100);
  // Opposite halves of the same square have identical bounds and area.
  for(const vertices of [other,tri.map((v,i)=>i%3?v:v+.025),[0,2,0,.024,2,0,0,2,.024]]){
    const rejected=resolve(fixture(vertices));
    assert(rejected.recognition[k].pointOnly&&rejected.recognition[k].review);
    assert(!rejected.opticalFaces);
    assert.throws(()=>F.verifyShape(ref,vertices,k),/silhouette/);
  }
  assert.throws(()=>F.verifyShape(ref,tri.map((v,i)=>i%3===1?v+.01:v),k),/silhouette/);
  ref.sourceCells[0].emittedMm2=120;
  assert.throws(()=>F.verify(h,{}),/coverage|surface/);
});
test('duplicating a neighbour cannot replace a missing small cell',()=>{
  const f=fixture();
  f.reference.push({positions:Float32Array.from(other),targetMm2:5000});
  f.points.push([.1,2,.1]);
  assert(!F.compareSource(f));
  f.positions=Float32Array.from([...tri,...tri]);
  f.stations.push(1,1,1);f.indices=[0,1,2,3,4,5];
  assert(!F.compareSource(f));
  f.positions.set(other,9);
  assert.equal(F.compareSource(f).length,2);
});
function planner(){
  const src=fs.readFileSync(require.resolve('../src/ui/10-lamp-bench.js'),'utf8');
  const VW={native3engine:{},ui:{adaptiveLights:{projector:(_,name)=>({side:name.at(-1)})}}};
  vm.runInNewContext(src.replace('V.ui.lampBench=options=>{','V.testPlan=plan;V.ui.lampBench=options=>{'),{VW,THREE:{}});
  return VW.testPlan;
}
for(const shared of [true,false])test('bench switch matrix, shared = '+shared,()=>{
  const names=['headlight_l','headlight_r','taillight_l','taillight_r',centre,
    'indicator_lf','indicator_rf','reversinglight_l','drlight_l','drlight_r'];
  if(!shared)names.push('brakelight_l','brakelight_r','headlight_hi_l','headlight_hi_r');
  const points=Object.fromEntries(names.map(n=>[n,[[0,0,0]]]));
  const model=planner()({points,sharedHigh:shared,sharedBrake:shared});
  for(const tail of [true,false])for(const brake of [false,true,false])for(const beam of ['','low','high'])
  for(const turn of ['','hazard','l','r'])for(const phase of [false,true])for(const reverse of [true,false]){
    const s={beam,tail,brake,turn,phase,reverse,day:false};
    const on=Object.fromEntries(Array.from(model.groups,g=>[g.name,model.active(g,s)]));
    assert.equal(on[centre],brake?'brake':null);
    assert.equal(on.reversinglight_l,reverse?'reverse':null);
    for(const side of ['l','r']){
      assert.equal(on['taillight_'+side],shared&&brake?'brake':tail?'tail':null);
      if(!shared)assert.equal(on['brakelight_'+side],brake?'brake':null);
      assert.equal(on['indicator_'+side+'f'],phase&&(turn===side||turn==='hazard')?'turn':null);
      assert.equal(on['headlight_'+side],beam==='low'?'low':shared&&beam==='high'?'high':null);
      if(!shared)assert.equal(on['headlight_hi_'+side],beam==='high'?'high':null);
      assert.equal(on['drlight_'+side],null);
    }
  }
});
test('shared and separate surfaces, authored pins, brake opt-out and legacy dots on the optical fixture',
  {skip:!process.env.VW_EVIDENCE_GLB},()=>{
    const M=require('../native3/workshop.cjs').model,A=require('../native3/assemble.cjs');
    const bytes=fs.readFileSync(process.env.VW_EVIDENCE_GLB);
    const spec={front:'+Z',cabin:'suv',id:'vi_optical_proof'};
    const {grouping,bindings,reverseFaces}=M.groupModel(M.parse(bytes),spec);
    const setup={...spec,grouping,bindings,reverseFaces,lampStyle:'surface',rearLampMode:'combined',
      lampSampling:'auto',lampSeparation:'auto',drlSurface:'switched',drlDensity:100,lampCovers:{mode:'assist'},lampTubes:'auto'};
    function build(opts={}){
      const recipe={...setup,...opts};
      const h=A.vehicle({bytes},recipe).lamps;
      L.verifySettings(JSON.parse(JSON.stringify(h)),recipe);
      return h;
    }
    const shared=build(),split=build({rearLampMode:'separate'}),dot=build({lampStyle:'dots'});
    const original=build({lampMatch:{mode:'off'}}),single=build({lampMatch:{diodes:'off'}});
    assert(shared.sharedBrake&&!split.sharedBrake);
    assert(shared.centreStop&&split.centreStop&&!dot.centreStop&&!dot.opticalFaces);
    const triangles=f=>Array.from({length:f.faces},(_,i)=>f.positions.slice(9*i,9*i+9).join(','));
    for(const s of ['l','r']){
      const t='taillight_'+s,b='brakelight_'+s,low='headlight_'+s;
      assert.equal(shared.opticalFaces[t].cells,2);
      assert.equal(shared.points[t].length,2);
      assert.equal(shared.opticalFaces[t].perCell,true);
      assert.equal(original.points[t].length,1);assert.equal(single.points[t].length,1);
      assert.deepEqual(L.originFor(shared,t),L.originFor(single,t));
      assert.deepEqual(shared.fills[t].positions,single.fills[t].positions);
      const merged=[...triangles(split.fills[t]),...triangles(split.fills[b])];
      assert.deepEqual(merged.sort(),triangles(shared.fills[t]).sort());
      assert.equal(split.opticalFaces[t].partition,b);
      assert.equal(split.opticalFaces[b].targetMm2,shared.opticalFaces[t].targetMm2);
      assert.deepEqual(shared.opticalFaces[t].sourceCells,split.opticalFaces[t].sourceCells);
      for(const key of [t,low,centre])for(const c of shared.opticalFaces[key].sourceCells){
        assert(c.outlineMatch>=97&&c.emittedMm2>=.98*c.visibleMm2&&c.emittedMm2<=1.02*c.visibleMm2);
      }
      // A reference can move only the road projector. The original mode
      // still uses the same centre as the point-matrix preview.
      assert.deepEqual(L.originFor(original,low),L.originFor(dot,low));
      assert.deepEqual(shared.fills[low].positions,original.fills[low].positions);
      const matched=shared.match.groups[low];
      if(matched.origin){
        assert(matched.effects.includes('projection'));
        assert.deepEqual(L.originFor(shared,low),matched.origin);
        const box=shared.opticalFaces[low].box;
        assert(matched.origin.every((x,i)=>x>=box[i]-1e-6&&x<=box[i+3]+1e-6));
      }else assert.deepEqual(L.originFor(shared,low),L.originFor(dot,low));
    }
    const manual=[[-.72,2,.33]];
    const edited=build({lamps:{[k]:manual,brakelight_r:[],brakelight_l:[]}});
    assert(!edited.centreStop&&!edited.points[centre]&&!edited.opticalFaces[k]);
    assert.equal(edited.sources[k],'manual');
    assert.deepEqual(edited.points[k],manual);
  });
