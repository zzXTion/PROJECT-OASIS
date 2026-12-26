'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const M=require('../native3/lamp-match.cjs'),A=require('../native3/assemble.cjs');
const V=require('../native3/workshop.cjs'),L=require('../native3/lamps.cjs'),rear=require('../native3/lamp-rear.cjs');
const library=require('../native3/lamp-library.json'),actions=require('../native3/lamp-actions.json');
const fixture=require('./lamp-fixture.cjs');
const setup={id:'vi_match_test',front:'+Z',cabin:'coupe',lampStyle:'surface',rearLampMode:'auto',
  lampSampling:'auto',lampSeparation:'auto',lampTubes:'auto',drlSurface:'switched',drlDensity:100};
const raw=fixture({loopDay:true}).buffer;
const preview=A.inspectFixtures(V.model.parse(raw),setup);
const fit=extra=>preview.previewHeads({...setup,...extra}).lamps;
const disabled={lampMatch:{mode:'off'}};
function panel(center,w,h){
  const [x,y,z]=center;
  const positions=new Float32Array([x-w/2,y,z-h/2,x+w/2,y,z-h/2,x+w/2,y,z+h/2,x-w/2,y,z+h/2]);
  return {points:[center],positions,indices:new Uint32Array([0,1,2,0,2,3]),stations:[0,0,0,0]};
}
function scene(rows){
  const l={sources:{},surfaces:{},parents:{},recognition:{},points:{},fills:{},strips:{}};
  for(const [name,center,w,h] of rows){
    const f=panel(center,w,h);
    l.fills[name]=f;l.sources[name]='model';l.parents[name]='chassis';l.surfaces[name]=name;
    l.recognition[name]={reason:'dedicated'};l.points[name]=f.points;l.strips[name]={stations:1};
  }
  return l;
}
test('same-function retrieval covers every usable lateral emitter, excluding flagged groups and central lights',()=>{
  let n=0;
  for(const [id,{groups}] of Object.entries(library.cars))for(const [k,g] of Object.entries(groups)){
    if(!L.inputTypes.includes(k)||g.source!=='mesh'||!g.center[0])continue;
    const r=M.rank(k,g);
    if(g.caution){assert(!r.some(x=>x.car===id));continue}
    assert.equal(r[0]?.score,100,id+' '+k);
    assert(r.some(x=>x.car===id),id+' '+k);
    assert(r.length<=3&&r.every(c=>c.score>=60&&library.cars[c.car].groups[k].source==='mesh'));
    n++;
  }
  assert(n>1600);
});
test('nearly mirrored pairs prefer a common programme only inside the same confidence band',()=>{
  const a={state:'partial',score:80,car:'x',candidates:[{car:'x',score:80}]};
  const b={state:'partial',score:82,car:'y',candidates:[{car:'y',score:82},{car:'x',score:80}]};
  const groups={drlight_lf:a,drlight_rf:b},t={drlight_lf:{center:[-.7,1.9,0],size:[.2,0,.05]},drlight_rf:{center:[.7,1.9,0],size:[.2,0,.05]}};
  const pinned=structuredClone(groups);pinned.drlight_rf.state='selected';
  M.pairReferences(pinned,t);assert.equal(pinned.drlight_rf.car,'y');
  M.pairReferences(groups,t);assert.equal(b.car,'x');assert.equal(b.score,80);
});
test('automatic optically independent bulbs use fitted beam centres, real directions and a separate reversing channel',()=>{
  const l=scene([['headlight_l',[-.836,2.056,.267],.070,.046],['headlight_hi_l',[-.846,2.053,.382],.092,.071],
    ['reversinglight_l',[-.675,-2.592,.536],.225,.022]]);
  const plan=M.make(l,setup,L.inputTypes,[]);plan.sample();plan.finish();
  for(const k of Object.keys(l.fills)){
    const r=l.match.groups[k];
    assert.equal(r.state,'auto',k);assert(r.effects.length>0);assert(r.score>=90);
    if(k.startsWith('headlight')){
      assert.deepEqual(r.origin,L.originFor(l,k));assert(Math.abs(r.origin[1]-l.points[k][0][1])<1e-6);
      assert.equal(r.effects.includes('projection'),true);
    }else{
      assert(r.effects.includes('layout'));assert(l.fills[k].stations.every(i=>i>=0&&i<l.points[k].length));
    }
  }
  const ref=actions.cars[l.match.groups.headlight_l.car];
  assert.deepEqual(l.beamAim.l,ref.beamAim.l);
  M.verify(l,setup,L.inputTypes);
});
test('tail and brake require two distinct dedicated GLB surfaces per side and the automatic mode',()=>{
  const rows=[];
  for(const s of ['l','r']){
    const sign=s==='l'?-1:1;
    rows.push(['taillight_'+s,[sign*.493,-2.327,.085],.354,.043],['brakelight_'+s,[sign*.609,-1.68,-.033],.238,.075]);
  }
  const mode=(extra,shared=false)=>{
    const spec={...setup,...extra},l=scene(rows);
    if(shared)l.surfaces.brakelight_l=l.surfaces.taillight_l;
    const matcher=M.make(l,spec,L.inputTypes,[]);
    return matcher.rear(rear.plan(spec),spec).mode;
  };
  assert.equal(mode({}),'separate');
  assert.equal(mode({},true),'combined');
  assert.equal(mode({rearLampMode:'combined'}),'combined');
  assert.equal(mode({lampMatch:{choices:{brakelight_l:'off'}}}),'combined');
  assert.equal(mode(disabled),'combined');
});
test('marginal DRL candidates leave the original path intact until selected, including in the exported light plan',async()=>{
  const base=fit(disabled),auto=fit({}),k='drlight_lf',row=auto.match.groups[k];
  assert.equal(row.state,'review');assert(row.score>=60&&row.score<75);
  assert.deepEqual(auto.points[k],base.points[k]);assert.deepEqual(auto.ribbon[k],base.ribbon[k]);
  const spec={...setup,lampMatch:{choices:{[k]:row.car,taillight_r:'off'}}};
  const plan=fit(spec),trial=preview.testLights(spec).lamps;
  assert.deepEqual(plan.match,trial.match);assert.deepEqual(plan.points,trial.points);
  assert.equal(plan.match.groups[k].state,'selected');assert(plan.ribbon[k].matchedPath);
  assert.deepEqual(plan.points.taillight_r,base.points.taillight_r);
  const {files,summary}=await A.build({bytes:raw},spec);
  assert.deepEqual(summary.lamps.match,plan.match);assert.deepEqual(summary.lamps.points,plan.points);
  const saved=JSON.parse(Buffer.from(files['settings.json']));
  assert.deepEqual(saved.lampMatch,spec.lampMatch);
  L.verifySettings(JSON.parse(Buffer.from(files['report.json'])).lamps,saved);
  const changed=structuredClone(plan.match);
  changed.groups[k].car='invalid';
  assert.throws(()=>M.verify({...plan,match:changed},spec,L.inputTypes));
});
test('manual pins, disabled actions, explicit projection, path and point-matrix mode have priority',()=>{
  const pins=[[-.65,1.99,.14]],beam=[.71,1.98,.12];
  const opt={lamps:{headlight_l:pins,indicator_lr:[]},beamCenters:{r:beam},beamAim:{pitch:1,yaw:-2},lampPaths:{drlight_rf:[{reverse:true,seam:2}]}};
  const l=fit(opt);assert.deepEqual(l.points.indicator_lr,[]);
  assert.deepEqual(L.originFor(l,'headlight_r'),beam);assert.deepEqual(l.beamAim,opt.beamAim);
  for(const k of ['headlight_l','headlight_r','indicator_lr','drlight_rf'])assert.equal(l.match.groups[k].state,'manual',k);
  assert.equal(l.ribbon.drlight_rf.paths[0].seam,2);
  const dots=fit({lampStyle:'dots'});assert(Object.values(dots.match.groups).every(r=>r.state==='off'));
});
test('invalid and stale selections cannot force a misaligned donor, and an absent surface stays absent',()=>{
  for(const value of [null,[],{mode:'always'},{choices:{headlight_l:'not_a_car'}},{choices:{unknown:'off'}},{choices:{headlight_l:'__proto__'}},{other:1}])
    assert.throws(()=>M.validate(value,L.inputTypes));
  const k='drlight_lf',base=fit(disabled),candidate=fit({}).match.groups[k].candidates;
  const other=Object.keys(library.cars).find(id=>!candidate.some(q=>q.car===id));
  const stale=fit({lampMatch:{choices:{[k]:other}}});
  assert.equal(stale.match.groups[k].reason,'unavailable');assert.deepEqual(stale.points[k],base.points[k]);
  assert.equal(stale.match.groups.reversinglight_l.reason,'noSurface');
  assert.deepEqual(stale.points.reversinglight_l,[]);
  const huge=scene([['taillight_l',[-.7,-2,0],1.55,.75]]);
  const plan=M.make(huge,setup,L.inputTypes,[]);plan.sample();plan.finish();
  assert.equal(huge.match.groups.taillight_l.state,'fallback');
});
