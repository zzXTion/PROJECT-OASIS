'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {profiles,cars}=require('../native3/lamp-actions.json');
const P=require('../native3/lamp-photometry.cjs');
const {inspect}=require('../native3/definitions-prd.cjs');
const {buildDefinitions,inspectDefinitions}=require('../native3/definitions.cjs');
const L=require('../native3/lamps.cjs');
const id='vi_optics_test',bounds=[-1,-2,-.6,1,2,.6];
const near=(a,b)=>a.every((v,i)=>Math.abs(v-b[i])<1e-6);
function fixture(car,slot){
  const points={},sources={},parents={},groups={};
  for(const k of L.inputTypes){
    const inactive=(slot==='sharedHeads'&&k.startsWith('headlight_hi_'))||
      (slot==='sharedBrake'&&k.startsWith('brakelight_'));
    points[k]=inactive?[]:[L.estimate(bounds,k)];
    if(inactive)continue;
    sources[k]='model';parents[k]='chassis';
    groups[k]={state:'auto',car,effects:['layout']};
  }
  return {optics:'native',points,sources,parents,match:{groups},
    sharedHigh:slot==='sharedHeads',sharedBrake:slot==='sharedBrake'};
}
function build(lamps){
  const spec={id,bounds,lamps};
  const data=buildDefinitions(spec),r=inspectDefinitions(data,id,spec);
  const m=inspect('main',data.main),refs=m.list(m.byTag['da592d57'],16,false,'0000004a');
  const pool=m.list(m.byTag['78814510'],192,false,'689f5ca3');
  assert.deepEqual(r.lighting,data.report.lighting);
  return {data,r,refs,pool,spec};
}
test('all measured alternate optical groups survive a native dictionary write and readback',()=>{
  const families=new Set(),beamPairs=new Set();
  let n=0;
  for(const [code,p] of Object.entries(profiles)){
    const record=Object.entries(cars).find(([,c])=>c.profiles[p.slot]===code);
    assert(record,code);
    if(p.high)beamPairs.add(p.preset+'/'+p.high);
    if(P.canonical(parseInt(code,16))===parseInt(code,16))continue;
    const l=fixture(record[0],p.slot);
    P.apply(l,{});P.verify(l,{});
    assert.equal(l.photometry?.[p.slot]?.id,code,record[0]+' '+p.slot);
    const {r,pool}=build(l);
    assert(r.lighting.profiles.includes(code),code);
    if(p.frames){
      const offset={heads:0,sharedHeads:0,day:128,tail:256}[p.slot];
      for(const i of [0,1]){
        const at=offset+i*64,read=v=>[0,1,2].map(j=>pool.readFloatLE(at+v+j*4));
        assert.equal(pool.readUInt32LE(at+56),parseInt(p.preset,16));
        assert(near(read(16),p.frames[i].direction),code);
        assert(near(read(32),p.frames[i].up),code);
        const key=(p.slot==='day'?'drlight_':p.slot==='tail'?'taillight_':'headlight_')+(i?'r':'l')+(p.slot==='day'?'f':'');
        const origin=l.points[key][0].map((x,k)=>x+p.frames[i].offset[k]-(p.slot==='tail'?.1*p.frames[i].direction[k]:0));
        assert(near(read(0),origin),code+' joint position');
      }
    }
    families.add(p.slot);n++;
  }
  assert.equal(beamPairs.size,5);
  assert.equal(n,34);
  assert.equal(families.size,9);
});
test('both sides and high/low targets must agree, and manual projection remains authoritative',()=>{
  for(const key of ['headlight_l','headlight_hi_r']){
    const l=fixture('emerus','heads');
    l.match.groups[key].car='ganado';
    l.beamAim={pitch:-3,yaw:1};
    P.apply(l,{});
    assert(!l.photometry?.heads);assert.deepEqual(l.beamAim,{pitch:-3,yaw:1});
  }
  const l=fixture('emerus','heads');
  l.beamAim={pitch:2,yaw:6};
  P.apply(l,{beamAim:l.beamAim});
  assert(!l.photometry?.heads);assert.deepEqual(l.beamAim,{pitch:2,yaw:6});
  const other=fixture('emerus','sharedHeads');P.apply(other,{});
  assert(!other.photometry?.sharedHeads);
  const off=fixture('akane','heads');P.apply(off,{lampMatch:{mode:'off'}});
  assert(!off.photometry);
  assert.equal(P.resolve(fixture('akane','heads'),{lampSources:{headlight_l:[]}}).heads,undefined);
});
test('a fitted layout or unanimous same-function cells may supply the pair, never an unrelated lamp',()=>{
  const l=fixture('vitello','heads');
  const a=l.match.groups.indicator_lr={state:'fallback',layers:{layout:{source:'indicator_lr',car:'vitello'},effects:[]}};
  const b=l.match.groups.indicator_rr={state:'review',layers:{cells:[{source:'indicator_lr',car:'vitello'}],effects:[]}};
  assert(!P.resolve(l).rearTurn);
  b.layers.cells[0].source='indicator_rr';
  b.layers.cells.push({source:'indicator_rr',car:'tempesta'});
  assert(!P.resolve(l).rearTurn);
  b.layers.cells.pop();P.apply(l,{});
  assert.equal(l.photometry.rearTurn.id,'9d5ebd3a');
  assert.deepEqual(a.layers.effects,['preset']);
  assert.deepEqual(b.layers.effects,['preset']);
  assert(build(l).r.lighting.profiles.includes('9d5ebd3a'));
});
test('an optics-only layer is reversible and leaves 1.2.0 group effects untouched',()=>{
  const l=fixture('emerus','heads'),low=l.match.groups.headlight_l;
  const original=structuredClone(l.match.groups);
  P.apply(l,{});
  assert.deepEqual(low.layers,{mode:'optics',cells:[],effects:['preset']});
  assert.deepEqual(low.effects,original.headlight_l.effects);
  const once=structuredClone(l);
  P.apply(l,{});
  assert.deepEqual(l,once);
  P.apply(l,{lampMatch:{layers:'off'}});
  assert(!l.photometry);
  assert.deepEqual(l.match.groups,original);
  P.verify(l,{});
  low.layers={mode:'optics',cells:[],effects:['preset']};
  assert.throws(()=>P.verify(l,{}),/wrong optical selection/);
});
test('a user choice anywhere in a paired profile retains the 1.2.0 selection',()=>{
  const l=fixture('emerus','heads'),g=l.match.groups;
  const selected={lampMatch:{choices:{headlight_hi_l:'emerus'}}};
  P.apply(l,{});
  assert(l.photometry.heads);
  P.apply(l,selected);
  assert(!l.photometry?.heads);
  assert(!g.headlight_l.layers&&!g.headlight_hi_r.layers);
  P.verify(l,selected);
  g.headlight_hi_l.state='selected';
  assert(!P.resolve(l).heads);
  const other=fixture('vitello','heads');
  assert(P.resolve(other).rearTurn);
  assert(!P.resolve(other,{lampMatch:{choices:{indicator_rr:'vitello'}}}).rearTurn);
  assert(P.resolve(other,selected).rearTurn);
});
test('an independent centre stop retains its own brake profile and damaged profile data is rejected',()=>{
  const l=fixture('akane','heads');
  l.centreStop={};assert(!P.resolve(l).brake);delete l.centreStop;
  P.apply(l,{});
  const {data,pool,spec}=build(l);
  pool.writeUInt32LE(0x8857e9a0,56);
  assert.throws(()=>inspectDefinitions(data,id,spec),/preset/);
  l.photometry.heads.id='cc41456d';
  assert.throws(()=>P.verify(l,{}),/inconsistent/);
  assert.throws(()=>build(l),/changed/);
});
test('alternate daytime frame and duplicate slots are checked on readback without a project',()=>{
  const l=fixture('cypher','heads');P.apply(l,{});
  const {data,pool}=build(l);
  pool.writeFloatLE(1,128+40);
  assert.throws(()=>inspectDefinitions(data,id),/daytime/);
  const second=build(l);
  second.refs.writeUInt32LE(0x54ff11ab,0);
  assert.throws(()=>inspectDefinitions(second.data,id),/profile/);
});
test('Windows import validator reads the actual generated definitions and rejects a substituted preset',
  {skip:!process.env.VW_DESKTOP_OPTICS},t=>{
  const rows=[];
  for(const [code,p] of Object.entries(profiles)){
    const [car]=Object.entries(cars).find(([,c])=>c.profiles[p.slot]===code);
    const l=fixture(car,p.slot);P.apply(l,{});
    const {data,pool}=build(l);
    rows.push('+'+data.main.toString('base64'));
    const offset=({heads:0,sharedHeads:0,day:128,tail:256}[p.slot]??0)+56;
    pool.writeUInt32LE(pool.readUInt32LE(offset)===0x8857e9a0?0xc706971d:0x8857e9a0,offset);
    rows.push('-'+data.main.toString('base64'));
  }
  const res=require('node:child_process').spawnSync(process.env.VW_DESKTOP_OPTICS,[],
    {input:rows.join('\n')+'\n',encoding:'utf8',windowsHide:true});
  if(res.error)throw res.error;
  assert.equal(res.status,0,res.stderr);
  t.diagnostic(res.stdout.trim());
});

