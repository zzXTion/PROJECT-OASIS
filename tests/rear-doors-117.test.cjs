'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const V=require('../native3/workshop.cjs'),A=require('../native3/assemble.cjs'),M=V.model;
const fflate=require('../vendor/fflate-0.8.2.js');
const read=id=>fs.readFileSync(require.resolve(id),'utf8');
const fixture=vm.runInNewContext(read('./generic-doors.cjs')+'\nfixture;',{
  require:id=>id==='node:test'?()=>{}:require(id)
});
// Give the anonymous UV-seam fixture real wheels so the editor and the
// writer both run the complete vehicle fit. All outputs stay in memory.
function source(){
  const {doc,binary}=M._io.read(fixture({lining:'attached'}).bytes);
  doc.meshes[0].primitives[2].extras={vwRole:'玻璃'};
  const donor=M._io.read(require('../native3/split-fixture.cjs').fixture().bytes);
  const wheels=donor.doc.meshes[2].primitives[0];
  function copy(index){
    const attr=donor.doc.accessors[index],v=donor.doc.bufferViews[attr.bufferView];
    const bufferView=doc.bufferViews.push({...v,byteOffset:binary.byteLength+(v.byteOffset||0)})-1;
    return doc.accessors.push({...attr,bufferView})-1;
  }
  const primitive={attributes:{POSITION:copy(wheels.attributes.POSITION)},indices:copy(wheels.indices)};
  const mesh=doc.meshes.push({primitives:[primitive]})-1;
  doc.scenes[0].nodes.push(doc.nodes.push({mesh,name:'Wheels'})-1);
  doc.buffers[0].byteLength=binary.byteLength+donor.binary.byteLength;
  return M._io.write(doc,[binary,donor.binary]);
}
const bytes=source(),original=M.parse(bytes);
const names={leftDoor:'lf',rightDoor:'rf',leftRear:'lr',rightRear:'rr'};
test('physical door shortcuts honour manual bindings on either driving side',()=>{
  const VW={ui:{}};
  vm.runInNewContext(read('../src/ui/12-oasis-studio.js'),{VW});
  for(const right of [false,true])for(const [key,corner] of Object.entries(names)){
    const group='door_'+corner,link=M.groupLink(group,right);
    assert.equal(VW.ui.doorSelection(group,'',right,'suv'),key);
    assert.equal(VW.ui.doorSelection('door_lf',link,right,'sedan'),key);
    assert.equal(VW.ui.doorSelection(group,'chassis',right,'sedan'),undefined);
    assert.equal(VW.ui.doorSelection(group,link,right,'coupe'),corner.endsWith('r')?undefined:key);
  }
});
const near=(a,b)=>assert(Math.hypot(...a.map((x,i)=>x-b[i]))<.00001);
function group(cabin='sedan',rightHandDrive=false){
  const config={id:'rear_hinges_117',front:'+Z',scale:1,cabin,rightHandDrive};
  const {model,grouping,bindings,reverseFaces}=M.groupModel(original,config);
  return {model,spec:{...config,grouping,bindings,reverseFaces}};
}
for(const right of [false,true])test('door positions, cross-seam liners and angular travel agree with the four exported surfaces, RHD '+right,async()=>{
  const {model,spec}=group(right?'suv':'sedan',right);
  spec.closeDoorEdges=true;
  const initial=A.inspectDoors(model,spec);
  assert.deepEqual(Object.keys(initial),Object.keys(names));
  const choice=A.inspectDoors(model,spec,'leftRear');
  assert.equal(choice.leftRear.type,'butterfly');
  for(const key of ['leftDoor','rightDoor','rightRear'])assert.deepEqual(choice[key],initial[key]);
  const {a,b}=choice.leftRear;
  spec.hinges={leftRear:{a,b}};
  const preview=A.inspectDoors(model,spec),{summary,files}=await A.build({bytes},spec);
  const coords=A.coordinates(model.bounds,spec.front,1);
  const seen=new Set(),H=V.compiler.hinges.math;
  for(const [key,corner] of Object.entries(names)){
    const fit=preview[key],joint=M.groupLink('door_'+corner,right);
    const target=spec.grouping.groups.find(g=>g.key==='door_'+corner);
    assert.equal(fit.joint,joint);
    assert.deepEqual(fit.ids.slice().sort(),target.ids.slice().sort());
    for(const id of fit.ids){assert(!seen.has(id),'a mesh follows two doors');seen.add(id)}
    assert.equal(fit.source,key==='leftRear'?'manual':'auto');
    assert.equal(summary.doorFit[key].joint,joint);
    assert.equal(Math.round(fit.radians*180/Math.PI),corner[0]==='l'?-72:72);
    assert(fit.swing.outwardMm>0);
    assert(summary.appearance.doorEdges.panels.some(p=>p.link===joint));
    for(const [tier,suffix] of [['base',''],['mid','_mid'],['hi','_hi']]){
      const raw=files['models/'+spec.id+suffix+'.zft'];
      const {bones}=V.compiler.readRig(Uint8Array.from(raw).buffer);
      const {motion,doorSwing}=summary.layers[tier],leaf=motion[joint];
      assert(leaf.follows&&leaf.layers.every(l=>l.vertices>0));
      assert.equal(leaf.layers.length,tier==='mid'?2:1);
      assert.deepEqual(doorSwing[key],fit.swing);
      const world=bones[leaf.bone].world;
      near(coords.convert(fit.pivot),H.row(world,3));
      const zero=coords.convert([0,0,0]);
      near(coords.convert(fit.axis).map((x,i)=>x-zero[i]),H.row(world,2));
      assert(Math.abs(fit.radians-(leaf.limitsRad[0]||leaf.limitsRad[1]))<.00001);
    }
  }
});

