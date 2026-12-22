'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const {types}=require('./effects.cjs');
const rules=require('./effects-common.cjs').applyCommon(require('./effects.json'));
const clamp=x=>Math.min(1,Math.max(0,x));
const pack=(u,v)=>(Math.round(u*8192)|(Math.round(v*8192)<<16))>>>0;

// Common colour 12 alpha values observed on exterior surfaces in the local
// 148-car set. They correlate with part and position, not with bone indices.
// Never use an interpolated region between two parts. The exact engine
// response to each region is still subject to in-game comparison.
const zones={
  bonnet:[0,1],boot:[6,7],bumper_f:[12,13,14,15],bumper_r:[18,19,20,21],
  door_dside_f:[24,25,26],door_dside_r:[28,29,30],
  door_pside_f:[32,33,34],door_pside_r:[36,37,38],
  mirror_l:[91],mirror_r:[92],wing_lf:[83],wing_rf:[87],wing_lr:[71],wing_rr:[77],
  spoiler:[65,66],chassis:[71,77,83,87,52,54]
};
const allowed=name=>Object.hasOwn(zones,name);
function depth(map,z){
  if(!map.flat)return clamp((map.z1-z)/map.rise);
  if(!map.side&&!map.end)return .5;
  return clamp(.5+(map.cz-z)/((map.side?map.width:map.length)*.94));
}
function region(name,map,x,y,z){
  const list=zones[name];
  assert(list,'unknown paint region');
  if(list.length===1)return list[0];
  const dx=x-map.cx,right=+(dx>=0),drop=depth(map,z);
  if(list.length===2)return list[right];
  if(list.length===3)return list[drop>.82?2:drop>.56?1:0];
  if(list.length===4){
    const width=map.flat?map.width*.47:map.side.run;
    return list[Math.abs(dx)<width*.46?1+right:3*right];
  }
  if(drop<.22)return list[4+right];
  return list[(y>map.cy?2:0)+right];
}

// Remap vertices after the normal meshlet-size partition, before damage
// anchors are sampled. One source index may be used by two region labels.
// The number of output vertices never exceeds the original index count.
function partition(item,name,map){
  const {positions:p,normals:n,ids}=item;
  assert(item.nativePaint&&map&&!item.bind&&ids.length<=65535,'invalid paint partition');
  const lookup=new Map(),remap=new Uint16Array(ids.length),tags=new Uint8Array(ids.length);
  for(let j=0;j<ids.length;j+=3){
    const a=3*ids[j],b=3*ids[j+1],c=3*ids[j+2];
    const zone=region(name,map,(p[a]+p[b]+p[c])/3,(p[a+1]+p[b+1]+p[c+1])/3,(p[a+2]+p[b+2]+p[c+2])/3);
    for(let k=j;k<j+3;k++){
      const key=ids[k]*256+zone;
      let ix=lookup.get(key);
      if(ix===undefined){ix=lookup.size;lookup.set(key,ix);tags[ix]=zone}
      remap[k]=ix;
    }
  }
  if(lookup.size!==p.length/3||!ids.every((id,i)=>id===remap[i])){
    const positions=new Float32Array(3*lookup.size),normals=new Float32Array(positions.length);
    for(const [key,i] of lookup){
      const start=3*(key>>>8);
      for(let k=0;k<3;k++){positions[3*i+k]=p[start+k];normals[3*i+k]=n[start+k]}
    }
    item.positions=positions;item.normals=normals;
  }
  item.ids=remap;item.paintZones=tags.slice(0,lookup.size);
}

