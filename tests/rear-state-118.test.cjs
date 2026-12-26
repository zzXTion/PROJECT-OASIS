'use strict';
// Offline only. VW_LIGHT_RESEARCH optionally points at the local directory
// containing controls-native.json, never an installed game or a garage.
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const {inspect,hex}=require('../native3/definitions-prd.cjs');
const {buildDefinitions,inspectDefinitions}=require('../native3/definitions.cjs');
const lights=require('../native3/definitions-lights.cjs');
const base={id:'rear_state_test',bounds:[-1,-2,-.6,1,2,.8]};
const centre='brakelight_m1';
const tails={taillight_l:[[-.72,-1.98,.14]],taillight_r:[[.72,-1.98,.14]]};
const stops={brakelight_l:[[-.72,-1.98,.22]],brakelight_r:[[.72,-1.98,.22]]};
const modes=['combined','separate'];
function setup(mode,withStop=true){
  const shared=mode==='combined';
  const points={...tails,...(shared?{}:stops)};
  const parents=Object.fromEntries(Object.keys(points).map(k=>[k,'chassis']));
  const lamps={optics:'native',points,parents,...(shared?{sharedBrake:true}:{})};
  const bones=[{name:'chassis',parent:-1,position:[0,0,0]},
    ...['lf','rf','lr','rr'].map(k=>({name:'wheel_'+k,parent:0,position:[0,0,0]})),
    ...Object.entries(points).map(([name,[position]])=>({name,parent:0,position,lampControl:true}))];
  if(withStop){
    lamps.centreStop={id:'upper'};
    points[centre]=[[-.08,-1.87,.65],[.08,-1.87,.65]];
    parents[centre]='brakelight_m';
    bones.push({name:'brakelight_m',parent:0,position:[0,-1.85,.62]});
    bones.push({name:centre,parent:bones.length-1,position:[0,-1.87,.65],lampControl:true});
  }
  return {...base,lamps,bones};
}
function read(spec){
  const data=buildDefinitions(spec);
  const info=inspectDefinitions(data,spec.id,{...spec,requireLights:true}).lighting;
  const m=inspect('main',data.main);
  const plan=lights.decode(m,spec.id,m.byTag['0caef606'],m.byTag['78814510'],spec);
  return {data,info,plan};
}
for(const mode of modes)test(mode+' uses one native brake profile with no additional permanent sources',()=>{
  const previous=read(setup(mode,false)),current=read(setup(mode));
  // m1 is a runtime target of the same profile. Adding its leaf and mesh
  // does not create a new switch, mixed output, projection or registration.
  assert.deepEqual(current.info.profiles,['2e0e0ec9',mode==='combined'?'2c8e4080':'75a1f609','09e9d67c']);
  assert.deepEqual(current.info,previous.info);
  assert(current.data.main.equals(previous.data.main));
  const {switches,mix,sources}=current.plan;
  assert.equal(switches.filter(k=>k===0xc1bdcf61).length,1);
  assert(switches.includes(0xe181fe9b));
  assert.deepEqual(mix,[0xcd04e3e6,0xd597f29d]);
  assert.deepEqual(sources.map(r=>r.format[1]),[0x31491b42,0x31491b42,0x81cd25a3,0x81cd25a3]);
  assert(sources.every(s=>Math.abs(s.pose[0])>.6&&Math.abs(s.pose[2]-.14)<.001));
  const m=inspect('main',current.data.main),list=m.list(m.byTag[lights.REG],48,false,'0000004a');
  list.writeUInt32LE(0xe181fe9b,switches.indexOf(0xc1bdcf61)*4);
  assert.throws(()=>inspectDefinitions(current.data,base.id),/wrong light action list/);
});
test('disabled, duplicated, unmarked and unbound centre stops fail closed',()=>{
  const {lamps,bones}=setup('combined');
  const plan=overrides=>lights.plan({...lamps,...overrides});
  assert.throws(()=>plan({sharedBrake:false}),/invalid centre stop/);
  assert.throws(()=>plan({points:tails}),/invalid centre stop/);
  assert.throws(()=>plan({points:{...lamps.points,...stops}}),/invalid shared brake/);
  assert.throws(()=>plan({parents:{[centre]:null}}),/invalid centre stop/);
  assert.throws(()=>plan({centreStop:undefined}));
  assert.throws(()=>plan({points:{...tails,brakelight_m:[[0,-1.8,.6]]}}));
  assert.throws(()=>lights.plan(lamps,null,bones.slice(0,-1)),/missing lamp action target/);
  for(const change of [{parent:0},{lampControl:false}]){
    const broken=bones.map(b=>b.name===centre?{...b,...change}:b);
    assert.throws(()=>lights.plan(lamps,null,broken),/invalid centre stop joint/);
  }
});
test('brake-only output stays dynamic and earlier tail-only definitions still read back',()=>{
  const {lamps}=setup('separate');
  const brakes=read({...base,lamps:{...lamps,points:{...stops,[centre]:lamps.points[centre]}}});
  assert.deepEqual(brakes.info.profiles,['75a1f609']);
  assert.equal(brakes.info.sources,0);
  assert.deepEqual(brakes.plan.mix,[]);
  assert(!brakes.plan.switches.includes(0xe181fe9b));
  const old=read({...base,lamps:{points:tails}});
  assert.deepEqual(old.info.profiles,['2e0e0ec9','09e9d67c']);
  assert.deepEqual(old.plan.sources.map(s=>s.pose.slice(0,3)),
    [...Object.values(tails),...Object.values(tails)].map(([p])=>p.map(Math.fround)));
});
const study=process.env.VW_LIGHT_RESEARCH;
test('measured action tables route m1 solely through braking in both exported modes',{skip:!study},()=>{
  const data=JSON.parse(fs.readFileSync(path.join(study,'controls-native.json'),'utf8'));
  for(const mode of modes){
    const {plan,info}=read(setup(mode));
    const actions=info.profiles.flatMap(k=>data.profiles[k]);
    const direct=action=>plan.switches.map(hex).filter(k=>
      data.switches[k].channels.some(c=>c.action===action));
    const mixes=plan.mix.map(k=>data.mix[hex(k)]);
    const stop=actions.filter(r=>r.joint===centre);
    assert.equal(stop.length,1);
    assert.equal(stop[0].action,'d6d0ca57');
    assert.equal(stop[0].type,'3941af2b67973bd3');
    assert.equal(stop[0].preset,'179ee099');
    assert.deepEqual(direct(stop[0].action),['c1bdcf61']);
    assert(mixes.every(m=>m.out!==stop[0].action&&!m.terms.includes(stop[0].action)));
    for(const s of ['l','r']){
      const tail='taillight_'+s,brake=mode==='combined'?tail:'brakelight_'+s;
      const running=actions.find(r=>r.joint===tail&&r.type==='4a467c56b1cfc52b');
      const braking=actions.find(r=>r.joint===brake&&r.type===stop[0].type);
      assert(direct(running.action).includes('e181fe9b'));
      assert(!direct(running.action).includes('c1bdcf61'));
      assert.deepEqual(direct(braking.action),['c1bdcf61']);
      assert(mixes.some(m=>m.terms.includes(running.action)&&m.terms.includes(braking.action)&&
        actions.some(r=>r.joint===tail&&r.action===m.out&&r.type==='bcff8442b5719b70')));
    }
  }
});