test('coupe, empty rear slots, a window and a handle never advertise rear opening',()=>{
  const coupe=group('coupe');
  assert.deepEqual(Object.keys(A.inspectDoors(coupe.model,coupe.spec)),['leftDoor','rightDoor']);
  const {model,spec}=group();
  const before=A.inspectDoors(model,spec),link=before.leftRear.joint;
  for(const id of before.leftRear.ids){
    const p=model.parts.find(p=>p.id===id);
    spec.bindings[id]=[2,3].includes(p.primitiveIndex)?link:'chassis';
  }
  spec.hinges={leftRear:{a:before.leftRear.a,b:before.leftRear.b}};
  const partial=A.inspectDoors(model,spec);
  assert.equal(partial.leftRear,undefined);
  assert.deepEqual(partial.rightRear,before.rightRear);
  assert(!A.vehicle({bytes},spec).doorFit.leftRear);
  for(const id of before.rightRear.ids)spec.bindings[id]='chassis';
  assert.deepEqual(Object.keys(A.inspectDoors(model,spec)),['leftDoor','rightDoor']);
  const old=require('../native3/split-fixture.cjs').fixture();
  const two=M.splitParts(M.parse(old.bytes),old.splits);
  const noRear=A.inspectDoors(two,{...old.spec,cabin:'suv'});
  assert.deepEqual(Object.keys(noRear),['leftDoor','rightDoor']);
});

test('front preset, saved rear pins and handle remain independent',()=>{
  const {model,spec}=group('sedan',true),before=A.inspectDoors(model,spec);
  spec.doorMode='butterfly';
  const front=A.inspectDoors(model,spec);
  assert.equal(front.leftDoor.type,'butterfly');
  for(const k of ['leftRear','rightRear'])assert.deepEqual(front[k],before[k]);
  const {a,b}=before.rightRear;
  spec.hinges={rightRear:{a,b:[b[0]-.04,b[1]-.10,b[2]]}};
  spec.handles={dside_r:[.86,-.65,.1]};
  const edited=A.inspectDoors(model,spec),m=A.vehicle({bytes},spec);
  near(m.bones.find(x=>x.name==='handle_dside_r').position,spec.handles.dside_r);
  assert.equal(edited.rightRear.source,'manual');
  assert.deepEqual(edited.leftRear,before.leftRear);
  assert.deepEqual(edited.rightDoor,front.rightDoor);
  assert.throws(()=>A.inspectDoors(model,{...spec,hinges:{leftRear:{a,b}}}));
});

