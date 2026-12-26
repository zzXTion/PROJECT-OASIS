'use strict';
// Work on the fitted emitter, in its own plane. Neither the sampling pins
// nor the GLB's triangle density determine the weight of a patch of light.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>a.map((x,k)=>x-b[k]);
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const unit=v=>{const d=Math.hypot(...v);return d>1e-12?v.map(x=>x/d):null};
const grid=192;
function project({positions:p,indices:t},front){
  if(!p||!t||t.length<6||t.length%3||p.length%3||t.length>60000||p.length>180000)return;
  const points=[],faces=[],tensor=[0,0,0].map(()=>[0,0,0]);
  for(let i=0;i<p.length;i+=3)points.push([p[i],p[i+1],p[i+2]]);
  // Principal normal of triangle areas, independent of winding and seams.
  for(let i=0;i<t.length;i+=3){
    const a=points[t[i]],b=points[t[i+1]],c=points[t[i+2]];
    if(!a||!b||!c)return;
    const n=cross(sub(b,a),sub(c,a)),u=unit(n);
    if(!u)continue;
    for(let j=0;j<3;j++)for(let k=0;k<3;k++)tensor[j][k]+=n[j]*u[k];
    faces.push([t[i],t[i+1],t[i+2]]);
  }
  if(!faces.length)return;
  let n=unit(tensor.reduce((a,b)=>dot(a,a)>dot(b,b)?a:b));
  for(let i=0;i<6&&n;i++)n=unit(tensor.map(row=>dot(row,n)));
  if(!n)return;
  if(front)n=[0,1,0];
  const s=unit(cross(n,Math.abs(n[2])<.8?[0,0,1]:[0,1,0])),v=cross(n,s);
  const uv=points.map(p=>[dot(s,p),dot(v,p),dot(n,p)]);
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const f of faces)for(const i of f){
    const [x,y]=uv[i];x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
  }
  const pitch=Math.max(x1-x0,y1-y0)/grid;
  if(!(pitch>1e-8)||Math.min(x1-x0,y1-y0)<pitch*3)return;
  for(const q of uv){q[0]=(q[0]-x0)/pitch;q[1]=(q[1]-y0)/pitch;q[2]/=pitch;}
  const cells=new Float64Array(grid*grid).fill(NaN),triangles=[];
  let work=0;
  for(const [a,b,c] of faces){
    const [x,y,z]=uv[a],[u,w,h]=sub(uv[b],uv[a]),[r,m,k]=sub(uv[c],uv[a]),det=u*m-w*r;
    if(Math.abs(det)<1e-9)continue;
    function depth(i,j){
      const alpha=((i-x)*m-(j-y)*r)/det,beta=((j-y)*u-(i-x)*w)/det;
      if(alpha>=-1e-7&&beta>=-1e-7&&alpha+beta<=1.0000001)return z+alpha*h+beta*k;
    }
    triangles.push(depth);
    const left=Math.max(0,Math.floor(Math.min(x,x+u,x+r))),right=Math.min(grid-1,Math.floor(Math.max(x,x+u,x+r)));
    const top=Math.max(0,Math.floor(Math.min(y,y+w,y+m))),bottom=Math.min(grid-1,Math.floor(Math.max(y,y+w,y+m)));
    if((work+=(right-left+1)*(bottom-top+1))>2500000)return;
    for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
      const z=depth(i+.5,j+.5);
      if(z===undefined)continue;
      const q=j*grid+i;
      if(Math.abs(z-cells[q])>grid*.04)return; // two distinct depth layers
      cells[q]=z;
    }
  }
  const cloud=[];
  for(let i=0;i<cells.length;i++)if(Number.isFinite(cells[i]))cloud.push([i%grid+.5,Math.floor(i/grid)+.5,cells[i]]);
  function lift(x,y){
    let value;
    for(const read of triangles){
      const z=read(x,y);
      if(z===undefined)continue;
      if(value!==undefined&&Math.abs(z-value)>2)return;
      value=z;
    }
    if(value===undefined)return;
    return {z:value,point:n.map((e,k)=>e*value*pitch+s[k]*(x*pitch+x0)+v[k]*(y*pitch+y0))};
  }
  return {cloud,lift,pitch};
}
const along=(a,p)=>(p[0]-a.x)*a.u+(p[1]-a.y)*a.v;
const across=(a,p)=>(p[1]-a.y)*a.u-(p[0]-a.x)*a.v;
function line(cloud){
  let x=0,y=0,xx=0,xy=0,yy=0;
  for(const [a,b] of cloud){x+=a;y+=b;xx+=a*a;xy+=a*b;yy+=b*b;}
  x/=cloud.length;y/=cloud.length;
  const theta=.5*Math.atan2(2*(xy-cloud.length*x*y),xx-yy-cloud.length*(x*x-y*y));
  return {x,y,u:Math.cos(theta),v:Math.sin(theta)};
}
function diameter(cloud){
  let best=0,ends;
  for(let k=0;k<48;k++){
    const angle=k*Math.PI/48,u=Math.cos(angle),v=Math.sin(angle);
    let lo=Infinity,hi=-Infinity,a,b;
    for(const p of cloud){
      const d=p[0]*u+p[1]*v;
      if(d<lo){lo=d;a=p;}
      if(d>hi){hi=d;b=p;}
    }
    if(hi-lo>best){best=hi-lo;ends=[a,b];}
  }
  return {axis:line(ends),span:best};
}
// Intersect two elongated axes only if both have an actual arm on each
// side. A T, a bend, a centre void or a string of bulbs must not qualify.
function solve(view,front){
  if(!view)return;
  const {cloud,lift}=view;
  if(cloud.length<240||cloud.length>grid*grid*.47)return;
  const {axis,span}=diameter(cloud);
  const width=cloud.length/span;
  if(width>span*.30)return;
  let a=axis;
  for(const scale of [1,.65,.52]){
    const band=cloud.filter(p=>Math.abs(across(a,p))<Math.max(2.5,width*scale));
    if(band.length<cloud.length*.30)return;
    a=line(band);
  }
  const far=cloud.filter(p=>Math.abs(across(a,p))>Math.max(3,width*.60));
  if(far.length<cloud.length*.065)return;
  let b=line(far);
  for(let pass=0;pass<3;pass++){
    const first=[],second=[];
    for(const p of cloud){
      const i=Math.abs(across(a,p)),j=Math.abs(across(b,p));
      if(i<j&&j>width*.42)first.push(p);
      if(j<i&&i>width*.42)second.push(p);
    }
    if(first.length<cloud.length*.20||second.length<cloud.length*.065)return;
    a=line(first);b=line(second);
  }
  const sin=a.u*b.v-a.v*b.u;
  if(Math.abs(sin)<.44)return;
  const distance=across(b,[a.x,a.y])/sin;
  const x=a.x+distance*a.u,y=a.y+distance*a.v;
  const at=lift(x,y);
  if(!at)return;
  const centre=[x,y,at.z],arms=[[],[],[],[]];
  for(const p of cloud){
    const i=Math.abs(across(a,p)),j=Math.abs(across(b,p)),index=i<j?0:2;
    const axis=index?b:a;
    const length=along(axis,p)-along(axis,centre);
    if(Math.abs(length)<Math.max(width*.53,3))continue;
    arms[index+(length<0?1:0)].push([Math.abs(length),across(axis,p),p[2]-at.z]);
  }
  for(const arm of arms){
    if(arm.length<cloud.length*.025)return;
    let end=0,error=0,lz=0,ll=0;
    for(const [l,d,z] of arm){end=Math.max(end,l);error+=d*d;lz+=l*z;ll+=l*l;}
    const thickness=Math.sqrt(12*error/arm.length);
    if(end<span*.115||thickness>end*.53||thickness>width*1.3)return;
    const bins=new Uint32Array(6);
    let depthError=0;
    for(const [l,,z] of arm){
      bins[Math.min(5,Math.floor(l/end*6))]++;depthError+=(z-l*lz/ll)**2;
    }
    if(bins.slice(2,5).some(n=>n<arm.length*.04)||(!front&&Math.sqrt(depthError/arm.length)>span*.021))return;
  }
  if(!front)return {point:at.point,span:span*view.pitch};
  // A curved lens can have a different apparent centre in the direction
  // of travel. Refit near the hub, excluding overlapping edge pixels.
  function local(u,v){
    const region=cloud.filter(p=>Math.abs(along(u,p)-along(u,centre))<=span*.20&&
      Math.abs(across(u,p))<width*.65&&Math.abs(across(v,p))>width*.65);
    if(region.length<20||![-1,1].every(sign=>region.some(p=>sign*(along(u,p)-along(u,centre))>.10*span)))return u;
    return line(region);
  }
  const r=local(a,b),s=local(b,a),det=r.u*s.v-r.v*s.u;
  if(Math.abs(det)<.44)return;
  const d=across(s,[r.x,r.y])/det;
  return lift(r.x+d*r.u,r.y+d*r.v)?.point;
}
function junction(fill,view=project(fill,false)){
  const spatial=solve(view,false);
  if(!spatial)return;
  const front=solve(project(fill,true),true);
  return front&&Math.hypot(...sub(front,spatial.point))<spatial.span*.025?front:spatial.point;
}

