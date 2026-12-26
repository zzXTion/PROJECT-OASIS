'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const V=require('../native3/workshop.cjs'),A=require('../native3/assemble.cjs');
const lens=require('../native3/lens-shader.cjs'),G=require('../native3/lamp-glazing.cjs');
const db=require('../native3/lamp-glazing.json'),cells=require('../native3/lamp-cells.json');
const {Arena}=require('../native3/arena.cjs'),D=require('../native3/drawing.cjs');
const rules=require('../native3/effects-common.cjs').applyCommon(require('../native3/effects.json'));
const bounds=[-1,-2,-1,1,2,1];
const sources=Object.entries(cells.cars).flatMap(([car,{groups}])=>Object.entries(groups)
  .filter(([,g])=>g.lens).map(([source,g])=>({car,source,index:g.lens.index})));
const examples=new Map();
for(const s of sources)if(G.available(s.car,s.index))examples.set(db.cars[s.car][s.index],s);
const first=examples.get(0),second=examples.get(1);
const layer=(s,ids,score=96)=>({effects:[],shell:{...s,coverIds:ids,score}});
function scene(inputs){
  const groups={},parts=[],sourceLenses=[];
  for(const [i,s] of inputs.entries()){
    const id='cover'+i,link='headlightcase_lf',alpha=.22;
    parts.push({id,link,sourceLens:true,bounds:[-.7,1.8,0,-.5,1.82,.2],color:'#74adff',alpha});
    sourceLenses.push({id,link,alpha});
    if(s)groups[i]={layers:layer(s,[id])};
  }
  const lamps={sourceLenses,match:{groups}};
  const configure=overrides=>lens.configure(lamps,parts,bounds,overrides);
  configure();
  return {lamps,groups,parts,configure};
}
function packet(lamps){
  const a=new Arena(1024*1024);
  D.begin(a,{id:'test_glazing',level:'hi',bounds,lamps},rules);
  const buffer=a.pack(),gpu=16+(new DataView(buffer).getUint32(8,true)&~15);
  return {buffer,gpu};
}
function material(buffer,slot){
  const b=Buffer.from(buffer,16),ref=p=>b.readUInt32LE(p)-0x50000000;
  const sh=ref(ref(ref(ref(24)+16)+16)+8*slot),data=ref(sh+8),tex=ref(sh+16);
  const binding=i=>ref(ref(tex+8*i)+48);
  const words=rules.trim.uniforms.map((_,i)=>b.readUInt32LE(data+8+4*i));
  const slots=rules.trim.slots.map((_,i)=>{
    if(!b.readUInt32LE(tex+8*i))return null;
    const tag=binding(i);
    return [b.readBigUInt64LE(tag+8).toString(16).padStart(16,'0'),b.readUInt32LE(ref(tag)-5+8)];
  });
  return {b,data,binding,words,slots};
}

test('catalogue slots belong to measured hi covers and every alternative binding set is shared',()=>{
  assert.deepEqual(Object.keys(db.cars),Object.keys(cells.cars));
  const families=db.bindings.map(()=>new Set());
  for(const [car,indices] of Object.entries(db.cars)){
    assert(Object.keys(indices).length,car);
    for(const [slot,profile] of Object.entries(indices)){
      assert(sources.some(s=>s.car===car&&s.index===Number(slot)));
      families[db.profiles[profile].sampler].add(car);
    }
  }
  assert(families.every(cars=>cars.size>1));
  assert.equal(examples.size,db.profiles.length);
  for(const key of ['__proto__','constructor','unknown',null])assert.equal(G.available(key,first.index),false);
  for(const key of [String(first.index),-1,NaN,Infinity,null,{}])assert.equal(G.available(first.car,key),false);
});

