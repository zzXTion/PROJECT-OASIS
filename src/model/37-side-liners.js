// Recover an inner door card only if the window reveals connect it to both panes.
(()=>{
  'use strict';
  const M=globalThis.VW.model,{min,max,abs}=Math;
  const glass=i=>i.part.role==='玻璃'||i.part.alphaMode==='BLEND'&&i.part.alpha<.7;
  const points=(i,f,o)=>[0,1,2].map(k=>o.point(i.part,i.part.indices[3*f+k]));
  // Keep only real boundary edges. A shared vertex or interior diagonal is
  // insufficient evidence, even when two projected outlines coincide.
  function boundary(i,o){
    const edges=new Map();
    for(const f of i.faces){
      const p=points(i,f,o),v=p.map(q=>q.map(x=>Math.round(x*1e6)).join(','));
      for(let a=0;a<3;a++){
        const b=(a+1)%3;
        if(v[a]===v[b])continue;
        const key=v[a]<v[b]?v[a]+'|'+v[b]:v[b]+'|'+v[a];
        edges.set(key,edges.has(key)?0:Math.hypot(...p[a].map((x,k)=>(x-p[b][k])*o.dim[k])));
      }
    }
    for(const [k,v] of edges)if(!v)edges.delete(k);
    return edges;
  }
  function shared(edges,other){
    let length=0;
    for(const [key,d] of edges)if(other.has(key))length+=d;
    return length;
  }
  M.sideLiners=({items,o,owned,side,front,rear,divider,piece})=>{
    const cuts=new Map(),doors=[front,rear],keys=['door_'+side+'f','door_'+side+'r'];
    const same=i=>side==='l'?i.b[3]<0:i.b[0]>0;
    if(doors.some((i,j)=>!i||!same(i)||owned.get(i)!==keys[j]))return cuts;
    const h=min(front.d[2],rear.d[2]),width=min(abs(front.c[0]),abs(rear.c[0]));
    const thickness=h*o.dim[2]/o.dim[0],base=min(front.b[2],rear.b[2]),belt=max(front.b[5],rear.b[5]);
    const boards=items.filter(i=>!owned.has(i)&&same(i)&&!glass(i)&&
      i.b[1]<rear.c[1]&&i.b[4]>front.c[1]&&i.b[1]>=rear.b[1]&&i.b[4]<=front.b[4]&&
      abs(i.b[2]-base)<h*.2&&abs(i.b[5]-belt)<h*.2&&i.d[0]<thickness*.18&&
      abs(i.c[0])<width&&abs(i.c[0])>width*.65);
    if(boards.length!==1)return cuts;
    const board=boards[0],panes=doors.map((door,j)=>items.filter(i=>owned.get(i)===keys[j]&&same(i)&&glass(i)&&
      i.d[1]>.24*door.d[1]&&i.d[2]>.3*h&&i.c[2]>belt&&abs(i.b[2]-belt)<.2*h));
    if(panes.some(group=>!group.length))return cuts;
    const rims=panes.map(group=>new Set(group.flatMap(i=>[...boundary(i,o).keys()])));
    const low=min(...panes.flat().map(i=>i.b[2])),high=max(...panes.flat().map(i=>i.b[5]));
    const groups=new Map(),area=[0,0],bridge=[new Set(),new Set()],crossings=[];
    // A vertex on the seam belongs to either incident triangle. Only a
    // strict sign change needs a new edge. Use vehicle-relative tolerances.
    const offsets=p=>p.map(([,y,z])=>{
      const d=y-divider(z);
      return abs(d)<=1e-7?0:d;
    });
    const end=d=>d.every(v=>v>=0)?0:d.every(v=>v<=0)?1:2;
    const mark=(i,f,j)=>{
      if(!groups.has(i))groups.set(i,new Map());
      groups.get(i).set(f,j);
    };
    for(const f of board.faces){
      const p=points(board,f,o),dist=offsets(p),j=end(dist),[[,a,b],[,c,d],[,e,g]]=p;
      const size=abs((c-a)*(g-b)-(d-b)*(e-a))*.5;
      if(j!==2){area[j]+=size;mark(board,f,j);continue}
      // Measure the two *clipped* areas. Sparse cards may consist entirely
      // of crossing triangles, so counting only whole faces is misleading.
      if(crossings.length>=16000)return cuts;
      const row=[f,...keys,...dist],sides=M.cuts.linerTriangles(row);
      crossings.push(row);
      for(const [k,pts] of sides.entries())for(let n=0;n<pts.length;n+=6){
        const [x,y,u,v,r,s]=pts.slice(n,n+6);
        area[k]+=size*((u-x)*(s-y)-(v-y)*(r-x))/M.cuts.unit**2;
      }
      // This label reserves the original face number only. Restoration
      // substitutes both clipped polygons in its place.
      mark(board,f,dist[0]+dist[1]+dist[2]>=0?0:1);
    }
    // A thin bounding box alone can describe disconnected trim or seat parts.
    const total=area[0]+area[1],box=board.d[1]*board.d[2];
    if(total<box*.7||total>box*1.1||min(...area)<total*.25)return cuts;
    const border=boundary(board,o);
    // A single UV island may also contain the roof, pillars and opposite side.
    // Only take a smooth patch that shares a long edge with its own pane.
    for(const i of items){
      if(i===board||owned.has(i)&&!keys.includes(owned.get(i))||glass(i)||i.b[5]<low||i.b[2]>high||
         i.b[4]<rear.b[1]||i.b[1]>front.b[4]||i.b[side==='l'?0:3]*(side==='l'?-1:1)<width*.65)continue;
      const labels=o.index.patches(i.part.id)?.labels;
      if(!labels)continue;
      const regions=new Map();
      for(const f of i.faces){
        const id=labels[f];
        if(!regions.has(id))regions.set(id,[]);
        regions.get(id).push(f);
      }
      for(const faces of regions.values()){
        const q=piece(i,faces);
        if(!same(q)||abs(q.c[0])<width*.65||abs(q.c[0])>=width||q.d[0]>thickness*.25||
           q.b[2]<low-.07*h||q.b[5]>high+.07*h||q.b[1]<rear.b[1]||q.b[4]>front.b[4])continue;
        const j=end(offsets(points(i,faces[0],o)));
        if(j===2||owned.has(i)&&owned.get(i)!==keys[j]||!faces.every(f=>end(offsets(points(i,f,o)))===j))continue;
        const edges=boundary(q,o);
        if(shared(edges,rims[j])<doors[j].d[1]*o.dim[1]*.04||shared(edges,rims[1-j]))continue;
        // A separately batched ledge must touch both boundaries itself.
        // This excludes unrelated trim that happens to border the glass.
        if(i.part!==board.part&&shared(edges,border)<=0)continue;
        for(const k of edges.keys())bridge[j].add(k);
        if(!owned.has(i))for(const f of faces)mark(i,f,j);
      }
    }
    if(doors.some((d,j)=>shared(border,bridge[j])<d.d[1]*o.dim[1]*.25))return cuts;
    // The shared-edge tests above must succeed on BOTH sides. Do not
    // commit speculative cuts if a seat or a fixed support is nearby.
    if(crossings.length){
      const labels=groups.get(board);
      if(new Set(labels.values()).size===1){
        if(board.n<2)return cuts;
        const f=crossings[0][0];
        labels.set(f,1-labels.get(f));
      }
      const plans=o.linerCuts??=new Map();
      plans.set(board.part,(plans.get(board.part)||[]).concat(crossings));
    }
    for(const [i,which] of groups){
      const split=[[],[],[]],parts=[];
      for(const f of i.faces)split[which.get(f)??2].push(f);
      for(const [j,faces] of split.entries())if(faces.length){
        const p=piece(i,faces);
        parts.push(p);
        if(j!==2)owned.set(p,keys[j]);
      }
      cuts.set(i,parts);
    }
    return cuts;
  };
})();
