'use strict';
// Anonymous parts can inherit the assembly name and share one BLEND atlas.
// Demand a red insert *behind* its own clear aperture on both damage mounts.
const {fit}=require('./lamp-aperture-fit.cjs');
const {compareSource}=require('./lamp-fitted.cjs');
const {min,max,abs}=Math;
const size=(b,i)=>b[i+3]-b[i],mid=(b,i)=>(b[i]+b[i+3])*.5;
const overlap=(a,b)=>min(a[3],b[3])>max(a[0],b[0])&&min(a[5],b[5])>max(a[2],b[2]);
const other=/rain|fog|chmsl|stop|brake|highmount|indicator|blinker|turn|reverse|reversing|backup|reflector|sidemarker|spoiler|plate|badge|emblem|window|windscreen|windshield|mirror|headlight|headlamp|雨灯|雾灯|制动|刹车|高位|转向|倒车|反光|牌照|车标|车窗|风挡/;
const tail=/tail(?:light|lamp)|rear(?:light|lamp)|尾灯|后灯/;
const strip=/(?:light|lamp)(?:bar|strip|band)|tailstrip|灯带|贯穿/;
const cover=/cover|lens|罩|透镜/;
const glass=p=>p.coverRole==='cover'||p.role==='玻璃'||p.alphaMode==='BLEND'&&p.alpha>.035&&p.alpha<.99;
const shared=(a,b,k)=>min(a[k+3],b[k+3])-max(a[k],b[k]);
function box(p){
  const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(const j of p.indices)for(let k=0;k<3;k++){
    const v=p.positions[3*j+k];
    b[k]=min(b[k],v);b[k+3]=max(b[k+3],v);
  }
  return b;
}
// Check each UV island locally. An atlas may include opaque grey hardware,
// clear glass, red, amber and white emitters, even within a single primitive.
function select(p,lens,context){
  const {uv,indices:t,positions:v}=p,ids=[],seen=new Set();
  const rgb=/^#[0-9a-f]{6}$/i.test(p.color)?[1,3,5].map(i=>parseInt(p.color.slice(i,i+2),16)/255):[1,1,1];
  function match(u,v){
    if(!Number.isFinite(u)||!Number.isFinite(v))return false;
    const c=context.sample(p,u,v);
    if(!c)return false;
    const a=c[3]*(p.alpha??1);
    const [r,g,b]=rgb.map((x,i)=>x*c[i]);
    if(lens)return a>=18&&a<=229&&max(r,g,b)>25&&min(r,g,b)>.55*max(r,g,b);
    return a>=236&&r>=60&&r>2*g&&r>1.8*b&&c[0]>1.8*c[1]&&c[0]>1.6*c[2];
  }
  for(let i=0;i<t.length;i+=3){
    const tri=[t[i],t[i+1],t[i+2]];
    const u=tri.reduce((x,j)=>x+uv[j*2],0)/3,w=tri.reduce((x,j)=>x+uv[j*2+1],0)/3;
    if(!match(u,w)||!tri.every(j=>match(.3*u+.7*uv[2*j],.3*w+.7*uv[2*j+1])))continue;
    const key=tri.map(j=>[v[3*j],v[3*j+1],v[3*j+2]].join(',')).sort().join('/');
    if(!lens){
      const [a,b,c]=tri.map(j=>3*j);
      if(!((v[b]-v[a])*(v[c+2]-v[a+2])-(v[c]-v[a])*(v[b+2]-v[a+2])>1e-11))continue;
    }
    if(!seen.has(key)){seen.add(key);ids.push(...tri)}
  }
  if(ids.length)return {positions:v,indices:ids};
}
// Keep opaque hardware on the same atlas in the visibility pass, even if
// its primitive is classified as glass. Clear texels do not mask the bulb.
function solid(p,context){
  const {indices:t,uv}=p,ids=[];
  for(let i=0;i<t.length;i+=3){
    const coord=k=>(uv[2*t[i]+k]+uv[2*t[i+1]+k]+uv[2*t[i+2]+k])/3;
    const c=context.sample(p,coord(0),coord(1));
    if(c&&c[3]*(p.alpha??1)>=236)ids.push(t[i],t[i+1],t[i+2]);
  }
  if(ids.length)return ids.length===t.length?p:{positions:p.positions,indices:ids};
}
function continuous({positions:v,indices:t},tolerance){
  const xs=[];
  for(let i=0;i<t.length;i+=3){
    const a=v[3*t[i]],b=v[3*t[i+1]],c=v[3*t[i+2]];
    xs.push([min(a,b,c),max(a,b,c)]);
  }
  let end;
  for(const [a,b] of xs.sort((x,y)=>x[0]-y[0])){
    if(end!=null&&a>end+tolerance)return false;
    end=max(end??b,b);
  }
  return xs.length>0;
}
function detect(scene,context){
  const {parts,bounds}=scene;
  if(!parts?.length||bounds?.length!==6||!bounds.every(Number.isFinite)||
    ![0,1,2].every(i=>size(bounds,i)>0))return {};
  context??=require('./lamp-context.cjs').create(scene);
  const W=size(bounds,0),L=size(bounds,1),H=size(bounds,2),cx=mid(bounds,0);
  const records=[],cores=[],lenses=[];
  let work=180000;
  for(const p of parts){
    if(!p.indices?.length||!p.positions?.length||p.edit?.hidden||p.alpha===0)continue;
    const raw=p.bounds??box(p);
    if(raw[1]>bounds[1]+.3*L)continue;
    records.push({p,b:raw});
    const link=context.owner(p),side=/^taillightcase_[lr]$/.test(link)?link.at(-1):null;
    if(!side&&link!=='chassis'||p.alphaMode!=='BLEND'||!Number.isInteger(p.imageIndex)||p.imageIndex<0||
      !p.uv||p.coverRole==='exclude'||p.coverRole==='housing'||p.fixedGlass||p.pane||p.mirrorLens||
      p.lampDuplicate||p.auxiliaryDoor||p.edit?.glassBinding||p.skipCoverRecognition||p.nativePaint||
      ['车身','车标','车牌','车轮','内饰','后视镜'].includes(p.role))continue;
    const label=context.label(p).toLowerCase().replace(/[ _.\-/]/g,'');
    const namedLens=p.coverRole==='cover'||p.sourceLens||cover.test(label),bar=strip.test(label);
    const named=tail.test(label)||bar&&/red|rear|tail|红|后|尾/.test(label);
    if(other.test(label)||!side&&(!named||!namedLens&&!bar))continue;
    if((work-=p.indices.length)<0||p.indices.length%3)return {};
    const red=!namedLens&&select(p,false,context);
    const piece=red||select(p,true,context);
    if(!piece)continue;
    const b=box(piece),w=size(b,0),h=size(b,2),x=mid(b,0),z=mid(b,2);
    if(!b.every(Number.isFinite)||b[4]>bounds[1]+.3*L||h<.004*H||h>.19*H||
      z<bounds[2]+.26*H||z>bounds[2]+.79*H||w<.018*W||w<.55*h)continue;
    if(side){
      const s=side==='l'?-1:1;
      if(s*(x-cx)>.48*W||s*(x-cx)<(bar||!red ? .065 : .125)*W||w>.44*W||
        s*(b[s===1?0:3]-cx)<-1e-6)continue;
    }else if(w<.31*W||w>.95*W||abs(x-cx)>.035*W||w<5*h)continue;
    const row={p,piece,b,x,z,link,side,bar,d:-1,named:!!(named&&(red||namedLens))};
    if(!red)lenses.push(row);
    else cores.push(row);
  }
  if(cores.length<2||cores.length>12||lenses.length<2||lenses.length>16)return {};
  const sites=[];
  for(const s of cores){
    const covers=lenses.filter(c=>c.link===s.link&&c.p.id!==s.p.id&&
      [0,2].every(k=>shared(c.b,s.b,k)>.32*size(s.b,k))&&c.b[1]<s.b[4]&&s.b[1]-c.b[4]<.06*L);
    if(covers.length!==1)continue;
    const [c]=covers;
    // Without semantic or shared-map evidence require a compact, closely
    // nested assembly. The fit below also tests depth at each covered point.
    const strict=!s.named||!c.named||s.p.imageIndex!==c.p.imageIndex;
    if(strict&&(s.z<bounds[2]+.32*H||mid(s.b,1)<mid(c.b,1)||mid(s.b,1)-mid(c.b,1)>.035*L||
      ![0,2].every(k=>shared(c.b,s.b,k)>.62*size(s.b,k)&&size(c.b,k)<2.6*size(s.b,k))))continue;
    sites.push({...s,strict,lensId:c.p.id,lensPiece:c.piece,lensBounds:c.b});
  }
  const pair=bar=>['l','r'].map(side=>sites.filter(s=>s.side===side&&s.bar===bar));
  function matched(rows){
    if(!rows.every(a=>a.length===1))return false;
    const [[a],[b]]=rows;
    if((a.strict||b.strict||a.p.imageIndex!==b.p.imageIndex)&&
      (abs(a.x+b.x-2*cx)>.012*W||abs(a.z-b.z)>.012*H||abs(mid(a.b,1)-mid(b.b,1))>.015*L))return false;
    return abs(a.x+b.x-2*cx)<.035*W&&abs(a.z-b.z)<.04*H&&
      abs(mid(a.b,1)-mid(b.b,1))<.035*L&&[0,2].every(k=>
        min(size(a.b,k),size(b.b,k))>.68*max(size(a.b,k),size(b.b,k)));
  }
  const sides=pair(false),bars=pair(true);
  const onlyBars=sides.every(list=>!list.length);
  if(!matched(onlyBars?bars:sides))return {};
  const main=(onlyBars?bars:sides).flat(),extensions=bars.flat();
  if(onlyBars&&!main.every(s=>s.named&&size(s.b,0)>3*size(s.b,2)&&continuous(s.piece,.001*W)))return {};
  // Include the insert itself in the depth test: folded and wrapped glass
  // can have two rear-facing layers on the very same line of sight.
  const atlases=new Set([...cores,...lenses].map(s=>s.p.imageIndex)),blocks=[],solids=new Map();
  for(const {p,b} of records){
    if(!sites.some(s=>b[1]<=s.b[4]&&overlap(b,s.b)))continue;
    if(atlases.has(p.imageIndex)&&p.alphaMode==='BLEND'&&p.uv){
      if((work-=p.indices.length)<0)return {};
      const mask=solid(p,context);
      if(mask){blocks.push({p:mask,b});solids.set(p,mask)}
    }else if(!glass(p)||p.alphaMode==='OPAQUE')blocks.push({p,b});
  }
  function fitted(rows){
    // Preserve object identity for the fitter's unpadded self-occlusion
    // planes, including inserts with a few transparent atlas triangles.
    const emitters=rows.map(s=>({...s,p:solids.get(s.p)??s.p}));
    const f=fit(emitters,blocks,()=>false,()=>true,2000);
    const checks=f&&compareSource(f);
    if(checks?.every((c,i)=>c.visibleMm2>=(rows[i].strict ? .5 : .3)*c.targetMm2))return f;
  }
  let separateBar=false;
  // A continuous strip on a different damage parent cannot be attached to
  // the side bulbs. Report it only when the covered red path is visible.
  const central=sites.filter(s=>!s.side&&s.bar&&main.every(q=>
    abs(q.z-s.z)<.08*H&&
    (q.side==='l'?s.b[0]-q.b[3]:q.b[0]-s.b[3])<.035*W));
  if(central.length===1){
    const bar=fitted(central);
    separateBar=!!bar&&continuous(bar,.001*W);
  }
  function build(join){
    const out={};
    for(const [i,s] of main.entries()){
      const rows=join?[s,extensions[i]]:[s],f=fitted(rows);
      if(!f||join&&Math.hypot(...f.points[1].map((x,k)=>x-f.points[0][k]))>=.65)return;
      const sites=rows.map(({p,link,lensId},j)=>({id:p.id,link,lensId,q:f.points[j]}));
      const optic={...sites[0],sites,confidence:'high',reason:'cluster',redEvidence:'texture'};
      if(separateBar)optic.separateBar=true;
      out[s.side+'r']=Object.defineProperty(optic,'fit',{value:f});
    }
    const a=out.lr.fit.projectedMm2,b=out.rr.fit.projectedMm2;
    if(min(a,b)>.55*max(a,b))return out;
  }
  if(!onlyBars&&matched(bars)&&extensions.every((s,i)=>shared(s.b,main[i].b,0)>-.055*W&&
    !overlap(s.b,main[i].b)&&abs(s.z-main[i].z)<.08*H&&abs(s.x-cx)<abs(main[i].x-cx)&&
    continuous(s.piece,.001*W))){
    const joined=build(true);
    if(joined)return joined;
  }
  return build(false)??{};
}
module.exports={detect};
