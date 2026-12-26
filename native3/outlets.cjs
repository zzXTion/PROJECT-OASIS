'use strict';
// Standalone mounts use vehicle coordinates in metres. Native tailpipe
// sockets emit along their own -Y axis, including side and roof exits.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),C=V.compiler;
const plateEngine=require('./plates.cjs');
const {profiles}=require('./outlet-bore.cjs');
const MAX=16,axes=[0,1,2],rear=[0,-1,0];
const emitter=/^(?:mod_)?exhaust(?:_\d+)?$/;
const branchNames=['exhaust_midsec_engineRev','exhaust_midsec_mesh','exhaust_pipe_break','exhaust_tip_lr','mod_attach_exhaust_lr'];
const named=p=>/exhaust|tail[ _.-]?pipe|muffler|auspuff|排气|尾喉|尾管|消音器/i.test([p.name,p.material,p.member].join(' '));
const decoration=/decor|dummy|fake|假排气|装饰/i;
function pipeParent(part){
  const parents=part.ancestorNames?.slice(0,4);
  if(!parents?.some(name=>named({name})))return false;
  return !decoration.test(parents.join(' '))&&!/badge|cover|hanger|bracket|bolt|shield|grille|tow[ _.-]?(?:hook|eye)|挂钩|隔热/i
    .test([part.name,part.material,...parents].join(' '));
}
const vec=p=>Array.isArray(p)&&p.length===3&&Array.from(p).every(Number.isFinite);
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=v=>{const n=Math.hypot(...v);assert(n>1e-8&&Number.isFinite(n),'排气方向不能为零');return v.map(x=>x/n)};
const along=(p,d,t)=>p.map((x,k)=>x+t*d[k]);
function ringRays(axis){
  const u=unit(cross(axis,Math.abs(axis[2])<.9?[0,0,1]:[1,0,0])),v=cross(axis,u);
  return Array.from({length:8},(_,i)=>u.map((x,k)=>Math.cos(i*Math.PI/4)*x+Math.sin(i*Math.PI/4)*v[k]));
}
// The public Exhaust VFX records explicitly address exhaust and mod_exhaust,
// each unsuffixed or suffixed _1 through _10. Preserve the first ten socket
// names and use native modifier slots for the remaining six.
const oldSocket=i=>i?'exhaust_'+(i+1):'exhaust';
const socket=i=>i<10?oldSocket(i):i===10?'mod_exhaust':'mod_exhaust_'+(i-10);
function trace(parts,point,[x,y,z],reach=.5){
  // The preview tracer ignores the first 8 mm. Back up to include short
  // obstructions, keeping 0.1 mm for a mounting face and vertex rounding.
  const back=.0079,start=along(point,[x,y,z],-back);
  return V.native.traceExhaust(parts,{point:start,direction:[x,-z,y]},reach+back).distance<reach+back;
}
// Number plates are game attachments. There is no source face to intersect
// once the artist selected a replacement plate. Clip the whole half-metre
// plume against each oriented plate slab, including grazing side exits.
function blockedByPlate(position,direction,plates){
  if(!plates)return false;
  const frames=Array.isArray(plates)?plates:['front','rear'].filter(side=>plates[side]?.mode==='game')
    .map(side=>plateEngine.frame(side,plates[side]));
  const dir=unit(direction);
  for(const world of frames){
    const delta=sub(position,world.slice(12,15));
    let lo=0,hi=.5;
    for(const k of axes){
      const axis=world.slice(4*k,4*k+3),offset=dot(delta,axis),speed=dot(dir,axis),r=plateEngine.halfExtents[k];
      if(Math.abs(speed)<1e-9){
        if(Math.abs(offset)>r){hi=-1;break}
      }else{
        const a=(-r-offset)/speed,b=(r-offset)/speed;
        lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
      }
    }
    if(hi>=lo)return true;
  }
  return false;
}
// Probe a narrow core around the centreline. Do not assume the full lip
// diameter is open, especially for elliptical or slash-cut tailpipes.
function obstruction(parts,position,direction,plates,radius=.015){
  const axis=unit(direction),d=Math.min(.020,.4*radius);
  for(const offset of [null,...ringRays(axis)]){
    const p=offset?along(position,offset,d):position;
    const q=offset?unit(along(axis,offset,.035)):axis;
    if(blockedByPlate(p,q,plates))return 'plate';
    if(trace(parts,p,q))return 'body';
  }
  return null;
}
function blocked(parts,position,direction,plates,radius){
  return !!obstruction(parts,position,direction,plates,radius);
}
// Symmetry corroborates a measured passage. It never creates a missing
// socket, and a late plate veto can turn a pair back into a single outlet.
function pairs(items){
  for(const a of items){
    if(a.reason!=='bore'&&a.reason!=='bore-pair')continue;
    const [x,y,z]=a.opening,[dx,dy,dz]=a.direction;
    const pair=items.some(b=>b!==a&&(b.reason==='bore'||b.reason==='bore-pair')&&
      x*b.opening[0]<0&&Math.abs(a.radius-b.radius)<.25*a.radius&&
      Math.hypot(x+b.opening[0],y-b.opening[1],z-b.opening[2])<.75*a.radius&&
      dot([-dx,dy,dz],b.direction)>.97);
    a.reason=pair?'bore-pair':'bore';
    a.confidence=pair?'high':'medium';
  }
  return items;
}
function recheck(report,parts,plates){
  const {items,mode,extra=[]}=report,warnings=[];
  for(const item of items){
    const {position,direction,name,radius}=item;
    const hit=obstruction(parts,position,direction,plates,radius);
    item.blocked=!!hit;
    if(hit)warnings.push(name+(hit==='plate'?' 喷射路径穿过车牌，请检查安装位置。':' 喷射路径前半米内有遮挡，请检查位置和方向。'));
  }
  // A chosen plate is installed after auto-detection. Only discard an
  // automatic point. User and imported sockets always retain their poses.
  if(mode==='auto'&&items.some(p=>p.blocked)){
    report.items=items.filter(p=>!p.blocked);
    pairs(report.items);
    report.items.forEach((p,i)=>p.name=socket(i));
    if(report.items.length<=10)delete report.modifierSockets;
    report.skippedBlocked=true;
  }
  if(report.skippedBlocked)warnings.push('已跳过受遮挡的自动排气口，可手动指定位置和方向。');
  if(items.length+extra.length>4)warnings.push('原车样本最多有 4 个排气点，更多排气点的游戏效果需实车确认。');
  if(mode==='auto'&&!report.items.length)warnings.push('未识别到可靠的排气口，如需尾气请手动添加。');
  report.warnings=warnings;
  return report;
}

