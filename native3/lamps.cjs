'use strict';
// All lamp coordinates are final vehicle metres (+X right, +Y front, +Z up).
// No source templates enter the standalone renderer or the point catalogue.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const diode=require('./diode-strip.cjs');
const tubeReadback=require('./lamp-tube-readback.cjs');
const lampTypes=Object.freeze(['headlight_l','headlight_r','headlight_hi_l','headlight_hi_r','brakelight_l','brakelight_r',
  'indicator_lf','indicator_rf','indicator_lr','indicator_rr','taillight_l','taillight_r','reversinglight_l','reversinglight_r']);
const sideTypes=['indicator_lm','indicator_rm'];
// Daytime controls need a selected surface, a fitted strip or explicit pins.
// Never give a missing DRL a synthetic location based on the body bounds.
const dayTypes=['drlight_lf','drlight_rf'];
const inputTypes=Object.freeze([...lampTypes,...dayTypes]);
const outputTypes=Object.freeze([...inputTypes,...sideTypes,'brakelight_m1']);
const typesFor=lamps=>outputTypes.filter(k=>lampTypes.includes(k)||
  (sideTypes.includes(k)?lamps.sideIndicators:Object.hasOwn(lamps.points,k)));
const axes=[0,1,2];
const front=name=>/^(?:headlight|drlight|indicator_[lr]f)/.test(name);
const left=name=>/_l[fr]?$/.test(name);
const corner=name=>(left(name)?'l':'r')+(front(name)?'f':'r');
const at=(v,i)=>[v[i*3],v[i*3+1],v[i*3+2]];
const delta=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
const average=list=>axes.map(k=>list.reduce((n,p)=>n+p[k],0)/list.length);
const {address}=require('./lamp-diodes.cjs');
const valid=p=>Array.isArray(p)&&p.length===3&&axes.every(k=>Number.isFinite(p[k])&&Math.abs(p[k])<=4);
const headlight=name=>/^headlight(?:_hi)?_[lr]$/.test(name);
function aimAngles(input={},nested=false){
  assert(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).every(k=>
    k==='pitch'||k==='yaw'||!nested&&(k==='l'||k==='r')),
    '前灯角度设置无效');
  const {pitch=0,yaw=0}=input;
  assert([pitch,yaw].every(n=>Number.isFinite(n)&&Math.abs(n)<=20),'前灯俯仰和外偏角须在 ±20° 内');
  // Existing projects use one symmetric frame. An optional per-side
  // override replaces that pair of angles on both emitters on that side.
  const result={pitch:pitch||0,yaw:yaw||0};
  for(const side of ['l','r'])if(Object.hasOwn(input,side)){
    assert(input[side]!==undefined,'前灯角度设置无效');
    result[side]=aimAngles(input[side],true);
  }
  return result;
}
// Match the original emitter frame in src/compiler/13-beams.js. Positive
// pitch raises both beams. Positive yaw spreads them away from the centre.
function basis(beamAim,side){
  assert(side==='l'||side==='r','前灯侧别无效');
  const angles=aimAngles(beamAim),{pitch,yaw}=angles[side]??angles;
  const p=pitch*Math.PI/180,y=(side==='l'?-1:1)*yaw*Math.PI/180;
  const right=[Math.cos(y),-Math.sin(y)||0,0];
  const forward=[Math.sin(y)*Math.cos(p)||0,Math.cos(y)*Math.cos(p),Math.sin(p)];
  return [right,forward,V.compiler.hinges.math.cross(right,forward)];
}
const direction=(beamAim,side)=>basis(beamAim,side)[1];
function centers(value={}){
  assert(value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.entries(value).every(([k,p])=>['l','r','hi_l','hi_r'].includes(k)&&valid(p)),'invalid beam projection center');
  return Object.fromEntries(Object.entries(value).map(([k,p])=>[k,p.slice()]));
}
function originFor(lamps,name){
  const optical=lamps.opticalFaces?.[name]?.origin;
  if(headlight(name)){
    const side=name.at(-1),r=lamps.separation?.[side];
    const matched=lamps.match?.groups[name]?.origin;
    if(name.startsWith('headlight_hi_'))return lamps.beamCenters?.['hi_'+side]??matched??r?.highOrigin??optical??average(lamps.points[name]);
    return lamps.beamCenters?.[side]??matched??r?.origin??optical??average(lamps.points[name]);
  }
  return optical??average(lamps.points[name]);
}
function validate(input,output=false){
  const types=output?outputTypes:inputTypes;
  assert(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).every(k=>types.includes(k)),
    '未知灯光类型');
  let n=0;
  for(const [name,points] of Object.entries(input)){
    assert(Array.isArray(points)&&points.length<=2048,'每组最多支持 2048 个灯点 '+name);
    for(const p of points)assert(valid(p),'灯点坐标须在 ±4 米内 '+name);
    n+=points.length;
  }
  assert(n<=16384,'全车灯点超过 16384 个');
}
// Keep the pre-0.13.2 bounds estimate for old bundles and ambiguous corners.
function estimate(bounds,name){
  const [x0,y0,z0,x1,y1,z1]=bounds;
  const dx=(x1-x0)*(name.startsWith('indicator')?.076:name.startsWith('reversing')?.21:.13);
  const dz=(z1-z0)*(front(name)?.45:name.startsWith('brake')?.57:.51);
  return [left(name)?x0+dx:x1-dx,front(name)?y1-.085:y0+.085,z0+dz];
}
function kind(p){
  const s=(p.name+' '+p.material+' '+(p.member||'')).toLowerCase().replace(/[ _-]/g,'');
  if(/chmsl|highmount(?:ed)?stop|thirdbrake|cent(?:er|re)brake|高位(?:制动|刹车)/.test(s))return 'centre';
  if(/sidemarker|siderepeater|sideblinker|侧标灯|侧转向/.test(s))return 'flank';
  if(/indicator|turnsignal|turnlight|blinker|转向灯/.test(s))return 'indicator';
  if(/highbeam|mainbeam|headlighthi|远光/.test(s))return 'headlight_hi';
  if(/lowbeam|dipped|近光/.test(s))return 'headlight';
  if(/reverse|reversing|backup|倒车/.test(s))return 'reversinglight';
  if(/foglamp|foglight|rear(?:red)?fog|frontfog|雾灯/.test(s))return 'fog';
  if(/brake|stoplight|stoplamp|刹车|制动灯/.test(s))return 'brakelight';
  if(/taillight|taillamp|rearlight|尾灯/.test(s))return 'taillight';
  if(/headlight|headlamp|frontlight|前灯|大灯/.test(s))return 'headlamp';
}
const candidate=p=>p.coverRole!=='exclude'&&p.coverRole!=='housing'&&p.coverRole!=='cover'&&(p.coverRole==='core'||(
  p.role==='车灯'&&!p.pane&&!p.nativePaint&&(!p.badgeUV||p.lampHousing)&&
  !/^wheel_|^mirror_/.test(p.link)&&(p.link!=='brakelight_m'||p.wideTail)&&
  !/housing|bracket|lightcase|lightglass|lampglass|dashboard|interior|platelight|灯壳|灯罩|仪表|牌照灯/i.test(p.name+' '+p.material)));
