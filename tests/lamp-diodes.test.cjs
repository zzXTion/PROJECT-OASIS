'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const F=require('../native3/lamp-fitted.cjs'),L=require('../native3/lamp-layers.cjs');
const D=require('../native3/lamp-diodes.cjs'),lamps=require('../native3/lamps.cjs');
const X=require('../native3/lamp-array-fit.cjs'),allocation=require('../native3/lamp-allocation.cjs');
// Each independent aperture has a face witness. Shuffle face order relative
// to the fitted optical indices. No vehicle or material metadata is needed.
function assembly(name,count,reverse=false){
  const side=name.endsWith('_r')?1:-1,d=name.startsWith('headlight')?1:-1;
  const positions=[],indices=[],stations=[],points=[],reference=[];
  for(let i=0;i<count;i++){
    const x=side*(.35+i*.065),y=d*(1.65+.002*i),z=.15+.001*i;
    const first=positions.length/3;
    for(const [dx,dz] of [[0,0],[.045,0],[.045,.025],[0,.025]]){
      positions.push(Math.fround(x+dx),Math.fround(y),Math.fround(z+dz));stations.push(i);
    }
    points.push(positions.slice(3*first,3*first+3));
    const corners=[1,2,0,2,3,0].map(j=>j+first);
    if(reverse)indices.unshift(...corners);else indices.push(...corners);
    reference.push({positions:corners.flatMap(j=>positions.slice(3*j,3*j+3)),targetMm2:1125});
  }
  const fit={points,reference,positions:Float32Array.from(positions),indices:Uint32Array.from(indices),
    normals:Float32Array.from(positions,(_,j)=>j%3===1?d:0),lampUV:new Float32Array(stations.length*2),
    faces:indices.length/3,stations,targetMm2:1125*count};
  const sites=points.map(([x,y,z])=>({q:[x,y+d*.04,z]}));
  return {id:'x',q:sites[Math.floor(count/2)].q,fit,sites};
}
function plan(entries,separate=false,reverse=false){
  const p={style:'surface',points:{},parents:{},sources:{},surfaces:{},recognition:{},
    opticalCandidates:{},match:{groups:{}},sharedHigh:!separate,sharedBrake:!separate};
  for(const [k,n] of Object.entries(entries)){
    const o=assembly(k,n,reverse);
    const mate=k.startsWith('headlight_')?'headlight_hi_'+k.at(-1):'brakelight_'+k.at(-1);
    for(const name of separate?[k,mate]:[k]){
      p.points[name]=o.fit.points;p.parents[name]='chassis';p.sources[name]='model';
      p.opticalCandidates[name]=o;p.recognition[name]={id:o.id,confidence:'high',optical:true,reason:'cluster',cells:n};
      p.match.groups[name]={state:'review',reason:'review',effects:[]};
    }
  }
  F.attach(p,{parts:[],bounds:[-1,-2,-1,1,2,1]},{extraJoints:{brakelight_m1:true}});
  return p;
}
function check(p,k,n){
  const a=p.opticalFaces[k],r=p.match.groups[k].layers.cells,f=p.fills[k];
  assert.equal(a.perCell,true);assert.equal(a.stations,n);assert.equal(p.points[k].length,n);
  assert.equal(f.points,p.points[k]);assert.strictEqual(r.length,n);
  assert.deepEqual(a.addresses.map(x=>x.u),Array.from({length:n},(_,i)=>Math.round(Math.fround((i+.5)/n)*8192)));
  assert.deepEqual(p.points[k],a.addresses.map(x=>p.opticalCandidates[k].fit.points[x.source]));
  assert.equal(new Set(f.stations).size,n);
  assert.equal(f.indices.length,n*6);
  for(const [j,v] of f.indices.entries()){
    const i=f.stations[v];
    assert.equal(i,f.cellIds[Math.floor(j/3)]);assert.equal(f.cellPower[v],r[i]);assert.equal(r[i].cell,i);
  }
  assert(Math.abs(r.reduce((x,c)=>x+c.share,0)-1)<1e-7);
  const total=r.reduce((x,c)=>x+c.area,0);
  for(const c of r)assert(Math.abs(c.gain*c.area/total-c.share)<1e-7);
}
test('multiple sources, asymmetric sides and noncontiguous face order retain the same beam and area',()=>{
  for(const reverse of [true,false])for(const [nl,nr] of [[2,5],[3,4],[6,7],[8,12]]){
    const p=plan({headlight_l:nl,headlight_r:nr},false,reverse);
    const state=structuredClone(p);
    const spec={lampSampling:'auto',lampMatch:{diodes:'auto'}};
    L.apply(p,spec,[]);F.verify(p,spec);L.verify(p,spec);
    const restored=JSON.parse(JSON.stringify(p));F.verify(restored,spec);L.verify(restored,spec);
    for(const [k,n] of [['headlight_l',nl],['headlight_r',nr]]){
      check(p,k,n);
      assert.deepEqual(lamps.originFor(p,k),lamps.originFor(state,k));
      assert.equal(p.parents[k],state.parents[k]);assert.equal(p.opticalFaces[k].areaMm2,state.opticalFaces[k].areaMm2);
      assert.equal(p.opticalFaces[k].addresses[0].source,reverse?n-1:0);
    }
    assert.equal(p.sharedHigh,true);assert.equal(Object.keys(p.points).length,2);
  }
});
test('front and rear partitions retain disjoint source cells, controls and individual station tables',()=>{
  const p=plan({headlight_l:6,taillight_r:6},true,true);
  const before=structuredClone(p);L.apply(p,{},[]);F.verify(p,{});L.verify(p,{});
  for(const [k,mate] of [['headlight_l','headlight_hi_l'],['taillight_r','brakelight_r']]){
    check(p,k,3);check(p,mate,3);
    assert.equal(p.opticalFaces[k].partition,mate);
    assert.equal(new Set([k,mate].flatMap(n=>p.opticalFaces[n].addresses.map(r=>r.source))).size,6);
    for(const n of [k,mate])assert.deepEqual(lamps.originFor(p,n),lamps.originFor(before,n));
  }
});
test('combined rear lights retain the same signal origin, one control and unchanged power',()=>{
  const k='taillight_l',p=plan({[k]:2}),legacy=plan({[k]:2});
  L.apply(p,{},[]);F.verify(p,{});L.verify(p,{});
  L.apply(legacy,{lampMatch:{diodes:'off'}},[]);
  check(p,k,2);assert.equal(legacy.points[k].length,1);
  assert.deepEqual(lamps.originFor(p,k),lamps.originFor(legacy,k));
  assert.deepEqual(p.match.groups[k].layers.cells.map(c=>[c.share,c.halo,c.gain]),
    legacy.match.groups[k].layers.cells.map(c=>[c.share,c.halo,c.gain]));
});
test('controls, authored data and explicit single-address settings are preserved',()=>{
  const k='headlight_l';
  for(const spec of [{lampMatch:{diodes:'off'}},{lampMatch:{mode:'off'}},{lampMatch:{layers:'off'}},
    {lampOutput:{control:'single'}},{lampStyle:'dots'},{beamCenters:{l:[-.5,1.6,0]}},{beamAim:{pitch:1}},
    {lampMatch:{choices:{[k]:'off'}}},{lampMatch:{choices:{[k]:'explicit'}}},{lamps:{[k]:[]}},
    {lampAreas:{[k]:{}}},{lampSources:{[k]:[]}},{headlampCores:{}},{lampPaths:{[k]:[]}}, {extraJoints:{[k]:{}}}]){
    const p=plan({[k]:3}),saved=p.points[k];
    L.apply(p,spec,[]);assert.equal(p.opticalFaces[k].perCell,undefined);
    assert.equal(p.points[k],saved);assert.equal(saved.length,1);
  }
  const p=plan({headlight_l:9,headlight_r:3});
  L.apply(p,{lampSampling:'compact'},[]);
  assert.equal(p.points.headlight_l.length,1);assert.equal(p.points.headlight_r.length,3);
});
test('unproven, mixed or oversized plans retain the prior address table for that side',()=>{
  const k='headlight_l';
  for(const damage of [
    p=>p.recognition[k].confidence='medium',p=>p.opticalFaces[k].origin=null,
    p=>p.fills[k].cellStations[1]=1,p=>p.fills[k].cellPoints[0]=p.fills[k].cellPoints[1],
    p=>p.fills[k].cellPoints[0]=p.fills[k].cellPoints[0].map(x=>x+.0002),
    p=>p.points.other=new Array(16383).fill([0,0,0]),p=>p.fills[k].cellPoints=null,
    p=>p.match.groups[k].reason='incompatible',p=>p.fills[k].tube=true]){
    const p=plan({[k]:3}),saved=p.points[k];damage(p);L.apply(p,{},[]);
    assert.equal(p.opticalFaces[k].perCell,undefined);assert.equal(p.points[k],saved);
    assert.ok(p.fills[k].stations.every(x=>x===0));
  }
  const p=plan({[k]:2}),f=p.fills[k],target=X.extract(f,p.opticalFaces[k]);
  const rows=allocation.allocate(target,[X.singles(target[0],L.candidates(k))[0],undefined]);
  p.match.groups[k].layers={mode:'individual',cells:rows};
  Object.assign(f,allocation.mapping(f,target,rows));
  assert(!D.apply(p,{},k,f,target));assert.equal(p.points[k].length,1);
});
test('report readback rejects shifted, lost, duplicated or disabled stations',()=>{
  const k='headlight_r',p=plan({[k]:4});
  L.apply(p,{},[]);F.verify(p,{});
  for(const mutate of [
    p=>p.points[k].pop(),p=>p.points[k][0]=p.points[k][1],p=>p.points[k][0][2]+=1,
    p=>p.opticalFaces[k].stations--,p=>p.opticalFaces[k].addresses[0].u++,
    p=>p.opticalFaces[k].addresses[0].source=p.opticalFaces[k].addresses[1].source,
    p=>p.opticalFaces[k].addresses[0].faces++,p=>delete p.opticalFaces[k].perCell,
    p=>p.match.groups[k].layers.cells[0].mask[0]=-1,p=>p.match.groups[k].layers.cells[0].car=null]){
    const moved=structuredClone(p);mutate(moved);assert.throws(()=>F.verify(moved,{}));
  }
  assert.throws(()=>F.verify(p,{lampMatch:{diodes:'off'}}));
});
test('UV15 readback binds vertices to their own cell and rejects crossed triangles and edits',()=>{
  const k='headlight_l',p=plan({[k]:4},false,true);L.apply(p,{},[]);
  const f=p.fills[k],n=p.points[k].length,order=[...new Set(f.indices)];
  const ids=Array.from(f.indices,j=>order.indexOf(j)),pos=Float32Array.from(order.flatMap(j=>
    [f.positions[3*j],f.positions[3*j+2],-f.positions[3*j+1]]));
  const vb={n:order.length,fields:{15:{offset:0,width:4,format:40}}};
  const gpu=new DataView(new ArrayBuffer(4*vb.n));
  const part={lampName:k,lampU:Int16Array.from(order,j=>D.address(f.stations[j],n)),positions:f.positions};
  const bytes=new Uint8Array(gpu.buffer);
  // Write with the material encoder's usual disjoint primary UV and UV15 offsets.
  const raw=new Uint8Array(vb.n*8);
  lamps.apply({bytes:raw,count:vb.n,lanes:[{ch:15,start:0,width:4},{ch:3,start:vb.n*4,width:4}]},part,'hi');
  bytes.set(raw.subarray(0,bytes.length));
  const read=()=>D.readback(p,k,gpu,vb,pos,ids);
  assert.deepEqual(read().map(r=>r.u),[1024,3072,5120,7168]);
  const u=gpu.getUint16(0,true);gpu.setUint16(0,u+2048,true);assert.throws(read,/triangle/);
  gpu.setUint16(0,u,true);gpu.setUint16(2,0,true);assert.throws(read,/address table/);
  bytes.set(raw.subarray(0,bytes.length));pos[0]=pos[12];assert.throws(read,/ownership/);
});
