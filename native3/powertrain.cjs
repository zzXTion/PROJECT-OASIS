'use strict';
// Powertrain fields on the game's 1.0.2.1 PSIN handling catalogue. Tables and
// addresses are local to each authored vehicle, never references to stock cars.
const assert=require('node:assert/strict'),defs=require('./profiles.json');
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const between=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
const {fround}=Math;
const ratio=v=>between(v,.1,15);
const fields=['powerKw','maxRpm','torqueCurve','gearRatios','reverseRatio','finalDrive','driveBiasFront'];
const curveStride=20;
const linear=1; // e9464157: INTERPOLATION_LINEAR, stock auto tangents = 0
// Passenger-car audio roots with an electric motor, no combustion module,
// and the native electric car effects. A legacy ICE job can still audition
// any listed sound without implicitly changing its transmission.
const electricSounds=Object.freeze(['neon','raiden']);
function validateEffects(spec){
  if(spec.engineType!=='ev'){
    assert(spec.exhaustVfx!=='electric','仅电动车可使用电动特效。');
    return;
  }
  assert(electricSounds.includes(spec.audioName)||
    (spec.stockHandlingId!==undefined&&spec.audioName===spec.stockHandlingId&&
      require('./stock-power.cjs').car(spec.stockHandlingId).type==='ev'),'请选择电动车声浪。');
  assert((spec.turbo??0)===0&&(spec.exhaustEffect??'default')==='default'&&spec.exhaustVfx==='electric',
    '电动车不支持涡轮或回火。');
}
const gearsError='前进挡数须为 1–10，前进挡和倒挡齿比须为 0.1–15。';
const curveError='扭矩曲线需要 3–32 个点，首点为零，转速递增至最高转速，扭矩比例为 0–1 且不能全为零。';
function validate(p){
  assert(p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).every(k=>fields.includes(k)),
    '动力设置包含未知字段。');
  const {powerKw,maxRpm,torqueCurve,gearRatios,reverseRatio,finalDrive=-1,driveBiasFront}=p;
  assert(between(powerKw,10,3000),'发动机功率须为 10–3000 kW。');
  assert(between(maxRpm,2000,16000),'最高转速须为 2000–16000 rpm。');
  assert(between(driveBiasFront,0,1),'前轮动力比例须为 0–1。');
  assert(finalDrive===-1||between(finalDrive,.5,10),'终传比须为 -1 或 0.5–10。');
  assert(Array.isArray(gearRatios)&&between(gearRatios.length,1,10)&&ratio(reverseRatio)&&
    Array.from(gearRatios).every(ratio),gearsError);
  assert(Array.isArray(torqueCurve)&&between(torqueCurve.length,3,32),curveError);
  let prev=-1,nonzero=false;
  for(const point of torqueCurve){
    assert(Array.isArray(point)&&point.length===2,curveError);
    const [rpm,y]=point;
    assert(between(rpm,0,maxRpm)&&between(y,0,1)&&fround(rpm)>prev,curveError);
    if(prev===-1)assert(rpm===0&&y===0,curveError);
    prev=fround(rpm);
    if(fround(y)>0)nonzero=true;
  }
  assert(nonzero&&torqueCurve.at(-1)[0]===maxRpm,curveError);
  // A text input can yield -0. JSON always restores +0, so do not write a
  // sign bit on zero that would then prevent an exact garage replay.
  const result={powerKw,maxRpm,torqueCurve:Array.from(torqueCurve,([x,y])=>[x||0,y||0]),gearRatios:Array.from(gearRatios),
    reverseRatio,finalDrive,driveBiasFront:driveBiasFront||0};
  assert(Number.isFinite(multiplier(result)),curveError);
  return result;
}
// P[kW] = T[N m] * rpm * 2π / 60000. The torque table stores ratios,
// not kW. Scale its native fEngineTorqueMultiplier for the requested peak
// power. Account for an interior maximum between two falling samples.
// Use exactly the f32 coordinates that will reach the native table.
function powerFactor(curve){
  let peak=0,x=0,y=0;
  for(const point of curve){
    const u=fround(point[0]),v=fround(point[1]);
    peak=Math.max(peak,u*v);
    if(v<y){
      const slope=(v-y)/(u-x),at=(x-y/slope)/2;
      if(at>x&&at<u)peak=Math.max(peak,at*(y+slope*(at-x)));
    }
    x=u;y=v;
  }
  return peak*(2*Math.PI/60000);
}
const multiplier=p=>fround(p.powerKw/powerFactor(p.torqueCurve));
// The reverse gear is a negative first entry, followed by the forward
// gears. The second list at +200 is a different fixed-size tuning table.
function lengths(p){
  return p?{gears:4*(1+p.gearRatios.length),curve:curveStride*p.torqueCurve.length}:{};
}
function count(d,at,min,max){
  const n=d.getUint16(at,true);
  assert(n>=min&&n<=max&&d.getUint16(at+2,true)===n,'invalid powertrain list size');
  return n;
}
// Recovery needs lengths before walking the next car. Both headers live in
// fixed-width pools (111 and 13) independent of the two variable lists.
function readLengths(b,start){
  return {gears:4*count(view(b[111]),start[111]+192,2,11),
    curve:curveStride*count(view(b[13]),start[13]+40,3,32)};
}
function write(b,slots,p){
  const motor=view(b[93]),engine=view(b[13]),curve=view(b[118]),box=view(b[111]),gears=view(b[16]);
  motor.setFloat32(slots[93].off+32,multiplier(p),true);
  engine.setUint32(slots.engine.off+24,linear,true);
  engine.setUint32(slots.engine.off+40,0x10001*p.torqueCurve.length,true);
  for(const [i,[rpm,t]] of p.torqueCurve.entries()){
    const pos=slots.curve.off+i*curveStride;
    curve.setFloat32(pos,rpm,true);curve.setFloat32(pos+4,t,true);
  }
  box.setUint32(slots[111].off+192,0x10001*(1+p.gearRatios.length),true);
  box.setFloat32(slots[111].off+216,p.finalDrive,true);
  gears.setFloat32(slots.gears.off,-p.reverseRatio,true);
  p.gearRatios.forEach((r,i)=>gears.setFloat32(slots.gears.off+4*(i+1),r,true));
  // fDriveBias in the driver controller. Stock fDriveBiasFront and
  // fDriveBiasRear in pool 111 are both zero even on AWD vehicles.
  view(b[86]).setFloat32(slots[86].off+96,p.driveBiasFront,true);
}
// Find short decimal settings that reproduce the same float on a subsequent
// garage merge, including UI values on the endpoints of the allowed ranges.
function recover(v,scale=1){
  const estimate=v*scale;
  if(!Number.isFinite(estimate))throw Error('invalid powertrain float');
  for(let n=1;n<=10;n++){
    const x=Number(estimate.toPrecision(n));
    if(fround(x/scale)===v)return x;
  }
  return estimate;
}
function read(b,off){
  const box=view(b[111]),gears=view(b[16]),curve=view(b[118]),engine=view(b[13]);
  const n=count(box,off[111]+192,2,11),m=count(engine,off.engine+40,3,32);
  // Automatic/legacy curves use the original cubic interpolation. Their
  // entire profile is checked against the original recipe by verify().
  const interpolation=engine.getUint32(off.engine+24,true);
  if(interpolation===defs.engine.words[24])return;
  assert.equal(interpolation,linear,'invalid powertrain interpolation');
  const torqueCurve=Array.from({length:m},(_,i)=>[0,4].map(d=>recover(curve.getFloat32(off.curve+i*curveStride+d,true))));
  const powerKw=recover(view(b[93]).getFloat32(off[93]+32,true),powerFactor(torqueCurve));
  return validate({powerKw,maxRpm:torqueCurve.at(-1)[0],torqueCurve,
    gearRatios:Array.from({length:n-1},(_,i)=>recover(gears.getFloat32(off.gears+4*(i+1),true))),
    reverseRatio:-recover(gears.getFloat32(off.gears,true)),finalDrive:recover(box.getFloat32(off[111]+216,true)),
    driveBiasFront:recover(view(b[86]).getFloat32(off[86]+96,true))});
}
function verify(b,off,p){
  const box=view(b[111]),gears=view(b[16]),curve=view(b[118]);
  const n=count(box,off[111]+192,2,11),m=count(view(b[13]),off.engine+40,3,32);
  assert.equal(n,p.gearRatios.length+1);assert.equal(m,p.torqueCurve.length);
  assert.equal(view(b[13]).getUint32(off.engine+24,true),linear);
  assert.equal(box.getFloat32(off[111]+216,true),fround(p.finalDrive));
  assert.equal(view(b[86]).getFloat32(off[86]+96,true),fround(p.driveBiasFront));
  for(const [i,x] of [-p.reverseRatio,...p.gearRatios].entries())
    assert.equal(gears.getFloat32(off.gears+4*i,true),fround(x));
  const points=[];
  for(let i=0;i<m;i++){
    const at=off.curve+i*curveStride;
    const point=[curve.getFloat32(at,true),curve.getFloat32(at+4,true)];
    assert.equal(point[0],fround(p.torqueCurve[i][0]));
    assert.equal(point[1],fround(p.torqueCurve[i][1]));
    for(const delta of [8,12,16])assert.equal(curve.getUint32(at+delta,true),0);
    points.push(point);
  }
  assert.equal(points.at(-1)[0],fround(p.maxRpm));
  const kw=powerFactor(points)*view(b[93]).getFloat32(off[93]+32,true);
  assert(Math.abs(kw-p.powerKw)<=p.powerKw*1e-6,'powertrain peak power mismatch');
}
module.exports={validate,lengths,readLengths,write,verify,read,multiplier,recover,electricSounds,validateEffects};
