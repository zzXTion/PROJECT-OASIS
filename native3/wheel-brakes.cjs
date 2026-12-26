'use strict';
// A shared tyre preset supplies tread and sidewalls, not a replacement
// caliper or rotor. These meshes use the existing suspension joints.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const caliper=/call?iper|brake[ _.-]*(?:pad|shoe)|卡钳|卡鉗|制动钳|制動鉗|刹车钳|煞車鉗|刹车片|制动片/i;
const disc=/rotor|brake[ _.-]*dis[ck]|(?:^|[^a-z])dis[ck](?:[lr][fr]|[fr][lr])?(?:$|[^a-z])|刹车盘|制动盘|煞車盤|剎車盤/i;
const trim=/t[iy]re|tread|sidewall|spoke|lug[ _.-]*nut|wheel[ _.-]*(?:bolt|cap)|centre[ _.-]*cap|center[ _.-]*cap|轮胎|轮辐|螺母|轮心盖/i;
const vent=/散热孔|散熱孔|(?:vent|drill)[ _.-]*holes?/i;
const brake=/(?:^|[^a-z])brakes?(?:$|[^a-z])|刹车|制动器/i;

// Only an explicitly identified part of an already assigned wheel can
// change owner. Wheel names can be shared by several material primitives.
// A merged assembly reaching the bead is not a loose brake component.
function identify(p,wheel){
  // "Rim" can be the parent of a multi-material wheel. Prefer an explicit
  // child mesh or material over the generic parent. Never relocate hardware.
  const name=(p.name||'').split(/[|/:>]/).at(-1),material=p.material||'';
  if(trim.test(name))return;
  if(caliper.test(name))return 'caliper';
  if(disc.test(name))return 'brakedisc';
  if(trim.test(material))return;
  if(caliper.test(material))return 'caliper';
  if(disc.test(material))return 'brakedisc';
  if(!p.bounds||!brake.test(name+' '+material)||/pedal|light|踏板|灯/i.test(name+' '+material))return;
  // A generic "Brake" stamp is insufficient by itself. Recognise a thin
  // concentric disc or a clearly off-axis pad, never the central hardware.
  const [l,y,z,r,t,h]=p.bounds,{center,radius}=wheel;
  const offset=Math.hypot((y+t)/2-center[1],(z+h)/2-center[2])/radius;
  const span=Math.max(t-y,h-z)/radius;
  if(offset<.06&&span>.7&&Math.abs(t-y-h+z)<.12*radius&&r-l<.35*radius)return 'brakedisc';
  if(offset>.28&&span<1.2&&Math.min(t-y,h-z)<.65*radius)return 'caliper';
}

