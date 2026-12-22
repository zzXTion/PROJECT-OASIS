'use strict';
const assert=require('node:assert/strict');
// Auxiliary bound keys common to seven two-door and seven four-door samples.
// Unlike primary collision in root+40, these have local transforms keyed by
// joint name. Unknown volumes are omitted, not re-labelled as known roles.
const roles=Object.freeze({
  wheel_lf:0xdcbdc478,wheel_lr:0x19b3bdeb,wheel_rf:0xe2ab1cde,wheel_rr:0x15cd0341,
  door_dside_f:0x336c50f7,door_pside_f:0xf60c03e2,
  door_dside_r:0x5f4da707,door_pside_r:0x07742637,
  seat_recline_lf_mover:0xcb577320,seat_recline_rf_mover:0x939fe3a5
});
const xyz=[0,1,2];
function enclosures(rows,parts){
  const boxes=new Map();
  for(const {bone,positions,indices,ids} of parts){
    assert(Number.isInteger(bone)&&rows[bone],'辅助区域没有对应的关节');
    const {name}=rows[bone];
    if(!Object.hasOwn(roles,name))continue;
    const ix=indices??ids;
    if(!positions?.length||!ix?.length)continue;
    const box=boxes.get(name)||[[Infinity,Infinity,Infinity],[-Infinity,-Infinity,-Infinity]];
    assert(ix.length%3===0&&positions.length%3===0,'三角面列长度错误');
    for(const j of ix){
      assert(Number.isInteger(j)&&j>=0&&3*j+2<positions.length,'辅助区域顶点越界');
      for(const axis of xyz){
        const x=positions[3*j+axis];
        assert(Number.isFinite(x)&&Math.abs(x)<1000,'辅助区域坐标异常');
        box[0][axis]=Math.min(x,box[0][axis]);
        box[1][axis]=Math.max(x,box[1][axis]);
      }
    }
    boxes.set(name,box);
  }
  return boxes;
}
function primitive(frame,box){
  const {name}=frame;
  if(name.startsWith('seat_')){
    const r=.1,g=.4*r*r;
    return {kind:0,local:[0,0,0,1],origin:[0,0,0],radius:r,ext:[r,r,r],margin:r,inertia:[g,g,g,4*Math.PI*r**3/3]};
  }
  if(!box)return;
  const H=globalThis.VW.compiler.hinges.math;
  const [lo,hi]=box,half=xyz.map(i=>(hi[i]-lo[i])/2);
  const side=frame.world[12]<0?1:-1;
  if(name.startsWith('wheel_')){
    const center=H.row(frame.world,3);
    const extents=xyz.map(i=>Math.max(hi[i]-center[i],center[i]-lo[i]));
    const r=Math.max(extents[1],extents[2]),w=extents[0];
    if(!(w>.0005&&r>.0005))return;
    const axis=H.matrix([[0,1,0],[-side,0,0],[0,0,side]],center);
    const local=H.quat(H.mul(axis,frame.inverse));
    const g=r*r/4+w*w/3;
    return {kind:14,local,origin:[0,0,0],radius:Math.hypot(r,w),ext:[r,w,r],margin:0,
      inertia:[g,r*r/2,g,2*w*Math.PI*r*r],extra:[r,r,2*w,1,1]};
  }
  // A thin patch on the inward side of the door. This is an
  // approximation until a marked window/handle region is supplied.
  const center=[side>0?hi[0]:lo[0],lo[1]+half[1],lo[2]+1.4*half[2]];
  const x=Math.min(half[2],.05),y=Math.min(half[1],.05),z=.0005;
  if(!(x>=z&&y>=z))return;
  const axis=H.matrix([[0,0,-side],[0,1,0],[side,0,0]],center);
  const local=H.mul(axis,frame.inverse);
  return {kind:3,local:H.quat(local),origin:H.row(local,3),radius:Math.hypot(x,y,z),ext:[x,y,z],margin:z*.25,
    inertia:[(y*y+z*z)/3,(x*x+z*z)/3,(x*x+y*y)/3,8*x*y*z]};
}
function writeVolumes(arena,rows,parts){
  const {alloc,link,word,dword,floats}=arena,boxes=enclosures(rows,parts),items=[];
  for(const frame of rows){
    if(!Object.hasOwn(roles,frame.name))continue;
    const shape=primitive(frame,boxes.get(frame.name));
    if(shape)items.push({frame,shape});
  }
  if(!items.length)return 0;
  const head=alloc(32),links=alloc(64*items.length);
  word(48,1);word(50,1);link(56,head);link(head,links);dword(head+12,16);dword(head+16,items.length);
  items.forEach(({frame,shape},i)=>{
    const {kind,local,origin,radius,ext,margin,inertia,extra}=shape;
    const at=links+64*i,q=alloc(extra?144:112);
    floats(at,local);floats(at+16,origin);link(at+32,q);
    dword(at+44,16);dword(at+48,0x03e00000);dword(at+56,frame.key);
    dword(q+16,0x100|kind);floats(q+20,[radius]);dword(q+24,roles[frame.name]);
    floats(q+32,[...ext,margin,...ext.map(x=>-x)]);dword(q+60,1);dword(q+76,0x317b);
    floats(q+96,inertia);if(extra)floats(q+112,extra);
  });
  return items.length;
}
module.exports={writeVolumes,roles};
