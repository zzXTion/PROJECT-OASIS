'use strict';
const assert=require('node:assert/strict');
// This opaque strip uses seven texture parameters and a packed constant
// buffer. Their ABI was identical across 64 local high-detail models.
// Use only shared identifiers. No vehicle texture or geometry is embedded.
const effect=0x29648098,abi='8caac678b9cf0aeb',signature=[328,416,7,66];
const channels={0:[8,66],1:[4,38],2:[4,33],3:[4,40],4:[4,40],8:[2,0],12:[4,38],17:[8,66]};
function parameters(){
  const {low:{keys:l},glass:{keys:g}}=require('./effects.json');
  const samplers=[l[6],g[10],l[4],l[10],g[20],g[26],0x8e0d63ee];
  const constants=[
    l[48],l[134],g[42],g[44],0x52894254,0x5eebed48,0x823d5749,
    0x7ab0fd74,0xc0fee36d,0xa6fe2454,0xaee83fa0,0xb20028f0,0x4126ac02,0xb3a71d58,
    g[46],0x7fbc292c,0x5fcb8723,0x38a869cc,0xbef7962d,g[48],0x8b8582ac,
    0x7c379c56,g[52],l[166],g[56],l[168],l[170],l[172],
    l[174],l[176],l[178],g[80],l[162],l[188],0x80c30539,
    g[108],g[110],l[154],l[156],l[158],l[160],l[164],
    g[114],g[116],g[118],l[192],l[194],l[196],0xa0c4e2d4,
    0x5698ff22,0xc21f39d4,0xc5101d8d,0x7068d742,0xa2b41c3c,0x0a5f0620,0x85fff0bd,
    0x8aa471c5,0xb4830056,0xa6b9e97a
  ];
  const keys=[1|(samplers.length<<8),0x08000000|samplers.length+constants.length];
  samplers.forEach((id,i)=>keys.push(id,i*4));
  const widths={0:2,7:3,10:2,16:3,22:3,23:4,43:3,45:4,58:3};
  let offset=0;
  for(const [i,id] of constants.entries()){
    const width=(widths[i]||1)*4;
    if(offset%16+width>16)offset+=16-offset%16;
    keys.push(id,(width<<20)|(offset<<8)|3);
    offset+=width;
  }
  // Offsets in the material include its initial eight-byte pointer.
  const f=new Float32Array(80),u=new Uint32Array(f.buffer);
  for(const at of [32,36,40,44,48,60,68,88,92,96,120,136,140,144,180,200,232,236,240])f[(at-8)/4]=1;
  for(const [at,v] of [[20,.2],[80,-.3],[84,1.5],[104,-1],[152,.05],[216,2],[256,24],[260,24],[264,-1],[268,-1]])f[(at-8)/4]=v;
  u[76]=0xe4e4e4e4;u[77]=0xffaa5500;
  // A complete, commonly observed reference set. The same shared texture
  // is bound twice, once at each end of the sampler table.
  const shared=['1918f352de57c135',0x3cdde7ef];
  const slots=[shared,['2a56e284d28087e1',0x56a14c7c],null,null,
    ['c519947bda597c29',0xf16081fc],['ad54f974b44dd962',0x89ae2dd8],shared];
  return {keys,uniforms:Array.from(u),slots};
}
const rule=parameters();
// Private atlas materials must be the final slots of the table.
const index=5;
// Older switched tubes used the wall effect across both surfaces.
const separateFloor=r=>r?.emitter==='tube'&&(!r.controlledFloor||r.floorEffect==='29648098');
// Both floor shaders have the same vertex layout but distinct material
// tables. Keep the dynamic floor first when a car needs both kinds.
// The first five materials are shared. Source-lens tints must retain
// their slot across all LODs, even when the low model omits the LED floor.
function slots(dynamic,led,lamps){
  const dynamicIndex=require('./lens-shader.cjs').atlasStart(lamps);
  const ledIndex=dynamicIndex+Number(dynamic);
  return {dynamic,led,dynamicIndex,ledIndex,cover:ledIndex+Number(led)};
}
function slotsFor(cfg){
  if(!cfg.diodeStrip)return slots(false,false,cfg.lamps);
  const records=Object.values(cfg.lamps?.ribbon??{});
  const led=records.some(r=>r.ledFloor);
  return slots(!led||records.some(r=>r.emitter==='diode'||r.emitter==='tube'&&!r.ledFloor),led,cfg.lamps);
}
function slotsIn(draws,lamps,level){
  return slots(draws.some(d=>d.effect===effect),level!=='base'&&draws.some(d=>d.effect===0x5a693bbe)&&Object.values(lamps?.ribbon||{}).some(r=>r.ledFloor),lamps);
}
function atlasStart(draws,lamps,level,appearance){
  const {cover}=slotsIn(draws,lamps,level);
  // A first interior pass can also be transparent if there is no exterior
  // tube cover. Count only the cover present in the actual lamp plan.
  if(appearance?.interiorPanes&&!Object.values(lamps?.ribbon??{}).some(r=>r.emitter==='tube'&&r.coverFaces))return cover;
  return cover+Number(draws.some(d=>d.effect===0x389206d1&&d.shader===cover));
}
const supports=name=>/^(?:drlight_[lr]f|(?:taillight|brakelight|reversinglight)_[lr]|indicator_[lr][fr])$/.test(name);
// Matching texture/constant family, separate packed masks per light
// function. These words are vertex attributes, not a visible RGB tint.
function mask(name,t){
  if(name.startsWith('drlight_'))return [0xfffffffe,(0x17+Math.round(5*t))*0x1000000+0xff];
  if(name.startsWith('indicator_'))return [0xfffffff8,0x5d0000ff];
  if(name.startsWith('reversinglight_'))return [0xffffffff,0x000000ff];
  return [0xfffffffe,0xff0000ff];
}
function validMask(name,a,b){
  if(!supports(name))return false;
  const [one,min]=mask(name,0);
  return a===one&&(b&0xffffff)===(min&0xffffff)&&b>=min&&b<=mask(name,1)[1];
}
// Earlier 1.1.0 reports predate the emitter tag.
const usesDiode=r=>r?.mode==='strip'&&(r.emitter===undefined||r.emitter==='diode');
// The tube materials use shared textures, not the source vehicle's atlas.
// Unwrap each island in its own mean plane. Weld duplicated corner positions
// for the chart only, so UV seams and splits at meshlet boundaries don't turn
// every triangle into a separate patch. No geometry or station IDs change.
function tubeChart({positions:p,ids,indices=ids}){
  const n=p.length/3,roots=Int32Array.from({length:n},(_,i)=>i),keys=new Map();
  function root(i){
    while(roots[i]!==i){roots[i]=roots[roots[i]];i=roots[i]}
    return i;
  }
  const xyz=[0,1,2],point=i=>xyz.map(k=>p[3*i+k]);
  const delta=(a,b)=>a.map((v,k)=>v-b[k]);
  const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const unit=a=>{const d=Math.hypot(...a);return d>1e-12?a.map(v=>v/d):null};
  for(let i=0;i<n;i++){
    const key=point(i).map(v=>Math.round(v*1e5)).join('/');
    if(!keys.has(key))keys.set(key,i);
    roots[i]=keys.get(key);
  }
  const welded=roots.slice();
  for(let j=0;j<indices.length;j+=3){
    const r=root(indices[j]);
    roots[root(indices[j+1])]=r;roots[root(indices[j+2])]=r;
  }
  const groups=new Map(),out=new Array(n);
  for(let i=0;i<n;i++){
    const r=root(i);
    if(!groups.has(r))groups.set(r,{ids:[],normal:[0,0,0]});
    groups.get(r).ids.push(i);
  }
  for(let j=0;j<indices.length;j+=3){
    const [a,b,c]=xyz.map(k=>point(indices[j+k]));
    const face=cross(delta(b,a),delta(c,a)),g=groups.get(root(indices[j]));
    for(const k of xyz)g.normal[k]+=face[k];
  }
  for(const {ids,normal} of groups.values()){
    const z=unit(normal)??[0,1,0],x=unit(cross(Math.abs(z[2])<.9?[0,0,1]:[0,1,0],z)),y=cross(z,x);
    const local=ids.map(i=>{const v=point(i);return [dot(v,x),dot(v,y)]});
    // Principal direction in the plane follows a diagonal bar as well as
    // a horizontal one. Count each welded position just once.
    const unique=local.filter((_,j)=>welded[ids[j]]===ids[j]);
    const mean=k=>unique.reduce((s,v)=>s+v[k],0)/unique.length;
    const cx=mean(0),cy=mean(1);
    let a=0,b=0;
    for(const [u,v] of unique){a+=(u-cx)**2-(v-cy)**2;b+=2*(u-cx)*(v-cy)}
    const angle=.5*Math.atan2(b,a),cs=Math.cos(angle),sn=Math.sin(angle);
    const flat=local.map(([u,v])=>[u*cs+v*sn,v*cs-u*sn]);
    const range=[0,1].map(k=>{
      const values=flat.map(q=>q[k]),lo=Math.min(...values),hi=Math.max(...values);
      return {lo,length:hi-lo};
    });
    // Around 1,024 packed UV units per metre in the secondary charts.
    // Keep them compact and in bounds, including a full-width rear lamp.
    const scale=Math.min(1024,2048/Math.max(range[0].length,range[1].length,1e-6));
    for(const [j,i] of ids.entries()){
      const [s,t]=flat[j].map((v,k)=>range[k].length>1e-7?(v-range[k].lo)/range[k].length:.5);
      out[i]={s,t,u:(s-.5)*range[0].length*scale,v:(t-.5)*range[1].length*scale};
    }
  }
  return out;
}
function apply(vb,part){
  const b=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.byteLength);
  const at=Object.fromEntries(vb.lanes.map(x=>[x.ch,x.start]));
  if(part.tubeFloor){
    // EmissiveTex 1918f352de57c135 (64 x 64 BC1) has a bright band
    // between the dark seams at rows 32 and 63. Stock tube UV3 runs
    // lengthwise along this band. UV4 is a separate, metre-scaled chart.
    for(const [j,{s,t,u,v}] of tubeChart(part).entries()){
      const [one,twelve]=mask(part.lampName,s);
      b.setUint32(at[1]+4*j,one,true);
      b.setUint32(at[12]+4*j,twelve,true);
      b.setInt16(at[3]+4*j,Math.round(1100+5992*s),true);
      b.setInt16(at[3]+4*j+2,Math.round(4620+3080*t),true);
      b.setInt16(at[4]+4*j,Math.round(6900+u),true);
      b.setInt16(at[4]+4*j+2,Math.round(7100+v),true);
    }
    return;
  }
  // Preserve the standalone diode pass used by earlier projects.
  const ext=part.hi.map((v,k)=>v-part.lo[k]);
  const axes=[0,1,2].sort((a,b)=>ext[b]-ext[a]);
  for(let j=0;j<vb.count;j++){
    b.setUint32(at[1]+4*j,0xffffffff,true);
    b.setUint32(at[12]+4*j,0xffffffff,true);
    for(let k=0;k<2;k++){
      const v=part.lampUV[2*j+k],a=axes[k];
      const local=ext[a]>1e-8?(part.positions[3*j+a]-part.lo[a])/ext[a]:.5;
      b.setInt16(at[3]+4*j+2*k,Math.round(8192*(Math.abs(v)<3.99?v:v-Math.floor(v))),true);
      b.setInt16(at[4]+4*j+2*k,Math.round(8192*local),true);
    }
  }
}
function verifyMaterial(buffer,gpuOffset,slot,level,cover=false,led=false,first=index,extra=0){
  const b=new DataView(buffer,16,gpuOffset-16),u=p=>b.getUint32(p,true);
  function ref(p){
    const q=u(p)-0x50000000;
    assert(!u(p+4)&&q>=512&&q<b.byteLength,'invalid strip pointer');
    return q;
  }
  const group=ref(ref(24)+16),count=b.getUint16(group+24,true);
  assert((level==='mid'||level==='hi')&&slot===first&&count===b.getUint16(group+26,true)&&
    [0,1,2,3,4].some(n=>count===first+1+extra+Number(cover)+Number(led)+n*(level==='mid'?2:1)),'invalid strip material slot');
  const shader=ref(ref(group+16)+8*slot),data=ref(shader+8),textures=ref(shader+16),keys=ref(shader+32);
  assert(u(shader)===effect&&u(shader+4)===0x6d657461&&!u(shader+24)&&u(shader+56)===(416<<16)&&
    u(shader+60)===0xff01&&ref(data)===data+8&&textures===data+328,'invalid strip material');
  assert(rule.keys.every((x,i)=>x===u(keys+4*i))&&rule.uniforms.every((x,i)=>x===u(data+8+4*i)),
    'invalid strip parameters');
  for(const [i,v] of rule.slots.entries()){
    const p=textures+8*i;
    if(!v){assert(!u(p)&&!u(p+4),'unexpected strip texture');continue}
    const obj=ref(p),tag=ref(obj+48),prefix=ref(tag)-5;
    assert(u(obj+16)===0x980&&u(prefix)===6&&u(prefix+8)===v[1]&&
      b.getBigUint64(tag+8,true)===BigInt('0x'+v[0]),'invalid strip texture');
  }
}
function verifyDraw(gpu,vb,name){
  const f=vb.fields;
  assert(supports(name)&&Object.keys(f).length===Object.keys(channels).length&&
    Object.entries(channels).every(([k,[w,v]])=>f[k]?.width===w&&f[k].format===v),'invalid strip channels or joint');
  for(let i=0;i<vb.n;i++){
    const p=f[4].offset+4*i;
    const color=gpu.getUint32(f[12].offset+4*i,true);
    const one=gpu.getUint32(f[1].offset+4*i,true);
    assert((validMask(name,one,color)||one===0xffffffff&&(color===0xffffffff||color===0xffff00ff))&&
      gpu.getUint16(p,true)<=8192&&gpu.getUint16(p+2,true)<=8192,'invalid strip color or UV');
  }
}
module.exports={effect,abi,signature,rule,channels,index,slotsFor,slotsIn,atlasStart,usesDiode,separateFloor,supports,validMask,tubeChart,apply,verifyMaterial,verifyDraw};