// Exporters can flatten a namespace to "MAT_Tire_Brake1", or leave only
// "Object_12" below a named brake subtree. Neither a paint name nor a
// distant ancestor is enough on its own. Recover only matching left/right
// pairs with brake geometry and compatible radii in wheel-local space.
const hardware=/spoke|valve|lug[ _.-]*nut|wheel[ _.-]*(?:bolt|nut|cap)|centre[ _.-]*cap|center[ _.-]*cap|sidewall|tread|pedal|light|shield|hose|duct|轮辐|气门|螺母|轮心盖|胎壁|胎面|踏板|灯|挡板/i;
const fastener=/(?:^|[^a-z])(?:bolts?|screws?)(?:[^a-z]|$)|螺栓|螺丝/i;
function fullRing(p,center,radius){
  const bins=new Set(),v=p.positions;
  for(const i of p.indices){
    const a=v[3*i+1]-center[1],b=v[3*i+2]-center[2],d=Math.hypot(a,b)/radius;
    if(d>1.09)return false;
    if(d>.8)bins.add((Math.round(Math.atan2(b,a)*12/Math.PI)+24)%24);
  }
  return bins.size>=22;
}
function secondary(p,wheel,sample,mixed){
  if(!p.bounds)return;
  const leaf=(p.name||'')+' '+(p.material||'');
  if(hardware.test(leaf))return;
  const [x,y,z,a,b,c]=p.bounds,{radius:r,center:o}=wheel;
  const offset=Math.hypot((b+y)*.5-o[1],(c+z)*.5-o[2])/r;
  const span=Math.max(b-y,c-z)/r,depth=(a-x)/r;
  const round=offset<.06&&span>.7&&span<1.6&&Math.abs(b-y-c+z)<.12*r&&depth<.35;
  const side=offset>.28&&offset<.8&&span<1.2&&Math.min(b-y,c-z)<.65*r&&depth<.8;
  if(!round&&(!side||mixed))return;
  const bolt=side&&fastener.test(leaf)&&depth<.15&&span<.6;
  if(!bolt&&!mixed){
    let named=false;
    for(const text of [leaf,...(p.ancestorNames||[])]){
      if(!text)continue;
      const s=String(text).replace(/([a-z])\d+(?=$|[^a-z])/gi,'$1');
      const pad=caliper.test(s),rotor=disc.test(s);
      if(pad||rotor||brake.test(s)){
        // A named rotor cannot turn into a pad just because only a
        // small piece of it is visible. Closer evidence takes priority.
        if((round&&pad&&!rotor)||(side&&rotor&&!pad))return;
        named=true;break;
      }
    }
    if(!named)return;
  }
  const band=sample(p,wheel);
  if(band.hi>.83||band.outboard>.5*wheel.width||band.inboard<-.85*wheel.width||
     (round?!fullRing(p,o,(b-y+c-z)/4):band.lo<.15||band.arc.size>12))return;
  // Two sections cut from one caliper primitive can both have near-square
  // bounds. The thin annulus has a central hole, the shield may span it.
  if(mixed&&band.lo<=.15)return;
  return {kind:round?'brakedisc':'caliper',band,depth,bolt,axis:((x+a)*.5-o[0])*Math.sign(o[0])/r};
}
function classify(corners,sets,wheels,sample){
  const candidates={},found=new Map();
  const primitive=p=>p.id.replace(/g\d+$/,'');
  const node=p=>/^n\d+(?=p)/.exec(p.id)?.[0];
  for(const key of corners){
    const wheel=wheels[key],parts=sets[key],rows=candidates[key]=[];
    const pads=new Map(),siblings=new Map();
    for(const p of parts){
      const kind=identify(p,wheel);
      if(!kind)continue;
      found.set(p,{kind});
      if(kind!=='caliper'||!p.bounds)continue;
      const id=primitive(p),n=node(p);
      siblings.set(id,(siblings.get(id)||0)+1);
      if(!n)continue;
      if(!pads.has(n))pads.set(n,[]);
      pads.get(n).push(p);
    }
    for(const p of parts){
      const existing=found.get(p);
      const mixed=existing?.kind==='caliper'&&siblings.get(primitive(p))>1;
      if(existing&&!mixed)continue;
      const row=secondary(p,wheel,sample,mixed);
      if(!row)continue;
      // Generic fasteners may only follow an explicitly named, adjacent
      // caliper from the same GLB node. Keep centre lugs and rim trim.
      if(row.bolt){
        const nearby=pads.get(node(p));
        if(!nearby||nearby.length>64||!nearby.some(q=>[0,1,2].every(i=>
          p.bounds[i]>=q.bounds[i]-.04*wheel.radius&&p.bounds[i+3]<=q.bounds[i+3]+.04*wheel.radius)))continue;
      }
      rows.push({p,...row});
    }
  }
  for(const key of corners){
    const other=candidates[(key[0]==='l'?'r':'l')+key[1]];
    if(!other||other.length>256||candidates[key].length>256)continue;
    for(const a of candidates[key])if(other.some(b=>a.kind===b.kind&&a.bolt===b.bolt&&
      Math.abs(a.band.hi-b.band.hi)<.05&&Math.abs(a.band.lo-b.band.lo)<.05&&
      Math.abs(a.depth-b.depth)<.08&&Math.abs(a.axis-b.axis)<.10))found.set(a.p,a);
  }
  return found;
}

