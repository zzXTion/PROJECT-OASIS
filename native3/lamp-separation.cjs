'use strict';
// Separate the light a viewer sees from the road-beam controls. Work in
// vehicle metres, after fitting and occlusion, before making the skeleton.
const assert=require('node:assert/strict');
const S=require('./lamp-strips.cjs'),style=require('./lamp-style.cjs');
const sides=['l','r'],axes=[0,1,2];
const dist=(p,q)=>(p[0]-q[0])**2+(p[1]-q[1])**2+(p[2]-q[2])**2;
const mean=points=>axes.map(i=>points.reduce((n,p)=>n+p[i],0)/points.length);
const skin=.00065,behind=.0015;
const valid=p=>Array.isArray(p)&&p.length===3&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<=4);
const explicit=(spec,name)=>[spec.lamps,spec.lampAreas,spec.lampSources].some(t=>Object.hasOwn(t??{},name));
function dayPart(p){
  const s=p.name+' '+p.material+' '+(p.member??'');
  return /(?:^|[^a-z])drl(?:[^a-z]|$)|dr[ _-]?light|day(?:time)?[ _-]?(?:running|light)|日行|日间行车/i.test(s)&&
    !/glass|lens|case|cover|housing|indicator|turnsignal|backfac|灯罩|透镜|灯壳|转向灯/i.test(s);
}
function options(spec){
  const {lampSeparation,headlampCores}=spec;
  assert([undefined,'auto','off','split'].includes(lampSeparation),'无效的日行灯分离方式');
  assert(headlampCores===undefined||Number.isInteger(headlampCores)&&headlampCores>=1&&headlampCores<=4,
    '每侧主灯芯数量应为 1 至 4');
  if(!lampSeparation||lampSeparation==='off')return 'off';
  if(spec.lampStyle==='dots')return 'dots';
  if(spec.lampOutput?.control==='single')return 'single';
}
function discover(spec){
  if(!options(spec))return {l:{},r:{}};
}
function extent(fill){
  const low=[Infinity,Infinity,Infinity],high=low.map(v=>-v);
  for(const p of fill.points)for(const k of axes){
    low[k]=Math.min(low[k],p[k]);high[k]=Math.max(high[k],p[k]);
  }
  return high.map((v,k)=>v-low[k]);
}
// Estimate strip width from surface area, not triangle count or GLB units.
// A recessed single projector or an explicitly named low/high bulb is
// kept as such until the author requests a split.
function suitable(fill,part,mode){
  if(!fill||fill.points.length<6||!part)return false;
  const [x,y,z]=extent(fill),span=Math.hypot(x,y,z);
  if(mode==='split')return span>=.025;
  if(/(?:low|high)[ _-]?beam|projector|dipped|近光|远光|投射灯/i.test(part.name+' '+part.material))return false;
  return span>=.115&&Math.max(x,z)>=.075&&fill.areaMm2<=span*span*1e6*.32;
}
// Interpolate position, normal and both surface coordinates together.
function clip(poly,axis,bound,sign){
  const result=[];
  for(let i=0;i<poly.length;i++){
    const p=poly[i],q=poly[(i+1)%poly.length],a=(p[axis]-bound)*sign,b=(q[axis]-bound)*sign;
    if(a<=0)result.push(p);
    if(a*b<0)result.push(p.map((v,k)=>v+(q[k]-v)*a/(a-b)));
  }
  return result;
}
// Reject an overlapping indicator face even if all its sampling points
// are outside the core. Test the frontal footprint of the full crop.
function signalMask(signals){
  const boxes=[];
  for(const f of signals){
    if(!f)continue;
    const {positions:v,indices:t}=f;
    for(let i=0;i<t.length;i+=3){
      const a=t[i]*3,b=t[i+1]*3,c=t[i+2]*3;
      boxes.push([Math.min(v[a],v[b],v[c]),Math.max(v[a],v[b],v[c]),
        Math.min(v[a+2],v[b+2],v[c+2]),Math.max(v[a+2],v[b+2],v[c+2]),
        Math.max(v[a+1],v[b+1],v[c+1])]);
    }
  }
  return ([x,y,z],r)=>boxes.some(b=>b[0]<=x+r&&b[1]>=x-r&&b[2]<=z+r&&b[3]>=z-r&&b[4]>=y-r);
}
// A fitted junction is usually inside a face, not at a sampling pin. Split
// that face at the actual surface point so readback can still verify the
// station against a mesh vertex. Interpolate UVs and normals with position.
function fan(poly,site){
  let pivot=poly[0];
  if(site){
    const a=poly[0],diff=p=>axes.map(k=>p[k]-a[k]);
    const dot=(p,q)=>p[0]*q[0]+p[1]*q[1]+p[2]*q[2],s=diff(site);
    for(let i=2;i<poly.length;i++){
      const b=poly[i-1],c=poly[i],u=diff(b),v=diff(c);
      const uu=dot(u,u),vv=dot(v,v),uv=dot(u,v),d=uu*vv-uv*uv;
      if(d<1e-21)continue;
      const m=(dot(s,u)*vv-dot(s,v)*uv)/d,n=(dot(s,v)*uu-dot(s,u)*uv)/d;
      if(m< -1e-7||n< -1e-7||m+n>1.0000001)continue;
      const q=a.map((t,k)=>t+(b[k]-t)*m+(c[k]-t)*n);
      if(dist(q,site)>1e-16)continue;
      pivot=q;break;
    }
  }
  if(pivot!==poly[0])return poly.map((p,i)=>[pivot,p,poly[(i+1)%poly.length]]);
  return poly.slice(2).map((p,i)=>[pivot,poly[i+1],p]);
}
function cores(fill,centre,count,signals,r=.011,exact=false){
  const {positions:v,normals:n,indices:ids,lampUV:uv,points}=fill;
  const direction=fill.coverDirection??[0,1,0];
  const shift=q=>axes.map(k=>q[k]+direction[k]*skin);
  const sites=[];
  const covered=signalMask(signals);
  // Pick clear sites before resorting to the shared area. Within each
  // group prefer the nearest point, keeping the original projector fixed.
  const sorted=exact?[{p:centre}]:points.map(p=>({p,d:dist(p,centre),blocked:covered(p,r+.001)}))
    .sort((a,b)=>Number(a.blocked)-Number(b.blocked)||a.d-b.d);
  for(const {p} of sorted){
    if(!valid(shift(p))||sites.some(q=>axes.every(k=>Math.abs(q[k]-p[k])<=2*r)))continue;
    sites.push(p);
    if(sites.length===count)break;
  }
  if(!sites.length)return;
  const positions=[],normals=[],indices=[],stations=[],lampUV=[];
  let area=0;
  const vertex=i=>[v[i*3],v[i*3+1],v[i*3+2],n[i*3],n[i*3+1],n[i*3+2],uv[i*2],uv[i*2+1]];
  for(const [j,site] of sites.entries()){
    let hasCentre=false;
    for(let i=0;i<ids.length;i+=3){
      let poly=[vertex(ids[i]),vertex(ids[i+1]),vertex(ids[i+2])];
      for(const k of axes){
        poly=clip(poly,k,site[k]-r,-1);
        poly=clip(poly,k,site[k]+r,1);
        if(!poly.length)break;
      }
      if(poly.length<3)continue;
      for(const tri of fan(poly,exact?site:null)){
        const [a,b]=tri.slice(1).map(q=>axes.map(k=>q[k]-tri[0][k]));
        const size=.5*Math.hypot(a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]);
        if(size<1e-12)continue;
        area+=size;
        for(const q of tri){
          if(dist(q,site)<1e-12)hasCentre=true;
          const len=Math.hypot(q[3],q[4],q[5]);
          if(len<1e-6)return;
          positions.push(...shift(q));normals.push(q[3]/len,q[4]/len,q[5]/len);
          indices.push(indices.length);stations.push(j);lampUV.push(q[6],q[7]);
        }
      }
    }
    if(!hasCentre)return;
  }
  if(area*1e6>=fill.areaMm2*.8||indices.length>3*2048)return;
  return {points:sites.map(shift),positions:Float32Array.from(positions),normals:Float32Array.from(normals),
    indices:Uint32Array.from(indices),stations,lampUV:Float32Array.from(lampUV),
    faces:indices.length/3,areaMm2:Math.round(area*1e6),coverDirection:direction};
}
// Keep the road light on a clear stretch of the imported emitter. The
// indicator gets its original aperture, even on a single shared primitive.
function focus(fill,centre,signals,exact=false){
  const blocked=signalMask(signals);
  const maxRadius=Math.min(.045,Math.sqrt(fill.areaMm2*1e-6)*.30);
  for(let r=maxRadius;r>.011;r*=.8){
    const result=cores(fill,centre,1,signals,r,exact);
    if(result&&result.areaMm2<=fill.areaMm2*.36&&!blocked(result.points[0],r+.001))return result;
  }
}
function fitPart(lamps,parts,key,hit){
  if(!hit)return;
  const part=parts.find(p=>p.id===hit.id);
  if(!part||part.lampDuplicate||part.sourceLens)return;
  // Force only a label-confirmed or already selected emitter into this
  // local pass. Don't mutate unrelated source materials or the editor.
  const view={parents:{[key]:hit.parent},surfaces:{[key]:hit.id},points:{[key]:[hit.q]}};
  return S.fit(view,parts.map(p=>p===part?{...part,lampCore:true}:p),key,[hit.q],undefined,true,{lampSampling:'dense'});
}
function setFill(lamps,key,fill,id,parent,anchors){
  if(!lamps.fills)Object.defineProperty(lamps,'fills',{value:{}});
  lamps.fills[key]=fill;lamps.points[key]=fill.points;lamps.parents[key]=parent;
  lamps.sources[key]='model';lamps.surfaces[key]=id;
  const interpolated=fill.stations.some((x,i,a)=>i%3&&x!==a[i-1]);
  (lamps.strips??={})[key]={anchors,faces:fill.faces,stations:fill.points.length,areaMm2:fill.areaMm2,interpolated};
  if(lamps.bulbs)delete lamps.bulbs[key];
  lamps.layered=true;
}
// Detect a small number of individual projector lenses by welding the
// fitted triangles across UV seams. Keep the mesh and use one address
// close to the centre of each lens, including on an asymmetric assembly.
function projectors(fill){
  const {positions,indices,points}=fill;
  const parents=[],seen=new Map(),groups=new Map();
  const root=i=>{
    while(i!==parents[i])i=parents[i]=parents[parents[i]];
    return i;
  };
  const key=p=>axes.map(k=>Math.round(p[k]*10000)).join('/');
  for(let i=0;i<indices.length;i+=3){
    const j=parents.length;parents.push(j);
    for(let t=i;t<i+3;t++){
      const pos=3*indices[t],id=key(positions.subarray(pos,pos+3));
      if(seen.has(id))parents[root(j)]=root(seen.get(id));
      else seen.set(id,j);
    }
  }
  for(const q of points){
    const v=seen.get(key(q.map(Math.fround)));
    if(v===undefined)continue;
    const island=root(v);
    if(!groups.has(island))groups.set(island,[]);
    groups.get(island).push(q);
  }
  const modules=[...groups.values()].filter(a=>a.length>=3);
  if(!modules.length||modules.length>4||modules.reduce((n,a)=>n+a.length,0)<points.length*.95)return;
  const centres=[];
  for(const group of modules){
    const [x,y,z]=extent({points:group});
    if(Math.max(x,y,z)>.105||Math.min(Math.hypot(x,y),z)<.3*Math.max(x,y,z))return;
    const mid=mean(group);
    centres.push(group.reduce((a,b)=>dist(a,mid)<dist(b,mid)?a:b));
  }
  return centres;
}
function limited(fill,key,count,sites=projectors(fill)){
  if(sites&&(!count||count===sites.length))return style.continuous({...fill,points:sites});
  return style.continuous(S.resample(fill,key,'compact',count??1));
}
// Separate GLB primitives may be duplicate material passes over the same
// triangles. Test geometry rather than treating different IDs as proof.
function duplicate(a,b){
  if(!a||!b||a.indices.length!==b.indices.length)return false;
  const signature=p=>{
    const used=new Set();
    for(const i of p.indices)used.add(axes.map(k=>Math.round(p.positions[3*i+k]*1e5)).join('/'));
    return used;
  };
  const u=signature(a),v=signature(b);
  return u.size===v.size&&[...u].every(k=>v.has(k));
}
// The centre of the original strip can fall in the gap between two arms.
// Only correct an automatic single projector whose forward axis entirely
// misses the selected core. A manual origin remains independent of the mesh.
function hitsCore(fill,p){
  const v=fill.positions,t=fill.indices;
  for(let i=0;i<t.length;i+=3){
    const a=t[i]*3,b=t[i+1]*3,c=t[i+2]*3;
    const x=p[0]-v[a],z=p[2]-v[a+2],u=v[b]-v[a],w=v[b+2]-v[a+2],s=v[c]-v[a],r=v[c+2]-v[a+2];
    const det=u*r-s*w;
    if(Math.abs(det)<1e-13)continue;
    const m=(x*r-z*s)/det,n=(z*u-x*w)/det;
    if(m>=-1e-6&&n>=-1e-6&&m+n<=1.000001)return true;
  }
  return false;
}
function apply(lamps,parts,spec,discovery,originals){
  const disabled=options(spec);
  if(spec.lampSeparation===undefined&&spec.headlampCores===undefined)return;
  if(spec.lampSeparation!==undefined)lamps.lampSeparation=spec.lampSeparation;
  if(spec.headlampCores!==undefined)lamps.headlampCores=spec.headlampCores;
  lamps.separation={};
  const total=()=>Object.values(lamps.points).reduce((n,p)=>n+p.length,0);
  for(const side of sides){
    const low='headlight_'+side,high='headlight_hi_'+side,day='drlight_'+side+'f';
    const keep=reason=>{lamps.separation[side]={mode:'kept',reason}};
    if(disabled){keep(disabled);continue}
    if([day,low,high].some(k=>Object.hasOwn(spec.extraJoints??{},k))){keep('joint');continue}
    const handDay=explicit(spec,day),handMain=explicit(spec,low);
    if(!lamps.points[low]?.length||handDay&&!lamps.points[day]?.length){keep('disabled');continue}
    if(handDay&&handMain){keep('manual');continue}
    const {main,day:separate}=discovery[side],part=main&&parts.find(p=>p.id===main.id);
    const full=originals[low]??(handMain&&!handDay&&!separate?fitPart(lamps,parts,low,main):undefined);
    const independent=separate&&separate.id!==main?.id&&!duplicate(part,parts.find(p=>p.id===separate.id));
    if(handMain&&!independent&&(originals[low]||lamps.areas?.[low])){keep('manual');continue}
    const named=independent&&!handDay?fitPart(lamps,parts,day,separate):undefined;
    if(!named&&!full){keep(handMain||handDay?'manual':'missing');continue}
    if(independent&&!handDay&&!named){keep('missing');continue}
    const modules=full&&projectors(full);
    const compact=!independent&&(!suitable(full,part,spec.lampSeparation)||
      !!modules&&spec.lampSeparation==='auto');
    if(compact&&(handMain||handDay||!modules&&!spec.headlampCores)){
      keep(handMain||handDay?'manual':'compact');continue;
    }
    const daylight=handDay||compact?null:style.continuous(named??full);
    const before=lamps.points[low],centre=mean(before);
    // The optical origin was calculated before reducing any control count.
    // Moving a user projector must not drag the emitting mesh with it.
    const count=spec.headlampCores;
    let core;
    if(!handMain&&full){
      const signals=['f','m'].map(k=>lamps.fills['indicator_'+side+k]);
      const focusAuto=spec.drlSurface==='switched'&&(count??1)===1&&!spec.beamCenters?.[side]&&!handDay;
      core=independent||compact?limited(full,low,count,modules):
        (focusAuto?focus(full,centre,signals):null)??cores(full,centre,count??1,signals);
      if(!core){keep('compact');continue}
    }
    if(!daylight&&!core){keep('manual');continue}
    const extra=(daylight?.points.length??0)+(core?core.points.length-before.length:0);
    const faces=Object.values(lamps.fills??{}).reduce((n,f)=>n+f.faces,0)+
      (daylight?.faces??0)+(core?core.faces-lamps.fills[low].faces:0);
    if(total()+extra>16384||faces>12000){keep('budget');continue}
    const row=lamps.separation[side]={mode:compact?'kept':independent?'source':'split',reason:compact?'compact':independent?'dedicated':'strip',
      automaticDay:!!daylight,automaticCore:!!core,origin:spec.beamCenters?.[side]?.slice()??centre};
    if(row.mode==='split'&&core?.points.length===1&&!spec.beamCenters?.[side]&&
        ['auto','strip','led','switched'].includes(spec.drlSurface)&&!hitsCore(core,centre)){
      row.origin=core.points[0].slice();
      row.coreAligned=true;
    }
    if(daylight){
      const owner=named?separate:main;
      setFill(lamps,day,daylight,owner.id,owner.parent,[owner.q]);
    }
    if(core){
      setFill(lamps,low,core,main.id,main.parent,lamps.strips[low].anchors);
      if(!independent&&!compact&&lamps.lenses)delete lamps.lenses[low];
    }
    // Independent high beams keep their original shape and aim. Never
    // recreate a high beam omitted by the shared-headlight profile.
    if(originals[high]&&!explicit(spec,high)&&lamps.strips?.[high]&&lamps.points[high].length){
      row.highOrigin=mean(lamps.points[high]);
      const highFill=limited(originals[high],high,count);
      setFill(lamps,high,highFill,lamps.surfaces[high],lamps.parents[high],lamps.strips[high].anchors);
    }
  }
}
// Fit a backing patch inside the switched opening. Require extra clearance
// along the silhouette rather than merely offsetting two coincident meshes.
function backing(full,site,signals,daylight,axis){
  if(axis[1]<.6)return;
  const {depth}=require('./lamp-projector.cjs').surface(daylight);
  const delta=axis.map(x=>x*(skin+behind)),covered=signalMask(signals);
  const probes=[[0,0],[behind,0],[-behind,0],[0,behind],[0,-behind]];
  const limit=Math.min(.014,Math.sqrt(full.areaMm2*1e-6)*.25);
  for(let r=limit;r>=.003;r*=.8){
    if(covered(site,r+.001))continue;
    const core=cores(full,site,1,signals,r,true);
    if(!core||core.areaMm2<12||core.areaMm2>full.areaMm2*.20)continue;
    const p=core.positions.map((x,i)=>x-delta[i%3]);
    let inside=true;
    for(let i=0;inside&&i<p.length;i+=3){
      const x=p[i],y=p[i+1],z=p[i+2];
      inside=depth(x,z)>y+.0003&&probes.every(([u,v])=>Number.isFinite(depth(x+u,z+v)));
    }
    if(!inside||!p.every(x=>Math.abs(x)<4))continue;
    const origin=core.points[0],station=origin.map((x,i)=>x-delta[i]);
    if(valid(station))return {origin,core:{...core,positions:p,points:[station]}};
  }
}
// Only the final signal plan tells us which faces belong to independent
// indicators. Before merging, the provisional turn crop can cover the exact
// middle of the running light. Never exempt an authored or separate signal.
function refine(lamps,spec,originals){
  if(!lamps.separation||(spec.headlampCores??1)!==1||
     !['auto','strip','led','switched'].includes(spec.drlSurface))return;
  const projector=require('./lamp-projector.cjs');
  for(const side of sides){
    const low='headlight_'+side,day='drlight_'+side+'f',row=lamps.separation[side],full=originals[low];
    if(row?.mode!=='split'||!row.automaticDay||!row.automaticCore||!full||spec.beamCenters?.[side]||
       explicit(spec,low)||explicit(spec,day)||spec.lampPaths?.[day]?.some(Boolean))continue;
    const match=require('./lamp-junction.cjs').locate(full);
    if(!match||!valid(match.site))continue;
    const {site,placement}=match;
    const signals=projector.signalFaces(lamps,side);
    const tube=lamps.ribbon?.[day],shared=placement==='junction'&&lamps.daytimeIndicators&&
      tube?.controlledFloor&&tube.emitter==='tube'&&lamps.surfaces[low]===lamps.surfaces[day]&&
      lamps.parents[low]===lamps.parents[day]&&dist(tube.openingAxis,full.coverDirection??[0,1,0])<1e-10;
    const inset=shared&&backing(full,site,signals,lamps.fills[day],tube.openingAxis);
    const core=inset?inset.core:focus(full,site,signals,true);
    if(!core||core.areaMm2>=lamps.strips[day].areaMm2)continue;
    const used=Object.values(lamps.fills).reduce((n,f)=>n+f.faces+(f.tube?
      (f.tube.walls.indices.length+f.tube.cover.indices.length)/3:0),0);
    if(used-lamps.fills[low].faces+core.faces+60>15000)continue;
    // A shared turn strip already has a front face controlled by both
    // phases. Keep this face foremost and put the independent emitter
    // behind it. Do not move the optical origin or the opposite beam.
    if(inset)row.recessMm=behind*1000;
    setFill(lamps,low,core,lamps.surfaces[low],lamps.parents[low],lamps.strips[low].anchors);
    row.origin=inset?inset.origin:core.points[0].slice();row.coreAligned=true;row.placement=placement;
    if(!inset)projector.enhance(lamps,spec,side);
  }
}
function verify(lamps,spec){
  const disabled=options(spec);
  assert.equal(lamps.lampSeparation,spec.lampSeparation,'changed DRL separation mode');
  assert.equal(lamps.headlampCores,spec.headlampCores,'changed headlight core count');
  if(spec.lampSeparation===undefined&&spec.headlampCores===undefined){
    assert(lamps.separation===undefined,'unexpected DRL separation');return;
  }
  const report=lamps.separation;
  for(const [k,m] of Object.entries(lamps.strips??{}))if(m.projectorFaces!==undefined)
    assert(spec.drlSurface==='switched'&&/^headlight_[lr]$/.test(k)&&m.stations===1&&
      report?.[k.at(-1)]?.mode==='split'&&report[k.at(-1)].automaticCore&&
      m.projectorFaces===60&&m.faces>m.projectorFaces,'invalid optical insert report');
  assert(report&&Object.keys(report).length===2,'missing DRL report');
  for(const side of sides){
    const low='headlight_'+side,high='headlight_hi_'+side,day='drlight_'+side+'f',r=report[side];
    assert(r&&['kept','split','source'].includes(r.mode),'invalid DRL result');
    if(r.mode==='kept'&&!r.automaticCore){
      assert(!r.automaticDay&&!r.automaticCore&&!r.origin&&!r.highOrigin&&
        (disabled?r.reason===disabled:['manual','disabled','compact','joint','missing','budget'].includes(r.reason)),'unexpected DRL fallback');
      continue;
    }
    const compact=r.mode==='kept';
    assert(!disabled&&valid(r.origin)&&r.reason===(compact?'compact':r.mode==='source'?'dedicated':'strip')&&
      !!lamps.points[low]?.length&&(compact?!r.automaticDay:!!lamps.points[day]?.length)&&(r.automaticDay||r.automaticCore),'incomplete DRL split');
    if(spec.beamCenters?.[side])assert.deepEqual(r.origin,spec.beamCenters[side],'changed road projector');
    if(r.placement!==undefined)assert(['junction','surface'].includes(r.placement)&&r.coreAligned&&r.automaticDay,'invalid automatic placement');
    if(r.recessMm!==undefined)assert(r.placement==='junction'&&r.recessMm===behind*1000&&
      lamps.daytimeIndicators&&lamps.ribbon?.[day]?.controlledFloor&&lamps.parents[low]===lamps.parents[day]&&
      !lamps.strips[low].projectorFaces,'invalid integrated headlight backing');
    if(r.coreAligned!==undefined){
      assert(r.coreAligned===true&&r.mode==='split'&&r.automaticCore&&!spec.beamCenters?.[side]&&
        ['auto','strip','led','switched'].includes(spec.drlSurface)&&lamps.points[low].length===1,'unexpected projector alignment');
      const expected=r.recessMm?r.origin.map((x,k)=>x-lamps.ribbon[day].openingAxis[k]*(skin+behind)):r.origin;
      assert.deepEqual(expected,lamps.points[low][0],'projector missed the automatic core');
    }
    if(r.automaticDay){
      assert(!explicit(spec,day)&&lamps.sources[day]==='model'&&lamps.parents[day]&&
        lamps.strips?.[day]?.stations===lamps.points[day].length,'invalid generated DRL');
    }else if(!compact)assert(explicit(spec,day),'missing manual daytime selection');
    const check=key=>assert(!explicit(spec,key)&&lamps.sources[key]==='model'&&lamps.parents[key]&&
      lamps.strips?.[key]?.stations===lamps.points[key].length&&lamps.points[key].length<=(spec.headlampCores??4),'invalid automatic headlight core');
    if(r.automaticCore)check(low);
    if(r.highOrigin){assert(valid(r.highOrigin)&&!lamps.sharedHigh,'invalid high beam origin');check(high)}
    if(r.automaticCore&&r.automaticDay){
      assert.equal(lamps.surfaces[low]===lamps.surfaces[day],r.mode==='split','wrong DRL surface owner');
      if(r.mode==='split')assert(lamps.strips[low].areaMm2<lamps.strips[day].areaMm2,'oversized lamp core');
    }
  }
}
module.exports={discover,apply,refine,verify,dayPart};
