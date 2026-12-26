'use strict';
// Vehicle light registration for 1.0.2.1. A station in the streaming
// catalogue is only a texture address. The chassis also needs an actual
// control set (shared definitions, action combinations, and switches),
// and the specification carries world-space sources for the distant LOD.
// The offline builder does not read any sample cars or installed game files.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),L=require('./lamps.cjs'),P=require('./plates.cjs');
const optics=require('./definitions-optics.cjs');
const photometry=require('./lamp-photometry.cjs');
const rearLamps=require('./lamp-rear.cjs');
const {u,q,array,floats,hex}=require('./definitions-prd.cjs');
const REG='da592d57',FAR='689f5ca3',HASH='0000004a';
const PROFILES={
  heads:0xd5f3c569,sharedHeads:0x4fcd970c,day:0xf7da74a0,frontTurn:0xae7de710,rearTurn:0x251c2940,sideTurn:0x57b2dfc6,tail:0x2e0e0ec9,
  brake:0x75a1f609,sharedBrake:0x2c8e4080,reverse:0x9b80dbf4,plate:0xf7ba7320,combined:0x09e9d67c
};
const MIX=[0xcd04e3e6,0xd597f29d];
const day=[0x7c78402d084a80d6n,0x08acb399];
const projection=[0x2c9f9d6292f4c1acn,0x8857e9a0],tail=[0x4a467c56b1cfc52bn,0x31491b42],
  combined=[0xbcff8442b5719b70n,0x81cd25a3],plate=[0x7b5e14be7f549727n,0xf5bf305b];
const key=id=>parseInt(V.vise.metaKey(id+'_lights'),16);
const mean=points=>[0,1,2].map(i=>points.reduce((s,p)=>s+p[i],0)/points.length);
const vec=(v,i)=>v.slice(i,i+3);
const dot=(x,y)=>x.reduce((s,v,i)=>s+v*y[i],0);
const unit=v=>Math.abs(dot(v,v)-1)<.0001;
const frame=v=>[...v,v[0]].map(x=>x===0?0:Math.fround(x));
const cache=(format,position,forward,up)=>({format,pose:[...frame(position),...frame(forward),...frame(up)]});
const active=(points,tag)=>points[tag]?.length>0;
// These switches retain the original front, rear and mirror actions. Only
// the second pair also supplies a same-side DRL action (sub-record 0).
// The native code 7 runs the amber cycle directly on a DRL. Code 0
// extinguishes it while a separate front indicator runs code 6.
const turns={l:{independent:0x5923cf00,off:0xad71238f,amber:0x6e7d7998},
  r:{independent:0xe2a609c8,off:0xe2535aaa,amber:0x35c1ea40}};
