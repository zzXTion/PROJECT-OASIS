'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),C=V.compiler;
const {nearest}=require('./palette-colours.cjs');
const {makeAtlas,coordinates}=require('./source-colours.cjs');
const {loadImages}=require('./colour-input.cjs');
const paint=require('./paint.cjs');
const {artwork}=require('./emblem-art.cjs');
async function fingerprint(color,normal){
  const base=await V.io.digest(color);
  if(!normal)return base.slice(0,16);
  return (await V.io.digest(new TextEncoder().encode(base+await V.io.digest(normal)))).slice(0,16);
}
function inputs(id){
  return ['badges/'+id+'.color.dgtex','badges/'+id+'.normal.dgtex','badges/'+id+'.vibadge'];
}
async function prepare(m,spec,files){
  const mode=spec.appearance??'neutral';
  assert(['neutral','palette','source'].includes(mode),'未知外观设置');
  if(mode==='neutral')return;
  const paintMode=mode==='source'?(spec.paintMode??'native'):'native';
  assert(['native','source'].includes(paintMode),'unknown paint mode');
  const choice=paint.select(m.parts,spec.paintParts,m.sourceIds);
  const primary=choice.primary;
  const ids=paintMode==='native'?choice.ids:[];
  const active=new Set(ids);
  let triangles=0;
  for(const p of m.parts){
    p.paintable=active.has(p.id);
    if(p.paintable){
      p.nativePaint=true;p.keep=true;
      triangles+=p.indices.length/3;
    }
  }
  if(ids.length)m.paintFrame=paint.frame(m.parts);
  const panels=m.parts.filter(p=>(mode==='source'||p.role==='车标')&&!p.nativePaint&&!p.nativeTire&&!p.sourceLens&&p.role!=='玻璃'&&
    (p.role!=='车灯'||p.lampHousing&&!p.lampLens&&!p.lampDuplicate));
  const selected=primary&&nearest(primary);
  const detail={mode,primary:primary||null,palette:selected||null,paint:{mode:paintMode,ids,triangles}};
  const lining=m.shells?.report.panels.map(p=>p.id);
  if(lining?.length)detail.lining={ids:lining};
  if(!panels.length){
    if(!primary)m.warnings.push('未识别到车漆分件，保留默认车漆。');
    return {...detail,mode:'palette'};
  }
  // Palette paint still needs a private sheet for lettering and relief.
  // Ordinary unpainted panels, rims and glass retain their own surfaces.
  const emblems=panels.filter(p=>p.role==='车标');
  if(mode==='palette')Object.assign(detail,{requested:mode,mode:'source'});
  const maps=emblems.flatMap(p=>[p,p.textures?.normal,p.textures?.mr].filter(Boolean));
  const images=await loadImages(m.sourceModel,[...maps,...panels]),decoded=images.size;
  const sources=new Map();
  let pixels=16*1024*1024;
  for(const p of emblems){
    p.keep=true;p.emblem=true;
    const art=pixels>0&&artwork(p,images);
    if(!art)continue;
    pixels-=art.color.width*art.color.height;
    const imageIndex=-sources.size-1;
    sources.set(p.id,{...p,art,imageIndex,uv:art.uv,wrapS:art.wrapS,wrapT:art.wrapT,color:'#ffffff'});
    images.set(imageIndex,art.color);
  }
  const sheets=panels.map(p=>sources.get(p.id)||p);
  // A flat, dark swatch belongs to the generated return surfaces only.
  // Do not change the original paint mask or invent a source assignment.
  const swatch={id:'@panel-lining',color:'#24272a'};
  const {color,normal,tiles,masks}=makeAtlas(detail.lining?[...sheets,swatch]:sheets,images);
  if(detail.lining){
    detail.lining.tile=m.shells.tile=tiles[swatch.id];
    delete tiles[swatch.id];
  }
  const revision=await fingerprint(color,emblems.length?normal:null);
  const refs=m.artRefs=C.badgeTextures.keys(m.id,revision);
  const keys=[refs.color.key,refs.normal.key].map(x=>x.toString(16));
  const [c,n]=inputs(m.id);
  files[c]=C.badgeTextures.encode({key:refs.color.key,kind:'color',rgba:color});
  files[n]=C.badgeTextures.encode({key:refs.normal.key,kind:'normal',rgba:normal});
  const clipped=new Map();
  for(const [i,p] of panels.entries()){
    const tile=tiles[p.id],uv=coordinates(sheets[i],tile),alpha=masks.get(p.id);
    p.badgeUV=uv;p.paintable=false;p.sourceAtlas=true;
    if(!alpha)continue;
    // Clip a render copy only. Preserve original collision samples, damage
    // children, face references and the reported source triangle count.
    const {x:left,y:top,width,height}=tile,threshold=sheets[i].art.threshold;
    const copy={...p};
    V.badges.apply([copy],new Map([[p.id,{left,top,width,height,alpha,threshold,uv}]]));
    clipped.set(p,copy);
  }
  if(clipped.size)m.parts=m.parts.map(p=>clipped.get(p)||p);
  if(emblems.length)detail.emblems=emblems.map(p=>{
    const art=sources.get(p.id)?.art;
    return {id:p.id,link:p.link,relief:!!art?.relief,normal:!!art?.normal,
      masked:clipped.has(p),textured:!!art,faces:(clipped.get(p)||p).indices.length/3};
  });
  const needed=new Set(panels.filter(p=>p.uv&&Number.isInteger(p.imageIndex)).map(p=>p.imageIndex));
  const missing=[...needed].filter(k=>!images.has(k));
  if(missing.length)m.warnings.push('部分图像未能解码，相关分件仅使用材质底色。');
  return {...detail,keys,revision,tiles,images:decoded,missing,parts:panels.length};
}
async function directory(id,files){
  return C.badgeTextures.catalog(id,['','_mid','_hi'].map(s=>{
    const name=id+s+'.zft';return new File([files['models/'+name]],name);
  }));
}
async function validate(summary,files){
  const a=summary.appearance,art=inputs(summary.id);
  if(summary.lamps?.sourceLenses){
    const parts=new Map(summary.assignments.map(p=>[p.id,p])),painted=new Set(a?.paint?.ids);
    for(const {id,link} of summary.lamps.sourceLenses){
      const part=parts.get(id);
      assert(part&&!part.pane&&part.link===link&&!painted.has(id)&&!Object.hasOwn(a?.tiles||{},id),
        'invalid lamp cover assignment');
    }
  }
  if(a?.lining){
    const ids=summary.shells.panels.map(p=>p.id);
    assert.deepEqual(a.lining.ids,ids,'panel lining assignment mismatch');
    assert(new Set(ids).size===ids.length&&ids.every(id=>summary.damageParts.some(p=>p.ids.includes(id))),
      'invalid panel lining owner');
  }
  if(a?.paint){
    const {mode,ids,triangles}=a.paint;
    assert(['source','native'].includes(mode)&&Array.isArray(ids)&&new Set(ids).size===ids.length,
      'invalid paint report');
    assert(Number.isSafeInteger(triangles)&&triangles>=0&&triangles<=summary.sourceTriangles&&
      (ids.length?mode==='native'&&triangles>=ids.length&&a.primary:triangles===0),'invalid paint coverage');
    const parts=new Map(summary.assignments.map(p=>[p.id,p]));
    for(const id of ids){
      const part=parts.get(id);
      assert(part&&!part.pane&&!/^(?:wheel_|steering)/.test(part.link)&&!Object.hasOwn(a.tiles||{},id),
        'invalid native paint target');
    }
    const colour=a.primary&&nearest(a.primary);
    assert(a.palette?.key===colour?.key&&a.palette?.rgb===colour?.rgb&&
      summary.definitions.paintKey===colour?.key,'paint palette mismatch');
  }
  if(a?.mode!=='source'){
    assert(!art.some(k=>Object.hasOwn(files,k))&&!summary.definitions.atlasSurface,'Unexpected texture data');return;
  }
  assert(summary.definitions.atlasSurface===true&&Array.isArray(a.keys)&&a.keys.length===2);
  for(const [i,kind] of ['color','normal'].entries()){
    const info=C.badgeTextures.inspect(files[art[i]]);
    assert.equal(info.kind,kind);assert.equal(info.key.toString(16),a.keys[i]);
  }
  const rgba=C.badgeTextures.decode(files[art[0]]).rgba;
  if(a.emblems){
    const parts=new Map(summary.assignments.map(p=>[p.id,p]));
    assert(Array.isArray(a.emblems)&&a.emblems.length&&new Set(a.emblems.map(e=>e.id)).size===a.emblems.length);
    for(const e of a.emblems)assert(parts.get(e.id)?.link===e.link&&Object.hasOwn(a.tiles,e.id)&&
      Number.isSafeInteger(e.faces)&&e.faces>0,'invalid emblem assignment');
    if(a.requested==='palette')assert.equal(a.emblems.length,Object.keys(a.tiles).length);
  }
  assert.equal(a.revision,await fingerprint(rgba,a.emblems?C.badgeTextures.decode(files[art[1]]).rgba:null));
  if(a.lining){
    const {x,y,width,height}=a.lining.tile,offset=4*(2048*(y+2)+x+2);
    assert(width===4&&height===4&&Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&x<=2044&&y>=0&&y<=2044&&
      [36,39,42,255].every((c,i)=>rgba[offset+i]===c),'invalid panel lining colour');
  }
  const refs=C.badgeTextures.keys(summary.id,a.revision);
  assert.deepEqual(a.keys,[refs.color.key,refs.normal.key].map(x=>x.toString(16)));
  assert.equal(await V.io.digest(await directory(summary.id,files)),await V.io.digest(files[art[2]]),'Atlas directory mismatch');
}
module.exports={inputs,prepare,directory,validate};
