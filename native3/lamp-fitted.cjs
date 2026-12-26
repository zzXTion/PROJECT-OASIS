'use strict';
// The beam origin, the game control address and the lit geometry are
// independent. Keep a single-address fallback until every physical cell
// has a match and a verified assignment to its own emitting surface.
const assert=require('node:assert/strict');
const centre='brakelight_m1';
const avg=points=>[0,1,2].map(i=>points.reduce((n,p)=>n+p[i],0)/points.length);
function measure(positions,indices){
  const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  let area=0,projected=0;
  for(let i=0;i<indices.length;i+=3){
    const a=3*indices[i],b=3*indices[i+1],c=3*indices[i+2],p=positions;
    const ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2];
    const vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2],y=uz*vx-ux*vz;
    area+=Math.hypot(uy*vz-uz*vy,y,ux*vy-uy*vx);projected+=Math.abs(y);
    for(const j of [a,b,c])for(let d=0;d<3;d++){
      box[d]=Math.min(box[d],p[j+d]);box[d+3]=Math.max(box[d+3],p[j+d]);
    }
  }
  return {box,areaMm2:Math.round(area*5e5),projectedMm2:Math.round(projected*5e5)};
}
// Sample the silhouette in a fixed reference frame, including holes. This
// catches a translated face, or one lamp copied over its neighbour, even
// when total area and vertex count have not changed.
function footprint(pos,idx,box){
  const n=32,mask=new Uint32Array(n);
  const u=n/(box[3]-box[0]),v=n/(box[5]-box[2]);
  for(let i=0;i<idx.length;i+=3){
    const [a,b,c]=[idx[i]*3,idx[i+1]*3,idx[i+2]*3];
    const ax=(pos[a]-box[0])*u,az=(pos[a+2]-box[2])*v;
    const bx=(pos[b]-box[0])*u,bz=(pos[b+2]-box[2])*v;
    const cx=(pos[c]-box[0])*u,cz=(pos[c+2]-box[2])*v;
    const det=(bx-ax)*(cz-az)-(bz-az)*(cx-ax);
    if(Math.abs(det)<1e-10)continue;
    const x0=Math.max(0,Math.floor(Math.min(ax,bx,cx))),x1=Math.min(n-1,Math.floor(Math.max(ax,bx,cx)));
    const z0=Math.max(0,Math.floor(Math.min(az,bz,cz))),z1=Math.min(n-1,Math.floor(Math.max(az,bz,cz)));
    for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++){
      const dx=x+.5-ax,dz=z+.5-az;
      const r=(dx*(cz-az)-dz*(cx-ax))/det,s=((bx-ax)*dz-(bz-az)*dx)/det;
      // A sample on a diagonal must survive the float32 round-trip.
      if(r>=-1e-6&&s>=-1e-6&&r+s<=1+1e-6)mask[z]|=1<<x;
    }
  }
  return Array.from(mask);
}
function bits(word){let n=0;for(;word;word&=word-1)n++;return n}
// Test against the actual source before reducing geometry or dividing actions.
// Measure every cell in its own frame so a missing small lens cannot hide in
// the area of its larger neighbour. The high stop retains its physical lens.
function compareSource(f){
  if(!f?.reference?.length||f.reference.length!==f.points.length)return;
  const cells=f.reference.map(()=>[]);
  for(let i=0;i<f.indices.length;i+=3){
    const station=f.stations[f.indices[i]];
    if(!cells[station])return;
    for(let j=i;j<i+3;j++){
      const v=f.indices[j];
      if(f.stations[v]!==station)return;
      cells[station].push(f.positions[3*v],f.positions[3*v+1],f.positions[3*v+2]);
    }
  }
  const result=[];
  for(const [i,{targetMm2,positions:p}] of f.reference.entries()){
    const ids=Array.from({length:p.length/3},(_,j)=>j);
    const {box,projectedMm2:visibleMm2}=measure(p,ids);
    if(!(visibleMm2>0&&targetMm2>0&&visibleMm2>=.12*targetMm2&&visibleMm2<=1.08*targetMm2&&cells[i].length))return;
    const mask=footprint(p,ids,box);
    const match=compareOutline(mask,footprint(cells[i],Array.from({length:cells[i].length/3},(_,j)=>j),box));
    const output=measure(cells[i],Array.from({length:cells[i].length/3},(_,j)=>j)).projectedMm2;
    if(!(match>=.97&&output>0&&Math.abs(output-visibleMm2)<=Math.max(1,.02*visibleMm2)))return;
    result.push({targetMm2,visibleMm2,emittedMm2:output,outlineMatch:Math.round(match*1000)/10});
  }
  return result;
}
function compareOutline(a,b){
  let both=0,either=0;
  for(let i=0;i<a.length;i++){both+=bits(a[i]&b[i]);either+=bits(a[i]|b[i])}
  return either?both/either:0;
}
function verifyShape(ref,vertices,name){
  const ids=Array.from({length:vertices.length/3},(_,i)=>i);
  const actual=measure(vertices,ids);
  const mask=footprint(vertices,ids,ref.box);
  const match=compareOutline(mask,ref.mask);
  assert(match>=.97&&actual.box.every((x,i)=>Math.abs(x-ref.box[i])<.0002)&&
    Math.abs(actual.projectedMm2-ref.projectedMm2)<=Math.max(3,.02*ref.projectedMm2),
    'lamp silhouette changed after export '+name);
  return {projectedMm2:actual.projectedMm2,outlineMatch:Math.round(match*1000)/10};
}
function oneControl(f){
  if(f.points.length===1)return f;
  const c=avg(f.points),dist=q=>Math.hypot(...q.map((v,k)=>v-c[k]));
  const point=f.points.reduce((a,b)=>dist(a)<=dist(b)?a:b);
  // Collapsing control addresses must not discard the optical partitions.
  // A clipped lens may contain hundreds of disconnected triangle islands.
  return {...f,cellStations:f.cellStations??f.stations,cellPoints:f.points,points:[point],stations:Array(f.positions.length/3).fill(0)};
}
// A user requesting separate actions gets disjoint surfaces. Prefer
// distinct optical cells. For a single aperture split its triangles along
// the longer axis. Never lay two opaque emitters on top of one another.
function divide(f){
  const rows=[];
  for(let i=0;i<f.indices.length;i+=3){
    const ids=[f.indices[i],f.indices[i+1],f.indices[i+2]];
    const q=f.points.length>1?f.points[f.stations[ids[0]]]:
      avg(ids.map(j=>f.positions.subarray(j*3,j*3+3)));
    rows.push({ids,q});
  }
  if(rows.length<2)return;
  const span=k=>{const vs=rows.map(x=>x.q[k]);return [Math.min(...vs),Math.max(...vs)]};
  const x=span(0),z=span(2),axis=z[1]-z[0]>.4*(x[1]-x[0])?2:0;
  const limits=axis?z:x,cut=(limits[0]+limits[1])/2;
  const pair=[[],[]];
  for(const {ids,q} of rows)pair[Number(axis?q[2]>cut:Math.abs(q[0])<Math.abs(cut))].push(...ids);
  if(pair.some(a=>!a.length))return;
  const parts=pair.map(ids=>{
    const take=(data,n)=>Float32Array.from(ids.flatMap(i=>Array.from(data.subarray(n*i,n*(i+1)))));
    const positions=take(f.positions,3),indices=Uint32Array.from(ids,(_,i)=>i);
    const sourceStations=[...new Set(ids.map(i=>f.stations[i]))];
    const pts=f.points.length>1?sourceStations.map(i=>f.points[i]):
      ids.map((j,i)=>Array.from(positions.subarray(3*i,3*i+3)));
    const data=measure(positions,indices);
    return oneControl({...data,positions,indices,normals:take(f.normals,3),lampUV:take(f.lampUV,2),
      stations:Array.from(indices),cellStations:ids.map(i=>f.stations[i]),points:pts,faces:ids.length/3,targetMm2:f.targetMm2,sourceIds:ids,sourceStations});
  });
  return parts.every(p=>p.projectedMm2>0)?parts:undefined;
}
function attach(lamps,scene,spec){
  if(lamps.style!=='surface')return;
  const {points,parents,recognition,sources,opticalCandidates:candidates={}}=lamps;
  const settled=k=>sources[k]==='model'&&parents[k]&&points[k]?.length&&
    !lamps.strips?.[k]&&!lamps.areas?.[k]&&!lamps.ribbon?.[k]&&!lamps.surfaces[k];
  let room=12000-Object.values(lamps.fills??{}).reduce((n,f)=>n+f.faces,0);
  function install(k,f,id,cells,origin){
    if(!f||!(f.faces>0)||f.faces>room||!f.points.length)return false;
    const sourceCells=f.sourceCells??compareSource(f);
    if(!sourceCells)return false;
    const {positions,indices}=f;
    const {box,areaMm2,projectedMm2}=measure(positions,indices);
    const targetMm2=Math.round(f.targetMm2??projectedMm2);
    if(!(areaMm2>0&&projectedMm2>=1&&targetMm2>0&&(f.partition||projectedMm2>=.12*targetMm2)&&
        projectedMm2<=1.08*targetMm2&&box.every(Number.isFinite)))return false;
    const mask=footprint(positions,indices,box);
    if(!mask.some(Boolean))return false;
    const fit=oneControl(f);
    const meta={id,sourceCells,...(f.partition?{partition:f.partition}:{}),faces:fit.faces,stations:1,interpolated:false,cells,areaMm2,projectedMm2,targetMm2,
      box,mask,...(origin?{origin:origin.slice()}:{})};
    if(!lamps.fills)Object.defineProperty(lamps,'fills',{value:{}});
    (lamps.opticalFaces??={})[k]=meta;
    lamps.fills[k]={...fit,dominant:id,areaMm2};points[k]=fit.points;
    if(lamps.bulbs)delete lamps.bulbs[k];
    if(lamps.lenses)delete lamps.lenses[k];
    lamps.layered=true;room-=fit.faces;
    return true;
  }
  const selected=Object.keys(candidates).filter(settled),paired=new Set();
  for(const k of selected){
    if(paired.has(k))continue;
    const candidate=candidates[k],f=candidate.fit;
    const other=k.startsWith('taillight_')?'brakelight_'+k.at(-1):
      k.startsWith('brakelight_')?'taillight_'+k.at(-1):
      /^headlight_[lr]$/.test(k)?'headlight_hi_'+k.at(-1):null;
    const front=k.startsWith('headlight_');
    if(f&&other&&selected.includes(other)&&candidates[other]===candidate){
      // Shared profiles are already resolved. Only a separate pair remains.
      const pair=divide(f);
      const names=k.startsWith('brakelight_')?[other,k]:[k,other];
      if(pair&&f.faces<=room){
        // Both actions together account for the full physical assembly.
        const joined=pair.flatMap(p=>Array.from(p.positions));
        const sourceCells=compareSource({points:f.points,reference:f.reference,positions:joined,
          indices:Array.from({length:joined.length/3},(_,i)=>i),stations:pair.flatMap(p=>p.sourceIds.map(i=>f.stations[i]))});
        if(!sourceCells||pair.some(p=>p.projectedMm2<1))continue;
        for(const [i,p] of pair.entries()){p.sourceCells=sourceCells;p.partition=names[1-i]}
        names.forEach((name,i)=>{
          const p=pair[i],station=f.points.indexOf(p.points[0]);
          const origin=front?(candidate.sites?.[station]?.q??candidate.q):null;
          install(name,p,candidate.id,p.sourceStations.length,origin);
        });
        paired.add(other);
      }
    }else if(f&&(!lamps.sharedBrake||front||points[k].length===f.points.length)){
      install(k,f,candidate.id,f.points.length,front?candidate.q:avg(f.points));
    }
  }
  for(const k of selected)if(!lamps.opticalFaces?.[k]){
    recognition[k].review=true;recognition[k].pointOnly=true;
  }
  // The centre stop is a brake-only control below the original damage
  // mount. No synthetic third lamp if an author disabled the controls.
  if(spec.extraJoints?.[centre]||Object.hasOwn(points,centre)||
     !['l','r'].some(s=>{const k=(lamps.sharedBrake?'taillight_':'brakelight_')+s;
       return parents[k]&&points[k]?.length&&sources[k]!=='estimated'})||
     Object.values(points).reduce((n,v)=>n+v.length,0)>=16384)return;
  const hit=require('./lamp-centre-stop.cjs').detect(scene);
  if(!hit||!scene.children?.some(p=>p.name===hit.link&&p.role==='lamp')||
     !install(centre,hit.fill,hit.id,1))return;
  sources[centre]='model';parents[centre]=hit.link;
  lamps.centreStop={id:hit.id,parent:hit.link,control:centre,obstruction:hit.obstruction};
}
function verify(lamps,spec){
  const has=Object.hasOwn(lamps.points,centre);
  assert(has===!!lamps.centreStop&&has===!!lamps.opticalFaces?.[centre],'invalid centre stop registration');
  if(has)assert(!spec.extraJoints?.[centre]&&lamps.centreStop.id===lamps.opticalFaces[centre].id&&
    lamps.centreStop.control===centre&&lamps.parents[centre]===lamps.centreStop.parent&&
    lamps.parents[centre]==='brakelight_m'&&lamps.sources[centre]==='model'&&
    (lamps.sharedBrake||['l','r'].some(s=>lamps.points['brakelight_'+s]?.length)),'invalid centre stop control');
  for(const [k,f] of Object.entries(lamps.opticalFaces??{})){
    const mate=f.partition&&lamps.opticalFaces[f.partition];
    if(f.partition){
      assert(mate&&mate!==f&&mate.partition===k&&mate.id===f.id,'invalid optical partition '+k);
      assert.deepEqual(mate.sourceCells,f.sourceCells,'changed optical partition source '+k);
    }
    const sum=key=>f.sourceCells?.reduce((n,c)=>n+c[key],0);
    assert(Math.abs(sum('emittedMm2')-f.projectedMm2-(mate?.projectedMm2||0))<=f.sourceCells.length&&
      Math.abs(sum('targetMm2')-f.targetMm2)<=f.sourceCells.length,'incorrect optical coverage '+k);
    assert(lamps.style==='surface'&&lamps.layered&&lamps.parents[k]&&lamps.points[k]?.length===f.stations&&
      !lamps.bulbs?.[k]&&!lamps.strips?.[k]&&!lamps.areas?.[k]&&lamps.sources[k]==='model'&&
      (k===centre||lamps.recognition?.[k]?.optical&&lamps.recognition[k].id===f.id)&&
      f.sourceCells?.length>0&&f.sourceCells.every(c=>c.visibleMm2>0&&c.targetMm2>0&&c.emittedMm2>0&&c.outlineMatch>=97&&c.outlineMatch<=100&&
        Math.abs(c.emittedMm2-c.visibleMm2)<=Math.max(1,.02*c.visibleMm2))&&
      (f.perCell===true||f.stations===1)&&f.faces>0&&f.faces<=12000&&f.areaMm2>0&&f.cells>=1&&
      f.projectedMm2>=1&&(f.partition||f.projectedMm2>=.12*f.targetMm2)&&f.projectedMm2<=1.08*f.targetMm2&&
      f.box?.length===6&&f.box.every(Number.isFinite)&&f.mask?.length===32&&f.mask.some(Boolean)&&
      (!f.origin||f.origin.length===3&&f.origin.every(x=>Number.isFinite(x)&&Math.abs(x)<=4)),
      'invalid optical surface '+k);
    require('./lamp-diodes.cjs').verify(lamps,spec,k,f);
  }
}
module.exports={attach,verify,measure,verifyShape,compareSource};
