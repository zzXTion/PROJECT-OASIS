'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),C=V.compiler;
const {nearest}=require('./palette-colours.cjs');
const {makeAtlas,coordinates}=require('./source-colours.cjs');
const {loadImages}=require('./colour-input.cjs');
const cabinChart=require('./cabin-chart.cjs');
const interiorDetail=require('./interior-detail.cjs');
const wheelDecals=require('./wheel-decals.cjs');
const paint=require('./paint.cjs');
const {artwork,artworkPlan}=require('./emblem-art.cjs');
async function fingerprint(color,normal){
  const base=await V.io.digest(color);
  if(!normal)return base.slice(0,16);
  return (await V.io.digest(new TextEncoder().encode(base+await V.io.digest(normal)))).slice(0,16);
}
function inputs(id){
  return ['badges/'+id+'.color.dgtex','badges/'+id+'.normal.dgtex','badges/'+id+'.vibadge'];
}
// Several nodes often share one decal image. Rasterise each distinct finish
// only once and retain each mesh's own coordinates. Divide the 16 MP artwork
// budget among finishes instead of dropping all the later badges.
function prepareEmblems(emblems,images){
  const plans=new Map(),jobs=new Map(),sources=new Map();
  for(const p of emblems){
    p.keep=true;p.emblem=true;
    const plan=artworkPlan(p,images);
    if(!plan)continue;
    plans.set(p.id,plan);
    if(!jobs.has(plan.key))jobs.set(plan.key,{part:p,index:-jobs.size-1,plan});
  }
  const edge=Math.min(1024,Math.floor(Math.sqrt(16*1024*1024/Math.max(1,jobs.size))));
  for(const job of jobs.values()){
    job.art=artwork(job.part,images,edge,job.plan);
    if(job.art)images.set(job.index,job.art.color);
  }
  for(const p of emblems){
    const plan=plans.get(p.id),job=plan&&jobs.get(plan.key);
    if(!job?.art)continue;
    const art={...job.art,uv:plan.uv};
    sources.set(p.id,{...p,art,imageIndex:job.index,uv:art.uv,wrapS:art.wrapS,wrapT:art.wrapT,color:'#ffffff'});
  }
  return {plans,sources};
}
function textureReport(panels,images,audit,plans,sources){
  const base=new Set(),aux=new Set(),issues=[];
  let fallbackParts=0,detailFallbackParts=0,issueCount=0;
  function issue(id,slot,imageIndex,reason){
    issueCount++;
    if(issues.length<64)issues.push({id,slot,imageIndex,reason});
  }
  for(const p of panels){
    const i=p.imageIndex;
    if(Number.isInteger(i)){
      base.add(i);
      if(!p.uv||!images.has(i)){
        fallbackParts++;
        issue(p.id,'base',i,!p.uv?'missing-uv':audit.failures.get(i)||'missing');
      }
    }
    if(p.role!=='车标')continue;
    const plan=plans.get(p.id),art=sources.get(p.id)?.art;
    const start=issueCount;
    for(const slot of ['normal','mr']){
      const map=p.textures?.[slot],j=map?.imageIndex;
      if(!Number.isInteger(j))continue;
      aux.add(j);
      if(!art||!(slot==='normal'?plan.n:plan.m)){
        issue(p.id,slot,j,!map.uv?'missing-uv':audit.failures.get(j)||(!art?'no-artwork':'incompatible-uv'));
      }
    }
    if(!art&&Number.isInteger(i)&&['MASK','BLEND'].includes(p.alphaMode))
      issue(p.id,'mask',i,'no-artwork');
    if(issueCount>start)detailFallbackParts++;
  }
  const missing=[...base].filter(k=>!images.has(k)),missingAux=[...aux].filter(k=>!images.has(k));
  return {missing,missingAux,textures:{baseTotal:base.size,baseDecoded:base.size-missing.length,
    auxTotal:aux.size,auxDecoded:aux.size-missingAux.length,fallbackParts,detailFallbackParts,
    resized:audit.resized,issueCount,issues}};
}
async function prepare(m,spec,files){
  const mode=spec.appearance??'neutral';
  assert(['neutral','palette','source'].includes(mode),'未知外观设置');
  const neutral=mode==='neutral',edges=m.doorEdges;
  if(neutral&&!edges)return;
  const paintMode=mode==='source'?(spec.paintMode??'native'):'native';
  assert(['native','source'].includes(paintMode),'unknown paint mode');
  const choice=neutral?{ids:[]}:paint.select(m.parts,spec.paintParts,m.sourceIds);
  const primary=choice.primary;
  const ids=paintMode==='native'?choice.ids:[];
  const active=new Set(ids);
  let triangles=0;
  if(!neutral)for(const p of m.parts){
    p.paintable=active.has(p.id);
    if(p.paintable){
      p.nativePaint=true;p.keep=true;
      triangles+=p.indices.length/3;
    }
  }
  if(ids.length)m.paintFrame=paint.frame(m.parts);
  const panels=neutral?[]:m.parts.filter(p=>(mode==='source'||p.role==='车标')&&!p.nativePaint&&!p.nativeTire&&!p.sourceLens&&p.role!=='玻璃'&&
    (p.role!=='车灯'||p.lampHousing&&!p.lampLens&&!p.lampDuplicate));
  const owners=mode==='source'&&!spec.cabinProbe?require('./interior-ownership.cjs').detect(m,panels,spec):[];
  if(owners.length){
    const map=new Map(owners.map(o=>[o.id,o]));
    for(const p of panels)if(map.has(p.id))p.cabinOwnership=map.get(p.id);
  }
  const selected=primary&&nearest(primary);
  const detail=neutral?{mode}:{mode,primary:primary||null,palette:selected||null,paint:{mode:paintMode,ids,triangles}};
  if(owners.length)detail.cabinOwnership=owners;
  const lining=m.shells?.report.panels.map(p=>p.id);
  if(!neutral&&lining?.length)detail.lining={ids:lining};
  const painted=ids.length?m.parts.filter(p=>p.nativePaint):[];
  // Palette paint still needs a private sheet for lettering and relief.
  // Ordinary unpainted panels, rims and glass retain their own surfaces.
  const emblems=panels.filter(p=>p.role==='车标');
  // Optional relief maps must not displace the colour of the dashboard.
  const aux=emblems.flatMap(p=>[p.textures?.normal,p.textures?.mr].filter(Boolean));
  const paintMaps=spec.bodyFinish!==undefined?[]:painted.map(p=>p.textures?.mr).filter(Boolean);
  const audit={},maps=[...emblems,...panels.filter(p=>p.role==='内饰'),...panels,...aux,...paintMaps].filter(p=>p.uv);
  // Only imported covers use a base-colour texture. Keep explicit tints
  // absolute and never sample the emissive fallback of a light source.
  const lenses=mode==='source'&&m.lamps?.sourceLenses?.length?m.parts.filter(p=>
    p.sourceLens&&!p.sampledLens&&p.textures?.base?.uv&&!spec.lensTint?.[V.model.lensTint.side(p.bounds,m.bounds)]):[];
  maps.push(...lenses);
  for(const p of panels)if(p.cabinGraphic)maps.push(p.cabinGraphic);
  const cabinInputs=new Set(panels.filter(p=>p.role==='内饰'||p.cabinOwnership||V.cabin.trim(p))
    .flatMap(p=>[p.imageIndex,p.cabinGraphic?.imageIndex]).filter(Number.isInteger));
  const images=await loadImages(m.sourceModel,maps,audit,cabinInputs),decoded=images.size;
  for(const p of panels)if(p.cabinGraphic){
    const {imageIndex,uv,wrapS,wrapT,color}=p.cabinGraphic;
    if(images.has(imageIndex))Object.assign(p,{imageIndex,uv,wrapS,wrapT,color});
    else m.warnings.push('内饰显示图读取失败，已保留材质底色 · '+p.id);
  }
  if(lenses.length){
    const {lensColour}=require('./lens-colour.cjs');
    for(const p of lenses){
      const tint=lensColour(p,images.get(p.textures.base.imageIndex));
      if(tint)Object.assign(p,tint);
    }
    require('./lens-shader.cjs').configure(m.lamps,m.parts,m.bounds,spec.lensTint);
  }
  if(mode==='source'&&!spec.cabinProbe)require('./interior-display-infer.cjs').partition(m,panels,images,audit.cabinSources);
  Object.assign(detail,require('./atlas-shader.cjs').prepareFinishes(panels,painted,images));
  const cabin=!!detail.cabinParts?.length;
  const full=cabin?new Map(images):images;
  if(cabin){
    for(const [i,map] of audit.cabinSources??[])full.set(i,map);
    const emission=panels.filter(p=>p.cabinFinish).map(p=>p.textures?.emission)
      .filter(t=>t?.uv&&!full.has(t.imageIndex));
    if(emission.length)for(const [i,map] of await loadImages(m.sourceModel,emission))full.set(i,map);
    const measured=await require('./cabin-source-material.cjs').apply(panels,m.sourceModel,detail,full,m,!spec.cabinProbe);
    if(!spec.cabinProbe){
      interiorDetail.capture(detail,panels,full,m.sourceModel);
      await require('./interior-plan.cjs').capture(detail,panels,measured??full,m.sourceModel,spec.cabinOverrides);
      if(detail.cabinChoices?.length&&m.bounds?.length===6&&m.bounds.every(Number.isFinite))
        detail.cabinChoiceBounds=Array.from(m.bounds);
    }
  }
  if(spec.bodyFinish!==undefined&&painted.length){
    assert(['solid','satin','matte','metallic'].includes(spec.bodyFinish),'Invalid paint finish');
    detail.bodyFinish=spec.bodyFinish;
  }
  if(paintMaps.length)detail.paintMaps={
    requested:new Set(paintMaps.map(p=>p.imageIndex)).size,
    sampled:new Set(paintMaps.filter(p=>p.uv&&images.has(p.imageIndex)).map(p=>p.imageIndex)).size
  };
  if(detail.paintMaps&&detail.paintMaps.sampled<detail.paintMaps.requested)
    m.warnings.push('部分主漆金属与粗糙度贴图缺失或缺少 UV，已使用普通漆参数。');
  if(!panels.length&&!edges){
    if(!primary)m.warnings.push('未识别到车漆分件，保留默认车漆。');
    return {...detail,mode:'palette'};
  }
  if(mode!=='source')Object.assign(detail,{requested:mode,mode:'source'});
  const {plans,sources}=prepareEmblems(emblems,images);
  const report=textureReport(panels,images,audit,plans,sources);
  if(report.textures.fallbackParts)m.warnings.push('部分分件缺少可用的主色贴图或 UV，已使用材质底色。');
  if(report.textures.detailFallbackParts)m.warnings.push('部分车标缺少可用的法线、粗糙度图或遮罩，请检查贴图和 UV。');
  const sheets=panels.map(p=>{
    if(p.role==='车标')return sources.get(p.id)||p;
    if(p.role==='车轮')return wheelDecals.sheet(p,m.wheels,images);
    const sheet=cabinChart.prepare(p,full);
    // Preserve the glTF cutoff after applying the material's alpha factor.
    // A BLEND surface has no binary silhouette and must stay intact.
    if(!p.cabinFinish||p.alphaMode!=='MASK'||!sheet.uv||!images.has(p.imageIndex)&&!sheet.cabinVertex)return sheet;
    if(p.cabinGraphic&&!sheet.cabinVertex)return sheet;
    const threshold=(p.alphaCutoff??.5)/(p.alpha??1);
    return threshold>0?{...sheet,art:{threshold}}:sheet;
  });
  // A flat, dark swatch belongs to the generated return surfaces only.
  // Do not change the original paint mask or invent a source assignment.
  const swatch={id:'@panel-lining',color:'#24272a'};
  const tilesIn=detail.lining?[...sheets,swatch]:sheets.slice();
  if(edges)tilesIn.push({id:'@door-edges',color:edges.report.color,edgeSwatch:true});
  // Keep the exterior allocation independent of newly discovered trim.
  // Supply the old source domain to inventory only; shading and baking
  // always consume the actual classified chart.
  for(const [i,p] of panels.entries())if(p.cabinOwnership){
    tilesIn[i]=sheets[i]={...sheets[i],cabinOriginal:{...p,cabinFinish:undefined,cabinOwnership:undefined,
      cabinFaceSelectors:undefined,cabinZoneSelectors:undefined}};
  }
  const custom=require('./interior-choices.cjs').swatches(detail,m.warnings,spec.cabinOverrides);
  tilesIn.push(...custom);
  const cutouts=new Map();
  if(cabin)m.cabinReference=require('./cabin-budget.cjs').reference(panels,tilesIn,images,cutouts);
  let atlas=cabin?await require('./cabin-source-normal.cjs').bake(tilesIn,images,m.sourceModel,full):null;
  if(cabin&&!atlas){
    // Extremely fragmented models can exhaust the padding budget. Restore
    // their original source UVs as well as the earlier allocation together.
    for(const [i,p] of panels.entries())if(p.cabinFinish){
      const prev=cabinChart.compact(p,images);
      tilesIn[i]=sheets[i]=sheets[i].art?{...prev,art:sheets[i].art}:prev;
    }
    detail.cabinAtlas={fallback:'allocation-limit'};
    m.warnings.push('内饰独立图块无法容纳，已保留原色图集和原有分件 UV。');
  }
  atlas??=makeAtlas(tilesIn,images);
  const {color,normal,tiles,masks}=atlas;
  require('./interior-choices.cjs').collect(detail,custom,tiles);
  if(atlas.report){
    detail.cabinNormals=atlas.report;
    detail.cabinAtlas=atlas.allocation;
    const missing=Object.values(atlas.report.decisions).filter(v=>!['no-map','zero-scale','baked','flat'].includes(v)).length;
    if(missing)m.warnings.push('有 '+missing+' 件内饰法线不可用或超出采样预算，已保留平坦法线。');
    const failed=Object.keys(atlas.allocation.vertexErrors).length;
    if(failed)m.warnings.push('有 '+failed+' 件内饰顶点色未能完整烘焙，详见内饰图集报告。');
  }
  if(cabin)await require('./cabin-decals.cjs').apply(panels,sheets,detail,full,m,atlas,spec);
  const fine=cabin?interiorDetail.prepare(detail,panels,sheets,atlas):null;
  if(edges){
    require('./door-edges.cjs').applyAtlas(edges,detail,tiles['@door-edges']);
    delete tiles['@door-edges'];
  }
  cabinChart.warnDark(sheets,tiles,color,m.warnings);
  if(detail.lining){
    detail.lining.tile=m.shells.tile=tiles[swatch.id];
    delete tiles[swatch.id];
  }
  if(cabin){
    const native=require('./cabin-native.cjs');
    const plan=detail.cabinNative=native.create(detail,spec.cabinProbe);
    if(plan.chart)native.chart(detail,tiles,color);
    if(plan.group!=='auto')m.warnings.push('内饰实机对照 '+plan.group+(plan.chart?' · 仅用于色卡测量。':' · 保留此编号用于对照。'));
    if(plan.profiles.some(p=>p.fallback))m.warnings.push('部分内饰没有足够的同类原车图层样本，已保留原有材质路径。');
  }
  const revision=await fingerprint(color,emblems.length||detail.cabinNormals?.accepted||detail.interiorDisplay?.active?normal:null);
  const refs=m.artRefs=C.badgeTextures.keys(m.id,revision);
  const keys=[refs.color.key,refs.normal.key].map(x=>x.toString(16));
  const [c,n]=inputs(m.id);
  files[c]=C.badgeTextures.encode({key:refs.color.key,kind:'color',rgba:color});
  files[n]=C.badgeTextures.encode({key:refs.normal.key,kind:'normal',rgba:normal});
  const clipped=new Map();
  for(const [i,p] of panels.entries()){
    const tile=tiles[p.id],uv=coordinates(sheets[i],tile),alpha=masks.get(p.id);
    const rendered=cabinChart.render(p,sheets[i],uv);
    if(rendered!==p)clipped.set(p,rendered);
    const common=cutouts.get(p.id);
    if(!alpha&&!common?.alpha?.some(v=>v<sheets[i].art.threshold*255))continue;
    // Clip a render copy only. Preserve original collision samples, damage
    // children, face references and the reported source triangle count.
    const {x:left,y:top,width,height}=tile,threshold=sheets[i].art.threshold;
    const copy={...rendered},mask={left,top,width,height,alpha,threshold,uv};
    if(common&&common.width===width&&common.height===height)
      mask.silhouette={left:common.x,top:common.y,uv:coordinates(sheets[i],common)};
    if(sheets[i].wheelDecal)mask.wheelDecal=true;
    if(p.role!=='车标'&&p.cabinFinish){
      mask.cabinFinish=p.cabinFinish;
      mask.onEmpty=()=>m.warnings.push('内饰遮罩未找到可见区域，已保留原分件 · '+p.id);
    }
    if(common?.alpha&&(common.width!==width||common.height!==height)){
      // Enlarging cockpit enamel may not change the exterior LOD grid.
      // Keep the same silhouette and map the result to its denser artwork.
      const grid={left:common.x,top:common.y,width:common.width,height:common.height,
        uv:coordinates(sheets[i],common),threshold,alpha:common.alpha};
      if(!grid.alpha.some(v=>v<threshold*255))delete grid.alpha;
      V.badges.apply([copy],new Map([[p.id,grid]]));
      const u=copy.badgeUV;
      for(let j=0;j<u.length;j+=2){
        u[j]=(left+(u[j]*2048-grid.left)*width/grid.width)/2048;
        u[j+1]=(top+(u[j+1]*2048-grid.top)*height/grid.height)/2048;
      }
    }else V.badges.apply([copy],new Map([[p.id,mask]]));
    if(fine&&p.cabinFinish)fine.clip(rendered,copy,mask,sheets[i],tile,full);
    if(mask.wheelDecal){
      if(copy.indices===rendered.indices)continue;
      (detail.wheelMasks||=[]).push({id:p.id,link:p.link,sourceFaces:rendered.indices.length/3,faces:copy.indices.length/3});
    }
    if(mask.cabinFinish&&copy.indices!==rendered.indices)
      (detail.cabinMasks||=[]).push({id:p.id,faces:copy.indices.length/3});
    clipped.set(p,copy);
  }
  if(clipped.size)m.parts=m.parts.map(p=>clipped.get(p)||p);
  if(emblems.length)detail.emblems=emblems.map(p=>{
    const art=sources.get(p.id)?.art;
    return {id:p.id,link:p.link,relief:!!art?.relief,normal:!!art?.normal,
      masked:clipped.has(p),textured:!!art,faces:(clipped.get(p)||p).indices.length/3};
  });
  if(cabin)await require('./cabin-fidelity.cjs').measure(panels,sheets,detail,full,m,atlas);
  return {...detail,keys,revision,tiles,images:decoded,...report,parts:panels.length};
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
  require('./cabin-native.cjs').validate(summary,files,rgba);
  if(a.doorEdges)require('./door-edges.cjs').checkAtlas(a.doorEdges,rgba,summary.assignments);
  if(a.wheelMasks){
    const parts=new Map(summary.assignments.map(p=>[p.id,p]));
    assert(Array.isArray(a.wheelMasks)&&a.wheelMasks.length&&
      new Set(a.wheelMasks.map(p=>p.id)).size===a.wheelMasks.length,'invalid wheel mask list');
    for(const p of a.wheelMasks)assert(/^(wheel|caliper)_[lr][fr]$/.test(p.link)&&
      parts.get(p.id)?.link===p.link&&Object.hasOwn(a.tiles,p.id)&&
      Number.isSafeInteger(p.sourceFaces)&&p.sourceFaces>0&&p.sourceFaces<=128&&
      Number.isSafeInteger(p.faces)&&p.faces>0&&p.faces<=1024,'invalid wheel mask assignment');
  }
  if(a.emblems){
    const parts=new Map(summary.assignments.map(p=>[p.id,p]));
    assert(Array.isArray(a.emblems)&&a.emblems.length&&new Set(a.emblems.map(e=>e.id)).size===a.emblems.length);
    for(const e of a.emblems)assert(parts.get(e.id)?.link===e.link&&Object.hasOwn(a.tiles,e.id)&&
      Number.isSafeInteger(e.faces)&&e.faces>0,'invalid emblem assignment');
    if(a.requested==='palette')assert.equal(a.emblems.length,Object.keys(a.tiles).length);
  }
  const nr=a.cabinNormals??a.cabinNormalStudy;
  if(a.cabinDecals)require('./cabin-decals.cjs').validate(a);
  if(nr){
    assert(a.cabinParts?.length&&Object.keys(nr.decisions).length===a.cabinParts.length&&
      a.cabinParts.every(p=>Object.hasOwn(nr.decisions,p.id)),'Missing cabin normal record');
    assert.equal(nr.accepted,a.cabinParts.filter(p=>nr.decisions[p.id]==='baked').length);
    if(a.cabinNormals){
      const d=a.cabinAtlas,ids=d?.regions?.flatMap(r=>r.ids);
      assert(d?.size===2048&&d.padding===8&&d.tiles===d.regions.length&&
        ids.length===a.cabinParts.length&&new Set(ids).size===ids.length&&a.cabinParts.every(p=>ids.includes(p.id)),
        'Invalid cabin atlas allocation');
      assert(d.regions.every(r=>r.ids.every(id=>a.tiles[id].width===r.width&&a.tiles[id].height===r.height))&&
        d.cabinPixels===d.regions.reduce((s,r)=>s+r.width*r.height,0),'Cabin region coverage mismatch');
    }
  }
  if(a.interiorDetail)interiorDetail.validate(a);
  const normal=a.emblems||nr?.accepted||a.interiorDisplay?.active?C.badgeTextures.decode(files[art[1]]).rgba:null;
  if(a.interiorDisplay)require('./interior-display.cjs').validate(a,normal??C.badgeTextures.decode(files[art[1]]).rgba);
  assert.equal(a.revision,await fingerprint(rgba,normal));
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
