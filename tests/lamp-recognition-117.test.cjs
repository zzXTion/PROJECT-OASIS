'use strict';
// node --test tests/lamp-recognition-117.test.cjs
// Optional VW_EVIDENCE_GLB selects the grouped two-aperture tail fixture.
// All project, vehicle, definition and render-layer data stay in memory.
const {test}=require('node:test'),assert=require('node:assert/strict');
const V=require('../native3/workshop.cjs');
const L=require('../native3/lamps.cjs');
const bounds=[-1,-2.3,-.8,1,2.3,.8];
const sides=[['l',-1],['r',1]];
function panel(id,name,x,y,{w=.13,h=.07,z=.02,depth=0,...extra}={}){
  const positions=Float32Array.from([[-1,-1],[1,-1],[1,1],[-1,1]].flatMap(([i,j])=>
    [x+i*w/2,y+i*depth/2,z+j*h/2]));
  const indices=Uint32Array.from(y>0?[0,2,1,0,3,2]:[0,1,2,0,2,3]);
  return {id,name,material:'',role:'车灯',link:'chassis',alpha:1,alphaMode:'OPAQUE',positions,indices,
    bounds:[x-w/2,y-depth/2,z-h/2,x+w/2,y+depth/2,z+h/2],...extra};
}
const resolve=(parts,manual)=>L.resolve({model:{},parts,bounds},manual);
function off(lamps,key){
  assert.deepEqual(lamps.points[key],[],key);
  assert.equal(lamps.sources[key],'off',key);
  assert(!Object.hasOwn(lamps.surfaces,key)&&!Object.hasOwn(lamps.parents,key),key);
}
function assigned(lamps,key,id){
  assert.equal(lamps.sources[key],'model',key);
  assert.equal(lamps.surfaces[key],id,key);
  assert.equal(lamps.points[key].length,1,key);
}

