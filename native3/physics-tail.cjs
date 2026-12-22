'use strict';
// The primary cage, shape tables and solver use the generated model's
// own points and mass. Solver-less resources remain readable for old packs.
const assert=require('node:assert/strict');
const {panelRows,writePanels,checkPanels}=require('./physics-panels.cjs');
const axes=[0,1,2],stages=[.04,.17,.35,.71];
const series=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
const vector=p=>[...p,p[0]];
const span=(a,b)=>a.map((v,i)=>b[i]-v);
const close=(x,y)=>assert(Math.abs(x-y)<=Math.max(.000001,Math.abs(y)*.000001),'damage table mismatch');
function sector(pos,lo,extent){
  const x=pos[0]>=lo[0]+extent[0]/2?1:0;
  const y=Math.min(2,Math.max(0,Math.floor((pos[1]-lo[1])*3/extent[1])));
  return 2*y+x;
}
function volume(points,corners){
  const a=points[corners[0]],b=points[corners[7]];
  const size=span(a,b);
  assert(size.every(x=>x>0),'inverted deformation cell');
  return size[0]*size[1]*size[2];
}
// Let X and Y be centered rest and deformed coordinates for one sector.
// For the least-squares map A from X to Y, the fractional loss of volume
// is 1 - det(A) = 1 - det(X'Y) / det(X'X). Work directly with determinants
// so neither a matrix inverse nor a per-vehicle response curve is needed.
function affineLoss(nodes,rest,pose){
  const mean=pts=>axes.map(k=>nodes.reduce((s,i)=>s+pts[i][k],0)/nodes.length);
  const origin=mean(rest);
  function determinant(pts){
    const center=mean(pts);
    const [[a,b,c],[d,e,f],[g,h,j]]=axes.map(k=>axes.map(l=>nodes.reduce((s,i)=>
      s+(rest[i][k]-origin[k])*(pts[i][l]-center[l]),0)));
    return a*(e*j-f*h)-b*(d*j-f*g)+c*(d*h-e*g);
  }
  const base=determinant(rest);
  assert(Number.isFinite(base)&&base>0,'degenerate damage sector');
  return 1-determinant(pose)/base;
}
function describe(grid){
  const g=grid.groups[0];
  assert(g&&g.bone===0&&g.first===0&&g.start===0&&g.n===72&&g.total===30);
  assert.deepEqual(g.dims,[3,5,2]);
  const points=grid.points.slice(0,g.n),cells=grid.cells.slice(0,g.total).map(c=>c.corners);
  const lo=points[cells[0][0]],hi=points[cells.at(-1)[7]],extent=span(lo,hi);
  const step=extent.map((v,i)=>v/g.dims[i]);
  assert(step.every(v=>Number.isFinite(v)&&v>0));
  // Each outside face approaches the adjacent inner layer. Keep the floor
  // level fixed. The four deformation levels are relative to the rest pose.
  const layers=stages.map(t=>points.map(p=>p.map((v,k)=>{
    const anchor=Math.min(hi[k]-step[k],Math.max(k===2?lo[k]:lo[k]+step[k],v));
    return Math.fround(v+(anchor-v)*t);
  })));
  const sections=series(6,()=>({nodes:[],cells:new Set()}));
  for(const [i,p] of points.entries()){
    const section=sections[sector(p,lo,extent)];
    section.nodes.push(i);
    cells.forEach((c,j)=>{if(c.includes(i))section.cells.add(j)});
  }
  return {points,cells,layers,sections,lo,hi,extent,step};
}
function writeEnvelope(a,root,data){
  const {alloc,link,dword,word,floats}=a;
  const {points,cells,layers,sections,lo,hi,extent}=data;
  // These arrays use two full-width counts followed by the pointer. This
  // differs from the pointer + two short counts in the parent damage table.
  function list(at,n,stride){
    assert(n>0&&n<=65535);
    const p=alloc(n*stride);dword(at,n);dword(at+4,n);link(at+8,p);return p;
  }
  const envelope=alloc(128),params=alloc(512);
  link(root+256,envelope);link(root+264,params);
  // Supported unset triplet. No per-model tuning or nested pointers.
  floats(params,[-1,-1,-1]);
  floats(envelope,[...vector(lo),...vector(hi)]);
  const boxes=list(envelope+32,6,32),directions=list(envelope+48,6,64);
  layers.forEach((layer,j)=>{
    const dest=list(envelope+64+16*j,points.length,16);
    layer.forEach((point,i)=>floats(dest+16*i,vector(point)));
  });
  const dx=extent[0]/2,dy=extent[1]/3;
  for(const [i,group] of sections.entries()){
    const x=i%2,y=Math.floor(i/2),p=directions+64*i;
    floats(boxes+32*i,[lo[0]+dx*x,lo[1]+dy*y,lo[2],lo[0],
      lo[0]+dx*(x+1),lo[1]+dy*(y+1),hi[2],lo[0]+dx]);
    const thresholds=list(p,5,4),offsets=list(p+16,16,16);
    const nodes=list(p+32,group.nodes.length,2),indices=list(p+48,group.cells.size,2);
    group.nodes.forEach((index,j)=>word(nodes+2*j,index));
    const ids=Array.from(group.cells);
    ids.forEach((index,j)=>word(indices+2*j,index));
    floats(thresholds,[0,...layers.map(layer=>affineLoss(group.nodes,points,layer))]);
    const ramp=[0,.25,.625,1];
    for(let k=0;k<16;k++){
      const shiftX=(1-2*x)*dx*.1*ramp[k%4],shiftY=(1-y)*dy*.2*ramp[Math.floor(k/4)];
      floats(offsets+16*k,[shiftX,shiftY,0,shiftX]);
    }
  }
}
// The main solver acts on the floor of the primary grid. Each pair of adjacent
// floor quads shares an edge. Lay out the outer, shared and opposite edges
// consecutively, with consistent winding in either axis.
function floorBends(cells,step){
  const entries=[],cell=(x,y)=>cells[(x*5+y)*2];
  for(let x=0;x<3;x++)for(let y=0;y<5;y++){
    const c=cell(x,y);
    if(y<4){
      const n=cell(x,y+1);
      entries.push({ids:[c[4],c[0],c[6],c[2],n[6],n[2]],axis:1});
    }
    if(x<2){
      const n=cell(x+1,y);
      entries.push({ids:[c[0],c[2],c[4],c[6],n[4],n[6]],axis:0});
    }
  }
  return entries.map(({ids,axis})=>({ids,inverse:1/step[axis],compliance:2e-11/step[1-axis]}));
}
function particleKey(bytes){
  // The meaning of the native 64-bit field is not yet established.
  // Use a deterministic identity derived only from this vehicle's particles.
  return BigInt('0x'+require('./workshop.cjs').vise.hashBytes(bytes));
}
function writeSolver(a,root,data,plan){
  const {alloc,link,word,dword,floats,long}=a;
  const {points,cells,step}=data,mass=plan.massKg;
  const zone=Number(a.view.getBigUint64(root+48,true)-0x50000000n);
  assert(zone>=512&&zone+22<=a.used&&a.view.getUint16(zone,true)===3);
  assert.equal(a.view.getUint16(zone+16,true),65535);
  function table(at,n,stride){
    const row=alloc(n*stride);
    link(at,row);word(at+8,n);word(at+10,n);return row;
  }
  const panels=panelRows(a.view,root),bends=floorBends(cells,step),s=table(root+240,1+panels.length,360);
  const particles=table(s,points.length,16),blocks=table(s+80,cells.length,44);
  const constraints=table(s+128,bends.length,40);
  // Use the common uniform stock block response. Keep the authored mass
  // and derive each rest volume and edge compliance from this vehicle.
  points.forEach((pt,i)=>floats(particles+i*16,[...pt,points.length/mass]));
  cells.forEach((c,i)=>{
    const p=blocks+44*i;
    c.forEach((index,j)=>word(p+2*j,index));
    floats(p+16,[volume(points,c),15135417,.00765625,1,.01,2,10000]);
  });
  bends.forEach(({ids,inverse,compliance},i)=>{
    const p=constraints+40*i;
    ids.forEach((index,j)=>word(p+2*j,index));
    floats(p+12,[inverse,0,compliance,0,0,1,0]);
  });
  floats(s+196,[1e-6,1e6,1]);
  long(s+232,particleKey(a.bytes.subarray(particles,particles+16*points.length)));
  dword(s+248,0x01000000);floats(s+280,[mass]);
  dword(s+352,0xffffffff);dword(s+356,0x005900ff);
  word(zone,7);word(zone+16,0);
  writePanels(a,s,panels,particleKey);
}
function verifySolver({root,zone,points,cells,ptr,u,w,f,xyz,d,massKg}){
  assert.equal(w(zone),7);assert.equal(w(zone+16),0);
  function table(at,n,stride){
    assert.equal(w(at+8),n);assert.equal(w(at+10),n);assert.equal(u(at+12),0);
    return ptr(at,n*stride);
  }
  const panels=panelRows(d,root);
  const s=table(root+240,1+panels.length,360),n=points.length,m=cells.length;
  const particles=table(s,n,16),blocks=table(s+80,m,44);
  const mass=f(s+280);
  assert(Number.isFinite(mass)&&mass>0);
  if(massKg!=null)close(mass,massKg);
  let sum=0;
  for(let i=0;i<n;i++){
    const p=particles+16*i;
    assert.deepEqual(xyz(p),points[i]);
    const inv=f(p+12);
    assert(inv>0&&Number.isFinite(inv));
    close(inv,n/mass);sum+=1/inv;
  }
  close(sum,mass);
  const key=particleKey(new Uint8Array(d.buffer,d.byteOffset+particles,16*n));
  assert.equal(d.getBigUint64(s+232,true),key);
  for(const [i,c] of cells.entries()){
    const p=blocks+i*44;
    assert.deepEqual(series(8,j=>w(p+j*2)),c);
    [volume(points,c),15135417,.00765625,1,.01,2,10000].forEach((v,j)=>close(f(p+16+4*j),v));
  }
  // Independently derive all shared edges from the serialized cells.
  const floor=Math.min(...points.map(pt=>pt[2])),edges=new Map();
  const edgeKey=(a,b)=>Math.min(a,b)*n+Math.max(a,b);
  for(const c of cells){
    if(points[c[0]][2]!==floor)continue;
    const ring=[c[0],c[2],c[6],c[4]];
    for(let k=0;k<4;k++){
      const a=ring[k],b=ring[(k+1)%4],key=edgeKey(a,b);
      if(!edges.has(key))edges.set(key,[]);
      edges.get(key).push([ring[(k+3)%4],ring[(k+2)%4]]);
    }
  }
  for(const [key,pair] of edges)if(pair.length===1)edges.delete(key);
  const count=edges.size;
  assert.equal(count,22);
  const constraints=table(s+128,count,40);
  const distance=(a,b)=>Math.hypot(...span(points[a],points[b]));
  for(let i=0;i<count;i++){
    const p=constraints+40*i,ids=series(6,j=>w(p+2*j));
    assert(ids.every(id=>id<n)&&new Set(ids).size===6);
    const [a,b,c,e,g,h]=ids,key=edgeKey(c,e),pairs=edges.get(key);
    assert(pairs&&pairs.length===2);
    assert(pairs.some(pair=>pair.includes(a)&&pair.includes(b)));
    assert(pairs.some(pair=>pair.includes(g)&&pair.includes(h)));
    edges.delete(key);
    close(f(p+12),2/distance(a,g));close(f(p+12),2/distance(b,h));
    close(f(p+20)*distance(c,e)*1e11,2);
    assert.equal(f(p+16),0);assert.deepEqual(xyz(p+24),[0,0,1]);assert.equal(f(p+36),0);
  }
  assert.equal(edges.size,0);
  assert.deepEqual(xyz(s+196),[Math.fround(1e-6),1e6,1]);
  assert.equal(u(s+248),0x01000000);assert.equal(u(s+352),0xffffffff);assert.equal(u(s+356),0x005900ff);
  for(const [from,to] of [[16,80],[96,128],[144,196],[208,232],[240,248],[252,280],[284,352]]){
    for(let k=from;k<to;k+=4)assert.equal(u(s+k),0);
  }
  checkPanels(d,root,s,panels,ptr,particleKey);
  return {bends:count,panels:panels.map(({bone,role,n,m,attachments})=>({bone,role,points:n,cells:m,attachments}))};
}
function writeTail(a,root,grid,plan,{solver=true}={}){
  assert(root>=512&&root+336<=a.used);
  assert.equal(a.view.getBigUint64(160,true),0x50000000n+BigInt(root));
  assert(a.bytes.subarray(root+240,root+296).every(x=>x===0),'damage tail already populated');
  if(solver)assert(Number.isFinite(plan?.massKg)&&plan.massKg>0,'invalid deformation mass');
  const data=describe(grid);
  writeEnvelope(a,root,data);
  if(solver)writeSolver(a,root,data,plan);
}
function verifyTail(input,{massKg}={}){
  const raw=input instanceof ArrayBuffer?new Uint8Array(input):new Uint8Array(input.buffer,input.byteOffset,input.byteLength);
  const head=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),packed=head.getUint32(0)===0x52534338;
  const bytes=packed?head.getUint32(8,true)&~15:raw.length;
  assert(bytes>=512&&bytes+(packed?16:0)<=raw.length);
  const d=new DataView(raw.buffer,raw.byteOffset+(packed?16:0),bytes);
  const u=p=>d.getUint32(p,true),w=p=>d.getUint16(p,true),f=p=>d.getFloat32(p,true);
  const xyz=p=>axes.map(k=>f(p+4*k));
  const used=[];
  function ptr(at,len){
    const p=Number(d.getBigUint64(at,true)-0x50000000n);
    assert(p>=512&&len>0&&p+len<=bytes,'deformation pointer out of range');
    assert(used.every(([a,b])=>b<=p||p+len<=a),'overlapping damage tables');
    used.push([p,p+len]);return p;
  }
  function list(at,n,stride){
    assert.equal(u(at),n);assert.equal(u(at+4),n);
    return ptr(at+8,n*stride);
  }
  const root=ptr(160,336);
  function table(at,stride){
    const count=w(at+8);
    assert.equal(w(at+10),count);assert.equal(u(at+12),0);
    if(!count){assert.equal(d.getBigUint64(at,true),0n);return 0}
    return ptr(at,count*stride);
  }
  // Claim all existing group arrays before accepting a single tail pointer.
  // In particular a zero-valued section must not alias a +296 extension.
  if(u(232)){
    const compact=ptr(232,208);
    for(const [offset,stride] of [[16,16],[32,8],[48,8]])table(compact+offset,stride);
  }
  for(const [offset,stride] of [[32,48],[80,2],[112,8],[128,12],[144,48],[160,8],
    [176,8],[192,2],[208,32],[224,112],[296,120]])table(root+offset,stride);
  const zone=table(root+48,22);
  assert(zone>0);
  const n=w(zone+4),m=w(zone+8);
  assert(n===72&&m===30&&w(zone+6)===0&&w(zone+10)===0&&w(zone+12)===0);
  const vertices=table(root+64,12),rows=table(root+96,32);
  assert(w(root+72)>=n&&w(root+104)>=m);
  const points=series(n,i=>xyz(vertices+12*i));
  const cells=series(m,j=>series(8,l=>w(rows+32*j+2*l)));
  assert(cells.every(c=>new Set(c).size===8&&c.every(v=>v<n)));
  const params=ptr(root+264,512),env=ptr(root+256,128);
  assert.deepEqual(xyz(params),[-1,-1,-1]);
  for(let i=12;i<512;i+=4)assert.equal(u(params+i),0);
  for(let i=272;i<296;i+=4)assert.equal(u(root+i),0);
  const lo=xyz(env),hi=xyz(env+16),extent=span(lo,hi);
  assert(extent.every(x=>x>0));
  close(f(env+12),lo[0]);close(f(env+28),hi[0]);
  for(const k of axes){
    close(lo[k],Math.min(...points.map(p=>p[k])));close(hi[k],Math.max(...points.map(p=>p[k])));
  }
  const boxes=list(env+32,6,32),sections=list(env+48,6,64);
  const levels=series(4,j=>{
    const at=list(env+64+16*j,n,16);
    const pts=series(n,i=>{
      const q=xyz(at+16*i);
      close(f(at+16*i+12),q[0]);
      for(const k of axes){
        const dim=[3,5,2][k],step=extent[k]/dim,v=points[i][k];
        const layer=Math.round((v-lo[k])/step);
        const direction=layer===dim?-1:layer===0&&k!==2?1:0;
        close(q[k],v+direction*step*stages[j]);
      }
      return q;
    });
    for(const c of cells)volume(pts,c);
    return pts;
  });
  const covered=new Set();
  for(let j=0;j<6;j++){
    const at=sections+64*j,b=boxes+32*j;
    const ramp=list(at,5,4),dirs=list(at+16,16,16);
    const count=u(at+32),nc=u(at+48),nodes=list(at+32,count,2),refs=list(at+48,nc,2);
    const local=new Set();
    const lower=xyz(b),upper=xyz(b+16);
    close(f(b+12),lo[0]);close(f(b+28),lo[0]+extent[0]/2);
    const base=[j%2,Math.floor(j/2),0],divisions=[2,3,1];
    for(const k of axes){
      close(lower[k],lo[k]+base[k]*extent[k]/divisions[k]);
      close(upper[k],lo[k]+(base[k]+1)*extent[k]/divisions[k]);
    }
    for(let k=0;k<count;k++){
      const i=w(nodes+2*k);assert(i<n&&!covered.has(i));
      assert.equal(sector(points[i],lo,extent),j);
      assert(axes.every(a=>lower[a]-.000001<=points[i][a]&&points[i][a]<=upper[a]+.000001));
      local.add(i);covered.add(i);
    }
    const adjacent=cells.filter(c=>c.some(i=>local.has(i)));
    const selected=series(nc,k=>w(refs+k*2));
    assert.equal(nc,adjacent.length);assert.equal(new Set(selected).size,nc);
    assert(selected.every(i=>i<m&&adjacent.includes(cells[i])));
    assert.equal(f(ramp),0);
    for(let k=0;k<4;k++){
      const value=f(ramp+4*(k+1)),t=stages[k];
      // Independent closed form for a rectangular cage with a fixed floor.
      // Both end rows shrink along Y. The middle row retains its length.
      const remaining=(1-t)*(1-t*.5)*((j>>1)===1?1:1-t);
      assert(value>f(ramp+4*k)&&value<1);close(value,1-remaining);
    }
    for(let k=0;k<16;k++){
      const dx=[0,.0125,.03125,.05][k%4]*extent[0]*(j%2?-1:1);
      const dy=[0,.05,.125,.2][k>>2]*extent[1]/3*(1-(j>>1));
      const v=dirs+k*16;
      close(f(v),dx);close(f(v+4),dy);close(f(v+8),0);close(f(v+12),dx);
    }
  }
  assert.equal(covered.size,n);
  const solver=!!u(root+240);
  let bends=0,panels=[];
  if(solver)({bends,panels}=verifySolver({root,zone,points,cells,ptr,u,w,f,xyz,d,massKg}));
  else{
    assert.equal(w(zone),3);assert.equal(w(zone+16),65535);
    for(let k=240;k<256;k+=4)assert.equal(u(root+k),0);
    checkPanels(d,root,0,[],ptr,particleKey);
  }
  return {solver,points:n,cells:m,sectors:6,levels:levels.length,bends,...(panels.length?{panels}:{})};
}
module.exports={writeTail,verifyTail,affineLoss};
