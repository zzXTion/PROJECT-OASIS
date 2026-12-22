'use strict';
const {model}=require('./workshop.cjs');
// All distances are metres in the compiled frame (+Y forward, +Z up).
// Steeringwheel relative to seat_dside_f in the local 1.0.2.1 rigs (21
// coupes, 15 sedans, 18 SUVs). Lift and depth use the central section of
// the seat_base_lf and seat_back_lf meshes where those surfaces exist.
const profiles={
  coupe:{forward:.330,up:.392,lift:.072,depth:.212},
  sedan:{forward:.356,up:.355,lift:.087,depth:.219},
  suv:{forward:.423,up:.316,lift:.178,depth:.143}
};
const step=.025;
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const median=a=>a.sort((a,b)=>a-b)[a.length>>1];
const middle=(b,k)=>(b[k]+b[k+3])/2;

// Cut the triangles in three longitudinal sections through the sitting
// area. A single trim strip, seam or belt cannot establish a seating plane.
// Read both winding directions and do not depend on authored vertex density.
function section(parts,x,low,high,base){
  const cushion=[],back=[];
  function trace(out,start,a,b,u,v,limit){
    const first=Math.ceil((Math.min(a,b)-start)/step),last=Math.floor((Math.max(a,b)-start)/step);
    for(let i=Math.max(0,first);i<=last;i++){
      const contact=u+(start+i*step-a)*(v-u)/(b-a);
      if(contact<=limit&&contact>(out[i]??-Infinity))out[i]=contact;
    }
  }
  for(const {positions:v,indices:t} of parts){
    for(let j=0;j<t.length;j+=3){
      let a=3*t[j],b=3*t[j+1],c=3*t[j+2];
      const i=v[a]<x,k=v[b]<x,l=v[c]<x;
      if(i===k&&k===l)continue;
      // Put the lone vertex on one side of the section in a.
      if(i===k)[a,c]=[c,a];else if(i===l)[a,b]=[b,a];
      const u=(x-v[a])/(v[b]-v[a]),w=(x-v[a])/(v[c]-v[a]);
      const y=v[a+1]+u*(v[b+1]-v[a+1]),z=v[a+2]+u*(v[b+2]-v[a+2]);
      const yy=v[a+1]+w*(v[c+1]-v[a+1]),zz=v[a+2]+w*(v[c+2]-v[a+2]);
      const dy=Math.abs(yy-y),dz=Math.abs(zz-z);
      if(dy>1e-8&&dz<.76*dy)trace(cushion,low,y,yy,z,zz,Infinity);
      if(dz>1e-8&&dy<1.55*dz)trace(back,base,z,zz,y,yy,high-.20);
    }
  }
  return {cushion,back};
}
function fitSurface(parts,x,profile,wheelGuess){
  const low=Math.min(...parts.map(p=>p.bounds[1])),high=Math.max(...parts.map(p=>p.bounds[4]));
  const base=Math.min(...parts.map(p=>p.bounds[2])),top=Math.max(...parts.map(p=>p.bounds[5]));
  if(top-base<.33||high-low<.32)return;
  const sections=[-.065,0,.065].map(dx=>section(parts,x+dx,low,high,base));
  const at=(name,i)=>{
    const values=sections.map(s=>s[name][i]).filter(Number.isFinite);
    if(values.length<2||Math.max(...values)-Math.min(...values)>.095)return;
    return median(values);
  };
  let best;
  for(let i=5;i*step<=high-low-.125;i++){
    const y=low+i*step;
    const contact=[-1,0,2,5].map(j=>at('cushion',i+j));
    if(!contact.every(Number.isFinite)||Math.max(...contact)>base+.34||
      Math.max(...contact)-Math.min(...contact)>.085)continue;
    const z=contact[1];
    // Require a broad, rising support behind the cushion. Sample from the
    // lower back upwards so a rail or a thin underside cannot pass alone.
    const samples=[];
    for(const h of [.125,.2,.275,.35,.425]){
      const index=Math.round((z+h-base)/step),back=at('back',index);
      if(back>=y-.55&&back<=y-.04)samples.push([back,base+index*step]);
    }
    if(samples.length<3||samples[0][1]>z+.22||samples.at(-1)[0]>samples[0][0]+.06)continue;
    const [by,bz]=samples[0];
    const gap=y-by,delta=wheelGuess&&wheelGuess[2]-z;
    // Reject implausible steering references (e.g. a stalk bound as a rim).
    // Without a usable rim, keep the locator referenced to the upholstery.
    const guided=wheelGuess&&delta>-.04&&delta<.30&&Math.abs(wheelGuess[1]-y)<.30;
    const height=guided?clamp(wheelGuess[2],z+.025,z+profile.lift+.085):z+profile.lift;
    const cost=Math.abs(gap-profile.depth)*.5+Math.abs(y-(low+high)/2)*.12+
      (5-samples.length)*.007+(guided?Math.abs(y-wheelGuess[1])+.25*Math.abs(height-wheelGuess[2]):0);
    if(!best||cost<best.cost)best={cost,anchor:[x,y,height],cushion:[x,y,z],back:[x,by,bz]};
  }
  return best;
}