test('an explicit front turn light cannot serve either headlight, even as the only emitting part',()=>{
  const parts=sides.map(([side,s])=>panel('wing'+side,'Front_indicator',s*.82,2.06,{lampEmitter:true}));
  const lamps=resolve(parts);
  for(const [side] of sides){
    assigned(lamps,'indicator_'+side+'f','wing'+side);
    for(const key of ['headlight_'+side,'headlight_hi_'+side]){
      off(lamps,key);
      assert(lamps.recognition[key].missing);
    }
  }
  const f=resolve([panel('fog','Fog lamp',-.54,2.07),panel('lo','Dipped',.54,2.07)]);
  off(f,'headlight_l');off(f,'headlight_hi_l');
  assigned(f,'headlight_r','lo');off(f,'headlight_hi_r');
});
test('dedicated turn signals keep their channel in the presence of strong generic cores',()=>{
  const a=panel('bulb','',-.51,2.08,{role:'车身',coverRole:'core',lampEmitter:true});
  const b=panel('turn','Turn_signal',-.77,2.06);
  for(const parts of [[a,b],[b,a]]){
    const lamps=resolve(parts);
    assigned(lamps,'headlight_l',a.id);assigned(lamps,'headlight_hi_l',a.id);
    assigned(lamps,'indicator_lf',b.id);
  }
});
test('rear-specific lamps outrank brighter side repeaters and misplaced front indicators',()=>{
  const parts=sides.flatMap(([s,k])=>[
    panel('flank'+s,'Indicator',k*.94,-1.5,{w:.022,depth:.14,lampEmitter:true}),
    panel('repeat'+s,'Side indicator',k*.89,-1.93,{lampEmitter:true}),
    panel('wrong'+s,'Front indicator',k*.75,-2.14,{lampEmitter:true}),
    panel('end'+s,'Rear indicator',k*.58,-2.07)
  ]);
  for(const order of [parts,parts.slice().reverse()]){
    const lamps=resolve(order);
    for(const [s] of sides)assigned(lamps,'indicator_'+s+'r','end'+s);
  }
  const onlySide=resolve(parts.filter(p=>p.name==='Side indicator'||p.name==='Front indicator'));
  off(onlySide,'indicator_lr');off(onlySide,'indicator_rr');
});
test('reverse requires its own evidence and never consumes the red tail or centre brake housing',()=>{
  const red=panel('red','Tail_Light',-.64,-2.08,{color:'#dd0805',lampEmitter:true});
  const centre=panel('centre','Brake_light',-.23,-2.1,{z:.6,link:'brakelight_m'});
  const lamps=resolve([red,centre]);
  assigned(lamps,'taillight_l','red');off(lamps,'reversinglight_l');
  assert(!Object.values(lamps.surfaces).includes(centre.id));
  const white=panel('white','Reverse light',-.39,-2.03);
  const both=resolve([white,red,centre]);
  assigned(both,'reversinglight_l','white');assigned(both,'taillight_l','red');
  const reverseOnly=resolve([white]);
  off(reverseOnly,'taillight_l');off(reverseOnly,'brakelight_l');
});
test('an opaque blocker rejects a hidden marker only on the affected side and actual depth',()=>{
  const pair=sides.map(([side,k])=>panel(side,'Front turn signal',k*.66,2.01));
  const block=panel('trim','',-.66,2.07,{role:'车身',w:.22,h:.15});
  const lamps=resolve([...pair,block]);
  off(lamps,'indicator_lf');
  assert.equal(lamps.recognition.indicator_lf.reason,'blocked');
  assigned(lamps,'indicator_rf','r');
  for(const clear of [{...block,role:'玻璃',alphaMode:'BLEND',alpha:.32},
    panel('back','',-.66,1.92,{role:'车身',w:.22,h:.15})]){
    assigned(resolve([...pair,clear]),'indicator_lf','l');
  }
});
test('manual pins and explicit opt-outs survive conflict, obstruction and source overrides',()=>{
  const parts=[panel('front','Indicator',-.71,2.04),panel('trim','',-.71,2.1,{w:.3,h:.15,role:'车身'}),
    panel('rear','Rear indicator',-.52,-2.03),panel('tail','Tail lamp',.63,-2.05)];
  const pins={indicator_lf:[[-.74,2.13,.08]],headlight_l:[[-.57,2.07,.09],[-.55,2.07,.09]],
    reversinglight_r:[[.49,-2.09,-.05]],indicator_lr:[]};
  const before=structuredClone(pins),lamps=resolve(parts,pins);
  for(const key of ['indicator_lf','headlight_l','reversinglight_r']){
    assert.equal(lamps.sources[key],'manual');
    assert.deepEqual(lamps.points[key],pins[key]);
    assert.notStrictEqual(lamps.points[key][0],pins[key][0]);
  }
  off(lamps,'indicator_lr');
  assert.deepEqual(pins,before);
  const replaced=L.sourceRecipe({lamps:pins,lampSources:{headlight_l:[],indicator_lr:[[-.64,-2.07,.09]]}});
  const explicit=resolve(parts,replaced.lamps);
  off(explicit,'headlight_l');assert.deepEqual(explicit.points.indicator_lr,[[-.64,-2.07,.09]]);
  assert.deepEqual(pins,before);
});

