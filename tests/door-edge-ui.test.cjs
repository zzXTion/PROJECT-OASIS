'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const V=require('../native3/workshop.cjs'),fflate=require('../vendor/fflate-0.8.2.js');
const read=path=>fs.readFileSync(require.resolve(path),'utf8');
const fixture=vm.runInNewContext(read('./generic-doors.cjs')+'\nfixture;',{
  require:id=>id==='node:test'?()=>{}:require(id)
});

// Exercise the real controls, source GLB, detector, grouping and .oasis I/O.
// Replace the DOM, GPU and final native writer with in-memory observers.
async function editor({lining='attached',locale='zh-CN',project,bytes=fixture({lining}).bytes}={}){
  const controls=new Map(),builds=[],calls=[],downloads=[],messages=[];
  function el(id){
    if(!controls.has(id))controls.set(id,{value:'',dataset:{},classList:{toggle(){}},parentElement:{},lastChild:{},
      selectedOptions:[{text:'source'}],options:[],setAttribute(){},contains(){return false},add(){}});
    return controls.get(id);
  }
  const host={dataset:{},querySelector:k=>el(k.slice(4))},root={querySelector:()=>host};
  const document={querySelector:k=>k==='#start-main'?root:null};
  for(const [k,v] of Object.entries({view:'source',front:'+Z',scale:'1',side:'left',cabin:'sedan',id:'test_doors',appearance:'source'}))
    el(k).value=v;
  const scene={load(){},assist(){},sync(){},dispose(){},focusParts(){},pose(){return true},doorEdges(plans,index,original,style){
    calls.push({plans,index,original,...style});
  }};
  let studio;
  const VW={icons:{},model:V.model,creation:V.creation,io:V.io,i18n:{locale,text:s=>s},
    viewer:{create:()=>scene},native3engine:{powertrain:{electricSounds:[]},async build(input,settings){
      builds.push(settings);
      return {files:{},summary:{id:settings.id,warnings:[],definitions:{},wheelDirections:{},repairedWheels:[],
        wheelbase:2.6,bones:[],wheelCovers:[],layers:{base:{surfaces:[],physics:{slots:1}}}}};
    }}};
  VW.native3engine.coordinates=()=>({convert:v=>v,local:v=>v});
  VW.native3engine.inspectDoors=()=>({rightDoor:{ids:['panel'],a:[1,0,0],b:[1,1,0],
    axis:[0,1,0],pivot:[1,0,0],type:'side',source:'auto',radians:Math.PI*.4}});
  const context=vm.createContext({VW,document,TextEncoder,TextDecoder,File,Uint8Array,ArrayBuffer,fflate,Option:class{},setTimeout,console});
  vm.runInContext(read('../src/ui/01-dom.js'),context);
  VW.ui.download=f=>downloads.push(f);VW.ui.toast=s=>messages.push(s);
  for(const id of ['10-door-edge-control','10-door-editor','10-independent','11-oasis-home'])
    vm.runInContext(read('../src/ui/'+id+'.js'),context);
  VW.ui.oasisStudio=ctx=>{
    studio=ctx;
    return {go(){ctx.edgeControl.leave()},clearOutput(){},record(){},ready(){},busy(){},restored(){},dispose(){}};
  };
  const session={source:bytes,digest:await V.io.digest(bytes),file:{name:'fixture.glb'},model:V.model.parse(bytes),project};
  const dispose=VW.ui.independent(session);
  el('scale').value=String(el('scale').value);
  const group=()=>el('group-run').onclick(),submit=()=>el('form').onsubmit({preventDefault(){}});
  function checkbox(value){el('closeDoorEdges').checked=value;el('closeDoorEdges').onchange()}
  async function archive(){
    VW.ui.oasisProjects.save(session.file,bytes,studio.setup());
    const zip=downloads.at(-1);
    return VW.ui.oasisProjects.read(new File([zip.bytes],zip.name),async (f,p)=>({bytes:await f.arrayBuffer(),project:p}));
  }
  return {el,studio,calls,builds,messages,group,submit,checkbox,archive,dispose};
}