// Weld positional seams (10 micrometres) before tracing a lip. A single
// material often contains a whole chassis and multiple independent pipes.
function contours(part,region,collect){
  const {positions:v,indices:ix}=part;
  if(!v?.length||!ix?.length)return;
  // Rear and lower outboard faces only, except on labelled exhaust meshes.
  function outside(i){
    return v[3*i+1]>region.tail&&(Math.abs(v[3*i])<region.side||v[3*i+2]>region.top);
  }
  const ids=new Uint32Array(v.length/3),lookup=new Map(),points=[],edges=new Map();
  function vertex(i){
    if(ids[i])return ids[i]-1;
    const p=[v[i*3],v[i*3+1],v[i*3+2]];
    const key=p.map(x=>Math.round(1e5*x)).join('/');
    let n=lookup.get(key);
    if(n===undefined){n=points.length;lookup.set(key,n);points.push(p)}
    ids[i]=n+1;
    return n;
  }
  function add(a,b,normal){
    const key=Math.min(a,b)*ids.length+Math.max(a,b);
    const edge=edges.get(key);
    if(!edge)edges.set(key,{a,b,normal});
    else edge.cosine=edge.cosine===undefined?dot(normal,edge.normal):1;
  }
  for(let i=0;i<ix.length;i+=3){
    const a=ix[i],b=ix[i+1],c=ix[i+2];
    if(region&&outside(a)&&outside(b)&&outside(c))continue;
    const x=vertex(a),y=vertex(b),z=vertex(c);
    const normal=cross(sub(points[y],points[x]),sub(points[z],points[x]));
    if(dot(normal,normal)<=1e-16)continue;
    const n=unit(normal);
    add(x,y,n);add(y,z,n);add(z,x,n);
  }
  // Outer and inner lips may have different bevel angles. Only simple
  // cycles are considered, never a chain ending at a crop or a branch.
  const cycles=new Set(),follow=profiles(points,edges,ids.length);
  for(const threshold of [.819152,.5,-1]){
    const graph=new Map();
    function link(a,b){
      if(!graph.has(a))graph.set(a,[]);
      graph.get(a).push(b);
    }
    for(const {a,b,cosine} of edges.values()){
      if(cosine!==undefined&&cosine>=threshold)continue;
      link(a,b);link(b,a);
    }
    const seen=new Set();
    for(const start of graph.keys()){
      if(seen.has(start))continue;
      let a=-1,b=start;
      const loop=[];
      while(!seen.has(b)&&loop.length<=192){
        seen.add(b);
        const neighbors=graph.get(b);
        if(neighbors.length!==2)break;
        loop.push(b);
        const c=neighbors[0]===a?neighbors[1]:neighbors[0];
        a=b;b=c;
      }
      if(b===start&&loop.length>=4&&loop.length<=192&&graph.get(start).length===2){
        const key=loop.slice().sort((x,y)=>x-y).join('/');
        if(!cycles.has(key)){cycles.add(key);collect(loop.map(i=>points[i]),seed=>follow(seed,loop))}
      }
    }
  }
}

