'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const db=require('../native3/lamp-actions.json');
const {build,controls,aim}=require('../tools/build-lamp-actions.cjs');
const V=require('../native3/workshop.cjs'),{direction}=require('../native3/lamps.cjs');
const {cars}=db;
test('every indexed stock lamp model has a bounded, self-contained action record',()=>{
  assert.equal(db.version,1);
  assert.equal(Object.keys(cars).length,147);
  assert.deepEqual(Object.keys(cars),Object.keys(V.compiler.lampIndex.cars).sort());
  for(const [id,c] of Object.entries(cars)){
    for(const k of ['sharedHigh','sharedBrake','daytimeIndicators'])assert([true,false,null].includes(c[k]),id);
    assert(['independent','off','amber',null].includes(c.turnMode),id);
    assert.equal(c.turnMode==='amber',c.daytimeIndicators===true,id);
    for(const [name,b] of Object.entries(c.beams)){
      assert.match(name,/^headlight_(hi_)?[lr]$/);
      assert.equal(b.parent,c.mounts[b.joint],id);
      assert.equal(name.at(-1),b.joint.at(-1),id);
      assert.equal(b.origin.length,3);
      assert(b.origin.every(Number.isFinite)&&b.origin[0]*(name.endsWith('l')?-1:1)>0&&b.origin[1]>0,id);
      assert.equal(b.direction.length,3);
      assert(Math.abs(1-Math.hypot(...b.direction))<1e-6,id);
    }
    for(const s of ['l','r']){
      const low=c.beams['headlight_'+s],high=c.beams['headlight_hi_'+s];
      if(c.sharedHigh!==null)assert.equal(low.joint===high.joint,c.sharedHigh,id);
      if(c.sharedBrake!==null)assert(c.mounts['taillight_'+s]&&(c.sharedBrake||c.mounts['brakelight_'+s]),id);
      if(c.daytimeIndicators!==null)assert(c.mounts['drlight_'+s+'f'],id);
      if(c.beamAim){
        assert(!c.pivot,id);
        const d=direction(c.beamAim,s);
        assert(Math.hypot(...d.map((v,i)=>v-low.direction[i]))<.000015,id+' '+s);
      }
    }
  }
});
test('joint mapping and control switches both matter, including on a split tailgate',()=>{
  assert.equal(cars.cypher.sharedHigh,false);
  assert.equal(cars.cypher.sharedBrake,true);
  assert.equal(cars.cypher.mounts.taillight_m,'boot');
  assert.equal(cars.cypher.mounts.taillight_l,'chassis');
  assert.equal(cars.blista2.sharedHigh,true);
  assert.equal(cars.blista2.sharedBrake,false);
  assert.equal(cars.emerus.daytimeIndicators,true);
  assert.equal(cars.tempesta.turnMode,'off');
  assert.equal(cars.tempesta.daytimeIndicators,false);
  assert.equal(cars.cypher.turnMode,'independent');
  assert.equal(cars.cypher.daytimeIndicators,false);
  assert.equal(cars.comet7.sharedBrake,null); // central tail, no left/right tail pair
  assert.equal(cars.thrax.sharedHigh,null); // switch conflicts with target joints
  assert.equal(cars.caracara4x4.daytimeIndicators,null); // dedicated signals and amber cycle
  assert.equal(cars.hustler.beamAim,null);
  assert.deepEqual(cars.hustler.beams,{});
});
test('action direction includes local optics, never apply the stored pose of a retracted projector',()=>{
  assert.deepEqual(cars.emerus.beamAim,{l:{pitch:-1.373,yaw:-.172},r:{pitch:-.576,yaw:-.425}});
  assert.deepEqual(cars.cypher.beams.headlight_l.origin,[-.7061,1.738,.318]);
  assert.notDeepEqual(cars.cypher.beams.headlight_hi_l.origin,cars.cypher.beams.headlight_l.origin);
  assert(cars.cheetah2.pivot&&cars.cheetah2.beams.headlight_l.direction[2]<-.4);
  assert.equal(cars.cheetah2.beamAim,null);
  assert.equal(aim(cars.cheetah2.beams,false),null);
  assert.equal(aim({headlight_l:cars.emerus.beams.headlight_l},false),null);
});
test('partial, missing, and conflicting control evidence stays unknown',()=>{
  const row=(action,name)=>({action,target:parseInt(V.vise.metaKey(name),16)});
  const rows=[row(0x5d4b97db,'headlight_l'),row(0xa00944d4,'headlight_r'),
    row(0x4a73392d,'headlight_l'),row(0xaeb7b5cc,'headlight_r')];
  const switches=new Set([0x434730c3]),mounts=cars.cypher.mounts;
  assert.equal(controls({rows,switches},mounts).sharedHigh,true);
  assert.equal(controls({rows:rows.slice(1),switches},mounts).sharedHigh,null);
  switches.add(0x128a4bda);
  assert.deepEqual(controls({rows,switches},mounts),{sharedHigh:null,sharedBrake:null,turnMode:null,daytimeIndicators:null});
});
test('verified 1.0.2.1 source pages reproduce every committed measurement',
  {skip:!process.env.VW_GAME},()=>assert.deepEqual(build(process.env.VW_GAME),db));
