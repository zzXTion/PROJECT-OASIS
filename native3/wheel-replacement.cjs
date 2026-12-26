'use strict';
// 1.0.2.1. The index is the dominant direction of local X on both stock
// rear camber controls. It contains no transforms, dimensions or models.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),C=V.compiler;
const {Arena}=require('./arena.cjs');
const R=require('./rig.cjs');
const groups=require('./wheel-rear-axes.json');
const {matrix,row,quat,mul,inverse,unit,cross,near}=C.hinges.math;
const corners=['lr','rr'];
const byTarget=new Map(Object.entries(groups).flatMap(([mode,ids])=>ids.map(id=>[id,mode])));
const message=()=>V.i18n?.locale==='en'?'Rebuild the vehicle to refresh the rear suspension.':'请重新生成车辆以更新后悬挂。';

// Move the fixed change of basis off the animated camber joint. Overwriting
// the local rotation of the original camber with a transverse axle's neutral
// rotation would otherwise leave the wheel aligned to the upright's long axis.
// Keep chassis, arms, drive targets, caliper, hub, disc and tyre in bind pose.
function plan(summary,target){
  const mode=byTarget.get(target);
  assert(mode,message());
  if(mode==='upright'||!summary.bones.some(b=>b.suspensionRole))return null;
  const original=summary.bones,bones=original.map(b=>({...b})),before=R.frames(original);
  const x=mode==='transverse'?[1,0,0]:[0,1,0];
  const y=unit(cross([0,0,1],x)),local=matrix([x,y,cross(x,y)],[0,0,0]);
  const changed=new Set(),moved=new Set();
  for(const key of corners){
    const find=role=>original.findIndex(b=>b.corner===key&&b.suspensionRole===role);
    const start=find('deform_skinbone_001'),pivot=find('link_mid_lookat'),camber=find('camber');
    assert(start>0&&pivot===start+3&&camber===pivot+1&&
      find('driveshaft_lookat')===start+1&&find('link_lwr_lookat')===start+2&&
      before[start].end===start+1&&original[camber].parent===pivot,message());
    // The rear shaft has an unskinned rigid helper. Reuse its slot so the
    // wheel and disc indices, vertex ownership, collision and glass bindings
    // stay byte-compatible. Keep the tree depth first for the engine.
    for(let i=start;i<=pivot;i++){
      assert(!summary.assignments.some(p=>p.link===original[i].name),message());
      moved.add(i);
      changed.add(i);
    }
    for(let i=start;i<pivot;i++)bones[i]={...original[i+1]};
    for(let i=start;i<bones.length;i++){
      if(i===pivot)continue;
      const b=bones[i];
      if(b.parent>start&&b.parent<=pivot){
        b.parent--;
        changed.add(i);
      }
    }
    const position=original[camber].position;
    // Row-vector convention: camberLocal * mountLocal * uprightWorld.
    const desired=mul(inverse(local),before[camber].world);
    bones[pivot]={name:'mount_'+key,parent:pivot-1,position,corner:key,suspensionRole:'mount',
      rotation:quat(mul(desired,before[pivot].inverse))};
    bones[camber]={...original[camber],rotation:quat(local)};
    changed.add(camber);
  }
  const rows=R.frames(bones);
  const byName=new Map(rows.map(b=>[b.name,b]));
  for(const b of before){
    if(moved.has(b.index)&&b.suspensionRole==='deform_skinbone_001')continue;
    const n=byName.get(b.name);
    assert(n&&near(b.world,n.world)&&near(b.inverse,n.inverse),message());
    if(!moved.has(b.index))assert.equal(b.index,n.index,message());
  }
  return {mode,bones,rows,changed,moved,local};
}