function measure(loop,bounds,explicit){
  if(!explicit&&loop.length<8)return;
  const center=[0,0,0],area=[0,0,0];
  let length=0,a=loop.at(-1);
  for(const b of loop){
    const n=cross(a,b),d=Math.hypot(...sub(a,b));
    for(const k of axes){area[k]+=n[k];center[k]+=(a[k]+b[k])*d*.5}
    length+=d;a=b;
  }
  const area2=Math.hypot(...area);
  // Circularity excludes slots, irregular trim, thin fins and open seams.
  if(length<.088||length>1.08||2*Math.PI*area2<length*length*(explicit? .53 : .7))return;
  for(const k of axes)center[k]/=length;
  const n=unit(area),[x,y,z]=center;
  const width=bounds[3]-bounds[0],depth=bounds[4]-bounds[1],height=bounds[5]-bounds[2];
  const high=(z-bounds[2])/height,tail=(y-bounds[1])/depth;
  const axis=Math.abs(n[1])>.64?1:Math.abs(n[0])>.72?0:2;
  // A diagonal cut may face up even on a low rear pipe. Keep nonstandard
  // contours as potential lips without treating them as separate outlets.
  const lipOnly=axis===2?(!explicit||high<.5):axis===1?tail>(explicit? .38 : .177):
    Math.abs(x)<width*.30||(!explicit&&high>.43);
  if(!explicit&&(high>.72||high<.045))return;
  const sign=axis===1?-1:axis===0?(Math.sign(x)||1):1;
  const direction=n.map(t=>t*sign*Math.sign(n[axis]));
  const radial=loop.map(p=>Math.hypot(...sub(p,center)));
  const radius=Math.max(...radial);
  if(radius<.015||radius>.18||Math.min(...radial)<(explicit? .31 : .47)*radius)return;
  if(loop.some(p=>Math.abs(dot(sub(p,center),direction))>radius*.26))return;
  const axial=axes.map(k=>k===axis?sign:0);
  return {center,direction,axial,axis,radius,inner:Math.min(...radial),explicit,lipOnly};
}