test('only verified openings offer a fill and previewing alone does not enable export',async()=>{
  const empty=await editor({lining:'gap'});
  await empty.group();
  assert(empty.el('door-edges').hidden);
  assert(!empty.studio.setup().closeDoorEdges);
  const {el,studio,group,calls,builds,checkbox,submit}=await editor();
  assert(el('door-edges').hidden);
  await group();
  assert.equal(el('door-edges').hidden,false);
  assert.equal(el('closeDoorEdges').checked,false);
  assert.match(el('edge-count').textContent,/处开口.*三角面/);
  assert.match(el('edge-location').innerHTML,/左前门.*后缘/);
  assert.equal(el('doorEdgeColor').value,'#000000');
  assert.equal(el('doorEdgeMaterial').value,'matte');
  el('edge-focus').onclick();
  const first=calls.at(-1);
  assert(first.plans.length>0);assert.equal(first.index,0);assert.equal(first.original,false);
  el('edge-compare').onclick();
  assert.equal(calls.at(-1).index,0);assert.equal(calls.at(-1).original,true);
  el('edge-location').value='1';el('edge-location').onchange();
  assert.equal(calls.at(-1).index,1);assert.equal(calls.at(-1).original,false);
  const count=calls.length;
  el('edge-location').onchange();
  assert.equal(calls.length,count,'a repeated selection must not reset the camera');
  assert(!studio.setup().closeDoorEdges);
  await submit();
  assert(!builds[0].closeDoorEdges);
  assert.equal(calls.at(-1).plans.length,0);
  checkbox(true);
  assert.equal(calls.at(-1).index,-1);
  await submit();
  assert.equal(builds[1].closeDoorEdges,true);
  assert.equal(builds[1].doorEdgeColor,'#000000');
  assert.equal(builds[1].doorEdgeMaterial,'matte');
  checkbox(false);
  assert(!studio.setup().closeDoorEdges);
});

test('isolated inspection names its own door and restores the current hinge preview',async()=>{
  const {el,group,studio}=await editor();
  await group();
  assert.match(el('door-edges').innerHTML,/<hr>/);
  el('doorSide').value='rightDoor';
  el('door-angle').value='33';
  el('doorSide').onchange();
  assert.equal(el('viewname').textContent,'右前门 · 33°');
  const before=JSON.stringify(studio.setup());
  el('edge-focus').onclick();
  assert.match(el('viewname').textContent,/^右前门 · .*补面$/);
  const rear=studio.edgeControl.summary().labels.findIndex(s=>s.includes('左后门'));
  assert(rear>=0);
  el('edge-location').value=String(rear);el('edge-location').onchange();
  assert.match(el('viewname').textContent,/^左后门 · .*补面$/);
  el('edge-compare').onclick();
  assert.match(el('viewname').textContent,/^左后门 · .*原样$/);
  el('edge-focus').onclick();
  assert.equal(el('viewname').textContent,'右前门 · 33°');
  assert.equal(el('doorSide').value,'rightDoor');
  assert.equal(JSON.stringify(studio.setup()),before);
});