// A tube can be indexed around its perimeter or through a double-ring
// centreline. Test the occupied strip rather than the nearest station. Never
// draw an imaginary closing segment from one disconnected island to another.
function matchesStrip(lamps,name,points){
  const paths=lamps.ribbon?.[name]?.paths;
  if(!paths?.length)return p=>points.some(q=>(p[0]-q[0])**2+(p[1]-q[1])**2+(p[2]-q[2])**2<=.008**2);
  const segments=[];
  let areaScale=0;
  for(const {start,count,kind} of paths){
    assert(Number.isInteger(start)&&start===segments.length&&Number.isInteger(count)&&count>1&&
      start+count<=points.length&&['edge','middle'].includes(kind),'invalid daytime control path');
    for(let j=0;j<count;j++){
      const p=points[start+j],q=points[start+(j+1)%count];
      const dx=q[0]-p[0],dy=q[1]-p[1],dz=q[2]-p[2],length2=dx*dx+dy*dy+dz*dz;
      areaScale+=Math.sqrt(length2)*(kind==='middle'?2:1);
      segments.push({p,dx,dy,dz,length2});
    }
  }
  assert(segments.length===points.length,'incomplete daytime control path');
  // For a narrow strip half-width is approximately area / perimeter.
  // Allow for the fitted layer spacing, and cap the reach on broad panels.
  const area=lamps.strips?.[name]?.areaMm2??lamps.areas?.[name]?.areaMm2??0;
  const reach=Math.max(.008,Math.min(.025,.003+area*1e-6/(areaScale||1)));
  return q=>segments.some(({p,dx,dy,dz,length2})=>{
    const x=q[0]-p[0],y=q[1]-p[1],z=q[2]-p[2];
    const t=length2?Math.min(1,Math.max(0,(x*dx+y*dy+z*dz)/length2)):0;
    return (x-t*dx)**2+(y-t*dy)**2+(z-t*dz)**2<=reach**2;
  });
}
function turnModes(lamps){
  const modes={l:'independent',r:'independent'};
  if(lamps?.optics!=='native')return modes;
  if(lamps.daytimeIndicators)return {l:'amber',r:'amber'};
  const parts=name=>lamps.surfaces?.[name]?[lamps.surfaces[name]]:
    lamps.areas?.[name]?.selection?.patches?.flatMap(p=>p.parts.map(r=>r.id))??[];
  for(const side of ['l','r']){
    const day='drlight_'+side+'f',signal='indicator_'+side+'f';
    const strip=lamps.points[day],blink=lamps.points[signal];
    // A material can span several islands. Require a common source and
    // geometric overlap, not just a matching material name or bounding box.
    if(!strip?.length||!blink?.length||lamps.parents?.[day]!==lamps.parents?.[signal])continue;
    const selected=new Set(parts(day));
    if(!parts(signal).some(id=>id&&selected.has(id)))continue;
    const matches=matchesStrip(lamps,day,strip);
    let hits=0;
    for(const p of blink){
      if(matches(p))hits++;
      if(hits*2>blink.length){modes[side]='off';break}
    }
  }
  return modes;
}
function controls(selected,modes,dayMain=false){
  const has=name=>selected.some(id=>photometry.canonical(id)===PROFILES[name]);
  const switches=[];
  // Native action lists address both sides. Disable a station by removing
  // its skeleton leaf and catalogue entry, not by inventing a one-sided ID.
  // All 28 measured chassis with this running-light profile reference the
  // main-light and reset switches as well, even on a DRL-only export.
  const main=has('heads')||has('sharedHeads')||has('tail')||has('plate')||has('day')&&dayMain;
  const amber=modes?.l==='amber'||modes?.r==='amber';
  if(amber)assert(modes.l==='amber'&&modes.r==='amber'&&has('day')&&!has('frontTurn')&&
    (has('heads')||has('sharedHeads')),'incompatible shared daytime indicators');
  assert(!(has('heads')&&has('sharedHeads'))&&(!has('sideTurn')||has('frontTurn')||amber),'conflicting lamp profiles');
  if(has('day'))switches.push(0x83aab111);
  if(main)switches.push(0xe181fe9b);
  if(has('heads'))switches.push(0x128a4bda);
  if(has('sharedHeads'))switches.push(0x434730c3);
  if(has('frontTurn')||has('rearTurn')||amber)for(const side of ['l','r']){
    const mode=modes?.[side]??'independent';
    assert(mode==='independent'||mode==='off'&&has('day')&&has('frontTurn')||mode==='amber'&&amber,'incompatible daytime turn switch');
    switches.push(turns[side][mode]);
  }
  if(has('brake')||has('tail'))switches.push(0xc1bdcf61);
  if(has('reverse'))switches.push(0x1aac4206);
  switches.push(0x070ce552,0x3838f077);
  if(main)switches.push(0xe6e3b7e7);
  switches.push(0x0b745b2d,0x9479d7a1);
  return {selected,mix:has('tail')?MIX:[],switches};
}
function plan(lamps,plates,bones){
  if(!lamps)return null;
  assert(lamps.optics===undefined||lamps.optics==='native','unknown lamp optics');
  const {points,beamAim}=lamps;
  L.validate(points,!!lamps.sideIndicators||!!lamps.centreStop);
  const on=tag=>active(points,tag),pair=prefix=>on(prefix+'l')||on(prefix+'r');
  const rear=plates?.rear?.mode==='game'?plates.rear:null;
  const flags={heads:pair('headlight_')||pair('headlight_hi_'),day:on('drlight_lf')||on('drlight_rf'),frontTurn:on('indicator_lf')||on('indicator_rf'),
    rearTurn:on('indicator_lr')||on('indicator_rr'),...rearLamps.targets(lamps),
    reverse:pair('reversinglight_'),plate:!!rear};
  if(lamps.sharedHigh){
    assert(on('headlight_l')&&on('headlight_r')&&!pair('headlight_hi_'),'invalid shared headlight pair');
    flags.heads=false;flags.sharedHeads=true;
  }
  if(lamps.daytimeIndicators)assert(lamps.optics==='native'&&lamps.drlSurface==='switched'&&
    !flags.frontTurn&&['l','r'].every(s=>on('drlight_'+s+'f')&&on('headlight_'+s)),'incomplete daytime indicator pair');
  if(lamps.sideIndicators){
    assert((lamps.daytimeIndicators?['lm','rm']:['lf','rf','lm','rm']).every(k=>on('indicator_'+k)),'missing side indicator pair');
    flags.sideTurn=true;
  }
  if(lamps.photometry){
    // This writer may receive a reopened 1.2.1 plan or a 1.2.2 plan with
    // extended transfer disabled. Neither has an alternate-donor proof.
    // The settings-aware verifier independently checks the mode at export.
    const extended=Object.values(lamps.photometry).some(v=>v.evidence);
    const confirmed=photometry.resolve(lamps,extended?{}:{lampMatch:{transfer:'off'}});
    for(const [slot,value] of Object.entries(lamps.photometry)){
      assert(flags[slot]&&confirmed[slot],'unverified optical profile '+slot);
      assert.deepEqual(value,confirmed[slot],'optical profile changed '+slot);
    }
  }
  const selected=Object.keys(PROFILES).filter(k=>flags[k]).map(k=>
    lamps.photometry?.[k]?parseInt(lamps.photometry[k].id,16):PROFILES[k]);
  if(!selected.length)return null;
  if(lamps.optics==='native'){
    if(bones)for(const [name,group] of Object.entries(points))if(group.length)
      assert(bones.some(b=>b.name===name),'missing lamp action target '+name);
    if(bones&&lamps.centreStop){
      const stop=bones.find(b=>b.name==='brakelight_m1');
      assert(stop.lampControl&&bones[stop.parent]?.name===lamps.parents?.brakelight_m1,
        'invalid centre stop joint');
    }
    const formats=photometry.formatsFor({heads:projection,sharedHeads:projection,day,tail,combined,plate},selected);
    return {...controls(selected,turnModes(lamps),true),sources:optics.sources(lamps,rear,bones,cache,formats)};
  }
  // Existing 1.1.0 bundles predate native optics. Check those byte-for-byte
  // using their original recipe, including the earlier straight tail cache.
  const sources=[];
  // All 18 sampled cars using this headlight profile cache the low pair
  // only. High beams, brake, reverse and signals are switched at runtime.
  for(const side of ['l','r']){
    const name='headlight_'+side;
    if(!on(name))continue;
    const d=L.direction(beamAim,side),h=Math.hypot(d[0],d[1]);
    sources.push(cache(projection,L.originFor(lamps,name),d,[-d[0]*d[2]/h,-d[1]*d[2]/h,h]));
  }
  // Stock running lights have their own switch and a 30° outward-facing
  // far source per side. Do not aim them with the road projectors.
  for(const side of ['l','r']){
    const name='drlight_'+side+'f';
    if(on(name))sources.push(cache(day,mean(points[name]),[side==='l'?-.5:.5,Math.sqrt(.75),0],[0,0,1]));
  }
  for(const format of [tail,combined])for(const side of ['l','r']){
    const name='taillight_'+side;
    // The native combined rear light cache fans 10 degrees outward.
    // Archives generated before this change keep their original frame.
    const angle=format===combined&&lamps.outwardTail?(side==='l'?-1:1)*Math.PI/18:0;
    if(on(name))sources.push(cache(format,mean(points[name]),[Math.sin(angle),-Math.cos(angle),0],[0,0,1]));
  }
  if(rear){
    const m=P.frame('rear',rear);
    const point=V.compiler.hinges.math.apply([0,.002,.083],m);
    sources.push(cache(plate,point,vec(m,8).map(v=>-v),vec(m,0)));
  }
  return {...controls(selected),sources};
}
function write(d,id,reg,part,spec,light,hashLists){
  if(!light)return;
  const link=key(id);
  assert(link&&link!==0xffffffff,'invalid light registration key');
  u(reg,8,link);
  hashLists.push([part,48,[link]],[reg,16,light.selected]);
  if(light.mix.length)hashLists.push([reg,32,light.mix]);
  hashLists.push([reg,48,light.switches]);
  const count=light.sources.length;
  if(!count)return;
  const pool=d.add(FAR,count*64);
  array(spec,192,count,pool.slot);
  for(const [j,{format:[kind,preset],pose}] of light.sources.entries()){
    const p=j*64;
    floats(pool.b,p,pose);q(pool.b,p+48,kind);u(pool.b,p+56,preset);
  }
}
function decode(m,id,part,spec,context){
  const reg=m.byTag[REG],count=spec.readUInt32LE(192);
  const expected=context?.lamps?plan(context.lamps,context.plates,context.bones):null;
  if(!reg){
    assert(!count&&!m.byTag[FAR]&&!part.readUInt32LE(48),'missing light control set');
    assert(!context?.requireLights||!expected,'缺少原生灯组，请重新生成车辆。');
    return null;
  }
  const list=(b,at)=>{
    const values=m.list(b,at,false,HASH);
    return Array.from({length:values.length/4},(_,j)=>values.readUInt32LE(4*j));
  };
  assert(reg.length===80&&reg.readUInt32LE(8)===key(id),'wrong light key');
  assert.deepEqual(list(part,48),[key(id)],'light controls not linked to chassis');
  const measured=list(reg,16),selected=measured.map(photometry.canonical);
  assert(selected.length>0&&selected.includes(PROFILES.tail)===selected.includes(PROFILES.combined),
    'missing tail light combination');
  assert.deepEqual(selected,Object.values(PROFILES).filter(k=>selected.includes(k)),'unsupported light profile');
  assert(!selected.includes(PROFILES.sharedBrake)||selected.includes(PROFILES.tail)&&!selected.includes(PROFILES.brake),
    'invalid shared brake profile');
  const switches=list(reg,48),modes={};
  for(const side of ['l','r'])for(const mode of ['off','amber'])
    if(switches.includes(turns[side][mode]))modes[side]=mode;
  const result={...controls(measured,modes,!!(modes.l||modes.r)||switches.includes(0xe181fe9b)),sources:[]};
  assert.deepEqual(list(reg,32),result.mix,'wrong light combination');
  assert.deepEqual(switches,result.switches,'wrong light action list');
  assert(count<=(selected.includes(PROFILES.day)?9:7)&&(m.byTag[FAR]?.length??0)===count*64,'invalid light source count');
  const row=m.list(spec,192,false,FAR);
  const formats=photometry.formatsFor({heads:projection,sharedHeads:projection,day,tail,combined,plate},measured);
  const selectedProjection=selected.includes(PROFILES.sharedHeads)?formats.sharedHeads:formats.heads;
  const dayId=measured[selected.indexOf(PROFILES.day)];
  const dayFrames=dayId&&dayId!==PROFILES.day?photometry.profile(dayId).frames:null;
  for(let i=0;i<count;i++){
    const p=64*i,pose=Array.from({length:12},(_,j)=>row.readFloatLE(p+j*4));
    const format=[selectedProjection,formats.day,formats.tail,combined,plate].find(([kind,preset])=>
      kind===row.readBigUInt64LE(p+48)&&preset===row.readUInt32LE(p+56));
    const d=vec(pose,4),up=vec(pose,8);
    assert(format&&row.readUInt32LE(p+60)===0,'wrong light source preset');
    assert(pose.every(x=>Number.isFinite(x)&&Math.abs(x)<4.2)&&[0,4,8].every(j=>pose[j]===pose[j+3])&&
      unit(d)&&unit(up)&&Math.abs(dot(d,up))<.0001,'invalid light source frame');
    result.sources.push({format,pose});
  }
  const number=kind=>result.sources.filter(s=>s.format===kind).length;
  const heads=number(selectedProjection),tails=number(formats.tail);
  const daytime=result.sources.filter(s=>s.format===formats.day);
  // Automatically transferred heads and tails keep neutral GLB joints.
  // In a reopened bundle the action ID fixes the orientation of each
  // cached source even when no original project or skeleton is attached.
  // Defaults remain adjustable, and positions still belong to the GLB.
  function checkPair(format,slot,label){
    const pair=result.sources.filter(s=>s.format===format);
    assert.equal(pair.length,2,'incomplete reference '+label+' pair');
    const frames=photometry.profile(measured[selected.indexOf(PROFILES[slot])]).frames;
    for(const [i,{pose}] of pair.entries()){
      const close=(xyz,j)=>Math.hypot(...xyz.map((x,k)=>x-pose[j+k]))<.00002;
      assert(close(frames[i].direction,4)&&close(frames[i].up,8),'wrong reference '+label+' frame');
    }
  }
  if(selectedProjection!==projection)checkPair(selectedProjection,
    selected.includes(PROFILES.sharedHeads)?'sharedHeads':'heads','headlight');
  if(formats.tail!==tail)checkPair(formats.tail,'tail','tail');
  if(dayFrames)assert.equal(daytime.length,2,'incomplete reference daytime pair');
  assert(!!daytime.length===selected.includes(PROFILES.day)&&daytime.length<=2&&
    new Set(daytime.map(s=>Math.sign(s.pose[4]))).size===daytime.length&&
    daytime.every(s=>optics.validDay(s.pose,dayFrames?.[s.pose[4]<0?0:1])),
    'invalid daytime light cache');
  for(const side of Object.keys(modes))assert(daytime.some(s=>(s.pose[4]<0)===(side==='l')),'missing linked daytime source');
  assert((selected.includes(PROFILES.sharedHeads)?heads===2:heads<=2&&(!heads||selected.includes(PROFILES.heads)))&&
    tails===number(combined)&&tails<=2&&!!tails===selected.includes(PROFILES.tail)&&
    number(plate)===Number(selected.includes(PROFILES.plate)),'light profiles disagree with cached sources');
  if(context?.lamps)assert.deepEqual(result,expected,'灯光动作或出光位置与车辆设置不一致。');
  return result;
}
function report(light){
  const amber=light.switches.includes(turns.l.amber),mode=amber?'amber':'off';
  const linked=['l','r'].filter(side=>light.switches.includes(turns[side][mode]));
  return {groups:light.selected.length,profiles:light.selected.map(hex),switches:light.switches.length,
    combinations:light.mix.length,sources:light.sources.length,
    projectors:light.sources.filter(x=>x.format[0]===projection[0]).length,
    ...(light.selected.some(k=>photometry.canonical(k)===PROFILES.day)?
      {daytimeLights:light.sources.filter(x=>x.format[0]===day[0]).length}:{}),
    ...(amber?{daytimeIndicators:true}:{}),
    ...(linked.length?{daytimeTurnSwitches:Object.fromEntries(linked.map(side=>[side,hex(turns[side][mode])]))}:{}),
    plateLights:light.sources.filter(x=>x.format===plate).length};
}
module.exports={REG,FAR,plan,write,decode,report,turnModes};
