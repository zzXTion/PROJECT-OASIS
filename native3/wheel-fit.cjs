'use strict';
const V=require('./workshop.cjs');
const {bounds}=require('./vehicle.cjs');
const corners=['lf','rf','lr','rr'];

// Some exports repeat both complete axle assemblies at each wheel bone.
// The source order is only a candidate boundary. No indexed component may
// straddle it, and each half must independently have a hub, lip and tread.
function packages(part,components){
  const groups=[];
  for(const faces of components(part)){
    const first=faces[0],last=faces[faces.length-1],prev=groups.at(-1);
    if(!prev||first>prev.end)groups.push({first,end:last,shells:[faces]});
    else{prev.end=Math.max(last,prev.end);prev.shells.push(faces)}
  }
  return groups;
}
function measure(part,wheel,group,sample){
  const bands=group.shells.map(faces=>sample(part,wheel,faces));
  let max=0,min=Infinity;
  for(const b of bands){max=Math.max(max,b.hi);min=Math.min(min,b.lo)}
  if(min>.2||max<.90||max>1.05)return;
  const tread=bands.filter(b=>b.hi>.96*max&&b.lo>.65*max&&b.inboard<0&&b.outboard>0);
  const ring=new Set();
  for(const b of tread)for(const sector of b.arc)ring.add(sector);
  if(ring.size<20)return;
  const radius=max*wheel.radius;
  const wall=bands.filter(b=>b.arc.size>=20&&b.hi>.84*max&&b.lo>.5*max&&b.lo<.84*max);
  const outside=wall.find(b=>b.inboard>.2*radius),inside=wall.find(b=>b.outboard<-.2*radius);
  if(!outside||!inside)return;
  // A shallow continuous lip seats at the outside bead. A decorative
  // cover projecting beyond it must never increase the tyre width.
  const lips=bands.filter(b=>b.arc.size>=20&&Math.abs(b.hi-outside.lo)<.045*max&&
    b.lo>.5*max&&b.outboard>=outside.inboard&&b.outboard<=outside.outboard+.005);
  if(!lips.length)return;
  const lip=lips.reduce((best,b)=>b.outboard>best.outboard?b:best);
  const face=lip.outboard,treadEdge=Math.max(...tread.map(b=>b.outboard));
  // Native tyres are centred at the wheel bone. Leave a shallow clearance
  // behind each visible lip even for asymmetric source tyres.
  const width=2*Math.min(treadEdge,face-.025*radius);
  if(width<.52*radius||width>1.08*radius)return;
  const edge=bands.filter(b=>b.arc.size>=20&&b.inboard>=face-.01&&b.hi<.84*max);
  const rimRadius=Math.max(lip.hi,...edge.map(b=>b.hi))*wheel.radius;
  return {group,width,radius,rimRadius,face,sidewallWidth:outside.outboard-inside.inboard};
}
// Physics fits its cylinder to these extrema, independently of removable
// tread, lettering, trim and unused axle variants. Never draw this proxy.
function cylinder(part,{center:[x,y,z],radius:r,width}){
  const positions=[];
  for(const u of [x-width/2,x+width/2])for(const [a,b] of [[r,0],[0,r],[-r,0],[0,-r]])
    positions.push(u,y+a,z+b);
  return {id:part.id,name:part.name,link:part.link,bone:part.bone,positions:Float32Array.from(positions),
    indices:Uint32Array.of(0,1,2,0,2,3,4,5,6,4,6,7)};
}
function axles(m,components,sample){
  const data={};
  for(const key of corners){
    const parts=m.parts.filter(p=>p.link==='wheel_'+key);
    if(parts.length!==1)return;
    const p=parts[0],groups=packages(p,components);
    if(groups.length!==2)return;
    const choices=groups.map(g=>measure(p,m.wheels[key],g,sample));
    if(choices.some(v=>!v))return;
    choices.sort((a,b)=>a.width-b.width);
    const [narrow,wide]=choices;
    if(wide.width<narrow.width*1.05||wide.radius<narrow.radius||wide.sidewallWidth<=narrow.sidewallWidth)return;
    if(key!=='lf')for(const [i,choice] of choices.entries()){
      const ref=data.lf.choices[i];
      if(['width','radius','rimRadius'].some(k=>Math.abs(choice[k]-ref[k])>.002))return;
    }
    data[key]={original:p,choices};
  }
  for(const key of corners){
    const {original,choices}=data[key],index=key[1]==='f'?0:1;
    const {group,width,radius,rimRadius,face,sidewallWidth}=choices[index];
    const count=original.indices.length/3,labels=new Uint8Array(count).fill(1);
    labels.fill(0,group.first,group.end+1);
    const part=V.model.partitionFaces(original,labels,2)[0];
    part.bounds=bounds([part]);
    const wheel={...m.wheels[key],width,radius,rimWidth:width,rimRadius};
    const fit={sourceTriangles:count,excludedTriangles:count-part.indices.length/3,
      selected:index?'wide':'narrow',width,face,sidewallWidth};
    data[key]={original,part,wheel,fit,collider:cylinder(part,wheel)};
  }
  return data;
}
// A full tread and hub in each of two independent index ranges imply
// alternatives. If the axle test failed, never glue those variants together.
function alternatives(part,wheel,components,sample){
  const groups=packages(part,components);
  return groups.length===2&&groups.every(g=>{
    let inner=Infinity,outer=0;
    for(const faces of g.shells){
      const band=sample(part,wheel,faces);
      inner=Math.min(inner,band.lo);outer=Math.max(outer,band.hi);
    }
    return inner<.25&&outer>.9;
  });
}
// Sample depths relative to the wheel joint, positive towards the street
// side on both axles. Each angular sector votes once, so dense lettering,
// individual bolts, calipers and spoke tessellation cannot set the width.
const sectors=24;
function profile(){
  return {lip:new Float64Array(sectors),spokes:new Float64Array(sectors)};
}
function observe(rows,axial,dy,dz,rim){
  if(axial<=0)return;
  const ratio=Math.hypot(dy,dz)/rim;
  if(ratio<.45||ratio>1.055)return;
  const sector=Math.floor(sectors*(.5+Math.atan2(dy,dz)/(2*Math.PI)))%sectors;
  const depths=ratio>=.945?rows.lip:ratio<.9?rows.spokes:null;
  if(depths)depths[sector]=Math.max(depths[sector],axial);
}
function quantile(values,fraction,min){
  const sorted=Array.from(values).filter(x=>x>0).sort((a,b)=>a-b);
  if(sorted.length>=min)return sorted[Math.floor((sorted.length-1)*fraction)];
}
function single(parts,wheel,info){
  const {radius,center:[x,y,z]}=wheel,{rimRadius}=info,rows=profile();
  for(const {positions:p,indices} of parts){
    const seen=new Uint8Array(p.length/3);
    for(const i of indices)if(!seen[i]){
      seen[i]=1;
      observe(rows,(p[3*i]-x)*Math.sign(x),p[3*i+1]-y,p[3*i+2]-z,rimRadius);
    }
  }
  const face=quantile(rows.lip,.2,16),spokes=quantile(rows.spokes,.75,8);
  // A narrow tread can be split into several materials. Its outside
  // extent comes from the separated rubber only, never a projecting cap.
  const {sidewallWidth}=info;
  if(!(face>.1*radius&&sidewallWidth>.2*radius&&sidewallWidth<1.8*radius))return;
  const sourceWidth=wheel.width>.65*sidewallWidth?Math.min(wheel.width,sidewallWidth):sidewallWidth;
  const clearance=.025*radius;
  let half=Math.min(sourceWidth/2,face-clearance);
  // Use the upper envelope of the spokes. Do not follow a recessed hub
  // or a brake rotor deep into the wheel barrel.
  if(spokes>face*.72)half=Math.min(half,Math.max(.42*sourceWidth,spokes-clearance/2));
  const width=2*half;
  if(width<.75*sourceWidth)return;
  const fitted={...wheel,width,rimWidth:width,rimRadius};
  const fit={selected:'single',width,face,sidewallWidth,sourceWidth,
    sourceTriangles:info.removedTriangles+info.retainedTriangles,excludedTriangles:0};
  if(spokes!==undefined)fit.spokes=spokes;
  return {wheel:fitted,fit,collider:cylinder(parts[0],fitted)};
}
module.exports={axles,alternatives,single,profile,observe};