// One non-branching surface may curve, narrow or have a hole. Start at
// its area centre and prefer sites with enough material around the emitter.
// Do not make up a bridge between unrelated optical modules.
function surfaceSite({cloud,lift,pitch}){
  if(cloud.length<64)return;
  const stride=grid+2,field=new Uint16Array(stride*stride);
  const index=([x,y])=>(Math.floor(y)+1)*stride+Math.floor(x)+1;
  let cx=0,cy=0;
  for(const p of cloud){field[index(p)]=65535;cx+=p[0];cy+=p[1];}
  cx/=cloud.length;cy/=cloud.length;
  const queue=[index(cloud[0])];
  field[queue[0]]=1;
  const around=[-1,1,-stride,stride,-stride-1,-stride+1,stride-1,stride+1];
  for(let j=0;j<queue.length;j++)for(const step of around){
    const i=queue[j]+step;
    if(field[i]===65535){field[i]=1;queue.push(i);}
  }
  if(queue.length!==cloud.length)return;
  for(const i of queue)field[i]=65535;
  // Two-pass chamfer distance, with a zero rim outside the lamp.
  for(const sign of [1,-1]){
    for(let j=0;j<cloud.length;j++){
      const i=index(cloud[sign>0?j:cloud.length-1-j]),prev=i-sign*stride;
      field[i]=Math.min(field[i],field[i-sign]+3,field[prev]+3,field[prev-1]+4,field[prev+1]+4);
    }
  }
  let best,score=-Infinity;
  const target=Math.max(1.5,.008/pitch);
  for(const p of cloud){
    const room=field[index(p)]/3-.5;
    if(room<1.5)continue;
    const value=3*Math.min(target,room)-Math.hypot(p[0]-cx,p[1]-cy);
    if(value>score){best=p;score=value;}
  }
  if(!best)return;
  const near=Math.hypot(best[0]-cx,best[1]-cy)<1;
  return (near&&lift(cx,cy)||lift(best[0],best[1]))?.point;
}
function locate(fill){
  const view=project(fill,false);
  if(!view)return;
  const hit=junction(fill,view);
  if(hit)return {site:hit,placement:'junction'};
  const site=surfaceSite(view);
  if(site)return {site,placement:'surface'};
}
module.exports={junction,locate};
