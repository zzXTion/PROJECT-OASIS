'use strict';
// A native profile is a single switch action family. The search may transfer
// its behaviour, never the donor positions, GLB mesh, or another function.
// Decisions depend on measured features and controls, never on a model label.
const actions=require('./lamp-actions.json');
const topology=require('./lamp-topology.json').cars;
const chambers=require('./lamp-cells.json').cars;
const library=require('./lamp-library.json').cars;
const {assignment,similarity}=require('./lamp-array-fit.cjs');
const {abs,min,max,round}=Math;
const usable=(a,b)=>min(a,b)>0&&min(a,b)/max(a,b)>=.5;
const active=r=>r&&['auto','partial'].includes(r.state);
const mean=rows=>rows.reduce((s,v)=>s+v,0)/rows.length;
const validScore=x=>Number.isInteger(x)&&x>=75&&x<=100;
const own=(o,k)=>Object.hasOwn(o??{},k);
function measured(lamps,name){
  const meta=lamps.opticalFaces?.[name],list=lamps.points[name];
  const layer=lamps.match.groups[name].layers,rows=layer?.cells,n=list.length;
  if(!meta?.perCell||meta.stations!==n||meta.cells!==n||n<2||n>64||
      !Array.isArray(rows)||rows.length!==n||!['layout','individual'].includes(layer.mode))return;
  if(!rows.every((c,i)=>c.cell===i&&c.source===name&&own(actions.cars,c.car)&&
    Number.isInteger(c.score)&&c.score>=(layer.layout?60:75)&&c.score<=100&&
    c.area>0&&c.area<64&&c.center?.length===3&&c.size?.length===3&&c.size[0]>0&&c.size[2]>0&&
    c.center.every((v,j)=>Number.isFinite(v)&&Number.isFinite(c.size[j])&&c.size[j]>=0&&
      abs(v-list[i][j])<=.5*c.size[j]+.00015)&&
    c.mask?.length===8&&c.mask.every(v=>Number.isInteger(v)&&v>=0&&v<=4095)&&
    c.curve?.length===6&&c.curve.every(v=>v===null||Number.isFinite(v))))return;
  return rows;
}
// A local optical action may serve a line of lamps or a grid of the same
// physical modules: only the address topology, shape and relative apparent
// areas transfer. The geometric layout remains owned by the target.
function compare(rows,stock){
  if(!rows.length||rows.length!==stock.length||rows.length>64||
     stock.some(c=>c.n!==1||!c.selectors?.[11]||!c.material?.includes('addressed')))return;
  const targetArea=mean(rows.map(c=>c.area)),sourceArea=mean(stock.map(c=>c.projectedArea));
  const costs=rows.map(a=>stock.map(b=>{
    if(!(a.center[0]*b.center[0]>0&&a.center[1]*b.center[1]>0&&
      usable(a.area/targetArea,b.projectedArea/sourceArea)))return Infinity;
    const score=similarity(a,b);
    return validScore(score)?100-score:Infinity;
  }));
  const map=assignment(costs);
  if(!map)return;
  const scores=map.map((j,i)=>100-costs[i][j]);
  return {score:round(mean(scores)),minimum:min(...scores)};
}
// A secondary candidate is considered only if the existing geometry fitter
// already approved that function, within the same uncertainty band it uses
// to reconcile mirrored lamps. Never promote an unconfirmed/chosen shell.
function ranked(r,name,car){
  if(!active(r)||!validScore(r.score))return;
  const hit=r.candidates?.find(q=>q.car===car&&validScore(q.score));
  const g=library[car]?.groups[name];
  if(!hit||hit.score<r.score-4||!g||g.caution||g.source!=='mesh')return;
  return hit.score;
}
function choose(options){
  // Two equally supported native behaviours are ambiguous. Equal rows
  // pointing at a single action family are interchangeable for rendering.
  options.sort((a,b)=>b.worst-a.worst||b.total-a.total);
  const best=options[0];
  if(!best||options.some(x=>x.worst===best.worst&&x.total===best.total&&x.id!==best.id))return;
  return best;
}
function search(lamps,slot,names,accept){
  const groups=lamps.match.groups,targets=[];
  for(const name of names){
    const r=groups[name],stations=lamps.points[name].length;
    if(!r||['manual','selected','off'].includes(r.state)||r.reason==='incompatible')return;
    const split=lamps.opticalFaces?.[name]?.perCell,rows=split&&measured(lamps,name);
    if(split&&!rows)return;
    if(!split&&(!active(r)||!validScore(r.score)||!r.candidates?.length))return;
    targets.push({name,r,stations,rows});
  }
  const method=targets.some(t=>t.rows)?'topology':'compatible';
  const options=[];
  for(const [car,source] of Object.entries(actions.cars)){
    const id=source.profiles[slot];
    if(!id||!accept(source,id))continue;
    const matches=[];
    for(const {name,r,stations,rows} of targets){
      const t=topology[car]?.[name];
      if(!t||t.used!==t.stations||!t.stations)break;
      if(rows){
        if(!t.discrete||t.stations!==stations||t.cells!==rows.length)break;
        const match=compare(rows,chambers[car].groups[name].cells);
        if(!match)break;
        matches.push({name,stations,cells:t.cells,...match});
      }else{
        const score=ranked(r,name,car);
        if(!score)break;
        // A different count can be intentional on a continuous light guide.
        // A candidate with discrete emitters must agree on all its addresses.
        if(t.discrete&&t.stations!==stations)break;
        matches.push({name,stations,cells:t.cells,score,minimum:score});
      }
    }
    if(matches.length!==names.length)continue;
    const total=matches.reduce((s,r)=>s+r.score,0);
    options.push({car,id,total,worst:min(...matches.map(q=>q.minimum)),
      evidence:{method,score:round(total/matches.length),targets:matches}});
  }
  const best=choose(options);
  if(best)return {car:best.car,id:best.id,evidence:best.evidence};
}
module.exports={search,choose,compare};