function checkCombined(lamps,diodes=true){
  assert.equal(lamps.sharedHigh,true);
  assert.equal(lamps.sharedBrake,true);
  assert.equal(lamps.rearLampMode,'combined');
  for(const [side,sign] of sides){
    const main='headlight_'+side,high='headlight_hi_'+side,tail='taillight_'+side,turn='indicator_'+side+'r';
    assert.equal(lamps.points[main].length,1);
    assert.equal(lamps.sources[high],'shared');assert.deepEqual(lamps.points[high],[]);
    assert.equal(lamps.points[tail].length,diodes?2:1);
    assert.equal(!!lamps.opticalFaces[tail].perCell,diodes);
    if(diodes)assert.deepEqual(lamps.opticalFaces[tail].addresses.map(r=>r.u),[2048,6144]);
    assert.equal(lamps.opticalFaces[tail].cells,2);
    assert(lamps.opticalFaces[tail].projectedMm2>8000);
    assert(lamps.opticalFaces[main].projectedMm2>12000);
    assert(lamps.opticalFaces[main].targetMm2>19000);
    assert(lamps.opticalFaces.brakelight_m1.projectedMm2>8000);
    assert.equal(lamps.points.brakelight_m1.length,1);
    assert.equal(lamps.parents.brakelight_m1,'brakelight_m');
    off(lamps,'brakelight_'+side);
    off(lamps,'indicator_'+side+'f');off(lamps,'reversinglight_'+side);
    assert.equal(lamps.points[turn].length,1);
    assert.equal(lamps.recognition[turn].reason,'dedicated');
    for(const key of [main,tail]){
      assert(lamps.recognition[key].optical);
      assert.equal(lamps.recognition[key].confidence,'high');
      assert(!Object.hasOwn(lamps.surfaces,key),'Never light the entire optical support');
      assert.notEqual(lamps.recognition[key].id,lamps.recognition[turn].id);
    }
    for(const key of [main,tail,turn])for(const p of lamps.points[key]){
      assert(p[0]*sign>0&&(key===main?p[1]>0:p[1]<0),key);
    }
  }
}
test('the grouped headlamp preview, light test, definition cache and all four render layers agree',
  {skip:!process.env.VW_EVIDENCE_GLB},async()=>{
  const A=require('../native3/assemble.cjs'),D=require('../native3/vehicle.cjs');
  const input=D.readInput(process.env.VW_EVIDENCE_GLB);
  const args={id:'vi_light_groups_qa',cabin:process.env.VW_EVIDENCE_CABIN||'suv',
    front:process.env.VW_EVIDENCE_FRONT||'+Z',rightHandDrive:false};
  const grouped=V.model.groupModel(V.model.parse(input.bytes),args);
  const setup={...args,bindings:grouped.bindings,reverseFaces:grouped.reverseFaces,grouping:grouped.grouping,
    appearance:'source',paintMode:'native',tires:'native'};
  const recipe={lampStyle:'surface',rearLampMode:'combined',lampSampling:'auto',lampSeparation:'auto',
    drlSurface:'switched',drlDensity:100,lampCovers:{mode:'assist'},lampTubes:'auto'};
  const fixtures=A.inspectFixtures(grouped.model,setup);
  const preview=fixtures.previewHeads(recipe,{}),run=fixtures.testLights(recipe,{});
  assert.equal(run.geometryOnly,false);
  checkCombined(run.lamps);
  checkCombined(fixtures.testLights({...recipe,lampMatch:{diodes:'off'}},{}).lamps,false);
  assert.deepEqual(preview.lamps.points,run.lamps.points);
  const expected=['headlight_l','headlight_r','taillight_l','taillight_r','indicator_lr','indicator_rr','brakelight_m1'].sort();
  assert.deepEqual([...new Set(run.emitters.map(p=>p.name))].sort(),expected);
  const {files,summary:t}=await A.build(input,{...setup,...recipe});
  const decode=name=>JSON.parse(new TextDecoder().decode(files[name]));
  checkCombined(t.lamps);
  for(const field of ['points','sources','parents','surfaces','recognition'])
    assert.deepEqual(run.lamps[field],t.lamps[field],field);
  L.verifySettings(decode('report.json').lamps,decode('settings.json'));
  const {plan}=require('../native3/definitions-lights.cjs');
  const defs=plan(t.lamps,t.plates,t.bones);
  assert.deepEqual(run.optics,defs.sources.map(({pose,format})=>({pose,preset:format[1]})));
  const bytes=k=>Buffer.from(files['definitions/'+t.id+'_'+k+'.zmt']);
  const checked=require('../native3/definitions.cjs').inspectDefinitions({
    main:bytes('vehicleinfo'),hull:bytes('hullinfo'),stream:bytes('vehicleinfostr')
  },t.id,{lamps:run.lamps,bones:t.bones,plates:t.plates,requireLights:true});
  assert.deepEqual(checked.lighting,t.definitions.lighting);
  for(const level of ['base','mid','hi']){
    const suffix=level==='base'?'':'_'+level;
    const data=files['models/'+t.id+suffix+'.zft'];
    const layout=V.native.fragment.layout(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
    const verified=L.verify(layout,t.bones,run.lamps,level);
    assert.deepEqual(verified,t.layers[level].lights);
    assert.equal(verified.controls,expected.length);assert.equal(verified.points,9);
    for(const layer of verified.layers)for(const [name,f] of Object.entries(t.lamps.opticalFaces)){
      assert.equal(layer.coverage[name].projectedMm2,f.projectedMm2);
      assert(layer.coverage[name].outlineMatch>99);
      if(f.perCell)assert.deepEqual(layer.coverage[name].diodes.map(r=>r.u),[2048,6144]);
    }
    assert.equal(layout.levels.length,level==='mid'?2:1);
    for(const draws of layout.levels){
      const enabled=new Set();
      for(const draw of draws){
        const bone=t.bones[layout.gpu.getUint16(draw.vb.fields[8].offset,true)];
        if(bone.lampControl)enabled.add(bone.name);
      }
      assert.deepEqual([...enabled].sort(),expected,level);
    }
  }
});
