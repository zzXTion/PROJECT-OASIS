'use strict';
// node tests/check-door-rig.cjs input.glb [--require-liners] [--front +Z] [--cabin suv] [--right]
// stdout is JSON. All three serialized tiers are built and read back in RAM.
const assert=require('node:assert/strict');
const {parseArgs}=require('node:util');
const V=require('../native3/workshop.cjs'),M=V.model;
const A=require('../native3/assemble.cjs'),D=require('../native3/vehicle.cjs'),R=require('../native3/rig.cjs');
const {types}=require('../native3/effects.cjs');
const drawing=require('../native3/drawing.cjs'),{checkDoorExtras}=require('../native3/glass-panes.cjs');
const door=/^door_[dp]side_[fr]$/,mirror=/^mirror_[lr]$/,windowBone=/^window_[lr][fr]$/;
const report={errors:[],warnings:[],doors:{},glass:[],mirrors:[],tiers:{}};
const fail=s=>report.errors.push(s),warn=s=>report.warnings.push(s);
const round=n=>Math.round(n*1000)/1000;
function owner(bones,index){
  for(let i=index;i>0;i=bones[i].parent){
    const b=bones[i];
    if(door.test(b.name))return b.name;
    assert(b.parent>=0&&b.parent<i,'Invalid parent of '+b.name);
  }
  return null;
}
function corners(spec){
  const keys=spec.cabin==='coupe'?['lf','rf']:['lf','rf','lr','rr'];
  return Object.fromEntries(keys.map(k=>[M.groupLink('door_'+k,spec.rightHandDrive),k]));
}
// Observe the original triangles before labels are assigned. This also gives
// a measurement on the old whole-face implementation with no cut.liners.
function groupWithWitnesses(original,settings){
  const fn=M.sideLiners,witnesses=new Map();
  if(!fn)return {out:M.groupModel(original,settings),witnesses};
  M.sideLiners=function(ctx){
    const result=fn(ctx),{side,owned,divider,o}=ctx;
    for(const [item,pieces] of result||[]){
      const keys=pieces.map(p=>owned.get(p));
      if(item.b[0]*item.b[3]<=0||!['f','r'].every(k=>keys.includes('door_'+side+k)))continue;
      for(const f of item.faces){
        const d=[0,1,2].map(i=>{
          const [,y,z]=o.point(item.part,item.part.indices[3*f+i]);
          const delta=y-divider(z);
          return Math.abs(delta)<=1e-7?0:delta;
        });
        if(Math.min(...d)<0&&Math.max(...d)>0)witnesses.set(item.part.id+'/'+f,{side,d});
      }
    }
    return result;
  };
  try{return {out:M.groupModel(original,settings),witnesses};}
  finally{M.sideLiners=fn;}
}
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const vec=(v,i)=>[v[3*i],v[3*i+1],v[3*i+2]];
const partId=(id,label)=>label?id+'g'+label:id;
// Work in a source triangle's barycentric plane. A polygon's doubled
// area there is its fraction of the original 3-D surface area.
function clip(poly,dist){
  const out=[];
  for(let i=0;i<poly.length;i++){
    const p=poly[i],q=poly[(i+1)%poly.length],a=dist(p),b=dist(q);
    if(a>=0)out.push(p);
    if(a*b<0)out.push(p.map((x,k)=>x+(q[k]-x)*a/(a-b)));
  }
  return out;
}
function fraction(poly){
  return Math.abs(poly.reduce((s,[x,y],i)=>{
    const [u,v]=poly[(i+1)%poly.length];return s+x*v-y*u;
  },0));
}
function seamTriangle(source,f,convert,d,joints){
  const points=[0,1,2].map(i=>convert(vec(source.positions,source.indices[3*f+i])));
  const [a,b,c]=points,e=sub(b,a),h=sub(c,a),normal=cross(e,h),len=Math.hypot(...normal);
  assert(len>0&&d.every(Number.isFinite)&&Math.min(...d)<0&&Math.max(...d)>0,'invalid liner witness');
  const n=normal.map(x=>x/len),u=cross(h,n),v=cross(n,e);
  const dist=([x,y])=>d[0]*(1-x-y)+d[1]*x+d[2]*y;
  const front=fraction(clip([[0,0],[1,0],[0,1]],dist));
  const area=len*5e5; // square millimetres
  const min=a.map((x,k)=>Math.min(x,b[k],c[k])),max=a.map((x,k)=>Math.max(x,b[k],c[k]));
  return {source:source.id,face:f,joints,area,min,max,expected:[area*front,area*(1-front)],dist,
    project(p,eps){
      const r=sub(p,a);
      if(Math.abs(dot(n,r))<=eps)return [dot(u,r)/len,dot(v,r)/len];
    }};
}
function linerPlan(original,spec,witnesses,required){
  const parts=new Map(original.parts.map(p=>[p.id,p])),ids=new Set(),targets=new Set(),faces=[];
  const {convert}=D.coordinates(original.bounds,spec.front,spec.scale??1);
  const labels=new Map(spec.grouping.groups.flatMap(g=>g.ids.map(id=>[id,g.key])));
  let extra=0,declared=0;
  for(const cut of spec.grouping.cuts){
    const source=parts.get(cut.id);
    const rows=new Map();
    for(const [f,a,b,...d] of cut.liners||[]){
      assert(!rows.has(f)&&d.length===3&&Number.isInteger(f)&&f>=0&&f<cut.n);
      const names=[partId(cut.id,a),partId(cut.id,b)],keys=names.map(id=>labels.get(id));
      assert.match(keys[0],/^door_[lr]f$/);
      assert.equal(keys[1],keys[0].slice(0,-1)+'r');
      const positions=witnesses.get(cut.id+'/'+f);
      if(positions){
        assert.equal(positions.side,keys[0][5]);
        assert(positions.d.every((x,i)=>Math.abs(x-d[i])<1e-6),'incorrect seam offsets');
      }
      names.forEach(id=>targets.add(id));
      rows.set(f,{side:keys[0][5],d});
      extra+=d.includes(0)?1:2;declared++;
    }
    for(const [key,observation] of witnesses){
      if(!key.startsWith(cut.id+'/'))continue;
      const f=Number(key.slice(cut.id.length+1));
      if(!rows.has(f))rows.set(f,observation);
    }
    if(!rows.size)continue;
    for(let j=0;j<=cut.spans.length;j++)ids.add(partId(cut.id,j));
    for(const [f,{side,d}] of rows){
      const joints=['f','r'].map(end=>M.groupLink('door_'+side+end,spec.rightHandDrive));
      faces.push(seamTriangle(source,f,convert,d,joints));
    }
  }
  const expected=Object.keys(corners(spec));
  if(required||declared)for(const joint of expected)
    if(![...targets].some(id=>spec.bindings[id]===joint))fail('No split liner on '+joint);
  report.liners={declared,observed:witnesses.size,sourceMm2:round(faces.reduce((s,t)=>s+t.area,0)),
    expectedMm2:Object.fromEntries(expected.map(j=>[j,round(faces.reduce((s,t)=>s+(t.expected[t.joints.indexOf(j)]||0),0))]))};
  return {faces,ids,targets,extra,convert};
}
// Clip the *observed* triangles to the original footprint, including the
// chassis remainder. A triangle on the wrong door must not make up for a
// missing triangle on the correct one.
function measureLiners(plan,sections,link,transform,label,exact){
  const stats={staticMm2:0,wrongDoorMm2:0,movingMm2:{}};
  if(!plan.faces.length)return stats;
  const observed=plan.faces.map(()=>[0,0]);
  for(const p of sections){
    if(![p.id,p.originId,p.sourceId].some(id=>plan.ids.has(id)))continue;
    const joint=link(p),v=p.positions,t=p.indices;
    const verts=new Map();
    function point(i){
      if(!verts.has(i))verts.set(i,transform(vec(v,i)));
      return verts.get(i);
    }
    for(let j=0;j<t.length;j+=3){
      const a=point(t[j]),b=point(t[j+1]),c=point(t[j+2]);
      const eps=1e-5;
      for(let i=0;i<plan.faces.length;i++){
        const face=plan.faces[i];
        if(face.min.some((x,k)=>Math.max(a[k],b[k],c[k])<x-eps||Math.min(a[k],b[k],c[k])>face.max[k]+eps))continue;
        let poly=[a,b,c].map(q=>face.project(q,eps));
        if(poly.includes(undefined))continue;
        for(const edge of [q=>q[0],q=>q[1],q=>1-q[0]-q[1]])poly=clip(poly,edge);
        const area=face.area*fraction(poly);
        if(!area)continue;
        if(!joint){stats.staticMm2+=area;continue;}
        const front=face.area*fraction(clip(poly,face.dist));
        const k=face.joints.indexOf(joint);
        const matched=k===0?front:k===1?area-front:0;
        if(k>=0)observed[i][k]+=matched;
        stats.wrongDoorMm2+=Math.max(0,area-matched);
        stats.movingMm2[joint]=(stats.movingMm2[joint]||0)+matched;
      }
    }
  }
  const tol=Math.max(.01,report.liners.sourceMm2*1e-5);
  if(stats.staticMm2>tol||stats.wrongDoorMm2>tol)fail(label+' has static or misbound seam area');
  if(exact)for(const [i,face] of plan.faces.entries())for(const [k,area] of face.expected.entries())
    if(Math.abs(observed[i][k]-area)>Math.max(.01,face.area*1e-5))
      fail(label+' does not conserve area for '+face.source+'/'+face.face+' on '+face.joints[k]);
  for(const k in stats.movingMm2)stats.movingMm2[k]=round(stats.movingMm2[k]);
  stats.staticMm2=round(stats.staticMm2);stats.wrongDoorMm2=round(stats.wrongDoorMm2);
  return stats;
}
function linerSurfaceMm2(section){
  const {positions:v,indices:t}=section;
  let area=0;
  for(let j=0;j<t.length;j+=3){
    const a=vec(v,t[j]),b=vec(v,t[j+1]),c=vec(v,t[j+2]);
    area+=Math.hypot(...cross(sub(b,a),sub(c,a)))*5e5;
  }
  return round(area);
}
function inspectGroups(m,out,spec,preview,plan){
  const group=new Map(spec.grouping.groups.flatMap(g=>g.ids.map(id=>[id,g.key])));
  const byId=new Map(),sides=corners(spec);
  const source=p=>[p.id,p.originId,p.sourceId].find(id=>group.has(id));
  for(const p of m.parts){
    const id=source(p),joint=owner(m.bones,p.bone),key=group.get(id);
    if(id){
      if(!byId.has(id))byId.set(id,new Set());
      byId.get(id).add(joint);
    }
    if(p.role==='玻璃'&&(joint||key==='glass'||p.fixedGlass||p.pane)){
      const row={id:p.id,group:key,link:p.link,owner:joint,auxiliary:!!p.auxiliaryDoor,
        triangles:p.indices.length/3,span:[round(p.bounds[1]),round(p.bounds[4])]};
      report.glass.push(row);
      if(joint&&key==='glass'){
        // A candidate left in the separate glass group may still be promoted
        // by the pane selector. Check the entire span, not just its centre.
        const d=report.doors[joint];
        const over=d&&Math.max(d.span[0]-p.bounds[1],p.bounds[4]-d.span[1],0);
        row.overhangRatio=d?round(over/Math.max(d.span[1]-d.span[0],Number.EPSILON)):null;
        const msg=p.id+' from glass now follows '+joint+' via '+p.link;
        if(p.fixedGlass||p.auxiliaryDoor||row.overhangRatio>.1)fail(msg);
        else warn(msg);
      }
      if(windowBone.test(p.link)&&joint&&sides[joint]!==p.link.slice(-2))fail('Wrong side window '+p.link);
      if(p.auxiliaryDoor&&p.pane)fail('Auxiliary pane promoted to a mover: '+p.id);
    }
    if(key?.startsWith('door_')&&joint!==spec.bindings[id])fail(id+' assigned '+spec.bindings[id]+' but follows '+joint);
    if((key==='body'||key==='interior')&&joint&&!p.pane)warn(id+' reassigned from '+key+' to '+joint);
  }
  for(const [joint,k] of Object.entries(sides)){
    const ids=spec.grouping.groups.find(g=>g.key==='door_'+k)?.ids||[];
    const d=report.doors[joint];
    if(!ids.length||!d)fail('Missing door panel group '+k);
    for(const id of ids)if(!byId.has(id))fail('Missing grouped part '+id);
    const fit=Object.values(preview).find(p=>p.joint===joint);
    if(k.endsWith('f')&&!fit)fail('Missing front preview '+joint);
    if(!fit||!d)continue;
    const seen=new Set(fit.ids);
    const expected=new Set([...byId].filter(([,joints])=>joints.has(joint)).map(([id])=>id));
    for(const id of expected)if(!seen.has(id))fail('Preview omitted '+joint+' '+id);
    for(const id of seen)if(!expected.has(id)||byId.get(id).size!==1)fail('Ambiguous preview ownership '+joint+' '+id);
    d.preview={source:fit.source,parts:seen.size,degrees:round(fit.radians*180/Math.PI),swing:fit.swing};
  }
  for(const p of m.parts)if(mirror.test(p.link)){
    const joint=owner(m.bones,p.bone);
    if(joint&&sides[joint]!==p.link.slice(-1)+'f')fail('Wrong mirror parent '+p.link+' → '+joint);
    report.mirrors.push({id:p.id,link:p.link,role:p.role,owner:joint});
  }
  for(const g of spec.grouping.groups.filter(g=>mirror.test(g.key))){
    const rows=report.mirrors.filter(p=>p.link===g.key);
    if(!rows.length)warn('No independent mirror joint for '+g.key);
    else if(!rows[0].owner)warn(g.key+' is body-mounted');
    for(const id of g.ids)if(!byId.has(id))fail('Missing mirror part '+id);
  }
  report.triangles={input:m.inputTriangles,grouped:out.model.parts.reduce((n,p)=>n+p.triangles,0)};
  report.triangles.expectedIncrease=plan.extra;
  if(report.triangles.input+plan.extra!==report.triangles.grouped)fail('Unexpected grouped triangle count');
}

