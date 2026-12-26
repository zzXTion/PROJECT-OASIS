'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const node=tag=>({tag,value:'',style:{},dataset:{},children:[],
  append(x){this.children.push(x)},replaceChildren(){this.children=[]},setAttribute(k,v){this[k]=v},
  get selectedOptions(){return this.children.filter(c=>c.value===this.value)},
  get childElementCount(){return this.children.length}});
const tree=n=>typeof n==='string'?[]:[n,...n.children.flatMap(tree)];
const text=n=>typeof n==='string'?n:[n.textContent,...n.children.map(text)].filter(Boolean).join(' ');
const row=(zone,o={})=>({id:'p1',zone,stamp:'0123456789abcdef',faces:20-zone,
  label:'Cabin <door>',reason:'conflict',selector:43,uncertain:true,editable:true,rgb:[0,111,255],stock:[7,9,40,43],...o});
const saved=(zone,o={})=>({id:'p1',zone,stamp:'0123456789abcdef',selector:7,mode:'stock',...o});
function render(rows,initial=[],locale='zh',more={},hooks={}){
  const VW={ui:{},i18n:{locale}};
  const env=vm.createContext({VW,document:{createElement:node,createElementNS:(_,tag)=>node(tag)}});
  for(const file of ['compiler/14-cabin.js','ui/09-cabin-review.js'])
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',file),'utf8'),env,{filename:file});
  const host=node('main'),state={locked:true,calls:[]};
  VW.ui.cabinReview(host,{appearance:{cabinChoices:rows,...more}},{get:()=>initial,
    locked:()=>state.locked,apply:list=>state.calls.push(structuredClone(list)),...hooks});
  const find=k=>tree(host).find(n=>n.id==='nv-cabin-choice-'+k);
  state.locked=false;
  return {host,state,find,choose(k,v){const el=find(k);el.value=String(v);el.onchange()},
    pick(v){find('query').value=v;find('query').oninput()},click(k){find(k).onclick()}};
}
test('Filter and edit multiple cabin regions without touching the active build or another region',()=>{
  const rows=[row(0),row(1,{uncertain:false,reason:'verified'}),row(2,{editable:false})];
  const initial=[saved(1)],before=structuredClone({rows,initial});
  const {host,state,find,choose,pick,click}=render(rows,initial);
  const panel=host.children[0];
  assert.equal(panel.dataset.osInput,'');
  assert.equal(find('filter').value,'uncertain');
  assert.equal(find('region').children.length,1);
  assert.equal(find('region').selectedOptions[0].dataset.zone,'0');
  assert.match(text(panel),/材质与通道信息冲突.*源底色 #006FFF/);
  assert.equal(find('apply').disabled,true);
  choose('selector',40);
  assert.equal(find('mode').value,'source');
  choose('mode','solid');choose('color','#b1102a');
  assert.match(text(panel),/自选色 #B1102A/);
  choose('filter','manual');
  assert.equal(find('region').children.length,2);
  pick('carbon');assert.equal(find('region').selectedOptions[0].dataset.zone,'1');
  choose('selector',54);
  assert.equal(find('mode').value,'source');
  assert.equal(find('mode').children.find(op=>op.value==='stock').disabled,true);
  pick('找不到');
  assert.equal(find('region').disabled,true);
  assert.deepEqual({rows,initial},before);
  assert.equal(state.calls.length,0);
  state.locked=true;click('apply');assert.equal(state.calls.length,0);
  state.locked=false;click('apply');
  assert.deepEqual(state.calls,[[saved(1,{selector:54,mode:'source'}),saved(0,{selector:40,mode:'solid',color:'#b1102a'})]]);
});
test('Changing the same region after regrouping never duplicates an old ID. Stale cleanup is independent',()=>{
  const old=[saved(0,{stamp:'a'.repeat(16)}),saved(6),saved(1)];
  const {find,choose,click,state,host}=render([row(0),row(1,{selector:7,autoSelector:43})],old,'en');
  assert.match(text(host),/Unmatched 2/);
  assert.equal(find('mode').value,'auto');
  choose('selector',9);choose('mode','stock');
  assert.match(text(host),/Unmatched 1/);
  click('stale');click('apply');
  assert.deepEqual(state.calls,[[saved(1),saved(0,{selector:9})]]);
  click('undo');assert.equal(find('apply').disabled,true);
  choose('filter','manual');
  assert.equal(find('region').children.length,1);
  choose('filter','all');click('reset');
  assert.equal(find('mode').value,'auto');
  assert.equal(find('selector').value,'43');
  click('clear');click('apply');assert.deepEqual(state.calls.at(-1),[]);
  const unmatched=render([],old);
  unmatched.click('stale');unmatched.click('apply');
  assert.deepEqual(unmatched.state.calls,[[]]);
});
test('Actual report identifies a hand-picked colour independently of the inferred source',()=>{
  const manual=saved(0,{selector:40,mode:'solid',color:'#a34c10'});
  const ui=render([row(0,{selector:40,autoSelector:43})],[manual],'zh',{
    cabinFidelity:{parts:[{id:'p1',tile:[16,8],samples:12,missing:[],
      layers:{hi:{faces:20,selectors:[40],binding:'atlas'}}}]},
    interiorFeatures:[{id:'p1',zones:[{selector:40,manual,base:{kind:'carbon',confidence:.88,supported:true}}]}]});
  const proof=ui.host.children.find(e=>e.className==='nv-cabin-review');
  proof.open=true;proof.ontoggle();
  assert.match(text(proof),/皮革.*指定底色 #A34C10/);
  assert.doesNotMatch(text(proof),/置信度 88%/);
  assert(tree(proof).some(n=>n.style.backgroundColor==='#a34c10'));
});
test('Plan and left view share one scale, direction and location. Missing or invalid bounds hide the locator',()=>{
  const choices=[row(0,{bounds:[.25,1,.25,.75,1.5,.5]}),row(1),row(2,{bounds:[0,1,0,1,NaN,1]})];
  const ui=render(choices,[],'en',{cabinChoiceBounds:[-1,-2,0,1,2,1]});
  const locator=ui.find('location'),items=tree(locator);
  assert.equal(locator.hidden,false);
  assert.match(text(locator),/Front Rear Top view · Right Left Front Rear Left view · Up/);
  const [plan,topBox,side,sideBox]=items.filter(el=>el.tag==='rect');
  const dots=items.filter(el=>el.tag==='circle');
  assert.equal(plan.width,side.width);
  assert.equal(topBox.width,sideBox.width);
  assert.equal(topBox.x,sideBox.x);
  assert.equal(+topBox.height,2*sideBox.height);
  assert.equal(+dots[0].cx,+plan.x+plan.width*3/16);
  assert.equal(+dots[0].cy,+plan.y+plan.height/4);
  assert.equal(+dots[1].cy,+side.y+side.height*5/8);
  for(const option of ui.find('region').children.slice(1)){
    ui.choose('region',option.value);
    assert.equal(locator.hidden,true);assert.equal(locator.children.length,0);
  }
  ui.pick('missing');
  assert.equal(locator.hidden,true);
});

test('Review in progress accepts part picks and highlights the matching part without committing a draft',()=>{
  let select,status,highlight;
  const rows=[row(0),row(1,{id:'p2',uncertain:false}),row(2,{id:'p2'}),row(3,{id:'p3',editable:false})];
  const {find,state,host,choose,pick,click}=render(rows,[],'zh',{},{
    choicesOnly:true,bindPick:fn=>{select=fn},onStatus:o=>{status=o},highlight:id=>{highlight=id}
  });
  assert.equal(status.pendingReview,2);
  assert.equal(host.children.length,1);
  pick('no match');
  assert.equal(select('p3'),false);
  assert.equal(select('p2'),true);
  assert.equal(host.children[0].open,true);
  assert.equal(find('filter').value,'picked');
  assert.equal(find('query').value,'');
  assert.deepEqual(find('region').children.map(o=>o.dataset.id),['p2','p2']);
  choose('region',find('region').children.find(o=>o.dataset.zone==='2').value);
  assert.equal(highlight,'p2');
  choose('mode','solid');
  assert.equal(status.changes,1);
  assert.equal(status.pendingReview,1);
  assert.equal(state.calls.length,0);
  click('undo');
  assert.equal(status.changes,0);
  assert.equal(status.pendingReview,2);
  pick('no match');assert.equal(highlight,undefined);
});
