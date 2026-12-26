'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const {types}=require('./effects.cjs');

const protectedOwner=/^(?:wheel_|steering|mirror_|window_|windscreen|plate_)/;
const glass=/glass|lens|(?:^|[ _-])gls(?:[ _-]|$)|透镜|灯罩|灯玻璃/i;
const other=/interior|dashboard|windscreen|window|mirror|decal|sticker|platelight|仪表|后视镜|车窗|贴花|牌照灯/i;
const lampOwner=/^(?:headlightcase_[lr]f|taillightcase_[lr]|brakelight_m)$/;
function isLens(p,bounds){
  if(p.skipCoverRecognition)return false;
  if(p.coverRole)return p.coverRole==='cover'&&!p.pane&&!p.mirrorLens&&!protectedOwner.test(p.link);
  if(p.role!=='车灯'||p.pane||p.lampLens||p.lampU||p.mirrorLens||protectedOwner.test(p.link)||
    p.alphaMode!=='BLEND'||!Number.isFinite(p.alpha)||p.alpha<=0||p.alpha>=1)return false;
  const label=p.name+' '+p.material;
  if(other.test(label))return false;
  // Emissive textures can have an almost opaque blended backing. A
  // genuinely tinted lens can also carry a small emissive factor.
  const optical=glass.test(label);
  if(p.lampEmitter||Number.isInteger(p.lampTexture)){
    if(!optical||p.alpha>=.9)return false;
  }
  if(!optical&&(p.alpha>=.8||/plastic|metal|housing|bracket|backfac|emiss|emit|led|lights?[_ -]?(?:source|mask)|lmask|灯壳|支架|发光|灯芯/i.test(label)))
    return false;
  if(lampOwner.test(p.link))return true;
  // Shared shells sometimes stay on the body or a hatch instead of a
  // separate lamp joint. Only recognise these near the vehicle ends.
  const b=p.bounds;
  if(!b||!bounds)return optical;
  const offset=Math.abs((b[1]+b[4]-bounds[1]-bounds[4])*.5);
  return offset>.18*(bounds[4]-bounds[1])&&(optical||/lamp|light|车灯/i.test(label));
}
const opticalParts=require('./lamp-cover-parts.cjs');
function prepare(parts,bounds,options,model){
  return opticalParts.prepare(parts,bounds,options,isLens,model);
}
// Only bind the *outer* sheet proved by the fitted cells. A shared atlas
// can also carry opaque fasteners, seats and coloured optics. If the sheet
// itself mixes opaque and translucent faces leave it as a reference.
function bindClusterCovers(lamps,parts,plan,model){
  if(!plan||plan.mode==='off')return;
  const ids=new Set();
  for(const r of Object.values(lamps.recognition??{}))if(r.reason==='cluster')
    for(const id of r.lensIds??[])ids.add(id);
  if(!ids.size)return;
  const decode=require('./lamp-context.cjs').images(model);
  for(const p of parts){
    if(!ids.has(p.id)||p.coverRole||p.edit?.role||p.edit?.glassBinding||p.fixedGlass||p.pane||
      p.skipCoverRecognition||p.mirrorLens||p.alphaMode!=='BLEND'||!lampOwner.test(p.link)||
      !['车灯','玻璃','其他'].includes(p.role)||!p.uv||!p.textures?.base?.uv)continue;
    const image=decode(p);
    if(!image)continue;
    const {texel}=require('./lamp-context.cjs');
    const {indices:t,uv}=p;
    let transparent=true;
    for(let i=0;i<t.length&&transparent;i+=3){
      const coord=k=>(uv[2*t[i]+k]+uv[2*t[i+1]+k]+uv[2*t[i+2]+k])/3;
      const x=texel(coord(0),image.width,p.wrapS),y=texel(coord(1),image.height,p.wrapT);
      const alpha=p.alpha*image.rgba[4*(x+image.width*y)+3]/255;
      transparent=alpha>0&&alpha<.96;
    }
    const tint=transparent&&require('./lens-colour.cjs').lensColour(p,image);
    if(!tint)continue;
    Object.assign(p,tint,{role:'车灯',coverRole:'cover',coverSourceId:p.id,keep:true,sampledLens:true});
    const row={id:p.id,role:'cover',reason:'optical',faces:t.length/3,coverFaces:t.length/3,split:false};
    const existing=plan.parts.find(r=>r.id===p.id);
    if(existing)Object.assign(existing,row);else plan.parts.push(row);
  }
}
function preview(parts,lamps){
  // Reference glass can retain its ordinary material while still serving
  // as a cover in the geometry inspector. Never add it to the export twice.
  const references=new Set();
  for(const [key,r] of Object.entries(lamps?.recognition??{})){
    if(!lamps.opticalFaces?.[key]&&r.reason!=='cluster')continue;
    for(const id of r.lensIds??[r.lensId])if(id)references.add(id);
  }
  const result=parts.filter(p=>p.sourceLens||p.coverRole==='cover'||references.has(p.id)).map(p=>({
    id:p.id,sourceId:p.coverSourceId||p.id,positions:p.positions,indices:p.indices,
    ...(p.coverRemainder?.length?{remainingIndices:p.coverRemainder}:{})
  }));
  for(const name of lamps?.coverReport?.generated||[]){
    const fill=lamps.fills?.[name];
    if(fill)result.push({id:'@lens/'+name,generated:true,
      positions:fill.tube?.cover.positions??require('./lamps.cjs').lensPositions(name,fill),
      indices:fill.tube?.cover.indices??fill.indices});
  }
  return result;
}
// This pass runs after strip fitting, so only actual, finished lamp surfaces
// can receive an optional shell. Leave legacy standalone callers untouched.
function finish(lamps,parts,plan,joints={}){
  if(!plan)return;
  const originals=parts.filter(p=>p.sourceLens||p.coverRole==='cover');
  const report={...plan,preserved:originals.map(p=>p.id),generated:[]};
  lamps.coverReport=report;
  if(lamps.lenses)lamps.lenses={};
  if(plan.mode!=='assist'||lamps.style==='dots'||!lamps.fills)return;
  const used=new Set(),shells=originals.flatMap(opticalParts.coverBounds);
  // Prefer the primary emitter if other functions are fitted to the same panel.
  const rank=k=>k.startsWith('drlight_')&&lamps.separation?.[k.at(-2)]?.mode==='split'?-1:
    /^(headlight|taillight)_[lr]$/.test(k)?0:1;
  const names=Object.keys(lamps.fills).sort((a,b)=>rank(a)-rank(b));
  for(const name of names){
    const fill=lamps.fills[name],glassName=name+'_glass';
    if(!lamps.parents[name]||!lamps.points[name]?.length||!fill?.indices?.length||
      !lamps.strips?.[name]&&!lamps.areas?.[name]||Object.hasOwn(joints,glassName))continue;
    const id=lamps.surfaces[name]||fill.dominant;
    const b=opticalParts.extents(fill),front=b[1]+b[4]>=0;
    const group=(id||name)+'/'+(front?'f':'r')+(b[0]+b[3]<0?'l':'r');
    if(used.has(group)||shells.some(q=>opticalParts.nearCover(b,q)))continue;
    if(b.some(x=>Math.abs(x)>=3.997))continue;
    used.add(group);shells.push(b);
    (lamps.lenses??={})[name]=glassName;
    report.generated.push(name);
  }
}
function verifySettings(lamps,spec){
  const report=lamps.coverReport;
  if(!report){
    assert(spec.lampCovers===undefined,'missing lamp cover report');
    return;
  }
  const {mode,parts}=opticalParts.optionsOf(spec.lampCovers);
  assert.equal(report.mode,mode,'changed lamp cover mode');
  assert.deepEqual(report.overrides??{},parts,'changed lamp cover assignments');
  assert.deepEqual(report.preserved,(lamps.sourceLenses??[]).map(p=>p.id),'changed original lamp covers');
  assert.deepEqual(report.generated,Object.keys(lamps.lenses??{}),'changed generated lamp covers');
  for(const name of report.generated){
    assert(mode==='assist'&&lamps.style!=='dots'&&lamps.lenses[name]===name+'_glass'&&
      lamps.parents[name]&&lamps.points[name]?.length&&(lamps.areas?.[name]||lamps.strips?.[name]),
      'unexpected auxiliary lamp cover');
  }
}
function mark(lamps,parts){
  const bounds=[0,Infinity,0,0,-Infinity,0];
  for(const p of parts)if(p.bounds){
    bounds[1]=Math.min(bounds[1],p.bounds[1]);
    bounds[4]=Math.max(bounds[4],p.bounds[4]);
  }
  const covers=[];
  for(const p of parts)if(isLens(p,bounds)){
    p.sourceLens=true;p.paintable=false;p.keep=true;
    if(p.uv)p.lampUV=p.uv;
    covers.push({id:p.id,link:p.link,alpha:p.alpha});
  }
  if(covers.length)lamps.sourceLenses=covers;
}
// Coarse clusters on opposite sides of a narrow lamp aperture can seal
// the opening. Protect only the edges in front of a selected light source.
function markOpenings(parts,selected){
  const zones=[];
  for(const p of selected)if(p.lampCore&&p.bounds){
    const [x,y,z,r,t,h]=p.bounds;
    if(y*t<=0)continue;
    zones.push([x-.025,y-(y>0?.02:.16),z-.025,r+.025,t+(y>0?.16:.02),h+.025]);
  }
  if(!zones.length)return;
  for(const p of parts){
    const b=p.bounds;
    if(!b||p.lampCore||p.sourceLens||p.pane||p.lampDuplicate||
      (!p.lampHousing&&!/^(?:bumper|wing)_/.test(p.link)))continue;
    const v=p.positions;
    for(const q of zones){
      if(b[3]<q[0]||b[0]>q[3]||b[4]<q[1]||b[1]>q[4]||b[5]<q[2]||b[2]>q[5])continue;
      for(let i=0;i<v.length;i+=3){
        if(v[i]<q[0]||v[i]>q[3]||v[i+1]<q[1]||v[i+1]>q[4]||v[i+2]<q[2]||v[i+2]>q[5])continue;
        (p.lampEdge??=new Uint8Array(v.length/3))[i/3]=1;
      }
    }
  }
}
// An imported cover keeps the physical case joint. Only synthetic covers
// sit on a separate *_glass bone. Both use the stock transparent trim pass.
function checkDraw(gpu,{vb,shader,effect},bone){
  assert(bone&&!bone.lampLens&&!bone.lampControl&&!protectedOwner.test(bone.name)&&
    effect===types.trim&&(shader===3||shader>=5)&&vb.fields[3]?.width===4,'invalid lamp cover material');
  for(const [ch,value] of [[1,0xffffff3f],[12,2],[13,0x00808000]]){
    const field=vb.fields[ch];
    assert(field?.width===4,'missing lamp cover colour');
    for(let i=0;i<vb.n;i++)assert.equal(gpu.getUint32(field.offset+4*i,true),value,'invalid lamp cover colour');
  }
}
function verify({gpu,levels,buffer},bones,lamps,level,appearance){
  const covers=lamps.sourceLenses??[],ids=new Set(),targets=new Map();
  if(covers.length){
    require('./lens-shader.cjs').verify(buffer,gpu.byteOffset,lamps);
    const cpu=new DataView(buffer,16,gpu.byteOffset-16);
    const ref=at=>cpu.getUint32(at,true)-0x50000000;
    const shader=ref(ref(ref(ref(24)+16)+16)+8*3);
    assert(cpu.getUint32(shader,true)===types.trim&&cpu.getUint16(shader+56,true)===256&&
      cpu.getUint32(shader+60,true)===0xff02,'missing transparent lamp cover pass');
  }
  for(const {id,link,alpha,shader} of covers){
    assert(typeof id==='string'&&!ids.has(id)&&typeof link==='string'&&Number.isFinite(alpha)&&alpha>0&&alpha<1,
      'invalid lamp cover source');
    const key=link+'/'+(shader??3);
    ids.add(id);targets.set(key,(targets.get(key)||0)+1);
  }
  const sourceLensFaces=levels.map((draws,layer)=>{
    const missing=new Map(targets);
    let count=0;
    for(const draw of draws){
      if(draw.effect!==types.trim)continue;
      const bone=bones[gpu.getUint16(draw.vb.fields[8].offset,true)];
      if(bone?.lampLens)continue;
      if(appearance?.interiorPanes){
        const pane=require('./interior-pane.cjs');
        const k=require('./interior-render.cjs').binding(buffer,appearance,level,layer,draw.shader);
        if(pane.is(k)){
          pane.verifyDraw(gpu,draw,bone);
          pane.verifyMaterial(buffer,gpu.byteOffset,draw.shader,appearance,k);
          continue;
        }
      }
      checkDraw(gpu,draw,bone);
      const key=bone.name+'/'+draw.shader;
      assert(targets.has(key),'unexpected lamp cover owner or tint');
      // A single large primitive can span several draws on the same joint.
      missing.set(key,missing.get(key)-1);
      count+=V.native.fragment.indices(gpu,draw).length/3;
    }
    for(const remaining of missing.values())assert(remaining<=0,'missing transparent lamp cover');
    return count;
  });
  return covers.length?{sourceLensFaces}:{};
}
module.exports={isLens,mark,markOpenings,checkDraw,verify,prepare,finish,preview,verifySettings,bindClusterCovers};