// Use one fitted surface in rest space across all paintable joints and
// render layers. Derive the auxiliary charts from the quantized UV14 so
// registration can check their layout without the GLB. The 0.5..1 band in
// UV15 is shared by the stock exterior. UV3 stays on the blank swatch.
const swatch=pack(.004,.996);
function auxiliary(chart,red,detail,exterior,i){
  const u=(chart&65535)/8192,v=(chart>>>16)/8192;
  const d=(red-48)/207;
  detail[i]=pack(.5+(u-.5)*(.88+.12*d),.325+(v-.5)*(.58+.06*d));
  exterior[i]=pack(.5+(u-.5)*(.95+.05*d),.75+(v-.5)*.5);
}
// Compact UVs have a 1/8192 step. A sliver with area in the full chart
// can round onto one line in a smaller band. Try the nearest grid points
// without flipping or collapsing any adjacent triangle. The source chart,
// rest positions, colour fields and triangle order are never modified.
const shifts=[1,-1,65536,-65536,65537,-65537,65535,-65535,2,-2,131072,-131072];
function repair(uv,chart,ids){
  const first=new Int32Array(uv.length).fill(-1),next=new Int32Array(ids.length);
  for(let i=0;i<ids.length;i++){
    next[i]=first[ids[i]];
    first[ids[i]]=i;
  }
  function area(data,j){
    const a=data[ids[j]],b=data[ids[j+1]],c=data[ids[j+2]],x=a&65535,y=a>>>16;
    return ((b&65535)-x)*((c>>>16)-y)-((c&65535)-x)*((b>>>16)-y);
  }
  function safe(i,moved,old){
    let degree=0;
    for(let at=first[i];at!==-1;at=next[at]){
      // Very high-valence fans are poor candidates for a local fix.
      if(++degree>128)return false;
      const j=at-at%3;
      uv[i]=old;
      const prev=area(uv,j);
      uv[i]=moved;
      const after=area(uv,j);
      if(prev&&prev*after<=0)return false;
      if(!prev&&after*area(chart,j)<0)return false;
    }
    return true;
  }
  for(let j=0;j<ids.length;j+=3){
    if(area(uv,j)||!area(chart,j))continue;
    tryMove:for(const step of shifts)for(let k=j;k<j+3;k++){
      const i=ids[k],old=uv[i],moved=old+step;
      uv[i]=moved;
      if(area(uv,j)&&safe(i,moved,old))break tryMove;
      uv[i]=old;
    }
  }
}
function streams(part,map,low,visit){
  assert(part.nativePaint&&part.paintable&&!part.badgeUV&&!part.nativeTire&&map,'invalid native paint draw');
  const p=part.positions,uv=V.compiler.surfaceMap.uv(map,p);
  const n=p.length/3,detail=new Uint32Array(n),exterior=new Uint32Array(n),charts=new Uint32Array(n);
  for(let i=0;i<n;i++){
    const chart=pack(uv[2*i+1],1-uv[2*i]);
    // Preserve the tested 0.12.2 primary selector, UV3 swatch, UV14
    // projection, red height ramp and low pass colour 13.
    const d=map.flat ? .5 : depth(map,p[3*i+2]),side=map.flat?0:clamp((Math.abs(p[3*i]-map.cx)/map.side.run-.55)/.4);
    const red=Math.round(48+207*d),green=Math.round(128-64*side*clamp(2*d));
    const zone=part.paintZones?.[i]??region(part.link||'chassis',map,p[3*i],p[3*i+1],p[3*i+2]);
    charts[i]=chart;auxiliary(chart,red,detail,exterior,i);
    visit(i,1,0);
    visit(i,12,zone<<24|0xff0000|green<<8|red);
    if(low)visit(i,13,255);
    visit(i,3,swatch);visit(i,14,chart);
  }
  for(const [ch,data] of [[4,detail],[15,exterior]]){
    repair(data,charts,part.ids??part.indices);
    for(let i=0;i<n;i++)visit(i,ch,data[i]);
  }
  // The normal atlas has its own UV lane. Build tangents against the
  // stored coordinates, including any corrections to fine triangles.
  for(let i=0;i<n;i++){
    uv[2*i]=(detail[i]&65535)/8192;uv[2*i+1]=(detail[i]>>>16)/8192;
  }
  return uv;
}
function checkDraw(gpu,starts,n,indices,name,low){
  const detail=new Uint32Array(n),exterior=new Uint32Array(n),charts=new Uint32Array(n);
  const word=(ch,i)=>gpu.getUint32(starts[ch]+4*i,true);
  for(let i=0;i<n;i++){
    const colour=word(12,i),zone=colour>>>24,red=colour&255,green=colour>>>8&255,chart=word(14,i);
    assert(allowed(name)&&zones[name].includes(zone)&&word(1,i)===0&&
      (colour>>>16&255)===255&&red>=48&&green>=64&&green<=128&&(!low||word(13,i)===255),
      'invalid native paint region or colour');
    assert((chart&65535)<=8192&&(chart>>>16)<=8192&&word(3,i)===swatch,'invalid native paint UV charts');
    charts[i]=chart;auxiliary(chart,red,detail,exterior,i);
  }
  const zone=j=>word(12,indices[j])>>>24;
  for(let j=0;j<indices.length;j+=3)assert(zone(j)===zone(j+1)&&zone(j)===zone(j+2),
    'mixed native paint regions within triangle');
  for(const [ch,data] of [[4,detail],[15,exterior]]){
    repair(data,charts,indices);
    for(let i=0;i<n;i++)assert.equal(word(ch,i),data[i],'invalid native paint UV chart '+ch);
  }
}