const topology=require('../native3/lamp-topology.json').cars;
const cellBank=require('../native3/lamp-cells.json').cars;
const transfer=require('../native3/lamp-transfer.cjs');
const {examine}=require('../tools/build-lamp-topology.cjs');
const headSet=P.targets.sharedHeads,allHeads=P.targets.heads;
const findCar=predicate=>Object.keys(cars).find(k=>predicate(cars[k],topology[k]));
const multiCar=findCar((c,t)=>c.profiles.sharedHeads&&c.beamAim&&headSet.every(k=>t[k]?.discrete&&t[k].stations>1));
const secondaryCar=findCar((c,t)=>profiles[c.profiles.heads]?.secondary&&c.beamAim&&allHeads.every(k=>t[k]?.discrete&&t[k].stations===1));
const sharedCar=findCar((c,t)=>c.profiles.sharedHeads&&c.beamAim&&c.profiles.sharedHeads!==cars[multiCar].profiles.sharedHeads&&
  P.defaults.sharedHeads!==parseInt(c.profiles.sharedHeads,16)&&headSet.every(k=>t[k]?.discrete&&t[k].stations===1));

function perRoom(parent){
  const l=fixture(parent,'sharedHeads');l.opticalFaces={};
  for(const name of headSet){
    const cells=cellBank[multiCar].groups[name].cells.slice().reverse().map((c,i)=>({
      ...structuredClone(c),center:c.center.map((x,j)=>x+[0,.014,-.05][j]),cell:i,car:multiCar,
      source:name,score:100,area:c.projectedArea}));
    const n=cells.length;
    l.opticalFaces[name]={perCell:true,cells:n,stations:n,origin:l.points[name][0]};
    l.points[name]=cells.map(r=>r.center.slice());
    l.match.groups[name].layers={mode:'individual',effects:['cells'],cells};
  }
  return l;
}
test('station topology binds the correct station to the actual surface, not just a count',()=>{
  const points=[[1,1,0],[2,1,0]],regions=[{center:points[0],size:[.1,0,.1],faces:[0]},
    {center:points[1],size:[.1,0,.1],faces:[1]}];
  const mesh={positions:[1,1,0,1.05,1,0,1,1,.05,2,1,0,2.05,1,0,2,1,.05],indices:[0,1,2,3,4,5]};
  const check=u=>examine({...mesh,addresses:u},points,regions);
  assert.deepEqual(check([2048,2048,2048,6144,6144,6144]),{stations:2,used:2,cells:2,discrete:true});
  for(const u of [[2048,2048,6144,6144,6144,6144],[6144,6144,6144,2048,2048,2048],
    [2048,2048,2048,-1,6144,6144],Array(6).fill(2048)])assert(!check(u).discrete);
});
test('every discrete topology has independent per-cell source support',()=>{
  assert.deepEqual(Object.keys(topology),Object.keys(cars));
  for(const [car,rows] of Object.entries(topology))for(const [name,t] of Object.entries(rows)){
    const raw=cellBank[car].groups[name].cells;
    assert.equal(raw.length,t.cells);assert(t.used<=t.stations&&t.stations>0);
    if(t.discrete){
      assert.equal(t.stations,t.used);assert.equal(t.stations,t.cells);
      assert(raw.every(c=>c.n===1));
    }
  }
  assert(multiCar&&secondaryCar&&sharedCar);
});
test('validated per-cell optics follow the target geometry and keep one projector per side',()=>{
  const l=perRoom(secondaryCar),points=structuredClone(l.points),origin={};
  for(const k of headSet)origin[k]=L.originFor(l,k);
  P.apply(l);P.verify(l,{});
  const selection=l.photometry.sharedHeads,p=profiles[cars[multiCar].profiles.sharedHeads];
  assert.equal(selection.id,cars[multiCar].profiles.sharedHeads);
  assert.equal(selection.preset,p.preset);assert.equal(selection.high,p.high);
  assert.equal(selection.evidence.method,'topology');
  assert(selection.evidence.targets.every(t=>t.score===100&&t.minimum===100&&t.stations===points[t.name].length));
  assert.deepEqual(l.points,points);
  const {r,pool}=build(l);assert.equal(r.lighting.projectors,2);
  for(const [i,k] of headSet.entries()){
    assert(near(origin[k],L.originFor(l,k)));
    assert(near(origin[k].map((x,j)=>x+p.frames[i].offset[j]),[0,1,2].map(j=>pool.readFloatLE(64*i+4*j))));
    assert.equal(pool.readUInt32LE(64*i+56),parseInt(p.preset,16));
    assert(near(p.frames[i].direction,[0,1,2].map(j=>pool.readFloatLE(64*i+16+4*j))));
  }
  const snapshot=structuredClone(l);P.apply(l);assert.deepEqual(snapshot,l);
  l.photometry.sharedHeads.evidence.targets[0].minimum=0;
  assert.throws(()=>P.verify(l,{}),/inconsistent/);assert.throws(()=>build(l),/changed/);
});
test('disabling alternate transfer preserves direct optics in the settings-free definition writer',()=>{
  const l=perRoom(sharedCar),off={lampMatch:{transfer:'off'}},points=structuredClone(l.points);
  P.apply(l);const enhanced=l.photometry.sharedHeads;
  P.apply(l,off);P.verify(l,off);
  const direct=l.photometry.sharedHeads;
  assert.notEqual(direct.id,enhanced.id);
  assert.equal(direct.id,cars[sharedCar].profiles.sharedHeads);
  assert(!direct.evidence);assert.deepEqual(l.points,points);
  assert(build(l).r.lighting.profiles.includes(direct.id));
  P.apply(l);assert.deepEqual(l.photometry.sharedHeads,enhanced);
});
test('a single invalid chamber or explicit override prevents an alternate paired selection',()=>{
  for(const change of [
    (l,c)=>c.mask.fill(0),(l,c)=>c.area*=.02,(l,c)=>c.size[2]*=20,(l,c)=>c.source='taillight_r',
    (l,c)=>c.score=60,(l,c)=>c.center[0]*=-1,l=>l.points.headlight_r.pop(),
    l=>l.opticalFaces.headlight_l.stations--,l=>l.parents.headlight_l=null,l=>l.sources.headlight_l='manual',
    l=>l.match.groups.headlight_l.state='selected'
  ]){
    const l=perRoom(secondaryCar);
    change(l,l.match.groups.headlight_r.layers.cells[0]);assert(!P.resolve(l).sharedHeads);
  }
  for(const spec of [{lampMatch:{choices:{headlight_hi_r:'off'}}},{lampMatch:{layers:'off'}},
    {lampMatch:{mode:'off'}},{lampMatch:{transfer:'off'}},{beamCenters:{l:[0,1,0]}},
    {lampOutput:{control:'single'}},{lampStyle:'dots'},{beamAim:{pitch:1,yaw:2}},
    {headlampCores:{}},{lampSources:{headlight_l:[]}},{lampPaths:{headlight_hi_l:[]}}]){
    assert(!P.resolve(perRoom(secondaryCar),spec).sharedHeads);
  }
});
function independentPair(){
  const l=fixture(sharedCar,'heads');
  for(const k of allHeads){
    const g=l.match.groups[k],car=k.startsWith('headlight_hi_')?secondaryCar:sharedCar;
    g.car=car;g.score=94;g.candidates=[{car,score:g.score}];
    if(car!==secondaryCar)g.candidates.push({car:secondaryCar,score:91});
  }
  return l;
}
test('compatible same-function secondary choice preserves the full low, high and additional action',()=>{
  const l=independentPair(),off={lampMatch:{transfer:'off'}};
  assert(!P.resolve(l,off).heads);
  P.apply(l);P.verify(l,{});
  const choice=l.photometry.heads,p=profiles[cars[secondaryCar].profiles.heads];
  assert.equal(choice.evidence.method,'compatible');
  assert.deepEqual([choice.preset,choice.high,choice.secondary],[p.preset,p.high,p.secondary]);
  const {r,pool}=build(l);
  assert(r.lighting.profiles.includes(choice.id));assert.equal(r.lighting.projectors,2);
  for(let i=0;i<2;i++)assert.equal(pool.readUInt32LE(64*i+56),parseInt(p.preset,16));
  P.apply(l,off);P.verify(l,off);assert(!l.photometry?.heads);
  assert(!build(l).r.lighting.profiles.includes(choice.id));
});
test('contradictory, weak, or one-sided neighbour evidence never wins a paired action',()=>{
  const first={id:'a',worst:90,total:182};
  assert(!transfer.choose([first,{...first,id:'b'}]));
  assert.equal(transfer.choose([first,{...first,id:'b',worst:89,total:184}]).id,'a');
  for(const change of [g=>g.candidates.pop(),g=>g.candidates[1].score=89,g=>g.score=71,g=>g.state='manual',
    g=>g.reason='incompatible',g=>g.state='review']){
    const l=independentPair();change(l.match.groups.headlight_l);assert(!P.resolve(l).heads);
  }
});
test('native lamp address summary is reproducible from the complete stock catalogue',
  {skip:!process.env.VW_GAME},async()=>{
  const measured=await require('../tools/build-lamp-topology.cjs').build(process.env.VW_GAME);
  assert.deepEqual(measured,require('../native3/lamp-topology.json'));
});

