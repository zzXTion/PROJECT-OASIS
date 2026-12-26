'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const V=require('./workshop.cjs'),{build,previewTurns}=require('./assemble.cjs');
const {readWheelFaces}=require('./wheel-readback.cjs');
const {bundle}=require('./browser.cjs'),{loadBundle}=require('./independent.cjs');

const corners=['lf','rf','lr','rr'];
function checkDemo(rows,expected,layers){
  assert.equal(rows.length,layers);
  const other=expected==='outward'?'inward':'outward';
  for(const level of rows)for(const corner of corners)for(const band of ['tread','sidewall']){
    const result=level[corner][band];
    assert(result[expected]>0,corner+' '+band+' had no samples');
    assert.equal(result[other],0,corner+' '+band+' has reversed faces');
  }
}
function readProject({files,summary:s},expected){
  let hi;
  for(const suffix of ['','_mid','_hi']){
    const key='models/'+s.id+suffix+'.zft';
    const data=Uint8Array.from(files[key]).buffer;
    const result=readWheelFaces(data,s.bones,s.wheels,previewTurns(s));
    checkDemo(result,expected,suffix==='_mid'?2:1);
    if(suffix==='_hi')hi={data,result};
  }
  return hi;
}
function reverseTriangles(original){
  // Leave the normals and the complete vertex buffers untouched.
  const copy=original.slice(0),{gpu,draws}=V.native.fragment.layout(copy);
  for(const {ib} of draws)for(let i=0;i<ib.faces;i++){
    const p=ib.off+12+16*ib.clusters+4*i,word=gpu.getUint32(p,true);
    gpu.setUint32(p,(word&~0x1fff80)|((word&0x3f80)<<7)|((word&0x1fc000)>>>7),true);
  }
  return copy;
}
for(const variant of ['addon','replace'])test(variant+' demo wheel winding survives all encoded layers',async()=>{
  const src=V.demo.create(variant);
  const spec={id:'wheel_read_'+variant,front:'+Z',vehicleClass:3,cabin:'coupe',massKg:1480,tires:'source'};
  let bytes=src;
  if(variant==='replace'){
    // Rotate the source model and adjust the declared import axis together.
    const {doc,binary}=V.model._io.read(src);
    doc.nodes[0].rotation=[0,-Math.SQRT1_2,0,Math.SQRT1_2];
    bytes=V.model._io.write(doc,[binary]);
    spec.front='-X';
  }
  const project=await build({bytes},spec),{bones,wheels}=project.summary;
  const {data,result}=readProject(project,'outward'),turns=previewTurns(project.summary);
  checkDemo(readWheelFaces(reverseTriangles(data),bones,wheels,turns),'inward',1);
  for(const k of corners){
    assert(result[0][k].rim.outward>0);
    assert.equal(result[0][k].rim.inward,0);
  }
  // Missing or separately streamed wheel geometry is inconclusive.
  const empty=readWheelFaces(data,bones,{})[0];
  for(const k of corners)for(const band of Object.values(empty[k]))
    assert.deepEqual(band,{outward:0,inward:0});
  const page={VW:{native:V.native},TextEncoder,TextDecoder};
  vm.runInNewContext(bundle('./wheel-readback.cjs'),page);
  const browser=page.VW.native3engine.readWheelFaces(data,bones,wheels,turns);
  assert.deepEqual(JSON.parse(JSON.stringify(browser)),result);
});

// Only the two named local regression inputs have known winding. Imported
// vehicles are never required to match either sample's proportions or counts.
const folder=process.env.VISHVA_WHEEL_TRIAL||path.resolve(__dirname,'../../Vishva-Test-011');
const pair=['v12','v13'].map(ver=>path.join(folder,ver,'offline.zip'));
test('optional local v12 and v13 demo bundles reverse the tire surfaces',
  {skip:!pair.every(file=>fs.existsSync(file))},()=>{
    const before=readProject(loadBundle(pair[0]),'inward').result[0];
    const after=readProject(loadBundle(pair[1]),'outward').result[0];
    for(const k of corners)for(const band of ['tread','sidewall'])
      assert.equal(before[k][band].inward,after[k][band].outward);
  });