// Original primitive boundaries survive major grouping. Accept either a
// bucket in one piece or separate seat pan, upholstery and backrest meshes.
function candidate(parts,side,profile,guess,wheelGuess,box,frontY){
  const width=box[3]-box[0],height=box[5]-box[2],behind=frontY!==undefined;
  const pool=parts.filter(p=>{
    if(p.link!=='chassis'||p.role==='玻璃'||/seat[ _-]?belt|安全带/i.test(p.name+' '+p.material))return false;
    const b=p.bounds,w=b[3]-b[0],d=b[4]-b[1],h=b[5]-b[2];
    const single=b[0]*b[3]>=0&&middle(b,0)*side>.075*width&&middle(b,0)*side<.31*width&&w<.38*width;
    const bench=behind&&b[0]<-.23*width&&b[3]>.23*width&&w<.88*width;
    return (single||bench)&&w>.20&&d<=1.3&&h<=1.22&&b[2]<box[2]+.78*height&&
      Math.abs(middle(b,1)-guess[1])<.64&&(!behind||middle(b,1)<frontY-.32);
  });
  const axis=b=>b[0]*b[3]<0?guess[0]:middle(b,0);
  const seeds=pool.filter(({bounds:b})=>b[4]-b[1]>=.30&&b[3]-b[0]>.26&&b[2]<box[2]+.53*height);
  const area=b=>(b[4]-b[1])*(b[5]-b[2]);
  seeds.sort((a,b)=>area(b.bounds)-area(a.bounds));
  const visited=new Set();
  let best;
  for(const seed of seeds){
    if(visited.has(seed))continue;
    const b=seed.bounds,x=axis(b);
    // A recliner may be separated from the pan at its rear. Detached
    // objects in front (including a steering rim) are not part of the seat.
    const group=pool.filter(({bounds:c})=>Math.abs(axis(c)-x)<.085&&c[4]>=b[1]-.095&&c[1]<=b[4]+.02);
    for(const member of group)visited.add(member);
    const fit=fitSurface(group,x,profile,wheelGuess);
    if(!fit)continue;
    const [cx,cy,cz]=fit.anchor;
    if(behind&&cy>=frontY-.36||cz>=box[2]+.65*height||cz<=box[2]+.07)continue;
    const score=fit.cost+Math.abs(cx-guess[0])+.55*Math.abs(cy-guess[1])+.25*Math.abs(cz-guess[2]);
    if(!best||score<best.score)best={score,fit};
  }
  if(best){
    const {anchor,cushion,back}=best.fit;
    return {source:'surface',anchor,cushion,back};
  }
}
// An ungrouped GLB can store both front seats under a single material.
// Read only disconnected islands. Never cut a face at the centre plane
// or mistake one continuous cabin floor or bench for two bucket seats.
function pairedIslands(parts,box){
  const width=box[3]-box[0],pool=[];
  for(const p of parts){
    const {bounds:b,positions,indices,link,role,name,material}=p;
    if(link!=='chassis'||role==='玻璃'||b[0]>-.12*width||b[3]<.12*width||
      b[2]>middle(box,2)||b[4]<-.8||b[1]>.8)continue;
    const islands=model.pieces({
      id:p.id,link,role,name,material,positions,indices,vertices:positions.length/3
    });
    if(!islands?.length)continue;
    const sides=islands.filter(({bounds:c})=>c[0]*c[3]>0&&c[3]-c[0]>.20&&
      c[3]-c[0]<.38*width&&c[4]-c[1]<=1.3&&c[5]-c[2]<=1.22);
    if(sides.some(c=>c.bounds[0]>0)&&sides.some(c=>c.bounds[3]<0))pool.push(...sides);
  }
  return pool;
}
function fitSeats({parts,box,ground,wb,cabin,driveSign,reference,rim,seats,grouping}){
  const profile=profiles[cabin],height=box[5]-box[2],result={};
  // Group names denote physical sides, independent of the driver side.
  // Legacy and ungrouped inputs still go through the same surface checks.
  const groups=new Map(grouping?.groups.filter(g=>g.key.startsWith('seat_')).map(({key,ids})=>[key,new Set(ids)]));
  const front=[-1,1].map(side=>{
    const key=side===driveSign?'dside':'pside';
    const wheelGuess=rim&&[side*Math.abs(rim[0]),rim[1]-profile.forward,rim[2]-profile.up];
    const old=[side*Math.abs(reference[0]),reference[1]-.46,ground+height*.17];
    function locate(id,fallback,wheel,frontY){
      if(seats?.[id]!=null)return {source:'manual',anchor:seats[id]};
      const ids=groups.get(frontY!==undefined?'seat_rear':side<0?'seat_l':'seat_r');
      const pool=ids?parts.filter(p=>ids.has(p.id)):parts;
      return candidate(pool,side,profile,wheel||fallback,wheel,box,frontY)||{source:'fallback',anchor:fallback};
    }
    result[key]=locate(key,old,wheelGuess);
    return {key,side,locate,old,wheelGuess};
  });
  if(front.some(({key})=>result[key].source==='fallback')){
    const islands=pairedIslands(parts,box);
    const fits=front.map(({side,old,wheelGuess})=>candidate(islands,side,profile,wheelGuess||old,wheelGuess,box));
    // Both sides must independently have a cushion and a back at the same row.
    if(fits.every(Boolean)){
      const [a,b]=fits.map(v=>v.anchor);
      if(Math.abs(a[0]+b[0])<.11&&Math.abs(a[1]-b[1])<.28&&Math.abs(a[2]-b[2])<.15)
        front.forEach(({key},i)=>{if(result[key].source==='fallback')result[key]=fits[i]});
    }
  }
  if(cabin!=='coupe')for(const {side,key,locate} of front){
    const rear=[side*Math.abs(reference[0]),-.29*wb,ground+height*.24];
    result[key+'_r']=locate(key+'_r',rear,null,result[key].anchor[1]);
  }
  return result;
}
module.exports={fitSeats};
