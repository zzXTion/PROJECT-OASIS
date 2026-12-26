'use strict';
// Exercise the same report builders as the editor and light bench without
// starting a renderer or loading a user's project.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function editor(locale){
  const VW={i18n:{locale},ui:{}};
  function node(){
    return {children:[],dataset:{},append(x){this.children.push(x)},replaceChildren(x){this.children=[x]},
      setAttribute(){},add(){const x=node();this.append(x);return x},
      createTHead(){return this.add()},createTBody(){return this.add()},insertRow(){return this.add()},insertCell(){return this.add()}};
  }
  const env=vm.createContext({VW,document:{createElement:node}});
  for(const file of ['10-adaptive-lights.js','10-fittings.js'])
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/ui',file),'utf8'),env,{filename:file});
  return {...VW.ui,report(lamps,manual){
    const root=node();
    VW.ui.adaptiveLights.frontReport(root,lamps,manual);
    return root.children[0].children[1].children.map(r=>r.children.map(c=>c.textContent));
  }};
}
function setup(){
  return {
    sharedHigh:true,sharedBrake:true,
    separation:{l:{mode:'kept',reason:'disabled'},r:{mode:'kept',reason:'disabled'}},
    points:{headlight_l:[[-.6,2,.1]],headlight_hi_l:[],headlight_r:[],headlight_hi_r:[],
      taillight_l:[[-.7,-2,.2]],brakelight_l:[],indicator_lf:[],reversinglight_l:[]},
    sources:{headlight_l:'model',taillight_l:'model',headlight_r:'off'},
    recognition:{
      headlight_l:{reason:'cluster',optical:true,cells:5,lensId:'main',lensIds:['main','rim'],review:true},
      headlight_hi_l:{missing:true,reason:'unresolved'},
      headlight_r:{missing:true,reason:'unresolved'},indicator_lf:{missing:true,reason:'missing'},
      taillight_l:{reason:'cluster',optical:true,cells:2,lensId:'red',lensIds:['red','rim','panel'],separateBar:true,review:true},
      brakelight_l:{missing:true,reason:'missing'},reversinglight_l:{missing:true,reason:'unresolved'}
    },
    opticalFaces:{headlight_l:{cells:4},taillight_l:{cells:2}},
    coverReport:{preserved:['main','panel@cover'],generated:['left_glass']}
  };
}
for(const locale of ['zh','en']){
  const en=locale==='en';
  test(locale+' distinguishes fitted cells, shared control addresses and unassigned assemblies',()=>{
    const {report,fittings,adaptiveLights:ui}=editor(locale),p=setup(),copy=structuredClone(p);
    const [left,right]=report(p);
    assert.match(left[0],en?/Fitted 4 cells/:/已拟合 4 个灯室/);
    assert.equal(left[2],'1');assert.equal(left[3],en?'Shared':'共用');
    assert.match(right[0],en?/Unassigned assembly/:/灯组待分配/);
    assert.equal(right[2],'—');
    assert.match(fittings.lightFinding(p,'headlight_l').msg,en?/4 cells.*Check function/:/4 个灯室.*核对/);
    assert.match(fittings.lightFinding(p,'headlight_hi_l').msg,en?/Uses Left low beam/:/共用左近光/);
    assert.match(fittings.lightFinding(p,'brakelight_l').msg,en?/separate light bar/:/独立灯条/);
    assert.match(fittings.lightFinding(p,'indicator_lf').msg,en?/Unplaced/:/待定位/);
    assert.match(fittings.lightFinding(p,'headlight_r').msg,en?/assign function/:/待分配/);
    assert.deepEqual([...fittings.unplaced(p,true)],en?['Right low beam','Left reverse light']:['右近光','左倒车灯']);
    assert.deepEqual([...fittings.unplaced(p,false)],en?['Left front indicator']:['左前转向灯']);
    const hint=ui.clusterNote(p);
    assert.match(hint,en?/each row.*Low and high.*Tail and brake/:/各排用途.*远近光.*尾灯和刹车灯/);
    assert.match(ui.clusterNote(p,'headlight_hi_l'),en?/Separate surfaces/:/独立灯面/);
    assert.match(ui.clusterNote(p,'brakelight_l'),en?/Choose Separate/:/分开点亮/);
    assert.deepEqual(p,copy);
  });
  test(locale+' an empty result is unplaced unless an explicit edit disabled it',()=>{
    const {report,fittings}=editor(locale),p=setup();
    p.recognition.headlight_r={missing:true,reason:'missing'};
    assert.match(report(p)[1][0],en?/unplaced/:/待定位/);
    const manual={lampSources:{headlight_r:[]},lamps:{headlight_r:[[.5,1.8,0]]}};
    assert.equal(report(p,manual)[1][2],en?'Off':'关');
    assert.equal(fittings.lightFinding(p,'headlight_r',manual).msg,en?'Disabled':'已停用');
    assert.equal(fittings.lightFinding(p,'headlight_r',{lampAreas:{headlight_r:{}}}).msg,en?'Manual':'手动设置');
    p.recognition.headlight_l.pointOnly=true;
    delete p.opticalFaces.headlight_l;
    assert.match(fittings.lightFinding(p,'headlight_l').msg,en?/Point only/:/仅有灯点/);
    p.style='dots';
    assert.match(fittings.lightFinding(p,'headlight_l').msg,en?/Dot matrix/:/点阵灯/);
  });
  test(locale+' counts each reference once, including a lens shared by two functions',()=>{
    const {adaptiveLights:ui}=editor(locale),p=setup();
    assert.deepEqual({...ui.lensCounts(p)},{original:4,reference:2,added:1});
    assert.match(ui.lensSummary(p),en?/Model lenses 4.*2 for reference only/:/模型灯罩 4.*含 2 个定位参考罩/);
    delete p.coverReport;
    assert.deepEqual({...ui.lensCounts(p)},{original:4,reference:4,added:0});
    assert.equal(ui.barNote(p,'headlight_l'),'');
  });
  test(locale+' splitting a physical cell across two controls does not double the reported total',()=>{
    const {adaptiveLights:ui}=editor(locale);
    const p={opticalFaces:{taillight_l:{cells:1,partition:'brakelight_l',sourceCells:[{}]},
      brakelight_l:{cells:1,partition:'taillight_l',sourceCells:[{}]},
      headlight_l:{cells:2,partition:'headlight_hi_l',sourceCells:[{},{},{},{}]},
      headlight_hi_l:{cells:2,partition:'headlight_l',sourceCells:[{},{},{},{}]}}};
    assert.equal(ui.fittedCells(p),5);
    assert.equal(ui.fittedCells(p,['brakelight_l','taillight_l']),1);
    assert.equal(ui.fittedCells(p,['brakelight_l','headlight_hi_l']),3);
    assert.equal(ui.fittedLabel(p.opticalFaces.brakelight_l),en?'Cell segment':'灯室分区');
  });
}
