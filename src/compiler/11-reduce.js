// Deterministic mesh budgets. We collapse positions in 3D cells per material
// partition, never truncate an arbitrary prefix of a triangle list.
(() => {
  "use strict";
  const C=(globalThis.VW ||= {}).compiler ||= {};
  // Compare each surviving face with its own source winding. The authored
  // normals may be smoothed or intentionally reversed, so use cross products.
  function flipped(src,a,b,c,dst,i,j,k){
    const x=src[b]-src[a],y=src[b+1]-src[a+1],z=src[b+2]-src[a+2];
    const u=src[c]-src[a],v=src[c+1]-src[a+1],w=src[c+2]-src[a+2];
    const X=dst[j]-dst[i],Y=dst[j+1]-dst[i+1],Z=dst[j+2]-dst[i+2];
    const U=dst[k]-dst[i],V=dst[k+1]-dst[i+1],W=dst[k+2]-dst[i+2];
    return (y*w-z*v)*(Y*W-Z*V)+(z*u-x*w)*(Z*U-X*W)+(x*v-y*u)*(X*V-Y*U)<0;
  }
  function cluster(section,cell,emblemEdge,trial) {
    const {positions:p,normals:n,indices:src}=section;
    const remap=new Uint32Array(p.length/3),keys=new Map();
    const counts=new Uint32Array(remap.length);
    const vertices=new Float32Array(p.length),normals=new Float32Array(n.length);
    const faces=new Uint32Array(src.length);
    // The input space is limited to four metres per axis; a cell is >= 0.25 mm.
    const rim=section.rimPlane,edge=section.lampEdge,outlet=section.outletEdge;
    const fine=(edge||outlet)&&new Map(),fineCell=Math.max(.00025,cell/8);
    const relief=emblemEdge&&new Map(),reliefCell=emblemEdge&&Math.max(.00025,cell/emblemEdge.scale);
    const wheel=section.tyreProfile;
    const sectors=trial&&Math.max(12,Math.round(2*Math.PI*wheel.radius/cell));
    let next=0,flips=0;
    for(let i=0;i<p.length;i+=3){
      // A boundary at the outer tyre plane keeps opposite sides of the
      // lip in different cells. The radial grid follows each wheel centre.
      // A separate grid around lights, exhausts and emblem backing keeps
      // their supporting surfaces from covering the visible detail.
      const local=edge?.[i/3]||outlet?.[i/3],back=emblemEdge?.mask[i/3];
      const step=back?reliefCell:local?fineCell:cell,grid=back?relief:local?fine:keys;
      // Retry folded tyre shoulders in cylindrical cells. The angular
      // seam wraps, and the grid is independent of the axle's position.
      const key=trial?
        Math.round((p[i]-wheel.center[0])/cell)*4294967296+
        Math.round(Math.hypot(p[i+1]-wheel.center[1],p[i+2]-wheel.center[2])/cell)*65536+
        Math.round((.5+Math.atan2(p[i+2]-wheel.center[2],p[i+1]-wheel.center[1])/(2*Math.PI))*sectors)%sectors:
        rim?
        Math.floor((p[i]-rim.face)*rim.side/cell)*4294967296+Math.round((p[i+1]-rim.y)/cell)*65536+Math.round((p[i+2]-rim.z)/cell):
        Math.round(p[i]/step)*4294967296+Math.round(p[i+1]/step)*65536+Math.round(p[i+2]/step);
      let idx=grid.get(key);
      if(idx===undefined){idx=next++;grid.set(key,idx);}
      remap[i/3]=idx;
      counts[idx]++;
      for(let j=0;j<3;j++){vertices[3*idx+j]+=p[i+j];normals[3*idx+j]+=n[i+j];}
    }
    if(next===remap.length)return section;
    // Collapse geometry in the existing 3D grid, but never average a texture
    // seam. Surviving corners keep their source UV and share the collapsed
    // position even when different islands require separate output vertices.
    const uv=(section.cabinFinish||section.sourceAtlas||section.emblem===true)&&section.badgeUV;
    const seams=uv||section.lampUV;
    const used=new Uint32Array(seams?remap.length:next);
    const outUV=uv&&new Float32Array(uv.length);
    // Cluster the original mesh across material boundaries, then copy the
    // selector of each surviving triangle. Splitting first would independently
    // snap adjacent surfaces and open cracks on coarse levels.
    const tags=section.cabinFaceSelectors;
    const outTags=tags&&new Uint8Array(tags.length);
    const lampUV=section.lampUV&&new Float32Array(section.lampUV.length);
    let triangleEnd=0, output=0;
    const outP=new Float32Array(3*used.length),outN=new Float32Array(3*used.length);
    function emit(k,source){
      const slot=seams?source:k;
      if(!used[slot]){
        const i=3*k,t=output*3;
        const len=Math.sqrt(normals[i]**2+normals[i+1]**2+normals[i+2]**2);
        for(let j=0;j<3;j++){
          outP[t+j]=vertices[i+j]/counts[k];
          outN[t+j]=len>1e-8?normals[i+j]/len:Number(j===2);
        }
        if(uv){outUV[2*output]=uv[2*source];outUV[2*output+1]=uv[2*source+1]}
        if(lampUV){lampUV[2*output]=section.lampUV[2*source];lampUV[2*output+1]=section.lampUV[2*source+1]}
        used[slot]=++output;
      }
      faces[triangleEnd++]=used[slot]-1;
    }
    for(let i=0;i<src.length;i+=3){
      const a=remap[src[i]],b=remap[src[i+1]],c=remap[src[i+2]];
      if(a===b||b===c||a===c)continue;
      if(tags)outTags[triangleEnd/3]=tags[i/3];
      emit(a,src[i]);emit(b,src[i+1]);emit(c,src[i+2]);
      if(wheel&&flipped(p,3*src[i],3*src[i+1],3*src[i+2],outP,
          3*faces[triangleEnd-3],3*faces[triangleEnd-2],3*faces[triangleEnd-1]))flips++;
    }
    if(!triangleEnd)return null;
    if(trial)trial.flips=flips;
    else if(flips){
      const score={flips:Infinity},retry=cluster(section,cell,emblemEdge,score);
      if(retry&&score.flips*triangleEnd<flips*retry.indices.length)return retry;
    }
    return {...section,positions:outP.slice(0,output*3),normals:outN.slice(0,output*3),
      ...(tags?{cabinFaceSelectors:outTags.slice(0,triangleEnd/3)}:{}),
      ...(uv?{badgeUV:outUV.slice(0,2*output)}:{}),...(lampUV?{lampUV:lampUV.slice(0,2*output)}:{}),indices:faces.slice(0,triangleEnd)};
  }
  const metrics=sections=>({sections,triangles:sections.reduce((t,p)=>t+p.indices.length/3,0),
    vertices:sections.reduce((t,p)=>t+p.positions.length/3,0)});
  const priority={"车灯":.65,"车标":.42,"内饰":1.6,"底盘":1.5,"车轮":1.1,"车牌":.75};
  function keepVisible(section,cell,manual=false,emblemEdge) {
    const emblem=section.emblem===true;
    if(!emblem&&section.badgeUV&&!section.cabinFinish&&!section.sourceAtlas)return section;
    const original=section.sourceRole||section.role;
    // Oversized text still needs a much finer grid than a body panel.
    const step=emblem?Math.max(.00025,cell/12):cell*(section.rimPlane ? .72 : (priority[original]||1));
    const first=cluster(section,step,emblemEdge);
    if(first)return first;
    // A slender mirror, light, glass seal or panel seam can collapse to a
    // line at normal LOD spacing. Try progressively finer cells before hiding.
    const preserve=emblem||manual||section.cabinFinish||original==="车灯"||original==="车牌"||/seat|座椅|steering[ _-]?wheel|方向盘/i.test(section.name);
    if(!preserve&&(original==="内饰"||original==="底盘"))return null;
    const reduced=cluster(section,Math.max(.00025,step*.33),emblemEdge) ||
      cluster(section,Math.max(.00025,step*.09),emblemEdge);
    if(reduced)return reduced;
    // A small instrument or a cutout legend can collapse on every coarse
    // grid. Restoring the entire high-detail sheet each time makes the
    // total face count grow as the requested detail decreases.
    if(section.cabinFinish&&section.indices.length>240){
      let fine=step*.09;
      for(let i=0;i<8&&fine>.00025;i++){
        fine=Math.max(.00025,fine/3);
        const visible=cluster(section,fine,emblemEdge);
        if(visible)return visible;
      }
    }
    return preserve||section.indices.length<=240?section:null;
  }
  // A narrow LED strip can collapse to one triangle yet still pass the
  // non-empty check. Keep small emitter meshes intact before the controls
  // divide their faces. Cut masks and relief lettering also lose entire
  // strokes this way. Reserve separate shares for the two kinds of detail.
  // Equal-sized left/right meshes share a cutoff. Large assemblies and
  // the rest of the vehicle still participate in the usual budget search.
  function retentionLimit(items,budget,maxVertices,share){
    let faces=0,vertices=0;
    for(const s of items.sort((a,b)=>a.indices.length-b.indices.length)){
      faces+=s.indices.length/3;vertices+=s.positions.length/3;
      if(faces>budget*share||vertices>maxVertices*share)return s.indices.length-1;
    }
    return Infinity;
  }
  function emblemDetails(marks,budget,maxVertices){
    const detail=new Map(),over=[];
    let limit=retentionLimit(marks,budget,maxVertices,.15);
    // Leave at least 3% for large masks when the whole collection cannot
    // fit. Otherwise the smallest labels could crowd out all other relief.
    if(limit!==Infinity)limit=retentionLimit(marks,budget,maxVertices,.12);
    let faces=budget*.15,points=maxVertices*.15;
    for(const s of marks){
      if(s.indices.length>limit){over.push(s);continue}
      detail.set(s,s);faces-=s.indices.length/3;points-=s.positions.length/3;
    }
    // Masks may have thousands of submillimetre edges. Solve their spacing
    // separately so the body's centimetre grid does not erase the lettering.
    // If a whole island vanishes, let the normal visibility retries handle it.
    let step=.00025;
    for(let n=0;over.length&&n<12;n++){
      const pieces=over.map(s=>cluster(s,step));
      if(pieces.some(p=>!p))break;
      const q=metrics(pieces),ratio=Math.max(q.triangles/faces,q.vertices/points);
      if(ratio<=1){
        over.forEach((s,i)=>detail.set(s,pieces[i]));
        break;
      }
      const unchanged=pieces.every((p,i)=>p===over[i]);
      step*=Math.max(unchanged?1.6:1.12,Math.min(2,Math.pow(ratio,.42)));
    }
    return detail;
  }
  // Raised lettering often stands less than a millimetre above its backing.
  // Keep a small patch of the same moving panel on the finer grid. Ignore
  // broad liveries and cap the scan for exports with one node per character.
  function emblemEdges(raw,marks,maxVertices){
    const masks=new Map(),zones=[];
    for(const {bounds:b,link} of marks){
      if(!b||[0,1,2].some(j=>b[j+3]-b[j]>.42))continue;
      zones.push({link,box:b.map((v,j)=>v+(j<3?-.018:.018))});
      if(zones.length===48)break;
    }
    if(!zones.length)return masks;
    let covered=0;
    for(const s of raw){
      const b=s.bounds,v=s.positions;
      if(!b||s.emblem===true||s.rimPlane||s.pane||s.lampCore||s.nativeTire)continue;
      let mask;
      for(const {link,box:q} of zones){
        if(s.link!==link||b[3]<q[0]||b[0]>q[3]||b[4]<q[1]||b[1]>q[4]||b[5]<q[2]||b[2]>q[5])continue;
        for(let j=0;j<v.length;j+=3){
          if(v[j]<q[0]||v[j]>q[3]||v[j+1]<q[1]||v[j+1]>q[4]||v[j+2]<q[2]||v[j+2]>q[5])continue;
          mask??=new Uint8Array(v.length/3);
          if(!mask[j/3]){mask[j/3]=1;covered++}
        }
      }
      if(mask)masks.set(s,{mask});
    }
    // Sparse support patches can stay near source precision. For a dense
    // backing, ease the grid toward the ordinary lamp-opening spacing.
    const scale=Math.max(8,128*Math.min(1,maxVertices*.03/Math.max(1,covered)));
    for(const region of masks.values())region.scale=scale;
    return masks;
  }
  function reduce(raw,budget,maxVertices,reference=raw){
    // Fix the grid from original topology and roles. A new manual decision,
    // hidden plate, or island must not indirectly re-mesh the opposite side.
    let probe=metrics(reference),result=reference===raw?probe:metrics(raw);
    const sourceTriangles=result.triangles;
    if(sourceTriangles&&Math.max(probe.triangles,result.triangles)<=budget&&
       Math.max(probe.vertices,result.vertices)<=maxVertices)
      return {...result,sourceTriangles,omittedSections:0};
    const limit=retentionLimit(raw.filter(s=>s.lampCore),budget,maxVertices,.05);
    const marks=raw.filter(s=>s.emblem===true);
    const details=emblemDetails(marks,budget,maxVertices),edges=emblemEdges(raw,marks,maxVertices);
    let cell=.001;
    const simplify=(s,manual=false)=>s.lampCore&&s.indices.length<=limit?s:
      details.get(s)||keepVisible(s,cell,manual,edges.get(s));
    for(let loop=0; probe.triangles>budget || probe.vertices>maxVertices; loop++){
      if(loop>=16)throw Error("当前模型无法在所选预算下完成减面，请减少细小分件。");
      const ratio=Math.max(probe.triangles/budget,probe.vertices/maxVertices);
      cell*=Math.max(1.14,Math.min(3,Math.sqrt(ratio)*1.11));
      probe=metrics(reference.map(s=>simplify(s)).filter(Boolean));
    }
    if(cell>.001){
      const cached=new Map(probe.sections.map(s=>[s.id,s]));
      result=metrics(raw.map(s=>cached.get(s.id)||simplify(s,!!(s.member||s.keep))).filter(Boolean));
    }
    // Split islands, preserved lamp faces and duplicated UV seams may take
    // the edited mesh over the reference budget. Only then increase spacing
    // on the actual visible inputs. Always start again from their original
    // vertices so small manual parts, UVs and normals do not drift on retry.
    for(let retry=0;result.triangles>budget||result.vertices>maxVertices;retry++){
      if(retry>=16)throw Error("拆分或保留的分件超出该精度层预算，请减少拆分或隐藏不需要的细节。");
      const ratio=Math.max(result.triangles/budget,result.vertices/maxVertices);
      cell*=Math.max(1.04,Math.min(3,Math.sqrt(ratio)*1.04));
      result=metrics(raw.map(s=>simplify(s,!!(s.member||s.keep||s.role==='车灯'))).filter(Boolean));
    }
    if(!result.triangles)throw Error("当前减面预算没有保留有效车身。");
    return {...result,sourceTriangles,omittedSections:raw.length-result.sections.length};
  }
  C._reduce=reduce;
})();
