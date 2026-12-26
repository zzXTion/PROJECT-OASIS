'use strict';
// A running light has two independent representations: a physical emitting
// surface, and the catalogue of control positions. Never shrink the surface
// to the set of sampled vertices. Only the addressed pass needs UV15.
const assert=require('node:assert/strict');
const names=['drlight_lf','drlight_rf'];
const other=/^(?:(?:taillight|brakelight|reversinglight)_[lr]|indicator_[lr][fr])$/;
const cavity=require('./lamp-cavity.cjs'),loops=require('./lamp-loop.cjs');
const led=require('./lamp-led.cjs');
const {density,pathGuide}=require('./lamp-match.cjs');
const dist=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
const point=(p,j)=>[p[3*j],p[3*j+1],p[3*j+2]];
const key=q=>q.map(x=>Math.round(x*1e6)).join('/');
function options(spec){
  assert([undefined,'off','auto'].includes(spec.lampTubes),'无效的灯腔生成模式');
  if(spec.lampPaths!==undefined){
    const map=spec.lampPaths;
    assert(map&&typeof map==='object'&&!Array.isArray(map)&&Object.entries(map).every(([k,list])=>
      (names.includes(k)||other.test(k))&&Array.isArray(list)&&list.length<=682&&Array.from(list).every(opt=>
      opt===null||opt&&typeof opt==='object'&&!Array.isArray(opt)&&
      Object.keys(opt).every(t=>['seam','reverse','ring'].includes(t))&&
      (opt.seam===undefined||Number.isInteger(opt.seam)&&opt.seam>=0&&opt.seam<65536)&&
      (opt.reverse===undefined||typeof opt.reverse==='boolean')&&
      [undefined,'auto','inner','outer'].includes(opt.ring))),'无效的灯带路径设置');
  }
  const {drlSurface,drlDensity}=spec;
  assert([undefined,'legacy','auto','strip','led','switched'].includes(drlSurface),'无效的日行灯带模式');
  assert(drlDensity===undefined||Number.isInteger(drlDensity)&&drlDensity>=10&&drlDensity<=100,
    '日行灯采样密度应为 10 至 100 的整数');
  if(drlSurface===undefined||drlSurface==='legacy')return 'disabled';
  if(spec.lampStyle==='dots')return 'dots';
  if(spec.lampOutput?.control==='single')return 'single';
}
// Weld only for connectivity, retaining every original corner and UV seam.
// The fitter emits a triangle list with at least one real corner per station.
function topology(fill){
  const {indices,positions,points,stations}=fill;
  const vertices=[],seen=new Map(),parent=[],incidence=points.map(()=>[]);
  function root(i){
    while(i!==parent[i])i=parent[i]=parent[parent[i]];
    return i;
  }
  for(let i=0;i<indices.length;i++){
    const j=indices[i],q=point(positions,j),k=key(q);
    let v=seen.get(k);
    if(v===undefined){v=parent.length;parent.push(v);seen.set(k,v)}
    vertices.push(v);
    if(i%3)parent[root(v)]=root(vertices[i-i%3]);
    const s=stations[j];
    if(dist(q,points[s])<1e-12)incidence[s].push(i);
  }
  const groups=new Map(),island=vertices.map(root);
  for(const [i,links] of incidence.entries()){
    if(!links.length)return;
    const id=island[links[0]];
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(i);
  }
  return {incidence,island,groups};
}
// Seed each disconnected light and use spatial coverage, not source order,
// to decide which control positions survive. Disconnected LEDs never lose
// their last control just because a neighbouring strip has more vertices.
function select(points,groups,limit){
  if(limit>=points.length)return new Set(points.keys());
  const remain=new Set(points.keys()),chosen=new Set(),gap=new Float64Array(points.length).fill(Infinity);
  function add(i,others){
    remain.delete(i);chosen.add(i);
    for(const j of others)gap[j]=Math.min(gap[j],dist(points[i],points[j]));
  }
  const owner=[];
  for(const group of groups.values()){
    const center=[0,1,2].map(k=>group.reduce((n,j)=>n+points[j][k],0)/group.length);
    const start=group.reduce((a,b)=>dist(center,points[a])<=dist(center,points[b])?a:b);
    for(const j of group)owner[j]=group;
    add(start,group);
  }
  while(chosen.size<limit){
    let best=-1;
    for(const j of remain)if(best<0||gap[j]>gap[best])best=j;
    add(best,owner[best]);
  }
  return chosen;
}
function closest(ids,points,q){
  let best=-1,d=Infinity;
  for(const j of ids){
    const e=dist(points[j],q);
    if(e<d){d=e;best=j}
  }
  return best;
}
// Assign a distinct incident face to each retained station. A point that
// happens to be at a seam must still have its own address in the far LOD.
function witnesses(order,incidence){
  const owners=new Map();
  function match(i,visited){
    for(const corner of incidence[i]){
      const face=Math.floor(corner/3);
      if(visited.has(face))continue;
      visited.add(face);
      const current=owners.get(face);
      if(!current||match(current.id,visited)){
        owners.set(face,{id:i,corner});
        return true;
      }
    }
    return false;
  }
  for(const i of order.slice().sort((a,b)=>incidence[a].length-incidence[b].length))
    if(!match(i,new Set()))return;
  return owners;
}
function remap(fill,density,force,guide){
  const graph=topology(fill);
  if(!graph)return;
  const {groups,incidence,island}=graph,src=fill.points,n=src.length;
  // Sparse, disconnected emitters can retain the conventional lamp pass.
  // Choose the material from the unthinned surface, never from the slider.
  const strip=n>1&&(force||n>11&&[...groups.values()].some(g=>g.length>2));
  const count=Math.max(strip?2:1,groups.size,Math.round(n*density/100));
  const chosen=select(src,groups,count),order=[],ids=new Map();
  for(const [component,group] of groups){
    const todo=new Set(group.filter(j=>chosen.has(j))),local=[];
    // Start at an extremity. A path never jumps to another disconnected
    // island and then back across an unlit gap.
    let next=[...todo].reduce((a,b)=>src[a][0]<=src[b][0]?a:b);
    if(guide){
      const list=Array.from(todo);
      next=list[guide(list.map(j=>src[j])).seam];
    }
    while(todo.size){
      local.push(order.length);order.push(next);todo.delete(next);
      if(todo.size)next=closest(todo,src,src[next]);
    }
    ids.set(component,local);
  }
  const claims=witnesses(order,incidence);
  if(!claims)return;
  const points=order.map(i=>src[i]),newId=new Map(order.map((v,i)=>[v,i]));
  const {indices,positions}=fill,stations=Array(indices.length);
  const all=Array.from(points.keys()),cache=new Map();
  let maxSpan=0;
  for(let i=0;i<indices.length;i+=3){
    const local=ids.get(island[i])??all;
    const near=[];
    for(let j=i;j<i+3;j++){
      // Fitted lamps use an unindexed list. Do not mutate a shared source
      // vertex when a triangle needs an address boundary at a seam.
      if(indices[j]!==j)return;
      const q=point(positions,j),k=key(q);
      if(!cache.has(k))cache.set(k,closest(local,points,q));
      near.push(cache.get(k));
    }
    const claim=claims.get(i/3);
    if(claim)near[claim.corner-i]=newId.get(claim.id);
    // A linear UV interpolation must never walk across unrelated stations.
    // Prefer the closest adjacent pair, or one uniform address on the face.
    if(Math.max(...near)-Math.min(...near)>1){
      const pin=claim?newId.get(claim.id):undefined;
      let score=Infinity,pick;
      for(const a of new Set(near)){
        const b=near.includes(a+1)?a+1:a;
        if(pin!==undefined&&pin!==a&&pin!==b)continue;
        const trial=near.map((_,j)=>claim?.corner===i+j?pin:closest([a,b],points,point(positions,i+j)));
        const cost=trial.reduce((sum,v,j)=>sum+dist(points[v],point(positions,i+j)),0);
        if(cost<score){score=cost;pick=trial}
      }
      near.splice(0,3,...pick);
    }
    maxSpan=Math.max(maxSpan,Math.max(...near)-Math.min(...near));
    for(let j=0;j<3;j++)stations[i+j]=near[j];
  }
  const result={...fill,points,stations};
  if(fill.visible)result.visible=order.map(j=>fill.visible[j]);
  return {fill:result,mode:strip?'strip':'surface',islands:groups.size,maxSpan};
}
// Saved selections refer to source triangle ids inside each patch part.
// A single imported primitive may contain several disjoint light functions.
function overlaps(lamps,a,b){
  const rows=k=>lamps.areas?.[k]?.selection?.patches?.flatMap(p=>p.parts)??[];
  const left=rows(a),right=rows(b);
  if(!left.length&&!right.length)return lamps.surfaces[a]!=null&&lamps.surfaces[a]===lamps.surfaces[b];
  if(!left.length)return right.some(p=>p.id===lamps.surfaces[a]);
  if(!right.length)return left.some(p=>p.id===lamps.surfaces[b]);
  const ids=new Map();
  for(const p of left){
    if(!ids.has(p.id))ids.set(p.id,new Set());
    const set=ids.get(p.id);
    for(const i of p.faces)set.add(i);
    for(const [i] of p.edges)set.add(i);
  }
  return right.some(p=>{
    const set=ids.get(p.id);
    return set&&(p.faces.some(i=>set.has(i))||p.edges.some(([i])=>set.has(i)));
  });
}
function eligible(lamps,spec,name){
  if(!other.test(name)||spec.lampTubes!=='auto'||lamps.style!=='surface'||lamps.controlMode==='single')return false;
  if(lamps.areas?.[name]?.pins||!['model','area'].includes(lamps.sources[name]))return false;
  // A secondary function cropped from the same emitter already sits
  // inside its primary channel. A second wall would cut across its opening.
  if(/^(?:indicator|reversinglight|brakelight)_/.test(name)&&
      Object.keys(lamps.points).some(k=>/^(?:headlight|drlight|taillight)_/.test(k)&&
        lamps.points[k]?.length&&overlaps(lamps,name,k)))return false;
  return true;
}
function apply(lamps,spec){
  const disabled=options(spec);
  Object.assign(lamps,led.settings(spec));
  if(spec.lampTubes!==undefined)lamps.lampTubes=spec.lampTubes;
  if(spec.drlDensity===undefined&&spec.drlSurface===undefined&&spec.lampTubes!=='auto')return;
  if(spec.drlDensity!==undefined)lamps.drlDensity=spec.drlDensity;
  if(spec.drlSurface!==undefined)lamps.drlSurface=spec.drlSurface;
  lamps.ribbon={};
  const extra=Object.keys(lamps.fills??{}).filter(k=>eligible(lamps,spec,k));
  let slots=16384-Object.values(lamps.points).reduce((s,p)=>s+p.length,0);
  // Budget for both emitters and assisted covers before committing a tube.
  // The far model must leave room for the chassis and all four wheels.
  let faces=15000-Object.values(lamps.fills??{}).reduce((s,p)=>s+p.faces,0);
  for(const name of [...names,...extra]){
    const day=names.includes(name);
    const fill=lamps.fills?.[name],meta=lamps.strips?.[name]??lamps.areas?.[name];
    const n=lamps.points[name]?.length??0;
    const keep=reason=>{if(day)lamps.ribbon[name]={mode:'kept',reason,sourceStations:n,stations:n}};
    if(day&&disabled){keep(disabled);continue}
    if(Object.hasOwn(spec.lampSources??{},name)||Object.hasOwn(spec.lamps??{},name)){keep('manual');continue}
    if(!n||!fill||!meta||!lamps.parents[name]){keep('missing');continue}
    const path=spec.lampPaths?.[name]??[];
    const rate=density(lamps,name,day?spec.drlDensity??100:100);
    const guide=pathGuide(lamps,name,fill);
    const tube=cavity.fit(fill,name,rate,Math.min(2048,slots+n),day&&spec.drlSurface==='strip',path,guide);
    const cost=tube&&tube.report.wallFaces+tube.fill.tube.cover.indices.length/3;
    if(tube&&cost<=faces){
      // This is an explicit static surface experiment. Only replace the
      // floor of the two front DRLs, never a signal or a road projector.
      if(day&&spec.drlSurface==='led')tube.report.ledFloor=true;
      if(day&&spec.drlSurface==='switched'){
        tube.report.controlledFloor=true;
        // A continuous native channel has one joint for both surfaces.
        // Its floor carries the diode mask. The walls carry UV15.
        tube.report.floorEffect='29648098';
      }
      faces-=cost;slots+=n-tube.report.stations;
      lamps.fills[name]=tube.fill;lamps.points[name]=tube.fill.points;
      meta.stations=tube.report.stations;meta.interpolated=true;
      if(guide)tube.report.matchedPath=true;
      lamps.ribbon[name]=tube.report;
      continue;
    }
    assert(!path.some(Boolean),'当前灯面无法应用已选路径，请重置灯带路径 '+name);
    if(!day)continue;
    const fit=remap(fill,rate,spec.drlSurface==='strip',guide);
    if(!fit){keep('budget');continue}
    const {mode,fill:next,islands,maxSpan}=fit;
    lamps.fills[name]=next;lamps.points[name]=next.points;
    meta.stations=next.points.length;meta.interpolated=!!maxSpan;
    // Automatic fits have no separate native rim. Give them the full
    // addressed emitter. Only an explicit material choice uses the other pass.
    lamps.ribbon[name]={mode,sourceStations:n,stations:meta.stations,islands,maxSpan,...(guide?{matchedPath:true}:{}),
      ...(mode==='strip'?{emitter:spec.drlSurface==='strip'?'diode':'uv15'}:{})};
  }
}
function verify(lamps,spec){
  require('./lamp-aperture.cjs').verify(lamps,spec);
  const disabled=options(spec);
  const expected=led.settings(spec);
  const legacy=spec.drlSurface==='led'&&spec.drlIntensity===undefined&&spec.drlTint===undefined&&
    lamps.drlIntensity===undefined&&lamps.drlTint===undefined;
  if(!legacy)assert(lamps.drlIntensity===expected.drlIntensity&&lamps.drlTint===expected.drlTint,
    'changed LED intensity or tint');
  assert.equal(lamps.lampTubes,spec.lampTubes,'changed optical channel setting');
  assert.equal(lamps.drlSurface,spec.drlSurface,'changed running light surface');
  assert.equal(lamps.drlDensity,spec.drlDensity,'changed running light density');
  if(spec.drlSurface===undefined&&spec.drlDensity===undefined&&spec.lampTubes!=='auto'){
    assert(lamps.ribbon===undefined,'unexpected running light output');return;
  }
  assert(lamps.ribbon&&names.every(k=>Object.hasOwn(lamps.ribbon,k)),'missing running light report');
  for(const name of Object.keys(lamps.ribbon)){
    const day=names.includes(name);
    const r=lamps.ribbon[name],n=lamps.points[name]?.length??0;
    const manual=Object.hasOwn(spec.lamps??{},name)||Object.hasOwn(spec.lampSources??{},name);
    const meta=lamps.strips?.[name]??lamps.areas?.[name];
    assert(r&&r.stations===n,'changed running light count');
    assert(r.ledFloor===(day&&spec.drlSurface==='led'&&r.emitter==='tube'?true:undefined),
      'invalid static daytime floor selection');
    assert(r.controlledFloor===(day&&spec.drlSurface==='switched'&&r.emitter==='tube'?true:undefined),
      'invalid switched daytime floor selection');
    assert(r.floorEffect===undefined||r.controlledFloor&&r.floorEffect==='29648098',
      'invalid switched daytime floor effect');
    if(r.emitter==='tube'){
      if(r.openingAxis!==undefined||r.flareMm!==undefined){
        assert(Array.isArray(r.openingAxis)&&r.openingAxis.length===3&&r.openingAxis.every(Number.isFinite)&&
          Math.abs(Math.hypot(...r.openingAxis)-1)<1e-6&&Number.isFinite(r.flareMm)&&
          r.flareMm>0&&r.flareMm<=4,'invalid lamp cavity opening');
      }
      assert((day?!disabled:eligible(lamps,spec,name))&&!manual&&r.mode==='strip'&&
        meta?.interpolated&&meta.stations===n&&lamps.parents[name]&&r.maxSpan===1&&
        Number.isInteger(r.sourceStations)&&r.sourceStations>=1&&r.sourceStations<=2048&&
        Number.isFinite(r.depthMm)&&r.depthMm>=2.5&&r.depthMm<=5.8&&
        Number.isInteger(r.wallFaces)&&r.wallFaces>=2*(n-r.islands)&&r.wallFaces<=15000&&
        Number.isInteger(r.coverFaces)&&(lamps.lenses?.[name]?
          (r.coverFaces===meta.faces||r.coverFaces===4*meta.faces):r.coverFaces===0),'invalid lamp cavity');
      if(r.matchedPath)assert(!spec.lampPaths?.[name]&&lamps.match?.groups[name]?.effects.includes('layout'),'invalid automatic lamp seam');
      loops.verify(lamps.points[name],r,density(lamps,name,day?spec.drlDensity??100:100),r.matchedPath?undefined:spec.lampPaths?.[name]??[]);
      continue;
    }
    assert(day&&!r.paths&&!r.wallFaces,'invalid lamp channel record');
    // Earlier 1.1.0 exports have an unaddressed strip and no emitter tag.
    assert(r.emitter===undefined||r.mode==='strip'&&r.emitter===(spec.drlSurface==='strip'?'diode':'uv15'),
      'invalid running light emitter');
    if(r.mode==='kept'){
      assert(r.sourceStations===n&&r.reason===(disabled||(manual?'manual':!n||!meta||!lamps.parents[name]?'missing':'budget')),
        'unexpected running light fallback');
      continue;
    }
    const strip=r.mode==='strip';
    assert((strip||r.mode==='surface')&&!disabled&&!manual&&meta&&lamps.parents[name]&&
      Number.isInteger(r.sourceStations)&&r.sourceStations>=n&&r.sourceStations<=2048&&
      Number.isInteger(r.islands)&&r.islands>0&&r.islands<=n&&[0,1].includes(r.maxSpan)&&
      meta.interpolated===!!r.maxSpan&&(!strip||n>1)&&
      (spec.drlSurface!=='strip'||strip||r.sourceStations===1)&&
      n===Math.max(strip?2:1,r.islands,Math.round(r.sourceStations*density(lamps,name,spec.drlDensity)/100)),
      'invalid running light surface');
  }
}
const enabled=l=>names.some(n=>l?.ribbon?.[n]?.mode==='strip');
module.exports={apply,verify,enabled,remap};