// Primary paint and atlas shaders share an ABI, but the atlas has its own
// texture keys and overrides. Verify the actual primary/low bindings here.
function verifyMaterial(buffer,gpuOffset,low){
  const cpu=new DataView(buffer,16,gpuOffset-16),u=p=>cpu.getUint32(p,true);
  function ref(p){
    const q=u(p)-0x50000000;
    assert(!u(p+4)&&q>=512&&q<cpu.byteLength,'invalid paint pointer');
    return q;
  }
  const table=ref(ref(ref(24)+16)+16),shader=ref(table+(low?8:0));
  const key=low?'low':'paint',rule=rules[key];
  const data=ref(shader+8),slots=ref(shader+16),keys=ref(shader+32);
  assert(u(shader)===types[key]&&u(shader+4)===0x6d657461&&!u(shader+24)&&
    u(shader+56)===(576<<16)&&u(shader+60)===0xff01&&ref(data)===data+8&&slots===data+360,'invalid paint shader');
  assert(rule.keys.every((x,i)=>u(keys+4*i)===x)&&rule.uniforms.every((x,i)=>u(data+8+4*i)===x),
    'invalid paint material parameters');
  for(const [i,entry] of rule.slots.entries()){
    const at=slots+8*i;
    if(!entry){assert(!u(at)&&!u(at+4),'unexpected paint texture');continue}
    const tag=ref(ref(at)+48),prefix=ref(tag)-5;
    assert(u(prefix)===6&&u(prefix+8)===entry[1]&&cpu.getBigUint64(tag+8,true)===BigInt('0x'+entry[0]),
      'invalid paint material texture');
  }
}

// Count indexed UV triangles on the packed model. These are offline
// diagnostics, not a claim that any visual effect has fired in the game.
function damageReport({levels,gpu}){
  return levels.map(draws=>{
    const regions=new Set(),uvTriangles={4:0,14:0,15:0};
    let triangles=0,deformable=0,vertices=0;
    for(const draw of draws){
      const {effect,vb:{n,fields}}=draw;
      if(![types.paint,types.low].includes(effect)||gpu.getUint8(fields[1].offset+3)!==0)continue;
      const ids=V.native.fragment.indices(gpu,draw);
      triangles+=ids.length/3;vertices+=n;
      for(let i=0;i<n;i++){
        regions.add(gpu.getUint8(fields[12].offset+i*4+3));
        if(gpu.getUint16(fields[17].offset+i*8,true)<32768)deformable++;
      }
      for(const ch of [4,14,15]){
        const off=fields[ch].offset;
        for(let j=0;j<ids.length;j+=3){
          const a=off+ids[j]*4,b=off+ids[j+1]*4,c=off+ids[j+2]*4;
          const x=gpu.getUint16(a,true),y=gpu.getUint16(a+2,true);
          if((gpu.getUint16(b,true)-x)*(gpu.getUint16(c+2,true)-y)!==
            (gpu.getUint16(c,true)-x)*(gpu.getUint16(b+2,true)-y))uvTriangles[ch]++;
        }
      }
    }
    return {vertices,deformable,triangles,uvTriangles,regions:[...regions].sort((a,b)=>a-b)};
  });
}
module.exports={allowed,partition,streams,checkDraw,verifyMaterial,damageReport,pack};