// Multiple concentric bevels, trim materials, or rings further inside one
// pipe are one outlet. Preserve separate neighbours even on stacked banks.
function overlaps(a,b){
  if(a.axis!==b.axis||a.axial[a.axis]!==b.axial[b.axis])return false;
  const d=sub(a.center,b.center);
  d[a.axis]=0;
  return Math.hypot(...d)<.85*Math.max(a.radius,b.radius);
}
// The dark bore material often stops deep inside a metal tube. Its axis
// intersects the real lip, even when the lip's plane faces another axis.
// Use the minor radius to match a round tube to an elliptical cut. Never
// jump over a solid panel to a second hole further along the same ray.
function outerLip(c,axis,list,parts){
  let lip=null,best=0;
  for(const p of list){
    if(p===c||p.inner<c.inner*.64||p.inner>c.inner*1.52||p.radius>2.2*c.radius)continue;
    const delta=sub(p.center,c.center),depth=dot(delta,axis);
    if(depth<=Math.max(.3*c.inner,best)||depth>Math.min(.55,9*c.radius))continue;
    if(Math.abs(dot(p.direction,axis))<.42||Math.hypot(...cross(delta,axis))>.35*Math.min(c.inner,p.inner))continue;
    const d=unit(delta),distance=Math.hypot(...delta);
    if(dot(d,axis)<.94||trace(parts,c.center,d,distance))continue;
    lip=p;best=depth;
  }
  return lip;
}
// Split tips and shared outer housings need not form any closed cycle at
// the exit. Follow a continuous sleeve on exhaust meshes only. A pipe
// surrounds the axis in several directions for at least 0.7 radii, then
// loses at least half of that coverage at the open end.
function sleeveEnd(c,axis,pipes){
  const r=c.radius,rays=ringRays(axis);
  function count(depth){
    const p=along(c.center,axis,depth);
    return rays.filter(d=>trace(pipes,p,d,1.5*r)).length;
  }
  const step=.35*r;
  if(count(step)<6||count(2*step)<6)return;
  for(let hi=3*step;hi<Math.min(.56,9*r);hi+=step){
    if(count(hi)>4)continue;
    let lo=hi-step;
    for(let i=0;i<5;i++){
      const mid=(lo+hi)/2;
      if(count(mid)>4)lo=mid;else hi=mid;
    }
    return {...c,center:along(c.center,axis,hi)};
  }
}
// Concentric rings alone also occur on grilles, towing hardware and badges.
// Verify there is a hollow passage of the expected size at two depths.
function hasWalls(parts,inside,outside,radius){
  const line=sub(outside,inside),depth=Math.hypot(...line);
  if(depth<1.3*radius)return false;
  const rays=ringRays(unit(line)),reach=1.5*radius;
  for(const t of [.28,.63]){
    const point=along(inside,line,t);
    let hits=0;
    for(const [x,y,z] of rays){
      const {distance}=V.native.traceExhaust(parts,{point,direction:[x,-z,y]},reach);
      if(distance<reach&&distance>.5*radius)hits++;
    }
    if(hits<6)return false;
  }
  return true;
}
function detect({parts,bounds},diagnostics={}){
  const list=[],eligible=p=>!/^wheel_/.test(p.link)&&!['车轮','车灯','玻璃','车牌','车标'].includes(p.role)&&
    !decoration.test([p.name,p.material].join(' '));
  const inherited=new Map();
  const region={tail:bounds[1]+.22*(bounds[4]-bounds[1]),side:.24*(bounds[3]-bounds[0]),
    top:bounds[2]+.47*(bounds[5]-bounds[2])};
  for(const part of parts){
    if(!eligible(part))continue;
    const explicit=named(part),parent=!explicit&&pipeParent(part);
    contours(part,explicit?null:region,(loop,follow)=>{
      const c=measure(loop,bounds,explicit);
      if(c){
        c.hole=/exhaust[ ._-]?(?:hole|opening|bore)|排气孔|排气内壁/i.test(part.name+' '+part.material);
        if(!c.lipOnly)c.roll=follow(c);
        else if(c.axis===2&&c.center[1]<region.tail&&c.center[2]<region.top&&c.direction[1]>.15){
          // A steep downward bore has the opposite sign from a roof stack.
          // Only permit the reversal if the connected tube returns at its lip.
          c.roll=follow({...c,direction:c.direction.map(x=>-x)});
          if(c.roll)c.lipOnly=false;
        }
        if(parent&&c.axis===1&&!c.lipOnly)inherited.set(c,part);
        list.push(c);
      }
    });
  }
  // A car can have both named and unnamed pipes. Prefer a labelled lip,
  // then the outermost section of each pipe. A second section distinguishes
  // the physical direction of a tube from the bevel on its end.
  const depthKey=c=>Math.round(1e4*dot(c.center,c.axial));
  const bores=list.filter(p=>p.hole);
  for(const c of list)c.bore=c.explicit&&bores.some(p=>overlaps(c,p));
  list.sort((a,b)=>Number(b.bore)-Number(a.bore)||Number(b.explicit)-Number(a.explicit)||
    Number(!!b.roll)-Number(!!a.roll)||
    depthKey(b)-depthKey(a)||b.radius-a.radius);
  const selected=[],rejected=[],pipes=parts.filter(p=>eligible(p)&&named(p));
  const used=c=>selected.some(p=>overlaps(c,p)||p.lip&&overlaps(c,p.lip));
  for(const c of list){
    if(c.lipOnly||used(c))continue;
    const {center,direction,axial,radius,explicit}=c;
    // An anonymous round hole alone could be a grille, tow eye, or lamp
    // recess. Require corroborating depth from a similarly sized sleeve.
    const sleeve=list.find(p=>{
      if(p===c||!overlaps(c,p)||p.radius>radius*1.6||p.radius<radius*.47)return false;
      const depth=dot(sub(center,p.center),axial);
      return depth>(explicit?.8:1.3)*radius&&depth<Math.min(.55,9*radius);
    });
    const axisHint=sleeve?unit(sub(center,sleeve.center)):axial;
    const normal=sleeve&&dot(direction,axisHint)>.72?axisHint:direction;
    let lip=c.roll?{...c,...c.roll}:outerLip(c,normal,list,parts);
    // A labelled parent may contain an otherwise anonymous, bevelled pipe
    // with no second circular contour. Require actual side walls on this
    // primitive, plus a clear path through the bore and across the lip.
    // Keep ordinary geometric detection and all plume/plate vetoes intact.
    const single=!explicit&&!sleeve&&!c.roll&&(!lip||overlaps(c,lip));
    if(single){
      if(!inherited.has(c)||c.inner<.75*radius)continue;
      const inside=along(center,axial,-1.4*radius);
      if(!hasWalls([inherited.get(c)],inside,center,radius)||trace(parts,inside,axial,1.4*radius+.02))continue;
    }else if(!explicit||c.roll){
      if(!c.roll&&c.inner<.75*radius&&(!sleeve||sleeve.inner<.75*sleeve.radius))continue;
      if(!hasWalls(parts,lip?center:sleeve.center,lip?lip.center:center,radius))continue;
    }
    const choices=lip?[unit(sub(lip.center,center))]:[normal,axial,direction];
    const d=choices.find(q=>!trace(parts,center,q));
    if(!d){if(c.roll||explicit&&(c.bore||lip||sleeve))rejected.push(c);continue}
    if(!explicit){
      // A solid centre cap or a circular rear fog lamp closes the bore.
      if(trace(parts,along(center,d,-.02),d,.04))continue;
      if(trace(parts,center,d.map(t=>-t),Math.min(.04,.7*radius)))continue;
    }
    if(!lip&&explicit)lip=sleeveEnd(c,d,pipes);
    const origin=lip?.center??center;
    // Leave a little extra space at a cut lip for the lower-detail mesh.
    const position=along(origin,d,lip?Math.min(.012,.25*c.inner):.002);
    if(position.some(x=>Math.abs(x)>4))continue;
    if(blocked(parts,position,d,undefined,radius)||c.roll&&blocked(parts,origin,d,undefined,radius)){
      if(explicit||c.roll)rejected.push(c);
      continue;
    }
    selected.push({...c,explicit:explicit||single,position,direction:d,lip});
    if(selected.length>=MAX)break;
  }
  if(rejected.some(c=>!used(c)))diagnostics.skippedBlocked=true;
  return pairs(selected.sort((a,b)=>a.center[0]-b.center[0]||a.center[2]-b.center[2])
    .map(({position,direction,explicit,radius,center,lip,roll},i)=>({name:socket(i),position,direction,radius,
      ...(lip?{opening:lip.center,lipAdvanceMm:Math.round(1000*Math.hypot(...sub(lip.center,center)))}:{}),
      ...(roll?{boreDepthMm:Math.round(1000*roll.depth)}:{}),
      confidence:explicit&&lip?'high':'medium',reason:explicit?'named':roll?'bore':'rings',
      source:explicit?'named':'geometry',blocked:false})));
}

