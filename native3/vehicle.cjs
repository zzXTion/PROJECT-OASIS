'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const V=require('./workshop.cjs');
const opticalEvidence=require('./optical-evidence.cjs');
const {liftgate}=require('./hatch-glass.cjs');
const damageParts=require('./damage-parts.cjs');
const lampStrips=require('./lamp-strips.cjs'),lampStyle=require('./lamp-style.cjs');
const separation=require('./lamp-separation.cjs');
const ribbon=require('./lamp-ribbon.cjs');
const lampDamage=require('./lamp-damage.cjs');
const {normalLookup}=require('./lamp-orient.cjs');
const rear=require('./lamp-rear.cjs');
const outletsEngine=require('./outlets.cjs'),platesEngine=require('./plates.cjs'),lampsEngine=require('./lamps.cjs');
const {fitSeats}=require('./seat-fit.cjs');
const {fitDoors}=require('./door-fit.cjs');
const {appendSuspension}=require('./suspension.cjs');
const {reversedWheel,reverseIndices}=require('./wheel-orientation.cjs');
const axes={'+Z':[-1,3,2],'-Z':[1,-3,2],'+X':[3,1,2],'-X':[-3,-1,2]};
const mid=b=>[0,1,2].map(i=>(b[i]+b[i+3])/2);
const diff=(a,b)=>a.map((x,i)=>x-b[i]),add=(a,b)=>a.map((x,i)=>x+b[i]);
const valid=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
function bounds(parts){
  const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(const p of parts)for(let j=0;j<p.positions.length;j++){
    const x=p.positions[j],k=j%3;b[k]=Math.min(b[k],x);b[3+k]=Math.max(b[3+k],x);
  }
  assert(b.every(Number.isFinite),'Invalid model bounds');return b;
}
function extract(bytes,name,limit){
  let count=0;
  const files=globalThis.fflate.unzipSync(bytes,{filter:e=>{
    if(e.name!==name)return false;
    assert(++count===1 && e.originalSize>0 && e.originalSize<=limit,'Unexpected project entry');
    return true;
  }});
  assert.equal(count,1,'Missing '+name);
  return files[name];
}
// An old project may supply source geometry and selections. No ZFTs, donor,
// skeleton, vehicle presets, anchor offsets, sounds or previous checks are imported.
function readInput(input){
  const ext=path.extname(input).toLowerCase();
  assert(fs.statSync(input).size<=512*1024*1024,'Input exceeds 512 MiB');
  let bytes=fs.readFileSync(input),p={};
  if(ext==='.vicar')bytes=extract(bytes,'project.viwork',320*1024*1024);
  if(ext==='.viwork'||ext==='.vicar'){
    p=JSON.parse(Buffer.from(extract(bytes,'project.json',12*1024*1024)).toString('utf8')).project;
    bytes=extract(bytes,'source.glb',256*1024*1024);
  }else assert.equal(ext,'.glb','Expected a GLB or a project with source geometry');
  const {edits={},cuts=[],splits=[],sets=[],build={}}=p;
  return {bytes,edits,cuts,splits,sets,front:build.front,hinges:build.hinges||{},steering:build.steeringPivot,
    exhaust:build.exhaust||{},exhaustAngles:build.exhaustAngles||{}};
}
function coordinates(bounds,front,scale){
  const a=axes[front],o=mid(bounds);
  assert(Array.isArray(a)&&valid(o)&&Number.isFinite(scale)&&scale>0,'请先设置方向和比例。');
  const convert=p=>{assert(valid(p));return a.map(k=>(p[Math.abs(k)-1]-o[Math.abs(k)-1])*Math.sign(k)*scale)};
  const local=p=>{assert(valid(p));const q=o.slice();a.forEach((k,i)=>q[Math.abs(k)-1]+=p[i]*Math.sign(k)/scale);return q};
  return {convert,local};
}
// A window assembly can include both transparent panes and solid seals.
function surfaceRole(m,e){
  // A dashboard or door assembly can contain transparent instrument covers.
  // Require an explicit material hint as well as actual glTF transparency.
  if(!e.role&&!e.glassBinding&&m.role==='内饰'&&m.alphaMode==='BLEND'&&
    m.alpha>0&&m.alpha<1&&m.imageIndex==null&&!m.textures?.emission&&
    /(?:^|[^a-z])(?:glass|gls|window|perspex)(?:$|[^a-z])|玻璃/i.test(m.material))return '玻璃';
  if(e.role||e.glassBinding||m.role!=='玻璃'||m.alphaMode!=='OPAQUE')return e.role||m.role;
  const name=(m.name+' '+m.material).replace(/[ ._-]/g,'');
  return /密封条|窗框|胶条|(?:window|glass|windshield|windscreen)(?:rubber|frame|seal|gasket|trim)|weatherstrip/i.test(name)?'其他':m.role;
}
// Resolve the author's bindings before measuring any pivots. A saved group
// can be moved or rebound without changing its material or original name.
function resolveLinks(parts,targets,driveSign,cabin,warnings){
  const glass={lf:[],rf:[]};
  for(const p of parts){
    const e=p.edit;
    // A fixed pane follows its door (or the body) without a window mover.
    // Keep that explicit legacy choice through geometric pane selection.
    if(p.role==='玻璃'&&(e.windowMode==='fixed'||e.windowMode==='body'||e.glassBinding==='body'||
      e.member===''||['body','leftDoor','rightDoor'].includes(e.attach))){
      p.fixedGlass=true;p.keep=true;continue;
    }
    if(e.glassBinding==='left')glass.lf.push(p);
    if(e.glassBinding==='right')glass.rf.push(p);
  }
  for(const p of parts){
    const e=p.edit,side=mid(p.bounds)[0]<0?-1:1;
    if(p.fixedGlass&&(e.windowMode==='body'||e.glassBinding==='body'||e.member===''||e.attach==='body'))p.link='chassis';
    else if(p.fixedGlass||['leftDoor','rightDoor'].includes(e.attach)||e.glassBinding==='left'||e.glassBinding==='right'){
      const requested=e.attach||(e.glassBinding||(side<0?'left':'right'))+'Door';
      let sign=requested==='leftDoor'?-1:1;
      if(side!==sign&&p.bounds[0]*p.bounds[3]>0){
        warnings.push(p.id+' 的旧车门标记与几何相反，按几何侧绑定。');sign=side;
      }
      const lr=sign<0?'lf':'rf';
      p.link=!p.fixedGlass&&e.glassBinding&&glass[lr].length?'window_'+lr:'door_'+(sign===driveSign?'dside':'pside')+'_f';
    }
    if(e.member==='方向盘'||e.attach==='steering'||(/steering[ _-]?wheel|方向盘/i.test(p.name)&&
      !/column|shaft|stalk|dashboard|转向柱|转向轴|拨杆|仪表/i.test(p.name)))p.link='steeringwheel';
    if(!p.link&&!e.attach&&/door|车门|[左右][前后]门/i.test(p.name)&&!/mirror|handle|hinge|glass|window|jamb|sill|frame|threshold|门把|铰链|门槛|门框|窗/i.test(p.name)&&p.bounds[0]*p.bounds[3]>0){
      const rear=/rear|door[_ -]?(lr|rr|rl)|[ _-](lr|rr|rl)\b|后门/i.test(p.name);
      if(!rear||cabin!=='coupe')p.link='door_'+(side===driveSign?'dside':'pside')+(rear?'_r':'_f');
    }
    p.link=targets[p.id]||p.link||'chassis';
  }
  return glass;
}
function steeringPivot(parts,driveSign,dim){
  const wheel=parts.filter(p=>p.link==='steeringwheel'&&p.role!=='玻璃'&&mid(p.bounds)[0]*driveSign>0);
  if(!wheel.length)return;
  const b=bounds(wheel),c=mid(b),w=b[3]-b[0],h=b[5]-b[2];
  // A loose badge or a dashboard accidentally labelled as a wheel cannot
  // locate the rim. The hub and stalks need not share the rim's depth.
  if(w<.05*dim[0]||w>.38*dim[0]||h<.3*w||h>1.6*w||Math.abs(c[0])>.4*dim[0])return;
  let lo=Infinity,hi=-Infinity;
  for(const {positions:v,indices} of wheel)for(const i of indices){
    if(Math.abs(v[3*i]-c[0])<.35*w)continue;
    lo=Math.min(lo,v[3*i+1]);hi=Math.max(hi,v[3*i+1]);
  }
  if(hi>=lo&&hi-lo<w)c[1]=(lo+hi)/2;
  return c;
}
// Intersect a lateral ray with the door skin. Projecting in Y/Z also works
// on a single broad triangle with no vertex close to the intended handle.
function outerPoint(panels,side,y,z){
  let best=-Infinity;
  for(const {positions:v,indices:t} of panels)for(let i=0;i<t.length;i+=3){
    const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
    const u=v[b+1]-v[a+1],w=v[c+1]-v[a+1],r=v[b+2]-v[a+2],s=v[c+2]-v[a+2];
    const det=u*s-w*r;
    if(Math.abs(det)<1e-12)continue;
    const dy=y-v[a+1],dz=z-v[a+2],m=(dy*s-dz*w)/det,n=(dz*u-dy*r)/det;
    if(m>=-1e-6&&n>=-1e-6&&m+n<=1.000001)
      best=Math.max(best,side*(v[a]*(1-m-n)+v[b]*m+v[c]*n));
  }
  if(best>0)return [side*best,y,z];
}
function doorPoints(parts,link,side,dim){
  const bound=parts.filter(p=>p.link===link&&side*mid(p.bounds)[0]>0);
  const handlePart=p=>/handle|门把|拉手/i.test(p.name)&&p.bounds[4]-p.bounds[1]<dim[1]*.1;
  const handles=bound.filter(handlePart);
  const solid=bound.filter(p=>p.role!=='玻璃'&&!handlePart(p)&&p.bounds[0]*p.bounds[3]>0&&
    !/door[ _-]?(?:seam|gap|jamb|sill)|门缝|门槛|门框/i.test(p.name));
  const exterior=solid.filter(p=>p.role!=='内饰'&&!/liner|doorcard|内衬/i.test(p.name));
  const panels=exterior.length?exterior:solid;
  const guess={};
  if(handles.length)guess.handle=mid(bounds(handles));
  if(!panels.length)return guess;
  const b=bounds(panels),length=b[4]-b[1],height=b[5]-b[2];
  if(length<dim[1]*.06||height<dim[2]*.07)return guess;
  // Ignore the canopy above a side pane when estimating a normal side hinge.
  const glass=bound.filter(p=>p.role==='玻璃'&&p.bounds[2]>b[2]+height*.25&&p.bounds[4]-p.bounds[1]>.25*length);
  const belt=glass.length?Math.min(b[5],bounds(glass)[2]):b[5];
  function skin(end,t){
    const z=b[2]+(belt-b[2])*t;
    for(const f of end){
      const point=outerPoint(panels,side,b[1]+f*length,z);
      if(point)return point;
    }
  }
  guess.hinge=skin([.975,.94,.88,.8],.55);
  if(!guess.handle)guess.handle=skin([.16,.22,.28,.35],.81);
  return guess;
}
const lenses=require('./lamp-lenses.cjs');
function fitLights(model,spec,point,damage,box,lensPlan,editing){
  // The editing view always works on the original, independent selections.
  if(spec.lamps!==undefined)lampsEngine.validate(spec.lamps);
  const lighting=editing?spec:lampsEngine.sourceRecipe(spec);
  let rearPlan=editing?null:rear.plan(lighting);
  const overrides=rearPlan?{...rearPlan.lamps}:spec.lamps;
  if(rearPlan?.shared)for(const side of rearPlan.automatic)delete overrides['brakelight_'+side];
  const discovery=editing?undefined:separation.discover(spec);
  const lamps=lampsEngine.resolve({model,parts:damage.parts,bounds:box,children:damage.children},overrides,spec.extraJoints,spec.beamAim,spec.beamCenters,discovery);
  if(discovery)for(const {day,main} of Object.values(discovery)){
    if(!day||!main)continue;
    const part=damage.parts.find(p=>p.id===main.id);
    // Some exporters model the projector itself with an opaque reflector
    // material while only the separate running light is emissive.
    if(part?.alphaMode==='OPAQUE'&&/projector|投射透镜/i.test(part.name+' '+part.material))part.lampCore=true;
  }
  if(lighting.lampAreas){
    const fitted=rearPlan?.shared?{...lighting,lamps:overrides,lampAreas:rearPlan.lampAreas}:lighting;
    require('./lamp-areas.cjs').attach(lamps,model,{convert:point},damage.parts,fitted,lampsEngine.inputTypes,rearPlan?.shared);
    lampsEngine.validate(lamps.points);
  }
  lenses.bindClusterCovers(lamps,damage.parts,lensPlan,model);
  lampsEngine.planLayers(lamps,damage.parts,spec.extraJoints);
  if(!editing){
    // Keep housing and damage mounts, but never resample exact emitters
    // back onto an automatic strip, even if they sit on the original mesh.
    for(const name of lampsEngine.sourceKeys(spec,rearPlan.shared)){
      delete lamps.surfaces[name];
      if(lamps.lenses)delete lamps.lenses[name];
    }
    const match=require('./lamp-match.cjs').make(lamps,spec,lampsEngine.inputTypes,damage.parts);
    const originals=lampStrips.attach(lamps,damage.parts,spec.lampStyle!=='dots',match.heads(),{
      turnCoverage:spec.turnCoverage,lampSampling:spec.lampSampling,
      headlampMode:spec.headlampMode,extraJoints:spec.extraJoints});
    const normalAt=normalLookup(damage.parts);
    rearPlan=match.rear(rearPlan,lighting);
    rear.apply(lamps,rearPlan,spec.lampStyle,normalAt);
    lampsEngine.validate(lamps.points);
    lampStyle.attach(lamps,spec.lampStyle,spec.lampOutput,normalAt);
    require('./lamp-sides.cjs').apply(lamps,spec.extraJoints);
    separation.apply(lamps,damage.parts,spec,discovery,originals);
    require('./lamp-projector.cjs').enhance(lamps,spec);
    match.sample();
    ribbon.apply(lamps,spec);
    lampDamage.mounts(lamps,damage);
    lamps.optics='native';
    if(spec.drlSurface==='switched'&&match.turns()!==false)lampsEngine.combineIndicators(lamps,spec);
    separation.refine(lamps,spec,originals);
    if(lamps.points.taillight_l.length||lamps.points.taillight_r.length)lamps.outwardTail=true;
    require('./lamp-fitted.cjs').attach(lamps,{model,parts:damage.parts,children:damage.children,bounds:box},spec);
    match.finish();
    lampsEngine.validate(lamps.points,!!lamps.sideIndicators||!!lamps.centreStop);
  }
  delete lamps.opticalCandidates;
  lenses.finish(lamps,damage.parts,lensPlan,spec.extraJoints);
  if(!editing)require('./lamp-layers.cjs').apply(lamps,spec,damage.parts);
  require('./lens-shader.cjs').configure(lamps,damage.parts,box,spec.lensTint);
  if(!editing&&require('./lamp-layers.cjs').enabled(lamps,spec))
    require('./lamp-photometry.cjs').apply(lamps,spec);
  if(!editing&&spec.drlSurface==='led')require('./lamp-aperture.cjs').apply(lamps,spec);
  for(const [name,r] of Object.entries(lamps.ribbon??{}))if(r.emitter==='tube'&&lamps.lenses?.[name])
    r.coverFaces=lamps.fills[name].tube.cover.indices.length/3;
  return lamps;
}
function vehicle(input,spec,previewModel,finalPreview=false){
  const {id,scale=1}=spec;
  assert(spec.rightHandDrive===undefined||typeof spec.rightHandDrive==='boolean','驾驶侧应为布尔值。');
  assert(V.vise.validId(id)&&!V.vise.reservedId(id),'请选择未占用的新车 ID');
  for(const k of ['donor','reference','template','stock'])assert(!Object.hasOwn(spec,k),'不接受参考车参数 '+k);
  assert(Number.isFinite(scale)&&scale>0&&scale<=1000);
  const src=typeof input==='string'?readInput(input):input;
  const front=spec.front||src.front||'+Z',axesMap=axes[front];
  assert(Array.isArray(axesMap),'Unknown forward axis');

  let model=previewModel??V.model.parse(src.bytes);
  const {cuts=[],sets=[],splits=[],edits={}}=src;
  if(!previewModel&&spec.grouping){
    const g=spec.grouping;
    assert(!cuts.length&&!sets.length&&g.front===front&&g.cabin===(spec.cabin||'coupe')&&
      g.rightHandDrive===!!spec.rightHandDrive,'大件归类记录无效，请重新归类。');
    model=V.model.restoreGroups(model,splits,g);
  }else if(cuts.length||splits.length)model=V.members.expand({cuts,sets,splits,edits},model);
  const {convert:point}=coordinates(model.bounds,front,scale);
  const origin=point([0,0,0]).map(x=>-x);
  const warnings=[],parts=[];
  const rightMount=spec.rightMount===undefined?'game':spec.rightMount;
  assert(rightMount==='game'||rightMount==='source','右轮挂载方向无效');
  const reverse=spec.reverseFaces??[];
  assert(Array.isArray(reverse)&&reverse.every(x=>typeof x==='string')&&
    new Set(reverse).size===reverse.length,'反转面设置必须是无重复的分件 ID 列表');
  const pending=new Set(reverse),manualReverse=new Set(reverse),repairedWheels=[];
  const opticalRole=opticalEvidence.prepare(model,spec,axesMap,scale);
  assert(spec.repairWheels===undefined||typeof spec.repairWheels==='boolean','轮面修复开关无效');
  if(!spec.front&&!src.front)warnings.push('按 +Z 作为车头，请核对导入方向。');
  for(const m of model.parts){
    const e=edits[m.id]||{};
    if(e.hidden||e.noPlate)continue;
    const offset=e.offset||[0,0,0];assert(valid(offset));
    if(e.tilt?.degrees)warnings.push(m.id+' 的旧工程倾角未导入');
    const positions=new Float32Array(m.positions.length),normals=new Float32Array(positions.length);
    for(let i=0;i<positions.length;i++){
      const k=i%3,j=i-k+Math.abs(axesMap[k])-1,s=Math.sign(axesMap[k]);
      positions[i]=s*scale*(m.positions[j]+offset[j%3])-origin[k];
      normals[i]=s*m.normals[j];
      if(k===2&&Math.hypot(normals[i-2],normals[i-1],normals[i])<1e-9)normals[i]=1;
    }
    const box=bounds([{positions}]),optical=opticalRole(m,e,box);
    const role=optical?.role??surfaceRole(m,e),part={name:m.name,id:m.id,indices:m.indices,positions,normals,role,
      ...optical,
      ...(m.auxiliaryDoor?{auxiliaryDoor:true,doorRoof:!!m.doorRoof,keep:true}:{}),
      doubleSided:m.doubleSided===true,alphaMode:m.alphaMode,alpha:m.alpha,
      color:e.color||m.color,imageIndex:m.imageIndex,wrapS:m.textures?.base?.wrapS,wrapT:m.textures?.base?.wrapT,
      paintable:!optical&&V.model.isPaintable(m,{...e,role}),material:m.material,uv:m.uv,member:e.member,edit:e};
    part.textures=m.textures;part.alphaCutoff=m.alphaCutoff;
    part.roughness=m.roughness;part.metalness=m.metalness;
    // Retain the split mesh's own attributes. Looking up the original mesh
    // later can use the wrong vertex order after islands, cuts or regrouping.
    part.cabinVertexColor=m.cabinVertexColor;
    part.cabinBaseFactor=e.color?V.model._materials.linearColor(e.color).concat(m.alpha??1):m.cabinBaseFactor;
    part.cabinPbr=m.cabinPbr;
    part.materialIndex=m.materialIndex;
    part.ancestorNames=m.ancestorNames;
    // The rig pass discards edit after resolving bindings. Retain only
    // the two authored surface choices needed by the later atlas pass.
    if(e.color||e.cabinFinish)part.cabinEdit={color:e.color,cabinFinish:e.cabinFinish};
    // A glTF default metallic multiplier of 1 is useful with a packed
    // map. Without a map it is not an explicit choice of metallic paint.
    part.metalnessSpecified=model.document?.materials?.[m.materialIndex]?.pbrMetallicRoughness?.metallicFactor!=null;
    // Navigation screens and button legends are sometimes stored solely in
    // the emissive slot. Preserve the design as static colour, without adding
    // any lamp, bloom or interaction. Explicit edits and base maps win.
    if(role==='内饰'&&part.imageIndex==null&&!e.color&&m.textures?.emission?.uv){
      const map=m.textures.emission,mat=model.document?.materials?.[m.materialIndex];
      const strength=mat?.extensions?.KHR_materials_emissive_strength?.emissiveStrength??1;
      const rgb=mat?.emissiveFactor;
      if(Array.isArray(rgb)&&rgb.length===3&&rgb.every(Number.isFinite)&&rgb.some(v=>v>0)&&
         Number.isFinite(strength)&&strength>0&&Number.isInteger(map.imageIndex)){
        part.cabinGraphic={...map,color:V.model._materials.colorHex(rgb.map(x=>x*strength))};
      }
    }
    if(role==='车灯'){
      const mat=model.document?.materials?.[m.materialIndex],emission=m.textures?.emission;
      part.lampEmitter=!!mat?.emissiveFactor?.some(v=>v>0)&&mat.extensions?.KHR_materials_emissive_strength?.emissiveStrength!==0;
      part.lampTexture=emission?.imageIndex;
      part.lampUV=emission?.uv??m.uv;
      if(part.imageIndex==null&&emission?.uv){
        part.imageIndex=emission.imageIndex;part.uv=emission.uv;
        part.wrapS=emission.wrapS;part.wrapT=emission.wrapT;
      }
    }
    if(pending.delete(m.id)){
      // Do not edit source indices or duplicate triangles on both sides.
      part.indices=reverseIndices(m.indices);
      for(let i=0;i<normals.length;i++)normals[i]=-normals[i];
    }
    part.bounds=box;parts.push(part);
  }
  assert(!pending.size,'找不到要反转的可见分件，请核对模型或拆分设置');
  const box=bounds(parts),dim=diff(box.slice(3),box.slice(0,3));
  const sizeIssue=V.model.vehicleSize.issue(box);
  if(sizeIssue){
    const en=V.i18n?.locale==='en';
    const measured=(en?'L × W × H ':'长 × 宽 × 高 ')+[dim[1],dim[0],dim[2]].map(n=>n.toFixed(3)).join(' × ')+' m. ';
    const reason=sizeIssue==='small'?
      (en?'Each dimension must exceed 0.1 m. Check the units, scale and mesh.':'每个方向的尺寸都必须大于 0.1 米。请检查单位、比例和网格。'):
      sizeIssue==='offset'?
      (en?'Visible parts extend outside ±4 m from the original centre. Remove distant parts in the source model and import it again.':'可见分件偏离原中心，坐标超出 ±4 米。请在源模型中移除远处分件后重新导入。'):
      (en?'Coordinates must stay within ±4 m. In Vehicle setup, check the units, remove distant parts or reduce the scale.':'车辆坐标须在 ±4 米内。请在整车设置中检查单位，移除远处分件或缩小比例。');
    assert.fail(measured+reason);
  }
  // Permit fitting on an unbound or incomplete source. The actual build
  // still requires all four wheels and runs the full authoring path.
  if(previewModel&&spec.geometryOnly){
    for(const part of parts)part.link=spec.bindings?.[part.id]||'chassis';
    const lensPlan=lenses.prepare(parts,box,spec.lampCovers,model);
    const geometry={parts,bounds:box,children:[]};
    const outlets=outletsEngine.resolve(geometry);
    return {bounds:box,parts,damageParts:[],outlets,
      plates:platesEngine.prepare({parts,children:[]},box,undefined,warnings,outlets.items),lamps:fitLights(model,spec,point,geometry,box,lensPlan,!finalPreview),geometryOnly:true};
  }
  const wheels={},byName=new Map(),bones=[];
  function bone(name,position,parent='chassis',props={}){
    assert(valid(position)&&!byName.has(name)&&(!bones.length||byName.has(parent)),name);
    byName.set(name,bones.length);
    bones.push({name,position,parent:bones.length?byName.get(parent):-1,...props});
  }
  bone('chassis',[0,0,0]);
  const targets=spec.bindings||{};
  for(const p of parts){
    const manual=Object.hasOwn(targets,p.id);
    if(manual?!/^wheel_(lf|rf|lr|rr)$/.test(targets[p.id]):p.role!=='车轮')continue;
    const b=p.bounds,c=mid(b),corner=(c[0]<0?'l':'r')+(c[1]>0?'f':'r'),key=manual?targets[p.id].slice(6):corner;
    if(manual)assert(key===corner&&Math.abs(c[0])>=.12*dim[0]&&Math.abs(c[1])>=.1*dim[1]&&b[0]*b[3]>0&&b[1]*b[4]>0,
      p.id+' 不能绑定到该车轮，请核对方位，并先拆分跨侧网格。');
    if(Math.abs(c[0])<.12*dim[0]||Math.abs(c[1])<.1*dim[1]){
      if(/steer|方向盘/i.test(p.name))continue;
      warnings.push('跨侧车轮需手动拆分 '+p.id);continue;
    }
    const radius=Math.min(b[4]-b[1],b[5]-b[2])/2;
    if(!wheels[key]||radius>wheels[key].radius)wheels[key]={center:c,radius,width:b[3]-b[0]};
    p.link='wheel_'+key;
  }
  // A tread can be authored as disjoint strips or across materials. A
  // single strip does not define the axle. Re-estimate the wheel from its
  // complete envelope only when no individual piece spans the whole tyre.
  if(spec.grouping)for(const k of Object.keys(wheels)){
    const members=parts.filter(p=>p.link==='wheel_'+k);
    if(members.length<2)continue;
    const b=bounds(members),length=b[4]-b[1],height=b[5]-b[2],r=Math.min(length,height)/2;
    if(r>1.06*wheels[k].radius&&Math.abs(length-height)<.32*r&&b[3]-b[0]<1.8*r)
      wheels[k]={center:mid(b),radius:r,width:b[3]-b[0]};
  }
  for(const k of ['lf','rf','lr','rr']){
    const wheel=wheels[k];
    assert(wheel&&wheel.radius>.08,'缺少可确认的 '+k+' 车轮，请先标记四个独立轮组或提供 bindings。');
    const [x,y]=wheel.center;assert((k[0]==='l'?x<0:x>0)&&(k[1]==='f'?y>0:y<0),'轮组左右或前后次序不符');
    appendSuspension(bone,k,wheel);
  }
  const ground=Math.min(...Object.values(wheels).map(w=>w.center[2]-w.radius));
  const width=dim[0],wb=(wheels.lf.center[1]+wheels.rf.center[1]-wheels.lr.center[1]-wheels.rr.center[1])/2;
  function inCar(v,side,tag,margin=0){
    assert(valid(v)&&(!side||side*v[0]>0)&&v.every((x,i)=>x>=box[i]-margin&&x<=box[i+3]+margin),tag+' 位于错误一侧或超出车身范围。');
  }
  const driveSign=spec.rightHandDrive?1:-1;
  const cabin=spec.cabin||'coupe',layoutKey=({coupe:0x8b20ea40,sedan:0x5633cf1b,suv:0x2c5c9847})[cabin];
  assert(Number.isInteger(layoutKey),'未识别的座舱类型。');
  if(spec.rightHandDrive)warnings.push('右舵几何已镜像，右舵乘员动画和进出路径尚未验证。');
  const glassBySide=resolveLinks(parts,targets,driveSign,cabin,warnings);
  if(!spec.grouping)require('./glass-panes.cjs').attachDoorExtras(parts,model,{...spec,front,cabin});
  const sourceIds=parts.map(p=>p.id);
  const lensPlan=lenses.prepare(parts,box,spec.lampCovers,model);
  const glazing=require('./glass-panes.cjs').classify(parts,dim,cabin,warnings,spec.grouping?.sideSeams===1);
  const damage=damageParts.split(glazing.parts,spec,dim,wheels);
  const hatch=liftgate(damage,glazing.panes.get('windscreen_r'),dim);
  if(hatch)damage.children.find(c=>c.name==='boot').position=hatch;
  outletsEngine.checkBindings(spec);
  const outlets=outletsEngine.resolve({parts,bounds:box},spec.engineType==='ev'?[]:spec.outlets,{src,point,extraJoints:spec.extraJoints});
  const plates=platesEngine.prepare(damage,box,spec.plates,warnings,outlets.items);
  if(plates.front.mode!=='source'||plates.rear.mode!=='source')outletsEngine.recheck(outlets,damage.parts,plates);
  const lamps=fitLights(model,spec,point,damage,box,lensPlan,!!previewModel&&!finalPreview);
  if(previewModel&&finalPreview==='lights')return {lamps};
  warnings.push(...outlets.warnings);
  // The rig is depth first. Insert movable accessories inside the correct
  // subtree before assigning indices, including the window mover indices.
  function appendDamage(parent){
    for(const child of damage.children)if(child.parent===parent){
      bone(child.name,child.position,parent,{damageRole:child.role});
      if(hatch&&child.name==='boot'){
        bone('windscreen_r',mid(bounds(glazing.panes.get('windscreen_r'))),'boot');
        glassBones.push(byName.get('windscreen_r'));
      }
      platesEngine.append(plates,child.name,bone);
      lampsEngine.append(bone,lamps,child.name);
    }
    platesEngine.append(plates,parent,bone);
    lampsEngine.append(bone,lamps,parent);
  }
  const glassBones=[];
  function windowBone(corner,door){
    const name='window_'+corner,faces=glazing.panes.get(name);
    const glass=faces||glassBySide[corner];
    if(!glass?.length)return;
    const center=mid(bounds(glass));
    if(door){
      bone(name+'_mover',center,door);
      bone(name,center,name+'_mover');
    }else bone(name,center);
    if(faces)glassBones.push(byName.get(name));
  }
  // A manual steering edit moves only the column and wheel. Fit occupants
  // against the source rim and upholstery in the same vehicle coordinates.
  const legacyPivot=valid(src.steering)?point(src.steering):null;
  const savedPivot=legacyPivot&&legacyPivot[0]*driveSign>0?legacyPivot:null;
  const rim=steeringPivot(parts,driveSign,dim);
  if((legacyPivot&&!savedPivot)||(!rim&&steeringPivot(parts,-driveSign,dim)))
    warnings.push('方向盘与驾驶侧不符，请核对车头方向和左右舵。');
  const seatReference=savedPivot||[driveSign*.19*width,.175*wb,ground+.61*dim[2]];
  const steering=spec.steering||savedPivot||rim||seatReference;
  if(spec.steering)inCar(steering,driveSign,'方向盘');
  const seatFit=fitSeats({parts,box,ground,wb,cabin,driveSign,
    reference:seatReference,rim:rim||savedPivot,seats:spec.seats,grouping:spec.grouping});
  bone('steeringcolumn',steering);
  bone('steeringwheel',steering,'steeringcolumn');
  const hinges={...src.hinges,...spec.hinges};
  const manual={};
  for(const name of ['leftDoor','rightDoor']){
    const h=hinges[name];
    if(!h)continue;
    const transform=spec.hinges?.[name]?x=>x:point;
    assert(valid(h.a)&&valid(h.b),'铰链轴长度异常');
    manual[name]={a:transform(h.a),b:transform(h.b)};
  }
  const mode=spec.doorMode??'auto';
  const doorFit=fitDoors({parts,box,dim,cabin,driveSign,grouping:spec.grouping,manual,mode});
  for(const [name,k,side,lr] of [['leftDoor','dside',-1,'lf'],['rightDoor','pside',1,'rf']]){
    const d=side===driveSign?'dside':'pside',door='door_'+d+'_f';
    const h=doorFit[name],estimate=doorPoints(parts,door,side,dim);
    let pivot=estimate.hinge||[side*.44*width,.23*wb,ground+.56*dim[2]],axis=[0,0,1];
    if(h.a&&h.b){
      pivot=h.a;const v=diff(h.b,pivot),l=Math.hypot(...v);
      assert(l>.01&&l<4&&valid(pivot),'铰链轴长度异常');axis=v.map(x=>x/l);
    }else{
      h.a=pivot.slice();h.b=add(pivot,[0,0,Math.min(.4,Math.max(.04,box[5]-pivot[2]))]);
      if(!estimate.hinge||h.source==='fallback')warnings.push(door+' 未标记铰链，采用几何估计。');
    }
    h.joint=door;
    inCar(pivot,side,door,.08);
    if(spec.hinges?.[name])inCar(h.b,side,door,.08);
    if(spec.handles?.[d])inCar(spec.handles[d],side,'handle_'+d,.1);
    const support='door_droop_'+d+'_f';
    bone(support,pivot);
    bone(door,pivot,support,{axis});
    const guess=estimate.handle||[side<0?box[0]:box[3],-.085*wb,ground+.62*dim[2]];
    bone('handle_'+d+'_f',spec.handles?.[d]||guess,door);
    if(!spec.handles?.[d])warnings.push(d+' 门把手为几何估计，须检查伸手位置。');
    windowBone(lr,door);
    appendDamage(door);
    const seat=seatFit[d],{anchor,cushion}=seat;
    assert(valid(anchor)&&anchor[0]*side>0&&anchor.every((x,i)=>x>box[i]&&x<box[i+3]),'座位超出车身，需指定 seats 坐标。');
    const rail='seat_base_'+lr+'_mover',base='seat_base_'+lr,back='seat_recline_'+lr+'_mover';
    bone(rail,add(cushion||anchor,[0,0,-.075]));
    bone(base,add(cushion||anchor,[0,0,-.035]),rail);
    bone('seat_'+d+'_f',anchor,rail);
    const hinge=seat.back&&[anchor[0],seat.back[1],cushion[2]];
    bone(back,hinge||add(anchor,[0,-.16,.01]),rail);
    bone('seat_back_'+lr,hinge||add(anchor,[0,-.19,.25]),back);
    if(seat.source==='fallback')warnings.push(d+' 座椅为估计位置，须核对坐垫和头部净空。');
  }
  seatFit.dside.steeringDelta=diff(steering,seatFit.dside.anchor);
  const [dx,dy,dz]=seatFit.dside.steeringDelta;
  if(Math.abs(dx)>.085||dy<.24||dy>.54||dz<.24||dz>.48)
    warnings.push('驾驶位与方向盘的相对位置偏离常见范围，请核对坐姿和手部距离。');
  if(cabin!=='coupe')for(const side of [-1,1]){
    const d=side===driveSign?'dside':'pside',key=d+'_r',door='door_'+key;
    const rearKey=side<0?'leftRear':'rightRear';
    const pivot=spec.hinges?.[rearKey],estimate=doorPoints(parts,door,side,dim);
    let axis=[0,0,1];
    if(pivot){const delta=diff(pivot.b,pivot.a),len=Math.hypot(...delta);assert(len>.01&&len<4);axis=delta.map(x=>x/len)}
    const pos=pivot?.a||estimate.hinge||[side*.44*width,-.045*wb,ground+.54*dim[2]];
    inCar(pos,side,door,.08);
    if(pivot)inCar(pivot.b,side,door,.08);
    const fit=require('./door-fit.cjs').rearFit({parts,box,dim,driveSign},side,pos,pivot,!estimate.hinge);
    if(fit)doorFit[rearKey]=fit;
    if(spec.handles?.[key])inCar(spec.handles[key],side,'handle_'+key,.1);
    if(spec.seats?.[key]){
      inCar(spec.seats[key],side,'seat_'+key);
      assert(spec.seats[key][1]<bones[byName.get('seat_'+d+'_f')].position[1],'后排座位须位于前排之后。');
    }
    const support='door_droop_'+key;
    bone(support,pos);bone(door,pos,support,{axis});
    bone('handle_'+key,spec.handles?.[key]||estimate.handle||[side*.46*width,-.3*wb,ground+.58*dim[2]],door);
    windowBone(side<0?'lr':'rr',door);
    bone('seat_'+key,seatFit[key].anchor);
    if(!pivot||seatFit[key].source==='fallback')warnings.push(key+' 后排座椅或门轴为估计位置。');
  }
  if(cabin==='coupe')for(const corner of ['lr','rr'])windowBone(corner);
  for(const name of ['windscreen','windscreen_r'])if(glazing.panes.has(name)&&!(hatch&&name==='windscreen_r')){
    bone(name,mid(bounds(glazing.panes.get(name))));
    glassBones.push(byName.get(name));
  }
  outletsEngine.append(bone,outlets,box);
  for(const [name,h] of Object.entries(spec.extraJoints||{}))bone(name,h.position,h.parent||'chassis',h.axis?{axis:h.axis}:{});
  appendDamage('chassis');
  for(const p of damage.parts){
    p.bone=byName.get(p.link);
    // The author can bind an unnamed or mislabelled mesh to a wheel.
    // Use the assigned mechanical role when choosing the surface too.
    if(/^wheel_(lf|rf|lr|rr)$/.test(p.link)){
      p.role='车轮';p.paintable=false;
      const auto=spec.repairWheels!==false&&!manualReverse.has(p.id);
      p.coverCandidate=auto&&p.doubleSided;
      if(auto&&reversedWheel(p,wheels[p.link.slice(6)])){
        p.indices=reverseIndices(p.indices);
        repairedWheels.push({id:p.id,link:p.link});
      }
    }
    assert(Number.isInteger(p.bone),'未知骨骼 '+p.link);delete p.edit;
  }
  for(const name of Object.keys(targets))assert(parts.some(p=>p.id===name),'指定的分件不存在 '+name);
  for(const n of ['door_dside_f','door_pside_f','steeringwheel'])if(!parts.some(p=>p.link===n))warnings.push(n+' 尚未分配独立网格。');
  const points=[];
  for(const p of parts){
    if(p.link.startsWith('wheel_'))continue;
    const stride=3*Math.max(1,Math.ceil(p.positions.length/3/1200));
    for(let i=0;i<p.positions.length;i+=stride)points.push([p.positions[i],p.positions[i+1],p.positions[i+2]]);
  }
  for(const b of bones.filter(b=>/^door_[dp]side_r$/.test(b.name)))if(!parts.some(p=>p.link===b.name))warnings.push(b.name+' 尚未分配独立网格。');
  const withImages=spec.appearance==='source'||spec.appearance==='palette'&&damage.parts.some(p=>p.role==='车标'||p.textures?.mr);
  const doorEdges=spec.closeDoorEdges===true&&!previewModel&&
    require('./door-edges.cjs').prepare(model,{...spec,front},damage.parts,edits,point,warnings);
  return {id,sourceModel:withImages?model:undefined,front,cabin,layoutKey,bones,glassBones,parts:damage.parts,
    ...(doorEdges?{doorEdges}:{}),
    damageParts:damage.children,lamps,outlets,plates,seatFit,doorFit,driveSign,
    sourceParts:sourceIds.length,sourceIds,points,bounds:box,wheels,rightMount,repairedWheels,wheelbase:wb,ground,warnings,dimensions:dim};
}
function inspectFixtures(model,settings){
  // The editor already applied splits and major group boundaries.
  const spec={...settings,id:'vi_fit_preview'};
  let m;
  try{m=vehicle({},spec,model)}
  catch{m=vehicle({},{...spec,geometryOnly:true},model)}
  const {bounds,lamps,outlets,plates,damageParts,parts}=m;
  const normalAt=normalLookup(parts);
  // Retain only the transformed surfaces for interactive placement.
  // The editor can probe manual paths without rebuilding the vehicle.
  function fitPlates(settings,items){
    const damage={parts,children:damageParts};
    const slots=platesEngine.prepare(damage,bounds,settings,[],items);
    return {slots,blocked:entry=>outletsEngine.blocked(damage.parts,entry.position,entry.direction??[0,-1,0],slots,entry.radius)};
  }
  function stripPreview(name,manual){
    const anchors=manual?.[name]??lamps.points[name]??[];
    return lampStrips.fit(lamps,parts,name,anchors)?.positions;
  }
  function lampPreview(name,manual,area,style,custom={}){
    const heads=['headlight_l','headlight_r','headlight_hi_l','headlight_hi_r'];
    const shared=custom.headlampMode!=='separate'&&name.startsWith('headlight_hi_')&&style!=='dots'&&!area&&lampStrips.commonHeads(lamps)&&
      !heads.some(k=>manual?.[k]||custom.lampAreas?.[k]||custom.lampSources?.[k]);
    const target=shared?'headlight_'+name.at(-1):name;
    const anchors=manual?.[target]??lamps.points[target]??[];
    const fill=area?(style==='dots'?area:lampStrips.resample(area,target,custom.lampSampling)):
      lampStrips.fit(lamps,parts,target,anchors,undefined,style!=='dots',custom);
    return {...lampStyle.preview(name,anchors,fill,style,normalAt),shared:shared&&!!fill,strip:!!fill&&!area,emitters:fill?.points??anchors};
  }
  function lampSourcePreview(name,point,style){
    return lampStyle.bulbs(name,[point],style,style==='dots'?6:8,undefined,normalAt).positions;
  }
  function previewSurfaces(plan,filter=()=>true){
    const emitters=[];
    for(const [name,p] of Object.entries(plan.fills??{}))if(filter(name)){
      const sourceId=plan.surfaces[name]??p.dominant;
      emitters.push({name,sourceId,positions:p.aperture?.positions??p.positions,indices:p.indices,
        ...(p.cellIds?{cellIds:p.cellIds}:{}),...(p.tube?{floor:true}:{})});
      if(p.tube){
        const {positions,indices}=p.tube.walls;
        emitters.push({name,sourceId,positions,indices,wall:true});
      }
    }
    return emitters;
  }
  function previewHeads(recipe,edits){
    // Use the same fitter as export, without rebuilding the rig, door
    // hinges, seats, or all the display meshes for every editor change.
    const config={...spec,...recipe,geometryOnly:!!m.geometryOnly};
    const {lamps:plan}=vehicle({edits},config,model,'lights');
    const emitters=previewSurfaces(plan,name=>/^(headlight|drlight)_/.test(name)||!!plan.opticalFaces?.[name]||
      !!plan.match?.groups[name]?.effects?.length||!!plan.match?.groups[name]?.layers);
    return {lamps:plan,emitters};
  }
  function testLights(recipe,edits){
    // Reuse the export path, including overrides, merged functions and assisted covers.
    const config={...spec,...recipe,geometryOnly:!!m.geometryOnly};
    const built=vehicle({edits},config,model,true),{lamps:plan,parts:pieces}=built;
    const covers=lenses.preview(pieces,plan);
    const emitters=[];
    if(built.bones){
      for(const p of lampsEngine.sections(plan,built.bones,lampsEngine.visible(plan,pieces),true)){
        if(p.lampName)emitters.push({name:p.lampName,sourceId:plan.surfaces?.[p.lampName]??plan.fills?.[p.lampName]?.dominant,
          positions:p.positions,indices:p.indices,...(p.cellIds?{cellIds:p.cellIds}:{}),
          ...(p.tubeWall?{wall:true}:p.tubeFloor?{floor:true}:{})});
        if(p.lampLens&&!p.sourceLens&&!covers.some(x=>x.id===p.id))covers.push({id:p.id,positions:p.positions,indices:p.indices});
      }
    }else{
      emitters.push(...previewSurfaces(plan));
    }
    // Heavy projection work is requested only when the inspection table opens.
    const diagnose=()=>require('./lamp-diagnostics.cjs').diagnose(emitters,covers,pieces);
    // Show the same distant sources as the registration writer. A partial
    // model without a rig cannot validate the complete parent transforms.
    const lighting=built.bones&&require('./definitions-lights.cjs').plan(plan,built.plates,built.bones);
    const optics=lighting?.sources.map(({pose,format})=>({pose,preset:format[1]}))??[];
    return {lamps:plan,ground:built.ground??bounds[2],bounds,covers,emitters,optics,diagnose,geometryOnly:!!built.geometryOnly};
  }
  return {bounds,lamps,outlets,plates,testLights,previewHeads,covers:lenses.preview(parts,lamps),parents:damageParts.map(p=>p.name),fitPlates,stripPreview,lampPreview,lampSourcePreview};
}
module.exports={vehicle,readInput,bounds,coordinates,inspectFixtures};
