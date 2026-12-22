'use strict';
const check=require('node:assert/strict');
const {verifyTail}=require('./physics-tail.cjs');
const {attachment}=require('./physics-parts.cjs');
const V=require('./workshop.cjs'),C=V.compiler,H=C.hinges;
const {near,apply,transform,mul,row}=H.math;
const {xyz}=require('./physics-geometry.cjs');
const {moments}=require('./physics-core.cjs');
const glass=require('./physics-glass.cjs');
const seq=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
function asResource(cpu){
  const v=cpu instanceof ArrayBuffer?new Uint8Array(cpu):new Uint8Array(cpu.buffer,cpu.byteOffset,cpu.byteLength);
  if(new DataView(v.buffer,v.byteOffset).getUint32(0)===0x52534338)return v.slice().buffer;
  // H.reader and readRig expect a complete header. Adapt a pre-pack CPU
  // block with a scratch GPU area; no bytes in either input are modified.
  const n=Math.ceil(v.length/16)*16;
  const b=new ArrayBuffer(16+n+128),d=new DataView(b);
  [0x38435352,0x1f62,n+6,130].forEach((x,i)=>d.setUint32(4*i,x,true));
  new Uint8Array(b,16).set(v);
  return b;
}
function verifySupport({u,ref},h,points,widths){
  const counts=ref(h+192,32),heads=ref(h+200,64);
  // Infer the taper from the decoded side walls, independent of the writer.
  const alongY=widths?.some(([a,b])=>a!==b),alongZ=widths?.some(([a,,c])=>a!==c);
  check(!(alongY&&alongZ),'collision support on two taper axes');
  for(let i=0;i<8;i++){
    const count=u(counts+4*i);
    check(count>0&&count<=points.length,'invalid collision support count');
    if(widths)check.equal(count,alongY||alongZ?2:1,'collision support count mismatch');
    const at=ref(heads+8*i,4*count,4),candidates=[];
    const sx=i&1?-1:1,sy=i&2?-1:1,sz=i&4?-1:1;
    const covers=(q,p)=>sx*(q[0]-p[0])>=0&&sy*(q[1]-p[1])>=0&&sz*(q[2]-p[2])>=0;
    for(let j=0;j<count;j++){
      const index=u(at+4*j);
      check(index<points.length,'collision support index out of range');
      const p=points[index];
      check(!candidates.includes(p),'duplicate collision support index');
      if(widths)check(sx*p[0]>0&&(alongY||sy*p[1]>0)&&(alongZ||sz*p[2]>0),'wrong collision support direction');
      else check(!points.some(q=>q!==p&&covers(q,p)),'dominated collision support point');
      candidates.push(p);
    }
    // Every omitted point must be dominated by a candidate. This proves
    // the maximum dot product for every direction in the octant, axes included.
    for(const p of points){
      check(candidates.some(q=>covers(q,p)),'collision support misses an extreme point');
    }
  }
}
function verifyDetail(outer,inner,ext){
  const widths=[[],[]];
  for(let t=0;t<8;t++)for(let k=0;k<3;k++){
    const sign=t&(1<<k)?1:-1;
    const out=outer[t][k]*sign,ins=inner[t][k]*sign;
    check((out<=ext[k]+.000002)&&ins>0&&ins<out,'collision hull mismatch');
    if(k)check(Math.abs(out-ext[k])<.000002,'inconsistent collision Y/Z');
    else widths[t&1].push(sign*out);
  }
  for(const [i,[x,y,z,w]] of widths.entries()){
    check(Math.abs(x-y-z+w)<.000002,'non-planar side');
    check(Math.abs(Math.max(...widths[i].map(Math.abs))-ext[0])<.000002);
  }
  return widths;
}
// A closed index graph alone also permits inward faces and folded shells.
// Recover the outward plane of each triangle from the serialized vertices.
function plane(points,[a,b,c],tolerance){
  const p=points[a],u=xyz.map(k=>points[b][k]-p[k]),v=xyz.map(k=>points[c][k]-p[k]);
  const x=u[1]*v[2]-u[2]*v[1],y=u[2]*v[0]-u[0]*v[2],z=u[0]*v[1]-u[1]*v[0];
  const length=Math.hypot(x,y,z);
  check(length>0,'degenerate collision face');
  const distance=q=>(x*(q[0]-p[0])+y*(q[1]-p[1])+z*(q[2]-p[2]))/length;
  check(points.every(q=>distance(q)<=tolerance)&&points.some(q=>distance(q)<-tolerance),
    'inward or non-convex collision face');
  return distance;
}
function verifySkins(name,outer,inner,faces,margin,tolerance){
  const m=outer.length/2,thickness=name==='windscreen'?.006:.005;
  const minus=(a,b)=>a.map((x,k)=>x-b[k]);
  const delta=minus(outer[0],outer[m]);
  check(Math.abs(Math.hypot(...delta)-thickness)<=tolerance&&Math.abs(margin-.00125)<1e-7,'wrong glass thickness');
  for(let i=0;i<m;i++){
    const gap=minus(outer[i],outer[m+i]);
    check(near(gap,delta,tolerance*2)&&near(minus(outer[i],inner[i]),delta.map(x=>x*margin/thickness),tolerance*2)&&
      near(minus(inner[m+i],outer[m+i]),delta.map(x=>x*margin/thickness),tolerance*2),'wrong glass inset');
  }
  for(const [i,ids] of faces.entries()){
    if(i%2){
      const [a,b,c]=faces[i-1];
      check(ids[0]===m+a&&ids[1]===m+c&&ids[2]===m+b,'wrong paired glass topology');
    }else check(ids.every(v=>v<m),'wrong glass skin vertex');
    for(const points of [outer,inner]){
      const p=points[ids[0]],a=minus(points[ids[1]],p),b=minus(points[ids[2]],p);
      const area=xyz.reduce((sum,k)=>sum+delta[k]*(a[(k+1)%3]*b[(k+2)%3]-a[(k+2)%3]*b[(k+1)%3]),0);
      check((i%2?-area:area)>0,'degenerate or reversed glass face');
    }
  }
}
function verifyMesh(r,h,ext,{base,primary,pane,panel,legacyChassis,legacySphere}){
  const {w,u,ref,d,vec}=r,n=u(h+208),nf=u(h+212);
  check.equal(w(h+16),0x4304);
  check(pane?n>=6&&n<=64&&!(n%2):primary?n>=12&&n<=256:panel?n>=8&&n<=64:n===8,'wrong collision vertex count');
  if(pane)check(nf>=2&&nf<=2*n-4&&!(nf%2),'wrong glass face count');
  else check.equal(nf,2*n-4,'wrong collision face count');
  check.equal(u(h+132),n,'collision support vertex count mismatch');
  check.equal(u(h+216),pane?0x10000:0x10100);
  const material=ref(h+240,32),bindings=ref(h+264,48),materials=ref(h+280,nf);
  // The primary role was checked against the slot, key and vertex count.
  // Check every other mesh independently, including slot 0 on thin bodies.
  check.equal(u(h+288),1);
  check.equal(u(material),pane?glass.role(pane).material:primary||legacyChassis?0x58bc:0x3056,'wrong collision material');
  check.equal(u(h+248),0);check.equal(u(h+256),base?4:0,'wrong collision flags for LOD');
  check.equal(u(h+272),base?0x20000:0,'wrong collision bindings for LOD');
  check(u(bindings+16)===n&&u(bindings+20)===n,'wrong collision binding count');
  const indices=ref(bindings+24,2*n,2),polys=ref(h+136,16*nf);
  const scale=vec(h+144),center=vec(h+160),margin=vec(h+44,1)[0];
  check(near(vec(h+48),ext.map(v=>-v))&&near(center,[0,0,0])&&near(vec(h+64),[0,0,0]),
    'wrong collision bounds');
  check(xyz.every(k=>ext[k]>0&&scale[k]===Math.fround(ext[k]/32767)),'wrong collision scale');
  check(margin>0&&margin<=(primary ? .04 : .02)&&vec(h+172,1)[0]===margin/2,'wrong collision margin');
  function decode(field){
    const ptr=ref(h+field,6*n);
    return seq(n,i=>xyz.map(k=>center[k]+scale[k]*d.getInt16(ptr+6*i+2*k,true)));
  }
  const outer=decode(176),inner=decode(120);
  const radius=legacySphere===true?Math.hypot(...ext):Math.max(...outer.map(p=>Math.hypot(...p)))+.04;
  check.equal(vec(h+20,1)[0],Math.fround(radius),'wrong collision sphere radius');
  const tolerance=(panel?3:2)*Math.max(...scale);
  if(primary)for(const k of xyz){
    const values=outer.map(p=>p[k]);
    check(Math.abs(Math.min(...values)+ext[k])<=scale[k]&&Math.abs(Math.max(...values)-ext[k])<=scale[k],
      'primary collision bounds mismatch');
  }
  const widths=primary||pane||panel?null:verifyDetail(outer,inner,ext),planes=[];
  verifySupport(r,h,inner,widths);
  const edges=new Set(),faces=[],rims=[];
  for(let k=0;k<nf;k++){
    const face=polys+16*k;
    check.equal(d.getUint8(materials+k),0,'invalid collision material index');
    const ids=xyz.map(e=>w(face+4+2*e));
    faces.push(ids);
    for(let e=0;e<3;e++){
      const x=ids[e],y=ids[(e+1)%3],next=w(face+10+2*e);
      check(x<n&&y<n&&x!==y,'invalid collision edge');
      check(!edges.has(x*n+y),'duplicate collision edge');edges.add(x*n+y);
      if(pane){
        check.equal(d.getUint8(face+e),next===65535?255:0,'wrong glass edge flags');
        if(next===65535){rims.push([x,y]);continue}
      }
      check(next<nf&&next!==k,'invalid collision edge');
      const adj=polys+16*next;
      check(xyz.some(t=>w(adj+4+2*t)===y&&w(adj+4+2*((t+1)%3))===x&&w(adj+10+2*t)===k),'non-manifold collision mesh');
    }
    if(pane)continue;
    const distance=plane(outer,ids,tolerance);
    plane(inner,ids,tolerance);
    if(panel){
      check(inner.every(q=>distance(q)<-.44*margin),'panel inset collapsed');
      planes.push(distance);
    }
    if(primary){
      // Offset is normal to the face, including on a sloped upper deck.
      check(inner.every(p=>distance(p)<0)&&ids.every(i=>Math.abs(distance(inner[i])+margin)<=tolerance),
        'wrong primary collision inset');
    }
  }
  for(let i=0;i<n;i++){
    const face=w(indices+2*i);
    check(face<nf&&xyz.some(k=>w(polys+16*face+4+2*k)===i),'wrong collision vertex binding');
  }
  if(pane){
    check(rims.length>=6&&rims.every(([x,y])=>!edges.has(y*n+x)),'wrong glass rim links');
    verifySkins(pane,outer,inner,faces,margin,tolerance);
  }
  return {widths,outer,inner,margin,faces,planes,tolerance};
}
function verifyDoorMounts(r,rig,owners,parts,damage,grid){
  const {ref,w,u}=r;
  const hasSource=parts.length>0;
  const bound=new Set(parts.map(p=>p.bone));
  let pairs=0;
  for(const door of rig.bones){
    if(!/^door_[dp]side_f$/.test(door.name))continue;
    const mount=rig.bones[door.parent];
    if(mount?.parent!==0||mount.name!==door.name.replace('door_','door_droop_')||
      !near(row(door.world,3),row(mount.world,3),.000001))continue;
    const panel=owners.get(door.index),support=owners.get(mount.index);
    if(hasSource)check(!!panel===bound.has(door.index),'door panel physical ownership');
    if(support&&!support.box){
      if(hasSource)check(bound.has(mount.index),'front door support is not an authored mesh');
      continue;
    }
    check(!!panel===!!support,'front door mount missing or orphaned');
    if(!panel)continue;
    check(support.parent===0&&panel.parent===support.index&&support.count===1,'front door physical parent mismatch');
    if(!damage)continue;
    H.verifyDoorLinks(r,[{joint:door,parent:mount}]);
    const full=ref(damage+32,48*rig.count),short=ref(ref(232,208)+32,8*rig.count);
    const zones=ref(damage+48,22*grid.list.length,2);
    let primary=0,linked=0;
    for(const joint of [mount,door]){
      const a=full+48*joint.index,b=short+8*joint.index;
      const g=grid.list[w(a+6)],twin=grid.list[w(b)];
      check(g&&twin&&g.owner===joint.index&&twin.owner===joint.index&&g.parent===primary&&twin.parent===linked,
        'wrong front door damage hierarchy');
      check(g.id<u(damage+12)&&twin.id>=u(damage+12)&&w(a+4)===linked&&w(b+2)===twin.cell&&w(b+4)===g.id,
        'wrong front door damage binding');
      const z=zones+22*g.id,m=zones+22*twin.id;
      check(w(z+20)===twin.id&&w(m+20)===g.id&&w(z)===(joint===mount?40:8)&&w(m)===(joint===mount?49:17)&&
        w(a)===(joint===mount?1031:1027),'front door grid pairing mismatch');
      primary=g.id;linked=twin.id;pairs++;
    }
  }
  return pairs;
}
function verifyAttachment(r,profile,part,damage,grid,count,bone,parentBone){
  const {ref,w,u}=r;
  const compact=ref(232,208),full=ref(damage+32,48*count),short=ref(compact+32,8*count);
  const a=full+48*bone,b=short+8*bone;
  const support=w(short+8*parentBone),parent=w(full+48*parentBone+6);
  check(w(a)===profile.anchor&&w(a+2)===parentBone&&w(a+4)===support&&
    support<grid.list.length&&grid.list[support].owner===parentBone,'wrong damage attachment anchor');
  if(profile.rigid){
    check(w(a+6)===65535&&w(b)===65535&&w(b+2)===65535&&w(b+4)===65535,
      'unexpected damage grid on rigid attachment');
    return;
  }
  const primary=grid.list[w(a+6)],active=grid.list[w(b)];
  check(primary&&primary.owner===bone&&primary.parent===parent&&primary.id<u(damage+12)&&
    w(b+4)===primary.id&&active&&active.owner===bone&&active.parent===support&&w(b+2)===active.cell,
    'wrong damage attachment hierarchy');
  const pairing=!!profile.linked;
  check(pairing?active.id>=u(damage+12):active===primary,'damage attachment pair mismatch');
  part.primary=primary.id;
  if(pairing)part.linked=active.id;
  const zones=ref(damage+48,22*grid.list.length,2),mini=ref(compact+48,8*grid.list.length,2);
  const nodes=profile.dims.reduce((n,k)=>n*(k+1),1),cells=profile.dims.reduce((n,k)=>n*k,1);
  for(const g of pairing?[primary,active]:[primary]){
    const z=zones+22*g.id,solver=w(z+16),twin=!pairing?65535:g===primary?active.id:primary.id;
    const enabled=profile.solver&&g===active;
    const flags=(g===primary?profile.primary:profile.linked)|(enabled?4:0);
    check(w(z)===flags&&w(z+2)===profile.kind&&w(z+4)===nodes&&w(z+8)===cells&&
      w(z+18)===65535&&w(z+20)===twin&&w(mini+8*g.id)===(pairing&&g===primary?1:0),
      'wrong damage attachment grid');
    if(enabled){
      check(solver>0&&solver<w(damage+248),'missing damage attachment solver');
      part.solver=solver;
    }else check.equal(solver,65535,'unexpected damage attachment solver');
  }
}
function verifyPhysics(cpu,{bones,parts,glassBones,massKg=1500,sourceVersion,legacySphere=false,legacyChassisMaterial=false,
  legacyPanelBoxes=false},level='base'){
  check(['base','mid','hi'].includes(level));
  const panes=glass.selection(bones,glassBones),glassSlots=[];
  const buffer=asResource(cpu),rig=C.readRig(buffer),r=H.reader(buffer,rig.count);
  const {ref,u,w,d,vec,mat}=r;
  check.equal(rig.count,bones.length);
  for(const [i,b] of rig.bones.entries()){
    check.equal(b.name,bones[i].name);check.equal(b.parent,bones[i].parent);
    check(near(row(b.world,3),bones[i].position),'wrong bind pose '+b.name);
  }
  const phys=ref(16,208),comp=ref(phys+32,176),tree=ref(comp+160,96);
  const n=w(52),count=w(54),body=ref(32,8+112*n)+8,links=ref(40,80*count);
  const shapes=ref(comp+112,count*8),xf=ref(comp+120,count*64);
  const map=ref(comp+144,16),size=u(map),lookup=ref(map+8,size*144);
  check(size>0&&!(size&(size-1))&&u(map+4)===count);
  check.equal(u(tree+88),2*count-1);check.equal(w(comp+152),count);
  check(Math.abs(vec(phys+76,1)[0]/massKg-1)<1e-6);
  const base=level==='base';
  const damage=base?ref(160,336):null,grid=base?H.damageHierarchy(r):null,damageParts=[];
  const drawTag=w(ref(24,272)+258);
  // Old bundles used a zero triplet. Retain read-only registration for
  // those models, but never accept unlinked output during assembly.
  const legacy=!parts.length&&/^0\.(?:(?:11|12|13|14|15)\.\d+|16\.[01])$/.test(sourceVersion);
  check(drawTag||legacy,'missing deformation drawable tag');
  let tail;
  if(base){
    const compact=ref(232,208),groups=w(damage+56);
    check.equal(w(damage+200),count,'wrong damage slot count');
    check(damage+336<=compact||compact+208<=damage,'overlapping damage and compact headers');
    for(let off=64;off<208;off+=4)check.equal(u(compact+off),0,'overlapping compact damage tail');
    check.equal(w(damage+20),w(compact+4),'damage pair mismatch');
    check.equal(drawTag,w(compact+6),'damage drawable mismatch');
    check(drawTag?w(damage+20)&&w(damage+22):!u(damage+20),'incomplete deformation tags');
    check.equal(w(damage+304),groups,'damage extension count');
    check.equal(w(damage+306),groups,'damage extension capacity');
    const aux=ref(damage+296,120*groups);
    check(aux>=damage+336&&aux>=compact+208,'overlapping damage extension');
    tail=verifyTail(buffer,{massKg});
    H.verifyDamagePoints(r);
    for(const g of grid.list)grid.verify(g);
    C._drawable.cage(buffer,rig);
  }else check(!u(160)&&!u(232));
  const slotsByOwner=new Map(),owners=new Map(),allSlots=new Set(),contacts=new Set(),discs=new Map();
  let maxError=0,totalMass=0,tires=0,taperedHulls=0,sample=0,primaryHull=null;
  const error=(a,b)=>{
    const v=Math.hypot(...a.map((x,k)=>x-b[k]));
    check(v<.00012,'contact or anchor error '+v);maxError=Math.max(maxError,v);
  };
  if(base)for(const b of rig.bones){
    const ptr=ref(damage+32,48*rig.count)+48*b.index;
    if(w(ptr)&1)error(grid.resolve(grid.list[w(ptr+4)],ptr+8),row(b.world,3));
  }
  for(let i=0;i<n;i++){
    const p=body+112*i,j=w(p+8),joint=rig.bones[j];
    check(joint&&!slotsByOwner.has(j),'duplicate physical owner');
    const list=[];slotsByOwner.set(j,list);
    const first=w(p+18),last=w(p+20);
    // The existing hinge reader treats the parent as a ushort, including
    // the root's -1 sentinel. All non-root indices compare directly.
    const node=j?joint:{...joint,parent:65535};
    check.equal(H.physical(r,{joint:node},level,false),last-first);
    const parent=w(p+14);
    const ownerInfo={parent,index:i,count:last-first};
    owners.set(j,ownerInfo);
    if(i){
      check(parent<i);
      const at=body+112*parent;
      check(w(at+12)<=i&&i<w(at+12)+w(at+16));
    }else{
      check.equal(parent,65535);
      check(j===0&&joint.name==='chassis'&&!first&&last>0,'missing chassis slots');
    }
    let profile;
    if(bones[j].damageRole!=null){
      const parentBone=w(body+112*parent+8);
      check(parent<i&&parentBone===joint.parent&&first<last&&w(p+96)===i&&
        u(p)===u(r.bones+80*j+28),'invalid independent part binding');
      const parentName=rig.bones[parentBone].name;
      profile=attachment({...bones[j],ownerParent:{name:parentName,bone:parentBone}});
      const part={name:joint.name,role:bones[j].damageRole,parent:parentName,owner:i,
        firstSlot:first,slots:last-first,primary:null,linked:null,solver:null};
      if(base)verifyAttachment(r,profile,part,damage,grid,rig.count,j,parentBone);
      damageParts.push(part);
    }
    for(let slot=first;slot<last;slot++){
      check(slot<count&&!allSlots.has(slot),'slot owner mismatch');allSlots.add(slot);
      const h=ref(shapes+slot*8,112),at=xf+64*slot,a=links+80*slot;
      const key=u(h+24),group=lookup+144*((key>>>7)&(size-1));
      // Sheets and disconnected props may have only detail boxes.
      const primary=slot===0&&u(h+208)>8;
      check((key===0xaba78e68)===primary&&(!primary||(last>=2&&legacySphere!==true))&&(i||w(h+16)===0x4304),
        'wrong primary chassis role');
      check(seq(16,t=>t).some(t=>d.getUint8(group+t)===(key&127)&&u(group+16+8*t)===key&&u(group+20+8*t)===slot));
      check.equal(w(h+18),slot);
      const q=vec(a,4),local=vec(a+16);
      check(near(mul(transform(q,local),joint.world),mat(at),.00004),'local collision link drift');
      C.steering.hierarchy(r,comp,count,slot,h,at);
      totalMass+=vec(a+44,1)[0];
      const ext=vec(h+32),pos=vec(at+48);
      const decoded={ext,pos,wheel:w(h+16)===0x108};
      // Detail hulls must still cover the source without relying on the
      // primary hull's larger AABB to fill any gaps.
      if(!primary)list.push(decoded);
      const ix=base?w(ref(damage+192,count*2,2)+slot*2):65535;
      if(profile){
        check(w(h+16)===0x4304&&(slot!==first||key===profile.key)&&w(a+72)===i&&w(a+74)===slot,
          'wrong damage attachment shape');
        if(base)check((ix===65535)===!!profile.rigid,'wrong damage attachment contact');
      }
      const pane=panes.has(j)?joint.name:null;
      if(pane){
        check(last===first+1&&key===glass.role(pane).key&&w(h+16)===0x4304,'wrong glass collision identity');
        const flags=ref(comp+136,16*count)+16*slot;
        for(const [k,value] of [0x3e,0,0x07f33e40,0x20].entries())
          check(u(flags+k*4)===value&&u(a+56+k*4)===value,'wrong glass collision mask');
        const parentBone=w(body+112*parent+8);
        const rigid=pane.startsWith('window_')&&/^door_[dp]side_[fr]$/.test(rig.bones[parentBone].name);
        if(base){
          const anchor=ref(damage+32,48*rig.count)+48*j;
          const short=ref(ref(232,208)+32,8*rig.count)+8*j;
          check((ix===65535)===rigid&&w(anchor)===(rigid?514:1)&&w(anchor+6)===65535&&
            w(short+4)===65535&&w(short)===w(anchor+4),'wrong glass damage link');
        }
      }
      let mesh;
      if(w(h+16)===0x108){
        for(let o=112;o<128;o+=4)check.equal(u(h+o),0,'wheel tail overlap');
        const disc=bones[j].suspensionRole==='brakedisc',corner=bones[j].corner;
        check(last===first+1&&parent===0&&u(h+76)===(disc?0x3056:0x317b),'wrong cylinder owner or material');
        if(disc){
          check(joint.name==='brakedisc_'+corner&&!discs.has(corner)&&near(pos,row(joint.world,3))&&
            key===({lf:0x3699d827,rf:0x4b02664d,lr:0xf8050eb7,rr:0xf1b0e92d})[corner],'wrong brake binding');
          discs.set(corner,{ext,pos});
        }else{
          check(/^wheel_(?:lf|rf|lr|rr)$/.test(joint.name),'unexpected wheel cylinder');
          tires++;
        }
        if(bones[j].suspensionRole){
          const [x,y,z]=ext,t=y*y/4+x*x/3,v=2*x*Math.PI*y*y,m=vec(a+44,1)[0];
          const moments=[t,y*y/2,t];
          check(x>0&&y>0&&y===z&&vec(h+20,1)[0]===y&&vec(h+44,1)[0]===x&&
            near(vec(h+48),ext.map(x=>-x))&&near(vec(h+96,4),[...moments,v],1e-6)&&
            m>0&&near(vec(a+32),moments.map(x=>x*m),.00001),'wrong cylinder inertia or extent');
        }
        check.equal(ix,65535);continue;
      }
      if(w(h+16)===0x103){
        check(/^door_droop_[dp]side_f$/.test(joint.name)&&last===first+1&&
          key===(joint.name==='door_droop_dside_f'?0x2f1660d5:0x419bb6d8),'wrong front door mount role');
        ownerInfo.box=true;
        const flags=ref(comp+136,16*count)+16*slot;
        for(const [k,value] of [0x3e,0,0x07f33e40,0x20].entries())
          check(u(flags+k*4)===value&&u(a+56+k*4)===value,'wrong front door mount mask');
        check(near(pos,row(joint.world,3))&&near(local,[0,0,0])&&near(ext,[.03,.03,.03])&&
          near(vec(h+48),[-.03,-.03,-.03])&&u(h+76)===0x317b&&
          Math.abs(vec(h+44,1)[0]-.0075)<1e-7&&Math.abs(vec(h+20,1)[0]-Math.sqrt(.0027))<1e-7,
          'wrong front door mount box');
        check(near(vec(h+96,4),[.0006,.0006,.0006,.000216],1e-9)&&
          near(vec(a+32,4),[.00003888,.00003888,.00003888,.0648],1e-7),'wrong front door mount mass');
        if(base)check(ix!==65535,'missing front door mount contact');
      }else{
        if(base&&!i)check(ix!==65535,'missing chassis contact');
        if(base&&/^door_[dp]side_f$/.test(joint.name))check(ix!==65535,'missing front door panel contact');
        const legacyChassis=i===0&&(legacyChassisMaterial===true||legacySphere===true);
        const panel=!!profile&&!legacyPanelBoxes;
        mesh=verifyMesh(r,h,ext,{base,primary,pane,panel,legacyChassis,legacySphere});
        if(panel){
          check(last===first+1,'multiple bounds on a detachable panel');
          const {centroid,inertia,volume}=moments(mesh),mass=vec(a+44,1)[0];
          check(volume>0&&mass>0&&inertia.every(x=>x>0)&&near(vec(h+80),centroid,1e-6)&&
            near(vec(h+96,4),[...inertia,volume],1e-6)&&near(vec(a+32),inertia.map(x=>x*mass),.00002),
            'detached panel mass properties mismatch');
          decoded.planes=mesh.planes;decoded.tolerance=mesh.tolerance;
          damageParts.at(-1).hull={vertices:mesh.outer.length,volumeM3:volume,massKg:mass};
        }
        if(pane){
          decoded.glass=true;
          glassSlots.push(glass.receipt(j,pane,slot,i,pos,mesh.outer,mesh.inner,mesh.faces));
        }
        if(primary)primaryHull={slot,vertices:mesh.outer.length,lengthMm:Math.round(2*ext[1]*1000),
          marginMm:Math.round(1000*mesh.margin)};
        decoded.widths=mesh.widths;
        if(decoded.widths?.some(v=>v.some(x=>x!==v[0])))taperedHulls++;
      }
      if(ix===65535)continue;
      check(!contacts.has(ix));contacts.add(ix);
      check(ix<w(damage+152));
      const header=ref(damage+144,48*w(damage+152))+ix*48;
      check.equal(w(header+12),slot);
      const owner=w(header+14)&1023,num=w(damage+136);
      check(owner<num);
      const part=ref(damage+128,12*num,2)+12*owner;
      check(w(part)===3&&w(part+2)===i&&w(part+4)===j&&w(part+8)===last-first&&
        ix===w(part+10)+slot-first,'damage contact owner mismatch');
      check(near(vec(header),local)&&near(vec(header+16,4),q),'contact pose mismatch');
      check(w(part+6)===w(ref(ref(232,208)+32,8*rig.count)+8*j),'wrong damage contact grid');
      if(ownerInfo.box){
        check(w(header+14)===owner&&near(vec(header+32),ext)&&u(header+44)===6,'wrong front door mount contact');
        continue;
      }
      check(w(header+14)===(1024|owner)&&u(header+44)===14,'wrong mesh contact type');
      check.equal(w(header+32),mesh.outer.length,'wrong damage contact vertex count');
      check.equal(w(header+34),sample,'wrong damage contact sample offset');
      for(const [points,stream] of [[mesh.outer,160],[mesh.inner,176]]){
        const length=w(damage+stream+8),samples=ref(damage+stream,length*8,2);
        check(sample+points.length<=length,'truncated damage contact stream');
        for(const [t,point] of points.entries()){
          const rec=samples+8*(sample+t),cell=w(rec),g=grid.list.find(g=>cell>=g.cell&&cell<g.limit);
          // A hinged panel's paired rest grids have identical coordinates.
          // The primary grid reconstructs the same point but cannot drive
          // the contact; samples must follow the compact (active) grid.
          check(g&&g.id===w(part+6)&&(pane||g.owner===j),'foreign contact group');
          error(grid.resolve(g,rec),apply(point,mat(at)));
        }
      }
      sample+=mesh.outer.length;
    }
  }
  check.equal(allSlots.size,count);check(Math.abs(totalMass/massKg-1)<1e-6);
  check.equal(glassSlots.length,panes.size,'missing glass collision slot');
  const wheels=C.wheelEnvelope.read(buffer,rig);
  check.equal(tires,4);check(wheels,'wheel envelope readback failed');
  if(bones.some(b=>b.suspensionRole)){
    check.equal(discs.size,4,'missing brake cylinder');
    for(const [key,{pos,ext}] of discs){
      const wheel=wheels[key];
      check(near(pos.slice(1),wheel.center.slice(1),.001)&&ext[1]<wheel.radius&&
        ext[0]+Math.abs(pos[0]-wheel.center[0])<=wheel.halfWidth+.001,'brake outside wheel');
    }
  }
  if(base){
    check.equal(contacts.size,w(damage+152));
    check(w(damage+168)===sample&&w(damage+184)===sample,'wrong damage contact stream length');
  }
  check.equal(damageParts.length,bones.filter(b=>b.damageRole!=null).length,'missing damage attachment');
  if(base){
    const solvers=damageParts.filter(p=>p.solver!=null);
    check.equal(solvers.length,tail.panels?.length??0,'unassigned damage attachment solver');
    for(const p of solvers){
      const entry=tail.panels[p.solver-1];
      check(entry.role===p.role&&entry.bone===w(body+112*p.owner+8),'foreign damage attachment solver');
    }
  }
  const paired=verifyDoorMounts(r,rig,owners,parts,damage,grid)+damageParts.filter(p=>p.linked!=null).length;
  if(base)check(u(damage+16)===paired&&u(damage+12)+paired===grid.list.length,'wrong damage grid pair count');
  // Geometry coverage is checked against the union of decoded boxes. A wheel
  // AABB does not imply that every vertex lies inside its fitting cylinder.
  let covered=0;
  for(const p of parts){
    const v=p.positions,boxes=slotsByOwner.get(p.bone);
    check(boxes?.length,'part missing collision owner');
    const used=new Uint8Array(v.length/3);
    for(const i of p.indices??p.ids)if(!used[i]){
      let ok=false;
      for(const b of boxes){
        const x=v[3*i]-b.pos[0],y=v[3*i+1]-b.pos[1],z=v[3*i+2]-b.pos[2];
        if(Math.abs(x)>b.ext[0]+.000002||Math.abs(y)>b.ext[1]+.000002||Math.abs(z)>b.ext[2]+.000002)continue;
        if(b.glass)ok=true; // Thin skins use separate topology and inset checks.
        else if(b.wheel)ok=Math.hypot(y,z)<=b.ext[1]+.000002;
        else if(b.planes)ok=b.planes.every(distance=>distance([x,y,z])<=b.tolerance);
        else{
          const u=(1+y/b.ext[1])/2,t=(1+z/b.ext[2])/2;
          const wall=([a,b,c])=>a+(b-a)*u+(c-a)*t;
          ok=x>=wall(b.widths[0])-.000002&&x<=wall(b.widths[1])+.000002;
        }
        if(ok)break;
      }
      check(ok,'mesh outside collision envelopes');
      used[i]=1;covered++;
    }
  }
  return {parts:n,slots:count,bvhNodes:u(tree+88),tires,brakeDiscs:discs.size,covered,taperedHulls,primaryHull,glassSlots,damageGroups:grid?.list.length??0,
    damageParts,damageSolver:tail??null,...(drawTag?{damageTag:drawTag}:{}),contacts:contacts.size,maxErrorMm:maxError*1000};
}
module.exports={verifyPhysics};
