'use strict';
// Work in vehicle metres. Clip the selected optical island in the XZ view;
// each new vertex remains on its original triangle, with a small Y offset.
const {abs,min,max,hypot}=Math;
const epsilon=1e-11,offset=.001;
const area2=(a,b,c)=>(b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]);
const mix=(a,b,t)=>a.map((v,k)=>v+t*(b[k]-v));
function face(p,i){
  const v=p.positions,t=p.indices;
  return [0,1,2].map(k=>{const j=3*t[i+k];return [v[j],v[j+1],v[j+2]]});
}
function normal([a,b,c]){
  const [x,y,z]=b.map((v,k)=>v-a[k]),[u,v,w]=c.map((v,k)=>v-a[k]);
  const n=[y*w-z*v,z*u-x*w,x*v-y*u],size=hypot(...n);
  return n.map(x=>x/size);
}
function extent(v){
  const x=v.map(q=>q[0]),z=v.map(q=>q[2]);
  return [min(...x),min(...z),max(...x),max(...z)];
}
const overlap=(a,b)=>a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];
function masks(records,site,glass,cover){
  const {b,d}=site,region=[b[0],b[2],b[3],b[5]],out=[];
  const near=d*b[d>0?1:4];
  let work=450000;
  for(const {p,b:box} of records){
    if(!cover&&(glass(p)||p.alpha===0||d*box[d>0?4:1]<near))continue;
    if(!overlap(region,[box[0],box[2],box[3],box[5]]))continue;
    if((work-=p.indices.length)<0)return;
    const v=p.positions,t=p.indices;
    for(let i=0;i<t.length;i+=3){
      const a=t[i]*3,m=t[i+1]*3,c=t[i+2]*3;
      if(max(v[a],v[m],v[c])<=b[0]||min(v[a],v[m],v[c])>=b[3]||
        max(v[a+2],v[m+2],v[c+2])<=b[2]||min(v[a+2],v[m+2],v[c+2])>=b[5]||
        max(d*v[a+1],d*v[m+1],d*v[c+1])<near)continue;
      const q=face(p,i),det=area2(...q);
      if(abs(det)<epsilon)continue;
      const sign=Math.sign(det),n=normal(q),base=q[0];
      // Leave 0.05 mm at an opaque mask, including along the bulb holder.
      // A vertex exactly on the silhouette can round back behind it on GPU.
      const planes=q.map((u,j)=>{
        const v=q[(j+1)%3],pad=cover||p===site.p?0:.00005*hypot(u[0]-v[0],u[2]-v[2]);
        return r=>sign*area2(u,v,r)+pad;
      });
      // A projected overlap is only an obstruction where it is actually
      // in front. The reflector itself may share the housing material.
      planes.unshift(r=>d*(base[1]-r[1]+(n[0]*(base[0]-r[0])+n[2]*(base[2]-r[2]))/n[1])-.00015);
      out.push({box:extent(q),planes});
      if(out.length>6000)return;
    }
  }
  return out;
}
// Intersect one convex polygon with a projected triangle and its depth
// half-space. Keep disjoint exterior fragments so overlapping masks never
// double-count a hole. An empty intersection leaves the original untouched.
function split(poly,planes){
  const outside=[];
  let inside=poly;
  for(const f of planes){
    const distances=inside.map(f);
    if(!distances.some(x=>x>epsilon))return;
    if(distances.every(x=>x>=-epsilon))continue;
    const yes=[],no=[];
    for(let j=0;j<inside.length;j++){
      const k=(j+1)%inside.length,a=distances[j],b=distances[k];
      if(a>=-epsilon)yes.push(inside[j]);
      if(a<=epsilon)no.push(inside[j]);
      if(a>epsilon&&b< -epsilon||a< -epsilon&&b>epsilon){
        const q=mix(inside[j],inside[k],a/(a-b));
        yes.push(q);no.push(q);
      }
    }
    if(no.length>=3)outside.push(no);
    if(yes.length<3)return;
    inside=yes;
  }
  return {inside,outside};
}
function clip(poly,list,keep,budget){
  let remaining=[poly];
  const matched=[],box=extent(poly);
  for(const mask of list){
    if(!remaining.length)break;
    if(--budget.left<0)return;
    if(!overlap(box,mask.box))continue;
    const rest=[];
    for(const q of remaining){
      if(--budget.left<0)return;
      const cut=split(q,mask.planes);
      if(!cut)rest.push(q);
      else{
        rest.push(...cut.outside);
        if(keep)matched.push(cut.inside);
      }
    }
    if(rest.length>256||matched.length>512)return;
    remaining=rest;
  }
  // Avoid tessellating a fully covered reflector by every glass triangle.
  return keep?(remaining.length?matched:[poly]):remaining;
}
function geometry(site,records,glass,red,budget){
  const {piece,d,lensPiece}=site,blocks=masks(records,site,glass,false);
  const covers=lensPiece&&masks([{p:lensPiece,b:site.lensBounds}],site,glass,true);
  if(!blocks||lensPiece&&!covers)return;
  const triangles=[];
  let target=0;
  for(let i=0;i<piece.indices.length;i+=3){
    const tri=face(piece,i),projected=-d*area2(...tri);
    if(projected<=epsilon||d<0&&!red(site,i))continue;
    target+=projected*.5;
    const parts=clip(tri,blocks,false,budget);
    if(!parts)return;
    for(const poly of parts){
      const lit=covers?clip(poly,covers,true,budget):[poly];
      if(!lit)return;
      for(const q of lit)for(let j=2;j<q.length;j++){
        const t=[q[0],q[j-1],q[j]];
        if(-d*area2(...t)>2e-8)triangles.push(t);
      }
    }
    if(triangles.length>4000)return;
  }
  return {triangles,target};
}
// Use the actual optical centre when exposed, even for a very coarse lens
// consisting of two triangles. If a holder masks it, keep the nearest
// visible boundary vertex. Never bridge a dark hole to reach the centre.
function center(triangles,s){
  const p=[s.x,0,s.z];
  for(const [i,t] of triangles.entries()){
    const [a,b,c]=t,det=area2(a,b,c);
    const w=[area2(p,b,c)/det,area2(p,c,a)/det,area2(p,a,b)/det];
    if(w.some(x=>x<0))continue;
    if(max(...w)>.999999)return;
    p[1]=w.reduce((n,v,k)=>n+v*t[k][1],0);
    const fan=t.map((q,k)=>[p,q,t[(k+1)%3]]).filter(f=>abs(area2(...f))>epsilon);
    triangles.splice(i,1,...fan);
    return;
  }
}
function fit(sites,records,glass,red,limit=500){
  if(!Number.isInteger(limit)||limit<1||limit>2000)return;
  const positions=[],indices=[],normals=[],stations=[],lampUV=[],points=[];
  let target=0,projected=0,area=0;
  const budget={left:3500000};
  const groups=[],reference=[];
  for(const s of sites){
    const g=geometry(s,records,glass,red,budget);
    if(!g||!g.triangles.length)return;
    target+=g.target;
    // Preserve the visible source aperture per physical cell, before the
    // face quota or centre fan changes its triangulation. Its unmasked
    // projected area is separate so a holder never counts as missing light.
    const source=new Float32Array(g.triangles.length*9);
    let i=0;
    for(const t of g.triangles)for(const [x,y,z] of t){
      source[i++]=x;source[i++]=y+s.d*offset;source[i++]=z;
    }
    reference.push({targetMm2:Math.round(g.target*1e6),positions:source});
    groups.push(g.triangles);
  }
  // Overlapping blockers produce sub-pixel slivers. Trim them only if the
  // quota is exceeded and less than one percent of each aperture is lost.
  const total=groups.reduce((a,b)=>a+b.length,0),capacity=limit-2*groups.length;
  for(const [station,s] of sites.entries()){
    const triangles=groups[station];
    if(total>capacity){
      const size=t=>abs(area2(...t)),quota=Math.floor(capacity*triangles.length/total);
      triangles.sort((a,b)=>size(b)-size(a));
      const sum=rows=>rows.reduce((a,t)=>a+size(t),0);
      if(!quota||sum(triangles.slice(quota))>.01*sum(triangles))return;
      triangles.length=quota;
    }
    center(triangles,s);
    let closest=Infinity,anchor;
    for(const t of triangles){
      const n=normal(t),size=abs(area2(...t))*.5;
      projected+=size;area+=size/abs(n[1]);
      for(const [x,y,z] of t){
        const q=[x,y+s.d*offset,z];
        const dist=hypot(s.x-x,s.z-z);
        if(dist<closest){closest=dist;anchor=q}
        indices.push(indices.length);positions.push(...q);normals.push(...n);
        stations.push(station);lampUV.push(.5+x/9,.5-z/9);
      }
    }
    points.push(anchor.map(Math.fround));
  }
  const faces=indices.length/3;
  if(!faces||faces>limit||projected<4e-6||!Number.isFinite(area))return;
  const result={positions:Float32Array.from(positions),normals:Float32Array.from(normals),
    indices:Uint32Array.from(indices),lampUV:Float32Array.from(lampUV),stations,points,
    faces,areaMm2:Math.round(area*1e6),projectedMm2:Math.round(projected*1e6),targetMm2:Math.round(target*1e6)};
  return Object.defineProperty(result,'reference',{value:reference});
}
module.exports={fit};
