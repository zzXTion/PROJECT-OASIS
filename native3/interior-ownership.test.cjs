'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {detect}=require('./interior-ownership.cjs');

function model(parts){
  return {parts,bounds:[-1,-2.3,-.7,1,2.3,.7],
    seatFit:{dside:{source:'surface',anchor:[-.36,0,-.18]}},
    bones:[{name:'steeringwheel',position:[-.36,.38,.16]}],
    wheels:{lf:{center:[-.76,1.4,-.32]},lr:{center:[-.76,-1.32,-.32]}}};
}
function patch(id,bounds,extra={}){
  const [x,y,z,X,Y,Z]=bounds;
  const v=x===X?[x,y,z,x,Y,z,x,Y,Z,x,y,Z]:
    y===Y?[x,y,z,X,y,z,X,y,Z,x,y,Z]:[x,y,z,X,y,z,X,Y,z,x,Y,z];
  return {id,bounds,positions:new Float32Array(v),indices:new Uint16Array([0,1,2,0,2,3]),
    role:'车身',link:'chassis',material:'common',...extra};
}
const ids=(parts,spec={},m=model(parts))=>detect(m,parts,spec).map(h=>h.id);
const group=(key,...parts)=>({key,ids:parts.map(p=>p.id)});
const seat=id=>patch(id,[-.59,-.39,-.26,-.16,-.39,.45]);
const outer=()=>patch('skin',[-.90,-.64,-.36,-.90,.76,.25],{role:'车门',link:'door_dside_f',nativePaint:true});
const inner=()=>patch('card',[-.69,-.47,-.27,-.69,.62,.20],{role:'车门',link:'door_dside_f'});

test('anonymous seat and console geometry produce stable, read-only render hints',()=>{
  const panels=[seat('left'),patch('centre',[-.12,.31,-.08,.12,.31,.16],{role:'其他'})];
  const m=model(panels),spec={grouping:{groups:[group('seat_l',panels[0]),group('body',panels[1])]},
    bindings:{left:'chassis',centre:'chassis'}};
  const snap=structuredClone({m,spec,panels});
  for(const p of panels)Object.freeze(p);
  Object.freeze(m);Object.freeze(spec);Object.freeze(panels);
  const found=detect(m,panels,spec);
  assert.deepEqual(found.map(p=>p.reason),['seat-group','cockpit-zone']);
  assert(found.every(p=>p.confidence>=.9&&p.confidence<=1));
  assert.deepEqual(JSON.parse(JSON.stringify(found)),found);
  assert.deepEqual(detect(m,panels,spec),found);
  assert.deepEqual({m,spec,panels},snap);
  assert.deepEqual(ids(panels),['left','centre']);
});

test('a door needs a second skin and a large inner panel on its own side',()=>{
  const card=inner(),skin=outer();
  const switchPart=patch('switch',[-.66,.15,.02,-.66,.29,.09],{role:'车门',link:'door_dside_f'});
  const edge=patch('edge',[-.76,-.45,.24,-.76,.63,.30],{role:'车门',link:'door_dside_f'});
  const panels=[switchPart,card,edge];
  const m=model([...panels,skin]);
  const spec={grouping:{groups:[group('door_lf',...m.parts)]}};
  assert.deepEqual(ids(panels,spec,m),['switch','card']);
  assert.deepEqual(ids([switchPart],spec,m),[]);
  assert.deepEqual(ids(panels,spec),[]);
  assert.deepEqual(ids([...panels,{...skin,nativePaint:false}]),['switch','card']);
  assert.deepEqual(ids([card],spec,model([card,{...skin,role:'玻璃'}])),[]);
  assert.deepEqual(ids([card],spec,model([card,{...skin,alphaMode:'MASK'}])),[]);
  const other=patch('right',[.9,-.64,-.36,.9,.76,.25],{role:'车门'});
  assert.deepEqual(ids([card],spec,model([card,other])),[]);
  assert.deepEqual(ids([{...card,role:'其他',link:'chassis'}],{},m),['card']);
  assert.deepEqual(ids([{...card,doorRoof:true}],spec,m),[]);
  assert.deepEqual(ids([card],{grouping:{...spec.grouping,doorRoofIds:['card']}},m),[]);
});

