'use strict';
const check=require('node:assert/strict');
const {writeTail}=require('./physics-tail.cjs');
const {attachment}=require('./physics-parts.cjs');
const {fitPanel,depthUV,horizontal}=require('./physics-panel-curve.cjs');
const {anchorFlags}=require('./suspension.cjs');
const {fresh,expand,include,union,xyz,plus,minus}=require('./physics-geometry.cjs');
const none=65535,Q=[0,0,0,1];
const seq=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
function grids(plan) {
  const {owners,slots}=plan,boxes=owners.map(()=>fresh());
  for(const item of owners)include(boxes[item.bone],item.position);
  for(const s of slots)union(boxes[s.owner.bone],s.box);
  // A projecting plate cannot stretch the bumper's existing damage cage.
  for(let i=owners.length-1;i>0;i--)if(!owners[i].plateRole)union(boxes[owners[i].parent],boxes[i]);
  const groups=[],points=[],cells=[],mapping=[],linkage=[];
  function append(o,parent){
    const group=groups.length,flat=horizontal(o);
    const dims=flat&&o.damageRole==='fender'?[2,2,1]:
      attachment(o)?.dims??(!group?[3,5,2]:o.droop||o.frontPanel?[1,2,2]:[1,2,1]);
    const [lo,hi]=expand(boxes[o.bone],group?.003:.007);
    const steps=minus(hi,lo).map((v,k)=>v/dims[k]);
    const g={group,bone:o.bone,parent:parent?.group??none,lo,hi,steps,dims,
      first:cells.length,start:points.length,total:dims[0]*dims[1]*dims[2]};
    const [nx,ny,nz]=dims,ids=new Map();
    const idx=(x,y,z)=>g.first+(x*ny+y)*nz+z;
    function corner(x,y,z){
      const key=(x*(ny+1)+y)*(nz+1)+z;
      if(!ids.has(key)){
        ids.set(key,points.length);
        points.push([x,y,z].map((v,k)=>Math.fround(lo[k]+v*steps[k])));
      }
      return ids.get(key);
    }
    for(let x=0;x<nx;x++)for(let y=0;y<ny;y++)for(let z=0;z<nz;z++){
      const neighbors=[x?idx(x-1,y,z):none,x+1<nx?idx(x+1,y,z):none,
        y?idx(x,y-1,z):none,y+1<ny?idx(x,y+1,z):none,z?idx(x,y,z-1):none,z+1<nz?idx(x,y,z+1):none];
      const corners=seq(8,j=>corner(x+(j>>2),y+(j>>1&1),z+(j&1)));
      cells.push({corners,neighbors,group});
    }
    g.n=points.length-g.start;
    // Native 2-D panel solvers project corner pairs along the last axis.
    // Use (x,-z,y) for bumper sheets and (y,z,x) for fenders. Both bases
    // keep positive handedness. Preserve world-axis point and cell IDs.
    if(!flat&&(o.damageRole==='bumper'||o.damageRole==='fender')){
      const bumper=o.damageRole==='bumper';
      g.axes=bumper?[1,-3,2]:[2,3,1];
      for(let i=g.first;i<cells.length;i++){
        const c=cells[i];
        c.corners=(bumper?[1,3,0,2,5,7,4,6]:[0,4,1,5,2,6,3,7]).map(k=>c.corners[k]);
        c.neighbors=(bumper?[0,1,5,4,2,3]:[2,3,4,5,0,1]).map(k=>c.neighbors[k]);
      }
    }
    fitPanel(g,o,cells,points,slots);
    groups.push(g);
    return g;
  }
  for(const o of owners){
    const parent=o.parent<0?null:linkage[o.parent];
    // Fixed glazing shares its parent cage. Door glass has a rigid anchor
    // and no mesh-deformation samples, as on moving front side windows.
    // Rigid lamp cases still have their own collision slot and a sampled
    // anchor on their parent; they don't own a local deformation lattice.
    const g=o.suspensionRole||o.rigid||attachment(o)?.rigid?null:o.glass?parent:(o.meshes.length||o.droop)?append(o,parent):null;
    mapping.push(g);linkage.push(g||parent);
  }
  // The front mount, door, mirror and hinged panels can have both a
  // primary and a linked rest grid. Keep parent-first order in both trees.
  // Draws and contacts use the linked grid, the bone identifies the primary.
  const primaryCount=groups.length;
  for(const o of owners){
    if(!o.droop&&!o.frontPanel&&!attachment(o)?.linked)continue;
    const primary=mapping[o.bone],linked=append(o,mapping[o.parent]);
    primary.twin=linked.group;linked.twin=primary.group;
    mapping[o.bone]=linked;
  }
  for(const [i,g] of linkage.entries())if(g?.twin!=null)linkage[i]=mapping[g.bone];
  for(const o of owners)if(o.glass&&!o.rigid)mapping[o.bone]=linkage[o.parent];
  check(cells.length<32768&&points.length+cells.length+2<=none);
  return {groups,points,cells,mapping,linkage,primaryCount};
}
function encode(g,p,optional=false){
  let cell=g.first;
  const q=[];
  for(let k=0;k<3;k++){
    const u=(p[k]-g.lo[k])/g.steps[k],i=Math.max(0,Math.min(g.dims[k]-1,Math.floor(u)));
    if(optional&&(u<0||u>g.dims[k]))return null;
    check(u>=-.0001&&u<=g.dims[k]+.0001,'outside authored damage cage');
    cell+=i*(k===0?g.dims[1]*g.dims[2]:k===1?g.dims[2]:1);
    q.push(Math.max(0,Math.min(none,Math.round(none*(u-i)))));
  }
  const uv=g.axes?g.axes.map(axis=>axis<0?none-q[-1-axis]:q[axis-1]):q;
  if(g.sheet){
    uv[2]=depthUV(g,cell,uv,p,optional);
    if(uv[2]===null)return null;
  }
  return [cell,...uv];
}
function damageUV(report,bone,p){
  const g=report.grid.mapping[bone];
  if(g)return encode(g,p);
  check(g===null&&p.every(x=>Math.abs(x)<=4),'bad rigid anchor');
  return [0x8000|bone,...Array.from(p,x=>Math.round((x/8+.5)*none))];
}
// The primary hull spans several detail slots. Sampling its AABB would
// fill the empty space above a sloped nose and outside the swept corners.
// The largest signed plane distance is exact inside a convex body and
// approximates the distance near exterior edges on this coarse grid.
function rootDistance(s){
  if(!s.core)return pt=>{
    const q=xyz.map(k=>Math.abs(pt[k]-s.pos[k])-s.ext[k]);
    return Math.hypot(...q.map(v=>Math.max(v,0)))+Math.min(Math.max(...q),0);
  };
  const planes=s.core.faces.map(([i,j,k])=>{
    const a=s.outer[i],b=minus(s.outer[j],a),c=minus(s.outer[k],a);
    const normal=xyz.map(t=>b[(t+1)%3]*c[(t+2)%3]-b[(t+2)%3]*c[(t+1)%3]);
    const length=Math.hypot(...normal);
    check(length>0,'degenerate primary collision face');
    const [x,y,z]=normal.map(v=>v/length),p=plus(s.pos,a);
    return [x,y,z,x*p[0]+y*p[1]+z*p[2]];
  });
  return ([x,y,z])=>{
    let distance=-Infinity;
    for(const [a,b,c,d] of planes)distance=Math.max(distance,a*x+b*y+c*z-d);
    return distance;
  };
}
// In stock fragments, the full and compact cages share one 16-bit tag.
// The compact cage shares a second tag with the drawables in ALL tiers.
// A zero triplet only occurs on fragments without a cage. The original
// authoring algorithm is unknown. Use a deterministic, model-local set of
// tags based on the rest geometry and joint mapping, never on the LOD mesh.
function damageTags(id,plan,grid){
  const data=[id,plan.owners.map(o=>[o.name,o.parent,grid.mapping[o.bone]?.group]),
    grid.points,grid.cells.map(c=>c.corners)];
  const key=require('./workshop.cjs').vise.hashBytes(new TextEncoder().encode(JSON.stringify(data)));
  const tag=i=>parseInt(key.slice(i,i+4),16)||1;
  return {pair:tag(0),full:tag(4),draw:tag(8)};
}
function writeDamage(a,plan,grid,tags){
  const {owners,slots,order}=plan,{points,cells,groups,mapping,linkage}=grid;
  const {alloc,link,word,dword,floats}=a;
  const words=(at,v)=>v.forEach((x,i)=>word(at+2*i,x));
  // The base grid includes an array at +296. A 272-byte header put
  // compact+24 (the packed element count) in this pointer slot on load.
  const root=alloc(336),compact=alloc(208);
  link(160,root);link(232,compact);
  function table(field,n,stride){
    check(n>=0&&n<=none);
    if(!n)return 0;
    const ptr=alloc(n*stride);
    link(field,ptr);words(field+8,[n,n]);
    return ptr;
  }
  const n=owners.length;
  dword(root,675);dword(root+4,n);dword(root+8,groups.length);
  dword(root+12,grid.primaryCount);dword(root+16,groups.length-grid.primaryCount);
  words(root+20,[tags.pair,tags.full]);
  dword(compact,1001);
  words(compact+4,[tags.pair,tags.draw]);
  const bones=table(root+32,n,48),zones=table(root+48,groups.length,22);
  const vertices=table(root+64,points.length,12),volumes=table(root+80,cells.length,2);
  const rows=table(root+96,cells.length,32),parents=table(root+112,points.length-groups[0].n,8);
  const bounds=table(root+208,cells.length,32);
  const packed=table(compact+16,2+points.length+cells.length,16),short=table(compact+32,n,8);
  const mini=table(compact+48,groups.length,8);
  // Reserve one extension per grid. writeTail fills only 2-D solver rows.
  table(root+296,groups.length,120);
  [n,groups.length,points.length,cells.length,2,2+points.length,0xffffffff,0xffffffff].forEach((v,i)=>dword(packed+4*i,v));
  for(const o of owners){
    const g=mapping[o.bone],suspension=anchorFlags(o.suspensionRole);
    const parent=suspension?(suspension&1?groups[0]:null):o.bone&&!o.rigid?linkage[o.parent]:null;
    const sample=parent?encode(parent,o.position,!!o.plateRole):null;
    const anchor=sample?parent:null;
    const compactGroup=suspension===1?groups[0]:g;
    const p=bones+48*o.bone;
    const primary=o.glass||o.sharedTube?none:g?.twin??g?.group??none;
    // Native plate and lamp sockets outside a cage fall back to a rigid
    // parent link. Lid attachments keep bit 1 for hinge motion.
    const plateOwner=o.plateRole==='glass'?owners[o.parent].parent:o.parent;
    const plateFlags=o.plateRole?((o.plate||!anchor?512:0)|(anchor?1:0)|
      (/^(?:boot|bonnet)$/.test(owners[plateOwner].name)?2:0)):undefined;
    const flags=o.tubeFlags??plateFlags??suspension??attachment(o)?.anchor??(o.glass&&o.rigid?514:o.droop?1031:o.frontPanel?1027:!o.bone?0:anchor?1:512);
    words(p,[flags,o.parent&none,anchor?.group??none,primary,
      ...(sample??[none,0,0,0])]);
    floats(p+16,o.position);floats(p+32,o.q??Q);
    words(short+8*o.bone,[compactGroup?.group??none,compactGroup?.first??none,primary,o.parent&none]);
  }
  for(const g of groups){
    const paired=g.twin!=null,primary=paired&&g.group<g.twin;
    const profile=attachment(owners[g.bone]);
    const flags=profile?(paired&&!primary?profile.linked:profile.primary):
      paired?(owners[g.bone].droop?32:0)|(primary?8:17):g.group?1:3;
    words(zones+22*g.group,[flags,profile?.kind??3,g.n,g.start,g.total,g.first,g.bone,g.parent,none,none,g.twin??none]);
    words(mini+8*g.group,[primary?1:0,g.twin??none,g.total,g.first]);
    for(let k=g.start;k<g.start+g.n;k++){
      const point=points[k];
      floats(vertices+k*12,point);
      floats(packed+32+k*16,[...point,point[0]]);
      if(g.group)words(parents+8*(k-groups[0].n),encode(groups[g.parent],point));
    }
  }
  for(const [i,c] of cells.entries()){
    const {corners,neighbors}=c;
    words(rows+32*i,[...corners,...neighbors,neighbors.filter(v=>v!==none).length,0]);
    words(packed+32+16*(points.length+i),corners);
    const lo=xyz.map(k=>Math.min(...corners.map(j=>points[j][k])));
    const hi=xyz.map(k=>Math.max(...corners.map(j=>points[j][k])));
    floats(bounds+i*32,[...lo,lo[0],...hi,hi[0]]);
    word(volumes+2*i,c.group?none:i);
  }
  // Root cell distance samples; position ijk on a 4x4x4 unit cube, distances
  // normalized by the longest cell dimension. This approximates the shell.
  const lut=table(root+224,groups[0].total,112);
  const deck=slots.filter(s=>!s.owner.index).map(rootDistance);
  for(let i=0;i<groups[0].total;i++){
    const p=lut+112*i,g=groups[0],lo=points[cells[i].corners[0]];
    const values=[];
    for(let z=0;z<4;z++)for(let y=0;y<4;y++)for(let x=0;x<4;x++){
      const pt=[x,y,z].map((v,k)=>lo[k]+v*g.steps[k]/3);
      const d=Math.min(...deck.map(distance=>distance(pt)));
      values.push(d/Math.max(...g.steps));
    }
    floats(p,[1,1,1,1]);
    [4,4,4,16].forEach((x,j)=>dword(p+16+4*j,x));
    floats(p+32,[1/3,1/3,1/3,0,3,3,3,0,Math.sqrt(1/3),Math.min(...values),Math.max(...values)]);
    dword(p+76,64);dword(p+80,27);
    const at=alloc(256);floats(at,values);link(p+88,at);dword(p+96,64);dword(p+100,64);
  }
  // Type-4 shapes have two independent contact streams. Index samples by the
  // deformation shape's first vertex, not by collision slot or bone.
  const active=order.filter(o=>mapping[o.bone]),count=slots.filter(s=>mapping[s.owner.bone]).length;
  check(active.length<=1024,'too many contact owners');
  const parts=table(root+128,active.length,12),shapes=table(root+144,count,48);
  const sampleCount=slots.reduce((n,s)=>{
    if(!mapping[s.owner.bone]||s.owner.droop)return n;
    check(s.outer.length>0&&s.outer.length===s.inner.length,'inconsistent damage contact vertex counts');
    return n+s.outer.length;
  },0);
  const outer=table(root+160,sampleCount,8),inner=table(root+176,sampleCount,8);
  const look=table(root+192,slots.length,2);
  for(let i=0;i<slots.length;i++)word(look+i*2,none);
  let j=0,sample=0;
  for(const [i,o] of active.entries()){
    const g=mapping[o.bone];
    words(parts+12*i,[3,o.index,o.bone,g.group,o.end-o.start,j]);
    for(let k=o.start;k<o.end;k++,j++){
      const s=slots[k],h=shapes+j*48;
      word(look+2*k,j);
      floats(h,s.local);words(h+12,[k,o.droop?i:1024|i]);floats(h+16,s.q??Q);
      // Primitive boxes embed half-extents in their contact header. They
      // consume a shape index but no space in the mesh sample streams.
      if(o.droop){floats(h+32,s.ext);dword(h+44,6);continue}
      words(h+32,[s.outer.length,sample]);dword(h+44,14);
      for(const [at,points] of [[outer,s.outer],[inner,s.inner]]){
        points.forEach((p,t)=>words(at+8*(sample+t),encode(g,plus(p,s.pos))));
      }
      sample+=s.outer.length;
    }
  }
  check.equal(j,count);check.equal(sample,sampleCount);
  writeTail(a,root,grid,plan,{solver:true});
}
module.exports={grids,damageUV,damageTags,writeDamage,encode};
