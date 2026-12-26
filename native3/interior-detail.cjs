'use strict';
// Decals and lettering remain authored artwork. They may have the same
// surface selector as a surrounding panel, but must keep their own charts.
const assert=require('node:assert/strict');
const contour=require('./interior-contour.cjs');
const fine=new WeakMap();
const weave=/stitch|embroid|seam|thread|sewing|缝线|绣花|縫線|ステッチ/i;
const symbol=/badge|emblem|logo|decal|letter|label|symbol|button|legend|switch|icon|glyph|insignia|印字|按钮|按键|车标|图标|標誌|開關/i;
const cabin=/steer|cockpit|interior|cabin|dash|instrument|console|方向盘|内饰|儀表|仪表/i;
function classify(p,model){
  const name=[p.name,p.material,model?.document?.images?.[p.imageIndex]?.name].join(' ');
  if(p.role==='车标')return cabin.test([p.link,p.name,p.material].join(' '))?'badge':null;
  if(!p.cabinFinish)return;
  if(p.cabinFinish==='display'||p.cabinGraphic)return 'display';
  if(weave.test(name))return 'weave';
  if(symbol.test(name))return 'legend';
  if(p.alphaMode==='MASK'||p.alphaMode==='BLEND')return 'cutout';
}
function capture(a,panels,images,model){
  const parts=[];
  for(const p of panels){
    const kind=classify(p,model);
    if(!kind)continue;
    p.interiorDetail=kind;
    const img=images.get(p.imageIndex);
    parts.push({id:p.id,kind,alphaMode:p.alphaMode??'OPAQUE',
      ...(img&&p.uv?{source:[img.width,img.height]}:{})});
  }
  a.interiorDetail={version:1,parts};
}
// Atlas color is opaque even for binary cutouts. Extend the nearest visible
// ink two texels into hidden margins to support bilinear sampling; never
// change a visible texel, alpha coverage, a display mask or a normal map.
function bleed(color,{x,y,width:w,height:h},alpha,threshold){
  const local=new Uint8Array(w*h),n=w*h;
  const at=i=>4*((y+Math.floor(i/w))*2048+x+i%w);
  for(let i=0;i<n;i++)if(alpha[i]>=threshold*255)local[i]=1;
  let count=0;
  function extend(i,j,pass){
    if(!local[j]||local[j]>pass)return false;
    const k=at(i),m=at(j);
    color[k]=color[m];color[k+1]=color[m+1];color[k+2]=color[m+2];
    local[i]=pass+1;count++;return true;
  }
  for(let pass=1;pass<=2;pass++)for(let i=0;i<n;i++){
    if(local[i])continue;
    if(i%w&&extend(i,i-1,pass))continue;
    if(i%w<w-1&&extend(i,i+1,pass))continue;
    if(i>=w&&extend(i,i-w,pass))continue;
    if(i<n-w)extend(i,i+w,pass);
  }
  return count;
}
function prepare(a,panels,sheets,atlas){
  if(!a.interiorDetail)return;
  const rows=new Map(a.interiorDetail.parts.map(r=>[r.id,r]));
  const done=new Map(),protectedTiles=new Set(a.interiorDisplay?.parts
    ?.filter(r=>r.mode==='emissive').map(r=>atlas.tiles[r.id]));
  for(const [i,p] of panels.entries()){
    const r=rows.get(p.id);
    if(!r)continue;
    const tile=atlas.tiles[p.id],alpha=atlas.masks.get(p.id);
    r.tile=[tile.width,tile.height];
    if(!alpha||r.kind==='display'||!atlas.allocation||protectedTiles.has(tile))continue;
    if(!done.has(tile))done.set(tile,bleed(atlas.color,tile,alpha,sheets[i].art.threshold));
    r.marginPixels=done.get(tile);
  }
  const available={tests:16000000,pixels:16000000,faces:150000};
  const compact={tests:8000000,faces:60000};
  function clip(rendered,copy,mask,sheet,tile,images){
    const r=rows.get(copy.id);
    if(!r||!mask.cabinFinish||mask.threshold<=0)return;
    r.baselineFaces=copy.indices.length/3;
    const plane=contour.plane(sheet,tile,mask,images,available.pixels);
    if(!plane||available.tests<=0||available.faces<2){r.fallback='work-limit';return}
    available.pixels-=plane.w*plane.h;
    const mesh=contour.cut(rendered,mask,plane,Math.min(available.faces,14000),available);
    const reduced=r.kind==='weave'&&compact.tests>0&&compact.faces>1&&(!mesh||mesh.indices.length>750)?
      contour.cut(rendered,mask,plane,Math.min(compact.faces,mesh?mesh.indices.length/3-1:10000),compact,true):null;
    if(!mesh&&!reduced){r.fallback='complex-or-empty';return}
    if(mesh){r.contourFaces=mesh.indices.length/3;available.faces-=r.contourFaces}
    if(reduced){r.compactFaces=reduced.indices.length/3;compact.faces-=r.compactFaces}
    r.sample=plane.source?'source':'atlas';
    r.tiers={};
    fine.set(copy.indices,{mesh,r,reduced});
  }
  return {clip};
}
// Run after the common exterior simplifier, replacing a whole mask or
// none of it. LODs on a tight budget retain the complete coarse version.
function fit(output,changed,faces,vertices,level){
  const options=[];
  for(const p of output.values()){
    faces-=p.indices.length/3;vertices-=p.positions.length/3;
    const q=changed.get(p.id),option=fine.get(q.indices);
    if(!option||option.r.id!==p.id)continue;
    const {mesh,r,reduced}=option;
    const df=(r.contourFaces??r.compactFaces)-p.indices.length/3;
    const dv=((mesh??reduced).positions.length-p.positions.length)/3;
    // Steering controls stay near the eye in a first-person camera. Prefer
    // these moving pieces without assuming model names or part numbers.
    const priority=(({weave:3,legend:2,display:2})[r.kind]??1)+(/steer/i.test(q.link)?3:0);
    options.push({q,r,mesh,df,dv,priority,reduced});
  }
  options.sort((a,b)=>Number(b.df<=0&&b.dv<=0)-Number(a.df<=0&&a.dv<=0)||
    b.priority-a.priority||a.df-b.df||a.dv-b.dv);
  function accept({q,r,mesh},m){
    if(!m)return false;
    const previous=output.get(q.id);
    const df=(m.indices.length-previous.indices.length)/3,dv=(m.positions.length-previous.positions.length)/3;
    if(df>faces||dv>vertices)return false;
    r.tiers[level]=m===mesh?'contour':'compact';
    output.set(q.id,{...q,...m});
    faces-=df;vertices-=dv;
    return true;
  }
  // Give each long seam a chance to retain all of its connected strokes
  // before spending the last triangles on finer edge interpolation.
  for(const item of options){
    const {r,mesh,reduced,priority,df,dv}=item;
    r.tiers[level]='budget';
    if(priority<4&&reduced&&(df>0||dv>0)){
      if(!accept(item,reduced))accept(item,mesh);
    }else if(!accept(item,mesh))accept(item,reduced);
  }
  for(const item of options)if(item.r.tiers[level]==='compact')accept(item,item.mesh);
}
function validate(a){
  assert(a.interiorDetail.version===1&&Array.isArray(a.interiorDetail.parts));
  const ids=new Set(),interior=new Set(a.cabinParts.map(p=>p.id)),emblems=new Set(a.emblems?.map(p=>p.id));
  for(const r of a.interiorDetail.parts){
    assert(!ids.has(r.id)&&(r.kind==='badge'?emblems:interior).has(r.id),'Invalid interior detail owner');
    ids.add(r.id);
    assert(['weave','legend','display','cutout','badge'].includes(r.kind));
    const t=a.tiles[r.id];assert.deepEqual(r.tile,[t.width,t.height]);
    if(r.marginPixels!==undefined)assert(Number.isInteger(r.marginPixels)&&r.marginPixels>=0&&r.marginPixels<=t.width*t.height);
    if(r.contourFaces!==undefined||r.compactFaces!==undefined){
      for(const n of [r.contourFaces,r.compactFaces])if(n!==undefined)
        assert(Number.isInteger(n)&&n>0&&n<=14000&&r.alphaMode==='MASK');
      assert(['source','atlas'].includes(r.sample)&&Object.entries(r.tiers).every(([level,mode])=>
        ['base','mid','hi'].includes(level)&&(mode==='budget'||mode==='contour'&&r.contourFaces||mode==='compact'&&r.compactFaces)));
    }
  }
}
module.exports={capture,prepare,fit,validate};
