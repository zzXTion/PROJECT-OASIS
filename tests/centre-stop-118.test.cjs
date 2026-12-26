'use strict';
// Optional VW_CENTRE_GLB can point at a complete high-stop GLB for a
// grouped, in-memory vehicle fit. Set VW_CENTRE_EXPECT=absent for a negative.
const test=require('node:test'),assert=require('node:assert/strict');
const {detect}=require('../native3/lamp-centre-stop.cjs');
const F=require('../native3/lamp-fitted.cjs'),{section}=require('../native3/lamp-areas.cjs');
const bounds=[-1,-2.4,-.8,1,2.4,.8],link='brakelight_m',control='brakelight_m1';
const near=(a,b)=>assert(Math.abs(a-b)<1e-6,a+' differs from '+b);
function sheet(id,{x=0,y=-2,z=.56,w=.28,h=.022,tilt=0,...props}={}){
  const positions=Float32Array.from([[-1,-1],[1,-1],[1,1],[-1,1]].flatMap(([a,b])=>
    [x+a*w/2,y+b*tilt/2,z+b*h/2]));
  return {id,link,positions,indices:Uint32Array.of(0,1,2,0,2,3),role:'车灯',name:'CHMSL',color:'#e51b26',
    alphaMode:'OPAQUE',uv:Float32Array.of(0,1,1,1,1,0,0,0),...props};
}
function setup(...parts){
  return {bounds,parts,children:[{name:link,role:'lamp',ids:parts.filter(p=>p.link===link).map(p=>p.id)}]};
}
const body=(id,values={})=>sheet(id,{y:-2.16,name:'Panel',link:'chassis',role:'车身',...values});
function fit(scene){
  const before=structuredClone(scene),result=detect(scene);
  assert.deepEqual(scene,before,'fitting must not rewrite the original surface, UVs or damage attachments');
  assert.deepEqual(detect(scene),result);
  assert(result);
  const {fill:f}=result;
  assert.equal(result.link,link);
  assert(f.positions instanceof Float32Array&&f.normals instanceof Float32Array&&f.lampUV instanceof Float32Array);
  assert(f.indices instanceof Uint32Array&&f.faces*3===f.indices.length);
  assert.equal(f.positions.length,f.normals.length);
  assert.equal(f.stations.length*3,f.positions.length);
  assert.equal(f.lampUV.length,f.stations.length*2);
  assert(f.stations.every(s=>s===0)&&f.lampUV.every(Number.isFinite));
  assert.equal(f.points.length,1);
  assert(f.indices.some(j=>f.points[0].every((x,k)=>x===f.positions[3*j+k])));
  for(let i=0;i<f.normals.length;i+=3){
    const n=f.normals.subarray(i,i+3);
    assert(n[1]<-.34);near(Math.hypot(...n),1);
  }
  const mesh=section(control,f,42,(i,n)=>Math.round((i+.5)*8192/n));
  assert(mesh.lampU.every(v=>v===4096));
  assert.equal(mesh.bone,42);assert.equal(mesh.lampName,control);
  assert.equal(f.areaMm2,F.measure(f.positions,f.indices).areaMm2);
  return result;
}
test('one centred station survives the GPU mesh section, with source UV interpolation and no gap bridging',()=>{
  const p=sheet('bar',{name:'Break_Light',color:'#414141',imageIndex:3,tilt:.008});
  const {fill:f}=fit(setup(p));
  const [x,y,z]=f.points[0];near(x,0);near(z,.56);
  assert(y< -2&&y> -2.002);
  const j=f.indices.find(i=>f.points[0].every((v,k)=>v===f.positions[3*i+k]));
  near(f.lampUV[2*j],.5);near(f.lampUV[2*j+1],.5);
  assert.equal(F.measure(f.positions,f.indices).projectedMm2,6160);
  const double=sheet('shell');
  double.indices=Uint32Array.of(0,2,1,0,3,2,0,1,2,0,2,3);
  const full=fit(setup(double));
  assert.equal(full.fill.areaMm2,6160);
});
test('high stop emitter wins over a cover and backing on the same joint, regardless of list order',()=>{
  const cover=sheet('lens',{y:-2.005,alphaMode:'BLEND',coverRole:'cover',sourceLens:true});
  const black=sheet('recess',{y:-1.996,material:'blackhole',color:'#050505'});
  const red=sheet('signal',{lampEmitter:true,material:'emitter'});
  const low=sheet('base',{z:-.48,name:'Brake_Light'});
  for(const parts of [[red,cover,black,low],[low,black,red,cover]])assert.equal(fit(setup(...parts)).id,'signal');
  assert.equal(detect(setup(red,sheet('other',{lampEmitter:true}))),undefined,'ambiguous tie');
});
test('anonymous, narrow, high red emissive material requires physical and lighting evidence',()=>{
  const p=sheet('unnamed',{name:'',lampEmitter:true,uv:null});
  assert.equal(fit(setup(p)).id,p.id);
  for(const change of [{color:'#ffffff'},{lampEmitter:false},{role:'车身'},{lampEmitter:false,color:'#ff0000'}])
    assert.equal(detect(setup({...p,...change})),undefined);
});
test('vertical stop behind a partially blocking wing addresses a visible spot without raising the geometry',()=>{
  const p=sheet('vertical',{w:.015,h:.14,tilt:.055,lampEmitter:true});
  const wing=body('spoiler',{w:.5,h:.047});
  const {fill:f}=fit(setup(p,wing));
  assert(Math.abs(f.points[0][2]-.56)>.0235);
  assert(f.positions.every((v,i)=>i%3!==1||v>-2.04));
  assert(!detect(setup(p,body('opaque',{w:.5,h:.14}))));
  assert(!detect(setup({...p,name:'signal'})));
});
test('no centre assignment for an occluded, offset, low, front, broad, disconnected or sideways surface',()=>{
  assert(!detect(setup(sheet('hidden'),body('block'))));
  for(const change of [{x:.1},{y:1.82},{y:-.2},{z:-.25},{w:1.62},{w:.06,h:.05},{tilt:.21}])
    assert(!detect(setup(sheet('bad',change))));
  const pair=sheet('left',{x:-.17,w:.18}),other=sheet('right',{x:.17,w:.18});
  pair.positions=Float32Array.of(...pair.positions,...other.positions);
  pair.indices=Uint32Array.of(...pair.indices,...other.indices.map(i=>i+4));
  assert(!detect(setup(pair)));
});
test('manual exclusions, mount membership and invalid geometry fail closed',()=>{
  const p=sheet('candidate',{lampEmitter:true});
  for(const props of [{coverRole:'exclude'},{coverRole:'housing'},{edit:{hidden:true}},{link:'chassis'},
    {sourceLens:true},{mirrorLens:true},{lampDuplicate:true},{alphaMode:'MASK'},{nativePaint:true},{role:'车标'},
    {indices:[0,1,500]},{indices:[]},{positions:[NaN]}])assert(!detect(setup({...p,...props})));
  assert(!detect({...setup(p),children:[]}));
  assert(!detect({...setup(p),children:[{name:link,role:'lamp',ids:['elsewhere']}]}));
  assert(!detect({parts:[p],bounds:[0,0,0,1,0,1]}));
});
test('relative height and width adapt to size and origin, unused vertices cannot change the fit',()=>{
  const original=sheet('stop',{name:'高位制动灯',w:.18,h:.016});
  const move=(value,j)=>.65*value+[.31,.17,-.12][j%3];
  const p={...original,positions:Float32Array.of(...original.positions.map(move),50,80,30)};
  const scene={...setup(p),bounds:bounds.map(move)};
  const {fill}=fit(scene);
  near(fill.points[0][0],move(0,0));near(fill.points[0][2],move(.56,2));
  assert(!detect(setup(sheet('pin',{w:.012,h:.002}))));
  assert(!detect(setup(sheet('thin',{h:.00015}))));
  assert(!detect(setup(sheet('low',{z:.1}))));
});
for(const material of ['rear_bumper','sideMarker','reflector','backing_housing','rear_wing',
  'spoiler','glass','badge','emblem','反光片','车标','尾翼','倒车灯','后雾灯'])
  test('reject centre lookalike '+material,()=>{
    assert(!detect(setup(sheet('misleading',{material,lampEmitter:true}))));
  });
