'use strict';
// Reconstruct an emissive layer only for a distinct, opaque instrument face.
// This pass runs before charts are allocated. It always leaves the source
// meshes, skinned assignments and physics geometry in their original form.
const names=/screen|(?:^|[^a-z])(?:lcd|tft|mfd|speedo|tachometer|infotainment|gauges?|navigation|display)(?:[^a-z]|$)|instrument.?cluster|仪表|导航|显示屏/i;
const exclude=/bezel|phone.?case|frame|housing|glass|lens|mirror|headlight|taillight|lamp|blink|badge|emblem|logo|sticker|button|switch|symbol|insignia|legend|speaker|grille|trim.?ring|边框|玻璃|镜面|按键|按钮|车标|贴纸|饰条|灯罩/i;
function eligible(p){
  const e=p.cabinEdit??p.edit,t=p.textures,b=t?.base,c=p.cabinPbr;
  return (p.role==='内饰'||['车身','其他'].includes(p.role)&&p.cabinOwnership)&&p.link==='chassis'&&
    !p.lampHousing&&!p.lampLens&&!p.lampName&&!p.mirrorLens&&!p.nativePaint&&!p.liveryInk&&
    !p.sourceLens&&!p.nativeTire&&!p.cabinGraphic&&!p.diodeStrip&&!p.ledFloor&&
    (!e?.cabinFinish||e.cabinFinish==='auto')&&!p.edit?.color&&!p.cabinEdit?.color&&
    !exclude.test([p.name,p.material].join(' '))&&
    !c?.unlit&&!t?.emission&&!c?.emissiveFactor?.some(v=>v>0)&&!(c?.transmissionFactor>0)&&
    (p.alphaMode??'OPAQUE')==='OPAQUE'&&(p.alpha??1)>.99&&b?.uv&&b.imageIndex===p.imageIndex&&
    b.uv.length*3===2*p.positions.length&&p.uv?.length===b.uv.length&&p.indices?.length>=6;
}
function cockpit(m){
  const b=m.bounds,s=m.seatFit?.dside;
  if(!b||!s?.anchor||!s.steeringDelta)return;
  const [x,y,z]=s.anchor.map((v,i)=>v+s.steeringDelta[i]);
  const w=b[3]-b[0],l=b[4]-b[1],h=b[5]-b[2];
  if(!(w>0&&l>0&&h>0&&[x,y,z].every(Number.isFinite)))return;
  // In the assembled frame +Y is forward. Use the actual steering offset
  // instead of assuming a left-hand drive cabin or a fixed model scale.
  return {w,l,h,x,y,z,mid:(b[0]+b[3])/2,back:Math.max(y-l*.055,s.anchor[1]+l*.025),
    front:Math.min(y+l*.145,b[1]+l*.795),bottom:Math.max(z-h*.16,b[2]+.38*h),top:Math.min(z+.23*h,b[2]+.84*h)};
}
function components(p,b,budget){
  const {indices:f,positions:v,uv}=p,edge=new Map(),roots=new Map(),keys=new Map();
  // Imported flat-shaded charts often have a different index on each side
  // of the same edge. Join only coincident geometry AND coincident UVs.
  const corner=k=>{
    if(!keys.has(k)){
      const key=[v[3*k],v[3*k+1],v[3*k+2],uv[2*k],uv[2*k+1]].map(x=>Math.round(x*1e5)).join('/');
      if(!ids.has(key))ids.set(key,ids.size);
      keys.set(k,ids.get(key));
    }
    return keys.get(k);
  };
  const ids=new Map();
  function root(j){
    let k=j;
    while(roots.get(k)!==k)k=roots.get(k);
    while(j!==k){const a=roots.get(j);roots.set(j,k);j=a}
    return k;
  }
  for(let j=0;j<f.length;j+=3){
    const a=3*f[j],c=3*f[j+1],d=3*f[j+2];
    const y=(v[a+1]+v[c+1]+v[d+1])/3,z=(v[a+2]+v[c+2]+v[d+2])/3;
    if(y<b.back||y>b.front||z<b.bottom||z>b.top)continue;
    const x=(v[a]+v[c]+v[d])/3;
    if(Math.abs(x-b.mid)>b.w*.35)continue;
    const ux=v[c]-v[a],uy=v[c+1]-v[a+1],uz=v[c+2]-v[a+2];
    const vx=v[d]-v[a],vy=v[d+1]-v[a+1],vz=v[d+2]-v[a+2];
    const ny=uz*vx-ux*vz,area=Math.hypot(uy*vz-uz*vy,ny,ux*vy-uy*vx);
    if(!area||Math.abs(ny)<.75*area)continue;
    if(roots.size>=40000||--budget.faces<0)return [];
    roots.set(j,j);
    for(let k=0;k<3;k++){
      const r=corner(f[j+k]),s=corner(f[j+(k+1)%3]),key=Math.min(r,s)*131072+Math.max(r,s);
      if(!edge.has(key))edge.set(key,j);
      else roots.set(root(j),root(edge.get(key)));
    }
  }
  const groups=new Map();
  for(const j of roots.keys()){
    const k=root(j);
    if(!groups.has(k))groups.set(k,[]);
    groups.get(k).push(j);
  }
  return [...groups.values()].filter(g=>g.length>=2);
}
const precision=x=>Math.round(x*1000000)/1000000;
function geometry(p,b,group,img,uniformPane=false){
  const {positions:v,indices:f,uv}=p;
  const lo=[Infinity,Infinity,Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
  let area=0,texels=0;
  for(const j of group){
    for(let k=j;k<j+3;k++){
      const r=f[k];
      for(let i=0;i<5;i++){
        const x=i<3?v[3*r+i]:uv[2*r+i-3];
        lo[i]=Math.min(lo[i],x);hi[i]=Math.max(hi[i],x);
      }
    }
    const i=f[j],u=f[j+1],w=f[j+2];
    const projected=(a,n,r,t)=>Math.abs((a[n*u+r]-a[n*i+r])*(a[n*w+t]-a[n*i+t])-
        (a[n*u+t]-a[n*i+t])*(a[n*w+r]-a[n*i+r]))*.5;
    area+=projected(v,3,0,2);texels+=projected(uv,2,0,1);
  }
  const [w,d,h,du,dv]=hi.map((v,i)=>v-lo[i]),x=.5*(hi[0]+lo[0]),y=.5*(hi[1]+lo[1]),z=.5*(hi[2]+lo[2]);
  const named=names.test([p.name,p.material].join(' '));
  if(w<b.w*(named ? .04 : .062)||h<b.h*.035||w>.47*b.w||h>.36*b.h||d>.72*h||
     w/h<(named ? .43 : 1.28)||w/h>4.7||y<b.back||y>b.front||z<b.bottom||z>b.top||
     Math.min(Math.abs(x-b.mid),Math.abs(x-b.x))>.102*b.w||
     !(area>=.63*w*h&&area<=1.04*w*h&&texels>=.6*du*dv&&texels<=1.04*du*dv)||
     (!uniformPane&&!(du*img.width>=35&&dv*img.height>=23&&texels*img.width*img.height>=1600))||
     lo[3]<0||lo[4]<0||hi[3]>1||hi[4]>1)return;
  // Verify a common plane in world coordinates, allowing a shallow tilt.
  const u=group.reduce((best,j)=>{
    const size=j=>{
      const a=f[j]*3,c=f[j+1]*3,d=f[j+2]*3;
      return Math.abs((v[c]-v[a])*(v[d+2]-v[a+2])-(v[c+2]-v[a+2])*(v[d]-v[a]));
    };
    return size(j)>size(best)?j:best;
  },group[0]);
  const frame=require('./cabin-underlay.cjs').frame(p,u);
  if(!frame||frame.dy<.75&&!p.doubleSided)return;
  for(const j of group)for(let k=j;k<j+3;k++){
    const i=3*f[k],error=(v[i]-frame.x)*frame.dx+(v[i+1]-frame.y)*frame.dy+(v[i+2]-frame.z)*frame.dz;
    if(Math.abs(error)>.055*Math.min(w,h))return;
  }
  return {named,lo,hi,width:precision(w/b.w),height:precision(h/b.h),aspect:precision(w/h),fill:precision(area/(w*h))};
}
const lin=Float64Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4);
function content(p,group,img,g,budget){
  const {lo,hi,named}=g,uv=p.uv,f=p.indices,c=p.cabinVertexColor;
  const factor=p.cabinBaseFactor||[1,1,1,1];
  const W=Math.min(144,Math.floor((hi[3]-lo[3])*img.width)),H=Math.min(88,Math.floor((hi[4]-lo[4])*img.height));
  const vals=new Uint8Array(W*H),bins=new Uint16Array(24);
  let count=0,dark=0,light=0,colour=0,edge=0,bright=0,peak=0;
  for(const j of group){
    const a=f[j],b=f[j+1],d=f[j+2];
    const x=k=>W*(uv[2*k]-lo[3])/(hi[3]-lo[3])-.5,y=k=>H*(uv[2*k+1]-lo[4])/(hi[4]-lo[4])-.5;
    const ax=x(a),bx=x(b),cx=x(d),ay=y(a),by=y(b),cy=y(d),det=(bx-ax)*(cy-ay)-(cx-ax)*(by-ay);
    if(Math.abs(det)<1e-10)continue;
    const x0=Math.ceil(Math.min(ax,bx,cx)),x1=Math.floor(Math.max(ax,bx,cx));
    const y0=Math.ceil(Math.min(ay,by,cy)),y1=Math.floor(Math.max(ay,by,cy));
    if((budget.samples-=(x1-x0+1)*(y1-y0+1))<0)return;
    for(let v=y0;v<=y1;v++)for(let u=x0;u<=x1;u++){
      const k=v*W+u;if(vals[k])continue;
      const s=((u-ax)*(cy-ay)-(v-ay)*(cx-ax))/det,t=((v-ay)*(bx-ax)-(u-ax)*(by-ay))/det,r=1-s-t;
      if(s<0||t<0||r<0)continue;
      const X=Math.floor(img.width*(lo[3]+(hi[3]-lo[3])*(u+.5)/W)),Y=Math.floor(img.height*(lo[4]+(hi[4]-lo[4])*(v+.5)/H));
      const idx=4*(X+img.width*Y);
      let m=0,l=1;
      for(let ch=0;ch<3;ch++){
        const z=lin[img.rgba[idx+ch]]*factor[ch]*(c?r*c[4*a+ch]+s*c[4*b+ch]+t*c[4*d+ch]:1);
        m=Math.max(m,z);l=Math.min(l,z);
      }
      peak=Math.max(peak,m);count++;dark+=+(m<.035);bright+=+(m>.38);
      if(m>.1){
        light++;colour+=+(m-l>.07);
        bins[Math.floor(v*4/H)*6+Math.floor(u*6/W)]++;
      }
      vals[k]=m>.1?2:1;
    }
  }
  for(let i=0;i<vals.length;i++)if(vals[i]){
    if(i%W&&vals[i-1]&&vals[i-1]!==vals[i])edge++;
    if(i>=W&&vals[i-W]&&vals[i-W]!==vals[i])edge++;
  }
  const distribution=bins.filter(n=>n>=2).length;
  const e={named,width:g.width,height:g.height,aspect:g.aspect,fill:g.fill,count,distribution,
    dark:precision(dark/count),lit:precision(light/count),bright:precision(bright/count),
    chroma:precision(colour/count),edges:precision(edge/count),peak:precision(peak)};
  return qualifies(e)?e:undefined;
}
function qualifies(e){
  return typeof e?.named==='boolean'&&Number.isInteger(e.count)&&e.count>=900&&e.count<=144*88&&
    e.width>=(e.named ? .04 : .062)&&e.width<=.47&&e.height>=.035&&e.height<=.36&&
    e.aspect>=(e.named ? .43 : 1.28)&&e.aspect<=4.7&&e.fill>=.63&&e.fill<=1.04&&
    Number.isInteger(e.distribution)&&e.distribution>=(e.named?5:8)&&e.distribution<=24&&
    e.dark>=.47&&e.dark<.989&&e.lit>=.009&&e.lit<=.39&&e.bright>=.002&&e.bright<=e.lit&&
    e.edges>.032&&e.edges<.52&&e.chroma>=(e.named?0:.004)&&e.chroma<=e.lit&&e.peak>=.40&&e.peak<=1;
}
// Preserve all per-vertex streams in the original index order including
// material maps on non-base UV sets. The old part can still be referenced
// by the physics and rig writers and must not be mutated.
function subset(p,faces){
  const indices=new Uint32Array(3*faces.length),keys=new Map(),order=[];
  let i=0;
  for(const j of faces)for(let k=0;k<3;k++){
    const v=p.indices[j+k];
    if(!keys.has(v)){keys.set(v,order.length);order.push(v)}
    indices[i++]=keys.get(v);
  }
  const pool=new Map();
  function take(v,n){
    if(!v||v.length!==p.positions.length/3*n)return v;
    if(pool.has(v))return pool.get(v);
    const out=new v.constructor(n*order.length);
    for(let k=0;k<order.length;k++)for(let j=0;j<n;j++)out[n*k+j]=v[n*order[k]+j];
    pool.set(v,out);return out;
  }
  const textures={};
  for(const [name,t] of Object.entries(p.textures))textures[name]=t?.uv?{...t,uv:take(t.uv,2)}:t;
  const positions=take(p.positions,3),bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(let k=0;k<positions.length;k++){
    const axis=k%3,x=positions[k];
    bounds[axis]=Math.min(x,bounds[axis]);bounds[axis+3]=Math.max(x,bounds[axis+3]);
  }
  return {...p,bounds,indices,positions,vertexCount:order.length,uv:take(p.uv,2),textures,
    normals:take(p.normals,3),cabinVertexColor:take(p.cabinVertexColor,4)};
}
function partition(m,panels,images,full){
  const b=cockpit(m);
  if(!b)return;
  const budget={faces:200000,samples:4000000},changes=new Map(),used=new Set(m.parts.map(p=>p.id));
  let active=0;
  for(const p of panels){
    if(!eligible(p)||m.shells?.targets?.has(p.id)||m.doorEdges?.locked?.has(p.id))continue;
    const image=full?.get(p.imageIndex)??images.get(p.imageIndex);
    if(!image?.rgba||!p.uv.every((v,i)=>v===p.textures.base.uv[i]))continue;
    const hits=[];
    for(const group of components(p,b,budget)){
      const g=geometry(p,b,group,image);
      if(!g)continue;
      const evidence=content(p,group,image,g,budget);
      if(evidence)hits.push({group,evidence});
      // Ambiguous or very large sets are better left as authored.
      if(hits.length>8)return;
    }
    if(budget.samples<0||budget.faces<0)return;
    if(!hits.length)continue;
    active+=hits.length;
    if(active>8)return;
    const selected=new Uint8Array(p.indices.length/3),remainder=[];
    for(const hit of hits)for(const j of hit.group)selected[j/3]=1;
    for(let k=0;k<selected.length;k++)if(!selected[k])remainder.push(3*k);
    const list=remainder.length?[subset(p,remainder)]:[];
    for(const {group,evidence} of hits){
      const face=group.length===selected.length?{...p}:subset(p,group);
      if(list.length){
        let suffix=list.length;
        do{face.id=p.id+'~display'+suffix++}while(used.has(face.id));
        used.add(face.id);
      }
      face.inferredDisplay={source:p.id,faces:group.length,...evidence};
      face.sourceId=p.sourceId??p.id;
      face.role='内饰';
      list.push(face);
    }
    // Feed the unsplit geometry to the exterior LOD budget only. Avoid
    // carrying a reference to the full mesh into reports or draw copies.
    if(list.length>1)Object.defineProperty(list[0],'displayDomain',{value:p});
    changes.set(p,list);
  }
  if(!changes.size)return;
  m.parts=m.parts.flatMap(p=>changes.get(p)??[p]);
  const out=panels.flatMap(p=>changes.get(p)??[p]);
  panels.length=0;
  for(const p of out)panels.push(p);
}
module.exports={eligible,cockpit,components,geometry,content,qualifies,partition};
