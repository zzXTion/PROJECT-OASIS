'use strict';
// The base handling key is the car definition's actual reference. Some
// models point to a different key or to an empty subclass (e.g. blazer4).
// Numeric samples are for the bench and mass calculation only. The game
// reads the donor's own curves, transmission and chassis from its catalogue.
const assert=require('node:assert/strict');
const cars=require('./stock-power.json').map(x=>Object.freeze({...x,gears:x.gearRatios.length,parent:parseInt(x.key,16)}));
const byId=new Map(cars.map(c=>[c.id,c])),byParent=new Map(cars.map(c=>[c.parent,c]));
assert(byId.size===cars.length&&byParent.size===cars.length,'Duplicate base handling reference');
function car(id){
  const c=byId.get(id);
  assert(c,'请选择受支持的陆地四轮原车。');
  return c;
}
function inherit(spec){
  const c=car(spec.stockHandlingId);
  const values={stockHandlingId:c.id,massKg:c.massKg,...(c.type==='ev'?{engineType:'ev'}:{})};
  assert(spec.massKg===undefined||spec.massKg===c.massKg,'原车模式的车重与原始记录不一致。');
  assert(spec.engineType===undefined||spec.engineType===c.type,'原车动力类型不一致。');
  return {parent:c.parent,values};
}
const vfxKeys={'89dfe45c':'standard','4edaddfb':'sports','4b107d74':'performance','7803df94':'electric'};
const effectName=c=>vfxKeys[c.vfx]||'stock_'+c.vfx;
const vfxSets=Object.fromEntries(cars.filter(c=>!vfxKeys[c.vfx]).map(c=>[effectName(c),parseInt(c.vfx,16)]));
function settings(id,audioName=id){
  const c=car(id),ev=c.type==='ev',exhaustVfx=ev?'electric':effectName(c);
  return {stockHandlingId:id,massKg:c.massKg,engineType:c.type,audioName,turbo:0,exhaustVfx,
    exhaustEffect:!ev&&['sports','performance'].includes(exhaustVfx)?'sport':'default'};
}
function preview(id){
  const c=car(id);
  return {...c,engineType:c.type,gearboxMaxSpeed:c.maxSpeed,powertrain:c};
}
module.exports={cars:Object.freeze(cars),car,byParent:key=>byParent.get(key),inherit,settings,preview,vfxSets};