test('cross-candidate selection works for each switch family without changing other action slots',()=>{
  for(const [slot,names] of Object.entries(P.targets)){
    const c=findCar((s,t)=>{
      const code=s.profiles[slot];
      return code&&parseInt(code,16)!==P.defaults[slot]&&names.every(k=>t[k]?.used===1&&t[k]?.stations===1)&&
        (slot!=='tail'||s.sharedBrake===false)&&(!profiles[code].high||s.beamAim)&&
        (!['frontTurn','rearTurn','day'].includes(slot)||s.turnMode==='independent');
    });
    assert(c,slot);
    const l=fixture(c,slot),other=Object.keys(topology).find(id=>id!==c&&topology[id][names[0]]?.used);
    for(const [i,k] of names.entries()){
      const r=l.match.groups[k];
      r.car=i?c:other;r.score=95;r.candidates=[{car:r.car,score:95}];
      if(!i)r.candidates.push({car:c,score:92});
    }
    const off={lampMatch:{transfer:'off'}};
    P.apply(l,off);
    const old=build(l).r.lighting;
    assert(!l.photometry?.[slot],slot);
    P.apply(l);P.verify(l,{});
    const chosen=l.photometry[slot],now=build(l).r.lighting;
    assert.equal(chosen.car,c);assert.equal(chosen.id,cars[c].profiles[slot]);
    assert.equal(chosen.evidence.method,'compatible');
    assert.deepEqual(chosen.evidence.targets.map(t=>t.name),names);
    const index=old.profiles.indexOf(P.defaults[slot].toString(16).padStart(8,'0'));
    assert(index>=0,slot);
    const expected=old.profiles.slice();expected[index]=chosen.id;
    // Combined brakes and ordinary tail lighting use precisely the same
    // two emitters, so that evidence can also confirm the other function.
    if(slot==='sharedBrake'&&l.photometry.tail){
      const tailIndex=old.profiles.indexOf(P.defaults.tail.toString(16).padStart(8,'0'));
      assert(tailIndex>=0&&l.photometry.tail.car===c);
      expected[tailIndex]=l.photometry.tail.id;
    }
    assert.deepEqual(now.profiles,expected);assert.equal(now.switches,old.switches);
    assert.equal(now.combinations,old.combinations);assert.equal(now.projectors,old.projectors);
    assert(!P.resolve(l,{lampMatch:{choices:{[names[0]]:'off'}}})[slot]);
    if(slot==='day'||slot==='frontTurn'||slot==='rearTurn'){
      l.daytimeIndicators=true;
      assert(!P.resolve(l)[slot]);
    }
    if(slot==='brake'||slot==='sharedBrake'){
      l.centreStop={};assert(!P.resolve(l)[slot]);
    }
  }
});

test('alternate caches cannot substitute an unrelated orthonormal frame without a saved project',()=>{
  for(const slot of ['heads','sharedHeads','tail']){
    const car=findCar(c=>c.profiles[slot]&&parseInt(c.profiles[slot],16)!==P.defaults[slot]&&
      (slot==='tail'||c.beamAim));
    const l=fixture(car,slot);P.apply(l);
    const {data,pool}=build(l);
    assert(l.photometry[slot]);
    inspectDefinitions(data,id);
    const offset=(slot==='tail'?4:0)*64;
    // Still finite, orthonormal and duplicated correctly. Only the
    // association with this native optical action is wrong.
    for(const [j,x] of [1,0,0,1,0,0,1,0].entries())pool.writeFloatLE(x,offset+16+j*4);
    assert.throws(()=>inspectDefinitions(data,id),/wrong reference .* frame/);
  }
});
