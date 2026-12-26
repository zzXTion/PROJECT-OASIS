'use strict';
// Vehicle space, in metres. The centre damage joint can own a bumper,
// badges and glazing as well as the actual high-mounted stop light.
const {diagnose}=require('./lamp-diagnostics.cjs');
const link='brakelight_m';
const {abs,min,max,hypot}=Math;
const axes=[0,1,2];
const high=/chmsl|(?:3rd|third|center|centre|high(?:mounted)?)(?:rear)?(?:stop|brake)(?:light|lamp)?|(?:stop|brake)(?:light|lamp)(?:center|centre|high)|高位(?:刹车|制动)|中央(?:刹车|制动)灯/;
const brake=/(?:brake|break|stop)(?:light|lamp)|(?:light|lamp)brake|刹车灯|制动灯/;
const reject=/bumper|reflector|retroreflect|marker|indicator|blinker|turnsignal|revers|fog|plate(?:light|lamp)|license|spoiler|wing|badge|emblem|decal|letter|logo|housing|blackhole|chrome|plastic|bracket|bezel|trim|gasket|glass|lens|cover|保险杠|后杠|反光|反射|转向|倒车|雾灯|车标|徽标|尾翼|扰流|灯壳|灯罩|玻璃|镀铬/;
function evidence(p){
  if(p.edit?.hidden||p.pane||p.fixedGlass||p.sourceLens||p.lampLens||p.lampDuplicate||p.nativePaint||
     p.badgeUV||p.mirrorLens||p.coverRole&&p.coverRole!=='core'||p.alphaMode==='BLEND'||p.alphaMode==='MASK'||
     p.alpha===0||p.role&&!['车灯','其他'].includes(p.role))return;
  const label=[p.name,p.material,p.member].join(' ').toLowerCase().replace(/[\s_.-]/g,'');
  if(reject.test(label))return;
  const named=high.test(label),stop=brake.test(label);
  const lit=p.lampEmitter||Number.isInteger(p.lampTexture)||p.coverRole==='core';
  const rgb=/^#[0-9a-f]{6}$/i.test(p.color)?[1,3,5].map(i=>parseInt(p.color.slice(i,i+2),16)):null;
  const red=rgb&&rgb[0]>32&&rgb[0]>1.6*max(rgb[1],rgb[2]);
  if(!named&&!stop&&!(p.role==='车灯'&&lit&&red))return;
  // A source with separate lens, backing, reflector and diode primitives
  // often repeats the same node name. A dark untextured insert is not proof.
  if(!lit&&!red&&!Number.isInteger(p.imageIndex)&&rgb&&max(...rgb)<36)return;
  return {named,stop,score:(named?8:stop?4:0)+(lit?2:0)+(red?1:0),emitting:!!(lit&&red)};
}
function shape(p,bounds,e){
  const {positions:v,indices:t}=p;
  if(!v||!t?.length||t.length%3||t.length>3*5998)return;
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
  for(const j of t)for(const k of axes){
    const x=v[3*j+k];
    if(!Number.isFinite(x)||abs(x)>4||x<bounds[k]-.001||x>bounds[k+3]+.001)return;
    lo[k]=min(lo[k],x);hi[k]=max(hi[k],x);
  }
  const [W,L,H]=axes.map(k=>bounds[k+3]-bounds[k]);
  const [w,d,h]=axes.map(k=>hi[k]-lo[k]),[x,y,z]=axes.map(k=>(lo[k]+hi[k])*.5);
  const tall=h>w,major=max(w,h),minor=min(w,h);
  const minHeight=e.named ? .60 : e.stop ? .66 : .76;
  if(abs(x-(bounds[0]+bounds[3])*.5)>min(.18*w,.021*W)||d>.06*L||
     (y-bounds[1])/L>(e.named ? .29 : .245)||(z-bounds[2])/H<minHeight||
     minor<.001||major<.035*W||major<minor*(e.named?2.5:4))return;
  // Only explicit high-stop semantics can establish a vertical lamp.
  if(tall){
    if(!e.named||h>.23*H||w>.042*W||d>.85*h)return;
  }else if(w>.48*W||h>.09*H||d>max(.24*major,2*minor))return;
  const faces=[],back=[];
  let projected=0,area=0;
  for(let i=0;i<t.length;i+=3){
    const a=t[i],b=t[i+1],c=t[i+2];
    const u=axes.map(k=>v[3*b+k]-v[3*a+k]),r=axes.map(k=>v[3*c+k]-v[3*a+k]);
    const n=[u[1]*r[2]-u[2]*r[1],u[2]*r[0]-u[0]*r[2],u[0]*r[1]-u[1]*r[0]];
    const size=hypot(...n);
    if(size<1e-11||abs(n[1])<.35*size)continue;
    const sign=n[1]<0?1:-1;
    (sign===1?faces:back).push({ids:sign===1?[a,b,c]:[a,c,b],normal:n.map(x=>x*sign/size),size});
  }
  if(!faces.length&&p.doubleSided)faces.push(...back);
  for(const f of faces){area+=f.size*.5;projected-=f.normal[1]*f.size*.5}
  // Exclude hollow trim outlines and two widely separated running lights.
  if(projected<w*h*.26||projected>w*h*1.3||projected<.000055)return;
  if(!faces.some(({ids})=>ids.some(j=>v[j*3]<=x+.12*w)&&ids.some(j=>v[j*3]>=x-.12*w)))return;
  return {p,lo,hi,w,h,x,z,tall,area,projected,faces,...e};
}
// Find a real, rear-visible anchor, even when a wing obscures the midpoint.
// The barycentric weights also let the writer recover the single address at
// a vertex without bridging gaps in a strip or moving the original surface.
function hit(v,a,b,c,x,z){
  a*=3;b*=3;c*=3;
  const u=v[b]-v[a],w=v[b+2]-v[a+2],r=v[c]-v[a],s=v[c+2]-v[a+2],det=u*s-w*r;
  if(abs(det)<1e-13)return;
  const dx=x-v[a],dz=z-v[a+2],j=(dx*s-dz*r)/det,k=(dz*u-dx*w)/det;
  if(j< -1e-7||k< -1e-7||j+k>1.0000001)return;
  return {y:v[a+1]*(1-j-k)+v[b+1]*j+v[c+1]*k,weights:[1-j-k,j,k]};
}
function anchor(row,bodies){
  const {p,faces,x,z,w,h,tall}=row;
  let work=3000000;
  for(let n=0;n<=16;n++){
    const delta=(n%2?-1:1)*Math.ceil(n/2)/20;
    const u=x+(tall?0:w*delta),v=z+(tall?h*delta:0);
    let best;
    for(const face of faces){
      const q=hit(p.positions,...face.ids,u,v);
      if(q&&(!best||q.y<best.y))best={...q,face};
    }
    if(!best)continue;
    let hidden=false;
    for(const body of bodies){
      const {positions,indices:t,bounds:b}=body;
      if(b&&(b[0]>u||b[3]<u||b[2]>v||b[5]<v||b[1]>=best.y-.0006))continue;
      if((work-=t.length/3)<0)return;
      for(let i=0;i<t.length;i+=3){
        if(hit(positions,t[i],t[i+1],t[i+2],u,v)?.y<best.y-.0006){hidden=true;break}
      }
      if(hidden)break;
    }
    if(!hidden)return best;
  }
}
function surface(row,station){
  const {p,faces,area,lo,w,h}=row,uv=p.lampUV??p.uv;
  const positions=[],normals=[],indices=[],lampUV=[];
  const bias=min(.0012,.06*min(w,h),row.lo[1]+4);
  function point(i){
    const x=p.positions[3*i],y=p.positions[3*i+1],z=p.positions[3*i+2];
    return Number.isFinite(uv?.[2*i])&&Number.isFinite(uv[2*i+1])?
      [x,y-bias,z,uv[2*i],uv[2*i+1]]:[x,y-bias,z,(x-lo[0])/w,1-(z-lo[2])/h];
  }
  function emit(n,...tri){
    for(const q of tri){
      indices.push(indices.length);positions.push(q[0],q[1],q[2]);
      normals.push(...n);lampUV.push(q[3],q[4]);
    }
  }
  let centre;
  for(const f of faces){
    const triangle=f.ids.map(point);
    if(f!==station.face){emit(f.normal,...triangle);continue}
    const weights=station.weights.map(v=>v<1e-7?0:v);
    const total=weights.reduce((a,b)=>a+b);
    for(const i of axes)weights[i]/=total;
    centre=triangle[0].map((_,k)=>triangle.reduce((sum,v,j)=>sum+v[k]*weights[j],0));
    for(const i of axes)if(weights[i]>0)
      emit(f.normal,centre,triangle[(i+1)%3],triangle[(i+2)%3]);
  }
  if(!lampUV.some(v=>abs(v)>.0001))for(let i=0;i<indices.length;i++){
    lampUV[i*2]=(positions[i*3]-lo[0])/w;lampUV[i*2+1]=1-(positions[i*3+2]-lo[2])/h;
  }
  const reference=[{targetMm2:Math.round(row.projected*1e6),positions:Float32Array.from(faces.flatMap(f=>f.ids.flatMap(i=>point(i).slice(0,3))))}];
  return {reference,points:[centre.slice(0,3).map(Math.fround)],positions:Float32Array.from(positions),
    normals:Float32Array.from(normals),indices:Uint32Array.from(indices),stations:Array(indices.length).fill(0),
    lampUV:Float32Array.from(lampUV),faces:indices.length/3,areaMm2:Math.round(area*1e6)};
}
function detect({parts,bounds,children}={}){
  if(!parts?.length||!bounds||!axes.every(k=>Number.isFinite(bounds[k+3]-bounds[k])&&bounds[k+3]>bounds[k]))return;
  const parent=children?.find(c=>c.name===link&&(!c.role||c.role==='lamp'));
  if(children&&!parent)return;
  const members=parent?.ids&&new Set(parent.ids),rows=[];
  for(const p of parts){
    if(!p.id||p.link!==link||members&&!members.has(p.id))continue;
    const e=evidence(p),row=e&&shape(p,bounds,e);
    if(row)rows.push(row);
    if(rows.length>8)return;
  }
  let found;
  for(const row of rows.sort((a,b)=>b.score-a.score)){
    if(found&&found.score>row.score)break;
    const {p,lo,hi,faces,projected}=row;
    const bodies=parts.filter(q=>{
      const b=q.bounds;
      return q!==p&&q.positions?.length&&q.indices?.length&&!q.edit?.hidden&&!q.sourceLens&&!q.lampDuplicate&&
        !q.pane&&!q.lampLens&&!q.lampEmitter&&!q.lampCore&&!q.mirrorLens&&q.role!=='玻璃'&&q.coverRole!=='cover'&&q.coverRole!=='core'&&
        q.alphaMode!=='BLEND'&&q.alphaMode!=='MASK'&&(!b||b[3]>=lo[0]&&b[0]<=hi[0]&&b[5]>=lo[2]&&b[2]<=hi[2]&&b[1]<=hi[1]);
    });
    const check=diagnose([{name:link,sourceId:p.id,positions:p.positions,indices:faces.flatMap(f=>f.ids)}],[],bodies)[link];
    if(!check||check.limited||!Number.isFinite(check.obstruction)||check.samples<32||check.areaMm2<projected*1e6*.8||
       check.obstruction>(row.named&&row.emitting?45:12))continue;
    const station=anchor(row,bodies);
    if(!station)continue;
    if(found)return; // Two equally credible independent parts are ambiguous.
    found={row,station,score:row.score,obstruction:check.obstruction};
  }
  if(found)return {id:found.row.p.id,link,obstruction:found.obstruction,fill:surface(found.row,found.station)};
}
module.exports={detect};
