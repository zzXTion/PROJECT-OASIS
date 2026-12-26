'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {prepare}=require('./optical-evidence.cjs');
const lamps=require('./lamps.cjs');
const wind=[-.83,.12,.08,.83,1.05,.64],front=[-.92,1.58,-.11,-.45,2.07,.08];
const glass={material:'Glass',alpha:.42,alphaMode:'BLEND'};
function run(key,bounds,p={},mat={},edit={},spec={},scale=1,turn=false){
  const model={bounds:turn?[-2.3,-.75,-1,2.3,.75,1]:[-1,-.75,-2.3,1,.75,2.3],document:{materials:[mat]}};
  const config={grouping:{groups:[{key,ids:['surface']}]},...spec};
  const source={id:'surface',name:'Body',role:'车身',materialIndex:0,alphaMode:'OPAQUE',alpha:1,...p};
  return prepare(model,config,turn?[3,1,2]:[-1,3,2],scale)(source,edit,bounds.map(x=>x*scale));
}
test('optical role requires matching spatial and physical evidence in oriented vehicle space',()=>{
  for(const scale of [.01,1,100])for(const turn of [true,false]){
    assert.equal(run('glass',wind,glass,{},{},{},scale,turn).role,'玻璃');
    const led=run('lamp_lf',front,{material:'surface'},{emissiveFactor:[1,.8,.7]},{},{},scale,turn);
    assert.equal(led.role,'车灯');
  }
  assert.equal(run('glass',wind,{...glass,material:'',name:''}).role,'玻璃');
  assert.equal(run('glass',wind,{...glass,alphaMode:'OPAQUE'}),undefined);
  assert.equal(run('glass',wind,{...glass,material:'windshield_frame'}),undefined);
  assert.equal(run('glass',wind,{...glass,material:'instrument glass'}),undefined);
  assert.equal(run('glass',front,{...glass,material:'lamp_glass'}),undefined);
  assert.equal(run('glass',[-.8,-2.26,.13,.8,-2.23,.56],glass).role,'玻璃');
  assert.equal(run('glass',[-.55,-.45,.62,.55,.32,.65],glass).role,'玻璃');
  const door=run('door_lf',[-.85,-.12,.15,-.73,.68,.53],{...glass,role:'车门'},{},{},{bindings:{surface:'door_dside_f'}});
  assert.equal(door.role,'玻璃');
  assert.equal(run('glass',[-.16,.15,.08,.16,.22,.26],glass),undefined);
});
test('manual assignments and material edits take precedence over automatic promotion',()=>{
  for(const edit of [{role:'车身'},{paintable:false},{windowMode:'fixed'},{glassBinding:'left'},{member:''},{color:'#87acff'}])
    assert.equal(run('glass',wind,glass,{},edit),undefined);
  assert.equal(run('glass',wind,glass,{},{},{bindings:{surface:'seat_dside_f'}}),undefined);
  const lit={emissiveFactor:[1,1,1]};
  assert.equal(run('lamp_lf',front,{},lit,{},{lampCovers:{parts:{surface:'housing'}}}),undefined);
  assert.equal(run('body',front,{},lit),undefined);
  assert.equal(run('lamp_lf',front,{role:'车标'},lit),undefined);
  assert.equal(run('lamp_lf',front,{role:'内饰'},lit),undefined);
  assert.equal(run('lamp_lf',front,{},lit,{role:'其他'}),undefined);
  assert.equal(run('lamp_lf',front,{reason:'来自先前保存的分件标注'},lit),undefined);
});
test('separate emitting surfaces from screens, covers, trim and nonemitting shells',()=>{
  const lit={emissiveFactor:[1,1,1]};
  for(const material of ['Logo','Screen','Switch Display','Dashboard','Emblem','Lamp bracket','LED housing','license_plate'])
    assert.equal(run('lamp_lf',front,{material},lit),undefined,material);
  assert.equal(run('lamp_lf',front,{material:'Lamp_Black'}),undefined);
  assert.equal(run('lamp_lf',front,{material:'LED'},{...lit,extensions:{KHR_materials_emissive_strength:{emissiveStrength:0}}}),undefined);
  assert.equal(run('lamp_lf',wind,{material:'LED'},lit),undefined);
  const lens={...glass,material:'Lens'};
  assert.equal(run('lamp_lf',front,lens).role,'车灯');
  assert.equal(run('lamp_lf',front,lens,{},{},{lampCovers:{mode:'off'}}),undefined);
  const outside=[-.99,.41,.16,-.82,.43,.3],mirror={material:'mirror',metalness:1,roughness:.08};
  assert.deepEqual(run('mirror_l',outside,mirror),{role:'后视镜'});
  assert.equal(run('mirror_l',outside,{...mirror,material:'mirror.case'}),undefined);
  assert.equal(run('mirror_l',outside,{...mirror,metalness:0}),undefined);
  assert.equal(run('mirror_l',outside,mirror,{},{mirrorLens:false}),undefined);
});
test('amber indicators are not headlight fallbacks or dedicated fog lamps',()=>{
  const amber={emissiveFactor:[.2,.05,0]};
  assert(run('lamp_lf',front,{material:'amber'},amber).amberSignal);
  assert(!run('lamp_lf',front,{material:'fog_lamp_amber'},amber)?.amberSignal);
  assert(!run('lamp_lf',front,{material:'amber'},{emissiveFactor:[.2,.2,.2]})?.amberSignal);
  const p={id:'turn',name:'lamp',material:'amber',link:'chassis',role:'车灯',alphaMode:'OPAQUE',bounds:front,
    lampEmitter:true,amberSignal:true,indices:[0,1,2],positions:[-.9,1.97,0,-.7,1.95,0,-.75,1.95,.08]};
  const l=lamps.resolve({parts:[p],bounds:[-1,-.75,-.75,1,2.3,.75],model:{parts:[p]}});
  assert.equal(l.surfaces.indicator_lf,'turn');
  assert.equal(l.surfaces.headlight_l,undefined);
});
test('a wide red rear strip can drive the two tail lamps without borrowing a centre stop',()=>{
  const rear=[-.8,-2.23,.08,.8,-2,.16],red={emissiveFactor:[.8,.01,.01]};
  assert(run('lamp_rear',rear,{},red).wideTail);
  assert(!run('lamp_rear',rear,{material:'third stop'},red)?.wideTail);
  assert(!run('lamp_rear',[-.11,-2.1,.5,.11,-2,.55],{},red)?.wideTail);
  const p={id:'strip',name:'surface',role:'车灯',link:'brakelight_m',bounds:rear,lampEmitter:true,
    alphaMode:'OPAQUE',indices:[0,1,2,2,3,0],positions:[-.8,-2.2,.1,.8,-2.2,.1,.8,-2.2,.15,-.8,-2.2,.15]};
  const m={parts:[p],bounds:[-1,-2.3,-.75,1,2.3,.75],model:{parts:[p]}};
  assert.equal(lamps.resolve(m).surfaces.taillight_l,undefined);
  const l=lamps.resolve({...m,parts:[{...p,wideTail:true}]});
  assert.equal(l.surfaces.taillight_l,p.id);assert.equal(l.surfaces.taillight_r,p.id);
  assert.equal(l.surfaces.brakelight_m1,undefined);
});
