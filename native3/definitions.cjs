'use strict';
// Experimental minimal vehicle definitions. No game paths or per-car templates.
const assert=require('node:assert/strict');
const {vise:V}=require('./workshop.cjs');
const {Dictionary,inspect,u,q,f,words,floats,array,hex}=require('./definitions-prd.cjs');
const {makeHull,checkHull}=require('./definitions-hull.cjs');
const {types,enums}=require('./definitions-schema.cjs');
const {colours}=require('./palette-colours.cjs');
const {writePreset,readPreset}=require('./definitions-tyres.cjs');
const plates=require('./plates.cjs');
const lightDefs=require('./definitions-lights.cjs');
const CAR='e59aa857',SPEC='78814510',PRESET='fc1c7000',VARIANT='51019114',PART='0caef606',MOUNT='77f2b89e',STREAM='f14244fd';
const key=name=>parseInt(V.metaKey(name),16),hash=name=>BigInt('0x'+V.hashId(name));
// Built-in vehicle effect sets. The last key is shared by Comet7, Emerus
// and Thrax on this game build. Selection does not force a backfire event.
const vfxSets=Object.freeze({...require('./stock-power.cjs').vfxSets,standard:key('vfxvehicleinfo_car'),sports:key('vfxvehicleinfo_car_sports'),performance:0x4b107d74,
  electric:0x7803df94}); // native electric passenger cars, 1.0.2.1
function effectKey(choice='sports'){
  assert(typeof choice==='string'&&Object.hasOwn(vfxSets,choice),'invalid exhaust effect set');
  return vfxSets[choice];
}
const stockKeys=new Set(globalThis.VW.stock.ids.map(key));
const defaultLayout=0x8b20ea40; // shared by 21 indexed coupe/sport records
const paintKeys=new Set(colours.map(c=>c.key));
const bodyFinish=0xe0dc4c3a,atlasFinish=0x9ff7793e;
function colourOptions({paintKey=0,atlasSurface=false}){
  assert(paintKey===0||paintKeys.has(paintKey),'unknown shared paint key');
  assert(typeof atlasSurface==='boolean','atlasSurface must be boolean');
  const out={};
  if(paintKey)out.paintKey=paintKey;
  if(atlasSurface)out.atlasSurface=true;
  return out;
}
function k32(input){
  const n=typeof input==='string'&&/^(0x)?[a-f0-9]{8}$/i.test(input)?parseInt(input,16):input;
  assert(Number.isInteger(n)&&n>0&&n<0xffffffff,'expected a non-reserved uint32 key');return n;
}
function names(id){
  assert(V.validId(id)&&!V.reservedId(id),'private non-stock ID required');
  const result={owner:hash(id),model:key(id)};
  const seen=new Set();
  for(const suffix of ['base_spec','factory','preset','chassis','main_mount','palette','finish','label','front','side','rear']){
    const k=k32(key(id+'_'+suffix));
    assert(k!==result.model&&!stockKeys.has(k)&&!seen.has(k));seen.add(k);result[suffix]=k;
  }
  return result;
}
function checkedField(type,name,at,mode) {
  assert(types[type].fields.some(([n,p,t])=>n===V.metaKey(name)&&p===at&&t===hex(mode)),name+' field');
}
for(const [name,offset,type] of [
  ['modelName',8,0x42],['txdName',40,0x42],['handlingId',172,0x4a],['gameName',176,0x4a],
  ['vehicleMakeName',180,0x4a],['audioNameHash',252,0x4a],['layout',256,0x4a],['vfxInfoName',344,0x4a],
  ['wheelScale',392,0x21],['wheelScaleRear',396,0x21],['type',560,0x62],['plateType',564,0x62],['vehicleClass',568,0x62]
])checkedField(CAR,name,offset,type);
for(const [id,name] of ['FRONT_AND_BACK_PLATES','FRONT_PLATES','BACK_PLATES','NONE'].entries())
  assert(enums.acaf8d56.fields.some(([v,k])=>v===id&&k===V.metaKey('VPT_'+name)),'plate type enum');
for(const [type,name,offset] of [[SPEC,'gameName',12],[SPEC,'handling',32],[PRESET,'handling',16],
  [VARIANT,'handling',20],[VARIANT,'spec',16],[PART,'slot',12]])checkedField(type,name,offset,0x4a);
