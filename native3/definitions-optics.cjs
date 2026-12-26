'use strict';
// Local frames of the 1.0.2.1 shared actions selected in definitions-lights.
// The cache is a rest-pose snapshot, not a second set of adjustable beams.
const assert=require('node:assert/strict');
const H=require('./workshop.cjs').compiler.hinges.math;
const L=require('./lamps.cjs'),P=require('./plates.cjs');
const sides=['l','r'];
const local={
  // ba860a07: rotation XYZW at +32, position XYZ at +48 (metres).
  heads:[[-.499998,-.499998,.500003,-.499997],[-.5,-.499999,.500002,-.499998]],
  sharedHeads:[[-.499972,-.499975,.500055,-.499998],[-.499972,-.499975,.500055,-.499998]],
  day:[[.353594,.612391,-.353483,.612371],[.612399,.353591,-.612328,.353547]],
  tail:[[-.499416,.499656,.499990,.500937],[-.499417,.499655,.499989,.500938]],
  combined:[[-.454520,.541674,.454520,.541676],[.541675,-.454520,-.541675,-.454520]],
  plate:[[.000001,.000001,.000004,1]]
};
const negate=v=>v.map(x=>-x);
function axes(profile,i,world){
  const q=H.unit(local[profile][i].map(Math.fround));
  const x=profile==='tail'?Math.fround(i?.045557:.017610):0;
  const frame=H.mul(H.transform(q,[x,0,0]),world);
  return [H.row(frame,3),H.unit(negate(H.row(frame,2))),H.unit(negate(H.row(frame,0)))];
}
const identity=position=>H.transform([0,0,0,1],position);
const dayAxes=sides.map((_,i)=>axes('day',i,identity([0,0,0])).slice(1));
function validDay(p,frame){
  if(frame)return H.near(p.slice(4,7),frame.direction,1e-7)&&H.near(p.slice(8,11),frame.up,1e-7);
  // Accept the old idealised 30° cache or the paired native rotation.
  if(Math.abs(p[4])===.5&&p[5]===Math.fround(Math.sqrt(.75))&&p[6]===0&&p[8]===0&&p[9]===0&&p[10]===1)return true;
  const [d,u]=dayAxes[p[4]<0?0:1];
  return H.near(p.slice(4,7),d,1e-7)&&H.near(p.slice(8,11),u,1e-7);
}
function projection(profile,i,world,holdOrigin=false,matched){
  if(matched){
    // Original action axes are local, so only the GLB's emitter joint
    // supplies the world origin. Tails have a measured 100 mm cache bias.
    const axis=v=>H.unit([0,1,2].map(k=>v[0]*world[k]+v[1]*world[4+k]+v[2]*world[8+k]));
    const p=H.apply(matched.offset,world),d=axis(matched.direction),up=axis(matched.up);
    return [profile==='tail'?p.map((x,k)=>x-.100*d[k]):p,d,up];
  }
  const [p,d,u]=axes(profile,i,world);
  // Preset-specific residuals measured against 689f5ca3, *after* local
  // translation. Do not apply these to the mesh, the joint or other actions.
  // 88/90 ordinary tails: -100 mm along D. 48/51 plate lamps: 15 mm
  // out from the rear plate. 13/13 shared left lows: +16.88..17.32 mm
  // laterally. Explicit placement or alignment to a single physical core
  // takes precedence over that statistical residual.
  const shifted=profile==='tail'?p.map((x,k)=>x-.100*d[k]):
    profile==='plate'?p.map((x,k)=>x-.015*world[k+4]):
    profile==='sharedHeads'&&i===0&&!holdOrigin?p.map((x,k)=>x+.0171*world[k]):p;
  return [shifted,d,u];
}
function sources(lamps,rear,bones,cache,formats){
  const out=[],worlds=bones&&new Map(require('./rig.cjs').frames(bones).map(b=>[b.name,b.world]));
  // Always use the full parent chain when generating a vehicle. The editor
  // can also request the plan before a skeleton is available.
  function add(profile,name,i,expected){
    const world=worlds?worlds.get(name):expected;
    assert(world,'missing projector joint '+name);
    if(lamps.parents?.[name]!==null)assert(H.near(world,expected),'misaligned projector joint '+name);
    const holdOrigin=lamps.beamCenters?.l||lamps.separation?.l?.coreAligned||
      lamps.match?.groups?.[name]?.origin||lamps.parents?.[name]===null;
    const id=lamps.photometry?.[profile]?.id;
    const matched=id&&require('./lamp-actions.json').profiles[id]?.frames?.[i];
    out.push(cache(formats[profile],...projection(profile,i,world,holdOrigin,matched)));
  }
  for(const [i,side] of sides.entries()){
    const name='headlight_'+side;
    if(!lamps.points[name]?.length)continue;
    const d=L.direction(lamps.beamAim,side),r=H.unit([d[1],-d[0],0]);
    add(lamps.sharedHigh?'sharedHeads':'heads',name,i,H.matrix([r,d,H.cross(r,d)],L.originFor(lamps,name)));
  }
  for(const profile of ['day','tail','combined'])for(const [i,side] of sides.entries()){
    const name=profile==='day'?'drlight_'+side+'f':'taillight_'+side;
    if(lamps.points[name]?.length)add(profile,name,i,identity(L.originFor(lamps,name)));
  }
  if(rear)add('plate','platelight',0,P.lightFrame(rear));
  return out;
}
module.exports={sources,validDay,projection};
