// Non-destructive helpers. Persist the same triangle IDs and barycentric clips
// as the area tool. No vertex or material from the import is ever rewritten.
(()=>{
  'use strict';
  const V=globalThis.VW,t=(a,b)=>V.i18n?.locale==='en'?b:a;
  const tri=(p,i)=>[0,1,2].map(j=>Array.from(p.positions.subarray(3*p.indices[i*3+j],3*p.indices[i*3+j]+3)));
  const mid=points=>[0,1,2].map(k=>points.reduce((sum,q)=>sum+q[k],0)/points.length);
  const fail=(zh,en)=>{throw Error(t(zh,en))};
  const limit=12000;
  function connected(p,seed){
    // Weld seams geometrically, but require a common edge (not just a point).
    const n=p.indices.length/3;
    if(!Number.isInteger(seed)||seed<0||seed>=n||n>250000)
      fail('请放大后圈选此区域。','Zoom in and outline this region instead.');
    const same=new Map(),index=new Uint32Array(p.positions.length/3);
    for(let i=0;i<index.length;i++){
      const k=[0,1,2].map(j=>Math.round(p.positions[i*3+j]*1e6)).join(',');
      if(!same.has(k))same.set(k,same.size);
      index[i]=same.get(k);
    }
    const roots=new Uint32Array(n),edges=new Map();
    const find=i=>{while(roots[i]!==i){roots[i]=roots[roots[i]];i=roots[i]}return i};
    for(let i=0;i<n;i++){
      roots[i]=i;
      for(let j=0;j<3;j++){
        const a=index[p.indices[3*i+j]],b=index[p.indices[3*i+(j+1)%3]];
        if(a===b)continue;
        const key=Math.min(a,b)*index.length+Math.max(a,b),old=edges.get(key);
        if(old===undefined)edges.set(key,i);else roots[find(i)]=find(old);
      }
    }
    const root=find(seed);
    return i=>find(i)===root;
  }
  const tile=(n,wrap)=>wrap===33071?Math.max(0,Math.min(1,n)):
    wrap===33648?1-Math.abs(((n%2)+2)%2-1):n-Math.floor(n);
  async function emissive(model,p){
    const data=p.textures?.emission;
    if(!data?.uv)fail('此零件没有带 UV 的自发光贴图。','This part has no emissive map with UVs.');
    const img=await createImageBitmap(V.model.image(model,data.imageIndex),{premultiplyAlpha:'none',colorSpaceConversion:'none'});
    const canvas=document.createElement('canvas'),scale=Math.min(1,1024/Math.max(img.width,img.height));
    const w=canvas.width=Math.max(1,Math.round(img.width*scale)),h=canvas.height=Math.max(1,Math.round(img.height*scale));
    const c=canvas.getContext('2d',{willReadFrequently:true});
    try{c.drawImage(img,0,0,w,h)}finally{img.close()}
    const pixels=c.getImageData(0,0,w,h).data;
    return i=>{
      let u=0,v=0;
      for(let j=0;j<3;j++){const a=2*p.indices[3*i+j];u+=data.uv[a];v+=data.uv[a+1]}
      const x=Math.min(w-1,Math.floor(tile(u/3,data.wrapS)*w)),y=Math.min(h-1,Math.floor(tile(v/3,data.wrapT)*h));
      const k=(y*w+x)*4;
      return Math.max(pixels[k],pixels[k+1],pixels[k+2])*pixels[k+3]>32*255;
    };
  }
  function direction(coords,name){
    const a=coords.local([0,/^(?:headlight|drlight|indicator_[lr]f)/.test(name)?1:-1,0]),b=coords.local([0,0,0]);
    const d=a.map((v,k)=>v-b[k]);return d.map(x=>x/Math.hypot(...d));
  }
  // Keep source triangle IDs stable. A split primitive can still contain a
  // window, trim or other bodywork that must continue to occlude picks.
  function coverMask(model,covers){
    const skip=new Map(),byId=new Map(model.parts.map(p=>[p.id,p]));
    const key=(a,i)=>[a[i],a[i+1],a[i+2]].sort((x,y)=>x-y).join('/');
    for(const {sourceId,remainingIndices:rest} of covers){
      if(!byId.has(sourceId)||skip.has(sourceId))continue;
      if(!rest?.length){skip.set(sourceId,true);continue}
      const {indices}=byId.get(sourceId),keep=new Set(),mask=new Uint8Array(indices.length/3);
      for(let i=0;i<rest.length;i+=3)keep.add(key(rest,i));
      for(let i=0;i<indices.length;i+=3)if(!keep.has(key(indices,i)))mask[i/3]=1;
      skip.set(sourceId,mask);
    }
    return skip;
  }
  function patch(model,coords,name,parts,filter,skipFaces){
    const view=direction(coords,name),rows=[],sign=/_l[rf]?$/.test(name)?-1:1;
    const end=/^(?:headlight|drlight|indicator_[lr]f)/.test(name)?1:-1;
    let n=0;
    for(const part of parts){
      const faces=[],count=part.indices.length/3,skip=skipFaces?.get(part.id);
      if(skip===true)continue;
      for(let i=0;i<count;i++){
        if(skip?.[i]||filter&&!filter(i))continue;
        const [x,y]=coords.convert(mid(tri(part,i)));
        if(sign*x<0||end*y<0)continue;
        if(++n>limit)fail('选区过大，请改用圈选或分段选择。','Area too large. Select a smaller region.');
        faces.push(i);
      }
      if(faces.length)rows.push({id:part.id,count,faces,edges:[]});
    }
    if(!rows.length)fail('所选灯位一侧没有匹配的面，请核对左右和车头朝向。','No matching faces on this corner. Check the side and front axis.');
    return {view,parts:rows};
  }
  async function fromPick(model,coords,name,id,face,mode,skipFaces){
    const p=model.parts.find(p=>p.id===id);
    if(!p)fail('零件已更改。','Part changed.');
    const parts=mode==='material'&&p.materialIndex!=null?model.parts.filter(q=>q.materialIndex===p.materialIndex):[p];
    const filter=mode==='connected'?connected(p,face):mode==='emission'?await emissive(model,p):null;
    return patch(model,coords,name,parts,filter,skipFaces);
  }
  function daylight(model,coords,name,settings,skipFaces){
    const parts=model.parts.filter(p=>!['exclude','cover','housing'].includes(settings?.parts?.[p.id])&&/(?:^|[^a-z])drl(?:[^a-z]|$)|dr[ _-]?light|day(?:time)?[ _-]?(?:running|light)|日行|日间行车/i.test(p.name+' '+p.material)
      &&!/lens|glass|case|cover|housing|灯罩|灯壳|透镜/i.test(p.name+' '+p.material));
    if(!parts.length)return null;
    try{return patch(model,coords,name,parts,null,skipFaces)}catch{return null}
  }
  // A mirror is accepted only when all three target corners are coincident
  // within tolerance. A failed match never overwrites an opposite selection.
  function mirror(model,coords,patches){
    const point=p=>coords.convert(p),flip=([x,y,z])=>[-x,y,z];
    const reflect=p=>coords.local(flip(point(p))),origin=reflect([0,0,0]);
    const unit=V.model.cuts.unit,cell=.003;
    const byId=new Map(model.parts.map(p=>[p.id,p]));
    const bins=new Map(),targets=[],lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
    const originLocal=coords.local([0,0,0]);
    const pad=Math.hypot(...coords.local([cell,0,0]).map((x,i)=>x-originLocal[i]));
    const floor=q=>q.map(v=>Math.floor(v/cell));
    for(const piece of patches)for(const row of piece.parts){
      const p=byId.get(row.id);
      for(const i of [...row.faces,...row.edges.map(e=>e[0])]){
        const a=tri(p,i).map(point).map(flip),target={p,i,a};
        const centre=mid(a),q=coords.local(centre);
        for(let j=0;j<3;j++){
          lo[j]=Math.min(lo[j],q[j]-pad);
          hi[j]=Math.max(hi[j],q[j]+pad);
        }
        const [x,y,z]=floor(centre);
        for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dz=-1;dz<=1;dz++){
          const key=[x+dx,y+dy,z+dz].join(',');
          if(!bins.has(key))bins.set(key,[]);
          bins.get(key).push(target);
        }
        targets.push(target);
      }
    }
    const order=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
    let work=0;
    for(const p of model.parts)for(let i=0;i<p.indices.length/3;i++){
      // Cull in original model space first. Full-body GLBs often have
      // hundreds of thousands of faces far outside the opposite light.
      const pos=p.positions,j=i*3,u=3*p.indices[j],v1=3*p.indices[j+1],w=3*p.indices[j+2];
      const x=(pos[u]+pos[v1]+pos[w])/3;
      if(x<lo[0]||x>hi[0])continue;
      const y=(pos[u+1]+pos[v1+1]+pos[w+1])/3;
      if(y<lo[1]||y>hi[1])continue;
      const z=(pos[u+2]+pos[v1+2]+pos[w+2])/3;
      if(z<lo[2]||z>hi[2])continue;
      const candidates=bins.get(floor(point([x,y,z])).join(','));
      if(!candidates)continue;
      const v=tri(p,i).map(point);
      for(const a of candidates){
        if(++work>2000000)fail('匹配过于复杂，请在对侧圈选。','Too many matches. Draw on the opposite side.');
        if(a.p===p&&i===a.i)continue;
        for(const perm of order){
          let sum=0;
          for(let j=0;j<3;j++){
            const q=v[perm[j]],s=a.a[j],d=(q[0]-s[0])**2+(q[1]-s[1])**2+(q[2]-s[2])**2;
            if(d>cell*cell){sum=Infinity;break}
            sum+=d;
          }
          if(!Number.isFinite(sum))continue;
          if(p.material!==a.p.material)sum+=cell*cell*4;
          if(sum<(a.best??Infinity))Object.assign(a,{best:sum,other:p,index:i,perm});
        }
      }
    }
    // A symmetric quad may have been cut along the other diagonal. Accept
    // a whole-face selection only if its vertices and total area agree.
    function matchFaces(group){
      const pointKey=v=>v.map(x=>Math.round(x*10000)).join('/');
      const vertices=new Set(group.flatMap(t=>t.a.map(pointKey)));
      const size=([a,b,c])=>{
        const [x,y,z]=b.map((v,i)=>v-a[i]),[u,v,w]=c.map((v,i)=>v-a[i]);
        return Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u);
      };
      const area=group.reduce((n,t)=>n+size(t.a),0),out=[];
      for(const p of model.parts){
        if(p.material!==group[0].p.material)continue;
        const indices=new Set();
        for(let i=0;i<p.positions.length;i+=3){
          if(vertices.has(pointKey(point(Array.from(p.positions.subarray(i,i+3))))))indices.add(i/3);
        }
        if(indices.size<3)continue;
        const faces=[],seen=new Set();let n=0;
        for(let i=0;i<p.indices.length;i+=3){
          if(!indices.has(p.indices[i])||!indices.has(p.indices[i+1])||!indices.has(p.indices[i+2]))continue;
          const triPoints=tri(p,i/3).map(point);
          n+=size(triPoints);faces.push(i/3);
          for(const v of triPoints)seen.add(pointKey(v));
        }
        if(faces.length&&seen.size===vertices.size&&Math.abs(n-area)<Math.max(.000001,area*.002))out.push({p,faces});
      }
      return out.length===1?out[0]:null;
    }
    let at=0;
    return patches.map(piece=>{
      const rows=new Map(),view=reflect(piece.view).map((x,i)=>x-origin[i]);
      for(const row of piece.parts){
        const selected=targets.slice(at,at+row.faces.length);
        if(!row.edges.length&&selected.some(r=>!r.other)){
          const match=matchFaces(selected);
          if(match){
            const {p,faces}=match;
            if(!rows.has(p))rows.set(p,{id:p.id,count:p.indices.length/3,faces:[],edges:[]});
            rows.get(p).faces.push(...faces);at+=selected.length;
            continue;
          }
        }
        for(const edge of [...row.faces.map(i=>[i]),...row.edges]){
        const {other:p,index,perm}=targets[at++];
        if(!p)fail('对侧网格不对称，请单独圈选。','The opposite mesh is asymmetric. Draw its area separately.');
        if(!rows.has(p))rows.set(p,{id:p.id,count:p.indices.length/3,faces:[],edges:[]});
        const out=rows.get(p);
        if(!edge[1])out.faces.push(index);
        else{
          const a=edge[1],b=[];
          for(let i=0;i<a.length;i+=2){
            const weights=[unit-a[i]-a[i+1],a[i],a[i+1]];
            b.push(weights[perm.indexOf(1)],weights[perm.indexOf(2)]);
          }
          out.edges.push([index,b]);
        }
        }
      }
      return {view,parts:[...rows.values()]};
    });
  }
  V.ui.lightSelection={fromPick,mirror,daylight,coverMask};
})();
