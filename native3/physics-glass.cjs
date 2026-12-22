'use strict';
const check=require('node:assert/strict');
const axes=[0,1,2],f=Math.fround;
const roles=Object.freeze({
  windscreen:0x8007d7a7,windscreen_r:0x81b33497,
  window_lf:0x6f8226e7,window_rf:0x9cfb55fb,window_lr:0xdaa7474d,window_rr:0x018c61e7
});
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>a.map((x,k)=>x-b[k]);
const add=(a,b,t=1)=>a.map((x,k)=>x+t*b[k]);
const cross=(a,b)=>axes.map(k=>a[(k+1)%3]*b[(k+2)%3]-a[(k+2)%3]*b[(k+1)%3]);
function unit(v){
  const len=Math.hypot(...v);
  check(len>1e-10,'degenerate glass pane');
  return v.map(x=>x/len);
}
function role(name){
  check(Object.hasOwn(roles,name),'unknown glass collision role');
  return {key:roles[name],material:name==='windscreen'?0x84005dcc:0x8400364f};
}
function selection(bones,glassBones=[]){
  check(Array.isArray(glassBones),'invalid glass bone list');
  const ids=new Set(),names=new Set();
  for(const i of glassBones){
    check(Number.isInteger(i)&&i>0&&i<bones.length&&!names.has(bones[i].name),'invalid or duplicate glass bone');
    role(bones[i].name);
    ids.add(i);names.add(bones[i].name);
  }
  return ids;
}
// Use the dominant area-weighted normal. The covariance of triangle normals
// is independent of winding, including two-sided source geometry.
function project(meshes,name){
  const points=[],matrix=axes.map(()=>[0,0,0]);
  let largest=0,seed;
  for(const {positions:v,indices} of meshes){
    const used=new Uint8Array(v.length/3);
    const read=i=>{
      const p=[v[i*3],v[i*3+1],v[i*3+2]];
      if(!used[i]){points.push(p);used[i]=1}
      return p;
    };
    for(let i=0;i<indices.length;i+=3){
      const a=read(indices[i]),b=read(indices[i+1]),c=read(indices[i+2]);
      const n=cross(sub(b,a),sub(c,a)),weight=Math.hypot(...n);
      if(weight<1e-12)continue;
      if(weight>largest){largest=weight;seed=n}
      for(const j of axes)for(const k of axes)matrix[j][k]+=n[j]*n[k]/weight;
    }
  }
  check(seed,'missing glass pane surface');
  let normal=unit(seed);
  for(let i=0;i<8;i++)normal=unit(matrix.map(row=>dot(row,normal)));
  const side=name.startsWith('window_');
  const out=side?[name.startsWith('window_l')?-1:1,0,0]:[0,name==='windscreen'?1:-1,1];
  if(dot(out,normal)<0)normal=normal.map(x=>-x);
  const tang=axes.slice().sort((a,b)=>Math.abs(normal[a])-Math.abs(normal[b]))[0];
  const u=unit(cross(axes.map(i=>+(i===tang)),normal)),v=cross(normal,u);
  const plane=p=>({p,x:dot(p,u),y:dot(p,v)});
  return {normal,plane,points:points.map(plane)};
}
const area=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
function outline(points){
  const sorted=points.slice().sort((a,b)=>a.x-b.x||a.y-b.y);
  function half(list){
    const a=[];
    for(const p of list){
      while(a.length>=2&&area(a[a.length-2],a[a.length-1],p)<=1e-9)a.pop();
      a.push(p);
    }
    a.pop();return a;
  }
  const ring=[...half(sorted),...half(sorted.reverse())];
  check(ring.length>=3,'degenerate glass outline');
  // Keep the largest bends of the actual indexed outline. Start with a
  // bounded sample to keep the reduction linear on dense curved windows.
  let hull=ring;
  if(ring.length>128)hull=Array.from({length:128},(_,i)=>ring[Math.floor(i*ring.length/128)]);
  while(hull.length>3){
    let least=Infinity,id;
    for(let i=0,n=hull.length;i<n;i++){
      const t=area(hull[(i+n-1)%n],hull[i],hull[(i+1)%n]);
      if(t<least){least=t;id=i}
    }
    if(hull.length<=14&&least>.00002)break;
    hull.splice(id,1);
  }
  return hull;
}
// Recover the centre from a source triangle, preserving the crown of
// a curved windscreen instead of flattening it to an axis-aligned box.
function centre(hull,meshes,normal){
  const center=axes.map(k=>hull.reduce((n,t)=>n+t.p[k],0)/hull.length);
  let offset=-Infinity;
  for(const {positions:v,indices} of meshes){
    const at=i=>[v[i*3],v[i*3+1],v[i*3+2]];
    for(let i=0;i<indices.length;i+=3){
      const p=at(indices[i]),u=sub(at(indices[i+1]),p),w=sub(at(indices[i+2]),p);
      const a=cross(normal,w),d=dot(a,u);
      if(Math.abs(d)<1e-12)continue;
      const delta=sub(center,p),b=cross(delta,u),s=dot(delta,a)/d,t=dot(normal,b)/d;
      if(s>=-1e-6&&t>=-1e-6&&s+t<=1.000001)offset=Math.max(offset,dot(w,b)/d);
    }
  }
  return Number.isFinite(offset)?add(center,normal,offset):center;
}
// Retriangulate in the pane's own plane. A single fan across a strongly
// curved windscreen cuts inside its shoulders even when the rim is exact.
function triangulate(samples){
  const n=samples.length;
  const v=samples.concat([{x:-512,y:-256},{x:512,y:-256},{x:0,y:512}]);
  let faces=[[n,n+1,n+2]];
  for(let i=0;i<n;i++){
    const p=v[i],edges=new Map(),keep=[];
    for(const face of faces){
      const [a,b,c]=face.map(j=>v[j]);
      const norm=q=>(q.x-p.x)**2+(q.y-p.y)**2;
      const inside=norm(a)*area(p,b,c)+norm(b)*area(p,c,a)+norm(c)*area(p,a,b);
      if(inside<=0){keep.push(face);continue}
      for(const j of axes){
        const x=face[j],y=face[(j+1)%3];
        if(!edges.delete(y*v.length+x))edges.set(x*v.length+y,[x,y]);
      }
    }
    for(const [x,y] of edges.values())if(area(v[x],v[y],p)>1e-10)keep.push([x,y,i]);
    faces=keep;
  }
  // Discard nearly collinear boundary slivers that would invert when packed.
  return faces.filter(face=>{
    if(face.some(k=>k>=n))return false;
    const [a,b,c]=face.map(k=>v[k]);
    const length=(s,t)=>Math.hypot(s.x-t.x,s.y-t.y);
    return area(a,b,c)>.00015*Math.max(length(a,b),length(b,c),length(c,a));
  });
}
function refine(points,hull,mid,limit){
  const selected=[mid,...hull];
  // Measure residuals both on the projected surface and at the open rim.
  // Only add a point if the existing mesh misses it by more than 6 mm.
  for(;;){
    const faces=triangulate(selected);
    check(faces.length>0,'degenerate glass facets');
    if(selected.length>=limit)return compact();
    let worst=.006**2,next;
    const prepared=faces.map(face=>{
      const v=face.map(i=>selected[i]),[a,b,c]=v;
      const den=area(a,b,c),edges=axes.map(i=>{
        const p=v[i],q=v[(i+1)%3],x=q.x-p.x,y=q.y-p.y;
        return {p,q,x,y,length:x*x+y*y};
      });
      return {a,b,c,den,edges};
    });
    for(const p of points){
      if(selected.some(q=>(q.x-p.x)**2+(q.y-p.y)**2<.0005**2))continue;
      let best=Infinity;
      for(const {a,b,c,den,edges} of prepared){
        const u=area(p,b,c)/den,v=area(p,c,a)/den,w=1-u-v;
        if(u>=-1e-7&&v>=-1e-7&&w>=-1e-7){
          best=0;
          for(const k of axes)best+=(p.p[k]-u*a.p[k]-v*b.p[k]-w*c.p[k])**2;
          break;
        }
        for(const {p:s,q,x,y,length} of edges){
          const t=Math.max(0,Math.min(1,((p.x-s.x)*x+(p.y-s.y)*y)/length));
          let d=0;
          for(const k of axes)d+=(p.p[k]-(1-t)*s.p[k]-t*q.p[k])**2;
          best=Math.min(best,d);
        }
        if(best<=worst)break;
      }
      if(best>worst){worst=best;next=p}
    }
    if(!next)return compact();
    selected.push(next);
    function compact(){
      const surface=[],ids=new Map();
      const tris=faces.map(face=>face.map(i=>{
        if(!ids.has(i)){ids.set(i,surface.length);surface.push(selected[i].p)}
        return ids.get(i);
      }));
      return {surface,tris};
    }
  }
}
function fitPane(owner,slot){
  const outside=owner.meshes.filter(m=>m.paneSide!==1);
  const source=outside.length?outside:owner.meshes;
  const {normal,points,plane}=project(source,owner.name),hull=outline(points);
  const mid=plane(centre(hull,source,normal));
  const {surface,tris}=refine(points,hull,mid,owner.name.startsWith('windscreen')?32:20);
  const count=surface.length;
  const thickness=owner.name==='windscreen'?.006:.005,margin=.00125;
  const offset=outside.some(m=>m.paneSide===0)?0:thickness/2;
  const skins=m=>[offset-m,offset-thickness+m].flatMap(t=>surface.map(p=>add(p,normal,t)));
  const world=skins(0),lo=owner.bounds[0].slice(),hi=owner.bounds[1].slice();
  for(const p of world)for(const k of axes){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k])}
  const pos=axes.map(k=>f((lo[k]+hi[k])/2));
  const ext=axes.map(k=>f(Math.max(pos[k]-lo[k],hi[k]-pos[k])));
  const box=[sub(pos,ext),add(pos,ext)],outer=world.map(p=>sub(p,pos)),inner=skins(margin).map(p=>sub(p,pos));
  const faces=[],mean=[0,0,0],second=[0,0,0];
  let volume=0;
  for(const [i,j,next] of tris){
    faces.push([i,j,next],[count+i,count+next,count+j]);
    const [a,b,c]=[i,j,next].map(k=>add(outer[k],normal,-thickness/2));
    const dv=dot(cross(sub(b,a),sub(c,a)),normal)*thickness/2;
    check(dv>1e-11,'collapsed glass triangle');
    volume+=dv;
    for(const k of axes){
      const sum=a[k]+b[k]+c[k];
      mean[k]+=dv*sum/3;
      second[k]+=dv*(sum*sum+a[k]**2+b[k]**2+c[k]**2+(normal[k]*thickness)**2)/12;
    }
  }
  const centroid=mean.map(x=>x/volume),variance=second.map((x,k)=>x/volume-centroid[k]**2);
  const inertia=axes.map(k=>variance[(k+1)%3]+variance[(k+2)%3]);
  const glass={...role(owner.name),outer,inner,faces,margin};
  return {slot,owner,glass,pos,ext,box,local:sub(pos,owner.position),type:0x4304,
    volume,weight:volume,inertia,centroid,com:add(pos,centroid)};
}
function receipt(bone,name,slot,part,pos,outer,inner,faces){
  const row={bone,name,slot,part,...role(name),pos};
  Object.defineProperties(row,{outer:{value:outer.map(p=>add(p,pos))},inner:{value:inner.map(p=>add(p,pos))},faces:{value:faces}});
  return row;
}
module.exports={role,selection,fitPane,receipt};
