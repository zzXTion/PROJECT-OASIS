'use strict';
// Independent fitting of an outer cover, a complete emitter arrangement
// and individual optical cells. Existing controls and their damage owners
// remain the authority for function, side, origin and shared operation.
const assert=require('node:assert/strict');
const prior=require('./lamp-match.cjs');
const {measure}=require('./lamp-features.cjs');
const {nearCover,extents}=require('./lamp-cover-parts.cjs');
const fit=require('./lamp-array-fit.cjs');
const allocation=require('./lamp-allocation.cjs');
const {available}=require('./lamp-glazing.cjs');
const db=require('./lamp-cells.json').cars,library=require('./lamp-library.json').cars;
const photos=require('./lamp-photometry.cjs');
const radiance=require('./lamp-radiance.json').cars;
const has=(o,k)=>Object.hasOwn(o??{},k);
const {abs,min,max,hypot}=Math;
const classes=new Map();
function candidates(source){
  if(!classes.has(source)){
    const rows=[];
    for(const car of Object.keys(db).sort()){
      const g=db[car].groups[source],base=library[car]?.groups[source];
      if(!g||!base||base.caution||base.source!=='mesh')continue;
      const lens=g.lens;
      const physical=fit.sourceCells(g);
      const cells=physical.filter(c=>sameSide(source,c)&&c.selectors?.[11]>0&&c.material?.includes('addressed')&&
        radiance[car]?.[source]?.[c.donorIndex]?.[0]===c.index&&Number.isInteger(c.index));
      rows.push({car,source,cells,complete:cells.length===physical.length,
        lens:lens&&!lens.caution&&available(car,lens.index)?lens:null});
    }
    classes.set(source,rows);
  }
  return classes.get(source);
}
function enabled(lamps,spec){
  return lamps.match&&lamps.style==='surface'&&spec.lampMatch?.layers!=='off'&&
    spec.lampMatch?.mode!=='off'&&spec.lampOutput?.control!=='single'&&spec.lampStyle!=='dots';
}
function eligible(lamps,spec,k){
  const r=lamps.match.groups[k];
  return r&&r.state!=='manual'&&r.state!=='off'&&!prior.locked(spec,k)&&
    !has(spec.lampMatch?.choices,k)&&lamps.sources[k]==='model'&&
    !!lamps.parents[k]&&!!lamps.points[k]?.length;
}
const front=k=>/^(?:headlight|drlight|indicator_[lr]f)/.test(k);
function sameSide(k,c){
  return !!c&&c.center[0]*(/_l[rf]?$/.test(k)?-1:1)>0&&c.center[1]*(front(k)?1:-1)>0;
}
function coversFor(k,fill,lamps,covers,spec){
  if(spec.lampCovers?.mode==='off'||spec.lensTint?.[front(k)?'front':'rear'])return [];
  const r=lamps.recognition?.[k],ids=r?.lensIds??(r?.lensId?[r.lensId]:[]);
  const b=extents(fill),out=[];
  for(const part of covers){
    if(part.indices.length>150000||!nearCover(b,part.bounds))continue;
    const exact=ids.includes(part.id)||ids.includes(part.coverSourceId);
    if(ids.length&&!exact)continue;
    if(!exact&&part.link!==lamps.parents[k])continue;
    const q=part.bounds;
    // A panel shared by both ends or both sides cannot receive a
    // unilateral cover material. A nearby trim sliver is not a cover.
    if(q[0]*q[3]<0||q[1]*q[4]<0)continue;
    const width=max(0,min(q[3],b[3])-max(q[0],b[0]));
    const height=max(0,min(q[5],b[5])-max(q[2],b[2]));
    const coverage=width*height/max(1e-12,(b[3]-b[0])*(b[5]-b[2]));
    if(coverage<(exact?.25:.65))continue;
    const s=measure(part.positions,part.indices);
    if(sameSide(k,s))out.push({id:part.id,s,coverage});
  }
  return out.sort((a,b)=>b.coverage-a.coverage||b.s.area-a.s.area);
}
function shellOptions(refs,panels){
  if(!panels.length)return [];
  const {s,id}=panels[0],found=[];
  for(const {car,source,lens} of refs)if(lens&&sameSide(source,lens)){
    const score=fit.similarity(s,lens,true);
    if(score>=75)found.push({car,source,score,index:lens.index,coverIds:[id]});
  }
  return found.sort((a,b)=>b.score-a.score);
}
// Prefer a common donor for mirror images only within the uncertainty
// of the two rankings. Never lower the minimum score or force symmetry.
function pair(a,b){
  if(!a.length||!b.length||a[0].car===b[0].car)return;
  const right=new Map();
  for(const q of b)if(!right.has(q.car))right.set(q.car,q);
  let points=-1,p,q;
  for(const x of a){
    const y=right.get(x.car);
    if(!y||x.score<a[0].score-4||y.score<b[0].score-4||x.score+y.score<=points)continue;
    p=x;q=y;points=x.score+y.score;
  }
  if(p){a.splice(a.indexOf(p),1);a.unshift(p);b.splice(b.indexOf(q),1);b.unshift(q)}
}
function mirror(a,b){
  if(!a||!b||a.length!==b.length||!a.length)return;
  // This is only the optional bilateral tie break. Avoid cubic work on
  // dense strands of LEDs. Their independent rankings are unaffected.
  if(a.length>64)return;
  const costs=a.map(t=>b.map(g=>{
    const delta=hypot(t.center[0]+g.center[0],t.center[1]-g.center[1],t.center[2]-g.center[2]);
    const w=hypot(...t.size),h=hypot(...g.size);
    return min(w,h)>.8*max(w,h)&&delta<max(.005,.24*min(w,h))?delta:Infinity;
  }));
  return fit.assignment(costs);
}
function align(records){
  for(const [k,l] of Object.entries(records)){
    if(!/_l[rf]?$/.test(k))continue;
    const r=records[k.replace(/_l([fr]?)$/,'_r$1')];
    if(!r)continue;
    if(l.panel&&r.panel&&mirror([l.panel],[r.panel]))pair(l.shell,r.shell);
    const mapping=mirror(l.target,r.target);
    if(!mapping)continue;
    pair(l.layouts,r.layouts);
    for(const [i,j] of mapping.entries())if(l.singles[i]&&r.singles[j])pair(l.singles[i],r.singles[j]);
  }
}
function find(lamps,spec,parts){
  const records={},covers=parts.filter(p=>p.sourceLens&&p.bounds&&p.positions&&p.indices&&!p.pane&&
    !has(spec.lampCovers?.parts,p.id)&&!has(spec.lampCovers?.parts,p.coverSourceId));
  for(const [k,fill] of Object.entries(lamps.fills??{})){
    if(!eligible(lamps,spec,k)||!fill?.indices?.length||lamps.bulbs?.[k]||lamps.match.groups[k].reason==='incompatible')continue;
    const refs=candidates(k);
    const panels=coversFor(k,fill,lamps,covers,spec);
    const shell=shellOptions(refs,panels);
    // Keep authored light guides, LED strips and projector inserts intact.
    // They have dedicated UV bands that cannot receive an ordinary cell.
    let target=fill.tube||fill.aperture||lamps.ribbon?.[k]?.emitter||lamps.strips?.[k]?.projectorFaces?
      []:fit.extract(fill,lamps.opticalFaces?.[k]);
    if(target.some(t=>!sameSide(k,t)))target=[];
    const layouts=fit.layouts(target,refs);
    const singles=layouts.length?[]:target.map(t=>fit.singles(t,refs));
    if(shell.length||layouts.length||singles.some(a=>a.length))
      records[k]={fill,shell,panel:panels[0]?.s,target,layouts,singles};
  }
  align(records);
  return records;
}
function apply(lamps,spec,parts){
  if(!enabled(lamps,spec))return;
  for(const [k,{fill,shell,target,layouts,singles}] of Object.entries(find(lamps,spec,parts))){
    const r=lamps.match.groups[k],layout=layouts[0];
    const matches=layout?layout.pick.map((j,i)=>({car:layout.car,source:k,score:layout.scores[i],cell:layout.cells[j]})):
      singles.map(a=>a[0]);
    const rows=allocation.allocate(target,matches,layout);
    const mapped=rows.length&&allocation.mapping(fill,target,rows);
    if(!shell.length&&!mapped)continue;
    const layers=r.layers={mode:mapped?(layout?'layout':'individual'):'shell',cells:[],effects:[]};
    if(shell.length)layers.shell=shell[0];
    if(!mapped)continue;
    if(layout)layers.layout={car:layout.car,source:k,score:layout.score};
    layers.cells=rows;
    layers.effects.push(layout?'layout':'cells','power','halo');
    Object.assign(fill,mapped);
    // Match the per-cell surface first. Never manufacture another action,
    // joint, beam, or switch when assigning addresses on this emitter.
    if(require('./lamp-diodes.cjs').apply(lamps,spec,k,fill,target))continue;
    // A road beam must stay aligned with the lens selected by the fitter.
    // Only a signal with an independent optical mount can move its single
    // control to the weighted centre. Other lamps use the surface masks.
    if(!k.startsWith('headlight_')&&lamps.opticalFaces?.[k]?.origin&&rows.length>1){
      const sample=require('./lamp-radiance.cjs').station(fill,mapped.cellPower);
      if(sample)fill.points=lamps.points[k]=[sample];
    }
  }
}
function verify(lamps,spec){
  const active=enabled(lamps,spec);
  for(const [k,r] of Object.entries(lamps.match?.groups??{})){
    const l=r.layers;
    if(!l)continue;
    assert(active&&eligible(lamps,spec,k)&&['shell','layout','individual','optics'].includes(l.mode)&&
      Array.isArray(l.effects)&&Array.isArray(l.cells)&&l.effects.length===new Set(l.effects).size&&
      l.effects.every(x=>['glazing','layout','cells','power','halo','preset'].includes(x)),'invalid lamp layers '+k);
    const refs=candidates(k),{shell:s,layout:d,cells:rows}=l;
    if(l.mode==='optics'){
      assert(!rows.length&&!d&&!s&&lamps.photometry&&l.effects.length===1&&l.effects[0]==='preset'&&
        ['auto','partial'].includes(r.state),'unexpected stock optical selection '+k);
      continue;
    }
    assert(!lamps.bulbs?.[k]&&r.reason!=='incompatible','generated geometry cannot supply a physical cell '+k);
    if(s){
      const lens=refs.find(t=>t.car===s.car)?.lens;
      assert(lens&&s.source===k&&s.index===lens.index&&s.score>=75&&s.score<=100&&
        s.coverIds?.length&&s.coverIds.every(id=>lamps.sourceLenses?.some(c=>c.id===id)),'invalid matched cover '+k);
    }
    if(l.mode==='shell'){assert(s&&!rows.length&&!d,'empty cover selection');continue}
    assert(!!d===(l.mode==='layout')&&rows.some(x=>x.car)&&l.effects.includes('power')&&l.effects.includes('halo')&&
      l.effects.includes(d?'layout':'cells'),'incomplete cell usage '+k);
    const ids=new Set();
    if(d)assert(d.source===k&&d.score>=75&&d.score<=100&&rows.length>1,'invalid lamp layout '+k);
    const matches=rows.map((c,i)=>{
      assert(c.cell===i&&c.area>0&&Number.isFinite(c.area)&&c.gain>0&&c.share>0&&c.share<=1+1e-8&&
        c.halo>0&&c.halo<=c.share+1e-8&&[c.center,c.size].every(a=>a?.length===3&&
        a.every(x=>Number.isFinite(x)&&abs(x)<8))&&sameSide(k,c)&&c.size[0]>0&&c.size[2]>0&&c.size[1]>=0,
        'invalid cell measurements '+k);
      if(!c.car){assert(!d,'incomplete layout');return}
      const ref=refs.find(x=>x.car===c.car);
      const cell=ref?.cells.find(t=>t.donorIndex===c.donorIndex);
      assert(cell&&c.index===cell.index&&c.source===k&&c.score>=(d?60:75)&&c.score<=100&&
        (!d||ref.complete&&c.car===d.car&&ref.cells.length===rows.length&&!ids.has(c.donorIndex)),'invalid cell source '+k);
      ids.add(c.donorIndex);
      return {car:c.car,source:k,score:c.score,cell};
    });
    const expected=allocation.allocate(rows,matches,d);
    for(const [i,row] of rows.entries())if(row.car){
      assert.deepEqual(row.selectors,expected[i].selectors,'changed cell selectors '+k);
      assert.deepEqual(row.focus,expected[i].focus,'changed cell focus '+k);
      assert.equal(row.n,expected[i].n,'changed source station count '+k);
    }
    assert(expected.length===rows.length&&rows.every((c,i)=>['gain','share','halo'].every(key=>
      abs(c[key]-expected[i][key])<1e-7)),'changed lamp power allocation '+k);
  }
  assert(active||!lamps.photometry,'unexpected stock optics');
  photos.verify(lamps,spec);
}
module.exports={apply,verify,enabled,candidates,find,mirror};
