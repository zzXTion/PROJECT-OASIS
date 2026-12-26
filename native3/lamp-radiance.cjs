'use strict';
// A switched lamp has one station table per control. A cell is not a
// second projector. The catalogue entry must still land on a real vertex.
const assert=require('node:assert/strict');
const {crc32}=require('node:zlib');
const {cars}=require('./lamp-radiance.json');
const vec=p=>p?.length===3&&p.every(Number.isFinite);
const unit=x=>Number.isFinite(x)&&x>=0&&x<=1;
function station(fill,cellPower){
  const {positions:p,indices:ix,points}=fill;
  if(points?.length!==1||!ix?.length||!Array.isArray(cellPower)||cellPower.length*3!==p.length)return;
  const cells=new Map(),center=[0,0,0];
  let total=0;
  for(const j of ix){
    const c=cellPower[j];
    if(!c?.car||!unit(c.halo)||!Number.isInteger(c.cell)||!vec(c.focus??c.center))return;
    if(cells.has(c.cell))continue;
    cells.set(c.cell,c);
    for(let k=0;k<3;k++)center[k]+=c.halo*(c.focus??c.center)[k];
    total+=c.halo;
  }
  if(cells.size<2||!total)return;
  // Project the weighted centre back onto the union of the apertures.
  // A vertex on a UV seam or shared by many triangles gets no extra vote.
  const [x,y,z]=center.map(v=>v/total);
  let best=Infinity,index;
  for(const j of ix){
    if(!cellPower[j].halo)continue;
    const i=3*j,d=(p[i]-x)**2+(p[i+1]-y)**2+(p[i+2]-z)**2;
    if(d<best){best=d;index=i}
  }
  if(index!==undefined)return [p[index],p[index+1],p[index+2]];
}
// Only hi 03b27476, ordinary selector 11, colour 13 (format 38).
// The low half-word is already ffff. The high half-words are observed
// quartile medians, including the original class. They are NOT scalar
// brightness, alpha, or the separate LED shader's EmissiveMultiplier.
function profile(name,c){
  if(!c||c.source!==name||!Object.hasOwn(cars,c.car)||!Number.isInteger(c.donorIndex)||
    !Number.isInteger(c.index)||!(c.selectors?.[11]>0)||!vec(c.center)||!vec(c.size)||
    !(c.size[0]>0&&c.size[2]>0)||!unit(c.share)||!c.share||!unit(c.halo)||
    !(c.halo<=c.share&&Number.isFinite(c.gain??1)&&(c.gain??1)>0))return;
  const row=cars[c.car][name]?.[c.donorIndex];
  if(row&&row[0]===c.index)return row;
}
// Rank vertices by the projected area they represent, not the number of
// seams or subdivisions. A corner receives a third of its triangle's area.
// Group coincident ranks so duplicate UV vertices never split a colour band.
function masks(part){
  const {lampName:name,cellPower:power,positions:p,lampU}=part,ix=part.ids??part.indices;
  if(!Array.isArray(power)||!ix?.length||power.length!==lampU?.length||p?.length!==3*power.length||
    part.tubeWall||part.tubeFloor||part.diodeStrip||part.ledFloor||lampU.some(x=>x<0))return;
  const weight=new Float64Array(power.length),groups=new Map();
  for(let j=0;j<ix.length;j+=3){
    const a=ix[j],b=ix[j+1],c=ix[j+2],q=power[a];
    if(!Number.isInteger(q?.cell)||q.cell!==power[b]?.cell||q.cell!==power[c]?.cell)return;
    const area=Math.abs((p[3*b]-p[3*a])*(p[3*c+2]-p[3*a+2])-
      (p[3*b+2]-p[3*a+2])*(p[3*c]-p[3*a]));
    weight[a]+=area;weight[b]+=area;weight[c]+=area;
  }
  for(const [v,c] of power.entries()){
    if(!c)continue;
    if(!groups.has(c.cell)){
      const row=profile(name,c);
      groups.set(c.cell,row?{row,c,points:[],total:0}:null);
    }
    const g=groups.get(c.cell);
    if(!g)continue;
    const {center,size}=g.c;
    const d=((p[3*v]-center[0])/size[0])**2+((p[3*v+2]-center[2])/size[2])**2;
    if(!Number.isFinite(d))return;
    g.points.push({v,d});g.total+=weight[v];
  }
  let words;
  for(const g of groups.values()){
    if(!g||!(g.total>0))continue;
    const {c,row,points,total}=g;
    // share already includes aperture area. Apply gain only once. Halo
    // overlap contracts the support of the centre bands, leaving the
    // outermost measured colour on the rim. Do not multiply colour bytes.
    const span=total*(c.gain??1)*(c.halo/c.share);
    words??=new Uint16Array(power.length);
    points.sort((a,b)=>a.d-b.d);
    let before=0;
    for(let i=0;i<points.length;){
      let end=i+1,mass=weight[points[i].v];
      while(end<points.length&&points[end].d===points[i].d)mass+=weight[points[end++].v];
      const t=span>0?(before+.5*mass)/span:1;
      const sample=row[1+Math.min(row.length-2,Math.floor(t*(row.length-1)))];
      for(;i<end;i++)words[points[i].v]=sample;
      before+=mass;
    }
  }
  return words;
}
function apply(vb,part,level){
  if(level!=='hi'||!part.cellPower)return;
  const words=masks(part);
  if(!words)return;
  const lane=vb.lanes.find(x=>x.ch===13);
  assert(lane?.width===4&&lane.format===38&&vb.count===words.length,'invalid lamp colour layout');
  const view=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.byteLength);
  for(let v=0;v<words.length;v++)if(words[v])view.setUint16(lane.start+4*v+2,words[v],true);
}
// During export, the remapped input is still present. Verify the exact
// packed word at every vertex, including the two preserved low bytes.
function verifyDraw(gpu,vb,part){
  const words=masks(part);
  if(!words)return;
  const f=vb.fields[13];
  assert(f?.width===4&&f.format===38&&vb.n===words.length,'invalid lamp colour layout');
  for(let v=0;v<vb.n;v++)if(words[v])
    assert.equal(gpu.getUint32(f.offset+4*v,true),words[v]*65536+65535,'changed lamp cell colour');
}
// A reopened package has no source mesh. Verify the palette independently
// and include an ordered checksum in the existing layer readback report.
function readback(gpu,vb,name,cells){
  if(!cells?.length)return;
  const rows=cells.map(c=>profile(name,c));
  if(!rows.some(Boolean))return;
  const f=vb.fields[13],palette=new Set();
  for(const row of rows)if(row)for(const v of row.slice(1))palette.add(v);
  if(rows.some(r=>!r))palette.add(/^(?:headlight|reversinglight)/.test(name)?0x100:0x200);
  assert(f?.width===4&&f.format===38,'invalid lamp colour layout');
  const colors=new Set();
  for(let v=0;v<vb.n;v++){
    const word=gpu.getUint32(f.offset+4*v,true);
    assert((word&65535)===65535&&palette.has(word>>>16),'invalid lamp cell colour '+name);
    colors.add(word>>>16);
  }
  const bytes=new Uint8Array(gpu.buffer,gpu.byteOffset+f.offset,4*vb.n);
  return {vertices:vb.n,colors:colors.size,crc32:crc32(bytes)};
}
module.exports={station,profile,apply,verifyDraw,readback};
