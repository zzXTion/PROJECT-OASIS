'use strict';
// Shared exterior material selectors. The high byte in attribute 1 is an
// index, not RGB. The rest of each 12/36-byte slot remains the standard
// fallback, as in the common minimal 1.0.2.1 finish combination.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const palette=new Map([[11,[0x42725904,0x10cac127]],[23,[0xea45bdf1,0x0f474dc0]]]);
const lamp=1,other=2;
function scan(usage,{levels,gpu},bones){
  for(const draws of levels)for(const draw of draws){
    const {vb,effect}=draw,c=vb.fields[1],j=vb.fields[8];
    if(!c||c.width!==4)continue;
    const addressed=(effect===0x03b27476||effect===0x476ac73a)&&vb.fields[15]?.width===4&&
      vb.fields[13]?.width===4&&j?.width===2;
    const ids=V.native.fragment.indices(gpu,draw);
    for(let i=0;i<ids.length;i++){
      const v=ids[i],slot=gpu.getUint8(c.offset+4*v+3);
      if(!palette.has(slot))continue;
      const owner=addressed&&bones[gpu.getUint16(j.offset+2*v,true)];
      const match=owner?.lampControl&&(slot===11||/^headlight_[lr]$/.test(owner.name));
      usage.set(slot,(usage.get(slot)||0)|(match?lamp:other));
    }
  }
}
function selected(usage){
  // A stream palette is shared by all LODs. A collision anywhere leaves
  // that slot untouched, even if the high-detail lamp uses it exclusively.
  return [...palette.keys()].filter(slot=>usage.get(slot)===lamp);
}
function options(slots=[]){
  assert(Array.isArray(slots)&&slots.length<=palette.size&&
    slots.every((s,i)=>palette.has(s)&&(!i||s>slots[i-1])),'invalid lamp finish selectors');
  return slots.length?{lampFinishSlots:slots.slice()}:{};
}
function write(paints,surfaces,slots=[]){
  for(const slot of slots){
    const [paint,finish]=palette.get(slot);
    paints.writeUInt32LE(paint,slot*12);surfaces.writeUInt32LE(finish,slot*36);
  }
}
function read(paints,surfaces){
  const slots=[];
  for(const [slot,[paint,finish]] of palette){
    const p=paints.readUInt32LE(slot*12)===paint,s=surfaces.readUInt32LE(slot*36)===finish;
    assert(p===s,'incomplete lamp finish '+slot);
    if(p)slots.push(slot);
  }
  return options(slots);
}
module.exports={scan,selected,options,write,read};
