'use strict';
// A reference can influence sampling, optics and compatible switches. Only
// geometry accepted by the GLB fitter can become an emitter or a damage mount.
const assert=require('node:assert/strict');
const {measure}=require('./lamp-features.cjs');
const library=require('./lamp-library.json'),actions=require('./lamp-actions.json');
const cars=Object.keys(library.cars).sort();
const byName=new Map(),sides=['l','r'];
for(const car of cars)for(const [name,group] of Object.entries(library.cars[car].groups)){
  if(!byName.has(name))byName.set(name,[]);
  if(group.source==='mesh'&&!group.caution&&group.area>0&&group.size[0]>.001&&group.size[2]>.001)
    byName.get(name).push({car,group});
}
const own=(obj,k)=>Object.hasOwn(obj??{},k);
const record=x=>x&&typeof x==='object'&&!Array.isArray(x);
const active=r=>r&&['auto','partial','selected'].includes(r.state);
const effect=(r,key)=>{if(!r.effects.includes(key))r.effects.push(key)};
const ref=(r,k)=>active(r)?library.cars[r.car]?.groups[k]:undefined;
const action=r=>active(r)?actions.cars[r.car]:undefined;
const limit=(x,min=0,max=1)=>Math.min(max,Math.max(x,min));
const head=k=>/^headlight/.test(k);
const front=k=>/^(?:headlight|drlight|indicator_[lr]f)/.test(k);
const dist=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
const xyz=(p,i)=>[p[i*3],p[i*3+1],p[i*3+2]];
const valid=p=>p?.length===3&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<=4);
const ratio=(a,b)=>Math.min(a,b)/Math.max(1e-12,a,b);
const weight=r=>r.state==='partial'?.45:1;
function validate(setting,names){
  if(setting===undefined)return;
  assert(record(setting)&&Object.keys(setting).every(k=>['mode','choices','layers','diodes','transfer'].includes(k))&&
    ['layers','diodes','transfer'].every(k=>[undefined,'off','auto'].includes(setting[k]))&&
    [undefined,'auto','off'].includes(setting.mode)&&(setting.choices===undefined||
    record(setting.choices)&&Object.entries(setting.choices).every(([name,car])=>
      names.includes(name)&&typeof car==='string'&&(car==='off'||own(library.cars,car)))),'无效的原车灯组匹配设置');
}
function locked(spec,k){
  if([spec.lamps,spec.lampSources,spec.lampAreas,spec.extraJoints,spec.lampPaths].some(t=>own(t,k)))return true;
  if(head(k)&&(own(spec.beamCenters,k.slice(10))||spec.headlampCores!=null))return true;
  if(/^indicator/.test(k)&&!['auto',undefined].includes(spec.turnCoverage?.[k]))return true;
  if(/^drlight/.test(k)&&spec.drlDensity!=null&&spec.drlDensity!==100)return true;
  return false;
}
function bits(word){let n=0;while(word){n++;word&=word-1}return n}
function overlap(a,b){
  let both=0,either=0;
  for(let i=0;i<8;i++){both+=bits(a[i]&b[i]);either+=bits(a[i]|b[i])}
  return both/Math.max(1,either);
}
// Weight shape, dimensions and depth separately. A flat rectangle should
// not win solely because both masks fill their own bounding boxes.
function score(t,g){
  const [w,d,h]=t.size,[x,y,z]=g.size,tc=t.center,gc=g.center;
  const rw=ratio(w,x),rh=ratio(h,z),aspect=ratio(w*z,h*x),area=ratio(t.area,g.area);
  if(tc[0]*gc[0]<=0||tc[1]*gc[1]<=0||rw<.33||rh<.29||aspect<.34||area<.105)return 0;
  const mask=overlap(t.mask,g.mask);
  if(mask<.34)return 0;
  let error=0,bands=0;
  for(let i=0;i<6;i++)if(t.curve[i]!=null&&g.curve[i]!=null){
    error+=Math.abs(t.curve[i]-g.curve[i]);bands++;
  }
  if(!bands)return 0;
  const profile=1/(1+7*error/bands),depth=ratio(.012+d,.012+y);
  const place=limit(1-Math.abs(tc[0]-gc[0])*.95-Math.abs(tc[1]-gc[1])*.27-Math.abs(tc[2]-gc[2])*.45);
  const cells=ratio(t.segments,g.segments);
  let s=32*mask+12*aspect+9*rw+8*rh+8*Math.sqrt(area)+10*profile+6*depth+7*place+8*Math.sqrt(cells);
  // The top two levels require agreement in multiple independent features.
  if(mask<.55||aspect<.55||rw<.5||rh<.46||cells<.22||area<.22||profile<.36)s=Math.min(s,74);
  if(mask<.78||Math.min(rw,rh)<.68||cells<.50||area<.5||profile<.62)s=Math.min(s,89);
  return Math.round(s);
}
function rank(k,t){
  return (byName.get(k)??[]).map(({car,group:g})=>({car,score:score(t,g),mask:g.mask}))
    .filter(c=>c.score>=60).sort((a,b)=>b.score-a.score).slice(0,3);
}
// A nearly mirrored pair should not pick two different lighting programmes
// because of a small tessellation difference. Never cross an approval band
// or second-guess an explicit choice to obtain this preference.
function pairReferences(groups,targets){
  for(const k of Object.keys(groups)){
    if(!/_l[fr]?$/.test(k))continue;
    const mate=k.replace(/_l([fr]?)$/,'_r$1'),a=groups[k],b=groups[mate];
    if(!active(a)||!active(b)||a.state==='selected'||a.state!==b.state||a.car===b.car)continue;
    const t=targets[k],u=targets[mate];
    if(!t||!u||Math.abs(t.center[0]+u.center[0])>.045||
      Math.abs(t.center[1]-u.center[1])>.045||Math.abs(t.center[2]-u.center[2])>.045||
      ratio(t.size[0],u.size[0])<.88||ratio(t.size[2],u.size[2])<.88)continue;
    const floor=a.state==='auto'?90:75;
    let best;
    for(const p of a.candidates){
      const q=b.candidates.find(x=>x.car===p.car);
      if(!q||Math.min(p.score,q.score)<floor||p.score<a.score-4||q.score<b.score-4)continue;
      if(!best||p.score+q.score>best.total)best={p,q,total:p.score+q.score};
    }
    if(best)for(const [row,pick] of [[a,best.p],[b,best.q]]){
      row.car=pick.car;row.score=pick.score;row.paired=true;
    }
  }
}
function blank(state,reason){return {state,reason,car:null,score:0,effects:[],candidates:[]}}
function decide(k,t,choice){
  const candidates=rank(k,t),pick=choice?candidates.find(c=>c.car===choice):candidates[0];
  const state=!pick?'fallback':choice?'selected':pick.score>=90?'auto':pick.score>=75?'partial':'review';
  const reason=!pick?(choice?'unavailable':'weak'):state==='review'?'review':'fit';
  return {...blank(state,reason),car:pick?.car??null,score:pick?.score??0,candidates,mask:t.mask};
}
function fail(r){
  r.state='fallback';r.reason='safety';r.car=null;r.score=0;r.effects=[];
}
// Project the relative focus onto an actual triangle. Never return the
// centroid of an empty ring, a point behind it or a point in a lens gap.
function focusPoint(fill,t,g,beam){
  const focus=g.focus?.length===3?g.focus.slice():[.5,.5,.5];
  if(beam?.origin)for(const j of [0,2]){
    const fraction=(beam.origin[j]-g.center[j])/g.size[j]+.5;
    if(fraction>=0&&fraction<=1)focus[j]=fraction;
  }
  const expected=t.center.map((v,j)=>v+t.size[j]*(focus[j]-.5));
  const {positions:p,indices:ix}=fill;
  let best=Infinity,point;
  for(let i=0;i<ix.length;i+=3){
    const a=xyz(p,ix[i]),b=xyz(p,ix[i+1]),c=xyz(p,ix[i+2]);
    const u=b[0]-a[0],v=b[2]-a[2],s=c[0]-a[0],w=c[2]-a[2],det=u*w-s*v;
    if(Math.abs(det)<1e-12)continue;
    const x=expected[0]-a[0],z=expected[2]-a[2],m=(x*w-z*s)/det,n=(z*u-x*v)/det;
    if(m>=0&&n>=0&&m+n<=1){
      const q=a.map((v,j)=>v*(1-m-n)+b[j]*m+c[j]*n);
      if(dist(q,expected)<best){point=q;best=dist(q,expected)}
    }
    for(const q of [a,b,c])if(dist(q,expected)<best){point=q;best=dist(q,expected)}
  }
  return valid(point)&&best<=Math.max(.006,Math.hypot(...t.size)*.32)**2?point:undefined;
}
// Estimate a station budget for a closed guide. Limits keep even a single
// bulb reference from turning a continuous control path into isolated dots.
function pathDensity(g,partial){
  const rate=limit(Math.round(g.n/Math.max(.01,2*(Math.hypot(g.size[0],g.size[1])+g.size[2]))),50,100);
  return Math.round(100+(rate-100)*(partial?.45:1));
}
function density(lamps,k,base=100){
  const r=lamps.match?.groups[k],g=ref(r,k);
  return g&&base===100?pathDensity(g,r.state==='partial'):base;
}
// Map coarse reference landmarks into the target frame. Path endpoints
// remain vertices of each target island, even on disconnected arrays.
function pathGuide(lamps,k,fill){
  const r=lamps.match?.groups[k],g=ref(r,k);
  if(!g)return;
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const i of fill.indices)for(let j=0;j<3;j++){
    const v=fill.positions[3*i+j];lo[j]=Math.min(lo[j],v);hi[j]=Math.max(hi[j],v);
  }
  const project=p=>lo.map((v,j)=>v+(hi[j]-v)*p[j]);
  const start=project(g.pathStart??g.focus??[.5,.5,.5]);
  const toward=g.pathNext&&project(g.pathNext);
  return curve=>{
    let seam=0;
    for(let j=1;j<curve.length;j++)if(dist(curve[j],start)<dist(curve[seam],start))seam=j;
    const reverse=!!toward&&dist(curve[(seam+curve.length-1)%curve.length],toward)<dist(curve[(seam+1)%curve.length],toward);
    return {seam,reverse};
  };
}
function beamAim(lamps,spec){
  if(spec.beamAim!==undefined)return spec.beamAim;
  if(lamps.photometry?.heads||lamps.photometry?.sharedHeads)return {pitch:0,yaw:0};
  const aim={pitch:0,yaw:0};
  for(const side of sides){
    const r=lamps.match?.groups['headlight_'+side],v=action(r)?.beamAim?.[side];
    // The native rig shares a frame between both projectors on each side.
    if(lamps.points['headlight_hi_'+side]?.length&&!active(lamps.match?.groups['headlight_hi_'+side]))continue;
    if(!v||![v.pitch,v.yaw].every(x=>Number.isFinite(x)&&Math.abs(x)<=12))continue;
    aim[side]={pitch:v.pitch*weight(r)||0,yaw:v.yaw*weight(r)||0};
  }
  return aim.l||aim.r?aim:undefined;
}