// Rotate an actual indexed vertex by the angle read from the serialized rig.
// Positive lateral motion means away from the centreline on either side.
function sample(row,d,side,q,i){
  const [a,b,c]=row.axis,[u,v,w]=row.pivot;
  const x=q[3*i]-u,y=-q[3*i+2]-v,z=q[3*i+1]-w;
  const t=row.limitsRad[0]||row.limitsRad[1],s=Math.sin(t),f=Math.cos(t)-1,k=-(x*a+y*b+z*c)*f;
  const dx=x*f+(b*z-c*y)*s+a*k,dy=y*f+(c*x-a*z)*s+b*k,dz=z*f+(a*y-b*x)*s+c*k;
  d.outwardMm=Math.max(d.outwardMm,Math.round(1000*dx*side));
  d.travelMm=Math.max(d.travelMm,Math.round(1000*Math.hypot(dx,dy,dz)));
}
function readTier({data,details,level},m,spec,plan,sections){
  const layout=V.native.fragment.layout(data.buffer),{gpu,levels}=layout;
  const {bones}=V.compiler.readRig(layout.buffer),sides=corners(spec);
  const info=report.tiers[level]={doors:{},windowParents:{},mirrorParents:{},layers:[]};
  // Clustering can shift an entire panel off its original plane at low LOD.
  // Report coplanar overlap separately from the actual post-reduction surface.
  info.liners={coplanarOverlap:measureLiners(plan,sections,p=>owner(bones,p.bone),p=>p,level,false)};
  const liners=m.parts.filter(p=>plan.targets.has(p.id));
  // Use the native auxiliary-part verifier on copies. It checks every used
  // reduced vertex against packed GPU positions and the correct bone per LOD.
  if(liners.length){
    const rows=checkDoorExtras(layout,bones,sections,liners.map(p=>({...p,auxiliaryDoor:true})));
    info.liners.layers=rows.map(layer=>layer.map(r=>{
      const p=sections.find(q=>q.id===r.id),motion=details.motion[r.door];
      const side=sides[r.door].startsWith('l')?-1:1;
      const d={id:r.id,joint:r.door,triangles:r.triangles,vertices:r.vertices,
        surfaceMm2:linerSurfaceMm2(p),travelMm:0,outwardMm:0};
      for(const i of new Set(p.indices)){
        const [x,y,z]=vec(p.positions,i);
        sample(motion,d,side,[x,z,-y],0);
      }
      if(!d.surfaceMm2||!d.travelMm||!d.outwardMm)fail(level+' no moving liner surface '+r.id);
      return d;
    }));
  }
  for(const b of bones){
    if(!windowBone.test(b.name)&&!mirror.test(b.name))continue;
    const j=owner(bones,b.index);
    if(j!==owner(m.bones,b.index))fail(level+' parent changed for '+b.name);
    (mirror.test(b.name)?info.mirrorParents:info.windowParents)[b.name]=j;
  }
  for(const [joint,corner] of Object.entries(sides)){
    const row=details.motion[joint];
    if(!row?.follows||!row.layers.every(l=>l.triangles>0&&l.maxRadiusMm>0))fail(level+' not movable: '+joint);
    if(row)info.doors[joint]={corner,pivot:row.pivot.map(round),axis:row.axis.map(round),
      degrees:round((row.limitsRad[0]||row.limitsRad[1])*180/Math.PI),follows:row.follows};
  }
  for(const [layer,draws] of levels.entries()){
    const stats=info.layers[layer]={};
    for(const draw of draws){
      const {vb}=draw,field=vb.fields[8],bone=gpu.getUint16(field.offset,true),name=bones[bone].name;
      const joint=owner(bones,bone),glass=draw.effect===types.glass;
      if(!joint&&!glass&&!mirror.test(name))continue;
      const key=name+(glass?'/glass':'');
      const d=stats[key]??={owner:joint,triangles:0,travelMm:0,outwardMm:0};
      const indices=V.native.fragment.indices(gpu,draw);
      d.triangles+=indices.length/3;
      const positions=V.native._preview.geometry(gpu,vb).positions,seen=new Uint8Array(vb.n);
      for(const i of indices)if(!seen[i]){
        seen[i]=1;
        assert.equal(gpu.getUint16(field.offset+2*i,true),bone,'Mixed rigid owners '+key);
        if(joint)sample(details.motion[joint],d,sides[joint].startsWith('l')?-1:1,positions,i);
      }
    }
    for(const joint of Object.keys(sides)){
      const panel=stats[joint];
      if(!panel?.triangles||!panel.travelMm)fail(level+'/'+layer+' lacks a moving solid panel '+joint);
      else if(!panel.outwardMm)warn(level+'/'+layer+' no outward swing '+joint);
    }
    for(const b of Object.keys(info.windowParents))if(!stats[b+'/glass']?.triangles)fail(level+'/'+layer+' missing pane '+b);
    for(const b of Object.keys(info.mirrorParents))if(!stats[b]&&!stats[b+'/glass'])fail(level+'/'+layer+' missing mirror '+b);
  }
}
async function main(){
  const file=process.argv[2];
  assert(/\.glb$/i.test(file),'Usage: node tests/check-door-rig.cjs input.glb [--front +Z] [--cabin suv] [--right]');
  const {values}=parseArgs({args:process.argv.slice(3),options:{
    front:{type:'string'},cabin:{type:'string'},right:{type:'boolean'},options:{type:'string'},'require-liners':{type:'boolean'}
  }});
  const options=JSON.parse(values.options||'{}');
  const settings={...options,id:'vi_door_rig_qa',front:values.front??options.front??'+Z',
    cabin:values.cabin??options.cabin??'suv',rightHandDrive:values.right??options.rightHandDrive??false};
  report.options=settings;
  const src=D.readInput(file),original=M.parse(src.bytes),{out,witnesses}=groupWithWitnesses(original,settings);
  const spec={...settings,bindings:out.bindings,reverseFaces:out.reverseFaces,grouping:JSON.parse(JSON.stringify(out.grouping))};
  const plan=linerPlan(original,spec,witnesses,values['require-liners']);
  const bound=p=>door.test(spec.bindings[p.id])?spec.bindings[p.id]:null;
  report.liners.grouped=measureLiners(plan,out.model.parts,bound,plan.convert,'grouping',true);
  const m=D.vehicle(src,spec),preview=A.inspectDoors(out.model,spec);
  report.liners.vehicle=measureLiners(plan,m.parts,p=>owner(m.bones,p.bone),p=>p,'vehicle',true);
  for(const id of plan.targets)if(!m.parts.some(p=>p.id===id&&p.link===spec.bindings[id]))fail('Missing vehicle liner '+id);
  m.inputTriangles=original.triangles;
  for(const [joint,corner] of Object.entries(corners(spec))){
    const skin=m.parts.filter(p=>p.link===joint&&p.role!=='玻璃'&&p.role!=='内饰');
    if(!skin.length){fail('No solid exterior for '+joint);continue;}
    const b=D.bounds(skin);
    report.doors[joint]={corner,span:[round(b[1]),round(b[4])],panels:skin.length,
      interior:m.parts.filter(p=>p.link===joint&&p.role==='内饰').length};
  }
  inspectGroups(m,out,spec,preview,plan);
  m.bones=R.orientHinges(m.bones);
  m.massKg=A.recipe(spec).values.massKg;m.physicsProfile=spec.physicsProfile||'standard';
  m.originalParts=m.parts;
  m.shells=require('../native3/damage-shell.cjs').prepare(m);
  m.tires=require('../native3/tires.cjs').prepare(m,spec);
  m.appearance=await require('../native3/appearance.cjs').prepare(m,spec,{});
  if(m.outlets?.rig)m.pipeMeshes=require('../native3/pipe-mesh.cjs').prepare(m.parts,m.bones,m.outlets);
  m.covers=require('../native3/wheel-covers.cjs').coverSections(m);
  const cache={},finishes=new Map();
  // Retain the final per-part sections before the renderer merges materials.
  // Forward the call intact and restore the native writer even on failure.
  const batch=drawing.batch;
  try{
    for(const level of ['base','mid','hi']){
      let sections;
      drawing.batch=function(...args){sections=args[2];return batch.apply(this,args);};
      const result=await A.tier(m,level,cache,finishes);
      readTier(result,m,spec,plan,sections);
    }
  }finally{drawing.batch=batch;}
}
main().catch(e=>fail(e.stack||e.message)).finally(()=>{
  console.log(JSON.stringify(report,null,2));
  if(report.errors.length)process.exitCode=1;
});
