'use strict';
const assert=require('node:assert/strict');
const {coordinates}=require('./source-colours.cjs');
const inferred=require('./interior-display-infer.cjs');
// Validate the source rectangle before repurposing it. If a chart cannot be
// separated reliably, keep the original opaque composite in both atlases.
function overlaps(t,other,pad){
  return t.x+t.width+2*pad>other.x&&other.x+other.width+2*pad>t.x&&
    t.y+t.height+2*pad>other.y&&other.y+other.height+2*pad>t.y;
}
function isolated(tiles,id,size,pad){
  const t=tiles[id];
  if(!t||![t.x,t.y,t.width,t.height].every(Number.isInteger)||t.width<1||t.height<1||
     t.x<pad||t.y<pad||t.x+t.width+pad>size||t.y+t.height+pad>size)return false;
  return Object.keys(tiles).every(k=>k===id||!overlaps(t,tiles[k],pad));
}
function eligibility(row,atlas,r,measured){
  const {p,report}=row;
  // A nameless instrument may retain its original body grouping. Require
  // both the fitted cockpit location and a verified emissive panel scan.
  const owner=p.cabinOwnership;
  const cockpit=(p.role==='其他'||p.role==='车身')&&p.link==='chassis'&&owner?.id===p.id&&
    owner?.reason==='cockpit-zone'&&owner.confidence>=.9&&row.emit&&row.em&&measured.has(p.id);
  if(p.role!=='内饰'&&!cockpit||p.lampName||p.diodeStrip||p.ledFloor)return 'not-cabin';
  if(p.edit?.color||p.cabinEdit?.color)return 'manual-color';
  if(row.blend)return 'alpha-layer';
  if(p.alphaMode==='MASK'){
    const mask=atlas.masks?.get(p.id),threshold=row.sheet.art?.threshold;
    if(!mask||mask.length!==row.tile.width*row.tile.height||!(threshold>0&&threshold<=1))return 'alpha-layer';
  }
  if(row.missingBase||row.missing)return 'missing-map';
  if(!row.emit&&!p.cabinPbr?.unlit&&!(row.tex&&inferred.qualifies(p.inferredDisplay)))return 'no-signal';
  if(!isolated(atlas.tiles,p.id,r.SIZE,r.PAD))return 'shared-chart';
  if(report?.skipped||report?.fallback||report?.conflicts)return 'unresolved';
  if(!row.tile.box&&(row.tex||row.em||row.col))return 'missing-chart';
  return null;
}
function sequence(row,budget,r,mask){
  const {p,tile}=row,{width:w,height:h}=tile;
  const unlit=!!p.cabinPbr?.unlit&&!row.emit;
  const infer=!unlit&&!row.emit&&p.inferredDisplay;
  const base={...row,scale:null};
  const f=unlit||infer?[1,1,1]:p.cabinPbr.emissiveFactor;
  const strength=unlit||infer?1:p.cabinPbr.emissiveStrength??1;
  const ceiling=Math.max(...f)*strength;
  if(!(ceiling>0&&Number.isFinite(ceiling)))return {reason:'no-signal'};
  // glTF emissive RGB ignores emissive alpha, vertex colour and base
  // factor. Use the identical triangle footprint with independent map UVs.
  const source={...base,p:{...p,alphaMode:'OPAQUE'},tex:row.em,col:null,
    factor:[f[0]*strength,f[1]*strength,f[2]*strength,1]};
  const pixels=w*h,colors=new Uint32Array(pixels),marks=new Uint32Array(pixels);
  const radiance=new Float32Array(3*pixels),guard=new Uint8Array(pixels);
  // Geometry clipping uses only base alpha. Preserve its mask and protect
  // hidden pixels from the edge expansion performed for bilinear filtering.
  if(mask)for(let k=0;k<pixels;k++)guard[k]=+(mask[k]<255*row.sheet.art.threshold);
  const rgb=new Float64Array(4),aux=new Float64Array(4),emit=new Float64Array(4);
  const flag=r.USED|r.LIT;
  let peak=0,conflict=false;
  const target={...row,uv:coordinates(row.sheet,tile)};
  const ok=r.raster(target,tile,budget,(k,j,s,t,g)=>{
    if(mask&&guard[k])return;
    if(g&&!g.nx)r.footprint(row,j,g);
    r.foreground(base,j,s,t,g,rgb,aux);
    if(mask&&rgb[3]===0){guard[k]=1;return}
    if(infer){
      // Without an authored light channel, split ONLY the brighter ink
      // from the measured linear base. Keep hue and the dark floor. Half
      // the energy stays diffuse even for white symbols at full strength.
      const x=Math.min(1,Math.max(0,(Math.max(rgb[0],rgb[1],rgb[2])-.035)/.14));
      const fraction=.5*x*x*(3-2*x);
      for(let c=0;c<3;c++){emit[c]=rgb[c]*fraction;rgb[c]-=emit[c]}
    }else if(unlit)emit.set(rgb);
    else r.foreground(source,j,s,t,g,emit,aux);
    if(unlit||row.graphic)rgb.fill(0);
    r.merge(colors,k,flag|r.byte(rgb[0])|r.byte(rgb[1])<<8|r.byte(rgb[2])<<16);
    const index=k*3;
    // Check emission separately: identical albedo can hide a UV overlap.
    if(marks[k])for(let c=0;c<3;c++){
      if(Math.abs(radiance[index+c]-emit[c])>1/255)conflict=true;
    }
    if(colors[k]&r.CONFLICT)conflict=true;
    marks[k]=1;
    for(let c=0;c<3;c++){
      radiance[index+c]=emit[c];
      peak=Math.max(peak,emit[c]);
    }
  },null,guard);
  if(!ok)return {reason:'coverage-budget'};
  if(conflict)return {reason:'overlap'};
  if(!Number.isFinite(peak)||peak<=0)return {reason:'black'};
  if(infer){
    // A severely reduced chart may have lost either all its symbols or
    // their separations. Do not turn that approximation into a light box.
    let covered=0,bright=0;
    for(let i=0;i<pixels;i++)if(marks[i]){
      covered++;
      const j=3*i;
      if(Math.max(radiance[j],radiance[j+1],radiance[j+2])>=.5/255)bright++;
    }
    if(covered<128||bright<4||bright>.5*covered||peak>.5)return {reason:'unresolved'};
  }
  return {peak,row,colors,radiance,marks,guard,signal:infer?'inferred':unlit?'unlit':row.em?'texture':'factor'};
}
function commit(item,gain,atlas,r){
  const {row,colors,marks,guard,radiance,peak}=item,t=row.tile;
  const {x,y,width:w,height:h}=t;
  const {color,normal}=atlas;
  // A single scale preserves the colour of all HDR glyphs on one screen.
  // Quantising a chart to all black would erase it, so decline that split.
  const scale=255/Math.max(peak,gain);
  let nonzero=false;
  for(let i=0;i<marks.length;i++)if(marks[i]){
    const j=i*3;
    marks[i]=Math.round(radiance[j]*scale)|Math.round(radiance[j+1]*scale)<<8|Math.round(radiance[j+2]*scale)<<16;
    if(marks[i])nonzero=true;
  }
  if(!nonzero)return null;
  if(t.box&&!row.sheet.cabinGrid)r.skirt(colors,marks,guard,w,h);
  if(item.signal==='inferred'){
    let active=0;
    for(const value of marks)if(value)active++;
    if(active<4||active>.55*w*h)return null;
  }
  let lit=0,max=0;
  for(let j=-r.PAD;j<h+r.PAD;j++)for(let i=-r.PAD;i<w+r.PAD;i++){
    const k=t.box?Math.min(h-1,Math.max(0,j))*w+Math.min(w-1,Math.max(0,i)):0;
    const at=4*((y+j)*r.SIZE+x+i),base=colors[k],e=marks[k];
    color[at]=base&255;color[at+1]=base>>8&255;color[at+2]=base>>16&255;
    normal[at]=e&255;normal[at+1]=e>>8&255;normal[at+2]=e>>16&255;normal[at+3]=255;
    if(e&&i>=0&&j>=0&&i<w&&j<h){
      lit++;max=Math.max(max,e&255,e>>8&255,e>>16&255);
    }
  }
  return {mode:'emissive',signal:item.signal,lit,max,peak,compressed:peak>gain};
}
function bake(groups,detail,atlas,spec,r){
  if(spec?.appearance!=='source'||spec.cabinProbe)return;
  const measured=new Set((detail.cabinMaterialStudy?.samples??[]).filter(s=>
    s.available&&s.selector===57&&s.screen?.source==='emission-map'&&s.screen.lit>0).map(s=>s.id));
  const parts=[],pending=[],budget={left:32*1024*1024};
  let peak=0;
  for(const group of groups.values())for(const row of group){
    if(row.p.cabinFinish!=='display')continue;
    const result={id:row.p.id,mode:'static'};
    if(row.p.inferredDisplay)result.evidence=row.p.inferredDisplay;
    parts.push(result);
    const reason=eligibility(row,atlas,r,measured);
    if(reason){result.reason=reason;continue}
    const staged=sequence(row,budget,r,row.p.alphaMode==='MASK'&&atlas.masks.get(row.p.id));
    if(staged.reason){result.reason=staged.reason;continue}
    pending.push({result,staged});peak=Math.max(peak,staged.peak);
  }
  if(!parts.length)return;
  const gain=peak<=1?1:peak<=3?3:30;
  // The paired private atlas must retain a conventional surface owner. Only
  // real panel rows qualify here, excluding swatches and generated edge tiles.
  const owners=Array.from(groups.values()).reduce((n,rows)=>n+rows.length,0);
  const onlyScreens=owners===pending.length&&pending.every(({staged})=>staged.peak*255/gain>=.5);
  let active=0;
  for(const {result,staged} of pending){
    if(onlyScreens){result.reason='no-surface';continue}
    const split=commit(staged,gain,atlas,r);
    if(split){Object.assign(result,split);active++}
    else result.reason='below-precision';
  }
  detail.interiorDisplay={version:1,active,gain:active?gain:1,parts,runtimeVerified:false};
}
function validate(a,normal){
  const report=a.interiorDisplay;
  if(!report)return;
  const ids=new Set(a.cabinParts.filter(p=>p.selector===57).map(p=>p.id));
  const coverage=new Map(a.cabinDecals?.parts.map(r=>[r.id,r]));
  const selected=new Set();
  assert(report.version===1&&report.runtimeVerified===false&&Array.isArray(report.parts)&&
    report.parts.length&&[1,3,30].includes(report.gain),'invalid screen report');
  let active=0,peak=0;
  for(const row of report.parts){
    assert(ids.delete(row.id)&&Object.hasOwn(a.tiles,row.id),'invalid screen owner');
    if(row.mode==='static'){
      assert(['not-cabin','manual-color','alpha-layer','missing-map','no-signal','shared-chart','unresolved',
        'missing-chart','coverage-budget','overlap','black','below-precision','no-surface'].includes(row.reason),'invalid screen fallback');
      continue;
    }
    assert(row.mode==='emissive'&&['unlit','texture','factor','inferred'].includes(row.signal)&&Number.isFinite(row.peak)&&
      row.peak>0&&row.compressed===(row.peak>report.gain)&&isolated(a.tiles,row.id,2048,8),'invalid screen chart');
    const trace=coverage.get(row.id);
    if(row.signal==='inferred'){
      const e=row.evidence,t=a.tiles[row.id];
      assert(!trace&&inferred.qualifies(e)&&Number.isSafeInteger(e.faces)&&e.faces>=2&&
        typeof e.source==='string'&&Object.hasOwn(a.tiles,e.source)&&row.peak<=.5&&row.lit>=4&&
        row.lit<=.55*t.width*t.height,'unverified inferred screen');
    }else if(row.signal!=='unlit')assert(trace?.emitted>0&&!trace.skipped&&!trace.fallback&&!trace.conflicts&&
      !trace.missingEmission&&!trace.missingBase,'unresolved screen source');
    active++;peak=Math.max(peak,row.peak);selected.add(row.id);
    const {x,y,width:w,height:h}=a.tiles[row.id];
    let max=0,lit=0;
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const k=4*((j+y)*2048+x+i),v=Math.max(normal[k],normal[k+1],normal[k+2]);
      if(v>0)lit++;
      max=Math.max(max,v);
    }
    assert(lit>0&&lit===row.lit&&max===row.max&&Math.abs(max-255*Math.min(1,row.peak/report.gain))<=.501,
      'invalid screen emission pixels');
  }
  assert(!ids.size&&active===report.active&&report.gain===(peak<=1?1:peak<=3?3:30),'invalid screen totals');
  if(a.interior){
    assert(a.cabinNative?.group==='auto'&&a.cabinFidelity?.parts,'missing screen draw report');
    // A simplified LOD can discard a tiny panel. Only rows retaining faces
    // in the exported mesh may use the dedicated screen shader in that LOD.
    for(const level of ['base','mid','hi']){
      let visible=false;
      for(const part of a.cabinFidelity.parts){
        const layer=part.layers[level],expected=selected.has(part.id)&&layer.faces>0;
        assert((layer.binding==='@display')===expected,'screen assignment mismatch');
        visible||=expected;
      }
      assert(a.interior.tiers[level].passes.includes('@display')===visible,'screen pass coverage mismatch');
    }
  }
}
module.exports={bake,validate};
