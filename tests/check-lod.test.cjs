'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync,spawnSync}=require('node:child_process');
const {makeTree,measure}=require('../tools/lod-surface.cjs');

function mesh(faces){
  return {faces:faces.map((_,i)=>i),corners:i=>faces[i],address:i=>({draw:0,face:i})};
}

test('surface distance recognizes new triangulation and detects a missing coplanar region',()=>{
  const a=[0,0,0],b=[2,0,0],c=[2,1,0],d=[0,1,0],edge=[1,0,0],upper=[1,1,0];
  const full=mesh([[a,b,c],[a,c,d]]),flipped=mesh([[a,b,d],[b,c,d]]);
  const half=mesh([[a,edge,upper],[a,upper,d]]);
  const distance=(a,b)=>measure(a,makeTree(b),8,{nodes:100,triangles:100});
  for(const [a,b] of [[full,flipped],[flipped,full],[half,full]])
    assert.equal(distance(a,b).maxMm,0);
  const missing=distance(full,half);
  assert.equal(missing.maxMm,1000);
  assert.equal(missing.samples,8);
  assert.deepEqual(missing.witness.pointMm,[2000,0,0]);
  const skipped=measure(full,makeTree(half),8,{nodes:0,triangles:20});
  assert.deepEqual(skipped,{status:'budget-exhausted',plannedSamples:8,measuredSamples:0});
});

test('the CLI reads an actual standalone build and exposes perturbed, missing and unknown ownership',async t=>{
  const V=require('../native3/workshop.cjs');
  const E=require('../native3/assemble.cjs');
  const {create}=require('./vehicle-fixture.cjs');
  const bytes=create(),id='lod_original_fixture';
  const args={id,front:'+Z',cabin:'coupe',rightHandDrive:false,appearance:'neutral'};
  const {bindings,reverseFaces,grouping}=V.model.groupModel(V.model.parse(bytes),args);
  const {files}=await E.build({bytes},{...args,bindings,reverseFaces,grouping});
  const base='models/'+id+'.zft';
  const dir=fs.mkdtempSync(path.join(__dirname,'.lod-test-'));
  const file=path.join(dir,'synthetic.zip'),cli=path.join(__dirname,'../tools/check-lod.cjs');
  t.after(()=>{
    if(fs.existsSync(file))fs.unlinkSync(file);
    fs.rmdirSync(dir);
  });
  const save=entries=>fs.writeFileSync(file,globalThis.fflate.zipSync(entries,{level:0}));
  const run=()=>JSON.parse(execFileSync(process.execPath,[cli,file,'--samples','32'],{encoding:'utf8'}));
  save(files);
  const baseline=run();
  assert.equal(baseline.model,id);
  assert.deepEqual(baseline.layers.map(l=>l.layer),['base','mid-near','mid-far','hi']);
  assert.equal(baseline.comparisons.length,6);
  assert(baseline.layers.every(l=>l.knownFaces>
    Object.values(l.unknown).reduce((sum,n)=>sum+n,0)));
  assert(baseline.comparisons.every(p=>p.rigMatches&&p.bones.some(b=>
    b.fromTo?.status==='measured'&&b.toFrom?.status==='measured')));
  const baseComparison=r=>r.comparisons.find(c=>c.layers.join('/')==='hi/base');
  const wheel='wheel_lf';
  const wheelRow=r=>baseComparison(r).bones.find(b=>b.bone===wheel);
  const clean=wheelRow(baseline);
  assert(clean.fromTo.maxMm<40&&clean.toFrom.maxMm<40);

  // Only synthetic Base bytes are varied. The ordinary unmodified build is
  // the positive fixture. Bone transfer here is a diagnostic negative.
  function editBase(edit){
    const modified=Uint8Array.from(files[base]);
    const {gpu,draws}=V.native.fragment.layout(modified.buffer);
    const {bones}=V.compiler.readRig(modified.buffer);
    const names=new Map(bones.map(b=>[b.name,b]));
    const index=names.get(wheel).index;
    let edited=0;
    for(const {vb} of draws){
      const f=vb.fields[8];
      if(f?.width===2&&f.format===0&&gpu.getUint16(f.offset,true)===index){
        edit(gpu,vb,names);
        edited++;
      }
    }
    assert(edited>0);
    save({...files,[base]:modified});
    return run();
  }
  const displaced=editBase((gpu,vb)=>gpu.setFloat32(vb.off+96,gpu.getFloat32(vb.off+96,true)+.25,true));
  const moved=wheelRow(displaced);
  assert.deepEqual(moved.faces,clean.faces);
  assert(moved.fromTo.maxMm>100&&moved.toFrom.maxMm>100);
  assert.equal(displaced.sha256.hi,baseline.sha256.hi);
  assert.notEqual(displaced.sha256.base,baseline.sha256.base);

  const reassign=(gpu,vb,index)=>{
    const f=vb.fields[8];
    for(let i=0;i<vb.n;i++)gpu.setUint16(f.offset+2*i,index,true);
  };
  const missing=wheelRow(editBase((gpu,vb,names)=>reassign(gpu,vb,names.get('chassis').index)));
  assert.equal(missing.faces[1],0);
  assert.equal(missing.status,'missing-on-other-layer');
  const unresolved=editBase((gpu,vb)=>reassign(gpu,vb,0xffff));
  assert(unresolved.layers[0].unknown.jointOutOfRange>0);
  assert.equal(wheelRow(unresolved).status,'unknown-on-other-layer');

  const incomplete={...files};
  delete incomplete['models/'+id+'_mid.zft'];
  save(incomplete);
  const fail=spawnSync(process.execPath,[cli,file],{encoding:'utf8'});
  assert.equal(fail.status,1);
  assert.match(fail.stderr,/all three native model files/);
  assert.equal(fail.stdout,'');
});
