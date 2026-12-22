'use strict';
// Thin bolt-on panels enclose large amounts of air. Use approximate relative
// mass priors (medians in 21 local coupes in kg at the 1500 kg authoring
// scale), not their bounding volumes. Only the original body donates mass.
const check=require('node:assert/strict');
const kg={bumper:34,bonnet:31,boot:21,fender:10,mirror:.67,lamp:2.8,spoiler:4.1};
const sum=(a,fn)=>a.reduce((s,v,i)=>s+fn(v,i),0);
const dot=(a,b)=>sum(a,(x,i)=>x*b[i]);
const span=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
function moments(s){
  const [x,y,z]=s.com||s.pos,[a,b,c]=s.inertia;
  return [1,x,y,z,a+y*y+z*z,b+x*x+z*z,c+x*x+y*y];
}
// Fit first and diagonal second moments using positive weights. In a thin
// or degenerate body, favour mass conservation over an exact inertia match.
function balance(slots,base){
  const body=slots.filter(s=>s.owner.index===0),additions=slots.filter(s=>s.owner.damageRole);
  const old=base.slots.filter(s=>s.owner.index===0);
  const v=old.map(moments),u=body.map(moments);
  const target=span(7,i=>sum(old,(s,j)=>s.mass*v[j][i]));
  for(const s of slots){
    const o=s.owner;
    if(o.damageRole||!o.index)continue;
    const orig=base.owners[o.bone];
    check.equal(orig.end-orig.start,o.end-o.start,'unrelated part slots changed');
    s.mass=base.slots[orig.start+s.slot-o.start].mass;
  }
  const panels=new Map();
  for(const s of additions){
    const a=panels.get(s.owner)||[];
    a.push(s);panels.set(s.owner,a);
  }
  const budgets=Array.from(panels,([o,shapes])=>{
    const d=o.bounds[0].map((x,i)=>o.bounds[1][i]-x).sort((a,b)=>b-a);
    const share=Math.min(kg[o.damageRole],Math.max(.02,d[0]*d[1]*45));
    return {shapes,mass:share*base.massKg/1500};
  });
  const scale=Math.min(1,.22*target[0]/sum(budgets,s=>s.mass));
  for(const {shapes,mass} of budgets){
    const w=sum(shapes,s=>s.weight);
    for(const s of shapes){
      s.mass=scale*mass*s.weight/w;
      moments(s).forEach((m,i)=>target[i]-=m*s.mass);
    }
  }
  const total=sum(body,s=>s.weight);
  // Keep at least 5% of each original volume share. A vanishing slot
  // mass can otherwise destabilize contact response on thin sections.
  const floor=body.map(s=>.05*target[0]*s.weight/total);
  for(const [i,s] of body.entries())s.mass=target[0]*s.weight/total-floor[i];
  for(let i=0;i<7;i++)target[i]-=sum(floor,(x,j)=>x*u[j][i]);
  for(let step=0;step<48;step++){
    // When the available shapes cannot represent all six moments together,
    // prioritize the requested mass and centre over second moments.
    const n=step<32?7:4;
    const rows=target.slice(0,n).map((t,i)=>[
      ...span(n,k=>sum(body,(s,j)=>s.mass*u[j][i]*u[j][k])+(k===i&&i?1e-8*target[0]:0)),
      t-sum(body,(s,j)=>s.mass*u[j][i])]);
    if(rows.every(r=>Math.abs(r[n])<1e-8*target[0]))break;
    for(let i=0;i<n;i++){
      const a=rows[i],pivot=a[i];
      if(!(pivot>0))break;
      for(let k=i;k<=n;k++)a[k]/=pivot;
      for(let j=0;j<n;j++)if(j!==i){
        const f=rows[j][i];
        for(let k=i;k<=n;k++)rows[j][k]-=f*a[k];
      }
    }
    const x=rows.map(r=>r[n]),change=u.map(m=>dot(x,m));
    // Limit individual changes. A nearly massless off-centre strip must
    // not throttle every other slot when the shell is almost symmetric.
    body.forEach((s,i)=>s.mass*=Math.max(.05,Math.min(4,1+change[i])));
  }
  const final=sum(body,s=>s.mass);
  for(const [i,s] of body.entries())s.mass=s.mass*target[0]/final+floor[i];
  check(slots.every(s=>s.mass>0&&Number.isFinite(s.mass)),'invalid panel mass');
}
module.exports={balance};
