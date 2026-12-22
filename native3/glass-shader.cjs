'use strict';
const assert=require('node:assert/strict');
const {paneProjection}=require('./glass-break.cjs');

// Calibration: clear vertices (colour 1 alpha 255) in the first twenty
// functional catalogue entries, base level. 18/20 relevant draws share
// shader variant 2 between sides. Use modal pane tags and median channel
// bounds, never a donor vertex, pane texture or per-vehicle lookup.
// Tags: colour 1 red on each side of the centreline, colour 13 upper
// three bytes, then ranges of colour 1 green and colour 13 red.
const profiles={
  windscreen:   [93,94,0x00ffff00, 13,217,50,74],
  windscreen_r: [97,98,0x0200ff00, 62,255,48,75],
  window_lf:    [101,101,0x01000000,133,237,42,74],
  window_rf:    [105,105,0x01000000,134,231,45,75],
  window_lr:    [103,103,0x03000000, 13, 24,45,89],
  window_rr:    [107,107,0x03000000, 13, 33,42,78]
};
const channels=[1,12,13,3,4,14,15];
const clamp=t=>Math.min(1,Math.max(0,t));
const lerp=(a,b,t)=>a+(b-a)*t;
const pack=(u,v)=>Math.round(u*8192)|(Math.round(v*8192)<<16);
const charts={
  windscreen:[.455,.045,.016,.249],windscreen_r:[.929,.572,.016,.249],
  window_lf:[.020,.463,.354,.491],window_rf:[.020,.463,.644,.507],
  window_lr:[.552,.795,.346,.491],window_rr:[.552,.795,.662,.507]
};

