'use strict';
// Construct vehicle-space primitives from indexed triangles only. No game
// files, IDs, approved donor lists or prebuilt bounds enter the fit.
const check=require('node:assert/strict');
const {fitCore,overlapEnds}=require('./physics-core.cjs');
const {fitPanelHull}=require('./physics-panel-hull.cjs');
const plates=require('./plates.cjs');
const glass=require('./physics-glass.cjs');
const {balance}=require('./damage-mass.cjs');
const {windowCost}=require('./physics-aperture.cjs');
const {contour:fitContour,taper}=require('./physics-contour.cjs');
const xyz=[0,1,2],f=Math.fround;
const plus=(a,b)=>a.map((x,i)=>x+b[i]),minus=(a,b)=>a.map((x,i)=>x-b[i]);
const scale=(p,k)=>p.map(x=>x*k);
const mid=(a,b)=>scale(plus(a,b),.5);
const fresh=()=>[[Infinity,Infinity,Infinity],[-Infinity,-Infinity,-Infinity]];
function include([lo,hi],p){
  for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i])}
}
function union(box,other){include(box,other[0]);include(box,other[1])}
function expand([lo,hi],margin){
  return [lo.map(x=>f(x-margin)),hi.map(x=>f(x+margin))];
}
function slice(poly,k,plane,keepHigh){
  const out=[];
  let a=poly[poly.length-1];
  for(const b of poly){
    const p=keepHigh?a[k]>=plane:a[k]<=plane,q=keepHigh?b[k]>=plane:b[k]<=plane;
    if(p!==q){
      const t=(plane-a[k])/(b[k]-a[k]);
      out.push(a.map((x,i)=>x+t*(b[i]-x)));
    }
    if(q)out.push(b);
    a=b;
  }
  return out;
}
// Each longitudinal/height bin contains all triangle fragments that cross
// it. Clipping at bin boundaries matters for shells with long single faces.
function splitShell(parts,bounds,contour,limit=contour?72:32,readCells,obstruction){
  const [lo,hi]=bounds;
  const fine=contour&&limit>=32;
  const cuts=[[],[],[]],ny=obstruction?(readCells?96:112):fine?96:32,nz=obstruction?(readCells?64:80):fine?48:16,grid=Array.from({length:ny*nz},fresh);
  for(const k of [1,2]){
    const n=k===1?ny:nz;
    for(let i=1;i<n;i++)cuts[k].push(lo[k]+(hi[k]-lo[k])*i/n);
  }
  const bin=(x,k)=>{
    let left=0,right=cuts[k].length;
    while(left<right){const mid=(left+right)>>1;if(x>cuts[k][mid])left=mid+1;else right=mid}
    return left;
  };
  for(const {positions:v,indices:ix} of parts){
    const at=i=>[v[3*i],v[3*i+1],v[3*i+2]];
    for(let t=0;t<ix.length;t+=3){
      const tri=[at(ix[t]),at(ix[t+1]),at(ix[t+2])];
      const by=tri.map(p=>bin(p[1],1)),bz=tri.map(p=>bin(p[2],2));
      const y0=Math.min(...by),y1=Math.max(...by),z0=Math.min(...bz),z1=Math.max(...bz);
      for(let y=y0;y<=y1;y++)for(let z=z0;z<=z1;z++){
        let poly=tri;
        if(y!==y0)poly=slice(poly,1,cuts[1][y-1],true);
        if(y!==y1)poly=slice(poly,1,cuts[1][y],false);
        if(z!==z0)poly=slice(poly,2,cuts[2][z-1],true);
        if(z!==z1&&poly.length)poly=slice(poly,2,cuts[2][z],false);
        for(const p of poly)include(grid[y*nz+z],p);
      }
    }
  }
  // A dense voxelization is expensive to collide against. Split the largest
  // recoverable empty volume first. Every split keeps disjoint Y/Z interiors
  // and the full original fragment set. No triangle-centroid classification.
  const cells=grid.map((box,i)=>({box,y:Math.floor(i/nz),z:i%nz})).filter(c=>Number.isFinite(c.box[0][0]));
  if(readCells)readCells(cells,ny,nz);
  const wrap=rows=>{const b=fresh();for(const r of rows)union(b,r.box);return b};
  const volume=b=>minus(b[1],b[0]).reduce((v,x)=>v*Math.max(x,.008),1);
  const cost=obstruction?b=>volume(b)+obstruction(b):volume;
  function region(rows){
    const box=wrap(rows),size=cost(box);
    let gain=0,split;
    for(const [axis,n] of [['y',ny],['z',nz]]){
      const by=Array.from({length:n},fresh);
      for(const row of rows)union(by[row[axis]],row.box);
      const right=[],high=fresh(),low=fresh();
      for(let i=n-1;i>=0;i--){
        if(Number.isFinite(by[i][0][0]))union(high,by[i]);
        if(Number.isFinite(high[0][0]))right[i]=cost(high);
      }
      for(let i=1;i<n;i++){
        if(!Number.isFinite(by[i-1][0][0]))continue;
        union(low,by[i-1]);
        if(!right[i])break;
        const saved=size-cost(low)-right[i];
        if(saved>gain){gain=saved;split={axis,i}}
      }
    }
    return {box,gain,split,rows};
  }
  const regions=[region(cells)];
  const tolerance=contour?Math.max(.00001,volume(bounds)*.00005):Math.max(.00005,volume(bounds)*.0005);
  while(regions.length<limit){
    let best=0;
    for(let j=1;j<regions.length;j++)if(regions[j].gain>regions[best].gain)best=j;
    if(regions[best].gain<=tolerance)break;
    const {rows,split:{axis,i}}=regions[best];
    regions.splice(best,1,region(rows.filter(r=>r[axis]<i)),region(rows.filter(r=>r[axis]>=i)));
  }
  return contour?regions.map(fitContour):regions.map(c=>c.box);
}
function fit({bones,parts,glassBones,massKg=1500,physicsProfile='standard'}){
  check(['standard','contour'].includes(physicsProfile),'unknown physics profile');
  check(Array.isArray(bones)&&bones.length>0&&bones.length<=2048&&bones[0].name==='chassis','physics requires a chassis root');
  check(Number.isFinite(massKg)&&massKg>=1&&massKg<1e6,'invalid massKg');
  const owners=bones.map(({name,parent,position,rotation,damageRole,suspensionRole,corner,plateRole},bone)=>{
    check(typeof name==='string'&&name.length&&Number.isInteger(parent)&&(bone?parent>=0&&parent<bone:parent===-1));
    check(position?.length===3&&position.every(x=>Math.abs(x)<64&&Number.isFinite(x)),'invalid joint position');
    if(rotation)check(rotation.length===4&&Math.abs(Math.hypot(...rotation)-1)<.00002,'invalid joint rotation');
    const wheel=/^wheel_(?:lf|rf|lr|rr)$/i.test(name);
    return {bone,name,parent,damageRole,suspensionRole,corner,plateRole,plate:plateRole==='front'||plateRole==='rear',
      position:Array.from(position,f),wheel,
      rigid:wheel||/^(?:steeringwheel|brakedisc_|steeringcolumn)/i.test(name)||
        !!(bones[bone].lampControl&&bones[parent]?.damageRole==='lamp')||
        // A synthetic cover follows its emitter. Sampling the chassis again
        // would move it independently of the case after a local impact.
        !!(bones[bone].lampLens&&bones[parent]?.lampControl),bounds:fresh(),meshes:[],children:[]};
  });
  const panes=glass.selection(bones,glassBones);
  for(const p of parts){
    const owner=owners[p.bone],v=p.positions,ix=p.indices??p.ids;
    check(Number.isInteger(p.bone)&&owner&&v?.length&&!(v.length%3)&&ix?.length&&!(ix.length%3),'bad part geometry');
    for(const x of v)check(Number.isFinite(x)&&Math.abs(x)<64,'invalid geometry coordinate');
    for(const i of ix){
      check(Number.isInteger(i)&&i>=0&&3*i+2<v.length,'bad triangle index');
      include(owner.bounds,[v[3*i],v[3*i+1],v[3*i+2]]);
    }
    if(panes.has(p.bone))check((!p.pane||p.pane===owner.name)&&
      (p.paneSide==null||p.paneSide===0||p.paneSide===1),'inconsistent glass owner');
    owner.meshes.push({positions:v,indices:ix,paneSide:p.paneSide});
  }
  check(owners[0].meshes.length,'chassis must have geometry');
  // Reconstruct the unsplit shell once to retain its original mass budget.
  // All generated damage meshes came from chassis, including door mirrors.
  const baseline=owners.some(o=>o.damageRole)?fit({
    bones:bones.map(b=>({...b,damageRole:undefined})),
    parts:parts.map(p=>owners[p.bone].damageRole?{...p,bone:0}:p),
    glassBones,massKg,physicsProfile
  }):null;
  // A front door with a real panel uses a small, undrawn intermediate
  // joint. The skeleton also contains placeholders on cars without doors.
  for(const door of owners){
    if(!door.meshes.length||!/^door_[dp]side_f$/.test(door.name))continue;
    const mount=owners[door.parent];
    if(mount.parent!==0||mount.meshes.length||mount.name!==door.name.replace('door_','door_droop_')||
      !door.position.every((x,k)=>Math.abs(x-mount.position[k])<=.000001))continue;
    mount.droop=true;
    mount.bounds=expand([mount.position,mount.position],.03);
    door.frontPanel=true;
  }
  // A brake remains on the upright when the wheel separates. It needs an
  // independent rigid cylinder even when the GLB has no separate disc mesh.
  for(const o of owners)if(o.suspensionRole==='brakedisc'){
    const wheel=owners.find(w=>w.wheel&&w.corner===o.corner);
    check(wheel?.meshes.length&&o.name==='brakedisc_'+o.corner&&!o.meshes.length,'invalid brake owner');
    const span=minus(wheel.bounds[1],wheel.bounds[0]),r=.225*Math.max(span[1],span[2]);
    check(r>0,'degenerate brake radius');
    const e=[Math.min(.1*r,.2*span[0]||.1*r),r,r];
    o.disc=true;o.bounds=[minus(o.position,e),plus(o.position,e)];
  }
  const hasShape=o=>o.meshes.length||o.droop||o.disc||o.plate;
  const physical=owners.filter(hasShape);
  check.equal(physical.filter(o=>o.wheel).length,4,'four independently assigned wheel meshes required');
  for(const item of physical){
    let parent=item.parent;
    while(parent>=0&&!hasShape(owners[parent]))parent=owners[parent].parent;
    item.ownerParent=parent<0?null:owners[parent];
    if(parent>=0)owners[parent].children.push(item);
  }
  for(const bone of panes){
    const o=owners[bone];
    check(o.meshes.length&&o.ownerParent,'missing physical glass owner');
    o.glass=true;
    o.rigid=o.name.startsWith('window_')&&/^door_[dp]side_[fr]$/.test(o.ownerParent.name);
  }
  // Store each sibling set contiguously, then recurse into the branches.
  const order=[owners[0]],slots=[];
  function enqueue(item){
    order.push(...item.children);
    for(const child of item.children)enqueue(child);
  }
  enqueue(owners[0]);
  let totalVolume=0,weight=0;
  const ground=Math.max(...order.filter(o=>o.wheel).map(o=>o.bounds[0][2]));
  const world=fresh();
  // Moving the outer panels off chassis changes its width at the window
  // sill. Penalise detail boxes spanning an aperture on either side.
  const apertures=baseline?order.filter(o=>o.glass&&o.rigid).map(windowCost):[];
  const opening=apertures.length?box=>apertures.reduce((v,fn)=>v+fn(box),0):undefined;
  for(const [index,o] of order.entries()){
    o.index=index;o.start=slots.length;
    if(o.plate){
      check(!o.meshes.length,'外部车牌不应包含源模型牌面。');
      const s=plates.collision(o,bones[o.bone].rotation,o.start);
      slots.push(s);union(world,s.box);totalVolume+=s.volume;weight+=s.weight;
      o.end=slots.length;
      continue;
    }
    if(o.glass||o.damageRole){
      const s=o.glass?glass.fitPane(o,o.start):fitPanelHull(o,o.start);
      slots.push(s);union(world,s.box);totalVolume+=s.volume;weight+=s.weight;
      o.end=slots.length;
      continue;
    }
    const profile=physicsProfile==='contour';
    const partition=profile&&/^(?:door_[dp]side_|window_|boot$|bonnet$)/i.test(o.name);
    // A door below the beltline need not be split merely because it has a
    // window. For framed and roof-hinged doors, partition the solid shell
    // around the pane even in standard mode. The glass keeps its own slot.
    const window=o.children.find(c=>c.glass&&c.rigid&&[1,2].every(k=>
      c.bounds[0][k]<o.bounds[1][k]&&o.bounds[0][k]<c.bounds[1][k]));
    let core;
    let regions=window?splitShell(o.meshes,o.bounds,true,22,undefined,windowCost(window)):
      index?(partition?splitShell(o.meshes,o.bounds,true,10):[o.bounds]):
      splitShell(o.meshes,o.bounds,profile,undefined,(cells,ny,nz)=>{core=fitCore(o,cells,ny,nz,ground)},opening);
    if(!index&&baseline?.slots[0].core)core={...baseline.slots[0],owner:o};
    if(!index&&baseline?.slots[0].core){
      // Only extend an end patch where the original, closed vehicle already
      // provided support. Never enlarge the outer envelope or duplicate mass.
      const support=baseline.slots.filter(s=>!s.owner.index&&!s.core).map(s=>s.box);
      regions=overlapEnds(regions.concat(support),baseline.slots[0],.30).slice(0,regions.length);
    }
    if(core){
      if(!baseline?.slots[0].core)regions=overlapEnds(regions,core);
      union(world,core.box);slots.push(core);totalVolume+=core.volume;
    }
    let partWeight=0;
    for(const bounds of regions){
      const center=o.droop||o.disc?o.position:mid(...bounds).map(f),local=minus(center,o.position).map(f);
      const pos=plus(local,o.position).map(f);
      // Give thin visual sheets a positive, symmetric collision thickness.
      const ext=xyz.map(k=>o.droop?f(.03):f(Math.max(.004,pos[k]-bounds[0][k],bounds[1][k]-pos[k])));
      let type=o.droop?0x103:0x4304;
      if(o.wheel||o.disc){
        type=0x108;
        let radius=Math.max(ext[1],ext[2]);
        for(const {positions:v,indices} of o.meshes)for(const k of indices)
          radius=Math.max(radius,Math.hypot(v[3*k+1]-pos[1],v[3*k+2]-pos[2]));
        ext[1]=ext[2]=f(radius*(1+2**-23));
      }
      const box=[minus(pos,ext),plus(pos,ext)];
      union(world,box);
      const [x,y,z]=ext,volume=type===0x108?2*x*Math.PI*y*y:8*x*y*z;
      // Native type 8 stores its axial moment in the second component,
      // even though half-width occupies the first component of the bounds.
      const inertia=type===0x108?[y*y/4+x*x/3,y*y/2,y*y/4+x*x/3]:xyz.map(k=>(ext[(k+1)%3]**2+ext[(k+2)%3]**2)/3);
      const shape={slot:slots.length,owner:o,local,pos,ext,box,type,volume,inertia};
      if(bounds.profile)taper(shape,bounds.profile);
      shape.weight=shape.volume*(bounds.originalLength?bounds.originalLength/(2*y):1);
      partWeight+=shape.weight;
      totalVolume+=shape.volume;
      slots.push(shape);
    }
    o.end=slots.length;
    // The native composite volume adds all shapes, including overlaps.
    // Reserve exactly the original chassis mass budget, then share it
    // between core and detail. Wheels and panels keep their old weights.
    if(core){
      const share=partWeight/(partWeight+core.volume);
      core.weight=core.volume*share;
      for(let j=1;j<o.end;j++)slots[j].weight*=share;
    }
    weight+=partWeight;
  }
  check(slots.length>0&&slots.length<=2048&&totalVolume>0);
  const center=[0,0,0],inertia=[0,0,0];
  // Preserve the observed 300 kg/m³ for these two small boxes. Distribute
  // the remainder so adding a mount does not change the requested mass.
  const mountVolume=slots.reduce((v,s)=>s.owner.droop?v+s.volume:v,0);
  const paneVolume=slots.reduce((v,s)=>s.glass?v+s.volume:v,0);
  const glassDensity=paneVolume?Math.min(300,.05*(massKg-300*mountVolume)/paneVolume):0;
  const rolling=s=>s.type===0x108&&s.owner.suspensionRole;
  const rollingVolume=slots.reduce((v,s)=>rolling(s)?v+s.volume:v,0);
  const available=massKg-300*mountVolume-glassDensity*paneVolume;
  const density=rollingVolume?Math.min(300,.14*available/rollingVolume):0;
  const remaining=available-density*rollingVolume;
  for(const s of slots){
    s.mass=s.owner.droop?300*s.volume:s.glass?glassDensity*s.volume:rolling(s)?density*s.volume:
      remaining*s.weight/(weight-mountVolume-paneVolume-rollingVolume);
  }
  if(baseline)balance(slots,baseline);
  for(const s of slots){
    for(const k of xyz)center[k]+=s.mass*(s.com||s.pos)[k]/massKg;
  }
  for(const s of slots){
    const delta=minus(s.com||s.pos,center);
    for(const k of xyz)inertia[k]+=s.mass*(s.inertia[k]+delta[(k+1)%3]**2+delta[(k+2)%3]**2);
  }
  return {owners,order,slots,world,center,inertia,massKg,totalVolume};
}
// Quantize outward once. Internal BVH nodes use exact integer unions and a
// depth-first skip distance. Leaf indices remain physical slot indices.
function writeTree(a,comp,{world,slots}){
  const {alloc,link,dword,floats,view}=a;
  const origin=mid(...world).map(f),step=xyz.map(k=>f((Math.max(world[1][k]-origin[k],origin[k]-world[0][k])+.0005)/32767));
  const radius=scale(step,32767),lo=minus(origin,radius),hi=plus(origin,radius);
  const w=1/6400,tree=alloc(112),count=2*slots.length-1,nodes=alloc(count*16);
  link(comp+160,tree);link(tree+80,nodes);dword(tree+88,count);dword(tree+92,count);
  for(const p of [comp+48,tree]){floats(p,lo);dword(p+12,2)}
  for(const p of [comp+32,tree+16])floats(p,[...hi,w]);
  floats(comp+64,origin);floats(comp+20,[Math.hypot(...radius)]);
  floats(tree+32,[...origin,w/2]);
  const grid=[...step,w/(2*32767)];
  floats(tree+48,grid.map(x=>1/x));floats(tree+64,grid);
  let next=0;
  function emit(rows){
    const id=next++,at=nodes+id*16,b=fresh();
    if(rows.length===1){
      const s=rows[0];
      for(const j of [0,1])for(const k of xyz){
        const q=(s.box[j][k]-origin[k])/step[k];
        b[j][k]=j?Math.ceil(q):Math.floor(q);
      }
      a.word(at+12,s.slot);a.word(at+14,1);
    }else{
      const range=fresh();
      for(const s of rows)include(range,s.pos);
      const spans=minus(range[1],range[0]),k=spans.indexOf(Math.max(...spans));
      const sorted=rows.slice().sort((s,t)=>s.pos[k]-t.pos[k]||s.slot-t.slot);
      const half=sorted.length>>1;
      union(b,emit(sorted.slice(0,half)));union(b,emit(sorted.slice(half)));
      a.word(at+12,next-id);
    }
    b.flat().forEach((v,j)=>{check(v>=-32767&&v<=32767);view.setInt16(at+2*j,v,true)});
    return b;
  }
  emit(slots);check.equal(next,count);
}
module.exports={xyz,fresh,expand,include,union,plus,minus,scale,mid,fit,writeTree};
