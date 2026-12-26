'use strict';
// Generic hierarchy and scaling tests. The optional GLB is a grouped,
// four-projector, shared-atlas fixture. Never take ownership of that file.
const {test}=require('node:test'),assert=require('node:assert/strict');
const V=require('../native3/workshop.cjs'),A=require('../native3/assemble.cjs');
const C=require('../native3/lamp-context.cjs'),L=require('../native3/lamps.cjs');
const bounds=[-1,-2.25,-.8,1,2.25,.8];
function face(scale=1,front=true){
  const y=front?2:-2;
  return {id:'q',material:'',name:'Object_1',role:'车灯',alphaMode:'OPAQUE',alpha:1,link:'chassis',
    positions:Float32Array.from([-.65,y,0,-.52,y,0,-.52,y,.06,-.65,y,.06],x=>x*scale),
    indices:Uint32Array.from(front?[0,2,1,0,3,2]:[0,1,2,0,2,3]),
    bounds:[-.65,y,0,-.52,y,.06].map(x=>x*scale)};
}
function input(p,parent,scale=1){
  const names=['Vehicle','Animated_front_door',parent,'Object_2',p.name];
  const nodes=names.map((name,i)=>({name,children:i+1<names.length?[i+1]:[]}));
  return {model:{document:{nodes},parts:[{...p,nodeIndex:4}]},parts:[p],bounds:bounds.map(x=>x*scale)};
}
test('optical parents supply function through wrappers without inheriting unrelated front door labels',()=>{
  const rear=input(face(1,false),'Rear_Tail_Light');
  const scene=C.create(rear);
  assert.match(scene.label(rear.parts[0]),/Rear_Tail_Light/);
  assert.doesNotMatch(scene.label(rear.parts[0]),/front_door/);
  assert.equal(L.resolve(rear).surfaces.taillight_l,'q');
  const turn=L.resolve(input(face(),'Front_turn_signal'));
  assert.equal(turn.surfaces.indicator_lf,'q');
  assert.deepEqual(turn.points.headlight_l,[]);
  assert.deepEqual(turn.points.headlight_hi_l,[]);
});
test('preserve an explicit core but never light a fastener, shell or trim based on its parent',()=>{
  for(const tag of ['Headlight_mount','Headlight_Fastener','Headlight_cover','Headlight_plastic_grid']){
    const raw=input(face(),tag);
    assert.deepEqual(L.resolve(raw).points.headlight_l,[],tag);
    raw.parts[0].coverRole='core';
    assert.equal(L.resolve(raw).surfaces.headlight_l,'q');
  }
});
test('surface selection scales with vehicle dimensions and respects a missing or disabled function',()=>{
  for(const scale of [.4,.7,1,1.4]){
    const p=face(scale),scene=input(p,'Panel',scale);
    assert.equal(L.resolve(scene).surfaces.headlight_l,'q');
    p.role='玻璃';p.link='headlightcase_lf';
    const unresolved=L.resolve(scene),off=L.resolve(scene,{headlight_l:[]});
    assert.equal(unresolved.recognition.headlight_l.reason,'unresolved');
    assert(!off.recognition.headlight_l);
  }
});
test('bad inputs and texture wrapping do not invent colour evidence',()=>{
  const p={id:'part',uv:[.1,.1],imageIndex:0},bin=Buffer.alloc(64);
  const ctx=C.create({parts:[p],model:{_source:{binary:bin},document:{
    images:[{bufferView:0,mimeType:'image/png'}],bufferViews:[{byteLength:64}]}}});
  assert.equal(ctx.sample(p,0,0),undefined);
  assert.equal(ctx.sample(p,NaN,.5),undefined);
  assert.equal(C.texel(-.25,8,33648),2);
  assert.equal(C.texel(-.25,8,10497),6);
  assert.equal(C.texel(2,8,33071),7);
});
test('shared-atlas source, review, split, rename, override, transparent pass and all exported layers',
  {skip:!process.env.VW_CLUSTER_GLB},async()=>{
    const bytes=require('node:fs').readFileSync(process.env.VW_CLUSTER_GLB);
    const opts={id:'vi_general_lighting',front:'+Z',cabin:'coupe'};
    const {model,grouping,bindings,reverseFaces}=V.model.groupModel(V.model.parse(bytes),opts);
    const recipe={lampStyle:'surface',rearLampMode:'combined',lampSampling:'auto',lampSeparation:'auto',
      drlSurface:'switched',drlDensity:100,lampCovers:{mode:'assist'},lampTubes:'auto'};
    const spec={...opts,...recipe,grouping,bindings,reverseFaces,appearance:'source',paintMode:'native',tires:'native'};
    const fixtures=A.inspectFixtures(model,spec);
    const preview=fixtures.previewHeads(recipe,{}),bench=fixtures.testLights(recipe,{}),h=bench.lamps;
    assert.equal(fixtures.covers.length,4);
    assert.equal(bench.covers.length,4);
    assert(h.sharedHigh&&h.sharedBrake&&!h.centreStop);
    assert.deepEqual(preview.lamps.points,h.points);
    const single=fixtures.testLights({...recipe,lampMatch:{diodes:'off'}},{}).lamps;
    const keys=['headlight_l','headlight_r','taillight_l','taillight_r'];
    const diag=bench.diagnose();
    for(const k of keys){
      const meta=h.opticalFaces[k],info=h.recognition[k];
      assert.equal(info.reason,'cluster');assert(info.review);
      assert.equal(meta.cells,k.startsWith('head')?4:1);
      assert.equal(h.points[k].length,meta.cells);
      assert.equal(!!meta.perCell,k.startsWith('head'));
      assert.equal(single.points[k].length,1);
      assert.equal(single.opticalFaces[k].perCell,undefined);
      assert.deepEqual(L.originFor(h,k),L.originFor(single,k));
      if(meta.perCell)assert.deepEqual(meta.addresses.map(r=>r.u),[1024,3072,5120,7168]);
      assert(meta.sourceCells.every(c=>c.outlineMatch>=97&&c.emittedMm2>=.98*c.visibleMm2));
      assert.equal(diag[k].obstruction,0);assert(diag[k].coverage>=99);
      assert(h.sourceLenses.some(p=>p.id===info.lensId&&p.link===h.parents[k]&&p.alpha>0&&p.alpha<1));
    }
    const manual=[[-.65,1.65,.02]];
    const changed=fixtures.testLights({...recipe,lamps:{headlight_l:manual,headlight_hi_r:[],
      brakelight_l:[],brakelight_r:[]}},{}).lamps;
    assert.deepEqual(changed.points.headlight_l,manual);
    assert.equal(changed.sources.headlight_l,'manual');
    assert(!changed.sharedHigh&&!changed.sharedBrake&&!changed.centreStop);
    assert(!changed.points.headlight_hi_r.length&&!changed.opticalFaces.headlight_l);
    const split=fixtures.testLights({...recipe,headlampMode:'separate',rearLampMode:'separate'},{}).lamps;
    for(const side of ['l','r']){
      for(const [a,b] of [['headlight_','headlight_hi_'],['taillight_','brakelight_']]){
        const lo=split.opticalFaces[a+side],hi=split.opticalFaces[b+side];
        assert.equal(lo.partition,b+side);
        assert.equal(lo.cells,a==='headlight_'?2:1);assert.equal(hi.cells,lo.cells);
        assert(Math.abs(lo.projectedMm2+hi.projectedMm2-h.opticalFaces[a+side].projectedMm2)<=1);
      }
    }
    // Erase every node, mesh and paint name and reorder the geometry after
    // grouping. The physical light inference cannot depend on the filename.
    const doc=model.document;
    const anonymous={...model,name:'unknown',document:{...doc,nodes:doc.nodes.map(n=>({...n,name:''})),
        meshes:doc.meshes.map(n=>({...n,name:''}))},
      parts:model.parts.map(p=>({...p,name:'Primitive',material:'Material'})).reverse()};
    Object.defineProperty(anonymous,'_source',{value:model._source});
    const again=A.vehicle({},spec,anonymous,'lights').lamps;
    for(const key of keys){
      assert.equal(again.opticalFaces[key].cells,h.opticalFaces[key].cells);
      assert.deepEqual(again.opticalFaces[key].mask,h.opticalFaces[key].mask);
      assert.equal(again.opticalFaces[key].stations,h.opticalFaces[key].stations);
    }
    const job=await A.build({bytes},spec),s=job.summary;
    assert.deepEqual(s.lamps.points,h.points);
    assert.deepEqual(s.lamps.sourceLenses,h.sourceLenses);
    L.verifySettings(s.lamps,JSON.parse(Buffer.from(job.files['settings.json'])));
    const layers=Object.values(s.layers).flatMap(t=>t.lights.layers);
    assert.equal(layers.length,4);
    for(const layer of layers)for(const k of keys){
      assert.equal(layer.coverage[k].projectedMm2,h.opticalFaces[k].projectedMm2);
      assert(layer.coverage[k].outlineMatch>=97);
      if(h.opticalFaces[k].perCell)assert.deepEqual(layer.coverage[k].diodes.map(r=>r.u),[1024,3072,5120,7168]);
    }
  });
