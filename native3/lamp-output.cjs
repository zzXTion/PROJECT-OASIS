'use strict';
// Derive UI and export metadata from the effective switch slots. Geometry,
// colours and optical references are separate choices and can have different donors.
const assert=require('node:assert/strict');
const photo=require('./lamp-photometry.cjs');
const hex=n=>n.toString(16).padStart(8,'0');
function channel(lamps,name){
  const points=lamps?.points?.[name];
  if(!points?.length||lamps.sources?.[name]==='estimated'||!lamps.parents?.[name])return;
  const fit=lamps.opticalFaces?.[name],perCell=!!fit?.perCell;
  const groups=[];
  if(lamps.optics==='native')for(const [slot,names] of Object.entries(photo.targets)){
    if(!names.includes(name)||slot==='heads'&&lamps.sharedHigh||slot==='sharedHeads'&&!lamps.sharedHigh||
      slot==='sharedBrake'&&!lamps.sharedBrake||slot==='brake'&&lamps.sharedBrake)continue;
    const record=lamps.photometry?.[slot],id=record?.id??hex(photo.defaults[slot]);
    const p=photo.profile(parseInt(id,16));
    if(!p||slot!==p.slot)continue;
    groups.push({slot,id,preset:p.preset,...(p.high?{high:p.high}:{}),...(p.secondary?{secondary:p.secondary}:{}),
      ...(record?{car:record.car,method:record.evidence?.method??'direct',
        ...(Number.isFinite(record.evidence?.score)?{score:record.evidence.score}:{})}:{method:'default'})});
  }
  return {stations:points.length,perCell,groups,
    ...(perCell?{addresses:fit.addresses.map(a=>a.u)}:{})};
}
function report(lamps,lighting){
  const channels={};
  for(const name of Object.keys(lamps?.points??{})){
    const item=channel(lamps,name);
    if(!item||!item.perCell&&!item.groups.some(g=>g.car))continue;
    const cells=lamps.match?.groups?.[name]?.layers?.cells;
    if(item.perCell)assert(item.stations===cells?.length&&cells.every((c,i)=>c.cell===i)&&
      new Set(item.addresses).size===item.stations,'lamp address and cell count mismatch '+name);
    for(const group of item.groups)assert(lighting?.profiles?.includes(group.id),'unregistered light group '+group.id);
    channels[name]=item;
  }
  return {channels,projectors:lighting?.projectors??0,inGameVerified:false};
}
module.exports={channel,report};
