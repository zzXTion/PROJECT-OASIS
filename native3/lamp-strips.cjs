'use strict';
// The editor manipulates anchors. The component catalogue needs a separate
// station at every lit position, even when all LEDs share one control.
// Work on the original emitter before any LOD reduction, in vehicle metres.
const assert=require('node:assert/strict');
const primary=/^(headlight|taillight)_[lr]$/;
const secondary=/^(?:headlight_hi_[lr]|indicator_[lr][fr]|drlight_[lr]f)$/;
const isTurn=name=>/^indicator_[lr][fr]$/.test(name);
const continuousName=name=>secondary.test(name)||/^(headlight|taillight|brakelight)_[lr]$/.test(name);
function suitable(name,p){
  const label=(p.name+' '+p.material+' '+(p.member||'')).replace(/[ _-]+/g,'');
  // Dedicated secondary emitters get their own fill. Do not flood a
  // shared running light when only reverse or the turn signal is active.
  const role=/revers(e|ing)|backup|倒车/i.test(label)?'reversinglight':
    /brake|stoplight|刹车|制动灯/i.test(label)?'brakelight':
    /indicator|turnsignal|blinker|转向灯/i.test(label)?'indicator':
    /highbeam|headlighthi|远光/i.test(label)?'headlight_hi':null;
  return role?name.startsWith(role+'_'):primary.test(name)&&!/foglamp|foglight|雾灯/i.test(label);
}
const dist2=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
const mix=(a,b,t)=>a.map((x,k)=>x+(b[k]-x)*t);
const det=(a,b,c)=>(b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]);
const limit=4096;
// Clip in vehicle space, interpolating depth and UVs along each original
// edge. A function sharing an LED gets a local section, never a copy of
// the whole running light or a quad spanning the gaps in a split lens.
function localPatch(faces,anchors,others,radius=.06){
  if(anchors.length>8)return [];
  const clip=(vertices,distance)=>{
    const out=[];
    for(let i=0;i<vertices.length;i++){
      const a=vertices[i],b=vertices[(i+1)%vertices.length],da=distance(a),db=distance(b);
      if(da<=0)out.push(a);
      if(da*db<0)out.push(mix(a,b,da/(da-db)));
    }
    return out;
  };
  const out=[],pins=[...new Map(anchors.map(q=>[q.join('/'),q])).values()];
  for(const a of pins){
    const near=others.concat(pins).filter(b=>dist2(a,b)>.000001&&dist2(a,b)<.24**2);
    for(const t of faces){
      let poly=t;
      for(let i=0;i<3&&poly.length;i++){
        poly=clip(poly,q=>q[i]-a[i]-radius);
        poly=clip(poly,q=>a[i]-q[i]-radius);
      }
      for(const b of near){
        if(!poly.length)break;
        poly=clip(poly,q=>dist2(q,a)-dist2(q,b));
      }
      for(let j=2;j<poly.length;j++)out.push([poly[0],poly[j-1],poly[j]]);
      if(out.length>limit)return [];
    }
  }
  return out;
}
// A connected return at the end of a strip often reaches beyond a 60 mm
// box. Use the whole island when there are no competing pins on it.
// Match coincident vertices across UV seams, not just GLB IDs.
function turnIsland(faces,anchors,others){
  const roots=faces.map((_,i)=>i),seen=new Map(),root=i=>{
    while(roots[i]!==i)i=roots[i]=roots[roots[i]];
    return i;
  };
  for(const [i,t] of faces.entries())for(const p of t){
    const key=p.slice(0,3).map(x=>Math.round(x*1e5)).join('/');
    if(seen.has(key))roots[root(i)]=root(seen.get(key));
    else seen.set(key,i);
  }
  const selected=new Set();
  function locate(q){
    let best=.008**2,index=-1;
    for(const [i,t] of faces.entries())for(const p of t){
      const d=dist2(p,q);
      if(d<best){best=d;index=i}
    }
    return index<0?-1:root(index);
  }
  for(const p of anchors){
    const found=locate(p);
    if(found<0)return;
    selected.add(found);
  }
  const island=faces.filter((_,i)=>selected.has(root(i)));
  return {island,competing:others.filter(p=>selected.has(locate(p)))};
}
// Deep lamp housings can contain much more horizontal area than lens.
// A transverse sweep through their top and bottom samples the wrong edge.
// Prefer the visible end wall of a deep return, preserving sloped panels
// when there is no distinct outward wall (including mirrored GLBs).
function endWall(faces,dir){
  let total=0,flat=0,forward=0,back=0;
  const outer=[],reverse=[];
  for(const t of faces){
    const [a,b,c]=t,u=b[0]-a[0],v=b[1]-a[1],w=b[2]-a[2],x=c[0]-a[0],y=c[1]-a[1],z=c[2]-a[2];
    const nx=v*z-w*y,ny=(w*x-u*z)*dir,nz=u*y-v*x,size=Math.hypot(nx,ny,nz);
    total+=size;
    if(Math.abs(nz)>.70*size)flat+=size;
    if(Math.abs(nz)>.45*size)continue;
    if(ny>.65*size){outer.push(t);forward+=size}
    if(ny<-.65*size){reverse.push(t);back+=size}
  }
  if(flat<total*.55||Math.max(forward,back)<Math.max(.00016,total*.045))return;
  return forward>=back?outer:reverse;
}
function adaptiveTurn(faces,anchors,others,dir,side){
  const result=turnIsland(faces,anchors,others);
  if(!result)return;
  const {island,competing}=result;
  if(!competing.length&&island.length<faces.length)return endWall(island,dir)??island;
  // On a shared arm use the outboard third, never the entire brake strip.
  // Only expand across a long lateral run with a pin on the outer half.
  // A vertical or short wrap still uses the local split and side control.
  if(anchors.length!==1)return;
  const raw=endWall(island,dir)??island;
  let lo=Infinity,hi=-Infinity;
  for(const t of raw)for(const q of t){lo=Math.min(lo,side*q[0]);hi=Math.max(hi,side*q[0])}
  const width=hi-lo,at=anchors[0][0]*side;
  if(width<.145||at<lo+.5*width||at>hi+.008)return;
  const cut=Math.max(lo+.5*width,Math.min(at-.012,hi-.34*width)),out=[];
  for(const t of raw){
    const polygon=[];
    for(let i=0;i<3;i++){
      const a=t[i],b=t[(i+1)%3],u=side*a[0]-cut,v=side*b[0]-cut;
      if(u>=0)polygon.push(a);
      if(u*v<0)polygon.push(mix(a,b,u/(u-v)));
    }
    for(let j=2;j<polygon.length;j++)out.push([polygon[0],polygon[j-1],polygon[j]]);
    if(out.length>limit)return;
  }
  return out.length?out:undefined;
}
function surface(lamps,parts,name,anchors,coverage){
  if(!lamps.parents[name]||!anchors?.length||anchors.length>32)return;
  const p=parts.find(p=>p.id===lamps.surfaces[name]);
  if(!p?.lampCore||p.sourceLens||p.pane||p.lampDuplicate||p.indices.length>3*limit)return;
  const side=/_l[fr]?$/.test(name)?-1:1,dir=/^(headlight|drlight|indicator_[lr]f)/.test(name)?1:-1;
  const main=(dir>0?'headlight_':'taillight_')+(side<0?'l':'r');
  const shared=secondary.test(name)&&lamps.surfaces[main]===p.id&&!suitable(name,p);
  if(!suitable(name,p)&&!(secondary.test(name)&&suitable(main,p)))return;
  const faces=[],lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  const src=p.lampUV??p.uv;
  let raw=[],projected=0;
  for(let i=0;i<p.indices.length;i+=3){
    const tri=[0,1,2].map(k=>{
      const j=p.indices[i+k],v=p.positions,u=src?.[2*j],w=src?.[2*j+1];
      return [v[3*j],v[3*j+1],v[3*j+2],Number.isFinite(u)?u:.5,Number.isFinite(w)?w:.5];
    });
    if(tri.some(q=>q[0]*side<-.0001||q[1]*dir<=0||Math.abs(q[1])>3.995))continue;
    raw.push(tri);
  }
  if(shared||coverage==='local'){
    const others=Object.entries(lamps.surfaces).filter(([k,id])=>k!==name&&id===p.id)
      .flatMap(([k])=>lamps.points?.[k]??[]).slice(0,32);
    if(coverage==='full')raw=endWall(raw,dir)??raw;
    else raw=(coverage==='auto'&&adaptiveTurn(raw,anchors,others,dir,side))||localPatch(raw,anchors,others);
  }
  // A wraparound lens can have no usable area in a front projection.
  // Sample it in an outward-facing frame, then restore the actual vertices
  // and normals. This does not rotate the headlamp's road projection.
  let xArea=0,yArea=0;
  for(const [a,b,c] of raw){
    xArea+=Math.abs((b[1]-a[1])*(c[2]-a[2])-(b[2]-a[2])*(c[1]-a[1]));
    yArea+=Math.abs(det(a,b,c));
  }
  const angle=xArea>(secondary.test(name)?.65:2.5)*yArea?dir*side*Math.atan2(xArea,yArea):0;
  const cos=Math.cos(angle),sin=Math.sin(angle);
  const rotate=([x,y,...rest])=>[cos*x-sin*y,sin*x+cos*y,...rest];
  const restore=(v,i=0)=>{
    const a=v[i],b=v[i+1];v[i]=a*cos+b*sin;v[i+1]=b*cos-a*sin;
  };
  for(const face of raw){
    const tri=angle?face.map(rotate):face;
    const d=det(...tri);
    if(Math.abs(d)<1e-10)continue;
    if(d*dir>0)[tri[1],tri[2]]=[tri[2],tri[1]];
    for(const v of tri)for(let k=0;k<3;k++){
      lo[k]=Math.min(lo[k],v[k]);hi[k]=Math.max(hi[k],v[k]);
    }
    projected+=Math.abs(d)/2;
    faces.push(tri);
  }
  const span=hi.map((x,i)=>x-lo[i]),axis=span[0]>=span[2]?0:2;
  // Multiple depth layers may cover the same small lens. Its apparent
  // width cannot exceed the transverse extent of its projected bounds.
  if(!faces.length||span[axis]<(secondary.test(name)?.015:.06)||span[axis]>1.6||span[1]>.85||
    projected<.00004||projected>.07||Math.min(span[2-axis],projected/span[axis])>.11)return;
  return {faces,lo,hi,axis,dir,projected,shared,rotate,restore,angle,view:[dir*sin,dir*cos,0]};
}
function followsEmitter(anchors,points,faces){
  return anchors.every(a=>points.some(p=>dist2(a,p)<.035**2)||
    faces.some(tri=>tri.some(q=>dist2(a,q)<.008**2)));
}
// Intersect the actual triangles with equally spaced planes. Each connected
// interval gets its own centre. In a thick lens choose the outermost surface,
// never the back wall, and never bridge empty space between separate arms.
function sample(mesh,anchors,pitch=mesh.dir<0?.0055:.008){
  const {faces,lo,hi,axis,dir}=mesh,points=[],cuts=new Map();
  let work=0;
  function sweep(k,second){
    const cross=2-k,count=Math.ceil((hi[k]-lo[k])/pitch);
    if(!count)return true;
    const rows=Array.from({length:count},()=>[]),step=(hi[k]-lo[k])/count;
    for(const tri of faces){
      const x=tri.map(q=>q[k]);
      const start=Math.max(0,Math.floor((Math.min(...x)-lo[k])/step));
      const end=Math.min(count-1,Math.floor((Math.max(...x)-lo[k])/step));
      if((work+=end-start+1)>120000)return false;
      for(let i=start;i<=end;i++){
        const plane=lo[k]+(i+.50001)*step,edges=[];
        for(let j=0;j<3;j++){
          const a=tri[j],b=tri[(j+1)%3];
          if((a[k]<plane)===(b[k]<plane))continue;
          edges.push(mix(a,b,(plane-a[k])/(b[k]-a[k])));
        }
        if(edges.length!==2)continue;
        if(edges[0][cross]>edges[1][cross])edges.reverse();
        const [a,b]=edges;
        if(b[cross]-a[cross]>1e-8)rows[i].push({tri,a,b});
      }
    }
    for(const row of rows){
      row.sort((a,b)=>a.a[cross]-b.a[cross]);
      for(let i=0;i<row.length;){
        const left=row[i].a[cross];
        let right=row[i].b[cross],end=i+1;
        while(end<row.length&&row[end].a[cross]<=right+1e-6)right=Math.max(right,row[end++].b[cross]);
        // A broad section may be a nearly vertical stretch of an LED.
        // The perpendicular sweep follows it without leaving a long gap.
        if(right-left<.055){
          const centre=(left+right)/2;
          let hit,owner;
          for(let j=i;j<end;j++){
            const {a,b,tri}=row[j];
            if(a[cross]>centre||b[cross]<centre)continue;
            const t=(centre-a[cross])/(b[cross]-a[cross]);
            const q=mix(a,b,Math.max(.001,Math.min(.999,t)));
            if(!hit||dir*q[1]>dir*hit[1]){hit=q;owner=tri}
          }
          const separation=second?.93:anchors?0:.55;
          if(hit&&(!separation||!points.some(q=>dist2(hit,q)<(separation*pitch)**2))){
            if(points.length>=512)return false;
            if(!cuts.has(owner))cuts.set(owner,[]);
            cuts.get(owner).push({q:hit,index:points.length});
            points.push(hit.slice(0,3));
          }
        }
        i=end;
      }
    }
    return true;
  }
  if(!sweep(axis,false)||!sweep(2-axis,true)||points.length<(anchors?6:2))return;
  // A manual light moved away from its LED is an explicit point. A point
  // placed on the back or edge of the same housing can still guide a strip.
  if(anchors&&!followsEmitter(anchors,points,faces))return;
  return {points,cuts};
}
// Sample between neighbouring sections of the original centreline. Doing a
// second, finer sweep from scratch picks up secondary reflectors and slivers
// along cropped edges. Every new address must lie on an actual source face.
function refineStrip(mesh,base,pitch){
  const {axis,faces,lo,hi}=mesh;
  const count=Math.ceil((hi[axis]-lo[axis])/pitch),step=(hi[axis]-lo[axis])/count;
  const divisions=Math.round(step/.0033);
  if(divisions<2||base.points.length<6||base.points.length*divisions>512)return base;
  const points=base.points.slice(),cuts=new Map([...base.cuts].map(([t,c])=>[t,c.slice()]));
  const sorted=base.points.slice().sort((a,b)=>a[axis]-b[axis]);
  const used=new Set();
  for(const [i,a] of sorted.entries()){
    let b,best=(1.8*step)**2;
    for(let j=i+1;j<sorted.length;j++){
      const next=sorted[j],delta=next[axis]-a[axis];
      if(delta>step*1.001)break;
      if(delta<step*.999||used.has(next))continue;
      const d=dist2(a,next);
      if(d<best){best=d;b=next}
    }
    if(!b)continue;
    used.add(b);
    const hits=[];
    for(let j=1;j<divisions;j++){
      const p=mix(a,b,j/divisions);
      let selected,depth=step*.4;
      for(const tri of faces){
        const [r,s,t]=tri,d=det(r,s,t);
        if(Math.abs(d)<1e-12)continue;
        const u=det(r,p,t)/d,v=det(r,s,p)/d;
        if(u<0||v<0||u+v>1)continue;
        const y=r[1]+u*(s[1]-r[1])+v*(t[1]-r[1]);
        if(Math.abs(p[1]-y)>=depth)continue;
        depth=Math.abs(p[1]-y);
        selected={tri,q:r.map((x,k)=>x+u*(s[k]-x)+v*(t[k]-x))};
      }
      if(!selected)break;
      hits.push(selected);
    }
    if(hits.length!==divisions-1)continue;
    for(const {tri,q} of hits){
      if(!cuts.has(tri))cuts.set(tri,[]);
      cuts.get(tri).push({q,index:points.length});points.push(q.slice(0,3));
    }
  }
  return {points,cuts};
}
// Insert each station as a vertex in its source triangle. Reuse the same
// tessellation for every tier. No billboard or luminous line crosses a gap.
function tessellate(mesh,samples,offset=mesh.dir*.0025){
  const {faces,dir}=mesh,{points,cuts}=samples;
  const positions=[],normals=[],indices=[],stations=[],uv=[];
  let area=0;
  const bound=new Map();
  for(const tri of faces){
    const pieces=[tri];
    for(const {q,index} of cuts.get(tri)??[]){
      // A cut on an edge creates a zero-area child. Later samples along
      // that edge must be inserted into a real triangle that will survive.
      const j=pieces.findIndex(t=>Math.abs(det(...t))>1e-12&&
        t.every((a,i)=>dir*det(a,t[(i+1)%3],q)<=1e-12));
      if(j<0)return;
      const [a,b,c]=pieces[j];
      pieces[j]=[a,b,q];pieces.push([b,c,q],[c,a,q]);bound.set(q,index);
    }
    for(const t of pieces){
      const [a,b,c]=t,x=b.map((v,i)=>v-a[i]),y=c.map((v,i)=>v-a[i]);
      const n=[x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]];
      const size=Math.hypot(...n);
      if(size<1e-12)continue;
      area+=size/2;
      for(const v of t){
        if(!bound.has(v)){
          let best=Infinity,pick=0;
          for(let k=0;k<points.length;k++){
            const d=dist2(v,points[k]);
            if(d<best){best=d;pick=k}
          }
          bound.set(v,pick);
        }
        indices.push(stations.length);stations.push(bound.get(v));
        positions.push(v[0],v[1]+offset,v[2]);normals.push(n[0]/size,n[1]/size,n[2]/size);
        uv.push(v[3],v[4]);
      }
    }
  }
  if(new Set(stations).size!==points.length)return;
  return {points:points.map(([x,y,z])=>[x,y+offset,z]),positions:Float32Array.from(positions),
    normals:Float32Array.from(normals),indices:Uint32Array.from(indices),stations,lampUV:Float32Array.from(uv),
    faces:indices.length/3,areaMm2:Math.round(area*1e6)};
}
// A round lens can pass the strip test with just the four narrow tips at
// the rim. Check area coverage, not the number of hits or mesh vertices.
// Three interior samples per triangle also work on coarse two-face panels.
function coversPanel(faces,points){
  let area=0,missed=0;
  for(const t of faces){
    const size=Math.abs(det(...t));
    area+=size;
    const x=t[0][0]+t[1][0]+t[2][0],z=t[0][2]+t[1][2]+t[2][2];
    for(const v of t){
      const u=(x+3*v[0])/6,w=(z+3*v[2])/6;
      if(!points.some(p=>(p[0]-u)**2+(p[2]-w)**2<=.010**2))missed+=size/3;
    }
  }
  return missed<=area*.1;
}
// A staggered grid in the author's view keeps density independent of GLB
// triangulation. Each accepted sample is a barycentric point on the nearest
// selected face, including depth and UVs. Never span a hole or a cut edge.
function panelSamples(mesh,pitch){
  const {faces,lo,hi}=mesh,rows=new Map();
  const projected=Math.min((hi[0]-lo[0])*(hi[2]-lo[2]),faces.reduce((s,t)=>s+Math.abs(det(...t))/2,0));
  const step=Math.max(pitch,Math.sqrt(projected/(320*Math.sqrt(.75))));
  const rise=step*Math.sqrt(.75),cx=(lo[0]+hi[0])/2,cz=(lo[2]+hi[2])/2;
  let work=0;
  for(const tri of faces){
    const [a,b,c]=tri,d=det(a,b,c);
    if(Math.abs(d)<1e-12)continue;
    const min=Math.min(a[0],b[0],c[0]),max=Math.max(a[0],b[0],c[0]);
    const bottom=Math.ceil((Math.min(a[2],b[2],c[2])-cz)/rise);
    const top=Math.floor((Math.max(a[2],b[2],c[2])-cz)/rise);
    for(let j=bottom;j<=top;j++){
      const z=cz+j*rise,base=cx+(j&1)*step/2;
      const start=Math.ceil((min-base)/step),end=Math.floor((max-base)/step);
      work+=1+Math.max(0,end-start+1);
      if(work>120000)return;
      for(let i=start;i<=end;i++){
        const p=[base+i*step,0,z],u=det(a,p,c)/d,v=det(a,b,p)/d;
        if(u<0||v<0||u+v>1)continue;
        const q=a.map((x,k)=>x+u*(b[k]-x)+v*(c[k]-x));
        const key=j+'/'+i,prior=rows.get(key);
        if(!prior||(q[1]-prior.q[1])*mesh.dir>0)rows.set(key,{tri,q});
        if(rows.size>512)return;
      }
    }
  }
  if(rows.size<2)return;
  const points=[],cuts=new Map();
  for(const {tri,q} of rows.values()){
    if(!cuts.has(tri))cuts.set(tri,[]);
    cuts.get(tri).push({q,index:points.length});
    points.push(q.slice(0,3));
  }
  return {points,cuts};
}
// A hand-drawn patch is already offset. Project it into its own camera
// frame so the same samplers work for side lights and tilted views.
function centerline(triangles,view,pitch,refine=false,panelPitch=0){
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const [x,y,z]=view,h=Math.hypot(x,y);
  const u=h>1e-8?[y/h,-x/h,0]:[1,0,0],w=[u[1]*z,-u[0]*z,u[0]*y-u[1]*x];
  const basis=[u,view,w],lo=[Infinity,Infinity,Infinity],hi=lo.map(v=>-v);
  const faces=triangles.map(tri=>tri.map(p=>{
    const q=basis.map((v,k)=>{
      const t=dot(v,p);
      lo[k]=Math.min(lo[k],t);hi[k]=Math.max(hi[k],t);
      return t;
    });
    return [...q,.5+p[0]/9,.5-p[2]/9];
  }));
  const axis=hi[0]-lo[0]>=hi[2]-lo[2]?0:2;
  if(faces.some(t=>det(...t)>1e-10))return;
  const mesh={faces,lo,hi,axis,dir:1};
  let samples=hi[axis]-lo[axis]>=2*pitch&&sample(mesh,null,pitch);
  const panel=panelPitch&&(!samples||!coversPanel(faces,samples.points));
  if(panel)samples=panelSamples(mesh,panelPitch);
  if(!samples)return;
  const dense=refine&&!panel?refineStrip(mesh,samples,pitch):samples;
  const fill=tessellate(mesh,dense,0)??(dense!==samples&&tessellate(mesh,samples,0));
  if(!fill)return;
  if(panel)fill.panel=true;
  const restore=(v,i=0)=>{
    const a=v[i],b=v[i+1],c=v[i+2];
    for(let k=0;k<3;k++)v[i+k]=a*u[k]+b*view[k]+c*w[k];
  };
  for(const p of fill.points)restore(p);
  for(const v of [fill.positions,fill.normals])for(let i=0;i<v.length;i+=3)restore(v,i);
  return fill;
}
// For a deeply recessed projector, a single point near its centre may
// still sit behind a thin lip. Rank real corners of the same emitter from
// several oblique directions. Never move the mesh or fabricate a free point.
function projector(fill,dir,occluders){
  const src=fill.positions,origin=fill.points[0],candidates=[origin],seen=new Set();
  const step=3*Math.max(1,Math.ceil(src.length/(3*256)));
  for(let j=0;j<src.length;j+=step){
    const q=Array.from(src.subarray(j,j+3)),key=q.join('/');
    // Do not jump to a separate reflector or move the beam across the car.
    const d=dist2(q,origin);
    if(!seen.has(key)&&d>.0001**2&&d<.04**2){seen.add(key);candidates.push(q)}
  }
  if(candidates.length===1)return;
  const views=[[0,0],[0,.65],[0,.5],[0,1]];
  for(const x of [-.6,-.3,.3,.6])views.push([x,.5],[x,.85]);
  const mask=new Uint16Array(candidates.length);
  for(const [bit,[dx,dz]] of views.entries()){
    const rays=candidates.map(([x,y,z],i)=>({u:x-dx*dir*y,v:z-dz*dir*y,d:dir*y,i})).sort((a,b)=>a.u-b.u);
    const left=rays[0].u,right=rays.at(-1).u;
    const low=Math.min(...rays.map(r=>r.v)),high=Math.max(...rays.map(r=>r.v)),near=Math.min(...rays.map(r=>r.d));
    for(const {v,ids} of occluders){
      for(let j=0;j<ids.length;j+=3){
        const a=3*ids[j],b=3*ids[j+1],c=3*ids[j+2];
        const da=dir*v[a+1],db=dir*v[b+1],dc=dir*v[c+1];
        if(Math.max(da,db,dc)<=near+.0005)continue;
        const ax=v[a]-dx*da,bx=v[b]-dx*db,cx=v[c]-dx*dc;
        if(Math.min(ax,bx,cx)>right||Math.max(ax,bx,cx)<left)continue;
        const az=v[a+2]-dz*da,bz=v[b+2]-dz*db,cz=v[c+2]-dz*dc;
        if(Math.min(az,bz,cz)>high||Math.max(az,bz,cz)<low)continue;
        const det=(bx-ax)*(cz-az)-(cx-ax)*(bz-az);
        if(Math.abs(det)<1e-12)continue;
        for(const r of rays){
          if(mask[r.i]&(1<<bit))continue;
          const u=((r.u-ax)*(cz-az)-(r.v-az)*(cx-ax))/det;
          const w=((r.v-az)*(bx-ax)-(r.u-ax)*(bz-az))/det;
          if(u>=-1e-7&&w>=-1e-7&&u+w<=1.0000001&&da+(db-da)*u+(dc-da)*w>r.d+.0005)mask[r.i]|=1<<bit;
        }
      }
    }
  }
  // Prefer the straight-on view. Otherwise maximise angular coverage and
  // keep the centre unless another position is visibly less occluded.
  let best=Infinity;
  for(const [i,q] of candidates.entries()){
    const score=((mask[i]&1)?32:0)+views.reduce((n,_,j)=>n+((mask[i]>>j)&1),0)+
      (i&&mask[i]?1:0)+Math.min(.5,dist2(q,origin));
    if(score<best){
      best=score;fill.points[0]=q;fill.visible[0]=!(mask[i]&3);
    }
  }
}
// A corona can show through opaque bodywork even when the emissive mesh
// itself is correctly depth tested. Check both a level and elevated sight
// line. Batch lights on the same side and test only rays in each face span.
function expose(items,parts,coords){
  const groups=new Map(),occluders=[];
  for(const item of items){
    const {fill,view}=item;
    item.front=[];
    fill.visible=fill.points.map(()=>true);
    fill.points.forEach((p,i)=>{
      const dir=item.outward?.get(i)??view;
      const weights=dir.map(Math.abs),axis=weights.indexOf(Math.max(...weights)),sign=Math.sign(dir[axis]);
      const x=axis===0?1:0,z=3-axis-x,key=sign*(axis+1);
      if(!groups.has(key))groups.set(key,{axis,sign,x,z,rays:[]});
      groups.get(key).rays.push({u:p[x],v:p[z],d:p[axis]*sign,item,i});
    });
  }
  if(!groups.size)return;
  for(const {rays} of groups.values())rays.sort((a,b)=>a.u-b.u);
  for(const p of parts){
    if(p.sourceLens||p.lampCore||p.role==='车灯'||p.role==='玻璃'||p.alphaMode==='BLEND'||p.alphaMode==='MASK'||p.edit?.hidden)continue;
    const src=p.positions,ids=p.indices,v=coords?new Float64Array(src.length):src;
    if(coords)for(let i=0;i<src.length;i+=3)v.set(coords.convert([src[i],src[i+1],src[i+2]]),i);
    occluders.push({v,ids});
    for(const {rays,axis,sign,x,z} of groups.values()){
      const slope=axis===2?0:.65;
      for(let i=0;i<ids.length;i+=3){
        const a=3*ids[i],b=3*ids[i+1],c=3*ids[i+2],ax=v[a+x],bx=v[b+x],cx=v[c+x];
        const min=Math.min(ax,bx,cx),max=Math.max(ax,bx,cx);
        if(max<rays[0].u||min>rays.at(-1).u)continue;
        let lo=0,hi=rays.length;
        while(lo<hi){const mid=(lo+hi)>>1;if(rays[mid].u<min)lo=mid+1;else hi=mid}
        for(let j=lo;j<rays.length&&rays[j].u<=max;j++){
          const r=rays[j],da=v[a+axis]*sign-r.d,db=v[b+axis]*sign-r.d,dc=v[c+axis]*sign-r.d;
          if(Math.max(da,db,dc)<=.0005)continue;
          const blocked=s=>{
            const az=v[a+z]-r.v-s*da,bz=v[b+z]-r.v-s*db,cz=v[c+z]-r.v-s*dc;
            const det=(bx-ax)*(cz-az)-(cx-ax)*(bz-az);
            if(Math.abs(det)<1e-12)return false;
            const u=((r.u-ax)*(cz-az)+az*(cx-ax))/det;
            const w=((ax-r.u)*(bz-az)-az*(bx-ax))/det;
            return u>=-1e-7&&w>=-1e-7&&u+w<=1.0000001&&da+(db-da)*u+(dc-da)*w>.0005;
          };
          if(!r.flat&&blocked(0))r.flat=true;
          if(!r.high&&blocked(slope))r.high=true;
        }
      }
    }
  }
  for(const {rays} of groups.values())for(const r of rays){
    r.item.fill.visible[r.i]=!r.flat&&!r.high;
    if(!r.flat)r.item.front.push(r.i);
  }
  for(const {fill,front,view,secondary} of items){
    const {points,visible}=fill;
    const keep=visible.flatMap((ok,i)=>ok?[i]:[]);
    // A recessed hand-drawn panel can have a clear frontal view and a lip
    // across its upper sight line. Keep frontal coverage if that lip alone
    // would erase most of the light. Never restore a front-blocked point.
    if((fill.panel||secondary)&&front.length>=4&&keep.length*3<front.length)
      keep.splice(0,keep.length,...front.sort((a,b)=>a-b));
    // A recessed projector needs one real anchor, not a row of coronas
    // shining through the hood. Keep its full selected luminous surface.
    if(!keep.length){
      const center=[0,1,2].map(k=>points.reduce((s,q)=>s+q[k],0)/points.length);
      const options=front.length?front:points.map((_,i)=>i);
      keep.push(options.reduce((a,b)=>dist2(points[a],center)<dist2(points[b],center)?a:b));
    }
    if(keep.length===points.length)continue;
    fill.points=keep.map(i=>points[i]);fill.visible=keep.map(i=>visible[i]);
    const remap=points.map(p=>{
      let best=Infinity,index=0;
      for(let i=0;i<keep.length;i++){
        const d=dist2(p,fill.points[i]);
        if(d<best){best=d;index=i}
      }
      return index;
    });
    fill.stations=fill.stations.map(i=>remap[i]);
    if(keep.length===1&&Math.abs(view[1])>.8)projector(fill,Math.sign(view[1]),occluders);
  }
}
// A frontal sweep undersamples the return edge of an L-shaped lens.
// Use existing vertices on the outward facets, including their side view
// in the occlusion pass. No generated light is placed off the original lens.
function flankStations(fill,sign,dir=1){
  const {points,normals,positions,stations}=fill,side=new Map(),view=[sign,0,0];
  for(let j=0;j<stations.length;j++){
    const i=3*j;
    if(normals[i]*sign<.70711||normals[i+1]*dir<-.15)continue;
    const q=[positions[i],positions[i+1],positions[i+2]];
    if(dist2(q,points[stations[j]])<1e-12)side.set(stations[j],view);
    else if(points.length<512&&!points.some(p=>dist2(q,p)<.007**2)){
      stations[j]=points.length;side.set(points.length,view);points.push(q);
    }
  }
  return side;
}
// A fitted turn can wrap from the front (or rear) onto an outward face.
// Its occlusion ray must leave that face, not pass through the bumper. The
// strip and hand-painted paths each emit an independent triangle per face.
function orientTurn(item,name){
  if(!isTurn(name))return;
  const {fill}=item,sign=name.at(-2)==='l'?-1:1,dir=name.endsWith('f')?1:-1;
  const {positions,normals,indices}=fill;
  for(let i=0;i<indices.length;i+=3){
    const offset=indices[i]*3,nx=normals[offset],ny=normals[offset+1];
    if(Math.abs(nx)<.70711||nx*sign>=0||positions[offset]*sign<=.01||Math.abs(ny)>.15)continue;
    for(let j=i;j<i+3;j++)for(let k=0;k<3;k++)normals[indices[j]*3+k]*=-1;
    [indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
  }
  item.outward=flankStations(fill,sign,dir);
}
function fit(lamps,parts,name,anchors,queue,refine=true,options={}){
  const coverage=isTurn(name)&&(options.turnCoverage||options.lampSampling)?
    options.turnCoverage?.[name]??'auto':undefined;
  const mesh=surface(lamps,parts,name,anchors,coverage);
  if(!mesh)return;
  if(mesh.angle)anchors=anchors.map(mesh.rotate);
  const samples=sample(mesh,anchors);
  const continuous=refine&&continuousName(name);
  const offset=mesh.dir*(mesh.shared?.004:.0025);
  let fill;
  // The same wide lens may be a dedicated emitter in the GLB, without
  // a painted area. Keep thin LEDs on their original fitted centreline.
  if(continuous&&(secondary.test(name)||mesh.projected/(mesh.hi[mesh.axis]-mesh.lo[mesh.axis])>.025)&&
      (!samples||!coversPanel(mesh.faces,samples.points))){
    const grid=panelSamples(mesh,.0048);
    if(grid&&followsEmitter(anchors,grid.points,mesh.faces)){
      fill=tessellate(mesh,grid,offset);
      if(fill)fill.panel=true;
    }
  }
  if(!fill&&samples){
    const dense=continuous?refineStrip(mesh,samples,mesh.dir<0?.0055:.008):samples;
    fill=tessellate(mesh,dense,offset)??(dense!==samples&&tessellate(mesh,samples,offset));
  }
  if(fill){
    if(mesh.angle){
      for(const p of fill.points)mesh.restore(p);
      for(const v of [fill.positions,fill.normals])for(let j=0;j<v.length;j+=3)mesh.restore(v,j);
    }
    // Offset an optional cover in the same frame that fitted this surface.
    // Disconnected triangle normals would open cracks across a curved strip.
    fill.coverDirection=mesh.view;
    const item={fill,view:mesh.view,secondary:continuous&&secondary.test(name)};
    if(continuous)orientTurn(item,name);
    if(queue)queue.push(item);
    else{
      expose([item],parts);
      if(refine)fill=resample(fill,name,options.lampSampling);
    }
  }
  return fill;
}
function opticalHeads(lamps){
  return ['l','r'].every(s=>{
    const a='headlight_'+s,b='headlight_hi_'+s;
    return lamps.sources?.[a]==='model'&&lamps.sources[b]==='model'&&lamps.parents[a]&&lamps.parents[b]&&
      lamps.recognition?.[a]?.optical&&lamps.recognition[b]?.optical&&
      lamps.recognition[a].id===lamps.recognition[b].id;
  });
}
function commonHeads(lamps){
  if(opticalHeads(lamps))return true;
  return ['l','r'].every(side=>{
    const low='headlight_'+side,hi='headlight_hi_'+side;
    return lamps.sources?.[low]==='model'&&lamps.sources[hi]==='model'&&
      lamps.parents[low]&&lamps.parents[hi]&&lamps.surfaces[low]&&lamps.surfaces[low]===lamps.surfaces[hi];
  });
}
// Select real, already visible vertices by farthest-point sampling. Never
// change the lens topology, UVs, or an explicitly positioned point list.
function resample(fill,name,sampling,count){
  if(!fill||!/^headlight(?:_hi)?_[lr]$/.test(name)||!sampling||sampling==='dense')return fill;
  const limit=count??(sampling==='compact'?8:24),points=fill.points;
  if(points.length<=limit)return fill;
  const middle=[0,1,2].map(k=>points.reduce((sum,p)=>sum+p[k],0)/points.length);
  let next=0;
  for(let i=1;i<points.length;i++)if(dist2(points[i],middle)<dist2(points[next],middle))next=i;
  const take=[],nearest=points.map(()=>Infinity),indices=points.map(()=>0);
  while(take.length<limit){
    const q=points[next];
    take.push(next);
    let best=0;
    for(let i=0;i<points.length;i++){
      const d=dist2(q,points[i]);
      if(d<nearest[i]){nearest[i]=d;indices[i]=take.length-1}
      if(nearest[i]>best){best=nearest[i];next=i}
    }
    if(best<1e-12)break;
  }
  return {...fill,points:take.map(i=>points[i]),stations:fill.stations.map(i=>indices[i]),
    ...(fill.visible?{visible:take.map(i=>fill.visible[i])}:{})};
}
function optionsFor({turnCoverage,lampSampling,headlampMode}={}){
  assert(turnCoverage===undefined||turnCoverage&&typeof turnCoverage==='object'&&!Array.isArray(turnCoverage)&&
    Object.entries(turnCoverage).every(([k,v])=>isTurn(k)&&['auto','local','full'].includes(v)),'invalid indicator coverage');
  assert(lampSampling===undefined||['auto','compact','dense'].includes(lampSampling),'invalid headlight sampling');
  assert(headlampMode===undefined||['auto','separate','shared'].includes(headlampMode),'invalid headlight mode');
  return {...(turnCoverage?{turnCoverage:{...turnCoverage}}:{}),...(lampSampling?{lampSampling}:{}),
    ...(headlampMode?{headlampMode}:{})};
}
function fallback(lamps,joints={}){
  for(const side of ['l','r']){
    const lo='headlight_'+side,hi='headlight_hi_'+side;
    if(Object.hasOwn(joints,lo)||Object.hasOwn(joints,hi))return 'joint';
    if(lamps.sources[lo]==='off'||lamps.sources[hi]==='off'&&!lamps.recognition?.[hi]?.missing)return 'disabled';
    if(!lamps.parents[lo]||lamps.sources[lo]==='estimated'||!lamps.points[lo]?.length)return 'missing';
  }
}
function verifyOptions(lamps,spec){
  assert.deepEqual(optionsFor(lamps),optionsFor(spec),'changed lamp options');
  const reason=spec.headlampMode==='shared'?fallback(lamps,spec.extraJoints):undefined;
  assert.equal(lamps.headlampFallback,reason,'changed beam fallback');
  if(spec.headlampMode==='shared')assert.equal(!!lamps.sharedHigh,!reason,'wrong shared headlamp mode');
  if(spec.headlampMode==='separate')assert(!lamps.sharedHigh,'wrong separate headlamp mode');
  if(lamps.style==='surface'&&['auto','compact'].includes(lamps.lampSampling)){
    for(const [k,a] of Object.entries({...lamps.areas,...lamps.strips}))
      if(/^headlight(?:_hi)?_[lr]$/.test(k))
        assert(a.stations<=(lamps.lampSampling==='compact'?8:24),'unbounded headlight sampling');
  }
}
function attach(lamps,parts,refine=true,share,options={},surface=refine){
  const config=optionsFor(options),mode=config.headlampMode??'auto';
  Object.assign(lamps,config);
  const explicit=mode==='shared',reason=explicit?fallback(lamps,options.extraJoints):undefined;
  if(reason)lamps.headlampFallback=reason;
  if(share===undefined)share=explicit?!reason:mode==='auto'&&refine&&commonHeads(lamps);
  if(refine&&config.lampSampling)for(const [key,area] of Object.entries(lamps.areas??{})){
    const fill=resample(lamps.fills[key],key,config.lampSampling);
    lamps.fills[key]=fill;lamps.points[key]=fill.points;area.stations=fill.points.length;
  }
  let available=16384-Object.values(lamps.points).reduce((n,v)=>n+v.length,0),budget=6000;
  const queue=[],list=Object.keys(lamps.surfaces).filter(k=>!share||!k.startsWith('headlight_hi_')).map(name=>[name,lamps.points[name],
    fit(lamps,parts,name,lamps.points[name],queue,refine,config)]);
  if(share&&!explicit&&!opticalHeads(lamps)&&list.filter(([k,,f])=>/^headlight_[lr]$/.test(k)&&f).length!==2)return attach(lamps,parts,refine,false,options,surface);
  if(refine&&list.reduce((n,[,,f])=>n+(f?.faces||0),0)>budget)return attach(lamps,parts,false,share,options,surface);
  expose(queue,parts);
  // A combined lamp needs its full fitted outline for the running light
  // even if the original road beam is using a smaller sample budget.
  const originals={};
  for(const [name,anchors,original] of list){
    const fill=surface?resample(original,name,config.lampSampling):original;
    if(!fill||fill.faces>budget||fill.points.length>available+anchors.length)continue;
    budget-=fill.faces;available+=anchors.length-fill.points.length;
    if(/^headlight(?:_hi)?_[lr]$/.test(name))originals[name]=original;
    if(!lamps.fills)Object.defineProperty(lamps,'fills',{value:{}});
    lamps.fills[name]=fill;
    // Dense emitter meshes do not need an extra synthetic glass joint.
    // A real cover imported from the GLB is separate and stays intact.
    if(lamps.lenses&&!(refine&&/^indicator_[lr]f$/.test(name)&&lamps.surfaces['headlight_'+name.at(-2)]===lamps.surfaces[name]))
      delete lamps.lenses[name];
    (lamps.strips??={})[name]={anchors,faces:fill.faces,areaMm2:fill.areaMm2,stations:fill.points.length};
    lamps.points[name]=fill.points;
  }
  if(share&&(explicit||opticalHeads(lamps)||lamps.strips?.headlight_l&&lamps.strips.headlight_r)){
    // The stock combined profile switches both actions on the same
    // physical lens. A second black-at-rest sheet would mask the low beam.
    lamps.sharedHigh=true;
    for(const name of ['headlight_hi_l','headlight_hi_r']){
      lamps.points[name]=[];lamps.sources[name]='shared';
      delete lamps.parents[name];delete lamps.surfaces[name];
      for(const table of [lamps.lenses,lamps.areas,lamps.fills,lamps.strips])if(table)delete table[name];
    }
  }
  return originals;
}
module.exports={attach,fit,centerline,expose,continuousName,secondary,commonHeads,resample,verifyOptions,orientTurn};