function resolve(m,override,{src={},point,extraJoints={}}={}){
  const legacy=Object.entries(src.exhaust||{}).filter(([k])=>emitter.test(k));
  const extra=Object.keys(extraJoints).filter(k=>emitter.test(k));
  const mode=override!==undefined?'manual':legacy.length||extra.length?'legacy':'auto';
  const diagnostics={};
  assert(mode!=='manual'||!extra.length,'请勿同时指定排气口和同名的附加关节。');
  const rows=mode==='manual'?override:mode==='legacy'?legacy.map(([name,p])=>{
    const position=point(p),angle=src.exhaustAngles?.[name];
    return {name,position,direction:angle?C.mounts.direction(C.mounts.orientation(angle,position)):rear};
  }):detect(m,diagnostics);
  assert(Array.isArray(rows)&&rows.length+extra.length<=MAX,'排气口数量须在 0 到 '+MAX+' 之间。');
  const items=Array.from(rows,(row,i)=>{
    const {position,direction=rear}=row||{},name=mode==='legacy'?row.name:socket(i);
    assert(vec(position)&&position.every((x,k)=>Math.abs(x)<=4&&x>=m.bounds[k]-.5&&x<=m.bounds[k+3]+.5),
      '排气口 '+(i+1)+' 位置超出范围。');
    assert(vec(direction),'排气口 '+(i+1)+' 方向无效。');
    return {name,position:[...position],direction:unit(direction),source:mode==='auto'?row.source:mode,
      ...(mode==='auto'?{radius:row.radius,confidence:row.confidence,reason:row.reason}:{}),
      ...(mode==='auto'&&row.boreDepthMm?{boreDepthMm:row.boreDepthMm}:{}),
      ...(mode==='auto'&&row.opening?{opening:row.opening,lipAdvanceMm:row.lipAdvanceMm}:{})};
  });
  return recheck({mode,items,...diagnostics,...(extra.length?{extra}:{}),
    ...(mode!=='legacy'&&items.length>10?{modifierSockets:true}:{})},m.parts,m.plates);
}
// The pivots follow the selected outlets and the vehicle envelope. Socket
// poses remain in world space until the normal rig writer makes them local.
function pivots(items,bounds){
  const mid=axes.map(k=>(bounds[k]+bounds[k+3])/2);
  const pipe=axes.map(k=>{
    const reach=Math.min(.35,.07*(bounds[k+3]-bounds[k]));
    const target=items.reduce((sum,p)=>sum+p.position[k]-reach*p.direction[k],0)/items.length;
    return Math.max(bounds[k],Math.min(bounds[k+3],target));
  });
  return {mid,pipe};
}
function append(bone,report,bounds){
  const [root,mesh,joint,tip,mount]=branchNames;
  const chain=report.items.length&&report.mode!=='legacy'&&bounds;
  if(chain){
    const {mid,pipe}=report.rig=pivots(report.items,bounds);
    bone(root,mid,'chassis');
    bone(mesh,mid,root);
    bone(joint,pipe,root);
  }
  for(const {name,position,direction:[x,y,z]} of report.items){
    const angle=[Math.atan2(x,-y),Math.atan2(z,Math.hypot(x,y))].map(r=>r*180/Math.PI);
    const rotation=C.hinges.math.quat(C.mounts.orientation(angle,position));
    bone(name,position,chain?joint:'chassis',{rotation});
  }
  if(chain){
    bone(tip,report.rig.pipe,joint);
    bone(mount,report.rig.pipe,joint);
  }
}
// Intermediate joints are owned by the generator. Do not allow arbitrary
// bones, links or subtrees to attach to this branch via imported settings.
function checkBindings(spec){
  const reserved=name=>branchNames.some(b=>b.toLowerCase()===String(name).toLowerCase());
  for(const [name,joint] of Object.entries(spec.extraJoints||{}))
    assert(!reserved(name)&&!reserved(joint?.parent),'invalid exhaust hierarchy');
  for(const link of Object.values(spec.bindings||{}))assert(!reserved(link),'invalid exhaust binding');
}
// Simplifying a panel may close a hole. Probe every emitted draw level
// with its own decoded indices and the final socket and plate frames.
function readPaths({gpu,levels},rig,items){
  if(!items.length)return [];
  const plates=rig.bones.filter(b=>/^plate_[fr]$/.test(b.name)).map(b=>b.world);
  const sockets=items.map(({name,radius})=>{
    const {world}=rig.bones.find(b=>b.name===name);
    return {name,radius,position:world.slice(12,15),direction:C.mounts.direction(world)};
  });
  return levels.flatMap((draws,layer)=>{
    const parts=[];
    for(const draw of draws){
      const {positions,min,max}=V.native._preview.geometry(gpu,draw.vb);
      const bounds=[min[0],-max[2],min[1],max[0],-min[2],max[1]];
      if(!sockets.some(({position})=>position.every((v,k)=>v>bounds[k]-.56&&v<bounds[k+3]+.56)))continue;
      for(let j=0;j<positions.length;j+=3){
        const z=positions[j+1];positions[j+1]=-positions[j+2];positions[j+2]=z;
      }
      parts.push({positions,bounds,indices:V.native.fragment.indices(gpu,draw)});
    }
    return sockets.map(({name,position,direction,radius})=>({
      layer,name,blocked:blocked(parts,position,direction,plates,radius)
    }));
  });
}
function verify(buffer,report,layout){
  if(!report)return;
  const rig=C.readRig(buffer),joints=rig.bones.filter(b=>emitter.test(b.name)&&b.end===b.index+1);
  const {near}=C.hinges.math;
  // A 0.13.2 report may already contain exhaust_11...exhaust_16.
  const expected=report.modifierSockets?socket:oldSocket;
  const names=new Set([...(report.extra||[]),...report.items.map(p=>p.name)]);
  assert(names.size===joints.length&&names.size===report.items.length+(report.extra?.length??0)&&names.size<=MAX&&
    joints.every(b=>names.has(b.name))&&(report.mode==='legacy'||report.items.every((p,i)=>p.name===expected(i))),
    '排气口数量或关节名称不一致。');
  let parent=0;
  if(report.rig){
    const {mid,pipe}=report.rig,[root,mesh,joint,tip,mount]=branchNames;
    const head=rig.bones.find(b=>b.name===root);
    assert(head&&head.parent===0&&report.items.length&&!report.extra&&vec(mid)&&vec(pipe),'invalid exhaust hierarchy');
    const branch=rig.bones.slice(head.index,head.end),jointIndex=head.index+2;
    assert.deepEqual(branch.map(b=>b.name),[root,mesh,joint,...report.items.map(p=>p.name),tip,mount]);
    assert.deepEqual(branch.map(b=>b.parent),[0,head.index,head.index,...Array(report.items.length+2).fill(jointIndex)]);
    for(const b of [branch[0],branch[1],branch[2],branch.at(-2),branch.at(-1)])
      assert(near(b.world.slice(12,15),b.index<jointIndex?mid:pipe,.00002),'invalid exhaust pivot');
    parent=jointIndex;
  }
  for(const {name,position,direction} of report.items){
    const b=joints.find(x=>x.name===name);
    assert(b?.parent===parent&&near(b.world.slice(12,15),position,.00002)&&near(C.mounts.direction(b.world),direction,.00002),
      '排气口位置或方向回读不一致 '+name);
  }
  return {count:joints.length,blocked:report.items.filter(o=>o.blocked).length,
    ...(layout?{paths:readPaths(layout===true?V.native.fragment.layout(buffer):layout,rig,report.items)}:{})};
}
function reductionParts(parts,report){
  if(!report?.items?.length)return parts;
  // Coarse material cells can merge separate tips or bridge the opening
  // with a bumper triangle. Refine only the lips and the narrow corridor
  // checked by the plume probes. The LOD budget still controls cell size.
  const zones=report.items.map(({position:p,direction:d=rear,radius=.05})=>{
    const r=Math.max(.04,Math.min(.14,1.55*radius)),back=Math.max(.075,1.4*r);
    const a=along(p,d,-back),b=along(p,d,.5);
    const low=axes.map(k=>Math.min(a[k],b[k])-r),high=axes.map(k=>Math.max(a[k],b[k])+r);
    return {p,d,r,back,low,high};
  });
  return parts.map(part=>{
    if(part.rimPlane||/^wheel_/.test(part.link))return part;
    const {positions:v,bounds:b}=part;
    let mask;
    for(const {p,d,r,back,low,high} of zones){
      if(b&&axes.some(k=>b[k]>high[k]||b[k+3]<low[k]))continue;
      for(let j=0;j<v.length;j+=3){
        const x=v[j]-p[0],y=v[j+1]-p[1],z=v[j+2]-p[2],t=x*d[0]+y*d[1]+z*d[2];
        if(t< -back||t>.5||x*x+y*y+z*z-t*t>r*r)continue;
        (mask??=new Uint8Array(v.length/3))[j/3]=1;
      }
    }
    return mask?{...part,outletEdge:mask}:part;
  });
}
module.exports={MAX,detect,resolve,append,verify,recheck,blocked,blockedByPlate,reductionParts,checkBindings};
