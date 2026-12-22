'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const {types}=require('./effects.cjs');

const protectedOwner=/^(?:wheel_|steering|mirror_|window_|windscreen|plate_)/;
const glass=/glass|lens|(?:^|[ _-])gls(?:[ _-]|$)|透镜|灯罩|灯玻璃/i;
const other=/interior|dashboard|windscreen|window|mirror|decal|sticker|platelight|仪表|后视镜|车窗|贴花|牌照灯/i;
const lampOwner=/^(?:headlightcase_[lr]f|taillightcase_[lr]|brakelight_m)$/;
function isLens(p,bounds){
  if(p.role!=='车灯'||p.pane||p.lampLens||p.lampU||p.mirrorLens||protectedOwner.test(p.link)||
    p.alphaMode!=='BLEND'||!Number.isFinite(p.alpha)||p.alpha<=0||p.alpha>=1)return false;
  const label=p.name+' '+p.material;
  if(other.test(label))return false;
  // Emissive textures can have an almost opaque blended backing. A
  // genuinely tinted lens can also carry a small emissive factor.
  const optical=glass.test(label);
  if(p.lampEmitter||Number.isInteger(p.lampTexture)){
    if(!optical||p.alpha>=.9)return false;
  }
  if(!optical&&(p.alpha>=.8||/plastic|metal|housing|bracket|backfac|emiss|emit|led|lights?[_ -]?(?:source|mask)|lmask|灯壳|支架|发光|灯芯/i.test(label)))
    return false;
  if(lampOwner.test(p.link))return true;
  // Shared shells sometimes stay on the body or a hatch instead of a
  // separate lamp joint. Only recognise these near the vehicle ends.
  const b=p.bounds;
  if(!b||!bounds)return optical;
  const offset=Math.abs((b[1]+b[4]-bounds[1]-bounds[4])*.5);
  return offset>.18*(bounds[4]-bounds[1])&&(optical||/lamp|light|车灯/i.test(label));
}
function mark(lamps,parts){
  const bounds=[0,Infinity,0,0,-Infinity,0];
  for(const p of parts)if(p.bounds){
    bounds[1]=Math.min(bounds[1],p.bounds[1]);
    bounds[4]=Math.max(bounds[4],p.bounds[4]);
  }
  const covers=[];
  for(const p of parts)if(isLens(p,bounds)){
    p.sourceLens=true;p.paintable=false;p.keep=true;
    if(p.uv)p.lampUV=p.uv;
    covers.push({id:p.id,link:p.link,alpha:p.alpha});
  }
  if(covers.length)lamps.sourceLenses=covers;
}
// Coarse clusters on opposite sides of a narrow lamp aperture can seal
// the opening. Protect only the edges in front of a selected light source.
function markOpenings(parts,selected){
  const zones=[];
  for(const p of selected)if(p.lampCore&&p.bounds){
    const [x,y,z,r,t,h]=p.bounds;
    if(y*t<=0)continue;
    zones.push([x-.025,y-(y>0?.02:.16),z-.025,r+.025,t+(y>0?.16:.02),h+.025]);
  }
  if(!zones.length)return;
  for(const p of parts){
    const b=p.bounds;
    if(!b||p.lampCore||p.sourceLens||p.pane||p.lampDuplicate||
      (!p.lampHousing&&!/^(?:bumper|wing)_/.test(p.link)))continue;
    const v=p.positions;
    for(const q of zones){
      if(b[3]<q[0]||b[0]>q[3]||b[4]<q[1]||b[1]>q[4]||b[5]<q[2]||b[2]>q[5])continue;
      for(let i=0;i<v.length;i+=3){
        if(v[i]<q[0]||v[i]>q[3]||v[i+1]<q[1]||v[i+1]>q[4]||v[i+2]<q[2]||v[i+2]>q[5])continue;
        (p.lampEdge??=new Uint8Array(v.length/3))[i/3]=1;
      }
    }
  }
}
// An imported cover keeps the physical case joint. Only synthetic covers
// sit on a separate *_glass bone. Both use the stock transparent trim pass.
function checkDraw(gpu,{vb,shader,effect},bone){
  assert(bone&&!bone.lampLens&&!bone.lampControl&&!protectedOwner.test(bone.name)&&
    effect===types.trim&&shader===3&&vb.fields[3]?.width===4,'invalid lamp cover material');
  for(const [ch,value] of [[1,0xffffff3f],[12,2],[13,0x00808000]]){
    const field=vb.fields[ch];
    assert(field?.width===4,'missing lamp cover colour');
    for(let i=0;i<vb.n;i++)assert.equal(gpu.getUint32(field.offset+4*i,true),value,'invalid lamp cover colour');
  }
}
function verify({gpu,levels,buffer},bones,lamps){
  const covers=lamps.sourceLenses??[],ids=new Set(),targets=new Map();
  if(covers.length){
    const cpu=new DataView(buffer,16,gpu.byteOffset-16);
    const ref=at=>cpu.getUint32(at,true)-0x50000000;
    const shader=ref(ref(ref(ref(24)+16)+16)+8*3);
    assert(cpu.getUint32(shader,true)===types.trim&&cpu.getUint16(shader+56,true)===256&&
      cpu.getUint32(shader+60,true)===0xff02,'missing transparent lamp cover pass');
  }
  for(const {id,link,alpha} of covers){
    assert(typeof id==='string'&&!ids.has(id)&&typeof link==='string'&&Number.isFinite(alpha)&&alpha>0&&alpha<1,
      'invalid lamp cover source');
    ids.add(id);targets.set(link,(targets.get(link)||0)+1);
  }
  const sourceLensFaces=levels.map(draws=>{
    const missing=new Map(targets);
    let count=0;
    for(const draw of draws){
      if(draw.effect!==types.trim)continue;
      const bone=bones[gpu.getUint16(draw.vb.fields[8].offset,true)];
      if(bone?.lampLens)continue;
      checkDraw(gpu,draw,bone);
      assert(targets.has(bone.name),'unexpected lamp cover owner');
      // A single large primitive can span several draws on the same joint.
      missing.set(bone.name,missing.get(bone.name)-1);
      count+=V.native.fragment.indices(gpu,draw).length/3;
    }
    for(const remaining of missing.values())assert(remaining<=0,'missing transparent lamp cover');
    return count;
  });
  return covers.length?{sourceLensFaces}:{};
}
module.exports={isLens,mark,markOpenings,checkDraw,verify};
