'use strict';
// Resolve against the same grouped source, hinges, hierarchy and opening
// limits as the compiler. The viewer expects points in the GLB frame.
const V=require('./workshop.cjs'),R=require('./rig.cjs');
const {vehicle,coordinates}=require('./vehicle.cjs');
const {verifySwing}=require('./door-fit.cjs');
const H=V.compiler.hinges.math;
function inspectDoors(model,settings){
  const m=vehicle({},{...settings,id:'vi_door_preview'},model);
  const bones=R.orientHinges(m.bones),frames=R.frames(bones);
  const {local}=coordinates(model.bounds,m.front,settings.scale??1);
  const source=new Set(model.parts.map(p=>p.id)),motion={},result={};
  for(const [key,fit] of Object.entries(m.doorFit)){
    const frame=frames.find(b=>b.name===fit.joint);
    const ids=new Set();
    let panel=false;
    for(const p of m.parts){
      if(p.bone<frame.index||p.bone>=frame.end)continue;
      if(p.bone===frame.index&&p.indices.length>=3)panel=true;
      const id=[p.id,p.originId,p.sourceId].find(s=>source.has(s));
      if(id)ids.add(id);
    }
    // A moving window is a descendant of the hinge. On an unpartitioned
    // GLB both panes can even resolve to the same source primitive. They
    // must not turn a joint with no panel of its own into a working door.
    if(!panel)ids.clear();
    const axis=H.row(frame.world,2),pivot=H.row(frame.world,3);
    const {min,max}=R.limits(bones[frame.index]),limitsRad=[min[2],max[2]];
    motion[fit.joint]={axis,pivot,limitsRad,follows:ids.size>0};
    const direction=H.unit(H.sub(local(axis),local([0,0,0])));
    result[key]={...fit,ids:Array.from(ids),pivot:local(pivot),axis:direction,radians:min[2]||max[2]};
  }
  const sweep=verifySwing(m,motion);
  for(const [key,row] of Object.entries(sweep))result[key].swing=row;
  return result;
}
module.exports={inspectDoors};
