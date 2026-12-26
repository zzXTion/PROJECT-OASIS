'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const V=globalThis.VW={native3engine:{maxOutlets:4},ui:{esc:s=>s},compiler:{},i18n:{locale:'zh'}};
require('../src/compiler/40-lamp-index.js');
require('../src/ui/10-adaptive-lights.js');
require('../src/ui/10-fittings.js');
require('../src/ui/10-lamp-match.js');
const {lampMatch:ui,adaptiveLights}=V.ui;
const [first,second]=Object.keys(V.compiler.lampIndex.cars);
const settings={mode:'auto',choices:{drlight_lf:first,taillight_r:'off'}};
test('only supported function IDs and stock IDs are accepted from projects',()=>{
  for(const lampMatch of [undefined,{},settings,{mode:'off'},{choices:{headlight_hi_l:second}},{layers:'off'},{...settings,layers:'off'},{layers:'auto'},
      {choices:{indicator_lf:'off',indicator_rr:first,brakelight_r:second,reversinglight_l:second}}])
    adaptiveLights.validate({lampMatch});
  for(const lampMatch of [null,[],{mode:'unknown'},{foo:1},{choices:[]},{choices:null},{layers:1},{layers:null},{layers:'unknown'},
      {choices:{headlight_l:'constructor'}},{choices:{headlight_l:12}},
      {choices:{'drlight_l':'off'}},{choices:{indicator_lm:first}},{choices:{headlight_l:'ghost'}},
      {choices:JSON.parse('{"__proto__":"off"}')}])
    assert.throws(()=>adaptiveLights.validate({lampMatch}));
});
test('fittings persists only author settings, preserving explicit legacy modes and manual pins',()=>{
  const original=adaptiveLights.install;
  adaptiveLights.install=()=>({hide(){}});
  try{
    const root={querySelector:()=>({addEventListener(){},setAttribute(){}}),addEventListener(){}};
    const editor=V.ui.fittings(root,{});
    assert.equal(editor.read().rearLampMode,'auto');
    const originalRecipe=editor.read();
    for(const rearLampMode of ['auto','combined','separate']){
      const data={...originalRecipe,rearLampMode,lampMatch:rearLampMode==='auto'?{...settings,layers:'off'}:settings,lampSources:{drlight_lf:[]}};
      editor.check(data);editor.restore(data);
      assert.deepEqual(editor.read(),data);
      editor.read().lampMatch.choices.drlight_lf='off';
      assert.deepEqual(editor.read(),data);
    }
    editor.restore({rearLampMode:'combined'});
    assert.equal(editor.read().lampMatch,undefined);
    assert.equal(editor.read().rearLampMode,'combined');
    assert.throws(()=>editor.check({rearLampMode:'broken'}));
  }finally{adaptiveLights.install=original}
});
test('candidate drafts and per-light resets never modify other overrides',()=>{
  const initial=structuredClone(settings),draft=ui.choice(initial,'drlight_lf',second);
  assert.deepEqual(initial,settings);
  assert.equal(draft.choices.drlight_lf,second);
  assert.deepEqual(ui.choice(draft,'drlight_lf',null),{mode:'auto',choices:{taillight_r:'off'}});
  const last=ui.choice({mode:'off',choices:{indicator_rf:first}},'indicator_rf',null);
  assert.deepEqual(last,{mode:'off'});
  assert.deepEqual(ui.choice(undefined,'headlight_l','off'),{mode:'auto',choices:{headlight_l:'off'}});
  const classic=ui.layerMode(settings,'off');
  assert.deepEqual(classic,{...settings,layers:'off'});
  assert.deepEqual(ui.choice(classic,'taillight_r',null),{mode:'auto',layers:'off',choices:{drlight_lf:first}});
  assert.deepEqual(ui.layerMode(classic,'auto'),settings);
  assert.notEqual(classic,settings);
});
test('per-triangle assignments preserve shared vertices, unassigned faces and the original index buffer',()=>{
  const vm=require('node:vm'),fs=require('node:fs');
  const source=fs.readFileSync(require.resolve('../src/ui/10-lamp-bench.js'),'utf8');
  const VW={ui:{}};
  vm.runInNewContext(source.replace('V.ui.lampBench=options=>{','V.splitCells=splitCells;V.ui.lampBench=options=>{'),{VW,THREE:{}});
  const cells=[{},{}],indices=Uint16Array.from([0,1,2,1,3,4,2,1,5,7,8,9,4,2,0]),before=Array.from(indices);
  const split=VW.splitCells({cellIds:[1,0,1,-1,50],indices},cells);
  assert.deepEqual(Array.from(indices),before);
  const parts=Object.fromEntries(split.parts.map(({id,offset,count})=>[id,Array.from(split.indices.slice(offset,offset+count))]));
  assert.deepEqual(parts,{1:[0,1,2,2,1,5],0:[1,3,4],'-1':[7,8,9,4,2,0]});
  assert.deepEqual(Array.from(VW.splitCells({positions:new Float32Array(18),cellIds:[0,1]},cells).indices),[0,1,2,3,4,5]);
  for(const cellIds of [undefined,[],[0],[-1,-1,-1,-1,-1]])assert.equal(VW.splitCells({indices,cellIds},cells),undefined);
});
test('cover preview retains resolved tint and opacity and rejects incomplete lens data',()=>{
  const source=require('node:fs').readFileSync(require.resolve('../src/ui/10-lamp-bench.js'),'utf8');
  const VW={ui:{}};
  require('node:vm').runInNewContext(source.replace('V.ui.lampBench=options=>{','V.coverTint=coverTint;V.ui.lampBench=options=>{'),{VW,THREE:{}});
  for(const alpha of [.05,.42,.72]){
    const q={color:'#27aB5C',alpha,glazing:0};
    assert.deepEqual({...VW.coverTint(q)},{color:q.color,opacity:alpha});
  }
  for(const q of [undefined,{color:'unknown',alpha:.2},{color:'#FFFFFF',alpha:NaN}])
    assert.deepEqual({...VW.coverTint(q)},{color:0xb6c8d8,opacity:.22});
});
for(const locale of ['zh','en'])test(locale+' optics-only matching shows its native source without claiming cells or unsupported lens data',()=>{
  V.i18n.locale=locale;
  const layers={mode:'optics',effects:['preset'],cells:[]};
  const g={state:'partial',car:first,score:80,layers};
  const html=ui.layerReport(layers,{},g);
  assert.equal(ui.applied(g),true);
  assert.ok(html.includes(first));
  assert.match(html,locale==='en'?/Native light group/:/原生光源组/);
  assert.doesNotMatch(html,/ol-allocation|80%/);
  const conflict={mode:'shell',shell:{car:second,source:'headlight_l',score:82},cells:[],effects:[]};
  assert.match(ui.layerReport(conflict,{},g),locale==='en'?/Candidate unused/:/候选未套用/);
  assert.equal(ui.applied({state:'fallback',layers:conflict}),false);
  assert.doesNotMatch(ui.layerReport({...conflict,effects:['glazing']},{},g),/Candidate unused|候选未套用/);
});
test('normalised silhouettes keep the bottom left and top right orientations',()=>{
  assert.equal(ui.outline([1,0,0,0,0,0,0,2048]),'M0 7h1v1h-1zM11 0h1v1h-1z');
  assert.equal(ui.outline(), '');
  assert.equal(ui.outline([0,0,0,0,0,0,0,0]),'');
});
for(const locale of ['zh','en'])test(locale+' match panel keeps preview separate from applying, disabling and restoring',()=>{
  V.i18n.locale=locale;
  const mask=[1,3,7,15,31,0,0,0],g={state:'partial',reason:'fit',effects:['density','layout'],
    mask,car:first,score:82,candidates:[{car:first,score:82,mask},{car:second,score:67,mask}]};
  const match={count:147,version:1,groups:{drlight_lf:g,taillight_r:{state:'review',reason:'review',candidates:[]}}};
  const model={},manual={},nodes={},handlers={};
  const $=name=>nodes[name]??={setAttribute(k,v){this[k]=v},replaceChildren(...options){this.options=options;this.value=options[0]?.value}};
  const a={$,lights:{drlight_lf:'DRL',taillight_r:'Tail'},key:()=>'drlight_lf',heads:()=>({lamps:{match}}),state:()=>({manual,model})};
  const bind=(field,fn)=>handlers[field]=fn;
  let draft,focus;
  const panel=ui.install(a,{update:next=>{Object.assign(manual,next);panel.paint()},watch:bind,bind,preview:(c,f)=>{draft=c;focus=f}});
  const old=globalThis.Option;
  globalThis.Option=class{constructor(label,value){this.label=label;this.value=value}};
  try{
    panel.paint();
    assert.match($('matchCount').textContent,/147/);
    assert.equal($('matchCandidate').options.length,2);
    assert.equal($('matchShapes').hidden,false);
    assert.match($('matchResult').textContent,/82%/);
    assert.match($('matchStatus').textContent,/1.+1/);
    assert.equal($('matchLayers').value,'auto');
    const layered={mode:'individual',shell:{car:first,source:'drlight_lf',score:93},
      cells:[{car:second,source:'drlight_lf',donorIndex:2,score:89,share:.7,gain:1.4,halo:.51},
        {car:null,share:.3,gain:.6,halo:.25}],effects:['glazing','cells','power','halo','preset']};
    Object.assign(g,{state:'review',reason:'review',layers:layered});panel.paint();
    assert.equal($('matchLayerReport').hidden,false);
    assert.equal($('matchTest').hidden,false);
    const details=$('matchLayerReport').innerHTML;
    for(const s of [first,second,'93%','89%','DRL #3','70%','1.40×','51%','25%'])assert(details.includes(s),s);
    assert.match($('matchResult').textContent,locale==='en'?/Layered/:/分层/);
    assert.match(details,locale==='en'?/Unchanged/:/沿用当前方案/);
    if(locale==='en')assert.doesNotMatch(details,/\p{Script=Han}/u);
    handlers.matchTest();
    assert.equal(draft,null);assert.equal(focus,'drlight_lf');assert.equal(manual.lampMatch,undefined);
    delete g.layers;Object.assign(g,{state:'partial',reason:'fit'});panel.paint();
    assert.equal($('matchLayerReport').hidden,true);
    assert.equal($('matchLayerReport').innerHTML,'');
    if(locale==='en')assert.doesNotMatch($('matchReason').textContent,/\p{Script=Han}/u);
    $('matchCandidate').value=second;handlers.matchCandidate();handlers.matchPreview();
    assert.equal(draft.settings.choices.drlight_lf,second);
    assert.equal(manual.lampMatch,undefined);
    handlers.matchApply();
    assert.equal(manual.lampMatch.choices.drlight_lf,second);
    handlers.matchLayers('off');
    assert.match($('matchNote').textContent,locale==='en'?/whole-group matching/:/整组匹配/);
    handlers.matchPreview();assert.equal(draft.settings.layers,'off');
    handlers.matchMode('off');
    assert.equal($('matchDetails').hidden,true);
    handlers.matchMode('auto');
    assert.equal($('matchLayers').value,'off');
    handlers.matchLayers('auto');assert.equal(manual.lampMatch.layers,undefined);
    assert.equal(manual.lampMatch.choices.drlight_lf,second);
    handlers.matchSkip();
    assert.equal(manual.lampMatch.choices.drlight_lf,'off');
    assert.equal($('matchPicker').hidden,true);
    handlers.matchReset();
    assert.equal(manual.lampMatch.choices,undefined);
    g.state='manual';g.reason='manual';panel.paint();
    assert.equal($('matchPicker').hidden,true);
    assert.match($('matchResult').textContent,locale==='en'?/Manual/:/手动/);
  }finally{if(old===undefined)delete globalThis.Option;else globalThis.Option=old}
});
