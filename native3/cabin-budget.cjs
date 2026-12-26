'use strict';
// Cabin cutout geometry must not move the global simplification grid used
// for the paint, the glass or the lamp covers. Estimate the original cut
// topology on the common sheet. Only the NEW charts are ever rendered.
const V=require('./workshop.cjs'),chart=require('./cabin-chart.cjs');
const {inventory,coverage,coordinates}=require('./source-colours.cjs');
function reference(panels,tilesIn,images,cutouts){
  // Independent normal UVs, vertex gradients and translucent swatches
  // can duplicate vertices even when the triangle count is unchanged.
  if(!panels.some(p=>p.displayDomain)&&!tilesIn.some(s=>s.art?.threshold||s.cabinFinish&&(s.cabinAux||s.cabinGrid||s.cabinVertex||s.cabinOriginal)))return;
  const targets=new Map();
  const sheets=tilesIn.map((sheet,i)=>{
    const p=panels[i];
    if(!p?.cabinFinish)return sheet;
    // An inferred inner panel originally used its uncut GLB topology.
    // Reconstruct that input for the shared grid and emblem silhouettes
    // even when its new cabin chart compacts several texture periods.
    if(sheet.cabinOriginal){
      if(sheet.cabinChart||sheet.art?.threshold)targets.set(p.id,i);
      return sheet.cabinOriginal;
    }
    const common=chart.compact(p,images);
    if(p.alphaMode!=='MASK'){
      if(sheet.cabinGrid||sheet.cabinAux||sheet.cabinChart?.source.length!==common.cabinChart?.source.length)
        targets.set(p.id,i);
      return common;
    }
    targets.set(p.id,i);
    const threshold=(p.alphaCutoff??.5)/(p.alpha??1);
    return threshold>0&&common.uv&&images.has(p.imageIndex)&&!p.cabinGraphic?
      {...common,art:{threshold}}:common;
  });
  const {refs}=inventory(sheets,images),output=new Map();
  // A Float32 atlas offset changes the last bit of an interpolated UV.
  // Reusing the common layout for silhouette tests prevents a translated
  // tyre or enamel tile from flipping an alpha decision at a texel edge.
  if(cutouts)for(const p of sheets)if(!p.cabinFinish&&p.art?.threshold){
    const item=refs.get(String(p.id));
    cutouts.set(p.id,p.interiorDetail==='badge'&&item.src?{...item.tile,alpha:coverage(item)}:item.tile);
  }
  for(const [id,i] of targets){
    const p=panels[i],sheet=sheets[i],item=refs.get(String(id)),tile=item.tile;
    const uv=coordinates(sheet,tile);
    const copy=chart.render({...(tilesIn[i].cabinOriginal??p)},sheet,uv);
    if(item.art?.threshold&&item.src){
      const alpha=coverage(item),threshold=item.art.threshold;
      if(alpha.some(v=>v<threshold*255)){
        const mask={left:tile.x,top:tile.y,width:tile.width,height:tile.height,alpha,threshold,uv,
          cabinFinish:p.cabinFinish,onEmpty(){}};
        V.badges.apply([copy],new Map([[id,mask]]));
      }
    }
    output.set(id,copy);
  }
  // Keep one input mesh for the common reduction grid when an instrument
  // face was extracted from a panel. The split, real UVs return in fit().
  for(const p of panels)if(p.displayDomain){
    const src=p.displayDomain;
    output.set(p.id,{...src,badgeUV:src.uv,paintable:false,sourceAtlas:true});
  }
  return output;
}
function plan(raw,ref,shells,edges){
  if(!ref?.size)return;
  const changed=new Map(),children=new Map(),probe=[];
  for(const p of raw){
    const root=p.inferredDisplay?.source;
    if(root&&root!==p.id&&ref.has(root)&&!shells?.targets?.has(root)&&!edges?.locked?.has(root)){
      if(!children.has(root))children.set(root,[]);
      children.get(root).push(p.id);
      changed.set(p.id,p);
      continue;
    }
    const item=ref.get(p.id);
    if(!item||shells?.targets?.has(p.id)||edges?.locked?.has(p.id)){probe.push(p);continue}
    if(changed.has(p.id))throw Error('duplicate cabin chart owner');
    changed.set(p.id,p);
    probe.push(item);
  }
  return changed.size?{probe,changed,children}:undefined;
}
function fit(parts,budget,limits,level){
  if(!budget)return parts;
  const {changed}=budget;
  const ids=new Set();
  let [faces,vertices]=limits;
  for(const p of parts){
    if(changed.has(p.id)){
      ids.add(p.id);
      for(const id of budget.children?.get(p.id)??[])ids.add(id);
      continue;
    }
    faces-=p.indices.length/3;
    vertices-=p.positions.length/3;
  }
  if(ids.size!==changed.size||faces<ids.size||vertices<ids.size*3)return;
  // Every mask has its own face selectors and UV seams. Reduce them as
  // a single group using the space left by the unmodified exterior.
  let masks;
  try{masks=V.compiler._reduce([...changed.values()],faces,vertices)}
  catch(e){
    if(!/预算|没有保留/.test(e.message))throw e;
    return;
  }
  const output=new Map(masks.sections.map(p=>[p.id,p]));
  if(output.size!==ids.size)return;
  if(level)require('./interior-detail.cjs').fit(output,changed,faces,vertices,level);
  if(!budget.children?.size)return parts.map(p=>output.get(p.id)||p);
  return parts.flatMap(p=>[output.get(p.id)||p,...(budget.children.get(p.id)??[]).map(id=>output.get(id))]);
}
module.exports={reference,plan,fit};