// Exercise the form, edge isolation, picking and .oasis I/O, with an
// in-memory viewer recording each set of IDs and each signed angle.
async function editor(project){
  const controls=new Map(),calls=[],downloads=[],messages=[],submissions=[];
  function el(id){
    if(!controls.has(id))controls.set(id,{value:'',dataset:{},classList:{toggle(){}},parentElement:{},lastChild:{},
      selectedOptions:[{text:'source'}],options:[],setAttribute(){},contains(){return false},add(){}});
    return controls.get(id);
  }
  for(const [k,v] of Object.entries({view:'source',front:'+Z',scale:'1',side:'right',cabin:'suv',id:'hinge_test',appearance:'source'}))
    el(k).value=v;
  el('doorSide').options=Object.keys(names).map(value=>({value}));
  el('scale').type='number';
  el('rightMount').value='game';
  const host={dataset:{},querySelector:k=>el(k.slice(4))},root={querySelector:()=>host};
  const document={querySelector:k=>k==='#start-main'?root:null};
  let ctx,selection,replay;
  const viewer={load(){},sync(){},dispose(){},focusParts(){},assist(options){selection=options},
    pose(ids,pivot,axis,radians){calls.push({ids,pivot,axis,radians});return !!ids.length},
    doorEdges(plans,index,original){calls.push({plans,index,original})}};
  const VW={icons:{},model:M,creation:V.creation,io:V.io,i18n:{locale:'zh-CN',text:t=>t},viewer:{create:()=>viewer},
    native3engine:{...A,powertrain:{electricSounds:[]},async build(input,spec){
      submissions.push(spec);
      return {files:{},summary:{id:spec.id,warnings:[],definitions:{},wheelDirections:{},repairedWheels:[],
        wheelbase:2.7,bones:[],wheelCovers:[],layers:{base:{surfaces:[],physics:{slots:1}}}}};
    }}};
  const context=vm.createContext({VW,document,structuredClone,TextEncoder,TextDecoder,File,Uint8Array,ArrayBuffer,fflate,Option:class{},
    setTimeout,console,performance:{now:()=>0},requestAnimationFrame:f=>{replay=f;return 1},cancelAnimationFrame:()=>{replay=null}});
  for(const id of ['01-dom','10-door-edge-control','10-door-editor','10-independent','11-oasis-home'])
    vm.runInContext(read('../src/ui/'+id+'.js'),context);
  VW.ui.download=f=>downloads.push(f);VW.ui.toast=s=>messages.push(s);
  VW.ui.oasisStudio=studio=>{
    ctx=studio;
    return {go:()=>ctx.clear(),clearOutput(){},record(){},ready(){},busy(){},restored(){},dispose(){}};
  };
  const session={source:bytes,digest:await V.io.digest(bytes),file:{name:'assembly.glb'},model:M.parse(bytes),project};
  VW.ui.independent(session);
  assert.deepEqual(messages,[]);
  el('scale').value=String(el('scale').value);
  if(!project)await el('group-run').onclick();
  function select(key){el('doorSide').value=key;el('doorSide').onchange()}
  async function archive(){
    VW.ui.oasisProjects.save(session.file,bytes,ctx.setup());
    const zip=downloads.at(-1);
    return VW.ui.oasisProjects.read(new File([zip.bytes],zip.name),async(f,p)=>p);
  }
  return {el,calls,ctx,submissions,select,archive,pick:id=>selection.pickPoint(id),replay:()=>replay};
}

test('Parts retains a partly opened door while reassigning a rear liner',async()=>{
  const VW={ui:{},i18n:{text:s=>s}};
  vm.runInNewContext(read('../src/ui/11-oasis-direct.js'),{VW,THREE:{}});
  const {el,ctx,select,calls}=await editor(),preview=VW.ui.partDoorPreview(ctx);
  const liner=ctx.get().model.parts.find(p=>p.auxiliaryDoor&&p.role!=='玻璃'&&ctx.get().groupOf.get(p.id)==='door_lr');
  assert(liner);
  const move=key=>{ctx.selectPart(liner.id);el('move').value=key;el('move').onchange()};
  move('interior');
  const before=JSON.stringify(ctx.setup());
  select('leftRear');
  el('door-angle').value='29';el('door-angle').oninput();
  preview.transition('doors','parts');ctx.clear();
  ctx.selectPart(liner.id);preview.pose(true);
  assert.equal(calls.at(-1).ids.includes(liner.id),false);
  assert(Math.abs(calls.at(-1).radians+29*Math.PI/180)<1e-8);
  assert.equal(JSON.stringify(ctx.setup()),before);
  move('door_lr');preview.pose(true);
  assert.equal(ctx.get().bindings[liner.id],'door_pside_r');
  assert(calls.at(-1).ids.includes(liner.id));
  assert(Math.abs(calls.at(-1).radians+29*Math.PI/180)<1e-8);
  // Precise binding edits leave the display group unchanged.
  el('binding').value='chassis';el('binding').onchange();
  preview.invalidate();preview.pose(true);
  assert.equal(calls.at(-1).ids.includes(liner.id),false);
  preview.toggle();preview.pose(true);assert.equal(Math.abs(calls.at(-1).radians),0);
  preview.toggle();preview.pose(true);
  assert.equal(preview.transition('parts','doors','leftRear'),29);
  assert.equal(preview.active,null);
  select('rightDoor');el('door-preview').onclick();
  preview.transition('doors','parts');preview.transition('parts','paint');
  assert.equal(preview.active,null);
});