const emitting=p=>p.coverRole==='core'||p.lampEmitter||/emiss|led|emit|light[ _-]?(?:source|mask)|lmask|发光|灯芯/i.test(p.name+' '+p.material);
// A GLB can overlay a texture with a uniform grey dummy material named
// "Emissive". Rank the actual material inputs ahead of label hints.
const quality=p=>(p.lampEmitter?8:0)+(Number.isInteger(p.lampTexture)?4:0)+
  (Number.isInteger(p.imageIndex)&&p.uv?2:0)+(emitting(p)?1:0);
const equal=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const same=(p,q)=>p.link===q.link&&p.bone===q.bone&&p.doubleSided===q.doubleSided&&
  equal(p.indices,q.indices)&&equal(p.positions,q.positions)&&equal(p.normals,q.normals);
function planLayers(lamps,parts,joints={}){
  require('./lamp-lenses.cjs').mark(lamps,parts);
  const cases=parts.filter(p=>p.coverRole!=='exclude'&&(p.coverRole==='core'||p.role==='车灯'&&!p.pane&&!/^wheel_|^steering/.test(p.link)));
  const ids=new Set(Object.values(lamps.surfaces));
  const keep=cases.filter(p=>ids.has(p.id));
  for(const p of cases){
    p.lampHousing=true;p.paintable=false;
    if(ids.has(p.id)&&!p.sourceLens&&emitting(p))p.lampCore=true;
    if(p.coverRole!=='housing'&&!p.sourceLens&&!ids.has(p.id)&&keep.some(q=>quality(q)>quality(p)&&same(p,q)))p.lampDuplicate=true;
  }
  if(!keep.length)return;
  require('./lamp-lenses.cjs').markOpenings(parts,keep);
  const lenses={};
  for(const [name,id] of Object.entries(lamps.surfaces)){
    // Avoid an extra reflective copy of each rear LED strip on a separate
    // damage anchor. Imported covers were marked above and keep their case.
    if(!front(name))continue;
    const c=cases.find(p=>p.id===id);
    if(!c||!lamps.parents[name]||Object.hasOwn(joints,name+'_glass'))continue;
    if(cases.some(p=>p.sourceLens&&p.bounds&&lamps.points[name].some(q=>
      q.every((x,k)=>x>=p.bounds[k]-.045&&x<=p.bounds[k+3]+.045))))continue;
    // Fit a clear outer surface only over an actual, visible lamp. Don't
    // introduce a lens on an estimated or point-only installation.
    if(c.alphaMode==='BLEND'||c.lampEmitter||cases.some(p=>p.lampDuplicate&&p.link===c.link))
      lenses[name]=name+'_glass';
  }
  lamps.layered=true;lamps.lenses=lenses;
}
// Some exporters put a second material on the exact same lamp triangles.
// Both become opaque draws in the new shader, so the static copy could
// completely mask the controlled one. Remove only a proven duplicate in
// the render list. A real lens, reversed inside face or a different joint
// must remain, as must both source meshes in physics and saved settings.
function visible(lamps,parts){
  if(!lamps)return parts;
  if(lamps.layered)return parts.filter(p=>!p.lampDuplicate);
  const ids=new Set(Object.values(lamps.surfaces));
  const active=parts.filter(p=>ids.has(p.id)&&candidate(p)&&emitting(p));
  if(!active.length)return parts;
  return parts.filter(p=>ids.has(p.id)||p.role!=='车灯'||p.pane||p.nativePaint||p.badgeUV||emitting(p)||
    !active.some(q=>same(p,q)));
}
function gather({parts,bounds},named,context){
  const groups={lf:[],rf:[],lr:[],rr:[]};
  const sx=(bounds[3]-bounds[0])*.07,sy=(bounds[4]-bounds[1])*.18;
  for(const p of parts){
    const unclassified=named?.has(p.id)&&p.role==='其他'&&!p.coverRole&&!p.pane&&!p.mirrorLens&&
      p.alphaMode!=='BLEND'&&!/^(?:wheel_|steering|mirror_|window_|windscreen|plate_|seat_)/.test(p.link);
    if(!candidate(p)&&!unclassified||require('./lamp-lenses.cjs').isLens(p,bounds))continue;
    const label=context?.label(p)??(p.name+' '+p.material);
    // A specific child action beats a generic parent assembly. Conversely
    // an anonymous primitive may inherit its dedicated parent's function.
    const local=kind(p)??(p.amberSignal?'indicator':undefined),inherited=context&&kind({name:label,material:''});
    const byRole=(!local||local==='headlamp'||local==='taillight')?inherited??local:local;
    if(context?.ambiguous.has(p)&&(!byRole||byRole==='headlamp'||byRole==='taillight'))continue;
    // Transparent shells and structural trim often inherit the name of the
    // assembly. The inherited label is not an instruction to light them.
    if(!p.lampEmitter&&!Number.isInteger(p.lampTexture)&&p.coverRole!=='core'&&!p.edit?.role){
      const names=label.toLowerCase().replace(/[ ._-]/g,'');
      if(/(?:light|lamp)(?:cover|mount|fastener|bracket|housing|case|glass)|灯罩|灯座|灯壳/.test(names))continue;
      if(/(?:plastic|trim|bezel)/.test(names)&&/(?:grid|ring|grille|screw|fastener)/.test(names)&&
        !/(?:led|emiss|lightguide|halo|angel.?eye)/.test(names))continue;
    }
    const emissive=quality(p)-(/backfac|platelamp|plate[_ -]?light/i.test(label)?28:0);
    // Compare emitting area in a front projection, independent of mesh
    // tessellation. Reserve tiny accent strips for secondary functions.
    const areas={lf:0,rf:0,lr:0,rr:0};
    for(let i=0;i<p.indices.length;i+=3){
      const [a,b,c]=axes.map(k=>at(p.positions,p.indices[i+k]));
      const corner=(a[0]+b[0]+c[0]<0?'l':'r')+(a[1]+b[1]+c[1]>0?'f':'r');
      areas[corner]+=Math.abs((b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]))*.5;
    }
    const used=new Uint8Array(p.positions.length/3);
    for(const i of p.indices){
      if(used[i])continue;
      used[i]=1;
      const q=at(p.positions,i);
      if(Math.abs(q[0])<sx||Math.abs(q[1])<sy)continue;
      const side=(q[0]<0?'l':'r')+(q[1]>0?'f':'r');
      groups[side].push({q,id:p.id,emissive,byRole,core:p.coverRole==='core',link:p.link,area:areas[side]});
    }
  }
  return groups;
}
const lateral={headlight:.68,headlight_hi:.35,indicator:.93,brakelight:.53,taillight:.77,reversinglight:.18};
const height={headlight:.45,headlight_hi:.55,indicator:.54,brakelight:.63,taillight:.4,reversinglight:.34};
// Select a referenced point, not the centre of an empty bounding box.
// Prefer dedicated emitters over generic lenses and avoid assigning two
// functions to the same point when the GLB contains a shared LED strip.
function choose(name,group,used,taken){
  const role=name.replace(/_[lr][fr]?$/,'');
  const general=front(name)?'headlamp':'taillight';
  const score=p=>(p.byRole===role?40:p.byRole===general?24:!p.byRole?16:p.byRole==='fog'?-4:0)+p.emissive+
    (p.core&&(p.byRole===role||p.byRole===general||!p.byRole)?60:0);
  let best=-1;
  for(const p of group)best=Math.max(best,score(p));
  const items=group.filter(p=>score(p)===best);
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const {q} of items)for(const k of axes){
    lo[k]=Math.min(lo[k],q[k]);hi[k]=Math.max(hi[k],q[k]);
  }
  const target=[left(name)?1-lateral[role]:lateral[role],front(name)?.78:.22,height[role]];
  const largest=headlight(name)?items.reduce((n,p)=>Math.max(n,p.area),0):0;
  let pick,dist=Infinity;
  for(const p of items){
    let d=taken.has(p.id)?3:0;
    if(largest>0)d+=1.5*(1-p.area/largest);
    for(const k of axes){
      const span=hi[k]-lo[k];
      d+=((p.q[k]-lo[k]-target[k]*span)/Math.max(.015,span))**2*(k===1?.32:1);
    }
    if(used.some(q=>delta(q,p.q)<.009**2))d+=4;
    if(d<dist){dist=d;pick=p}
  }
  used.push(pick.q);taken.add(pick.id);return pick;
}
function resolve(m,overrides={},joints={},beamAim,beamCenters,discovery){
  validate(overrides);
  const named=discovery&&new Set(m.parts.filter(require('./lamp-separation.cjs').dayPart).map(p=>p.id));
  const context=require('./lamp-context.cjs').create(m);
  const groups=gather(m,named,context),used=[],taken={},points={},sources={},parents={},surfaces={};
  const mounts=new Set((m.children||[]).filter(c=>c.role==='lamp').map(c=>c.name));
  if(discovery){
    const shells=new Set(m.parts.filter(p=>p.coverRole!=='core'&&/housing|bracket|外壳|灯框|支架/i.test(p.name+' '+p.material)).map(p=>p.id));
    for(const side of ['lf','rf']){
      const group=groups[side],day=group.filter(p=>named.has(p.id));
      const separate=group.filter(p=>!named.has(p.id)&&!shells.has(p.id));
      if(day.length&&separate.some(p=>!p.byRole||p.byRole.startsWith('head')||p.core)){
        groups[side]=separate;
        discovery[side[0]].day=choose('headlight_'+side[0],day,[],new Set());
      }
    }
  }
  const recognition={},opticalCandidates={},select=require('./lamp-recognition.cjs').prepare(m,groups,context);
  for(const name of lampTypes){
    const side=corner(name),custom=Object.hasOwn(overrides,name);
    const {group,optic,reason,confidence,review}=select(name,side,custom);
    const hit=optic||(group?.length?choose(name,group,used,taken[side]??=new Set()):null);
    if(discovery&&hit&&!optic&&/^headlight_[lr]$/.test(name))discovery[name.at(-1)].main=hit;
    // A geometric centre is a point source. Do not consume the whole
    // covering primitive, which may also contain other lights or glass.
    const list=custom?overrides[name].map(p=>p.slice()):optic?(optic.sites?.length?optic.sites:[optic]).map(p=>p.q.slice()):
      hit?[hit.q]:!m.model&&!groups[side].length?[estimate(m.bounds,name)]:[];
    if(!custom&&optic)opticalCandidates[name]=optic;
    if(!custom){
      const cluster=optic?.reason==='cluster';
      const lensIds=cluster?[...new Set([optic.lensId,...optic.sites.map(s=>s.lensId)].filter(Boolean))]:[];
      recognition[name]={reason,confidence,...(hit?{id:hit.id}:{}),...(optic?{optical:true}:{}),
        ...(optic?.lensId?{lensId:optic.lensId}:{}),...(cluster?{cells:optic.sites.length,lensIds,...(optic.separateBar?{separateBar:true}:{})}:{}),
        ...(review||cluster?{review:true}:{}),...(!list.length?{missing:true}:{})};
    }
    points[name]=list;
    sources[name]=!list.length?'off':custom?'manual':hit?'model':'estimated';
    if(!list.length)continue;
    // Existing custom joints are owned by the author. Avoid inserting a
    // second bone with the same key and leave that legacy mesh untouched.
    if(joints&&Object.hasOwn(joints,name)){
      parents[name]=null;
      continue;
    }
    const lens=optic?.lensId&&m.parts.find(p=>p.id===optic.lensId);
    const link=lens&&mounts.has(lens.link)?lens.link:hit?.link;
    const owner=hit&&mounts.has(link)&&list.every(q=>delta(q,hit.q)<.65**2)?link:'chassis';
    parents[name]=owner;
    if(hit&&!optic)surfaces[name]=hit.id;
  }
  if(discovery)for(const d of Object.values(discovery))for(const hit of [d.main,d.day])
    if(hit)hit.parent=mounts.has(hit.link)?hit.link:'chassis';
  for(const name of dayTypes)if(Object.hasOwn(overrides,name)){
    assert(!Object.hasOwn(joints??{},name),'daytime light joint already assigned');
    const list=points[name]=overrides[name].map(q=>q.slice());
    sources[name]=list.length?'manual':'off';
    if(list.length){
      const housing='headlightcase_'+name.slice(-2);
      parents[name]=mounts.has(housing)&&list.every(q=>groups[corner(name)].some(hit=>
        hit.link===housing&&delta(q,hit.q)<.65**2))?housing:'chassis';
    }
  }
  validate(points);
  const result={points,sources,parents,surfaces,recognition,...(beamAim===undefined?{}:{beamAim:aimAngles(beamAim)}),
    ...(beamCenters===undefined?{}:{beamCenters:centers(beamCenters)})};
  Object.defineProperty(result,'opticalCandidates',{value:opticalCandidates,configurable:true});
  return result;
}
const detect=m=>resolve(m);
// Keep the editable selection and its original anchors in the project.
// A per-function list of emitters overrides them only at generation time.
// In particular [] is an explicit off switch, not a request for detection.
function sourceRecipe(spec){
  const exact=spec.lampSources;
  if(exact===undefined)return spec;
  validate(exact);
  if(spec.lamps!==undefined)validate(spec.lamps);
  const lamps={...spec.lamps,...exact};
  validate(lamps);
  const areas=spec.lampAreas;
  assert(areas===undefined||areas&&typeof areas==='object'&&!Array.isArray(areas),'无效的灯光选区');
  const lampAreas={...areas};
  for(const name of Object.keys(exact)){
    assert(!Object.hasOwn(spec.extraJoints??{},name),'灯光关节已被占用 '+name);
    delete lampAreas[name];
  }
  return {...spec,lamps,lampAreas:Object.keys(lampAreas).length?lampAreas:undefined};
}
function sourceKeys(spec,shared){
  return new Set(Object.keys(spec.lampSources??{}).map(name=>
    shared?name.replace(/^brakelight_/,'taillight_'):name));
}
// The saved recipe contains overrides only. A missing control means auto,
// while [] must still suppress the automatically detected group on replay.
// Automatic turn crops on one shared guide must not shadow that guide.
// A dedicated signal, an explicit edit, or a disjoint island stays separate.
function combineIndicators(lamps,spec){
  const sides=['l','r'],modes=require('./definitions-lights.cjs').turnModes(lamps);
  for(const side of sides){
    const turn='indicator_'+side+'f',day='drlight_'+side+'f';
    if(spec.drlSurface!=='switched'||modes[side]!=='off'||lamps.sources[turn]!=='model'||
        !lamps.ribbon?.[day]?.controlledFloor||lamps.ribbon[turn]||!lamps.strips?.[turn]||
        lamps.surfaces[day]!==lamps.surfaces[turn]||!lamps.points['headlight_'+side]?.length||
        (spec.turnCoverage?.[turn]??'auto')!=='auto'||
        [spec.lamps,spec.lampAreas,spec.lampSources,spec.extraJoints,spec.lampPaths].some(m=>Object.hasOwn(m??{},turn)))return;
  }
  lamps.daytimeIndicators=true;
  for(const side of sides){
    const turn='indicator_'+side+'f',day='drlight_'+side+'f';
    lamps.sources[turn]='off';lamps.points[turn]=[];
    for(const m of [lamps.parents,lamps.surfaces,lamps.strips,lamps.fills,lamps.lenses,lamps.bulbs])
      if(m)delete m[turn];
    if(lamps.sideIndicators)lamps.sideIndicators['indicator_'+side+'m'].origin=day;
  }
}
function verifySettings(lamps,spec){
  require('./lamp-fitted.cjs').verify(lamps,spec);
  const {extraJoints={},lampStyle}=spec;
  const matcher=require('./lamp-match.cjs');
  matcher.verify(lamps,spec,inputTypes);
  require('./lamp-layers.cjs').verify(lamps,spec);
  const beamAim=matcher.beamAim(lamps,spec);
  const effective=sourceRecipe(spec);
  const automatic=lamps.match&&[undefined,'auto'].includes(spec.rearLampMode);
  const recipe=lamps.rearLampMode===undefined?effective:require('./lamp-rear.cjs').plan(
    automatic?{...effective,rearLampMode:lamps.rearLampMode}:effective);
  const exact=sourceKeys(spec,recipe.shared);
  const {lamps:custom={},lampAreas={}}=recipe;
  if(lamps.rearLampMode!==undefined){
    assert.equal(recipe.mode,lamps.rearLampMode,'changed rear light mode');
    assert.equal(recipe.shared&&['l','r'].some(s=>lamps.points['taillight_'+s].length>0),!!lamps.sharedBrake,'changed brake light binding');
    if(recipe.shared)for(const side of ['l','r']){
      const key='taillight_'+side;
      assert.equal(lamps.points['brakelight_'+side].length,0,'duplicate brake light');
      assert.deepEqual(lamps.areas?.[key]?.pins,recipe.pins[key],'changed rear light pins');
    }
  }else assert(spec.rearLampMode===undefined&&!lamps.sharedBrake,'missing rear light mode');
  if(lamps.style!==undefined||lampStyle!==undefined)
    assert.equal(lamps.style,require('./lamp-style.cjs').styleOf(lampStyle),'changed lamp style');
  validate(custom);
  const ignored=k=>lamps.sharedHigh&&spec.headlampMode==='shared'&&k.startsWith('headlight_hi_');
  assert.deepEqual(Object.keys(lampAreas).filter(k=>!ignored(k)).sort(),Object.keys(lamps.areas??{}).sort(),'changed lamp area keys');
  assert.deepEqual(aimAngles(beamAim),aimAngles(lamps.beamAim),'changed headlight aim');
  assert.deepEqual(centers(spec.beamCenters),centers(lamps.beamCenters),'changed beam projection center');
  require('./lamp-strips.cjs').verifyOptions(lamps,spec);
  require('./lamp-separation.cjs').verify(lamps,spec);
  require('./lamp-ribbon.cjs').verify(lamps,spec);
  require('./lamp-lenses.cjs').verifySettings(lamps,spec);
  if(lamps.sharedHigh)for(const side of ['l','r']){
    const low='headlight_'+side,hi='headlight_hi_'+side;
    const explicit=spec.headlampMode==='shared';
    assert(lamps.sources[hi]==='shared'&&!lamps.points[hi].length&&lamps.points[low].length&&
      !Object.hasOwn(extraJoints,hi)&&!Object.hasOwn(extraJoints,low)&&
      (explicit?custom[hi]?.length!==0:lamps.style==='surface'&&lamps.sources[low]==='model'&&
        (lamps.strips?.[low]||lamps.recognition?.[low]?.optical&&lamps.recognition?.[hi]?.optical)&&!Object.hasOwn(custom,hi)),'invalid combined high beam');
  }
  if(lamps.daytimeIndicators!==undefined){
    assert(lamps.daytimeIndicators===true&&spec.drlSurface==='switched'&&lamps.optics==='native','wrong daytime indicator mode');
    for(const side of ['l','r']){
      const k='indicator_'+side+'f',day='drlight_'+side+'f';
      assert(!custom[k]&&!exact.has(k)&&!lamps.points[k].length&&lamps.sources[k]==='off'&&
        !lamps.parents[k]&&!lamps.strips[k]&&lamps.ribbon?.[day]?.controlledFloor&&
        lamps.points['headlight_'+side].length&&(spec.turnCoverage?.[k]??'auto')==='auto','invalid integrated turn signal');
    }
  }
  if(lamps.sideIndicators)for(const name of sideTypes){
    const side=lamps.sideIndicators[name],origin=lamps.daytimeIndicators?'drlight_'+name.at(-2)+'f':name.slice(0,-1)+'f';
    assert(side?.origin===origin&&side.stations===lamps.points[name]?.length&&side.stations>0&&
      lamps.sources[name]==='side'&&lamps.parents[name]===lamps.parents[origin]&&
      lamps.points[origin].length&&!Object.hasOwn(extraJoints,name)&&!exact.has(origin),'invalid side indicator');
  }
  for(const name of inputTypes){
    if(lamps.daytimeIndicators&&/^indicator_[lr]f$/.test(name))continue;
    if(dayTypes.includes(name)&&!Object.hasOwn(custom,name)&&!Object.hasOwn(lampAreas,name)&&
        !lamps.separation?.[name.at(-2)]?.automaticDay){
      assert(!Object.hasOwn(lamps.points,name),'unexpected daytime lights');
      continue;
    }
    if(lamps.sharedHigh&&spec.headlampMode==='shared'&&name.startsWith('headlight_hi_'))continue;
    const manual=Object.hasOwn(custom,name),list=lamps.points[name],source=lamps.sources[name];
    if(source==='area'||Object.hasOwn(lampAreas,name)){
      assert(source==='area'&&!manual&&list.length===lamps.areas[name].stations&&list.length>0,'invalid lamp area');
      assert.deepEqual(lampAreas[name],lamps.areas[name].selection,'changed lamp area');
    }
    if(source==='off'&&lamps.recognition?.[name]?.missing){
      assert(!manual||recipe.automatic?.includes(name.at(-1))&&name.startsWith('brakelight_'),'changed lamp setting '+name);
      assert(!list.length&&!lamps.parents[name]&&!lamps.surfaces[name],'unresolved light has geometry');
      continue;
    }
    assert.equal(manual,source==='manual'||source==='off','changed lamp setting '+name);
    const strip=lamps.strips?.[name],anchors=strip?.anchors??list;
    if(exact.has(name))assert(!strip&&(source==='area'||!list.length||lamps.bulbs?.[name]),'changed explicit light sources '+name);
    if(strip){
      assert((source==='model'||source==='manual')&&strip.stations===list.length&&list.length>=(lamps.style?1:6)&&
        lamps.surfaces[name]&&anchors.length>0&&anchors.length<=32,'invalid lamp strip');
      validate({[name]:anchors});
    }
    if(manual)assert(custom[name].length===anchors.length&&custom[name].every((p,i)=>p.every((v,k)=>v===anchors[i][k])),
      'changed lamp points '+name);
    if(list.length)assert.equal(lamps.parents[name]===null,Object.hasOwn(extraJoints??{},name),'changed lamp joint '+name);
  }
}
function append(bone,lamps,parent='chassis'){
  const aim=aimAngles(lamps.beamAim);
  for(const name of typesFor(lamps))if(lamps.parents[name]===parent){
    const position=originFor(lamps,name).slice(),props={lampControl:true};
    // Orient the emitter leaf only. The rig writer emits its matching
    // inverse bind. All lamp faces stay in vehicle space and the damage
    // housing remains the unchanged owner of the collision shape.
    const angles=aim[name.at(-1)]??aim;
    if(headlight(name)&&(angles.pitch||angles.yaw)){
      const {matrix,quat}=V.compiler.hinges.math;
      props.rotation=quat(matrix(basis(aim,name.at(-1)),position));
    }
    bone(name,position,parent,props);
    if(lamps.lenses?.[name])bone(lamps.lenses[name],position.slice(),name,{lampLens:true,...(props.rotation?{rotation:props.rotation}: {})});
  }
}
// Reserve a small centre triangle for each active model/manual station
// before simplifying the source. Rebound faces reuse existing triangles.
function budget(lamps){
  let n=0;
  for(const name of Object.keys(lamps?.lenses??{}))
    n+=lamps.ribbon?.[name]?.coverFaces??lamps.strips?.[name]?.faces??lamps.areas?.[name]?.faces??0;
  if(lamps)for(const name of typesFor(lamps)){
    if(lamps.ribbon?.[name]?.emitter==='tube')n+=lamps.ribbon[name].wallFaces;
    if(lamps.parents[name]&&lamps.sources[name]!=='estimated')n+=lamps.areas?.[name]?.faces??lamps.strips?.[name]?.faces??lamps.sideIndicators?.[name]?.faces??lamps.opticalFaces?.[name]?.faces??lamps.bulbs?.[name]?.faces??lamps.points[name].length;
  }
  return [n,3*n];
}
// Keep the original topology and material groups. Rebind nearby emitter
// triangles to their control joint after simplification. Each point has one
// small, black-at-rest centre triangle so its exact address survives both
// mid layers and manual placements on unlabelled body meshes.
function lensPositions(name,fill){
  if(fill.tube?.cover)return fill.tube.cover.positions;
  // Shared indicators sit 1.5 mm ahead of the main emitter. Keep the
  // auxiliary cover another millimetre outside that plane.
  const outer=fill.positions.slice(),n=fill.normals,clearance=.0025;
  if(fill.coverDirection){
    for(let i=0;i<outer.length;i++)outer[i]+=fill.coverDirection[i%3]*clearance;
    return outer;
  }
  for(let i=0;i<outer.length;i+=3){
    if(n&&Math.hypot(n[i],n[i+1],n[i+2])>.9){
      for(let k=0;k<3;k++)outer[i+k]+=clearance*n[i+k];
    }else outer[i+1]+=(front(name)?1:-1)*clearance;
  }
  return outer;
}
function sections(lamps,bones,source,diodeStrip=false){
  if(!lamps)return source;
  const output=[],rows=[],byId=new Map();
  function emit(light){
    if(lamps.surfaceUV==='mapped')light.surfaceUV='mapped';
    output.push(light);
  }
  for(const name of typesFor(lamps)){
    const key=lamps.parents[name],points=lamps.points[name];
    if(!key||lamps.sources[name]==='estimated')continue;
    const bone=bones.findIndex(b=>b.name===name);
    assert(bone>0&&bones[bone].lampControl,'缺少灯光关节 '+name);
    if(lamps.fills?.[name]){
      const fill=lamps.fills[name],section=require('./lamp-areas.cjs').section;
      const light=section(name,diodeStrip&&fill.aperture||fill,bone,address);
      if(fill.cellPower&&!fill.aperture)Object.assign(light,{cellPower:fill.cellPower,cellIds:fill.cellIds});
      // Carry the optical insert through the ordinary vertex remapper.
      // Negative addresses exist only in the working array, never in UV15.
      const insert=lamps.strips?.[name]?.projectorFaces;
      if(insert){
        assert(/^headlight_[lr]$/.test(name)&&points.length===1&&insert*3<light.lampU.length);
        for(let i=light.lampU.length-insert*3;i<light.lampU.length;i++)light.lampU[i]=-4096;
      }
      const {tube}=fill;
      if(tube){
        light.tubeFloor=true;
        if(diodeStrip&&diode.separateFloor(lamps.ribbon[name]))light.diodeStrip=true;
        if(diodeStrip&&lamps.ribbon[name].ledFloor)light.ledFloor=true;
      }
      if(diodeStrip&&lamps.ribbon?.[name]?.emitter==='diode')light.diodeStrip=true;
      emit(light);
      if(tube){
        const wall=section(name,{...tube.walls,points},bone,address);
        wall.tubeWall=true;wall.id='@wall/'+name;
        emit(wall);
      }
      const glass=lamps.lenses?.[name];
      if(glass){
        const outer=lensPositions(name,fill),cover=tube?.cover??light;
        assert(!tube||tube.cover,'missing tube cover '+name);
        output.push({id:'@lens/'+name,name:glass,link:glass,bone:bones.findIndex(b=>b.name===glass),
          role:'车灯',paintable:false,lampLens:true,positions:outer,normals:cover.normals,
          indices:cover.indices,lampUV:cover.lampUV,...(tube?{tubeCover:true}:{})});
      }
      // Keep the previous control boundaries for other functions sharing
      // this mesh. Removing an anchor would make reverse or turn controls
      // claim the entire strip now occupied by the running light.
      const strip=lamps.strips?.[name],id=lamps.surfaces[name];
      if(strip){
        if(!byId.has(id))byId.set(id,[]);
        for(const q of strip.anchors)byId.get(id).push({q,row:{name,reserved:true}});
      }
      continue;
    }
    const row={bone,name,positions:[],normals:[],indices:[],u:[],uv:[]};
    rows.push(row);
    const id=lamps.surfaces[name],face=front(name)?1:-1;
    for(const [j,q] of points.entries()){
      const u=address(j,points.length),size=id?.0015:.004;
      const [x,y,z]=q,dx=x>0?-size:size,dz=z>0?-size:size;
      const k=row.u.length,reverse=dx*dz*face>0;
      row.positions.push(...q,x+dx,y,z,x,y,z+dz);
      row.normals.push(0,face,0,0,face,0,0,face,0);
      row.indices.push(k,k+(reverse?2:1),k+(reverse?1:2));
      row.u.push(u,u,u);
      row.uv.push(.5,.5,.52,.5,.5,.52);
      if(id){
        if(!byId.has(id))byId.set(id,[]);
        byId.get(id).push({q,u,row});
      }
    }
  }
  const max=.105;
  for(const p of source){
    const entries=byId.get(p.id);
    if(!entries||!candidate(p)){output.push(p);continue}
    // Long curved LED strips can extend well beyond one point's radius.
    // Only expand automatic coverage within a single emitting primitive.
    const strip=emitting(p)?entries.filter(a=>lamps.sources[a.row.name]==='model'):[];
    // Bound neighbourhood work for hand-authored high density arrays.
    const buckets=new Map(),key=(x,y,z)=>x+128*y+16384*z,cell=x=>Math.floor(x/max);
    for(const a of entries){
      const i=key(...a.q.map(cell));
      if(!buckets.has(i))buckets.set(i,[]);
      buckets.get(i).push(a);
    }
    function closest(q){
      const [x,y,z]=q.map(cell);
      let best=max**2,hit;
      for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++)for(let k=z-1;k<=z+1;k++){
        const list=buckets.get(key(i,j,k));
        if(!list)continue;
        for(const a of list){
          const d=delta(a.q,q);
          if(d<best){hit=a;best=d}
        }
      }
      if(!hit&&strip.length){
        best=.6**2;
        for(const a of strip){
          if(q[0]*a.q[0]<0||q[1]*a.q[1]<0)continue;
          const d=delta(a.q,q);
          if(d<best){hit=a;best=d}
        }
      }
      return hit;
    }
    const ids=p.indices,keep=[],remap=new Map();
    for(let i=0;i<ids.length;i+=3){
      const tri=[ids[i],ids[i+1],ids[i+2]];
      // Leave the case with an original face even on a model that has no
      // separate opaque housing. Preserve the physical owner and readback.
      const hit=i||lamps.layered?closest(average(tri.map(j=>at(p.positions,j)))):null;
      if(!hit||hit.row.reserved){keep.push(...tri);continue}
      const {row,u}=hit;
      for(const j of tri){
        const key=j*8193+u,cache=remap.get(row)||new Map();
        if(!cache.has(key)){
          cache.set(key,row.u.length);remap.set(row,cache);
          const position=at(p.positions,j);
          if(lamps.layered)position[1]+=(front(row.name)?1:-1)*.0015;
          row.positions.push(...position);
          row.normals.push(...at(p.normals,j));
          row.uv.push(...surfaceUV(p,j));
          row.u.push(u);
        }
        row.indices.push(cache.get(key));
      }
    }
    output.push(lamps.layered||keep.length===ids.length?p:{...p,indices:new Uint32Array(keep)});
  }
  for(const {name,bone,positions,normals,indices,u,uv} of rows){
    const light={id:'@light/'+name,name,link:name,bone,role:'车灯',paintable:false,
      positions:new Float32Array(positions),normals:new Float32Array(normals),indices:new Uint32Array(indices),
      lampName:name,lampUV:new Float32Array(uv),lampU:new Int16Array(u)};
    emit(light);
    const glass=lamps.lenses?.[name],start=lamps.points[name].length*3;
    if(glass&&indices.length>start){
      const outer=light.positions.slice();
      for(let i=1;i<outer.length;i+=3)outer[i]+=(front(name)?1:-1)*.0015;
      output.push({id:'@lens/'+name,name:glass,link:glass,bone:bones.findIndex(b=>b.name===glass),
        role:'车灯',paintable:false,lampLens:true,positions:outer,normals:light.normals,
        indices:light.indices.slice(start),lampUV:light.lampUV});
    }
  }
  return output;
}
function surfaceUV(part,j){
  const src=part.lampUV??part.uv;
  if(src&&Number.isFinite(src[j*2])&&Number.isFinite(src[j*2+1]))
    return [src[j*2],src[j*2+1]].map(v=>Math.abs(v)<3.99?v:v-Math.floor(v));
  const p=part.positions;
  return [.5+p[j*3]/9,.5-p[j*3+2]/9];
}
function applySurface(vb,part){
  const d=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.byteLength);
  const uv=vb.lanes.find(x=>x.ch===3);
  assert(uv?.width===4,'missing lamp UV channel');
  for(let i=0;i<vb.count;i++){
    let [u,v]=surfaceUV(part,i).map(x=>Math.round(x*8192));
    const ptr=uv.start+i*4;
    d.setInt16(ptr,u,true);d.setInt16(ptr+2,v,true);
  }
}
// Exterior selector 11 and UV15=(station,1) match the native lamp shader.
// The address is local to one control, never the global PSIN offset.
function apply(vb,part,level,record){
  const bytes=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.byteLength);
  // Channel 13's high byte is 2 on most stock addressed running lights,
  // including white DRLs. Preserve the old selector on bulbs and old layouts.
  const primary=record?.emitter!=='uv15'&&record?.emitter!=='tube'&&
    /^(?:headlight|drlight|reversinglight)/.test(part.lampName);
  const lanes={1:0x0b000000,3:0,4:0x20000000,12:0x3f808000,
    13:(primary?0x01000000:0x02000000)|(level==='hi'?0xffff:0xff),14:0x20000000,15:0x20000000};
  for(const {ch,start,width} of vb.lanes){
    if(!Object.hasOwn(lanes,ch))continue;
    assert(width===4,'invalid lamp channel');
    for(let i=0;i<vb.count;i++)bytes.setUint32(start+4*i,lanes[ch]+(ch===15?Math.abs(part.lampU[i]):0),true);
  }
  applySurface(vb,part);
  if(part.cellPower)require('./lamp-radiance.cjs').apply(vb,part,level);
  if(part.tubeFloor&&record?.controlledFloor){
    // A fully addressed daytime face uses the narrow 03b lamp band,
    // not the wide UV band of the unaddressed 296/5a passes.
    const at=Object.fromEntries(vb.lanes.map(l=>[l.ch,l.start]));
    for(const [i,{s,t}] of diode.tubeChart(part).entries()){
      bytes.setInt16(at[3]+4*i,Math.round(2476+5212*s),true);
      bytes.setInt16(at[3]+4*i+2,Math.round(449+103*t),true);
      bytes.setInt16(at[4]+4*i,Math.round(512+2*s),true);
      bytes.setInt16(at[4]+4*i+2,Math.round(7953+5*t),true);
    }
    return;
  }
  if(part.tubeWall&&record?.openingAxis){
    // The two wall charts cover narrow bands in the shared lamp textures.
    // Preserve the arc-length seam on UV3 and the independent address on
    // UV15. The old mapped path copied the whole 0..1 rectangle to UV4.
    const at=Object.fromEntries(vb.lanes.map(l=>[l.ch,l.start]));
    for(let i=0;i<vb.count;i++){
      const s=part.lampUV[i*2],h=part.lampUV[i*2+1];
      bytes.setInt16(at[3]+4*i,Math.round(123+7983*s),true);
      bytes.setInt16(at[3]+4*i+2,h?580:415,true);
      bytes.setInt16(at[4]+4*i,Math.round(6707+447*s),true);
      bytes.setInt16(at[4]+4*i+2,h?7541:7521,true);
    }
    return;
  }
  if(part.surfaceUV==='mapped'){
    // Copy the final signed, quantized pair, preserving source UV seams and
    // the separate station addresses in channel 15.
    const uv=vb.lanes.find(x=>x.ch===3),second=vb.lanes.find(x=>x.ch===4);
    assert(second?.width===4,'missing secondary lamp UV channel');
    vb.bytes.copyWithin(second.start,uv.start,uv.start+4*vb.count);
  }
  if(/^headlight_[lr]$/.test(part.lampName)&&part.lampU.some(x=>x<0)){
    const at=Object.fromEntries(vb.lanes.map(l=>[l.ch,l.start]));
    for(let i=0;i<vb.count;i++)if(part.lampU[i]<0){
      assert(part.lampU[i]===-4096,'invalid optical insert address');
      bytes.setUint32(at[1]+4*i,0x17000000,true);
      bytes.setUint32(at[14]+4*i,0x1ff70001,true);
      const u=part.lampUV[i*2],v=part.lampUV[i*2+1],skirt=Math.abs(part.normals[i*3+1])<.01;
      bytes.setInt16(at[4]+4*i,Math.round(skirt?6628+292*(u-.072):
        u<.5?7203+105*(u-.072):7210+622*(u-.781)),true);
      bytes.setInt16(at[4]+4*i+2,Math.round(skirt?6291+170*(v-.487):
        u<.5?5638+3400*(v-.482):5647+622*(v-.656)),true);
    }
  }
}
function verify({gpu,levels,buffer},bones,lamps,level,appearance){
  const {points,sources,parents}=lamps;
  validate(points,!!lamps.sideIndicators||!!lamps.centreStop);
  const aim=aimAngles(lamps.beamAim),H=V.compiler.hinges.math;
  let rig,reader,anchors;
  const targets=new Map();
  let controls=0,total=0,triangles=0;
  for(const name of typesFor(lamps)){
    const list=points[name],origin=sources[name];
    if(lamps.sharedHigh&&name.startsWith('headlight_hi_')){
      assert(origin==='shared'&&!list.length&&!parents[name]&&points['headlight_'+name.at(-1)].length,'invalid shared beam');
      continue;
    }
    const validSource=sideTypes.includes(name)?origin==='side':['off','manual','model','estimated','area'].includes(origin);
    assert(Array.isArray(list)&&validSource&&(origin==='off')===!list.length,'invalid lamp control '+name);
    if(!list.length)continue;
    controls++;total+=list.length;
    if(parents[name]===null)continue;
    const index=bones.findIndex(b=>b.name===name),bone=bones[index];
    assert(index>0&&bone.lampControl&&bones[bone.parent]?.name===parents[name]&&
      delta(bone.position,originFor(lamps,name))<1e-10,'invalid lamp joint '+name);
    if(headlight(name)){
      if(!rig){
        rig=V.compiler.readRig(buffer);
        reader=V.compiler.hinges.reader(buffer,rig.count);
        if(reader.u(160))anchors=reader.ref(reader.ref(160,336)+32,48*rig.count);
      }
      const expected=H.matrix(basis(aim,name.at(-1)),originFor(lamps,name));
      assert(H.near(rig.bones[index].world,expected),'wrong headlight aim '+name);
      if(anchors){
        const at=anchors+48*index;
        assert(H.near(H.transform(reader.vec(at+32,4),reader.vec(at+16)),expected),
          'wrong headlight damage pose '+name);
      }
    }
    if(origin==='estimated')continue;
    const map=new Map(list.map((p,i)=>[address(i,list.length),p]));
    assert.equal(map.size,list.length,'duplicate lamp address');
    targets.set(index,map);
    triangles+=list.length;
  }
  assert.equal(bones.filter(b=>b.lampControl).length,Object.values(parents).filter(Boolean).length);
  // Only the explicit diode material and its earlier untagged variant
  // lack UV15. A spatial match cannot stand in for an addressed emitter.
  const spatial=new Map();
  for(const [joint,map] of targets){
    const r=lamps.ribbon?.[bones[joint].name];
    if(!diode.usesDiode(r))continue;
    const byX=new Map();
    for(const [u,p] of map){
      const key=Math.round(p[0]*1000);
      if(!byX.has(key))byX.set(key,[]);
      byX.get(key).push([u,p]);
    }
    spatial.set(joint,byX);
  }
  const faces=[],layers=[];
  for(const [layer,draws] of levels.entries()){
    const tube=tubeReadback.inspect(gpu,draws,bones,lamps,targets,level,layer);
    const colorMasks={};
    const matches=new Map([...targets].map(([key])=>[key,new Set()])),shapes={},coverage=tube?.coverage??{},interpolated=new Set();
    let n=tube?.faces??0,lensFaces=tube?.lensFaces??0,textured=tube?.textured??0;
    for(const draw of draws){
      if(tube?.consumed.has(draw))continue;
      const {vb,effect}=draw,f=vb.fields;
      const joint=gpu.getUint16(f[8].offset,true),target=targets.get(joint);
      if(bones[joint]?.lampLens){
        const parent=bones[joint].parent;
        assert(targets.has(parent)&&bones[joint].name===lamps.lenses?.[bones[parent].name]&&
          effect===0x389206d1&&draw.shader===3,'unexpected lamp cover binding');
        lensFaces+=V.native.fragment.indices(gpu,draw).length/3;
      }
      if(!target)continue;
      const name=bones[joint].name,record=lamps.ribbon?.[name];
      if(effect===0x03b27476&&levels.length===1&&(!level||level==='hi')){
        const cells=lamps.match?.groups?.[name]?.layers?.cells;
        const mask=cells?.length&&require('./lamp-radiance.cjs').readback(gpu,vb,name,cells);
        if(mask)(colorMasks[name]??=[]).push(mask);
      }
      const stripe=spatial.has(joint)&&(level?level!=='base':levels.length>1||effect!==0x476ac73a);
      if(stripe){
        assert(effect===0x29648098&&!f[15]&&!f[13]&&f[3]?.width===4&&f[4]?.width===4,
          'wrong continuous running light material');
      }else{
        if(record?.emitter==='uv15'&&level){
          const reduced=level==='base'||level==='mid'&&layer===1;
          assert(effect===(reduced?0x476ac73a:0x03b27476)&&draw.shader===(reduced?1:2),
            'wrong addressed running light material');
        }
        assert((effect===0x03b27476||effect===0x476ac73a)&&f[15]?.width===4&&f[15].format===40,
          'wrong lamp effect or address channel');
      }
      const mapped=lamps.surfaceUV==='mapped';
      if(mapped&&!stripe)assert([3,4].every(ch=>f[ch]?.width===4&&f[ch].format===40),'missing mapped lamp UV channels');
      const positions=V.native._preview.geometry(gpu,vb).positions;
      V.compiler._drawable.verifyClusters(gpu,draw,joint);
      const ids=V.native.fragment.indices(gpu,draw);
      n+=ids.length/3;
      if(lamps.sources[name]==='area'||lamps.strips?.[name]||lamps.sideIndicators?.[name]||lamps.opticalFaces?.[name]){
        if(lamps.opticalFaces?.[name]){
          const vertices=shapes[name]??=[];
          for(const j of ids)vertices.push(positions[3*j],-positions[3*j+2],positions[3*j+1]);
        }
        const stats=coverage[name]??={faces:0,areaMm2:0};
        if(lamps.opticalFaces?.[name]?.perCell){
          assert(!stats.diodes,'duplicate optical draw '+name);
          stats.diodes=require('./lamp-diodes.cjs').readback(lamps,name,gpu,vb,positions,ids);
        }
        stats.faces+=ids.length/3;
        const local=record&&record.mode!=='kept';
        if(local){
          stats.material=effect.toString(16).padStart(8,'0');
          if(!stripe)stats.maxSpan??=0;
        }
        for(let i=0;i<ids.length;i+=3){
          if(!stripe){
            const addr=j=>gpu.getInt16(f[15].offset+4*ids[i+j],true);
            if(addr(0)!==addr(1)||addr(0)!==addr(2))interpolated.add(name);
            if(local){
              const slot=j=>Math.floor(addr(j)*target.size/8192);
              const x=slot(0),y=slot(1),z=slot(2);
              stats.maxSpan=Math.max(stats.maxSpan,Math.max(x,y,z)-Math.min(x,y,z));
              assert(stats.maxSpan<=1,'nonlocal running light address');
            }
          }
          const [a,b,c]=[0,1,2].map(k=>at(positions,ids[i+k]));
          const u=b.map((v,k)=>v-a[k]),w=c.map((v,k)=>v-a[k]);
          stats.areaMm2+=5e5*Math.hypot(u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]);
        }
      }
      for(const v of ids){
        if(stripe){
          assert.equal(gpu.getUint16(f[8].offset+2*v,true),joint,'wrong running light joint');
          assert.equal(gpu.getUint32(f[12].offset+4*v,true),record.emitter==='diode'?0xffffffff:0xffff00ff,
            'wrong running light color mask');
          const i=3*v,x=positions[i],y=-positions[i+2],z=positions[i+1],bin=Math.round(x*1000);
          const byX=spatial.get(joint);
          for(let j=bin-1;j<=bin+1;j++)for(const [u,p] of byX.get(j)??[]){
            if(Math.hypot(x-p[0],y-p[1],z-p[2])<.00014)matches.get(joint).add(u);
          }
          if(gpu.getUint32(f[3].offset+4*v,true))textured++;
          continue;
        }
        if(name.startsWith('drlight_'))assert(f[13]?.width===4&&gpu.getUint32(f[13].offset+4*v,true)>>>24===(record?.emitter==='uv15'?2:1),
          'incorrect daytime light color channel');
        const insert=gpu.getUint32(f[1].offset+4*v,true)===0x17000000;
        if(insert){
          assert(lamps.drlSurface==='switched'&&/^headlight_[lr]$/.test(name)&&lamps.strips?.[name]?.projectorFaces&&
            gpu.getUint32(f[14].offset+4*v,true)===0x1ff70001&&gpu.getUint32(f[15].offset+4*v,true)===0x20001000,
            'invalid headlamp optical insert');
          coverage[name].projectorCorners=(coverage[name].projectorCorners??0)+1;
        }
        if(mapped&&!insert)assert.equal(gpu.getUint32(f[4].offset+4*v,true),gpu.getUint32(f[3].offset+4*v,true),
          'mapped lamp UV changed '+name);
        if(lamps.layered&&gpu.getUint32(f[3].offset+4*v,true))textured++;
        const q=f[15].offset+v*4,u=gpu.getInt16(q,true),p=target.get(u);
        assert(p&&gpu.getInt16(q+2,true)===8192&&gpu.getUint16(f[8].offset+2*v,true)===joint&&
          (insert||gpu.getUint32(f[1].offset+4*v,true)===0x0b000000),'unbound lamp station');
        const i=v*3;
        if(Math.hypot(positions[i]-p[0],-positions[i+2]-p[1],positions[i+1]-p[2])<.00014)matches.get(joint).add(u);
      }
    }
    for(const [bone,map] of targets)if(lamps.ribbon?.[bones[bone].name]?.emitter!=='tube')
      assert.equal(matches.get(bone).size,map.size,'missing lamp station '+bones[bone].name);
    faces.push(n);
    if(lamps.layered){
      assert(!n||textured>0,'empty lamp UV channel');
      for(const [name,area] of Object.entries({...lamps.areas,...lamps.strips,...lamps.sideIndicators,...lamps.opticalFaces})){
        if(lamps.ribbon?.[name]?.emitter==='tube')continue;
        const measured=coverage[name];
        if(area.projectorFaces)assert.equal(measured?.projectorCorners,area.projectorFaces*3,'missing projector insert');
        if(measured?.maxSpan!==undefined)assert.equal(measured.maxSpan,lamps.ribbon[name].maxSpan,'running light map changed');
        if(lamps.style!==undefined&&measured?.material!=='29648098'){
          assert.equal(interpolated.has(name),area.interpolated,'lamp surface addresses changed '+name);
          assert(lamps.style!=='dots'||!area.interpolated,'dot connected to adjacent bulb');
        }
        const expectedArea=(level!=='base'&&lamps.apertures?.[name]?.areaMm2)||area.areaMm2;
        assert(measured?.faces===area.faces&&Math.abs(measured.areaMm2-expectedArea)<=Math.max(3,.02*expectedArea),
          'lamp area changed after export '+name);
        measured.areaMm2=Math.round(measured.areaMm2);
        if(lamps.opticalFaces?.[name])Object.assign(measured,require('./lamp-fitted.cjs').verifyShape(area,shapes[name],name));
      }
      layers.push({lensFaces,uvCorners:textured,...(lamps.areas||lamps.strips||lamps.opticalFaces?{coverage}:{}),
        ...(Object.keys(colorMasks).length?{colorMasks}:{})});
    }
  }
  return {controls,points:total,emitters:targets.size,triangles,faces,...(lamps.layered?{layers}: {}),
    ...require('./lamp-lenses.cjs').verify({gpu,levels,buffer},bones,lamps,level,appearance)};
}
module.exports={lampTypes,inputTypes,outputTypes,estimate,validate,direction,originFor,resolve,detect,combineIndicators,verifySettings,append,budget,visible,sections,apply,verify,applySurface,planLayers,sourceRecipe,sourceKeys,lensPositions};
