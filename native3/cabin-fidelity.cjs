'use strict';
// Two different comparisons. First sample the SAME barycentric points of
// the source and packed charts. Then independently decode the game files,
// where cuts, quantization and simplification can change visible area.
// Neither is a measurement of the output of a game's fragment shader.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),F=V.native.fragment,T=V.compiler.badgeTextures;
const {coordinates}=require('./source-colours.cjs');
const size=T.SIZE,round=x=>Math.round(x*1000)/1000;
const lin=Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4);
const rgb=x=>Math.round(255*Math.max(0,Math.min(1,x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055)));
const clamp=x=>Math.max(0,Math.min(1,x));
const wrap=(v,m)=>m===33071?clamp(v):m===33648?1-Math.abs(v-2*Math.floor(v/2)-1):v-Math.floor(v);
const interp=(arr,d,a,b,c,k)=>(4*arr[d*a+k]+arr[d*b+k]+arr[d*c+k])/6;
function at(img,spec,a,b,c){
  const u=wrap(interp(spec.uv,2,a,b,c,0),spec.wrapS),v=wrap(interp(spec.uv,2,a,b,c,1),spec.wrapT);
  return 4*(Math.min(img.width-1,Math.floor(img.width*u))+img.width*Math.min(img.height-1,Math.floor(img.height*v)));
}
function pixel(uv,a,b,c){
  const u=Math.floor(size*clamp(interp(uv,2,a,b,c,0))),v=Math.floor(size*clamp(interp(uv,2,a,b,c,1)));
  return 4*(Math.min(size-1,u)+size*Math.min(size-1,v));
}
function weight(p,ix,j){
  const a=ix[j]*3,b=ix[j+1]*3,c=ix[j+2]*3;
  const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2],u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
  return Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)/6;
}
function angle(src,i,s,packed,j){
  const x=(src[i]-127.5)*s,y=(src[i+1]-127.5)*s,z=src[i+2]-127.5;
  const u=packed[j]-127.5,v=packed[j+1]-127.5,w=packed[j+2]-127.5;
  const l=Math.hypot(x,y,z)*Math.hypot(u,v,w);
  return Math.acos(Math.max(-1,Math.min(1,(x*u+y*v+z*w)/l)))*180/Math.PI;
}
function totals(){
  return {src:[0,0,0],dst:[0,0,0],error:[0,0,0],area:0,n:0,degrees:0,normal:0,changed:0,translucent:0};
}
function report(t){
  const avg=a=>t.area?a.map(v=>round(v/t.area)):null;
  return {samples:t.n,area:Math.round(t.area*1e8)/1e8,source:avg(t.src),atlas:avg(t.dst),mae:avg(t.error),
    normalDegrees:t.normal?round(t.degrees/t.normal):null,
    translucentPct:t.area?round(100*t.translucent/t.area):null,
    addedRedPct:t.area?round(100*t.changed/t.area):null};
}
function compare(p,sheet,images,atlas,total,display){
  const t=totals(),ix=p.indices,io=sheet.cabinChart?.indices??ix;
  const tile=atlas.tiles[p.id],out=coordinates(sheet,tile);
  assert.equal(ix.length,io.length,'cabin source face correspondence');
  const base=p.textures?.base??(!p.cabinGraphic?p:null),normal=display?.parts?.some(r=>r.id===p.id&&r.mode==='emissive')?null:p.textures?.normal;
  const image=map=>map?.uv?.length===2*p.positions.length/3&&images.get(map.imageIndex);
  const bi=image(base),ni=image(normal),scale=normal?.scale??1;
  const factors=p.cabinBaseFactor??[...V.model._materials.linearColor(p.color||'#ffffff'),p.alpha??1];
  const vertex=p.cabinVertexColor?.length===4*p.positions.length/3?p.cabinVertexColor:null;
  const missing=[];
  if(!bi&&Number.isInteger(base?.imageIndex))missing.push('base');
  if(!ni&&Number.isInteger(normal?.imageIndex))missing.push('normal');
  if(p.cabinVertexColor&&!vertex)missing.push('vertex');
  const color=[0,0,0],dst=atlas.color;
  for(let j=0;j<ix.length;j+=3){
    const w=weight(p.positions,ix,j);
    if(!w)continue;
    for(let k=0;k<3;k++){
      const l=j+k,m=j+(k+1)%3,n=j+(k+2)%3,a=ix[l],b=ix[m],c=ix[n];
      const i=bi?at(bi,base,a,b,c):0;
      const alpha=(factors[3]??1)*(vertex?interp(vertex,4,a,b,c,3):1)*(bi?bi.rgba[i+3]/255:1);
      if(p.alphaMode==='MASK'&&alpha<(p.alphaCutoff??.5))continue;
      const h=pixel(out,io[l],io[m],io[n]);
      t.n++;t.area+=w;
      if(p.alphaMode==='BLEND'&&alpha<.999)t.translucent+=w;
      for(let ch=0;ch<3;ch++){
        const x=color[ch]=rgb(factors[ch]*(vertex?interp(vertex,4,a,b,c,ch):1)*(bi?lin[bi.rgba[i+ch]]:1));
        const y=dst[h+ch];
        t.src[ch]+=w*x;t.dst[ch]+=w*y;t.error[ch]+=w*Math.abs(x-y);
      }
      // Measure only newly introduced red. Never alter authored trim colours.
      if(dst[h]-Math.max(dst[h+1],dst[h+2])>12&&color[0]-Math.max(color[1],color[2])<=12)t.changed+=w;
      if(ni){
        t.normal+=w;t.degrees+=w*angle(ni.rgba,at(ni,normal,a,b,c),scale,atlas.normal,h);
      }
    }
  }
  assert(Number.isFinite(t.area+t.degrees+t.error[0]+t.error[1]+t.error[2]),'non-finite cabin samples');
  for(const k of Object.keys(t)){
    if(Array.isArray(t[k]))for(let i=0;i<3;i++)total[k][i]+=t[k][i];
    else total[k]+=t[k];
  }
  return {id:p.id,tile:[tile.width,tile.height],missing,...report(t),layers:{}};
}
async function measure(panels,sheets,detail,baseImages,m,atlas){
  if(!detail.cabinParts?.length)return;
  // Bounded independent decode, for comparison with the final bake. A
  // normal map can be available even when a discontinuous UV set prevented
  // transfer. Include that error rather than dropping it from the score.
  const normals=panels.filter(p=>p.cabinFinish).map(p=>p.textures?.normal)
    .filter(v=>v?.uv&&!baseImages.has(v.imageIndex));
  const audit={},images=normals.length&&m.sourceModel?.document?
    await require('./colour-input.cjs').loadImages(m.sourceModel,normals,audit):new Map();
  for(const [i,v] of baseImages)images.set(i,v);
  const total=totals(),parts=[];
  for(let i=0;i<panels.length;i++){
    const p=panels[i];
    if(!p.cabinFinish)continue;
    parts.push(compare(p,sheets[i],images,atlas,total,detail.interiorDisplay));
  }
  if(!parts.length)return;
  detail.cabinFidelity={schema:1,method:'triangle-area-3',runtimeVerified:false,normalMapsResized:audit.resized||0,parts,...report(total)};
}
function decode(files,id){
  return ['color','normal'].map(kind=>{
    const map=T.decode(files['badges/'+id+'.'+kind+'.dgtex']);
    assert.equal(map.kind,kind);
    return map.rgba;
  });
}
// Keep the temporary decoded images out of the saved project and report.
const cache=new WeakMap();
function begin(a,files,id){
  if(a?.cabinFidelity)cache.set(a,decode(files,id));
}
function readDraws(layout,level,indices,maps,tile,slots,seen,a,id){
  const plan=require('./interior-plan.cjs');
  const bindings=plan.keys(a,level),byZone=new Map(),paths=new Set();
  const row=a.interior?.parts.find(p=>p.id===id),zones=row?.zones;
  const {gpu,levels}=layout,rgb=[0,0,0],selectors=new Set();
  let area=0,faces=0,relief=0,rgbArea=0;
  for(const [index,start,count,zone] of indices){
    if(zone!==undefined)assert(Number.isInteger(zone)&&zones?.[zone],'invalid interior zone owner');
    const chart=require('./interior-choices.cjs').tile(a,row,zone)??tile;
    const planned=bindings.get(plan.owner(id,zone));
    const key=a.interior?.tiers[level]?.disabled&&planned!==plan.displayKey?undefined:planned;
    const stock=key?.startsWith('s:'),reliefOnly=key?.startsWith('r:'),screen=key===plan.displayKey;
    const pane=require('./interior-pane.cjs').is(key);
    paths.add(key);
    if(zone!==undefined){
      if(!byZone.has(zone))byZone.set(zone,{zone,selector:zones[zone].selector,binding:key??'atlas',faces:0});
      byZone.get(zone).faces+=count/3;
    }
    assert(Number.isInteger(index)&&Number.isInteger(start)&&Number.isInteger(count)&&
      start>=0&&count>0&&start%3===0&&count%3===0,'invalid cabin range');
    for(const layer of levels){
      const d=layer[index];
      assert(d&&d.vb.fields[1]?.width===4,'missing cabin drawing');
      assert.equal(require('./interior-render.cjs').binding(layout.buffer,a,level,levels.indexOf(layer),d.shader),key,'wrong native surface owner');
      const s=screen?57:pane?43:gpu.getUint8(d.vb.fields[1].offset+3);
      assert(slots.has(s)&&(zone===undefined||zones[zone].selector===s),'cabin region finish mismatch');selectors.add(s);
      if(!seen.has(d)){
        const ix=F.indices(gpu,d);
        seen.set(d,{uv:screen?F.readBadgeNormals(gpu,d):F.readUV(gpu,d,3),ix,used:new Uint8Array(ix.length/3),
          positions:level==='hi'?V.native._preview.geometry(gpu,d.vb).positions:null});
      }
      const entry=seen.get(d),{uv,used,positions:p}=entry;
      assert(start+count<=entry.ix.length,'cabin range out of bounds');
      for(let k=start/3;k<(start+count)/3;k++){
        assert(!used[k],'overlapping cabin range');used[k]=1;
      }
      const ix=entry.ix.subarray(start,start+count);
      // Half precision UVs may round up to the boundary of a 2048 px sheet.
      if(!stock&&!pane)for(const vertex of ix){
        const i=2*vertex;
        const x=size*uv[i],y=size*uv[i+1];
        assert(x>=chart.x-1&&x<=chart.x+chart.width+1&&y>=chart.y-1&&y<=chart.y+chart.height+1,
          'cabin draw samples outside its own chart');
      }
      if(layer!==levels[0])continue;
      faces+=ix.length/3;
      if(level!=='hi'||stock||pane)continue;

      for(let j=0;j<ix.length;j+=3){
        const w=weight(p,ix,j);if(!w)continue;
        for(let k=0;k<3;k++){
          const h=pixel(uv,ix[j+k],ix[j+(k+1)%3],ix[j+(k+2)%3]);
          area+=w;
          if(!reliefOnly){
            rgbArea+=w;
            for(let ch=0;ch<3;ch++)rgb[ch]+=w*maps[0][h+ch];
          }
          if(maps[1][h]!==128||maps[1][h+1]!==128||maps[1][h+2]!==255)relief+=w;
        }
      }
    }
  }
  const key=paths.size===1?[...paths][0]:undefined,screen=key===plan.displayKey;
  const pane=require('./interior-pane.cjs');
  const tint=pane.is(key)&&faces?pane.get(a,key):null;
  return {draws:indices,selectors:[...selectors].sort((a,b)=>a-b),faces,
    ...(byZone.size?{zones:[...byZone.values()].sort((a,b)=>a.zone-b.zone)}:{}),
    ...(key&&faces?{binding:key}:{}),
    ...(level==='hi'?{rgb:tint?[1,3,5].map(i=>parseInt(tint.color.slice(i,i+2),16)):rgbArea?rgb.map(x=>round(x/rgbArea)):null,
      reliefPct:area&&!screen?round(100*relief/area):null}:{})};
}
function readback(a,layout,level,items,surfaces){
  const f=a?.cabinFidelity;
  if(!f)return;
  const byId=new Map(a.cabinParts.map(r=>[r.id,r])),found=new Map(),seen=new Map();
  if(items)items.forEach((p,index)=>{
    if(!p.cabinFinish)return;
    for(const {id,first,end,zone} of p.cabinRanges??[{id:p.id,first:0,end:p.ids.length,zone:p.cabinZone}]){
      if(!byId.has(id))continue;
      if(!found.has(id))found.set(id,[]);
      found.get(id).push(zone==null?[index,first,end-first]:[index,first,end-first,zone]);
    }
  });
  const maps=cache.get(a);
  for(const r of f.parts){
    const p=byId.get(r.id);
    assert(p&&Array.isArray(r.layers?.[level]?.draws??(items?[]:null)),'missing cabin measurements');
    const slots=new Set([p.selector,...(p.regions??[]).map(s=>s.selector)]);
    const indices=items?found.get(p.id)??[]:r.layers[level].draws;
    const row=readDraws(layout,level,indices,maps,a.tiles[p.id],slots,seen,a,p.id);
    if(items)r.layers[level]=row;
    else assert.deepEqual(row,r.layers[level],'cabin readback mismatch');
  }
  if(!surfaces)return;
  // All packaged cabin faces must have an owner, including draws that span
  // multiple GLB parts. Procedural door seams have their own integrity check.
  for(const layer of layout.levels)for(const d of layer){
    const entry=seen.get(d);
    if(!surfaces.get(d.index)){assert(!entry,'cabin range outside cabin shader');continue}
    if(entry&&!entry.used.includes(0))continue;
    const tile=a.doorEdges?.tile;
    assert(tile,'missing cabin chart ownership');
    const ix=entry?.ix??F.indices(layout.gpu,d),uv=entry?.uv??F.readUV(layout.gpu,d,3);
    for(let i=0;i<ix.length;i++){
      if(entry?.used[Math.floor(i/3)])continue;
      const j=ix[i]*2;
      assert(Math.abs(uv[j]*size-tile.x-2)<=1&&Math.abs(uv[j+1]*size-tile.y-2)<=1,
        'unassigned cabin face outside seam swatch');
    }
  }
}
function validate(summary,files){
  const a=summary.appearance,f=a?.cabinFidelity;
  if(!f&&!['1.2.3','1.2.4','1.2.5','1.1.0','1.1.1'].includes(summary.tool))return;
  if(!a?.cabinParts?.length){assert(!f,'unexpected cabin measurements');return}
  assert(f?.schema===1&&f.runtimeVerified===false&&f.method==='triangle-area-3'&&Array.isArray(f.parts),'invalid cabin measurements');
  assert.deepEqual(f.parts.map(r=>r.id).sort(),a.cabinParts.map(p=>p.id).sort(),'cabin report coverage');
  for(const r of [f,...f.parts]){
    assert(Number.isSafeInteger(r.samples)&&r.samples>=0&&Number.isFinite(r.area)&&r.area>=0,'cabin sample count');
    for(const k of ['source','atlas','mae'])assert(r.samples?
      Array.isArray(r[k])&&r[k].length===3&&r[k].every(x=>Number.isFinite(x)&&x>=0&&x<=255):
      r[k]===null,'invalid cabin colour samples');
  }
  begin(a,files,summary.id);
}
module.exports={measure,begin,readback,validate};