test('fitted output obeys existing stop enablement, author overrides and budget',()=>{
  const scene=setup(sheet('real'));
  function attach(options={},spec={}){
    const lamps={style:'surface',parents:{taillight_l:'taillightcase_l'},sources:{taillight_l:'model'},
      points:{taillight_l:[[0,-1,.1]]},sharedBrake:true,...options};
    F.attach(lamps,scene,spec);F.verify(lamps,spec);
    return lamps;
  }
  const plan=attach();
  assert.equal(plan.centreStop.id,'real');
  assert.equal(plan.parents[control],link);
  assert.equal(plan.points[control].length,1);
  assert(!attach({style:'dots'}).centreStop);
  assert(!attach({sharedBrake:false}).centreStop);
  assert(!attach({points:{taillight_l:[]}}).centreStop);
  assert(!attach({fills:{other:{faces:12000}}}).centreStop);
  assert(!attach({},{extraJoints:{[control]:{}}}).centreStop);
});
test('grouped GLB retains its high lamp source and one physically visible stop control',
  {skip:!process.env.VW_CENTRE_GLB},()=>{
    const V=require('../native3/workshop.cjs'),D=require('../native3/vehicle.cjs');
    const input=D.readInput(process.env.VW_CENTRE_GLB);
    const args={id:'vi_stop_probe',front:process.env.VW_CENTRE_FRONT||'+Z',cabin:process.env.VW_CENTRE_CABIN||'suv'};
    const {model,grouping,bindings,reverseFaces}=V.model.groupModel(V.model.parse(input.bytes),args);
    const m=D.vehicle(input,{...args,grouping,bindings,reverseFaces,lampStyle:'surface',rearLampMode:'combined',
      lampSeparation:'auto',lampCovers:{mode:'assist'},lampTubes:'auto',drlSurface:'switched'});
    const actual=detect({parts:m.parts,bounds:m.bounds,children:m.damageParts,model});
    if(process.env.VW_CENTRE_EXPECT==='absent'){
      assert(!actual);assert(!m.lamps.centreStop);return;
    }
    assert(actual);
    assert(m.parts.some(p=>p.id===actual.id&&p.link===link));
    assert.equal(m.lamps.centreStop?.id,actual.id);
    assert.equal(m.lamps.parents[control],link);
    assert.equal(m.lamps.points[control].length,1);
    assert.deepEqual(m.lamps.points[control],actual.fill.points);
  });