// Rebuild the local skeleton, including its parent table, compressed names,
// inverse bind poses, lookup directory and signatures. JSON serialisation
// drops the sign of -0. Accept only that change in float values and its
// bind marker, independently validated by verifyRig before rewriting.
function matches(a,cpu,sk,table,parents){
  const view=new DataView(cpu.buffer,cpu.byteOffset,cpu.byteLength);
  for(let i=sk;i<a.used;i++)if(a.bytes[i]!==cpu[i]){
    if(i>=sk+104&&i<sk+108)continue;
    if(i<table||i>=parents||i%4!==3||a.view.getFloat32(i-3,true)!==0||view.getFloat32(i-3,true)!==0)return false;
  }
  return true;
}
function apply(data,summary,fit,level){
  const buffer=data.buffer;
  assert(data.byteOffset===0&&data.length===buffer.byteLength);
  R.verifyRig(buffer,{bones:summary.bones,lamps:summary.lamps});
  const layout=V.native.fragment.layout(buffer);
  for(const draws of layout.levels)for(const {vb} of draws){
    const field=vb.fields[8];
    assert(field&&(field.width===1||field.width===2),message());
    for(let i=0;i<vb.n;i++){
      const joint=field.width===1?layout.gpu.getUint8(field.offset+i):layout.gpu.getUint16(field.offset+2*i,true);
      if(fit.moved.has(joint))assert.fail(message());
    }
  }
  const r=C.hinges.reader(buffer,fit.bones.length),draw=r.ref(24,272),sk=r.ref(draw+24,128);
  const cpu=data.subarray(16,16+(new DataView(buffer).getUint32(8,true)&~15));
  const write=bones=>{
    const a=new Arena(Math.min(cpu.length,sk+1024*1024));
    a.used=sk;
    const info=R.writeRig(a,{draw,bones,auxiliary:false});
    assert.equal(info.sk,sk);
    return a;
  };
  const old=write(summary.bones),next=write(fit.bones);
  // The optional surface block lives outside the rebuilt skeleton. Validate
  // its ownership and size both before and after changing the rear joints.
  const required=!!(summary.layers.mid.lampSurfaces||summary.layers.hi.lampSurfaces);
  const surfaces=require('./lamp-surface-table.cjs');
  const verifyTable=bones=>assert.deepEqual(surfaces.verify(layout,bones,level,required),
    summary.layers[level].lampSurfaces,'lamp surface table report mismatch');
  verifyTable(summary.bones);
  for(const a of [old,next])a.bytes.set(cpu.subarray(sk+80,sk+88),sk+80);
  assert(next.used<=old.used&&matches(old,cpu,sk,r.bones,r.ref(sk+64,2*fit.bones.length)),message());
  cpu.set(next.bytes.subarray(sk,old.used),sk);
  for(const field of [24,144,232])cpu.set(next.bytes.subarray(draw+field,draw+field+8),draw+field);
  if(level==='base'){
    // Only rigid helper rows change. In particular, never rewrite a body
    // sample as rigid or reassign a collision owner to a different joint.
    const full=r.ref(r.ref(160,336)+32,48*fit.bones.length);
    const compact=r.ref(r.ref(232,208)+32,8*fit.bones.length);
    const view=new DataView(buffer,16,cpu.length);
    for(const i of fit.changed){
      const at=full+48*i,short=compact+8*i,b=fit.rows[i];
      assert(r.w(at)===512&&r.w(at+4)===65535&&r.w(at+6)===65535&&r.w(at+8)===65535&&
        r.w(short)===65535&&r.w(short+2)===65535&&r.w(short+4)===65535,message());
      view.setUint16(at+2,b.parent,true);
      view.setUint16(short+6,b.parent,true);
      row(b.world,3).forEach((v,j)=>view.setFloat32(at+16+4*j,v,true));
      quat(b.world).forEach((v,j)=>view.setFloat32(at+32+4*j,v,true));
    }
  }
  verifyTable(fit.bones);
  const result=C.readRig(buffer);
  for(const key of corners){
    const camber=result.bones.find(b=>b.name==='camber_'+key);
    assert(near(camber.local,fit.local),message());
    assert(near(result.mounts[key],camber.world.slice(12,15)),message());
  }
}
module.exports={plan,apply};