test('all profiles round-trip without a report, preserving GLB tint, clear trim and shared slots',()=>{
  const page={VW:{model:V.model},TextEncoder,TextDecoder,atob,btoa};
  require('node:vm').runInNewContext(require('../native3/browser.cjs').bundle('./lens-shader.cjs'),page,
    {contextCodeGeneration:{strings:false,wasm:false}});
  const web=page.VW.native3engine;
  const samples=[...examples.values()],{lamps,configure}=scene([...samples,samples[0],null]);
  configure();
  assert.equal(lens.atlasStart(lamps),5+samples.length+1);
  const {buffer,gpu}=packet(lamps),covers=lamps.sourceLenses;
  assert.equal(covers[0].shader,covers.at(-2).shader);
  assert.equal(covers.at(-1).glazing,undefined);
  assert.deepEqual(material(buffer,3).words,rules.trim.uniforms);
  for(const [i,s] of samples.entries()){
    const {shader,glazing}=covers[i];
    assert.equal(glazing,db.cars[s.car][s.index]);
    assert.deepEqual(lamps.match.groups[i].layers.effects,['glazing']);
    const tone=lens.read(buffer,gpu,shader);
    assert.deepEqual(tone,{color:'#74adff',opacity:Math.fround(.22)});
    assert.deepEqual({...web.read(buffer,gpu,shader)},tone);
    const {words,slots}=material(buffer,shader);
    assert.deepEqual(words.slice(12,16),material(buffer,covers.at(-1).shader).words.slice(12,16));
    assert.deepEqual(slots,G.rule(glazing).slots);
    assert.notDeepEqual(words,G.rule(glazing).uniforms);
  }
  lens.verify(buffer,gpu,JSON.parse(JSON.stringify(lamps)));
  const changed=structuredClone(lamps);
  changed.sourceLenses[0].shader=changed.sourceLenses[1].shader;
  assert.throws(()=>lens.shades(changed));
});

test('manual tint, manual cover assignments, disabled groups and uncertain matches retain ordinary trim',()=>{
  const rejected=sources.find(s=>!G.available(s.car,s.index));
  assert(rejected);
  const {lamps,parts,groups,configure}=scene([first,second,rejected,first,first]);
  const firstLayer=groups[0].layers;
  firstLayer.effects.unshift('layout');
  const manual={color:'#af1100',opacity:.47};
  configure({front:manual});
  assert.deepEqual(lens.shades(lamps),[manual]);
  assert.deepEqual(firstLayer.effects,['layout']);
  lamps.coverReport={mode:'assist',overrides:{cover1:'cover'}};
  parts[3].edit={color:'#ffffff'};
  groups[4].state='manual';
  configure();
  delete parts[3].edit;
  configure();
  assert.deepEqual(lamps.sourceLenses.map(r=>r.glazing),[0,undefined,undefined,undefined,undefined]);
  groups.extra={layers:layer(second,['cover0'],firstLayer.shell.score)};
  configure();
  assert.equal(lens.shades(lamps).length,1);
  assert.deepEqual(firstLayer.effects,['layout']);
  groups.extra.layers.shell.score++;
  configure();
  assert.equal(lamps.sourceLenses[0].glazing,1);
  assert.deepEqual(groups.extra.layers.effects,['glazing']);
  groups.extra.layers.shell.coverIds=['absent'];
  configure();
  assert.deepEqual(groups.extra.layers.effects,[]);
  assert.deepEqual(firstLayer.effects,['layout','glazing']);
  lamps.coverReport.mode='off';
  configure();
  assert.deepEqual(lens.shades(lamps),[{color:'#74adff',opacity:.22}]);
});

test('readback rejects changed constants, texture references and mismatched donor reports',()=>{
  const {lamps,groups}=scene([first]),{buffer,gpu}=packet(lamps);
  const slot=lamps.sourceLenses[0].shader,{b,data,binding}=material(buffer,slot);
  const changed=G.rule(0).uniforms.findIndex((v,i)=>v!==rules.trim.uniforms[i]);
  assert(changed>=0);
  for(const at of [data+8+4*changed,binding(0)+8]){
    b[at]^=1;
    assert.throws(()=>lens.verify(buffer,gpu,lamps));
    assert.throws(()=>lens.read(buffer,gpu,slot));
    b[at]^=1;
  }
  groups[0].layers.effects=[];
  assert.throws(()=>lens.verify(buffer,gpu,lamps),/glazing report/);
  groups[0].layers=layer(second,['cover0']);
  assert.throws(()=>lens.verify(buffer,gpu,lamps),/glazing profile/);
});