test('right-hand labels, colour sampling, archive replay and build settings agree',async()=>{
  const {el,group,archive,checkbox,calls,studio}=await editor({locale:'en'});
  el('side').value='right';await group();
  assert.match(el('edge-location').innerHTML,/Front left.*trailing edge/);
  el('edge-focus').onclick();
  assert.equal(calls.at(-1).plans[0].link,'door_pside_f');
  const actual=studio.edgeControl.report({appearance:{doorEdges:{
    material:'satin',color:'#112233',panels:[{link:'door_dside_r',edge:'front',triangles:17}]
  }}});
  assert.match(actual.title,/1.*#112233.*Satin/);
  assert.equal(actual.labels.length,1);
  assert.match(actual.labels[0],/Rear right.*leading edge.*17 triangles/);
  assert.equal(el('edge-sample').hidden,false);
  el('edge-sample').onclick();assert.equal(el('doorEdgeColor').value,'#ffffff');
  el('doorEdgeColor').value='#13579b';el('doorEdgeColor').oninput();
  el('doorEdgeMaterial').value='metal';el('doorEdgeMaterial').onchange();
  assert.equal(calls.at(-1).doorEdgeColor,'#13579b');assert.equal(calls.at(-1).doorEdgeMaterial,'metal');
  assert(!studio.sourceState().settings.closeDoorEdges);
  checkbox(true);studio.edgeControl.leave();
  assert.equal(calls.at(-1).index,-1);assert(calls.at(-1).plans.length);
  const saved=await archive();
  assert.equal(saved.project.closeDoorEdges,true);
  const reopened=await editor(saved);
  assert.deepEqual(reopened.messages,[]);
  assert.equal(reopened.el('closeDoorEdges').checked,true);
  assert.equal(reopened.el('doorEdgeColor').value,'#13579b');
  assert.equal(reopened.el('doorEdgeMaterial').value,'metal');
  assert.equal(reopened.calls.at(-1).index,-1);
  await reopened.submit();
  for(const key of ['closeDoorEdges','doorEdgeColor','doorEdgeMaterial'])
    assert.equal(reopened.builds[0][key],saved.project[key]);
  const before=reopened.studio.setup();
  for(const invalid of [{closeDoorEdges:'yes'},{doorEdgeColor:'red'},{doorEdgeMaterial:'chrome'}])
    assert.throws(()=>reopened.studio.applyRecipe({...before,...invalid}),/补面设置无效/);
  assert.equal(reopened.studio.setup().doorEdgeColor,'#13579b');
  const old={...before};
  for(const key of ['closeDoorEdges','doorEdgeColor','doorEdgeMaterial'])delete old[key];
  reopened.studio.applyRecipe(old);
  assert.equal(reopened.el('closeDoorEdges').checked,false);
  assert.equal(reopened.el('doorEdgeColor').value,'#000000');
  assert.equal(reopened.el('doorEdgeMaterial').value,'matte');
});

test('no colour sample for mapped liners, removed panels disappear and saved options do not force them back',async()=>{
  const {el,studio,group,checkbox,calls}=await editor();
  await group();el('edge-focus').onclick();
  const {id,innerId}=calls.at(-1).plans[0],state=studio.get();
  const before=studio.edgeControl.summary().labels.length;
  const liner=state.model.parts.find(p=>p.id===innerId);
  liner.imageIndex=0;
  studio.edgeControl.scan(state.model,state);
  assert(el('edge-sample').hidden);
  checkbox(true);
  studio.selectPart(id);studio.changeRemoval(id,true);
  assert(studio.edgeControl.summary().labels.length<before);
  assert(!calls.at(-1).plans.some(p=>p.id===id));
  const recipe=studio.setup();
  assert.deepEqual([...recipe.oasisLook.removed],[id]);
  studio.applyRecipe(recipe);
  assert(!calls.at(-1).plans.some(p=>p.id===id));
  studio.changeRemoval(id,false);
  assert.equal(studio.edgeControl.summary().labels.length,before);
});

test('removing door bindings or undoing grouping discards stale plans and consent',async()=>{
  const {el,studio,group,checkbox,calls}=await editor();
  await group();checkbox(true);
  for(const {key} of studio.get().grouping.groups.filter(g=>g.key.startsWith('door_'))){
    el('group').value=key;el('group').onchange();
    el('group-link').value='chassis';el('group-link').onchange();
  }
  assert(el('door-edges').hidden);
  assert.equal(calls.at(-1).plans.length,0);
  assert(!studio.setup().closeDoorEdges);
  el('group-undo').onclick();await group();
  assert(!el('door-edges').hidden);assert(!el('closeDoorEdges').checked);
  checkbox(true);el('group-undo').onclick();
  assert(el('door-edges').hidden);assert(!studio.setup().closeDoorEdges);
});
