'use strict';
// Rebuild with VW_GAME pointing at a local 1.0.2.1 directory. --check
// replays the extraction without writing anything. Only computed vehicle-
// space optical data, mount names and confirmed control modes are exported.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto'),{inflateSync}=require('node:zlib');
const V=require('../native3/workshop.cjs'),C=V.compiler,H=C.hinges.math;
const {parse}=require('../native3/definitions-probe.cjs');
const output=path.join(__dirname,'..','native3','lamp-actions.json');
const key=s=>parseInt(V.vise.metaKey(s),16);
const sides=['l','r'];
const actions={
  low:[0x5d4b97db,0xa00944d4],high:[0x4a73392d,0xaeb7b5cc],
  tail:[0xb356fc4d,0x367d8298],brake:[0xdf57adc1,0x0785fe1d],
  day:[0x4a35e69e,0x825b6740],turn:[0xcad607ea,0x7a48b711],
  rearTurn:[0xed2acc8f,0x06b84fd2],reverse:[0x5c6f035e,0x477f597b],
  secondary:[0x3a5d3530,0xe1c18743]
};
// These are paired switches verified by native3/definitions-lights.cjs.
const turns={independent:[0x5923cf00,0xe2a609c8],off:[0xad71238f,0xe2535aaa],amber:[0x6e7d7998,0x35c1ea40]};
const projector=0x2c9f9d6292f4c1acn;
const xyz=(b,p,n=3)=>Array.from({length:n},(_,j)=>b.readFloatLE(p+4*j));
const round=(n,digits)=>Number(n.toFixed(digits))||0;
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
function page(fd,at,size,bytes,digest){
  const packed=Buffer.alloc(size);
  assert.equal(fs.readSync(fd,packed,0,size,at),size,'truncated stock page');
  const raw=inflateSync(packed,{maxOutputLength:bytes});
  assert.equal(raw.length,bytes);
  assert.equal(createHash('sha256').update(raw).digest('hex'),digest,'expected unmodified 1.0.2.1 page at '+at);
  return raw;
}
function readRig(fd,id){
  // Only the base skeleton's CPU pages are needed. The reference index
  // used a modified Thrax. Require the original first page measured in
  // thrax-survey instead of accepting that modified model.
  const [count,blocks]=C.stockIndex[id][0];
  const data=Buffer.concat(blocks.slice(0,count).map(([at,size,bytes,sha],i)=>
    page(fd,at,size,bytes,id==='thrax'&&!i?'894c5388ef3b2691558f9b7a6bfaae038cd7174dc361c5f01bdc0b1af591d875':sha)));
  const buf=Buffer.alloc(16+data.length+128);
  [0x38435352,0x1f62,data.length|6,130].forEach((v,j)=>buf.writeUInt32LE(v,4*j));
  data.copy(buf,16);
  return C.readRig(buf.buffer);
}
function dictionary(raw){
  const {w,blocks,type}=parse(raw);
  function records(tag){
    const stride=type(tag).size;
    return blocks.filter(x=>x.tag===tag).flatMap(x=>{
      assert.equal(x.size%stride,0);
      return Array.from({length:x.size/stride},(_,j)=>x.at+j*stride);
    });
  }
  function list(p,tag,stride){
    const count=w(p),ref=raw.readBigUInt64LE(p+8);
    assert.equal(count,w(p+4));
    if(!count)return [];
    const block=blocks[Number(ref&0xfffffn)-1],offset=Number(ref>>20n);
    assert.equal(block?.tag,tag);
    assert(offset+stride*count<=block.size);
    return Array.from({length:count},(_,j)=>block.at+offset+j*stride);
  }
  function index(tag){
    const rows=records(tag),entries=new Map(rows.map(p=>[w(p+8),p]));
    assert.equal(entries.size,rows.length,'ambiguous '+tag+' dictionary');
    return entries;
  }
  return {records,list,index,hashes:p=>list(p,'0000004a',4).map(i=>w(i))};
}
// A profile is usable only for the exact, verified left/right actions.
// Never copy switch tables or set an arbitrary optical ID from a project.
const families={
  heads:'d5f3c569 468a453e cc41456d 1e8ea06a 8f20161a 60aac6de 8cdc649f f145db0b',
  sharedHeads:'4fcd970c d736058e c46244b3 f9d9cf8d 5aebf57a',
  tail:'2e0e0ec9 93c5cfcd d5a76d61 63ac267d 7ba9fe70 d98599ca',
  day:'f7da74a0 54ff11ab e43a5b78',
  frontTurn:'ae7de710 83204734 1c9f6816',
  rearTurn:'251c2940 bdb01b77 ab3d3396 870c2e0f 9d5ebd3a bc4c9f31 6ff06648 a98dffab',
  brake:'75a1f609 0db39fa1 f2e669b9 20816ac1',
  sharedBrake:'2c8e4080 de96c561 d81a091d bc809569 d347021b d482efc2',
  reverse:'9b80dbf4 370f2290 c8e4b5d0'
};
const hex=x=>x.toString(16).padStart(8,'0');
const primary={
  heads:['low','headlight_','',projector],sharedHeads:['low','headlight_','',projector],
  tail:['tail','taillight_','',0x4a467c56b1cfc52bn],day:['day','drlight_','f',0x7c78402d084a80d6n],
  frontTurn:['turn','indicator_','f',0xe55cc9de5dac0806n],rearTurn:['rearTurn','indicator_','r',0xe55cc9de5dac0806n],
  brake:['brake','brakelight_','',0x3941af2b67973bd3n],sharedBrake:['brake','taillight_','',0x3941af2b67973bd3n],
  reverse:['reverse','reversinglight_','',0xff4ad4b6c87f30bfn]
};
function optics(groups){
  const profiles={};
  for(const [slot,values] of Object.entries(families))for(const id of values.split(' ')){
    const rows=groups.get(parseInt(id,16));
    function pair(action,prefix,suffix,type){
      const found=sides.map((s,i)=>{
        const refs=rows.filter(r=>r.action===actions[action][i]&&r.target===key(prefix+s+suffix));
        assert.equal(refs.length,1,id+' '+action+' '+s);
        assert.equal(refs[0].type,type);
        return refs[0];
      });
      assert.equal(found[0].preset,found[1].preset,id);
      return found;
    }
    const refs=pair(...primary[slot]),profile={slot,preset:hex(refs[0].preset)};
    if(['heads','sharedHeads'].includes(slot)){
      const hi=pair('high',slot==='heads'?'headlight_hi_':'headlight_','',projector);
      profile.high=hex(hi[0].preset);
      if(rows.some(r=>actions.secondary.includes(r.action)))
        profile.secondary=hex(pair('secondary','headlight_','',0xe9e7bce0e111fc4en)[0].preset);
    }
    if(slot==='brake'||slot==='sharedBrake')
      profile.centre=rows.some(r=>r.action===0xd6d0ca57&&r.target===key('brakelight_m1'));
    if(['heads','sharedHeads','tail','day'].includes(slot)){
      profile.frames=refs.map(r=>{
        const f=H.transform(H.unit(r.rotation),r.offset);
        return {offset:r.offset.map(x=>round(x,7)),
          direction:H.unit(H.row(f,2).map(x=>-x)).map(x=>round(x,9)),
          up:H.unit(H.row(f,0).map(x=>-x)).map(x=>round(x,9))};
      });
    }
    profiles[id]=profile;
  }
  return profiles;
}
function stock(packs){
  const data=page(packs,177422352,9105758,26083328,'717a52e0b179bbf69d17e1f9d8a330000bc6868a20069e616e0f0629a556d83b');
  const local=Buffer.concat([
    page(packs,162422800,6607610,16252928,'bb26514d5d9995b6916bb14d5b154831c254af0b9bbf937b026cca1d7171e113'),
    page(packs,169030416,4510,13776,'159f778e9a5e788607693f5cf29fe3cbefb0eca271edcf39366bd709d2135147')
  ]);
  const {list,index,records,hashes}=dictionary(data),defs=dictionary(local);
  const parts=index('0caef606'),registrations=index('da592d57'),specs=records('78814510');
  const groups=new Map();
  for(const [dict,b] of [[defs,local],[dictionary(data),data]])for(const [id,p] of dict.index('865400aa')){
    assert(!groups.has(id),'duplicate optical profile');
    groups.set(id,dict.list(p+24,'ba860a07',64).map(q=>({
      shared:b===local,action:b.readUInt32LE(q),target:b.readUInt32LE(q+4),type:b.readBigUInt64LE(q+8),
      preset:b.readUInt32LE(q+16),rotation:xyz(b,q+32,4),offset:xyz(b,q+48)
    })));
  }
  const profiles=optics(groups);
  function variantsOf(id){
    const owner=BigInt('0x'+V.vehicles.get(id).hash),variants=[];
    for(const p of specs){
      if(data.readBigUInt64LE(p+24)!==owner)continue;
      const far=list(p+192,'689f5ca3',64).map(q=>({
        origin:xyz(data,q),direction:xyz(data,q+16),up:xyz(data,q+32),type:data.readBigUInt64LE(q+48),preset:data.readUInt32LE(q+56)
      }));
      // A specification can also reference accessory light controllers.
      // Follow the chassis slot only, across *all* matching specifications.
      const chassis=hashes(p+40).map(k=>parts.get(k)).filter(q=>q&&data.readUInt32LE(q+48)&&data.readUInt32LE(q+12)===key('chassis'));
      assert(chassis.length,id+' has no chassis');
      for(const q of chassis){
        const regs=hashes(q+48).map(k=>registrations.get(k)).filter(Boolean);
        assert.equal(regs.length,1,id+' ambiguous chassis lighting');
        const reg=regs[0];
        // Model-specific groups not in the shared dictionary convey no
        // usable evidence. Never interpret a missing action as "separate".
        const keys=hashes(reg+16),rows=keys.flatMap(k=>groups.get(k)??[]);
        variants.push({rows,switches:new Set(hashes(reg+48)),far,profiles:keys.map(hex).filter(k=>profiles[k])});
      }
    }
    assert(variants.length,id+' has no stock specification');
    return variants;
  }
  return {variantsOf,profiles};
}
function controls({rows,switches},mounts){
  const pair=(action,prefix,suffix='')=>sides.every((s,i)=>{
    const name=prefix+s+suffix;
    return Object.hasOwn(mounts,name)&&rows.some(r=>r.action===actions[action][i]&&r.target===key(name));
  });
  const exclusive=(a,b)=>a===b?null:a;
  let sharedHigh=null,sharedBrake=null,turnMode=null;
  if(pair('low','headlight_')){
    const joint=exclusive(pair('high','headlight_'),pair('high','headlight_hi_'));
    const control=exclusive(switches.has(0x434730c3),switches.has(0x128a4bda));
    if(joint===control)sharedHigh=joint;
  }
  if(switches.has(0xc1bdcf61)&&switches.has(0xe181fe9b)&&pair('tail','taillight_'))
    sharedBrake=exclusive(pair('brake','taillight_'),pair('brake','brakelight_'));
  const day=switches.has(0x83aab111)&&pair('day','drlight_','f');
  const frontTurn=pair('turn','indicator_','f');
  const modes=Object.keys(turns).filter(k=>turns[k].some(x=>switches.has(x)));
  if(modes.length===1&&turns[modes[0]].every(x=>switches.has(x))){
    const mode=modes[0];
    if(mode==='amber'?day&&!frontTurn:frontTurn&&(mode==='independent'||day))turnMode=mode;
  }
  return {sharedHigh,sharedBrake,turnMode,daytimeIndicators:day&&turnMode!==null?turnMode==='amber':null};
}
function projections({rows,far},bones){
  const out={};
  for(const action of ['low','high'])for(const [i,side] of sides.entries()){
    const low='headlight_'+side,high='headlight_hi_'+side;
    const names=action==='low'?[low]:[low,high];
    const hits=rows.filter(r=>r.type===projector&&r.action===actions[action][i]&&names.some(name=>r.target===key(name)));
    if(hits.length!==1)continue;
    const r=hits[0],joint=names.find(name=>key(name)===r.target),bone=bones.find(b=>b.name===joint);
    if(!bone)continue;
    // The light definition has its own local transform, even when both
    // beams use the same joint. Its negative Z axis is the actual beam.
    const frame=H.mul(H.transform(H.unit(r.rotation),r.offset),bone.world);
    const origin=H.row(frame,3),direction=H.unit(H.row(frame,2).map(x=>-x));
    if(!(origin[0]*(i?1:-1)>0&&origin[1]>0))continue;
    // Only low beams are cached at distance. Require agreement with the
    // matched preset, allowing small rest-pose residuals (17 mm and 0.4°).
    if(action==='low'&&!far.some(f=>f.type===projector&&f.preset===r.preset&&
      distance(f.origin,origin)<.02&&distance(f.direction,direction)<.008))continue;
    out[action==='low'?low:high]={joint,parent:bones[bone.parent].name,
      origin:origin.map(x=>round(x,4)),direction:direction.map(x=>round(x,6))};
  }
  return out;
}
function aim(beams,pivot){
  if(pivot)return null; // A retracted pop-up has no usable driving direction.
  const out={};
  for(const side of sides){
    const beam=beams['headlight_'+side];
    if(!beam)return null;
    const [x,y,z]=beam.direction;
    const yaw=Math.atan2(side==='l'?-x:x,y)*180/Math.PI,pitch=Math.atan2(z,Math.hypot(x,y))*180/Math.PI;
    if(!(Math.abs(pitch)<=20&&Math.abs(yaw)<=20))return null;
    out[side]={pitch:round(pitch,3),yaw:round(yaw,3)};
  }
  return out;
}
// Confirm the per-vehicle optical definition against the actual joint
// chain and both mirrors of the model's distant source cache. Dynamic
// actions (turn, reverse, brake and high) have no independent rest cache.
function confirmed(profiles,rig,variants,modes){
  const result={};
  for(const id of variants[0].profiles){
    const p=profiles[id],{slot}=p,[,prefix,suffix,type]=primary[slot];
    if(!variants.every(v=>v.profiles.includes(id)&&v.profiles.filter(k=>profiles[k].slot===slot).length===1))continue;
    if(['heads','sharedHeads'].includes(slot)&&modes.sharedHigh!==(slot==='sharedHeads'))continue;
    if(['brake','sharedBrake'].includes(slot)&&modes.sharedBrake!==(slot==='sharedBrake'))continue;
    if(slot==='day'&&!variants.every(v=>v.switches.has(0x83aab111)))continue;
    if(slot==='reverse'&&!variants.every(v=>v.switches.has(0x1aac4206)))continue;
    if(!sides.every((s,i)=>{
      const bone=rig.bones.find(b=>b.name===prefix+s+suffix);
      if(!bone)return false;
      if(!p.frames)return true;
      const f=p.frames[i],world=bone.world,origin=H.apply(f.offset,world);
      const axis=v=>H.unit([0,1,2].map(d=>v[0]*world[d]+v[1]*world[d+4]+v[2]*world[d+8]));
      const dir=axis(f.direction),up=axis(f.up);
      const at=slot==='tail'?origin.map((x,k)=>x-.100*dir[k]):
        id==='4fcd970c'&&i===0?origin.map((x,k)=>x+.0171*world[k]):origin;
      return variants.every(v=>v.far.some(c=>c.type===type&&hex(c.preset)===p.preset&&
        distance(at,c.origin)<.001&&distance(dir,c.direction)<.00002&&distance(up,c.up)<.00002));
    }))continue;
    result[slot]=id;
  }
  return result;
}
function describe(rig,variants,profiles){
  const {bones}=rig,mounts={};
  for(const b of bones)if(/^(?:(?:headlight|taillight|brakelight|reversinglight)_(?:hi_)?[lrm]|(?:indicator|drlight)_[lrm][frm])\d*$/.test(b.name))
    mounts[b.name]=bones[b.parent].name;
  // The 1.2.0 matcher read only the shared dictionary. Preserve its
  // decisions when the opt-in layered fitter has not been requested.
  const plans=variants.map(v=>controls(v,mounts)),rays=variants.map(v=>projections(v,bones));
  const legacy=variants.map(v=>controls({...v,rows:v.rows.filter(r=>r.shared!==false)},mounts));
  const modes={},current={},beams={};
  for(const [k,x] of Object.entries(plans[0])){
    modes[k]=legacy.every(p=>p[k]===legacy[0][k])?legacy[0][k]:null;
    current[k]=plans.every(p=>p[k]===x)?x:null;
  }
  for(const [k,x] of Object.entries(rays[0]))if(rays.every(p=>JSON.stringify(p[k])===JSON.stringify(x)))beams[k]=x;
  const pivot=C.headlights.mechanism(rig).pivot;
  return {...modes,pivot,beamAim:aim(beams,pivot),beams,mounts,
    ...(profiles?{profiles:confirmed(profiles,rig,variants,current)}:{})};
}
function build(game){
  assert(game,'Set VW_GAME to the 1.0.2.1 directory containing packs.rpf and levels.rpf');
  const packs=fs.openSync(path.join(game,'packs.rpf'),'r');
  let levels;
  try{
    const {variantsOf,profiles}=stock(packs),cars={};
    levels=fs.openSync(path.join(game,'levels.rpf'),'r');
    for(const id of Object.keys(C.lampIndex.cars).sort())cars[id]=describe(readRig(levels,id),variantsOf(id),profiles);
    // A group for which no complete vehicle confirmed the optical frames
    // cannot become a selectable profile, even if the action names match.
    const used=new Set(Object.values(cars).flatMap(c=>Object.values(c.profiles)));
    for(const k of Object.keys(profiles))if(!used.has(k))delete profiles[k];
    return {version:1,cars,profiles};
  }finally{
    if(levels!==undefined)fs.closeSync(levels);
    fs.closeSync(packs);
  }
}
if(require.main===module){
  const db=build(process.env.VW_GAME);
  if(process.argv.includes('--check'))assert.deepEqual(db,JSON.parse(fs.readFileSync(output,'utf8')));
  else fs.writeFileSync(output,'{"version":1,"cars":{\n'+Object.entries(db.cars)
    .map(([id,row])=>JSON.stringify(id)+':'+JSON.stringify(row)).join(',\n')+'\n},"profiles":'+JSON.stringify(db.profiles)+'}\n');
  const cars=Object.values(db.cars);
  console.log(cars.length+' stock lamp records',Object.fromEntries(['sharedHigh','sharedBrake','daytimeIndicators','beamAim']
    .map(k=>[k,cars.filter(c=>c[k]!==null).length])));
}
module.exports={build,controls,aim,describe};