test('current groups, manual bindings and paint selections take precedence',()=>{
  const p=seat('candidate'),panels=[p];
  for(const key of ['hood','trunk','wing','wheel_lf','mirror_l','lamp_front','glass','seat_r','door_rf'])
    assert.deepEqual(ids(panels,{grouping:{groups:[group(key,p)]}}),[]);
  assert.deepEqual(ids(panels,{grouping:{groups:[group('interior',p)]}}),[p.id]);
  assert.deepEqual(ids(panels,{bindings:{candidate:'bonnet'}}),[]);
  assert.deepEqual(ids(panels,{paintParts:{candidate:true}}),[]);
  assert.deepEqual(ids([{...p,id:'child',sourceId:p.id,sourceLink:'chassis'}],
    {grouping:{groups:[group('trunk',p)]}}),[]);
  const door={...inner(),link:'chassis'};
  assert.deepEqual(ids([door],{grouping:{groups:[group('body',door)]}},model([outer(),door])),[]);
});

test('roof, mixed exterior, engine bay and outer hinges stay out even without labels',()=>{
  const panels=[
    patch('above',[-.56,-.72,.63,.56,.46,.63]),
    patch('inset',[-.54,-.52,.38,.54,.14,.38]),
    patch('low',[-.75,-1.12,-.53,.75,.65,-.53]),
    patch('aft',[-.42,-1.1,-.12,.42,-1.1,.22]),
    patch('front',[-.51,1.1,-.1,.51,1.1,.26]),
    patch('hinge',[-.65,.3,.09,-.65,.60,.12]),
    patch('side',[-.92,-.5,-.27,-.92,.64,.24]),
    patch('mixed',[-.96,-.3,-.27,.96,-.3,.38])];
  assert.deepEqual(ids(panels),[]);
  assert.deepEqual(ids(panels,{grouping:{groups:[group('interior',...panels)]}}),[]);
  assert.deepEqual(ids([{...seat('guard'),name:'Engine_Bay'}]),[]);
  assert.deepEqual(ids([{...seat('guard'),name:'DoorJamb'}]),[]);
});

test('a part cannot be its own outside skin, even when the inner layer dominates',()=>{
  const card=inner(),skin=patch('same',[-.79,-.55,-.34,-.79,.68,.21]);
  const mixed={...card,bounds:[-.79,-.55,-.34,-.69,.68,.21],
    positions:new Float32Array([...card.positions,...skin.positions]),
    indices:new Uint16Array([...Array(12).fill([...card.indices]).flat(),...skin.indices.map(n=>n+4)])};
  assert.deepEqual(ids([mixed]),[]);
});

test('protected roles, already finished and malformed inputs are skipped',()=>{
  const p=seat('protected');
  for(const role of ['车轮','车灯','底盘','前盖','后盖','内饰','玻璃','车牌','车标','后视镜'])
    assert.deepEqual(ids([{...p,role}]),[]);
  for(const field of ['nativePaint','nativeTire','paintable','pane','mirrorLens','lampHousing','sourceLens','liveryInk','cabinFinish'])
    assert.deepEqual(ids([{...p,[field]:true}]),[]);
  assert.deepEqual(ids([{...p,alphaMode:'BLEND'}]),[]);
  assert.deepEqual(ids([{...p,indices:[0,0,0]}]),[]);
  assert.deepEqual(ids([{...p,positions:[NaN]}]),[]);
  assert.deepEqual(detect({},[p]),[]);
  assert.deepEqual(detect(model([]),[]),[]);
});

test('winding and uniform changes of units preserve a right-hand-drive door',()=>{
  const convert=p=>({...p,link:'door_dside_f',id:p.id+'-r',indices:[2,1,0,3,2,0],
    bounds:p.bounds.map((a,k)=>k%3?2*a:-2*a),
    positions:p.positions.map((a,k)=>k%3?2*a:-2*a)});
  const [card,skin]=[inner(),outer()].map(convert),m=model([card,skin]);
  m.bounds=m.bounds.map(x=>2*x);
  m.seatFit.dside.anchor=[.72,0,-.36];
  m.bones[0].position=[.72,.76,.32];
  for(const p of Object.values(m.wheels))p.center=p.center.map(x=>2*x);
  assert.deepEqual(ids([card],{grouping:{rightHandDrive:true,groups:[group('door_rf',card,skin)]}},m),[card.id]);
});