function plan(m,key,parts,wheel,sample,owners){
  const brakes=new Map();
  if(!m.bones||parts.length<2)return brakes;
  const discs=[];
  function mount(p,kind,band){
    if(band.hi>.9||band.outboard>.5*wheel.width||band.inboard<-.85*wheel.width)return;
    const link=kind+'_'+key,bone=m.bones.findIndex(b=>b.name===link);
    const joint=m.bones[bone],parent=m.bones[joint?.parent];
    if(joint?.suspensionRole!==kind||joint.corner!==key||
       parent?.suspensionRole!==(kind==='caliper'?'camber':'hub')||parent.corner!==key)return;
    brakes.set(p,{...p,link,bone,coverCandidate:false});
    if(kind==='brakedisc')discs.push(band);
  }
  for(const p of parts){
    const owner=owners.get(p);
    if(owner)mount(p,owner.kind,owner.band??sample(p,wheel));
  }
  // Some discs have separate perforation decals. Require the same axial
  // plane and radial extent so a wheel-face vent stays on the wheel.
  if(discs.length)for(const p of parts){
    if(brakes.has(p)||!vent.test(p.name)||trim.test(p.name))continue;
    const b=sample(p,wheel);
    if(discs.some(d=>b.hi<=d.hi+.005&&b.lo>=d.lo-.005&&
       b.inboard>=d.inboard-.002&&b.outboard<=d.outboard+.002))mount(p,'brakedisc',b);
  }
  if(brakes.size===parts.length)brakes.clear();
  return brakes;
}

// Both wheel modes use the same render joints. Collision keeps the complete
// original wheel in source mode and a proxy in shared tyre mode.
function bind(m,corners,sample){
  const groups={},mounts=new Map();
  if(!m.bones)return groups;
  const sets=Object.fromEntries(corners.map(k=>[k,m.parts.filter(p=>p.link==='wheel_'+k)]));
  const owners=classify(corners,sets,m.wheels,sample);
  for(const k of corners){
    const group=plan(m,k,sets[k],m.wheels[k],sample,owners);
    if(!group.size)continue;
    groups[k]=Array.from(group.values(),p=>({id:p.id,link:p.link,triangles:p.indices.length/3}));
    for(const [p,replacement] of group)mounts.set(p,replacement);
  }
  if(mounts.size){
    m.physicalParts=m.parts;
    m.parts=m.parts.map(p=>mounts.get(p)??p);
    if(m.originalParts)m.originalParts=m.parts;
  }
  return groups;
}

function record(info,brakes){
  if(!brakes)return;
  info.brakes=brakes;
  info.brakeTriangles=info.brakes.reduce((n,row)=>n+row.triangles,0);
  info.fit.sourceTriangles+=info.brakeTriangles;
}

// Older bundles kept every brake on the rolling wheel. Their original
// triangle totals and draw bindings remain valid when replayed.
function count(info,key){
  if(info.brakes===undefined&&info.brakeTriangles===undefined)return 0;
  const seen=new Set();
  assert(Array.isArray(info.brakes)&&info.brakes.length,'missing brake assignments');
  let sum=0;
  for(const {id,link,triangles} of info.brakes){
    assert(typeof id==='string'&&!seen.has(id)&&
      (link==='caliper_'+key||link==='brakedisc_'+key)&&
      Number.isSafeInteger(triangles)&&triangles>0,'invalid brake assignment');
    seen.add(id);sum+=triangles;
  }
  assert.equal(sum,info.brakeTriangles,'brake triangle count mismatch');
  return sum;
}

function verify(draws,gpu,bones,tires,level){
  const expected=new Set(),found=new Set();
  const groups=tires.mode==='source'?Object.values(tires.brakes??{}):
    Object.values(tires.corners).map(c=>c.brakes);
  for(const group of groups)for(const item of group??[])expected.add(item.link);
  if(!expected.size)return;
  for(const draw of draws){
    const {fields}=draw.vb,slot=fields[8],binding=fields[17];
    const index=gpu.getUint16(slot.offset,true),joint=bones[index];
    if(!expected.has(joint?.name))continue;
    assert(binding?.width===8&&slot.width===2,'missing brake binding');
    const ids=V.native.fragment.indices(gpu,draw);
    assert(ids.length>=3,'empty brake draw');
    for(const i of ids)assert(gpu.getUint16(slot.offset+2*i,true)===index&&
      gpu.getUint16(binding.offset+8*i,true)===(0x8000|index),'invalid rigid brake binding');
    found.add(joint.name);
  }
  // Tiny decals can legitimately disappear at a distance.
  if(level==='hi')for(const name of expected)assert(found.has(name),'missing brake geometry '+name);
}
module.exports={bind,record,count,verify};