function modelOptions(input){
  const {id,layoutKey=defaultLayout,handlingKey=key(id),audioName='',wheelScale=.265,wheelScaleRear=wheelScale,vehicleClass=7,nativeTires=false}=input;
  assert(!('donor' in input)&&!('referenceVehicle' in input),'donor selection is not supported');
  const n=names(id);
  const handle=k32(handlingKey);
  assert(!stockKeys.has(handle),'stock handling key is not independent');
  assert(audioName===''||V.validId(audioName),'invalid audio name');
  assert(wheelScale>.05&&wheelScale<1&&wheelScaleRear>.05&&wheelScaleRear<1);
  assert(enums['320e22c4'].fields.some(([v])=>v===vehicleClass)&&vehicleClass>=0);
  const plateType=input.plates?plates.plateType(input.plates):2;
  return {id,n,handling:handle,layout:k32(layoutKey),audio:audioName?key(audioName):0,
    wheelScale,wheelScaleRear,vehicleClass,nativeTires,plateType,gamePlates:!!input.plates&&plateType!==3,
    lighting:lightDefs.plan(input.lamps,input.plates),exhaustVfx:input.exhaustVfx,
    exhaustEffect:input.exhaustEffect??'default',turbo:input.turbo??0,...colourOptions(input)};
}
function mainData({id,n,handling,layout,audio,wheelScale,wheelScaleRear,vehicleClass,nativeTires=false,
  plateType,gamePlates=false,lighting,turbo=0,exhaustVfx,exhaustEffect='default'}) {
  // Keep the directory order shared by all 98 checked 1.0.2.1 dictionaries.
  const d=new Dictionary('main'),reg=lighting?d.row(lightDefs.REG):null,part=d.row(PART),mount=d.row(MOUNT),variant=d.row(VARIANT),
    preset=d.row(PRESET),spec=d.row(SPEC),car=d.row(CAR);
  const strings=d.add(0x10,Buffer.from(id+'\0\0','ascii'));
  q(car,8,strings.slot);q(car,40,(id.length+1)*0x100000+strings.slot);
  // Scalar defaults shared by multiple cars. Do not seed any pointer from a sample.
  for(const [offset,value] of [
    [112,0x030cde2c],[120,1],[160,128],[168,1],[172,handling],[176,n.model],
    [184,0x1dc2fbad],[192,5],[196,0x3adb3357],[200,0x3adb3357],[224,0x3adb3357],
    [232,0x44eddbaf],[252,audio],[256,layout],[328,0xee911a2b],[344,effectKey(exhaustVfx)],[348,0x412da645],
    [368,0x10101],[472,0xa14],[520,100],[540,0x10000000],[544,0x2000],
    [560,0],[564,plateType],[568,vehicleClass],[720,0x5a35c197],[920,1]
  ])u(car,offset,value);
  f(car,332,1);
  floats(car,392,[wheelScale,wheelScaleRear,-1,0,.3,0,1,0,1,.6,1,-.5,1,15]);
  floats(car,448,[15,30,60,120,500,350]);
  floats(car,476,[1000,1,0,.9,1,.7,2.7,1,1,1]);
  f(car,752,1);f(car,816,-1);f(car,1012,2);f(car,1020,.35);f(car,1028,-1);f(car,1032,1);
  floats(car,1040,[1,1,1,1]);
  words(spec,8,[n.base_spec,n.model,1,n.label]);q(spec,24,n.owner);u(spec,32,handling);u(spec,104,1);
  words(preset,8,[n.preset,n.base_spec,handling]);q(preset,24,n.owner);u(preset,80,1);u(preset,232,0xffff0000);
  words(variant,8,[n.factory,0,n.base_spec,handling]);u(variant,64,1);
  // Every sampled chassis starts its mount list with its own base ZFT.
  // The streaming component table supplies the other two model names.
  words(part,8,[n.chassis,key('chassis')]);
  u(mount,8,n.main_mount);q(mount,32,n.owner);u(mount,40,0x01ff0000);
  const selected=writePreset(d,preset,n.chassis,nativeTires,gamePlates?plateType:3,turbo,exhaustEffect);
  const hashLists=[
    [car,64,[n.front,n.side,n.rear]],[car,80,[0x69697274,0x03ec44ac]],[car,96,[0x5337d41e]],
    [spec,40,[n.chassis]],[spec,56,[0xc57180a4,0x0270ef54,0x1b2f0d15,0x844cb916,...(turbo?[0x0f5295ed]:[])]],
    [spec,72,[0x9f1a2aa1,0x6671c8a4]],[spec,168,[key('chassis')]],
    [part,32,[n.main_mount]],[variant,32,selected],
    [preset,64,[0x5595783e]]
  ];
  lightDefs.write(d,id,reg,part,spec,lighting,hashLists);
  const ids=d.add(0x4a,4*hashLists.reduce((total,[,,list])=>total+list.length,0));
  let offset=0;
  for(const [target,at,values] of hashLists){
    array(target,at,values.length,ids.slot+offset*0x100000);
    words(ids.b,offset,values);offset+=4*values.length;
  }
  return d.finish();
}
function streamData({n,paintKey,atlasSurface}) {
  const d=new Dictionary('stream'),r=d.row(STREAM);
  const a=d.add('8b464cf4',64),b=d.add('578f6a03',40);
  const paints=d.add('3d9aef8b',256*12),surfaces=d.add('f5908771',256*36);
  const toggles=d.add('b5feb11f',256*6);
  // Preserve the initial 256 legacy slots. The short optional colour index pools were
  // absent on 17 of 98 samples; no per-vehicle livery records are required here.
  for(let i=0;i<256;i++){
    words(paints.b,12*i,[0x2a13d29a,0xbbe2b9fd,0xe4df46d5]);
    words(surfaces.b,36*i,[0x5bc39423,0x3c003c00,0x3c003c00,0x44d6c4d9,0x1086d3d7,0x1086d3d7,0x8f727655,0x8f727655,0]);
  }
  // The first paint word is a shared colour key. The matching finish also
  // distinguishes an explicit black paint from an untouched legacy palette.
  if(paintKey){
    u(paints.b,0,paintKey);
    words(surfaces.b,0,[bodyFinish,0x3c003c00,0x3c003c00,0x40063f4f,0x7b84483e,0x86f572f3,0xea6ba34b,0x8f727655,0]);
  }
  // The exterior enamel selector in 24-badge-materials.js. The complete
  // combination below was shared by 69 of 98 independent VST dictionaries.
  if(atlasSurface){
    u(paints.b,120*12,0x42725904);
    u(surfaces.b,120*36,atlasFinish);
  }
  array(a.b,0,256,paints.slot);words(a.b,48,[n.palette,n.finish]);
  array(b.b,0,256,surfaces.slot);u(b.b,32,n.finish);
  q(r,8,n.owner);u(r,16,0x100);array(r,24,1,a.slot,true);array(r,40,1,b.slot,true);array(r,56,256,toggles.slot);
  words(r,104,[0x3f000000,0x1000000]);
  floats(r,112,[1,1.8,1,4,0,0,0,0,1.1,1.1,1.1,1.1,.2,-1,-1,-1,-1,-1]);
  return d.finish();
}
function inspectColours(s,n){
  const slot=s.byTag[STREAM];assert.equal(s.rows.length,1);assert.equal(s.rows[0].tag,STREAM);
  assert.equal(slot.readBigUInt64LE(8),n.owner);
  const a=s.list(slot,24,true,'8b464cf4'),b=s.list(slot,40,true,'578f6a03');
  assert.equal(a.readUInt32LE(48),n.palette);assert.equal(a.readUInt32LE(52),n.finish);assert.equal(b.readUInt32LE(32),n.finish);
  const paints=s.list(a,0,false,'3d9aef8b'),surfaces=s.list(b,0,false,'f5908771');
  assert.equal(paints.length,256*12);
  assert.equal(surfaces.length,256*36);
  assert.equal(s.list(slot,56,false,'b5feb11f').length,256*6);
  return colourOptions({paintKey:surfaces.readUInt32LE(0)===bodyFinish?paints.readUInt32LE(0):0,
    atlasSurface:surfaces.readUInt32LE(120*36)===atlasFinish});
}
// A garage thumbnail has just the stream dictionary. Check the same owner
// and canonical palette as registration before accepting an explicit tint.
function garagePaint(bytes,id){
  assert(bytes instanceof ArrayBuffer||bytes instanceof Uint8Array);
  assert(bytes.byteLength>0&&bytes.byteLength<=1024*1024);
  const stream=Buffer.from(bytes),n=names(id),options=inspectColours(inspect('stream',stream),n);
  assert(streamData({n,...options}).equals(stream),'noncanonical paint dictionary');
  return colours.find(c=>c.key===options.paintKey)?.rgb;
}
function inspectDefinitions({main,hull,stream},id,context) {
  const n=names(id),m=inspect('main',main),s=inspect('stream',stream);
  const car=m.byTag[CAR],spec=m.byTag[SPEC],preset=m.byTag[PRESET],variant=m.byTag[VARIANT],part=m.byTag[PART];
  const mount=m.byTag[MOUNT];
  const lighting=lightDefs.decode(m,id,part,spec,context);
  const order=[PART,MOUNT,VARIANT,PRESET,SPEC,CAR];
  if(lighting)order.unshift(lightDefs.REG);
  assert.deepEqual(m.rows.map(row=>row.tag),order);
  const chars=m.byTag['00000010'];
  assert(chars.equals(Buffer.from(id+'\0\0')));
  for(const [i,off] of [[8,0],[40,id.length+1]])assert.equal(m.resolve(car.readBigUInt64LE(i),1,'00000010').offset,off);
  const handling=k32(car.readUInt32LE(172)),layout=k32(car.readUInt32LE(256)),audio=car.readUInt32LE(252);
  assert(!stockKeys.has(handling));assert.equal(car.readUInt32LE(176),n.model);
  for(const row of [spec,preset])assert.equal(row.readBigUInt64LE(24),n.owner);
  for(const [row,p,value] of [[spec,8,n.base_spec],[spec,12,n.model],[spec,32,handling],
    [preset,8,n.preset],[preset,12,n.base_spec],[preset,16,handling],[variant,8,n.factory],
    [variant,16,n.base_spec],[variant,20,handling],[part,8,n.chassis],[part,12,key('chassis')],
    [mount,8,n.main_mount],[mount,40,0x01ff0000]]){
    assert.equal(row.readUInt32LE(p),value,'private record link mismatch at '+p);
  }
  const tyreOptions=readPreset(m,preset,variant,n.chassis,car.readUInt32LE(564));
  for(const [b,p,k] of [[spec,40,n.chassis],[spec,168,key('chassis')],[part,32,n.main_mount]]){
    const ids=m.list(b,p,false,'0000004a');assert.equal(ids.length,4);assert.equal(ids.readUInt32LE(0),k);
  }
  assert.equal(mount.readBigUInt64LE(32),n.owner,'chassis mount must select this model');
  const options=inspectColours(s,n);
  const plateType=car.readUInt32LE(564);
  const exhaustVfx=Object.keys(vfxSets).find(key=>vfxSets[key]===car.readUInt32LE(344));
  assert(exhaustVfx,'unknown native exhaust effect set');
  assert(plateType<=3,'invalid plate type');
  if(lighting)assert.equal(lightDefs.report(lighting).plateLights,Number(!!tyreOptions.gamePlates&&[0,2].includes(plateType)),
    'plate lamp disagrees with rear plate selection');
  const profile={id,n,handling,layout,audio,plateType,lighting,exhaustVfx,...options,...tyreOptions,wheelScale:car.readFloatLE(392),wheelScaleRear:car.readFloatLE(396),vehicleClass:car.readUInt32LE(568)};
  assert(profile.wheelScale>.05&&profile.wheelScale<1&&profile.wheelScaleRear>.05&&profile.wheelScaleRear<1);
  assert(enums['320e22c4'].fields.some(([v])=>v===profile.vehicleClass)&&profile.vehicleClass>=0);
  assert(mainData(profile).equals(main)&&streamData(profile).equals(stream),'noncanonical metadata payload');
  const envelope=checkHull(inspect('hull',hull),n.owner);
  return {id,owner:V.hashId(id),gameName:hex(n.model),handlingKey:hex(handling),layoutKey:hex(layout),audioKey:hex(audio),
    vehicleClass:profile.vehicleClass,wheelScale:profile.wheelScale,wheelScaleRear:profile.wheelScaleRear,...options,...tyreOptions,
    // Older bundles wrote 2 and omitted this report field.
    ...(plateType===2?{}:{plateType}),
    ...(exhaustVfx==='sports'?{}:{exhaustVfx}),
    ...(lighting?{lighting:lightDefs.report(lighting)}:{}),
    mainRecords:m.rows.length,chassisOwner:mount.readBigUInt64LE(32).toString(16).padStart(16,'0'),streamRecords:s.rows.length,hull:envelope,privateLinks:true,structuralReadback:true,
    inGameVerified:false,installable:false};
}
function buildDefinitions(input) {
  const profile=modelOptions(input);
  const {hull,samples,observedCells}=makeHull({owner:profile.n.owner,bounds:input.bounds,points:input.points});
  const main=mainData(profile),stream=streamData(profile);
  const report=inspectDefinitions({main,hull,stream},input.id,{lamps:input.lamps,plates:input.plates,requireLights:true});
  assert.equal(report.layoutKey,hex(profile.layout));assert.equal(report.handlingKey,hex(profile.handling));
  return {main,hull,stream,report:{...report,...(input.plates?{plateType:profile.plateType}:{}),samples,observedCells,source:samples?'grid-from-points':'box-only',
    limitations:['Empty LSNS namespace list is unverified at startup.',profile.nativeTires?
      'Shared tyre, sidewall and tread references. Fit with source rims needs in-game verification.':
      'One local chassis mount, no separately streamed wheel kits.',
      ...(profile.lighting?['Light actions and source transforms checked offline. Runtime illumination requires in-game verification.']:[]),
      'Hull heights and patch weights are estimated. This resource does not replace ZFT collision.',
      'Shared animation layout and handling registration require separate runtime verification.']}};
}
module.exports={buildDefinitions,inspectDefinitions,garagePaint};