test('switch, preview, edge comparison, isolated rear edits, mirror, reset, replay and archive',async()=>{
  const e=await editor(),{el,ctx,select,calls}=e;
  const {model,settings}=ctx.sourceState(),fits=A.inspectDoors(model,settings);
  select('leftDoor');
  assert(el('doorSide').options.every(o=>!o.disabled));
  assert.equal(el('door-live').hidden,false);
  const initial=JSON.stringify(ctx.setup());
  el('door-preview').onclick();
  assert.equal(calls.at(-1).radians,fits.leftDoor.radians);
  e.pick(fits.leftRear.ids[0]);
  assert.equal(el('doorSide').value,'leftRear');
  assert.deepEqual(calls.at(-1).ids,fits.leftRear.ids);
  assert.equal(el('viewname').textContent,'左后门 · 72°');
  el('door-angle').value='29';el('door-angle').oninput();
  assert(Math.abs(calls.at(-1).radians+29*Math.PI/180)<1e-8);
  select('rightRear');
  assert.equal(el('viewname').textContent,'右后门 · 29°');
  assert.deepEqual(calls.at(-1).ids,fits.rightRear.ids);
  assert(Math.abs(calls.at(-1).radians-29*Math.PI/180)<1e-8);
  el('edge-focus').onclick();
  const review=calls.at(-1);
  assert.equal(review.plans[review.index].link,'door_dside_r');
  assert.match(el('viewname').textContent,/^右后门.*补面/);
  el('edge-compare').onclick();
  assert(calls.at(-1).original);
  select('leftRear');
  assert.equal(el('viewname').textContent,'左后门 · 29°');
  assert.equal(calls.at(-1).ids.includes(review.plans[review.index].id),false);
  el('door-play').onclick();e.replay()(550);
  assert(+el('door-angle').value>0);
  select('rightDoor');
  assert.equal(e.replay(),null);
  ctx.clear();assert.equal(calls.at(-1).radians,0);
  assert.equal(el('door-live').hidden,true);
  assert.equal(JSON.stringify(ctx.setup()),initial,'preview cannot dirty or change the project');
  select('rightRear');el('door-up').onclick();
  assert.match(el('door-info').textContent,/自定义门轴/);
  assert(el('rightRearA').value&&el('rightRearB').value);
  for(const id of ['leftDoor','rightDoor','leftRear'])assert.equal(el(id+'A').value,'');
  el('door-mirror').onclick();
  assert.equal(el('doorSide').value,'leftRear');
  assert.equal(+el('leftRearA').value.split(',')[0],-Number(el('rightRearA').value.split(',')[0]));
  el('door-reset').onclick();
  assert.equal(el('leftRearA').value,'');
  assert.equal(el('leftRearB').value,'');
  el('handleDR').value='.85, -.62, .12';
  const saved=await e.archive();
  assert(!('doorSide' in saved.values));
  assert(saved.values.rightRearA&&saved.values.rightRearB);
  const reopened=await editor(saved);
  reopened.select('rightRear');
  assert.match(reopened.el('door-info').textContent,/自定义门轴/);
  await reopened.el('form').onsubmit({preventDefault(){}});
  const [spec]=reopened.submissions;
  assert.deepEqual(Object.keys(spec.hinges),['rightRear']);
  near(spec.hinges.rightRear.a,el('rightRearA').value.split(',').map(Number));
  near(spec.handles.dside_r,[.85,-.62,.12]);
  const {model:restored}=reopened.ctx.sourceState();
  const checked=A.inspectDoors(restored,spec);
  assert.equal(checked.rightRear.type,'butterfly');
  assert.equal(checked.rightRear.joint,'door_dside_r');
  const report=reopened.ctx.doors.report({doorFit:checked,layers:{hi:{doorSwing:{rightRear:checked.rightRear.swing}}}});
  assert.match(report,/左后门/);assert.match(report,/右后门.*向外/);
  const old={...saved,values:{...saved.values}};
  for(const k of ['rightRearA','rightRearB','handleDR'])delete old.values[k];
  reopened.ctx.applyRecipe(old);reopened.select('rightRear');
  assert.match(reopened.el('door-info').textContent,/自动识别/);
  reopened.el('group-undo').onclick();
  reopened.el('cabin').value='coupe';reopened.el('cabin').onchange();
  assert.equal(reopened.el('doorSide').value,'rightDoor');
  assert(reopened.el('doorSide').options.slice(2).every(o=>o.hidden&&o.disabled));
});
