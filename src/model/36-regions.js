// Geometry-only suggestions in the current model's triangle numbering. Never
// use an inherited node name as evidence that a surface belongs to a door.
(() => {
  "use strict";
  const M = globalThis.VW.model, cache = new WeakMap();
  const maxFaces = 1200000, maxVertices = 1500000, maxIslands = 60000;
  const empty = () => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const length = (b,i) => b[i+3]-b[i];
  const span = b => Math.max(length(b,0),length(b,1),length(b,2));
  const middle = (b,i) => (b[i]+b[i+3])/2;
  function extend(b, p, start, end=start) {
    for (let i=0;i<3;i++) {
      b[i] = Math.min(b[i],p[start+i]);
      b[i+3] = Math.max(b[i+3],p[end+i]);
    }
  }
  function contains(b, p, pad) {
    for(let i=0;i<3;i++) if(p[i]<b[i]-pad || p[i+3]>b[i+3]+pad) return false;
    return true;
  }
  function forest(size) {
    const parent = new Uint32Array(size);
    for(let i=0;i<size;i++) parent[i]=i;
    function root(i) {
      while(parent[i]!==i) i=parent[i]=parent[parent[i]];
      return i;
    }
    return {root,join:(i,j)=>{parent[root(j)]=root(i)}};
  }
  // Original point connectivity for islands. Keep a separate set of welded
  // vertex numbers for the much narrower cross-material edge test.
  function topology(rec, all, points, quantize) {
    const {indices:f,positions:p} = rec.part, count = p.length/3;
    const seen = new Map(), next = new Uint32Array(count), tree = forest(count);
    const exact = rec.exact = new Uint32Array(count);
    const welded = rec.welded = new Uint32Array(count);
    for(let i=0;i<count;i++) {
      const j=i*3, key=quantize(p[j],p[j+1],p[j+2]);
      if(!Number.isSafeInteger(key)) return false;
      if(!points.has(key)) points.set(key,points.size);
      welded[i]=points.get(key);
      exact[i]=i;
      const first=seen.get(key)||0;
      let probes=0;
      for(let t=first;t;t=next[t-1]) {
        if(++probes>128) return false;
        const k=(t-1)*3;
        if(p[j]===p[k] && p[j+1]===p[k+1] && p[j+2]===p[k+2]) {
          exact[i]=t-1;
          break;
        }
      }
      if(exact[i]===i) { next[i]=first; seen.set(key,i+1); }
    }
    for(let j=0;j<f.length;j+=3) {
      const a=exact[f[j]], b=exact[f[j+1]], c=exact[f[j+2]];
      if(a==null || b==null || c==null) return false;
      tree.join(a,b);
      tree.join(a,c);
    }
    const ids=rec.ids=new Uint32Array(f.length/3), byRoot=new Map();
    for(let j=0;j<f.length;j+=3) {
      const root=tree.root(exact[f[j]]);
      let island=byRoot.get(root);
      if(!island) {
        if(all.length>=maxIslands) return false;
        island={id:all.length,part:rec.part,rec,faces:[],box:empty()};
        byRoot.set(root,island);
        all.push(island);
      }
      ids[j/3]=island.id;
      island.faces.push(j/3);
      for(let i=j;i<j+3;i++) extend(island.box,p,f[i]*3);
    }
    return true;
  }

  // One entry per distinct undirected edge and owning island. A UV seam
  // repeated by several faces cannot masquerade as several shared edges.
  function joinIslands(all, vertices, triangles) {
    const head=new Uint32Array(vertices), next=new Uint32Array(triangles*3);
    const end=new Uint32Array(next.length), owner=new Uint32Array(next.length);
    const tree=forest(all.length);
    let edges=0, budget=triangles*60;
    for(const island of all) {
      const {id,rec,part}=island, f=part.indices, v=rec.welded;
      const shared=new Map();
      for(const face of island.faces) for(let k=0;k<3;k++) {
        const a=v[f[face*3+k]], b=v[f[face*3+(k+1)%3]];
        if(a===b) continue;
        const lo=Math.min(a,b), hi=Math.max(a,b);
        let duplicate=false;
        for(let t=head[lo];t;t=next[t-1]) {
          if(--budget<0) return null;
          if(end[t-1]!==hi) continue;
          const other=owner[t-1];
          if(other===id) {duplicate=true; break;}
          const n=(shared.get(other)||0)+1;
          shared.set(other,n);
          if(n===4) tree.join(id,other);
        }
        if(duplicate) continue;
        next[edges]=head[lo];
        end[edges]=hi;
        owner[edges]=id;
        head[lo]=++edges;
      }
    }
    const groups=new Map();
    for(const island of all) {
      const root=tree.root(island.id);
      if(!groups.has(root)) groups.set(root,{items:[],box:empty(),count:0});
      const g=island.group=groups.get(root);
      g.items.push(island);
      g.count+=island.faces.length;
      extend(g.box,island.box,0,3);
    }
    return [...groups.values()];
  }

  // Smooth patches stop at an open edge, a non-manifold edge, or a crease.
  // Authored shading normals can be averaged even across a hard panel fold.
  function smooth(rec) {
    if(rec.smooth) return rec.smooth;
    const {positions:p,indices:f}=rec.part, v=rec.exact, n=f.length/3;
    const normals=new Float32Array(f.length), pairs=new Map();
    const neighbor=new Int32Array(f.length).fill(-1), tree=forest(n);
    for(let j=0;j<f.length;j+=3) {
      const a=f[j]*3, b=f[j+1]*3, c=f[j+2]*3;
      const x=p[b]-p[a], y=p[b+1]-p[a+1], z=p[b+2]-p[a+2];
      const u=p[c]-p[a], w=p[c+1]-p[a+1], h=p[c+2]-p[a+2];
      const nx=y*h-z*w, ny=z*u-x*h, nz=x*w-y*u;
      const d=Math.hypot(nx,ny,nz);
      if(!d) continue;
      normals[j]=nx/d; normals[j+1]=ny/d; normals[j+2]=nz/d;
      for(let k=0;k<3;k++) {
        const i1=v[f[j+k]], i2=v[f[j+(k+1)%3]];
        const key=Math.min(i1,i2)*v.length+Math.max(i1,i2);
        const first=pairs.get(key);
        if(first==null) pairs.set(key,j+k);
        else neighbor[first]=neighbor[first]===-1 ? j : -2;
      }
    }
    const threshold=Math.cos(Math.PI/6);
    for(let i=0;i<neighbor.length;i++) if(neighbor[i]>=0) {
      const a=i-i%3, b=neighbor[i];
      if(normals[a]*normals[b]+normals[a+1]*normals[b+1]+normals[a+2]*normals[b+2]>=threshold)
        tree.join(a/3,b/3);
    }
    const ids=rec.smooth=new Uint32Array(n);
    for(let i=0;i<n;i++) ids[i]=tree.root(i);
    return ids;
  }

  function selection(items) {
    const output=new Map();
    for(const {part,faces} of items) {
      if(!output.has(part.id)) output.set(part.id,[]);
      const list=output.get(part.id);
      for(const i of faces) list.push(i);
    }
    for(const list of output.values()) list.sort((a,b)=>a-b);
    return Object.fromEntries(output);
  }

  // Squared distance to a triangle, including its three closed segments.
  function segment(x,y,z,u,v,w) {
    const d=u*u+v*v+w*w;
    const t=d?Math.min(1,Math.max(0,(x*u+y*v+z*w)/d)):0;
    x-=u*t; y-=v*t; z-=w*t;
    return x*x+y*y+z*z;
  }
  function distance(x,y,z,p,a,b,c) {
    x-=p[a]; y-=p[a+1]; z-=p[a+2];
    const u=p[b]-p[a], v=p[b+1]-p[a+1], w=p[b+2]-p[a+2];
    const r=p[c]-p[a], s=p[c+1]-p[a+1], t=p[c+2]-p[a+2];
    const aa=u*u+v*v+w*w, ab=u*r+v*s+w*t, bb=r*r+s*s+t*t;
    const ax=x*u+y*v+z*w, bx=x*r+y*s+z*t, det=aa*bb-ab*ab;
    const h=bb*ax-ab*bx, k=aa*bx-ab*ax;
    if(det>0 && h>=0 && k>=0 && h+k<=det) {
      x-=(h*u+k*r)/det; y-=(h*v+k*s)/det; z-=(h*w+k*t)/det;
      return x*x+y*y+z*z;
    }
    return Math.min(segment(x,y,z,u,v,w),segment(x,y,z,r,s,t),segment(x-u,y-v,z-w,r-u,s-v,t-w));
  }
  function probes(items) {
    const points=[];
    for(const {part,faces} of items) {
      const seen=new Set();
      for(const face of faces) for(let k=0;k<3;k++) {
        const j=part.indices[face*3+k]*3;
        if(seen.has(j)) continue;
        seen.add(j);
        points.push(part.positions[j],part.positions[j+1],part.positions[j+2]);
      }
    }
    return points;
  }
  // Measure every vertex of a small candidate against actual selected faces.
  // Cap the narrow phase too, including for overlapping, degenerate meshes.
  function clearance(points,box,targets,radius,budget,any=false,partial=false) {
    const limit=radius*radius;
    const values=new Float64Array(points.length/3).fill(Infinity);
    for(const {part,faces} of targets) {
      const {positions:p,indices:f}=part;
      if((budget.left-=faces.length)<0) return null;
      for(const face of faces) {
        const a=f[face*3]*3, b=f[face*3+1]*3, c=f[face*3+2]*3;
        const x0=Math.min(p[a],p[b],p[c])-radius, x1=Math.max(p[a],p[b],p[c])+radius;
        if(x0>box[3]||x1<box[0]) continue;
        const y0=Math.min(p[a+1],p[b+1],p[c+1])-radius, y1=Math.max(p[a+1],p[b+1],p[c+1])+radius;
        if(y0>box[4]||y1<box[1]) continue;
        const z0=Math.min(p[a+2],p[b+2],p[c+2])-radius, z1=Math.max(p[a+2],p[b+2],p[c+2])+radius;
        if(z0>box[5]||z1<box[2]) continue;
        if((budget.left-=values.length)<0) return null;
        for(let j=0;j<points.length;j+=3) {
          const x=points[j],y=points[j+1],z=points[j+2];
          if(x<x0||x>x1||y<y0||y>y1||z<z0||z>z1) continue;
          const d=distance(x,y,z,p,a,b,c);
          if(any && d<=limit) return null;
          values[j/3]=Math.min(values[j/3],d);
        }
      }
    }
    if(any) return true;
    values.sort();
    return partial||values[values.length-1]<=limit?values:null;
  }

  function attachments(input,groups,box) {
    if(!input.length) return {};
    const selected=new Set(), bounds=empty(), budget={left:24000000};
    let count=0;
    for(const {part,rec,faces} of input) {
      if((count+=faces.length)>120000) return {};
      for(const face of faces) {
        selected.add(rec.ids[face]);
        for(let j=0;j<3;j++) extend(bounds,part.positions,3*part.indices[3*face+j]);
      }
    }
    const scale=Math.min(span(box),span(bounds)*10);
    if(!scale) return {};
    const fixed=[], candidates=[];
    const maxGap=scale*.008, contact=scale*.0005;
    for(const g of groups) {
      if(g.items.some(item=>selected.has(item.id))) continue;
      if(span(g.box)>.3*span(box) || g.count>Math.max(1000,count)) {
        for(const item of g.items) fixed.push(item);
      } else if(g.count<=Math.min(1800,8+count*.18) && g.items.length<=12 &&
          span(g.box)<span(bounds)*.75 && contains(bounds,g.box,contact*2) &&
          !g.items.some(i=>i.part.role==="车轮")) candidates.push(g);
    }
    if(candidates.length>512) return {};
    const direct=[], extras=[], second=[];
    let total=0;
    for(const g of candidates) {
      const points=probes(g.items);
      const d=clearance(points,g.box,input,maxGap,budget);
      if(budget.left<0) return {};
      if(!d || d[0]>4*contact*contact || d[d.length>>1]>(scale*.0035)**2) continue;
      // A fastener against the sill, dash or roof is ambiguous even if
      // perfectly flush with the selected panel. Don't suggest it.
      if(!clearance(points,g.box,fixed,Math.max(scale*.0012,3*Math.sqrt(d[0])),budget,true)) continue;
      if(d[0]<=contact*contact) {
        direct.push(...g.items);
        total+=g.count;
      } else second.push({g,points});
    }
    // Only one further hop, and only for a shell entirely flush against a
    // direct attachment. Never flood-fill a chain of cabin fittings.
    for(const {g,points} of second) if(clearance(points,g.box,direct,scale*.00015,budget)) {
      extras.push(...g.items);
      total+=g.count;
    }
    if(budget.left<0 || total>Math.min(6000,12+count*.4) || direct.length+extras.length>32) return {};
    return selection(direct.concat(extras));
  }

  // Source Y is up. Match the signed lateral axis used by the native fit.
  const directions={"+Z":[0,1],"-Z":[0,-1],"+X":[2,-1],"-X":[2,1]};
  function doorCandidates(groups,box,front,useAlpha=false) {
    const none={leftDoor:{},rightDoor:{}};
    if(!Object.hasOwn(directions,front)) return none;
    const [side,left]=directions[front], forward=2-side;
    const width=length(box,side), height=length(box,1), long=length(box,forward);
    const mid=middle(box,side), center=middle(box,forward);
    if(!(long>width && width>0 && height>0)) return none;
    // A side pane must share substantial seams with a panel below it.
    // Reject windscreens, quarter lights, roof-spanning groups and chassis.
    const candidates=groups.filter(g=>{
      const b=g.box;
      if(g.items.length<2 || g.items.length>128 || g.count>120000 ||
          (b[side]-mid)*(b[side+3]-mid)<=0 ||
          Math.max(mid-b[side],b[side+3]-mid)<.32*width ||
          length(b,forward)<.115*long || length(b,forward)>.46*long ||
          length(b,1)<.26*height || length(b,1)>.86*height ||
          Math.abs(middle(b,forward)-center)>.2*long) return false;
      return g.items.some(({part,box:pane})=>
        (part.role==="玻璃" || /window|glass|车窗|玻璃/i.test(part.material+" "+part.name) ||
          useAlpha&&part.alphaMode==='BLEND'&&part.alpha<.75) &&
        Math.abs(middle(pane,side)-mid)>.18*width &&
        length(pane,forward)>.08*long && length(pane,side)<.65*length(pane,forward) &&
        middle(pane,1)>box[1]+.48*height && length(pane,1)>.06*height &&
        pane[1]-b[1]>.12*height);
    });
    // A single plausible, bilaterally aligned pair is required. Never pick
    // the first group from a four-door car or guess a missing opposite door.
    if(candidates.length!==2) return none;
    const [a,b]=candidates;
    if(Math.min(a.count,b.count)<.9*Math.max(a.count,b.count)) return none;
    for(let i=0;i<6;i++) {
      const target=i%3===side?2*mid-a.box[(i+3)%6]:a.box[i];
      if(Math.abs(target-b.box[i])>.003*long) return none;
    }
    const [l,r]=(middle(a.box,side)-mid)*left>0?[a,b]:[b,a];
    return {leftDoor:selection(l.items),rightDoor:selection(r.items)};
  }

  // Match actual triangles independently of winding, index order, UV splits
  // and material boundaries. Centroid buckets only narrow the search. All
  // three corners must agree, and the correspondence must be one-to-one.
  function reflect(input,records,all,box,front) {
    if(!input.length || !Object.hasOwn(directions,front)) return {};
    const [axis]=directions[front], mid=middle(box,axis), size=span(box);
    const cell=size/8192, eps=size*.000015;
    const key=(x,y,z)=>(x*16384+y)*16384+z;
    const buckets=new Map(), bounds=empty(), patches=new Map();
    let count=0, budget=3000000;
    function triangle(part,face,out,reverse) {
      const {indices:f,positions:p}=part;
      for(let k=0;k<3;k++) {
        const j=f[face*3+k]*3;
        out[3*k]=p[j]; out[3*k+1]=p[j+1]; out[3*k+2]=p[j+2];
        if(reverse) out[3*k+axis]=2*mid-p[j+axis];
      }
      for(let i=0;i<3;i++) out[9+i]=(out[i]+out[i+3]+out[i+6])/3;
    }
    function matches(a,b) {
      for(let shift=0;shift<3;shift++) for(const step of [1,2]) {
        let ok=true;
        for(let j=0;j<3 && ok;j++) {
          const offset=((shift+j*step)%3)*3;
          for(let i=0;i<3;i++) if(Math.abs(a[j*3+i]-b[offset+i])>eps) {ok=false; break;}
        }
        if(ok) return true;
      }
      return false;
    }
    for(const {part,rec,faces} of input) {
      if((count+=faces.length)>120000) return {};
      for(const face of faces) {
        const a=[];
        triangle(part,face,a,true);
        for(let j=0;j<9;j+=3) extend(bounds,a,j);
        const bucket=key(Math.floor((a[9]-box[0])/cell),Math.floor((a[10]-box[1])/cell),Math.floor((a[11]-box[2])/cell));
        if(!buckets.has(bucket)) buckets.set(bucket,[]);
        const item={a}, id=rec.ids[face];
        if(!patches.has(id)) patches.set(id,[]);
        patches.get(id).push(item);
        buckets.get(bucket).push(item);
      }
    }
    if(bounds[axis]<mid-eps && bounds[axis+3]>mid+eps || Math.abs(middle(bounds,axis)-mid)<eps) return {};
    const b=[],lo=[],hi=[];
    for(const {part,n,ids} of records.values()) {
      for(let face=0;face<n;face++) {
        triangle(part,face,b,false);
        if(b[9]<bounds[0]-eps || b[9]>bounds[3]+eps ||
           b[10]<bounds[1]-eps || b[10]>bounds[4]+eps ||
           b[11]<bounds[2]-eps || b[11]>bounds[5]+eps ||
           (b[axis+9]-mid)*(middle(bounds,axis)-mid)<=0) continue;
        for(let i=0;i<3;i++) {
          lo[i]=Math.floor((b[9+i]-box[i]-eps)/cell);
          hi[i]=Math.floor((b[9+i]-box[i]+eps)/cell);
        }
        let found;
        for(let x=lo[0];x<=hi[0];x++) for(let y=lo[1];y<=hi[1];y++) for(let z=lo[2];z<=hi[2];z++) {
          const bin=buckets.get(key(x,y,z));
          if(!bin) continue;
          if((budget-=bin.length)<0) return {};
          for(const src of bin) if(matches(src.a,b)) {
            if(found) {found.ambiguous=true; src.ambiguous=true;}
            if(src.part) src.ambiguous=true;
            src.part=part; src.face=face; src.target=ids[face];
            found=src;
          }
        }
      }
    }
    const output=[];
    for(const [id,patch] of patches) {
      const hits=patch.filter(x=>x.part && !x.ambiguous);
      if(!hits.length) continue;
      const target=all[hits[0].target];
      for(const hit of hits) output.push({part:hit.part,faces:[hit.face]});
      // Some exporters triangulate the very same four corners along the
      // other diagonal. Only close this gap within a fully selected island
      // and an otherwise one-to-one counterpart, never for a partial pick.
      if(hits.length+2!==patch.length || patch.length!==all[id].faces.length ||
         target.faces.length!==patch.length || patch.some(x=>x.ambiguous) ||
         hits.some(x=>x.target!==target.id)) continue;
      const used=new Set(hits.map(x=>x.face)), rest=target.faces.filter(i=>!used.has(i));
      const corners=[];
      function quad(arrays) {
        const diagonal=[];
        const seen=new Set();
        for(const t of arrays) {
          const tri=new Set();
          for(let j=0;j<9;j+=3) {
            let i=corners.findIndex(v=>v.every((x,k)=>Math.abs(x-t[j+k])<=eps));
            if(i<0) i=corners.push(t.slice(j,j+3))-1;
            if(seen.has(i)) diagonal.push(i);
            seen.add(i);
            tri.add(i);
          }
          if(tri.size!==3) return null;
        }
        return seen.size===4?diagonal:null;
      }
      const first=quad(patch.filter(x=>!x.part).map(x=>x.a));
      const second=quad(rest.map(face=>{const t=[]; triangle(target.part,face,t,false); return t;}));
      if(first && second && corners.length===4 && !first.some(i=>second.includes(i)))
        output.push({part:target.part,faces:rest});
    }
    return selection(output);
  }

  function create(model) {
    const records=new Map(), all=[], box=empty();
    let vertices=0, triangles=0, ready, groups;
    for(const part of model.parts) {
      const n=part.indices.length/3, count=part.positions.length/3;
      if(!Number.isInteger(n)||!Number.isInteger(count)||!n||!count||records.has(part.id)) ready=false;
      records.set(part.id,{part,n});
      triangles+=n; vertices+=count;
      if(part.bounds) extend(box,part.bounds,0,3);
      else for(let i=0;i<part.positions.length;i+=3) extend(box,part.positions,i);
    }
    const size=span(box);
    function build() {
      if(ready!==undefined) return ready;
      ready=false;
      if(!(size>0) || !box.every(Number.isFinite) || vertices>maxVertices || triangles>maxFaces) return false;
      // Approximately 0.1 mm for a metre-scale vehicle, preserving the same
      // resolution for an asset authored in centimetres or millimetres.
      const scale=10000/10**Math.floor(Math.log10(size));
      const offset=box.slice(0,3).map(x=>Math.round(x*scale));
      const key=(x,y,z)=>((Math.round(x*scale)-offset[0])*131072+
        Math.round(y*scale)-offset[1])*131072+Math.round(z*scale)-offset[2];
      const points=new Map();
      for(const rec of records.values()) if(!topology(rec,all,points,key)) return false;
      ready=true;
      return true;
    }
    function joined() {
      if(!build()) return false;
      if(groups===undefined) {
        groups=joinIslands(all,vertices,triangles);
        for(const rec of records.values()) delete rec.welded;
      }
      return !!groups;
    }
    function pick(id,face,mode) {
      const rec=records.get(id);
      if(!rec||!Number.isInteger(face)||face<0||face>=rec.n) return {};
      if(mode==="face") return {[id]:[face]};
      if(!build()) return {};
      const item=all[rec.ids[face]];
      if(mode==="island") return selection([item]);
      if(mode==="joined") return joined()?selection(item.group.items):{};
      if(mode==="smooth") {
        const ids=smooth(rec);
        return {[id]:item.faces.filter(i=>ids[i]===ids[face])};
      }
      return {};
    }
    function decode(input) {
      if(!input||typeof input!=="object"||Array.isArray(input)) return [];
      const sets=[];
      for(const [id,faces] of Object.entries(input)) {
        const rec=records.get(id);
        if(!rec||!Array.isArray(faces)||faces.length>maxFaces) return [];
        if(!faces.length) continue;
        const unique=new Set(faces);
        for(const face of unique) if(!Number.isInteger(face)||face<0||face>=rec.n) return [];
        sets.push({part:rec.part,rec,faces:[...unique]});
      }
      return sets;
    }
    return {pick,
      // Share the exact seam-aware topology with the large-part classifier.
      // Expose only read-only face lists, never the index's mutable records.
      islands() {return build()?all.map(({id,part,box,faces})=>({id,part,box,faces})):null;},
      joinedIds() {return joined()?groups.map(g=>g.items.map(x=>x.id)):[];},
      patches(id) {const rec=records.get(id);return rec&&build()?{labels:smooth(rec),weld:rec.exact}:null;},
      // Distance from a bounded sample of a trim piece to the actual skin,
      // in source units. An isolated outlier cannot connect two panels.
      distances(item,targets,radius,budget) {
        const box=empty(),sample=[],{indices:f,positions:p}=item.part;
        for(let j=0;j<item.faces.length;j+=Math.ceil(item.faces.length/48)){
          const k=f[3*item.faces[j]+(j%3)]*3;
          extend(box,p,k);sample.push(p[k],p[k+1],p[k+2]);
        }
        return clearance(sample,box,targets,radius,budget,false,true);
      },
      nearby(input) {return joined()?attachments(decode(input),groups,box):{};},
      mirror(input,front="+Z") {return build()?reflect(decode(input),records,all,box,front):{};},
      doors(front="+Z",useAlpha=false) {return doorCandidates(joined()?groups:[],box,front,useAlpha);}
    };
  }
  M.regions={index(model) {
    if(!cache.has(model)) cache.set(model,create(model));
    return cache.get(model);
  }};
})();