// A uniform target grid would discard the useful difference between a row
// of tiny outboard LEDs and a central cluster. Re-weight the farthest-point
// sampler by the reference's coarse 6 x 4 distribution. Keep all original
// triangles and UVs. Every address must have a referenced GLB vertex.
function resample(fill,t,g,r,one,capacity){
  const v=fill.positions,unique=new Map(),points=[],weights=[],sites=[];
  const focus=focusPoint(fill,t,g)??t.center;
  const cell=(p,k,n)=>limit(Math.floor(n*((p[k]-t.center[k])/t.size[k]+.5)),0,n-1);
  let first=0,closest=Infinity;
  for(const i of fill.indices){
    const p=xyz(v,i),key=p.map(x=>Math.round(x*1e6)).join('/');
    if(unique.has(key)||!valid(p))continue;
    const j=sites.length;
    unique.set(key,j);sites.push(p);
    if(dist(p,focus)<closest){closest=dist(p,focus);first=j}
    const n=g.distribution?.[cell(p,0,6)+cell(p,2,4)*6]??0;
    weights.push(1+limit(n*12,0,2)*weight(r));
  }
  if(!sites.length)return;
  const old=fill.points.length;
  const proposed=Math.max(t.segments,Math.round(g.density*Math.hypot(...t.size)));
  const budget=one?1:Math.min(2048,capacity,sites.length,Math.max(1,Math.round(
    old+(limit(proposed,Math.ceil(old*.5),Math.max(old+2,old*1.5))-old)*weight(r))));
  if(budget<1||sites.length*budget>4e6)return;
  const nearest=new Float64Array(sites.length).fill(Infinity),indices=new Uint16Array(sites.length);
  let next=first;
  while(points.length<budget){
    const p=sites[next];let best=0;
    for(let i=0;i<sites.length;i++){
      const d=dist(sites[i],p);
      if(d<nearest[i]){nearest[i]=d;indices[i]=points.length}
      if(nearest[i]*weights[i]>best){next=i;best=nearest[i]*weights[i]}
    }
    points.push(p);
    if(best<1e-12)break;
  }
  // A new set of stations must not leave a previously addressed island unlit.
  const gap=Math.max(.012,Math.hypot(...t.size)*.7/Math.sqrt(points.length));
  if(!one&&points.length<old&&fill.points.some(p=>!points.some(q=>dist(p,q)<=gap*gap)))return;
  const stations=Array(v.length/3).fill(0);
  for(const i of fill.indices){
    const j=unique.get(xyz(v,i).map(x=>Math.round(x*1e6)).join('/'));
    if(j===undefined)return;
    stations[i]=indices[j];
  }
  if(new Set(fill.indices.map(i=>stations[i])).size!==points.length)return;
  return {...fill,points,stations};
}
function make(lamps,spec,names,parts){
  validate(spec.lampMatch,names);
  const choices=spec.lampMatch?.choices??{},groups={},index=new Map(parts.map(p=>[p.id,p]));
  const disabled=spec.lampMatch?.mode==='off'||spec.lampStyle==='dots'||spec.lampOutput?.control==='single';
  const shapes=new Map(),targets={},measured=new Map();
  const stop=k=>disabled||choices[k]==='off'||locked(spec,k);
  for(const k of names)groups[k]=locked(spec,k)?blank('manual','manual'):
    stop(k)?blank('off','disabled'):blank('fallback','noSurface');
  lamps.match={version:1,count:cars.length,groups};
  // One primitive can contain both sides. Partition it before measuring a
  // pin-only fallback, without changing the geometry used by the old fitter.
  function surface(k){
    const f=lamps.fills?.[k];
    if(f&&!lamps.bulbs?.[k])return f;
    const optic=lamps.opticalCandidates?.[k]?.fit;
    if(optic)return optic;
    const id=lamps.surfaces?.[k],part=index.get(id);
    if(!part||part.sourceLens||part.lampDuplicate||part.indices.length>120000)return;
    const sign=/_l[rf]?$/.test(k)?-1:1,face=front(k)?1:-1,key=sign+':'+face+':'+id;
    if(!shapes.has(key)){
      const {positions:p,indices:ix}=part,out=[];
      for(let i=0;i<ix.length;i+=3){
        const a=3*ix[i],b=3*ix[i+1],c=3*ix[i+2];
        if(sign*(p[a]+p[b]+p[c])>0&&face*(p[a+1]+p[b+1]+p[c+1])>0)
          out.push(ix[i],ix[i+1],ix[i+2]);
      }
      shapes.set(key,{positions:p,indices:out});
    }
    return shapes.get(key);
  }
  function probe(k){
    if(stop(k)||lamps.sources[k]!=='model'||!lamps.parents[k]||!lamps.points[k]?.length)return;
    // A generated crop inside a running light is not a GLB projector.
    // Never infer a different road-beam origin from its synthetic cap.
    if(head(k)&&lamps.separation?.[k.at(-1)]?.mode==='split'){
      groups[k]=blank('fallback','incompatible');delete targets[k];return;
    }
    const f=surface(k);
    if(!f)return;
    if(!measured.has(f))measured.set(f,measure(f.positions,f.indices));
    const t=measured.get(f);
    if(!t||t.size[0]<.002||t.size[2]<.001||t.size[0]>1.6||t.size[2]>.8||t.size[1]>1.0||
      !valid(t.center)||((t.center[0]<0)!==/_l[rf]?$/.test(k))||((t.center[1]>0)!==front(k)))return;
    targets[k]=t;
    groups[k]=decide(k,t,choices[k]);
  }
  // The native switches operate on a pair. Change an automatic switch only
  // with agreeing reference evidence and compatible physical GLB mounts.
  function pair(prefix,suffix,field,value){
    return sides.every(s=>action(groups[prefix+s+suffix])?.[field]===value);
  }
  function heads(){
    if(![undefined,'auto'].includes(spec.headlampMode)||disabled)return;
    if(!sides.every(s=>{
      const lo='headlight_'+s,hi='headlight_hi_'+s;
      return !stop(lo)&&!stop(hi)&&lamps.opticalCandidates?.[lo]?.fit?.points?.length>=2&&
        lamps.opticalCandidates[lo]===lamps.opticalCandidates[hi];
    }))return;
    for(const s of sides){probe('headlight_'+s);probe('headlight_hi_'+s)}
    pairReferences(groups,targets);
    if(pair('headlight_','','sharedHigh',false)&&pair('headlight_hi_','','sharedHigh',false))return false;
  }
  function rear(plan,lighting){
    if(disabled||!plan.shared||![undefined,'auto'].includes(spec.rearLampMode))return plan;
    for(const s of sides){
      const a='taillight_'+s,b='brakelight_'+s;
      if(stop(a)||stop(b)||!lamps.surfaces[a]||!lamps.surfaces[b]||
        lamps.surfaces[a]===lamps.surfaces[b]||lamps.recognition?.[b]?.reason!=='dedicated')return plan;
      probe(a);probe(b);
    }
    pairReferences(groups,targets);
    if(pair('taillight_','','sharedBrake',false)&&sides.every(s=>active(groups['brakelight_'+s])))
      return require('./lamp-rear.cjs').plan({...lighting,rearLampMode:'separate'});
    return plan;
  }
  function sample(){
    for(const k of names){
      if(stop(k))continue;
      if(!lamps.points[k]?.length){
        const shared=(lamps.sharedHigh&&k.startsWith('headlight_hi_'))||
          (lamps.sharedBrake&&k.startsWith('brakelight_'));
        groups[k]=blank('fallback',shared?'shared':'noSurface');continue;
      }
      probe(k);
    }
    pairReferences(groups,targets);
  }
  function turns(){
    if(!sides.every(s=>!stop('indicator_'+s+'f')&&!stop('drlight_'+s+'f')))return;
    // An off-during-turn profile keeps the independent amber channel. Only
    // let the engine collapse compatible dual-colour guides otherwise.
    if(pair('drlight_','f','turnMode','off')&&sides.every(s=>lamps.points['indicator_'+s+'f']?.length&&
      lamps.surfaces['indicator_'+s+'f']===lamps.surfaces['drlight_'+s+'f']&&
      lamps.ribbon?.['drlight_'+s+'f']?.controlledFloor)){
      for(const s of sides)effect(groups['drlight_'+s+'f'],'independent');
      return false;
    }
  }
  function finish(){
    let free=16384-Object.values(lamps.points).reduce((n,a)=>n+a.length,0);
    for(const k of names){
      const r=groups[k],g=ref(r,k),a=action(r),t=targets[k];
      if(!g||!t)continue;
      const f=surface(k),side=k.at(-1),original=lamps.points[k],strip=lamps.strips?.[k];
      if(!original?.length){
        groups[k]=blank('fallback',lamps.daytimeIndicators&&/^indicator_[lr]f$/.test(k)?'shared':'noSurface');
        continue;
      }
      if(!f||!lamps.parents[k]){fail(r);continue}
      if(head(k)){
        if(lamps.separation?.[side]?.coreAligned&&k==='headlight_'+side){
          r.origin=lamps.separation[side].origin.slice();
        }else{
          const p=focusPoint(f,t,g,a?.beams?.[k]);
          if(p)r.origin=p;
        }
        if(r.origin)effect(r,'projection');
        if(k==='headlight_'+side&&spec.beamAim===undefined&&beamAim(lamps,spec)?.[side])effect(r,'aim');
        if(a?.sharedHigh===!!lamps.sharedHigh)effect(r,lamps.sharedHigh?'sharedHigh':'independent');
      }else{
        if(/^taillight/.test(k)&&a?.sharedBrake===!!lamps.sharedBrake)effect(r,lamps.sharedBrake?'sharedBrake':'independent');
        if(/^brakelight/.test(k)&&a?.sharedBrake===false&&!lamps.sharedBrake)effect(r,'independent');
        if(/^drlight/.test(k)&&lamps.daytimeIndicators&&a?.daytimeIndicators)effect(r,'daytimeIndicators');
        const path=lamps.ribbon?.[k];
        if(path&&path.mode!=='kept'){
          if(path.matchedPath)effect(r,'layout');
          if(density(lamps,k)!==100)effect(r,'density');
        }else if((strip||lamps.opticalFaces?.[k])&&lamps.fills?.[k]&&!path?.emitter){
          const next=resample(f,t,g,r,!!lamps.opticalFaces?.[k],free+original.length);
          if(next){
            free+=original.length-next.points.length;
            lamps.fills[k]=next;lamps.points[k]=next.points;
            if(strip){
              strip.stations=next.points.length;
              strip.interpolated=next.stations.some((v,i)=>i%3&&v!==next.stations[i-1]);
            }
            if(path)path.stations=path.sourceStations=next.points.length;
            effect(r,'layout');
            if(original.length!==next.points.length)effect(r,'density');
          }
        }else if(!lamps.fills?.[k]&&lamps.surfaces[k]&&original.length===1&&
          lamps.recognition?.[k]?.reason==='dedicated'){
          const p=focusPoint(f,t,g);
          if(p&&dist(p,original[0])<=.08**2){lamps.points[k]=[p];effect(r,'layout')}
        }
      }
      if(!r.effects.length)fail(r);
    }
    const aim=beamAim(lamps,spec);
    if(aim&&spec.beamAim===undefined)lamps.beamAim=aim;
  }
  return {heads,rear,sample,turns,finish};
}
function verify(lamps,spec,names){
  validate(spec.lampMatch,names);
  const report=lamps.match;
  if(!report){assert(spec.lampMatch===undefined,'missing stock lamp report');return}
  assert(report.version===1&&report.count===cars.length&&record(report.groups)&&
    Object.keys(report.groups).length===names.length,'invalid stock lamp report');
  for(const k of names){
    const r=report.groups[k],choice=spec.lampMatch?.choices?.[k];
    assert(record(r)&&Array.isArray(r.candidates)&&r.candidates.length<=3&&
      ['auto','partial','selected','fallback','review','manual','off'].includes(r.state),'invalid lamp match result');
    if(!active(r)){assert(!r.origin,'unexpected reference beam');continue}
    assert(spec.lampMatch?.mode!=='off'&&!locked(spec,k)&&ref(r,k)?.source==='mesh'&&
      r.candidates.some(c=>c.car===r.car&&c.score===r.score)&&Number.isInteger(r.score)&&r.score<=100&&
      (choice?r.state==='selected'&&choice===r.car&&r.score>=60:
        (r.state==='auto'?r.score>=90:r.state==='partial'&&r.score>=75&&r.score<90)),'changed lamp reference '+k);
    if(r.origin)assert(head(k)&&valid(r.origin)&&lamps.points[k]?.length&&
      lamps.points[k].some(p=>dist(r.origin,p)<1.5**2),'invalid fitted projection');
  }
}
module.exports={make,score,rank,validate,verify,beamAim,density,focusPoint,resample,pathGuide,pairReferences,locked,overlap};
