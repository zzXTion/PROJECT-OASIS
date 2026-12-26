'use strict';
// Read-only, after driving. Local files and mount evidence never establish
// the colour actually shown by the game. Pair this with same-camera frames.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const {hash}=require('../native3/definitions-probe.cjs');
const {groups}=require('../native3/cabin-lab.cjs');
const {check}=require('./check-cabin-install.cjs');
const idPattern=/^mat_([a-f0-9]{8})_([a-q])$/;
function report(run,models){
  assert(/^[0-9a-f]{8}$/.test(run)&&models.length,'No enabled test vehicles');
  const seenKeys=new Set(),seenGroups=new Set(),refs=new Map(),rows=[];
  function same(name,value){
    if(refs.has(name))assert.deepEqual(value,refs.get(name),'Batch mismatch for '+name);
    else refs.set(name,value);
  }
  for(const vehicle of models){
    const match=idPattern.exec(vehicle.id);
    assert.equal(match?.[1],run,'Foreign vehicle in experiment');
    const group=match[2].toUpperCase(),spec=groups.find(x=>x.group===group);
    assert(spec&&!seenGroups.has(group),'Duplicate or invalid group');
    seenGroups.add(group);
    const {models:tiers,palette,textures}=vehicle;
    assert(tiers.length===3&&tiers[0].model===vehicle.id+'_hi'&&
      tiers[1].model===vehicle.id+'_mid'&&tiers[2].model===vehicle.id,'Incomplete LOD evidence');
    assert.deepEqual(textures.map(t=>t.kind),['color','normal']);
    for(const t of textures){
      assert(!seenKeys.has(t.key),'Duplicate private texture key');
      seenKeys.add(t.key);
      assert(/^[0-9a-f]{64}$/.test(t.digest),'Missing image digest');
      if(t.kind==='normal')same('normal',t.digest);
      else {
        assert(/^[0-9a-f]{64}$/.test(t.rgbDigest),'Missing RGB digest');
        same(spec.chart?'chart RGB':'source RGB',t.rgbDigest);
        same(spec.transparentChart?'zero alpha chart':spec.chart?'reference chart':'source colour',t.digest);
      }
    }
    const family=spec.adaptive?'adaptive':'baseline';
    same(family+' palette',palette);
    same('selectors',palette.map(r=>r.slot));
    const found=new Map();
    for(const [i,tier] of tiers.entries()){
      assert(/^[0-9a-f]{64}$/.test(tier.geometryDigest),'Missing model digest');
      same('geometry #'+i,tier.geometryDigest);
      same('selectors #'+i,tier.profiles.map(p=>p.selector));
      if(spec.adaptive){
        same(family+' bindings #'+i,tier.profiles.map(({tint,...p})=>p));
        if(group!=='O')same('adaptive tints #'+i,tier.profiles.map(p=>p.tint));
      }
      for(const row of tier.profiles){
        if(found.has(row.selector))assert.deepEqual(row,found.get(row.selector),'Profile differs between tiers');
        else found.set(row.selector,row);
        if(!spec.adaptive)for(const key of ['white','baseControl','tint','auxY'])
          assert.deepEqual(row[key],spec[key],group+' / '+row.selector+' / '+key+' mismatch');
        if(group==='O')assert.deepEqual(row.tint,[1,1],'O must retain both tints');
      }
    }
    assert(tiers[0].profiles.length>0,'No actual cabin in high tier');
    assert.deepEqual([...found.keys()].sort((a,b)=>a-b),palette.map(p=>p.slot),'Missing surface record');
    const chart=tiers[0].chartSample;
    assert(chart?.samples>0&&chart.hits>=0&&chart.hits<=chart.samples,'No cabin samples');
    if(spec.chart){
      assert(chart.hits>0,'No chart swatches detected');
      assert.equal(spec.transparentChart?chart.alphaZero:chart.alphaFull,chart.hits,'Unexpected chart alpha');
    }
    rows.push({group,id:vehicle.id,loaded:vehicle.loadEvidence,logCurrent:vehicle.logCurrent,
      paletteRegistered:vehicle.paletteRegistered,palette,models:tiers,textures,
      chartExpected:spec.chart,chartAlpha:spec.chart?(spec.transparentChart?0:255):null,
      chartSampleFraction:+(chart.hits/chart.samples).toFixed(5)});
  }
  // Very small or monochrome UV islands can have only one reference colour.
  // Never infer intent based on counts alone. Preserve the raw evidence.
  const source=refs.get('source RGB'),chart=refs.get('chart RGB');
  if(refs.has('reference chart')&&refs.has('zero alpha chart'))
    assert.notEqual(refs.get('reference chart'),refs.get('zero alpha chart'),'Identical chart alpha');
  const differentImages=source&&chart?source!==chart:null;
  return {run,groups:rows,pairs:['AH','HO','AB','AC','AD','AJ','AL','AM','AN','EF','EG','EK','EI','EP','IQ']
    .filter(pair=>[...pair].every(g=>seenGroups.has(g))),differentImages,
    allLoaded:rows.every(r=>r.loaded),shadingVerified:false};
}
function inspect(runner,run){
  if(run!==undefined)assert(/^[0-9a-f]{8}$/.test(run),'Expected an eight-digit hex batch code');
  const dir=path.join(runner,'WorkshopVehicles/independent-v1');
  const body=fs.readFileSync(path.join(dir,'group.json'));
  const verify=()=>assert.equal(hash(body),fs.readFileSync(path.join(dir,'receipt'),'utf8').trim(),'Unverified or changed garage');
  verify();
  const batches=new Map();
  for(const {Id,Disabled} of JSON.parse(body).Cars){
    const m=idPattern.exec(Id);
    if(Disabled||!m||run&&m[1]!==run)continue;
    if(!batches.has(m[1]))batches.set(m[1],[]);
    batches.get(m[1]).push(Id);
  }
  if(run)assert(batches.has(run),'Batch is absent or disabled');
  const results=[...batches].map(([key,list])=>report(key,list.sort().map(id=>check(runner,id,{probe:true}))));
  verify();
  return results;
}
if(require.main===module){
  const {runner}=require(path.join(os.homedir(),'AppData/Local/VI-Vehicle-Workshop/workshop-profile-v1.json'));
  console.log(JSON.stringify(inspect(runner,process.argv[2]),null,2));
}
module.exports={inspect,report};
