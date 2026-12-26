'use strict';
// One UV15 station per verified physical cell, under its existing control.
// Station i belongs to target cell i. The donor's cell order, station counts
// and geometry are deliberately independent of the target's address table.
const assert=require('node:assert/strict');
const {crc32}=require('node:zlib');
const address=(i,n)=>Math.round(Math.fround((i+.5)/n)*8192);
const valid=p=>Array.isArray(p)&&p.length===3&&p.every(x=>Number.isFinite(x)&&Math.abs(x)<=4);
const inside=(p,c,tol=1e-6)=>p.every((x,j)=>Math.abs(x-c.center[j])<=c.size[j]*.5+tol);
const gap=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
function eligible(lamps,spec,k,a,rows){
  const plan=lamps.match?.groups?.[k],r=lamps.recognition?.[k];
  if(!a||a.interpolated||a.cells<2||a.cells>2048||
     !Array.isArray(rows)||a.cells!==rows.length||!a.sourceCells?.length||
     !/^(?:headlight(?:_hi)?|taillight|brakelight)_[lr]$/.test(k)||
     !r?.optical||r.confidence!=='high'||r.pointOnly||r.id!==a.id||
     lamps.style!=='surface'||lamps.controlMode==='single'||lamps.sources[k]!=='model'||!lamps.parents[k]||
     lamps.ribbon?.[k]||lamps.bulbs?.[k]||lamps.strips?.[k]||lamps.areas?.[k]||
     spec.lampStyle==='dots'||spec.lampOutput?.control==='single'||spec.lampMatch?.mode==='off'||
     spec.lampMatch?.layers==='off'||spec.lampMatch?.diodes==='off'||
     Object.hasOwn(spec.lampMatch?.choices??{},k)||require('./lamp-match.cjs').locked(spec,k)||
     !['layout','individual'].includes(plan.layers?.mode)||['off','manual','selected'].includes(plan.state)||
     plan.reason==='incompatible')return false;
  if(k.startsWith('headlight_')&&(spec.beamAim!==undefined||lamps.separation?.[k.at(-1)]?.coreAligned||
     (spec.lampSampling==='compact'&&rows.length>8)))return false;
  // A partial match still gets the 1.2.1 material treatment. It cannot
  // establish an address map for an unrecognised neighbouring chamber.
  return rows.every((c,i)=>c.cell===i&&c.car&&c.source===k&&c.selectors?.[11]>0&&
    c.score>=(plan.layers.layout?60:75)&&c.score<=100);
}
function distinct(points){
  // The native vertex-to-station readback tolerance is 0.14 mm. Never
  // assign two stations whose witnesses would be indistinguishable.
  return points.every((p,i)=>valid(p)&&points.slice(0,i).every(q=>gap(p,q)>.00028));
}
function apply(lamps,spec,k,fill,target){
  const a=lamps.opticalFaces?.[k],rows=lamps.match?.groups?.[k]?.layers?.cells;
  if(!eligible(lamps,spec,k,a,rows)||a.stations!==1||lamps.points[k]?.length!==1||
     fill.points!==lamps.points[k]||fill.tube||fill.aperture||!fill.cellPoints)return false;
  // A subdivided tail/brake action used the previous single point as the
  // joint origin implicitly. Freeze that pose before adding any stations.
  const origin=a.origin??(a.partition&&!k.startsWith('headlight_')?fill.points[0]:null);
  if(!valid(origin))return false;
  const n=rows.length,{positions:p,indices:ix,cellStations:owned,cellPower,cellIds,cellPoints,sourceStations}=fill;
  if(cellPoints.length!==n||owned?.length*3!==p.length||cellIds?.length*3!==ix.length||
     cellPower?.length!==owned.length||ix.length!==a.faces*3||target.length!==n||
     !distinct(cellPoints)||Object.values(lamps.points).reduce((s,list)=>s+list.length,0)+n-1>16384)return false;
  // Separate actions keep their own subset of the original optical sites.
  // Iterate by target cell, even if clipping reordered the source labels.
  const points=[],addresses=[],stations=Array(owned.length).fill(-1),used=new Set();
  for(const [i,t] of target.entries()){
    if(!t.faces?.length)return false;
    const source=owned[ix[t.faces[0]*3]],j=sourceStations?sourceStations.indexOf(source):source;
    const point=cellPoints[j],proof=a.sourceCells[source];
    if(!Number.isInteger(source)||source<0||!proof||used.has(source)||!valid(point)||!inside(point,rows[i]))return false;
    let witness=false;
    for(const face of t.faces){
      if(cellIds[face]!==i)return false;
      for(let l=3*face;l<3*face+3;l++){
        const v=ix[l];
        if(owned[v]!==source||cellPower[v]!==rows[i])return false;
        stations[v]=i;
        if(p[3*v]===point[0]&&p[3*v+1]===point[1]&&p[3*v+2]===point[2])witness=true;
      }
    }
    if(!witness)return false;
    used.add(source);
    points.push(point.slice());
    addresses.push({source,u:address(i,n),faces:t.faces.length});
  }
  // The optical fitter has a maximum of 12,000 triangles per vehicle.
  // Each fitted emitter fits in one draw. Its vertex stream follows first
  // use in the index buffer, independently of the later meshlet ordering.
  const order=new Set(ix),raw=new Uint8Array(order.size*4),view=new DataView(raw.buffer);
  let offset=0;
  for(const v of order){
    const station=stations[v];
    if(!addresses[station])return false;
    view.setUint32(offset,0x20000000+addresses[station].u,true);offset+=4;
  }
  if(order.size!==stations.length)return false;
  // Commit atomically after checking the entire group. Keep origin, owner,
  // controls, area, radiance and halo allocations exactly as fitted.
  for(const [i,t] of target.entries())Object.assign(rows[i],{mask:t.mask.slice(),curve:t.curve.slice()});
  fill.points=lamps.points[k]=points;fill.stations=stations;
  Object.assign(a,{origin:origin.slice(),stations:n,perCell:true,addresses,addressCRC:crc32(raw)});
  return true;
}
function verify(lamps,spec,k,a){
  if(a.perCell===undefined){
    assert(a.stations===1&&a.addresses===undefined&&a.addressCRC===undefined,'unexpected optical stations '+k);
    return;
  }
  const rows=lamps.match?.groups?.[k]?.layers?.cells,points=lamps.points[k];
  assert(a.perCell===true&&valid(a.origin)&&eligible(lamps,spec,k,a,rows)&&a.stations===a.cells&&a.interpolated===false&&
    points.length===a.cells&&distinct(points)&&a.addresses?.length===a.cells&&
    Number.isInteger(a.addressCRC)&&a.addressCRC>=0&&a.addressCRC<=0xffffffff,'invalid optical stations '+k);
  const sources=new Set();
  let faces=0;
  for(const [i,row] of rows.entries()){
    const {source,u,faces:n}=a.addresses[i];
    assert(Number.isInteger(source)&&source>=0&&source<a.sourceCells.length&&!sources.has(source)&&
      Number.isInteger(n)&&n>0&&u===address(i,a.cells)&&inside(points[i],row)&&
      Array.isArray(row.mask)&&row.mask.length===8&&row.mask.some(Boolean)&&row.mask.every(v=>Number.isInteger(v)&&v>=0&&v<=4095)&&
      Array.isArray(row.curve)&&row.curve.length===6&&row.curve.every(v=>v===null||Number.isFinite(v)),
      'invalid optical cell '+k);
    sources.add(source);faces+=n;
  }
  assert(faces===a.faces,'incomplete optical address table '+k);
}
function readback(lamps,k,gpu,vb,positions,ids){
  const a=lamps.opticalFaces[k],rows=lamps.match.groups[k].layers.cells;
  const lane=vb.fields[15];
  assert(lane?.width===4&&lane.format===40&&ids.length===a.faces*3,'invalid optical address lane '+k);
  const raw=new Uint8Array(gpu.buffer,gpu.byteOffset+lane.offset,4*vb.n);
  const counts=a.addresses.map(({u})=>({u,faces:0})),witness=new Set();
  const at=v=>gpu.getUint16(lane.offset+4*v,true);
  for(let i=0;i<ids.length;i+=3){
    const u=at(ids[i]),j=Math.floor(u*counts.length/8192);
    assert(counts[j]?.u===u&&at(ids[i+1])===u&&at(ids[i+2])===u,'triangle crosses optical cells '+k);
    counts[j].faces++;
    for(let l=i;l<i+3;l++){
      const v=ids[l],p=[positions[3*v],-positions[3*v+2],positions[3*v+1]];
      assert(inside(p,rows[j],.00014),'wrong optical cell ownership '+k);
      if(gap(p,lamps.points[k][j])<.00014)witness.add(j);
    }
  }
  assert(witness.size===counts.length&&counts.every((r,i)=>r.faces===a.addresses[i].faces)&&
    crc32(raw)===a.addressCRC,'changed optical address table '+k);
  return counts;
}
module.exports={address,apply,verify,readback};
