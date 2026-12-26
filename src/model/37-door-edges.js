// Optional door returns. Work in vehicle axes, but keep the original vertices
// on both attachment lines. Never close a window slot or cap an entire hole.
(()=>{
  'use strict';
  const M=globalThis.VW.model,{min,max,abs}=Math;
  const axes={'+Z':[-1,3,2],'-Z':[1,-3,2],'+X':[3,1,2],'-X':[-3,-1,2]};
  const diff=(a,b)=>a.map((x,i)=>x-b[i]);
  const length=a=>Math.hypot(...a);
  const blend=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t);
  const along=(v,j)=>v[j+3]-v[j];
  const midpoint=(v,j)=>(v[j]+v[j+3])*.5;
  function space(model,front){
    const a=axes[front],b=model.bounds;
    if(!Array.isArray(a)||!b)return;
    const axis=a.map(k=>abs(k)-1),origin=axis.map(j=>midpoint(b,j)),dim=axis.map(j=>along(b,j));
    if(!dim.every(x=>Number.isFinite(x)&&x>0))return;
    function point(v,offset=0){return axis.map((j,k)=>(v[j+offset]-origin[k])*Math.sign(a[k]))}
    function local(q){
      const v=[];
      for(const [k,j] of axis.entries())v[j]=q[k]*Math.sign(a[k])+origin[k];
      return v;
    }
    function bounds(p){
      const x=point(p.bounds),y=point(p.bounds,3);
      return x.map((v,k)=>min(v,y[k])).concat(x.map((v,k)=>max(v,y[k])));
    }
    return {point,local,dim,bounds};
  }
  // Weld only coincident endpoints, including duplicated texture coordinates.
  // Count incidence on the *whole* door. A return in a different primitive
  // must still cancel the corresponding outer and inner boundary edges.
  function openEdges(rows,o,panels){
    const refs=new Map(),code=new Map(),perimeter=new Map(),unit=max(...o.dim)*1e-6;
    let n=0;
    for(const {p} of rows){
      const verts=new Map(),ids=p.indices;
      refs.set(p,verts);
      function vertex(i){
        if(!verts.has(i)){
          const v=o.point(p.positions,3*i);
          const key=v.map(x=>Math.round(x/unit)).join(',');
          if(!code.has(key))code.set(key,{v,id:++n});
          verts.set(i,code.get(key));
        }
        return verts.get(i);
      }
      for(let i=0;i<ids.length;i+=3){
        const q=[vertex(ids[i]),vertex(ids[i+1]),vertex(ids[i+2])];
        if(q[0]===q[1]||q[1]===q[2]||q[2]===q[0])continue;
        for(let j=0;j<3;j++){
          const a=q[j],b=q[(j+1)%3],key=min(a.id,b.id)*1000000+max(a.id,b.id);
          perimeter.set(key,perimeter.has(key)?null:{a,b,p});
        }
      }
    }
    const free=[...perimeter.values()].filter(Boolean);
    // A thin folded lip can have its own material. Transfer ownership only
    // across a welded transverse edge, never to a nearby disconnected trim.
    for(const panel of panels){
      const roots=new Set(refs.get(panel.p).values()),reached=new Set();
      for(const {p} of rows)if(!panels.some(row=>row.p===p)){
        const ids=p.indices;
        for(let i=0;i<ids.length;i+=3){
          const tri=[0,1,2].map(j=>refs.get(p).get(ids[i+j]));
          for(const x of tri)if(roots.has(x))for(const y of tri)if(!roots.has(y)){
            const d=diff(x.v,y.v);
            if(abs(d[0])<o.dim[0]*.045&&abs(d[0])>.85*length(d))reached.add(y);
          }
        }
      }
      for(const e of free)if(reached.has(e.a)&&reached.has(e.b)&&!panels.some(row=>row.p===e.p)){
        e.owner=e.owner?null:panel.p;
      }
    }
    return free;
  }
  const definitions=[['rear',1,-1],['front',1,1],['bottom',2,-1]];
  // Find a single monotone open chain on the requested side, independently
  // on each layer. Short edges of holes, bolt slots and recessed handles fail.
  function line(edges,row,k,sign,ref){
    const {b,p}=row,j=3-k,tip=b[k+(sign>0?3:0)],span=min(along(b,j),ref);
    const chain=new Map(),prev=new Set();
    for(const e of edges){
      if((e.owner||e.p)!==p)continue;
      let {a,b:c}=e;
      if(a.v[j]>c.v[j])[a,c]=[c,a];
      const d=diff(c.v,a.v);
      if(d[j]<length(d)*.59||max(abs(a.v[k]-tip),abs(c.v[k]-tip))>along(b,k)*(k===2 ? .08 : .24))continue;
      if(chain.has(a)||prev.has(c))return;
      chain.set(a,c);prev.add(c);
    }
    const choices=[];
    for(let start of chain.keys())if(!prev.has(start)){
      const path=[start.v];
      for(let next=chain.get(start);next;next=chain.get(next))path.push(next.v);
      if(path.at(-1)[j]-path[0][j]>=span*.62&&path.length<=1024)choices.push(path);
    }
    if(choices.length===1)return choices[0];
  }
  // Follow the two boundary polylines at their own sampling densities.
  // Recess the centre of the return towards its door so adjacent doors never
  // get a pair of coincident faces at their common seam.
  function strip(outer,inner,k,sign,side,o,recess){
    const j=3-k,low=a=>a[0][j],high=a=>a.at(-1)[j],span=a=>high(a)-low(a);
    const d=max(span(outer),span(inner));
    if(min(high(outer),high(inner))-max(low(outer),low(inner))<d*.68||
      max(abs(low(outer)-low(inner)),abs(high(outer)-high(inner)))>.23*d)return;
    function sample(path){
      const ts=path.map(v=>(v[j]-low(path))/span(path));
      let index=0;
      return {ts,at(t){
        while(index+2<ts.length&&ts[index+1]<t)index++;
        return blend(path[index],path[index+1],(t-ts[index])/(ts[index+1]-ts[index]));
      }};
    }
    const a=sample(outer),b=sample(inner),ts=[0],mid=[];
    for(const t of [...a.ts,...b.ts,.5].sort((v,w)=>v-w))
      if(t-ts.at(-1)>.002&&t<.998)ts.push(t);
    ts.push(1);
    for(const t of ts){
      const u=a.at(t),v=b.at(t),thick=(u[0]-v[0])*side;
      if(!(thick>o.dim[0]*.008&&thick<o.dim[0]*.18)||
        abs(u[k]-v[k])>thick*1.65+.035*d)return;
      const q=blend(u,v,.5);
      if(recess)q[k]-=sign*min(thick*.1,d*.009)*min(1,t*5,(1-t)*5);
      mid.push(q);
    }
    const verts=[...outer,...mid,...inner],indices=[];
    function triangle(x,y,z){
      const u=diff(verts[y],verts[x]),v=diff(verts[z],verts[x]);
      const normal=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
      if(!(abs(normal[k])>length(normal)*.13))return false;
      if(normal[k]*sign>0)indices.push(x,y,z);else indices.push(x,z,y);
      return true;
    }
    function join(s,t,x,y){
      let l=0,r=0,orientation;
      while(l<s.length-1||r<t.length-1){
        const advance=r===t.length-1||l<s.length-1&&s[l]+s[l+1]<=t[r]+t[r+1];
        const left=x+l,right=y+r,next=advance?x+(++l):y+(++r);
        if(!triangle(left,right,next))return false;
        const winding=indices.at(-1)===next;
        if(orientation!=null&&orientation!==winding)return false;
        orientation=winding;
      }
      return true;
    }
    if(!join(a.ts,ts,0,outer.length)||!join(ts,b.ts,outer.length,outer.length+mid.length))return;
    return {positions:Float32Array.from(verts.flatMap(o.local)),indices:Uint16Array.from(indices)};
  }
  // Materials can use different tessellation densities. A long edge of an
  // existing wall need not match any one segment of a skin exactly. Reject
  // even a partial wall between the two free paths before adding a strip.
  function occupied(rows,o,a,b,k){
    const j=3-k,lo=max(a[0][j],b[0][j]),hi=min(a.at(-1)[j],b.at(-1)[j]);
    function at(path,t){
      let l=0,r=path.length-1;
      while(r>l+1){
        const c=(l+r)>>1;
        if(path[c][j]<t)l=c;else r=c;
      }
      return blend(path[l],path[r],(t-path[l][j])/(path[r][j]-path[l][j]));
    }
    for(const {p,b:box} of rows){
      if(box[j+3]<=lo||box[j]>=hi)continue;
      const ids=p.indices;
      for(let i=0;i<ids.length;i+=3){
        const [x,y,z]=[0,1,2].map(n=>o.point(p.positions,3*ids[i+n]));
        const t=(x[j]+y[j]+z[j])/3;
        if(t<=lo||t>=hi)continue;
        const v=diff(y,x),w=diff(z,x);
        const cross=abs(v[0]*w[j]-v[j]*w[0]);
        if(cross<1e-12||cross<=abs(v[k]*w[j]-v[j]*w[k]))continue;
        const u=at(a,t),s=at(b,t),width=s[0]-u[0];
        const ratio=((x[0]+y[0]+z[0])/3-u[0])/width;
        if(ratio>.03&&ratio<.97&&abs((x[k]+y[k]+z[k])/3-(u[k]+ratio*(s[k]-u[k])))<abs(width)*.15)return true;
      }
    }
    return false;
  }
  function broad({p,b},o){
    const minimum=.32*along(b,1)*along(b,2);
    let twice=0;
    const ids=p.indices;
    for(let i=0;i<ids.length;i+=3){
      const [[,a,c],[,d,e],[,f,g]]=[0,1,2].map(j=>o.point(p.positions,3*ids[i+j]));
      twice+=abs((d-a)*(g-c)-(f-a)*(e-c));
      if(twice>=2*minimum)return true;
    }
    return false;
  }
  function inspect(rows,link,o,paired){
    const [w,l,h]=o.dim;
    if(rows.reduce((sum,i)=>sum+i.p.indices.length,0)>450000)return [];
    const panels=rows.filter(({p,b})=>!p.auxiliaryDoor&&b[0]*b[3]>0&&abs(midpoint(b,0))>.23*w&&
      along(b,1)>.115*l&&along(b,2)>.19*h&&along(b,0)<.21*w&&broad({p,b},o));
    if(panels.length!==2)return [];
    panels.sort((a,b)=>abs(midpoint(b.b,0))-abs(midpoint(a.b,0)));
    const [outer,inner]=panels,side=Math.sign(outer.b[0]);
    if(side*inner.b[0]<=0||outer.p.role==='内饰')return [];
    for(const j of [1,2]){
      const a=outer.b,b=inner.b;
      if(min(a[j+3],b[j+3])-max(a[j],b[j])<.56*max(along(a,j),along(b,j)))return [];
    }
    const edges=openEdges(rows,o,panels),plans=[];
    for(const [edge,k,sign] of definitions){
      const ref=along(outer.b,3-k),a=line(edges,outer,k,sign,ref),b=line(edges,inner,k,sign,ref);
      if(!a||!b)continue;
      const result=strip(a,b,k,sign,side,o,paired&&k===1&&edge===(link.endsWith('_f')?'rear':'front'));
      if(result&&!occupied(rows,o,a,b,k))plans.push({link,id:outer.p.id,innerId:inner.p.id,edge,...result});
    }
    return plans;
  }
  M.doorEdgePlans=(model,spec={})=>{
    if(!model?.parts?.length)return [];
    const o=space(model,spec.front??spec.grouping?.front??'+Z');
    if(!o)return [];
    const groups=new Map();
    for(const p of model.parts){
      const link=spec.bindings?.[p.id]??p.link;
      if(!/^door_[dp]side_[fr]$/.test(link)||p.role==='玻璃'||p.alphaMode==='BLEND'||p.alpha<.7||
         !p.indices?.length||!p.positions?.length||!p.bounds)continue;
      if(!groups.has(link))groups.set(link,[]);
      groups.get(link).push({p,b:o.bounds(p)});
    }
    return [...groups].flatMap(([link,rows])=>inspect(rows,link,o,groups.has(link.slice(0,-1)+(link.endsWith('_f')?'r':'f'))));
  };
  M.doorEdgeLiningColor=(model,plans=[])=>{
    const ids=new Set(plans.map(p=>p.innerId)),colors=new Set();
    for(const p of model.parts)if(ids.has(p.id)){
      if(p.imageIndex!=null||p.textures?.base||!/^#[0-9a-f]{6}$/i.test(p.color))return null;
      colors.add(p.color.toLowerCase());
    }
    return colors.size===1?[...colors][0]:null;
  };
})();