// Project both sides in the exterior VGWC frame. Inward offsets, reversed
// winding or a different inner tessellation must not mirror the crack UV.
function projections(items){
  const result=new Map();
  for(const p of items){
    if(!p.pane||p.paneSide!==0)continue;
    assert(Object.hasOwn(profiles,p.pane),'unknown glass pane');
    assert(!result.has(p.pane),'expected a single exterior draw per pane');
    result.set(p.pane,paneProjection(p));
  }
  return result;
}
function words(part,projection,visit){
  assert(projection,'glass pane missing exterior projection');
  const {width,height,project}=projection,{positions,pane,paneSide}=part;
  for(let i=0;i<positions.length;i+=3){
    const [px,py]=project(positions.subarray(i,i+3));
    const u=clamp((px-.5)/(width-1)),v=clamp((py-.5)/(height-1));
    assert(Number.isFinite(u+v),'invalid pane projection');
    visit(i/3,shade(pane,paneSide,positions[i]<0,u,v));
  }
}
function shade(pane,paneSide,negative,u,v){
    const [left,right,kind,g0,g1,r0,r1]=profiles[pane];
    const front=pane==='windscreen',rear=pane==='windscreen_r',rf=pane==='window_rf',rr=pane==='window_rr';
    const red=negative?left:right,green=Math.round(lerp(g0,g1,v));
    const c1=(0xffff0000|green<<8|red)>>>0;
    const c12=0x0000ffff|(paneSide<<24),c13=kind|Math.round(lerp(r0,r1,v));
    // Channel 3 stays in one clear chart, avoiding the opaque border.
    // Channels 4/14 use the body atlas orientation. Channel 15 keeps the
    // two windscreens above the side windows, mirrored at the belt line.
    const [u0,u1,v0,v1]=charts[pane],d=pack(lerp(u0,u1,u),lerp(v0,v1,v));
    let a,b,c;
    if(front){
      a=pack(lerp(.500,.533,u),lerp(.113,.142,v));
      b=pack(lerp(.500,.382,v),lerp(.431,.215,u));
      c=pack(lerp(.421,.257,v),lerp(.753,.486,u));
    }else if(rear){
      a=pack(lerp(.545,.369,u),lerp(.028,.255,v));
      b=pack(lerp(.696,.780,v),lerp(.263,.394,u));
      c=pack(lerp(.663,.793,v),lerp(.520,.675,u));
    }else if(rr||pane==='window_lr'){
      a=pack(lerp(.455,.508,u),lerp(.117,.122,v));
      b=rr?pack(lerp(.581,.677,u),lerp(.219,.179,v)):pack(lerp(.656,.725,u),lerp(.405,.455,v));
      c=pack(lerp(.544,.621,u),rr?lerp(.496,.434,v):lerp(.733,.792,v));
    }else{
      a=pack(lerp(.431,.516,u),lerp(.118,.134,v));
      b=pack(lerp(.502,.637,u),rf?lerp(.223,.165,v):lerp(.417,.466,v));
      c=pack(lerp(.376,.550,u),rf?lerp(.494,.423,v):lerp(.743,.813,v));
    }
    return [c1,c12,c13,a,b,c,d];
}
function apply(vb,part,frames){
  const view=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.byteLength);
  const starts=channels.map((ch,k)=>{
    const lane=vb.lanes.find(l=>l.ch===ch);
    assert(lane?.width===4&&lane.format===(k<3?38:40),'invalid pane vertex lane');
    return lane.start;
  });
  words(part,frames.get(part.pane),(i,row)=>{
    for(let k=0;k<row.length;k++)view.setUint32(starts[k]+4*i,row[k],true);
  });
}
function verify(gpu,vb,part,frames){
  assert.equal(vb.n,part.positions.length/3,'glass vertex count mismatch');
  const starts=channels.map((ch,k)=>{
    const lane=vb.fields[ch];
    assert(lane?.width===4&&lane.format===(k<3?38:40),'invalid glass stream');
    return lane.offset;
  });
  words(part,frames.get(part.pane),(i,row)=>{
    for(let k=0;k<row.length;k++){
      assert.equal(gpu.getUint32(starts[k]+4*i,true),row[k],'glass colour or UV mismatch');
    }
  });
}
// Registration has only the packed model. Invert the crack chart and
// check the other three charts and colours against it, allowing for the
// quantization of the two separately packed coordinates.
function verifyPane(gpu,vb,pane){
  assert(Object.hasOwn(profiles,pane),'unknown glass pane');
  const starts=channels.map((ch,k)=>{
    const lane=vb.fields[ch];
    assert(lane?.width===4&&lane.format===(k<3?38:40),'invalid glass stream');
    return lane.offset;
  });
  const side=gpu.getUint8(starts[1]+3),[u0,u1,v0,v1]=charts[pane];
  assert(side<=1,'invalid glass side');
  let minU=1,maxU=0,minV=1,maxV=0;
  for(let i=0;i<vb.n;i++){
    const [c1,c12,c13,a,b,c,d]=starts.map(offset=>gpu.getUint32(offset+4*i,true));
    const u=((d&65535)/8192-u0)/(u1-u0),v=((d>>>16)/8192-v0)/(v1-v0);
    assert(u>=-.001&&u<=1.001&&v>=-.001&&v<=1.001,'invalid glass UV chart');
    minU=Math.min(minU,u);maxU=Math.max(maxU,u);minV=Math.min(minV,v);maxV=Math.max(maxV,v);
    const row=shade(pane,side,(c1&255)===profiles[pane][0],clamp(u),clamp(v));
    assert((c1&0xffff00ff)===(row[0]&0xffff00ff)&&Math.abs((c1>>8&255)-(row[0]>>8&255))<=1&&
      c12===row[1]&&(c13>>>8)===(row[2]>>>8)&&Math.abs(c13-row[2])<=1,'invalid glass colour');
    for(const [k,x] of [a,b,c].entries()){
      const y=row[k+3];
      assert(Math.abs((x&65535)-(y&65535))<=2&&Math.abs((x>>>16)-(y>>>16))<=2,'inconsistent glass UV');
    }
  }
  if(!side)assert(minU<.001&&maxU>.999&&minV<.001&&maxV>.999,'incomplete glass chart');
  return side;
}
function verifyMaterial(buffer,gpuOffset){
  const cpu=new DataView(buffer,16,gpuOffset-16),u=p=>cpu.getUint32(p,true);
  function ref(p){
    const q=u(p)-0x50000000;
    assert(!u(p+4)&&q>=512&&q<cpu.byteLength,'invalid glass pointer');
    return q;
  }
  const table=ref(ref(ref(24)+16)+16),shader=ref(table+4*8);
  const rule=require('./effects-common.cjs').applyCommon(require('./effects.json')).glass;
  const data=ref(shader+8),slots=ref(shader+16),keys=ref(shader+32);
  assert(u(shader)===0xfa9cc069&&u(shader+4)===0x6d657461&&u(shader+24)===2&&
    u(shader+56)===(584<<16|256)&&u(shader+60)===0xff02&&ref(data)===data+8&&slots===data+408,'invalid glass shader');
  assert(rule.uniforms.every((x,i)=>u(data+8+4*i)===x)&&rule.keys.every((x,i)=>u(keys+4*i)===x),'invalid glass uniforms');
  for(const [i,entry] of rule.slots.entries()){
    const at=slots+8*i;
    if(!entry){assert(!u(at)&&!u(at+4),'unexpected glass texture');continue}
    const tag=ref(ref(at)+48),prefix=ref(tag)-5;
    assert(u(prefix)===6&&u(prefix+8)===entry[1]&&cpu.getBigUint64(tag+8,true)===BigInt('0x'+entry[0]),'invalid glass texture');
  }
}
module.exports={projections,apply,verify,verifyPane,verifyMaterial};
