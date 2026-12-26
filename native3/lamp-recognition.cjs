'use strict';
// Score independent light functions before picking any vertex. Input coordinates
// have already been rotated into vehicle space. Never change material roles.
const {diagnose}=require('./lamp-diagnostics.cjs');
const {abs,min,max}=Math;
const beam=/^headlight/;
const turn=/^indicator/;
const reverse=/^reversinglight/;
const stop=/^brakelight/;
const tail=/^taillight/;
const ends=['lf','rf','lr','rr'];
const average=(a,b)=>(a+b)/2;
function collect(group,side,lookup,bounds,context){
  const rows=new Map(),front=side[1]==='f',sign=front?1:-1;
  for(const v of group){
    let row=rows.get(v.id);
    if(!row){
      const p=lookup.get(v.id),label=context.label(p).toLowerCase();
      row={p,label,id:v.id,role:v.byRole,core:v.core,area:v.area,rows:[],quality:v.emissive,
        lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity],
        emitter:!!(p.lampEmitter||Number.isInteger(p.lampTexture)||/emiss|led|emit|lmask|light.?source|灯芯|发光/.test(label))};
      rows.set(v.id,row);
    }
    for(let j=0;j<3;j++){
      row.lo[j]=min(row.lo[j],v.q[j]);row.hi[j]=max(row.hi[j],v.q[j]);
    }
    row.rows.push(v);
  }
  for(const r of rows.values()){
    const [w,d,h]=r.hi.map((n,i)=>n-r.lo[i]);
    const x=abs(average(r.lo[0],r.hi[0])),y=sign*average(r.lo[1],r.hi[1]);
    // Scale geometric evidence with the car. A thin marker should not
    // become a headlamp merely because the import scale was increased.
    const width=bounds[3]-bounds[0],height=bounds[5]-bounds[2],length=bounds[4]-bounds[1];
    const scale=width/2,areaScale=scale*height/1.6;
    r.depth=y/length;
    r.flank=x>.38*width&&d>1.45*w&&d>.01*length&&w<.07*width;
    const rear=/rear|back[_ .-]*turn|后转|后方向/.test(r.label),nose=/front|前转|前方向/.test(r.label);
    r.end=rear===nose?0:rear===front?-1:1;
    r.sideOnly=r.role==='flank'||/side[ _.-]?(?:repeater|marker|signal|indicator)|fender[ _.-]?light|侧转向|侧标/.test(r.label);
    r.small=r.area<.002*areaScale||w<.025*scale||h<.018*height/1.6;
    r.strong=r.core||r.emitter||r.role==='headlamp'||r.role==='headlight'||r.role==='taillight';
    r.standard=r.strong||!r.role&&!r.small&&!r.flank&&r.depth>.30&&r.area>.004*areaScale;
    r.day=require('./lamp-separation.cjs').dayPart(r.p);
    r.front=front;r.sign=sign;
  }
  return [...rows.values()];
}
// Test the actual projected face, not just its bounding box. Restrict each
// triangle to one corner so mirrored geometry cannot hide its opposite.
function visibility(row,parts,budget){
  if(row.visibility!==undefined)return row.visibility;
  if(budget.left<=0)return null;
  const {p,lo,hi,front,sign}=row,indices=[],pos=p.positions;
  const s=lo[0]+hi[0]<0?-1:1;
  for(let i=0;i<p.indices.length;i+=3){
    const a=p.indices[i],b=p.indices[i+1],c=p.indices[i+2];
    if(s*(pos[3*a]+pos[3*b]+pos[3*c])>0&&sign*(pos[3*a+1]+pos[3*b+1]+pos[3*c+1])>0)
      indices.push(a,b,c);
  }
  const bodies=parts.filter(q=>{
    if(q===p||q.role==='车灯'||q.coverRole==='exclude'||q.edit?.hidden)return false;
    const b=q.bounds;
    return !b||b[3]>=lo[0]&&b[0]<=hi[0]&&b[5]>=lo[2]&&b[2]<=hi[2]&&(front?b[4]>=lo[1]:b[1]<=hi[1]);
  });
  budget.left-=1;
  const name=front?'headlight_l':'taillight_l';
  const probe=diagnose([{name,sourceId:p.id,positions:pos,indices}],[],bodies)[name];
  row.visibility=probe&&!probe.limited&&probe.samples>=8?probe.obstruction:null;
  return row.visibility;
}
function matches(r,key,role){
  if(r.quality<0||r.end<0||r.sideOnly)return false;
  if(r.role===role)return true;
  // A labelled turn, reversing, fog or dedicated beam is never an anonymous
  // fallback for a different action. A shared assembly is handled separately.
  if(r.role&&r.role!=='headlamp'&&r.role!=='taillight')return false;
  if(beam.test(key))return !r.role||r.role==='headlamp';
  if(stop.test(key)||tail.test(key))return !r.role||r.role==='taillight';
  if(turn.test(key))return !r.role||r.role===(r.front?'headlamp':'taillight');
  return false;
}
function prepare(m,groups,context=require('./lamp-context.cjs').create(m)){
  const lookup=new Map(m.parts.map(p=>[p.id,p]));
  const rows=Object.fromEntries(ends.map(k=>[k,collect(groups[k],k,lookup,m.bounds,context)]));
  for(const list of Object.values(rows)){
   // A complex near corner must not consume the opposite side's budget.
   const budget={left:Math.min(16,list.length)};
   for(const r of list){
    if(r.sideOnly||r.end<0||r.role==='fog')continue;
    // Dense emissive guides get their own per-face visibility pass later.
    if(!r.core&&(!r.emitter||r.flank||r.role&&r.role!=='headlamp'&&r.role!=='taillight'||r.front&&r.small)&&r.area>0)visibility(r,m.parts,budget);
    r.blocked=r.visibility>=97;
   }
  }
  const viable=r=>r.quality>=0&&!r.sideOnly&&r.end>=0&&!r.blocked;
  const needed=ends.filter(k=>!rows[k].some(r=>viable(r)&&r.strong&&!r.day&&!r.flank&&
    (!r.role||r.role===(r.front?'headlamp':'taillight')||r.front&&r.role==='headlight')));
  const optical=needed.length&&m.model?require('./lamp-evidence.cjs').detect(m,groups,needed,context):{};
  // A case describes a physical assembly, not a lamp action. Use the
  // visible layered optics of that assembly when the direct and reflector
  // paths have no reliable source. Never displace a dedicated light.
  if(m.model)for(const end of ['f','r']){
    const requested=needed.filter(k=>k[1]===end&&optical[k]?.confidence!=='high');
    if(!requested.length)continue;
    if(!requested.some(k=>context.mounts.has(k))&&!(end==='f'&&m.parts.some(p=>
      (!p.link||p.link==='chassis')&&p.alphaMode==='BLEND'&&p.bounds?.[1]>0)))continue;
    const detector=end==='f'?require('./lamp-cluster-front.cjs'):require('./lamp-cluster-rear.cjs');
    const found=detector.detect(m,context)??{};
    for(const k of requested){
      const opt=found[k];
      if(opt?.confidence==='high'&&opt.sites?.length&&opt.fit&&
        require('./lamp-fitted.cjs').compareSource(opt.fit))optical[k]=opt;
    }
  }
  function select(name,corner,manual){
    const list=rows[corner],role=name.replace(/_[lr][fr]?$/,''),optic=optical[corner];
    const dedicated=list.filter(r=>r.role===role&&viable(r));
    let allowed=list.filter(r=>matches(r,name,role)&&viable(r));
    const opposite=rows[(corner[0]==='l'?'r':'l')+corner[1]];
    const paired=r=>opposite.some(p=>p.role===r.role&&abs(p.depth-r.depth)<.035&&
      abs(p.lo[0]+r.hi[0])<.04*(m.bounds[3]-m.bounds[0])&&abs(p.lo[2]-r.lo[2])<.05*(m.bounds[5]-m.bounds[2]));
    let reason='missing',confidence='low';
    if(dedicated.length){
      allowed=dedicated;
      reason='dedicated';confidence='high';
      if(turn.test(name)){
        // A dedicated end marker outranks an unqualified wing repeater.
        const rank=r=>r.end*8+(r.flank?-4:0)+(r.depth>.33?2:0)+(paired(r)?1:0)-(r.visibility>65?2:0);
        const best=max(...allowed.map(rank));
        allowed=allowed.filter(r=>rank(r)===best);
        if(!manual)allowed=allowed.filter(r=>!r.flank||r.end===1||r.emitter&&r.visibility!=null&&r.visibility<60);
        if(!allowed.length){reason='flank';confidence='low'}
      }
    }else if(!manual){
      if(beam.test(name)||tail.test(name)||stop.test(name)){
        if(optic?.confidence==='high'&&!allowed.some(r=>r.core||r.strong&&!r.day&&!r.flank))
          return {optic,confidence:optic.confidence,reason:optic.reason||'optics'};
        allowed=allowed.filter(r=>r.core||r.standard&&!r.flank);
        if(allowed.length){
          reason=allowed.some(r=>r.core)?'core':allowed.some(r=>r.role)?'assembly':'surface';
          confidence=reason==='core'?'high':'medium';
        }
      }else if(turn.test(name)){
        // A shared, illuminated guide can be partitioned by the strip
        // fitter. A bare cover or an opaque anonymous bulb cannot.
        allowed=allowed.filter(r=>!r.flank&&(r.emitter||r.day||r.role==='taillight'&&!r.small));
        if(allowed.length){reason='guide';confidence='medium'}
      }else if(reverse.test(name))allowed=[];
    }
    if(!allowed.length){
      const related=list.filter(r=>matches(r,name,role));
      reason=related.some(r=>r.blocked)?'blocked':related.some(r=>r.flank)||list.some(r=>r.sideOnly)&&turn.test(name)?'flank':
        related.length?'weak':list.length?'conflict':'missing';
      confidence='low';
    }
    if(!manual&&reason==='missing'&&context.mounts.has(corner)&&(beam.test(name)||tail.test(name)||stop.test(name)))
      reason='unresolved';
    return {group:allowed.flatMap(r=>r.rows),reason,confidence,review:allowed.some(r=>r.visibility>65)};
  }
  return select;
}
module.exports={prepare};
