'use strict';
const check=require('node:assert/strict');
const {fit,xyz,writeTree}=require('./physics-geometry.cjs');
const {grids,writeDamage,damageUV,damageTags,encode}=require('./physics-damage.cjs');
const {attachment}=require('./physics-parts.cjs');
const glass=require('./physics-glass.cjs');
const V=require('./workshop.cjs'),H=V.compiler.hinges;
const none=65535,mask=[0x3e,0,0x07f33e40,0x20];
const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i));
const key=s=>parseInt(V.vise.metaKey(s.toLowerCase()),16);
// The conventional main chassis role belongs only to the continuous hull.
// Detail partitions keep their own names, independent of the primary slot.
const chassisCore=0xaba78e68;
// Material belongs to a collision shape, not its parent bone. A chassis
// without a continuous core still needs ordinary solid detail surfaces.
const coreMaterial=0x58bc,detailMaterial=0x3056;
const roles=Object.freeze({
  plate_f:0x1bce76de,plate_r:0xeeb7f91f,
  wheel_lf:0x947aafee,wheel_rf:0x0acb2ed4,wheel_lr:0x957acece,wheel_rr:0x336b5d09,
  brakedisc_lf:0x3699d827,brakedisc_rf:0x4b02664d,brakedisc_lr:0xf8050eb7,brakedisc_rr:0xf1b0e92d,
  steeringwheel:0x645256fc,door_dside_f:0x130b6cb5,door_pside_f:0xf1cb3d14,
  door_droop_dside_f:0x2f1660d5,door_droop_pside_f:0x419bb6d8,
  window_lf:0x6f8226e7,window_rf:0x9cfb55fb,seat_base_lf:0xe5e50905,seat_base_rf:0x70e35a87,
  seat_back_lf:0x824bee73,seat_back_rf:0x4b122cf5,boot:0xd677b90a,bonnet:0x79ae4aad
});
function cubeFaces(){
  // Vertex order x + 2y + 4z. Build right-handed faces, then find the
  // adjacent triangle for each directed edge in the closed shell.
  const triangles=[];
  for(const i of xyz){
    const u=1<<((i+1)%3),v=1<<((i+2)%3),k=1<<i;
    triangles.push([0,v,u],[v,u|v,u],[k,k|u,k|v],[k|u,k|u|v,k|v]);
  }
  return linkedFaces(triangles);
}
function linkedFaces(triangles,pane=false){
  const neighbors=triangles.map(t=>t.map((v,i)=>{
    const next=t[(i+1)%3];
    const id=triangles.findIndex(o=>o.some((w,j)=>w===next&&o[(j+1)%3]===v));
    if(id<0&&pane)return none;
    check(id>=0);return id;
  }));
  return triangles.map((t,i)=>{
    const [a,b,c]=neighbors[i].map(x=>x===none?255:0);
    return [...(pane?[a|b<<8,c]:[127,127]),...t,...neighbors[i]];
  });
}
const boxFaces=cubeFaces();
// Keep all non-dominated points in the signed octant. A discarded point
// can never beat its dominator in any direction with these signs. Derive
// the list from the decoded inner vertices so rounding cannot lose a tip.
function extremes(points,octant){
  return points.map((_,i)=>i).filter(i=>!points.some((q,j)=>j!==i&&
    xyz.every(k=>octant&(1<<k)?q[k]<=points[i][k]:q[k]>=points[i][k])));
}
function mesh(a,h,s,base){
  const {alloc,link,word,dword,floats}=a;
  const core=s.glass||s.core||s.panel,faces=core?linkedFaces(core.faces,!!s.glass):boxFaces,n=core?core.outer.length:8;
  const margin=core?core.margin:Math.min(.02,Math.min(...s.ext)/5),step=s.ext.map(x=>Math.fround(x/32767));
  if(s.centroid)floats(h+80,s.centroid);
  const inner=alloc(6*n),outer=alloc(6*n),polys=alloc(16*faces.length);
  floats(h+44,[margin]);floats(h+144,[...step,margin/65534]);floats(h+172,[margin/2]);
  link(h+120,inner);dword(h+132,n);link(h+136,polys);link(h+176,outer);
  dword(h+208,n);dword(h+212,faces.length);dword(h+216,s.glass?0x10000:0x10100);
  const support=alloc(32),heads=alloc(64);
  link(h+192,support);link(h+200,heads);
  // One incident face per vertex and one material byte per triangle.
  const material=alloc(32),bindings=alloc(48),indices=alloc(2*n),materials=alloc(faces.length);
  link(h+240,material);link(h+264,bindings);
  // The LODs retain the tables but have no base deformation flags.
  if(base){dword(h+256,4);dword(h+272,0x020000)}
  link(h+280,materials);dword(h+288,1);dword(material,s.glass?s.glass.material:s.core?coreMaterial:detailMaterial);
  dword(bindings+16,n);dword(bindings+20,n);link(bindings+24,indices);
  faces.forEach((row,i)=>row.forEach((v,j)=>word(polys+16*i+2*j,v)));
  s.outer=[];s.inner=[];
  for(let i=0;i<n;i++){
    const incident=faces.findIndex(row=>row.slice(2,5).includes(i));
    check(incident>=0,'unused collision vertex');
    word(indices+2*i,incident);
    for(const [ptr,inset,list] of [[outer,0,s.outer],[inner,margin,s.inner]]){
      list.push(xyz.map(k=>{
        let q=(i&(1<<k)?1:-1)*Math.round((s.ext[k]-inset)/step[k]);
        if(core)q=Math.round((inset?core.inner:core.outer)[i][k]/step[k]);
        else if(s.taper){
          q=k===0?s.taper.ends[i&1][(i>>s.taper.k)&1]:((i&(1<<k))?32767:-32767);
          if(inset)q=Math.round(q*.90);
        }
        check(q>=-32767&&q<=32767,'collision point outside quantization bounds');
        a.view.setInt16(ptr+6*i+k*2,q,true);return q*step[k];
      }));
    }
  }
  // Stock mesh bounds reserve 40 mm around the farthest outer vertex.
  // This is a broad-phase radius, separate from the inner-shell margin.
  floats(h+20,[Math.max(...s.outer.map(p=>Math.hypot(...p)))+.04]);
  for(let i=0;i<8;i++){
    // Native octant bits mean negative X/Y/Z. Box vertex bits are positive.
    const corner=i^7,candidates=core?extremes(s.inner,i):
      s.taper?[corner,corner^(1<<s.taper.k)]:[corner];
    check(candidates.length>0,'empty collision support set');
    const ptr=alloc(4*candidates.length,4);
    dword(support+4*i,candidates.length);link(heads+8*i,ptr);
    candidates.forEach((v,j)=>dword(ptr+4*j,v));
  }
}
function shapeMap(a,comp,slots){
  // Sixteen control bytes per SIMD lookup group, then 16 (key,index)
  // pairs. Keep an empty control in each group, avoiding overflow chains.
  const {alloc,link,dword,bytes}=a;
  const keys=slots.map(s=>{
    if(s.glass)return s.glass.key;
    if(s.core)return chassisCore;
    if(s.owner.start===s.slot){
      const part=attachment(s.owner);
      if(part)return part.key;
      if(Object.hasOwn(roles,s.owner.name))return roles[s.owner.name];
    }
    return key(s.owner.name+'_bound_'+(s.slot-s.owner.start));
  });
  check(new Set(keys).size===slots.length,'nonunique shape key');
  let size=1,counts;
  while(true){
    counts=new Uint16Array(size);
    for(const x of keys)counts[(x>>>7)&(size-1)]++;
    if(counts.every(n=>n<=15))break;
    size*=2;check(size<=16384,'shape map distribution');
  }
  const map=alloc(32),buckets=alloc(144*size);
  link(comp+144,map);dword(map,size);dword(map+4,slots.length);link(map+8,buckets);
  counts.fill(0);
  for(let i=0;i<size;i++)bytes.fill(128,buckets+144*i,buckets+144*i+16);
  keys.forEach((x,i)=>{
    const group=(x>>>7)&(size-1),h=buckets+144*group,j=counts[group]++;
    bytes[h+j]=x&127;dword(h+16+j*8,x);dword(h+20+j*8,i);
  });
  return keys;
}
function writeParts(a,plan,frames,base){
  const {alloc,link,word,dword,floats}=a,{order,slots}=plan;
  const body=alloc(16+112*order.length),parts=body+16,links=alloc(80*slots.length);
  link(32,body+8);link(40,links);dword(body,order.length);
  word(52,order.length);word(54,slots.length);
  const words=(at,v)=>v.forEach((x,i)=>word(at+2*i,x));
  for(const o of order){
    const p=parts+112*o.index;
    dword(p,key(o.name));words(p+8,[o.bone,0,o.children[0]?.index??none,o.ownerParent?.index??none,
      o.children.length,o.start,o.end,o.end,o.end,none,none,none]);
    // Most native coupes share these parameters across the body and
    // detachable panels. +96 is the part's own independent leader index.
    // Its parent at +14 and the matching rest cage are separate references.
    words(p+32,[0x5640,0x3400,0x3400,0,0x5640,0x63d0,0,0,0x3c00,0x3800,0,0,0xbc00,0xbc00,0,0xbc00]);
    words(p+64,[0xbc00,...Array(11).fill(0x3c00),none,0,0,0x5640,o.index,0x3c00,0x3c00,0x3c00]);
  }
  const phys=alloc(208),comp=alloc(176),shapes=alloc(slots.length*8);
  const world=alloc(slots.length*64),masks=alloc(slots.length*16);
  link(16,phys);link(phys+32,comp);dword(phys+16,2);
  a.long(phys+24,a.view.getBigUint64(168,true));
  dword(phys+40,0x3f);a.long(phys+48,0xffffffffffffffffn);dword(phys+56,0x10000);word(phys+60,none);
  const moments=[...plan.inertia,plan.massKg];
  floats(phys+64,moments);floats(phys+80,moments.map(x=>1/x));floats(phys+96,[1,150,Math.PI*2,1]);
  for(let i=0;i<6;i++)floats(phys+112+i*16,Array(3).fill(i%3===2?.01:.02));
  floats(96,plan.center);dword(108,key(order[0].name));
  word(comp+16,0x106);floats(comp+80,plan.center);floats(comp+96,[...plan.inertia.map(x=>x/plan.massKg),plan.totalVolume]);
  link(comp+112,shapes);link(comp+120,world);link(comp+128,world);link(comp+136,masks);
  words(comp+152,[slots.length,slots.length]);dword(comp+156,7);
  const keys=shapeMap(a,comp,slots);
  for(const s of slots){
    const {owner:o,slot:i,ext:e,pos}=s;
    const cylinder=s.type===0x108;
    const k=links+80*i,h=alloc(o.droop?112:cylinder?128:304),xf=world+64*i;
    link(shapes+8*i,h);link(k+48,h);
    const inverse=frames[o.bone].inverse;
    s.q=o.plate?[0,0,0,1]:H.math.quat(inverse);
    s.local=o.plate?[0,0,0]:H.math.apply(pos,inverse);
    floats(k,s.q);floats(k+16,s.local);floats(k+32,[...s.inertia.map(x=>x*s.mass),s.mass]);
    mask.forEach((x,j)=>{dword(k+56+j*4,x);dword(masks+16*i+j*4,x)});
    words(k+72,[o.index,i]);
    floats(xf,[1,0,0,0,0,1,0,4,0,0,1,-3,...pos]);dword(xf+60,key(order[0].name));
    if(o.plate){
      // The collision slab is in socket coordinates. The three metadata
      // words in the rotation rows follow the packed quaternion convention.
      const w=4*o.q[3]**2;
      for(const k of xyz)floats(xf+16*k,[...H.math.row(s.world,k),[0,w,1-w][k]]);
    }
    words(h+16,[s.type,i]);floats(h+20,[cylinder?e[1]:Math.hypot(...e)]);
    dword(h+24,keys[i]);floats(h+32,e);floats(h+48,e.map(x=>-x));dword(h+60,2);
    floats(h+96,[...s.inertia,s.volume]);
    if(cylinder||o.droop){
      floats(h+44,[o.droop?e[0]/4:e[0]]);dword(h+76,o.disc?detailMaterial:0x317b);
    }else mesh(a,h,s,base);
  }
  writeTree(a,comp,plan);
}
function writePhysics(arena,spec){
  const {level='base',bones}=spec;
  check(['base','mid','hi'].includes(level));
  const plan=fit(spec),frames=require('./rig.cjs').frames(bones);
  for(const o of plan.owners)o.q=H.math.quat(frames[o.bone].world);
  writeParts(arena,plan,frames,level==='base');
  const grid=grids(plan);
  require('./lamp-damage.cjs').attach(plan,grid,spec.lamps,encode);
  const tags=damageTags(spec.id,plan,grid);
  // Physics-only fixtures have no drawable. Full builds always have one.
  if(spec.draw!=null){
    check(spec.draw>=512&&spec.draw+260<=arena.used&&arena.view.getUint32(24,true)===0x50000000+spec.draw);
    arena.word(spec.draw+258,tags.draw);
  }
  if(level==='base')writeDamage(arena,plan,grid,tags);
  const result={parts:plan.order.length,slots:plan.slots.length,
    glassSlots:plan.slots.filter(s=>s.glass).map(s=>glass.receipt(s.owner.bone,s.owner.name,s.slot,
      s.owner.index,s.pos,s.outer,s.inner,s.glass.faces)),
    tires:plan.slots.filter(s=>s.owner.wheel).length,bvhNodes:2*plan.slots.length-1,
    massKg:plan.massKg,center:plan.center,inertia:plan.inertia,damageCells:grid.cells.length,
    damageGroups:grid.groups.length,damagePoints:grid.points.length,damageWritten:level==='base',
    profile:spec.physicsProfile||'standard',taperedHulls:plan.slots.filter(s=>s.taper).length};
  // Keep the same binding map for render tiers. Only the base serializes it.
  Object.defineProperty(result,'grid',{value:grid});
  return result;
}
function verifyPhysics(cpu,spec,level=spec.level??'base'){
  return require('./physics-verify.cjs').verifyPhysics(cpu,spec,level);
}
module.exports={writePhysics,verifyPhysics,damageUV};
