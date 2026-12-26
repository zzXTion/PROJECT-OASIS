'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const V=require('../native3/workshop.cjs'),A=require('../native3/appearance.cjs');
const {verify}=require('../tools/check-cabin-finishes.cjs');
const {buildDefinitions,garagePaint,inspectDefinitions}=require('../native3/definitions.cjs');
const {parse}=require('../native3/definitions-probe.cjs');
const audit=require('../native3/cabin-fidelity.cjs');
test('all active finishes match a complete modal stock record',{skip:!process.env.VW_GAME},()=>{
  const rows=verify(process.env.VW_GAME);
  assert.deepEqual(rows.map(r=>r.matched),[59,46,32,27,32,54]);
  assert.deepEqual(rows.map(r=>r.interior),[0,0,1,1,1,1]);
});
test('body white remains valid while stock finish layers are strictly canonical',()=>{
  const id='neutral_input',slots=[7,9,40,43,54,57];
  const d=buildDefinitions({id,paintKey:0x25db934e,bodyFinish:'metallic',bounds:[-1,-2,-.4,1,2,.7],atlasSurface:true,cabinFinishes:slots});
  const db=parse(d.stream.subarray(16)),s=db.block('f5908771').raw,p=db.block('3d9aef8b').raw;
  assert.equal(garagePaint(d.stream,id),'#ffffff');
  for(const k of slots){
    assert.notEqual(p.readUInt32LE(k*12),0x25db934e);
    for(const i of [12,16,20,24]){
      s[k*36+i]^=1;
      assert.throws(()=>inspectDefinitions(d,id,{sourceCabin:true}),/noncanonical/);
      s[k*36+i]^=1;
    }
  }
  assert.equal(garagePaint(d.stream,id),'#ffffff');
});
function solid(id,color){
  return {id,name:id,material:'mat',role:'内饰',link:'chassis',color,alpha:1,
    alphaMode:'OPAQUE',positions:Float32Array.of(0,0,0,1,0,0,0,1,0),
    normals:Float32Array.of(0,0,1,0,0,1,0,0,1),indices:Uint32Array.of(0,1,2)};
}
test('authored red, dark, and neutral parts keep their independent colours',async()=>{
  const parts=[solid('p0','#eb1826'),solid('p1','#565656'),solid('p2','#000000')];
  const m={id:'multi_colour',parts,warnings:[]},files={};
  const a=await A.prepare(m,{appearance:'source'},files),f=a.cabinFidelity;
  assert.equal(f.runtimeVerified,false);
  assert.equal(f.samples,9);assert.equal(f.addedRedPct,0);
  assert.deepEqual(f.parts.map(r=>r.source),[[235,24,38],[86,86,86],[0,0,0]]);
  for(const r of f.parts)assert.deepEqual(r.source,r.atlas);
  assert.equal(f.normalDegrees,null);
  const summary={id:m.id,appearance:a,tool:V.version};
  audit.validate(summary,files);
  f.parts[0].atlas[0]=300;
  assert.throws(()=>audit.validate(summary,files),/invalid cabin colour/);
  f.parts.shift();assert.throws(()=>audit.validate(summary,files),/coverage/);
});
test('source without a usable map is diagnosed, constant fallback stays intact',async()=>{
  const p={...solid('panel','#9e3015'),imageIndex:5,uv:Float32Array.of(0,0,1,0,0,1)};
  const m={id:'missing',parts:[p],warnings:[]};
  const a=await A.prepare(m,{appearance:'source'},{});
  const r=a.cabinFidelity.parts[0];
  assert.deepEqual(r.missing,['base']);assert.deepEqual(r.atlas,[158,48,21]);
  assert.equal(a.textures.fallbackParts,1);
});

test('separately fitting a cabin preserves the exterior section and detects exhausted budgets',()=>{
  const {plan,fit}=require('../native3/cabin-budget.cjs');
  const exterior=solid('outer','#123456'),p=solid('seat','#ff0000'),reference=solid('seat','#aaaaaa');
  const raw=[exterior,p],ref=new Map([[p.id,reference]]);
  const b=plan(raw,ref);
  assert.equal(b.probe[0],exterior);
  assert.equal(b.probe[1],reference);
  assert.equal(fit(b.probe,b,[1,6]),undefined);
  assert.equal(fit(b.probe,b,[2,5]),undefined);
  assert.equal(fit(b.probe,b,[2,6])[0],exterior);
  assert.equal(plan(raw,ref,{targets:new Set(['seat'])}),undefined);
  assert.equal(plan(raw,ref,null,{locked:new Set(['seat'])}),undefined);
});
test('moving a cutout uses its common grid but emits the new atlas coordinates',()=>{
  const alpha=Uint8Array.from({length:64},(_,i)=>i%8<4?255:0);
  const tile=(left,top)=>({left,top,width:8,height:8,threshold:.5,alpha,
    uv:Float32Array.of(left,top,left+8,top,left,top+8).map(x=>x/2048)});
  const original=tile(8,8),moved=tile(1680,1040);
  const clip=t=>V.badges.apply([solid('outer','#aaaaaa')],new Map([['outer',t]]))[0];
  const a=clip(original),b=clip({...moved,silhouette:original,
    uv:moved.uv.map((v,i)=>i===2?v-1/2048:v)});
  assert(a.indices.length>3);
  assert.deepEqual(a.indices,b.indices);
  assert.deepEqual(a.positions,b.positions);
  for(let i=0;i<a.badgeUV.length;i++)
    assert(Math.abs((b.badgeUV[i]-a.badgeUV[i])*2048-(i%2?1032:1672))<.0002);
});
