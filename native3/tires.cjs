'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const {bounds}=require('./vehicle.cjs');
const fit=require('./wheel-fit.cjs');
const brakes=require('./wheel-brakes.cjs');
const openings=require('./wheel-openings.cjs');
const corners=['lf','rf','lr','rr'];
// A GLB primitive can hold tread, two sidewalls, a rim and brakes. Preserve
// the author's seams: welding equal positions here would join rim and bead.
function components({positions,indices:t}){
  const roots=Int32Array.from({length:positions.length/3},(_,i)=>i);
  function root(i){
    while(i!==roots[i]){roots[i]=roots[roots[i]];i=roots[i]}
    return i;
  }
  for(let i=0;i<t.length;i+=3){
    const a=root(t[i]);
    roots[root(t[i+1])]=a;roots[root(t[i+2])]=a;
  }
  const groups=new Map();
  for(let i=0;i<t.length;i+=3){
    const id=root(t[i]);
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(i/3);
  }
  return groups.values();
}
function sample({positions:v,indices:t},{center:[x,y,z],radius},faces){
  let lo=Infinity,hi=0,inboard=Infinity,outboard=-Infinity;
  const arc=new Set();
  function visit(k){
    const i=3*k,a=v[i+1]-y,b=v[i+2]-z,d=Math.hypot(a,b)/radius;
    const side=(v[i]-x)*Math.sign(x);
    inboard=Math.min(inboard,side);outboard=Math.max(outboard,side);
    lo=Math.min(lo,d);hi=Math.max(hi,d);
    if(d>.5)arc.add(Math.floor(24*(.5+Math.atan2(a,b)/(2*Math.PI)))%24);
  }
  if(faces)for(const j of faces){visit(t[j*3]);visit(t[j*3+1]);visit(t[j*3+2])}
  else for(const k of t)visit(k);
  return {lo,hi,arc,inboard,outboard};
}
function separate(parts,wheel,changes){
  const tread=new Set(),rim=new Set(),removed=[];
  let bead=Infinity,rimMax=0,removedTriangles=0,retainedTriangles=0;
  let inside=Infinity,outside=-Infinity;
  function rubber({lo,hi,arc,inboard,outboard}){
    if(hi>.93)for(const a of arc)tread.add(a);
    bead=Math.min(bead,lo);
    inside=Math.min(inside,inboard);outside=Math.max(outside,outboard);
  }
  for(const p of parts){
    const all=sample(p,wheel),count=p.indices.length/3,label=p.name+' '+p.material;
    let keep=p,n=0;
    const named=/t[iy]re|tread|sidewall|轮胎|胎面|胎壁/i.test(label);
    const metal=/rim|spoke|rotor|caliper|brake|轮毂|轮辋|卡钳|刹车/i.test(label);
    if(named&&!metal&&all.lo>.48&&all.hi>.78){
      rubber(all);n=count;keep=null;
    }else if(all.hi>.84&&(!metal||all.hi>.95&&all.lo<.5)){
      // Continuous sidewalls span almost a whole circle. Split tread
      // strips may span only a few sectors, but must reach the outside.
      const labels=new Uint8Array(count);
      for(const faces of components(p)){
        const band=sample(p,wheel,faces);
        if(band.lo<=.5||!(band.hi>.93||band.hi>.84&&band.arc.size>=18))continue;
        rubber(band);n+=faces.length;
        for(const i of faces)labels[i]=1;
      }
      if(n===count)keep=null;
      else if(n){
        keep=V.model.partitionFaces(p,labels,2)[0];
        keep.bounds=bounds([keep]);
      }
    }
    if(n){changes.set(p,keep);removed.push({id:p.id,triangles:n})}
    if(keep){
      const kept=n?sample(keep,wheel):all;
      rimMax=Math.max(rimMax,kept.hi);
      for(const a of kept.arc)rim.add(a);
    }
    removedTriangles+=n;retainedTriangles+=count-n;
  }
  // Never leave a partial tyre or rely on a brake disc alone as the rim.
  if(tread.size<18||rim.size<18||bead<.5||bead>.9||rimMax<bead-.045||rimMax>.92)return null;
  return {rimRadius:bead*wheel.radius,outerRadius:wheel.radius,sidewallWidth:outside-inside,removedTriangles,retainedTriangles,removed};
}
function prepare(m,spec){
  const requested=spec.tires??'native';
  assert(['native','source'].includes(requested),'未知的轮胎来源');
  assert(spec.protectSpokes===undefined||typeof spec.protectSpokes==='boolean','invalid spoke protection');
  const originals=m.parts,mounts=brakes.bind(m,corners,sample);
  const complete={requested,mode:'source',...(Object.keys(mounts).length?{brakes:mounts}:{})};
  if(requested==='source')return complete;
  const changes=new Map(),result={},failed=[];
  const options=fit.axles(m,components,sample),resolved={};
  for(const key of corners){
    const option=options?.[key],wheel=option?.wheel??m.wheels[key];
    const parts=option?[option.part]:m.parts.filter(p=>p.link==='wheel_'+key);
    if(!option&&parts.length===1&&fit.alternatives(parts[0],wheel,components,sample)){
      failed.push(key);continue;
    }
    const info=separate(parts,wheel,changes);
    if(!info){failed.push(key);continue}
    if(option){
      const rim=changes.get(option.part);
      assert(rim?.indices.length,'missing selected rim');
      changes.set(option.original,rim);
      info.rimRadius=wheel.rimRadius;
      resolved[key]=option;
    }else{
      const metal=parts.map(p=>changes.has(p)?changes.get(p):p).filter(Boolean);
      resolved[key]=fit.single(metal,wheel,info);
      if(!resolved[key]){failed.push(key);continue}
    }
    info.fit=resolved[key].fit;
    brakes.record(info,mounts[key]);
    result[key]=info;
  }
  if(failed.length){
    m.warnings.push('无法可靠分离 '+failed.join('、')+' 的轮胎与轮毂，四轮均保留 GLB 原件。可拆分轮胎后重新生成。');
    return {...complete,failed};
  }
  if(spec.protectSpokes){
    // Inspect the original assembly including the GLB tyre. A hole left
    // solely by the separation step is not an opening in the source wheel.
    const variants=options&&new Map(Object.values(options).map(o=>[o.original,o.part]));
    const selected=variants?m.parts.map(p=>variants.get(p)??p):m.parts;
    const views=Object.fromEntries(corners.map(k=>[k,openings.inspect(selected,resolved[k].wheel,k)]));
    if(corners.some(k=>openings.atRisk(views[k]))){
      // Do not commit the swaps or the narrower proxy. In a double assembly
      // keep only the correct complete axle variant, never both tread sets.
      if(options){
        m.parts=selected;
        m.physicalParts=selected;
        for(const k of corners){
          const {wheel,fit}=options[k];
          m.wheels[k]={...m.wheels[k],radius:wheel.radius,width:fit.sidewallWidth};
        }
      }
      const protection=Object.fromEntries(corners.map(k=>[k,{...views[k],rimRadius:result[k].rimRadius,
        selected:result[k].fit.selected}]));
      return {...complete,protection};
    }
  }
  // Commit all four at once. Physics sees one undrawn cylinder per wheel,
  // never extra calipers, discarded rubber or a protruding decorative cap.
  const bodies=new Map(corners.map(k=>['wheel_'+k,resolved[k].collider]));
  m.physicalParts=[];
  for(const p of originals){
    if(!bodies.has(p.link))m.physicalParts.push(p);
    else if(bodies.get(p.link)){
      m.physicalParts.push(bodies.get(p.link));bodies.set(p.link,null);
    }
  }
  for(const key of corners)m.wheels[key]=resolved[key].wheel;
  m.parts=m.parts.map(p=>changes.has(p)?changes.get(p):p).filter(Boolean);
  return {requested,mode:'native',corners:result};
}
// Anchor the simplification grid at the outside of the tyre. A rim face
// must never collapse into the barrel behind it, even on the far LOD.
function reductionParts(parts,wheels,tires){
  // Only consider a closed, outer tyre band. Spokes, brake hardware
  // and mixed rim/tread primitives still use the ordinary spatial grid.
  if(tires?.mode==='source')return parts.map(p=>{
    if(!/^wheel_[lr][fr]$/.test(p.link)||p.indices.length<72)return p;
    const wheel=wheels[p.link.slice(6)],b=sample(p,wheel);
    return b.arc.size===24&&b.hi>.97&&b.lo>.5&&b.inboard<0&&b.outboard>0?
      {...p,tyreProfile:wheel}:p;
  });
  if(tires?.mode!=='native')return parts;
  return parts.map(p=>{
    if(!/^wheel_(lf|rf|lr|rr)$/.test(p.link))return p;
    const {center:[x,y,z],width}=wheels[p.link.slice(6)],side=Math.sign(x),face=x+side*width/2;
    for(const i of p.indices)if((p.positions[3*i]-face)*side>0)
      return {...p,rimPlane:{face,side,y,z}};
    return p;
  });
}
function scales(wheels,tires){
  if(tires)assert(['native','source'].includes(tires.mode)&&['native','source'].includes(tires.requested));
  function scale(key){
    const r=wheels[key].radius;
    if(tires?.mode!=='native')return r;
    const data=tires.corners[key];
    if(data.fit||wheels[key].rimRadius!==undefined||data.sidewallWidth!==undefined){
      assert(data.fit,'missing rim fit');
      const {rimWidth,rimRadius,width}=wheels[key];
      assert.equal(rimRadius,data.rimRadius,'native tyre dimensions: rim radius mismatch');
      assert.equal(data.fit.width,width,'tyre width mismatch');
      assert(rimWidth>0&&rimWidth<=width&&width<2*data.fit.face,'tyre covers rim face');
      const single=data.fit.selected==='single';
      if(single)assert(rimWidth===width&&width<=data.fit.sourceWidth&&data.fit.sourceWidth<=data.sidewallWidth&&
        data.fit.face-width/2>=.025*r-1e-7,'invalid fitted tyre width');
      assert((single?data.fit.excludedTriangles===0:data.fit.excludedTriangles>0)&&data.fit.sourceTriangles===
        data.fit.excludedTriangles+data.retainedTriangles+data.removedTriangles+brakes.count(data,key),'wheel choice mismatch');
    }
    assert(tires.requested==='native'&&data.outerRadius===r&&data.rimRadius>=.5*r&&data.rimRadius<=.9*r,
      'invalid native tyre dimensions');
    assert(Number.isSafeInteger(data.retainedTriangles)&&data.retainedTriangles>0&&
      data.removedTriangles>0&&data.removed.reduce((n,p)=>n+p.triangles,0)===data.removedTriangles);
    return data.rimRadius;
  }
  return ['f','r'].map(k=>(scale('l'+k)+scale('r'+k))/2);
}
// Inspect the final draw and physics separately. A streamed tyre must not
// have a second GLB tread, and the collision cylinder must keep its size.
function checkDraws({buffer,gpu,levels},bones,wheels,tires,rightMount='game',level){
  if(tires?.mode==='source'&&tires.brakes)
    for(const draws of levels)brakes.verify(draws,gpu,bones,tires,level);
  if(tires?.mode==='source'&&tires.protection&&level==='hi'){
    const turns=require('./wheel-mount.cjs').previewTurns({bones,wheels,rightMount});
    const result={};
    for(const k of corners){
      const before=tires.protection[k],wheel=wheels[k];
      const projection=openings.view({...wheel,rimRadius:before.rimRadius},true);
      let outer=0;
      for(const draw of levels[0]){
        const {vb}=draw,name=bones[gpu.getUint16(vb.fields[8].offset,true)].name;
        const brake=name==='caliper_'+k||name==='brakedisc_'+k;
        if(!brake&&name!=='wheel_'+k)continue;
        const {positions:p}=V.native._preview.geometry(gpu,vb,turns),ids=V.native.fragment.indices(gpu,draw);
        projection.add(p,ids,brake);
        if(!brake)for(const i of ids)outer=Math.max(outer,Math.hypot(-p[3*i+2]-wheel.center[1],p[3*i+1]-wheel.center[2]));
      }
      const after=projection.measure();
      assert(outer>.92*wheel.radius,'protected tyre missing '+k);
      if(openings.atRisk(before)){
        assert(after.exposed+after.open>=(before.exposed+before.open)*.5,'spoke openings lost '+k);
        if(before.exposed>.05*before.samples)assert(after.exposed>=before.exposed*.5,'brakes covered '+k);
      }
      result[k]={...after,outer};
    }
    return [result];
  }
  if(tires?.mode!=='native')return;
  const turns=require('./wheel-mount.cjs').previewTurns({bones,wheels,rightMount});
  const clearance=[];
  const cylinders=V.compiler.wheelEnvelope.read(buffer);
  for(const key of corners){
    assert(cylinders?.[key]?.radius>=wheels[key].radius-.001,'轮胎碰撞半径过小');
    if(tires.corners[key].fit){
      const {width,radius,center}=wheels[key],c=cylinders[key];
      assert(Math.abs(2*c.halfWidth-width)<.0005&&Math.abs(c.radius-radius)<.0005&&
        c.center.every((x,i)=>Math.abs(x-center[i])<.0005),'tyre physics and assembly disagree');
    }
  }
  for(const draws of levels){
    brakes.verify(draws,gpu,bones,tires,level);
    const radii={lf:0,rf:0,lr:0,rr:0};
    const depths=Object.fromEntries(corners.map(k=>[k,fit.profile()]));
    for(const {vb} of draws){
      const name=bones[gpu.getUint16(vb.fields[8].offset,true)].name;
      if(!/^wheel_(lf|rf|lr|rr)$/.test(name))continue;
      const key=name.slice(6),[x,y,z]=wheels[key].center;
      const {positions:p}=V.native._preview.geometry(gpu,vb,turns);
      for(let i=0;i<p.length;i+=3){
        const dy=-p[i+2]-y,dz=p[i+1]-z;
        radii[key]=Math.max(radii[key],Math.hypot(dy,dz));
        fit.observe(depths[key],(p[i]-x)*Math.sign(x),dy,dz,tires.corners[key].rimRadius);
      }
    }
    for(const k of corners)assert(radii[k]>.4*wheels[k].radius&&radii[k]<=.92*wheels[k].radius+.001,
      '车轮 '+k+' 轮毂缺失或仍含原模型外胎');
    const row={};
    for(const k of corners){
      const half=wheels[k].width/2;
      const visible=a=>a.filter(d=>d>half+.0005).length;
      row[k]={lip:visible(depths[k].lip),spokes:visible(depths[k].spokes),sectors:depths[k].lip.length};
      if(level==='hi'&&tires.corners[k].fit?.selected==='single')
        assert(row[k].lip>=8,'insufficient exposed rim after reduction '+k);
    }
    clearance.push(row);
  }
  return clearance;
}
module.exports={prepare,scales,checkDraws,reductionParts};