async function checkExport(built,controlFiles=built.files){
  const s=JSON.parse(Buffer.from(built.files['report.json']));
  const covers=s.lamps.sourceLenses;
  const fitted=covers.filter(c=>c.glazing!==undefined);
  assert(fitted.length,'fixture must have at least one transferable cover');
  for(const cover of fitted){
    const applied=Object.values(s.lamps.match.groups).find(g=>g.layers?.effects.includes('glazing')&&
      g.layers.shell.coverIds.includes(cover.id));
    const donor=applied.layers.shell;
    assert.equal(cells.cars[donor.car].groups[donor.source].lens.index,donor.index);
    assert.equal(cover.glazing,db.cars[donor.car][donor.index]);
  }
  require('../native3/lamps.cjs').verifySettings(s.lamps,JSON.parse(Buffer.from(built.files['settings.json'])));
  const {oasisReplace}=require('../native3/oasis-replace.cjs');
  const replacement=await oasisReplace({files:built.files,summary:s,target:'shifter'});
  const stock=globalThis.fflate.unzipSync(replacement.bytes);
  for(const suffix of ['','_mid','_hi']){
    const path='models/'+s.id+suffix+'.zft';
    const control=V.native.fragment.layout(Uint8Array.from(controlFiles[path]).buffer);
    for(const bytes of [built.files[path],stock['mods/stream/shifter/shifter'+suffix+'.zft']]){
      const buffer=Uint8Array.from(bytes).buffer,{gpu,levels}=V.native.fragment.layout(buffer);
      assert(Buffer.from(buffer,gpu.byteOffset).equals(Buffer.from(control.buffer,control.gpu.byteOffset)));
      assert.equal(levels.length,suffix==='_mid'?2:1);
      lens.verify(buffer,gpu.byteOffset,s.lamps);
      for(const {shader,color,alpha,link} of covers){
        for(const draws of levels)assert(draws.some(d=>d.shader===shader&&d.effect===0x389206d1&&
          s.bones[gpu.getUint16(d.vb.fields[8].offset,true)].name===link));
        assert.deepEqual(lens.read(buffer,gpu.byteOffset,shader),{color,opacity:Math.fround(alpha)});
      }
    }
  }
  return {covers:covers.length,fitted:fitted.length};
}
test('standalone and retargeted GLB keep geometry, UVs and lamp controls on all four render layers',async()=>{
  const input={bytes:require('./lamp-fixture.cjs')().buffer};
  const spec={id:'test_glazing',front:'+Z',lampStyle:'surface',appearance:'source',lampCovers:{mode:'assist'}};
  const built=await A.build(input,spec),[cover]=built.summary.lamps.sourceLenses;
  const tone={color:cover.color,opacity:cover.alpha};
  const manual=await A.build(input,{...spec,lensTint:{front:tone}});
  assert.equal(manual.summary.lamps.sourceLenses[0].glazing,undefined);
  assert.deepEqual(manual.summary.lamps.points,built.summary.lamps.points);
  await checkExport(built,manual.files);
});

test('optional grouped GLB exports the fitted source covers in every tier',
  {skip:!process.env.VW_CLUSTER_GLB},async t=>{
    const input=require('../native3/vehicle.cjs').readInput(process.env.VW_CLUSTER_GLB);
    const spec={id:'test_glazing_glb',front:'+Z',cabin:'coupe'};
    const {bindings,reverseFaces,grouping}=V.model.groupModel(V.model.parse(input.bytes),spec);
    const built=await A.build(input,{...spec,bindings,reverseFaces,grouping,appearance:'source',
      paintMode:'native',tires:'native',lampStyle:'surface',rearLampMode:'auto',lampSampling:'auto',
      lampSeparation:'auto',drlSurface:'switched',lampCovers:{mode:'assist'},lampTubes:'auto'});
    const counts=await checkExport(built);
    t.diagnostic(JSON.stringify({...counts,donors:Object.values(built.summary.lamps.match.groups)
      .filter(g=>g.layers?.effects.includes('glazing')).map(g=>g.layers.shell)}));
  });

test('all compatible slots match actual stock constants and sampler tokens except GLB tint',
  {skip:!process.env.VW_GAME},()=>{
    const {levelsFile,readTier}=require('../tools/build-lamp-library.cjs');
    const file=levelsFile(process.env.VW_GAME);
    try{
      for(const [car,indices] of Object.entries(db.cars)){
        const stock=readTier(file,car,2);
        for(const [slot,profile] of Object.entries(indices)){
          const {words,slots}=material(stock,Number(slot));
          assert.deepEqual(G.rule(profile).slots,slots,car+' '+slot);
          assert.deepEqual(G.rule(profile).uniforms,words,car+' '+slot);
          assert.deepEqual(words.slice(12,16),rules.trim.uniforms.slice(12,16));
        }
      }
    }finally{file.close()}
  });
