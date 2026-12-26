// Last resort for anonymous, welded, four-door shells. Geometry stays immutable.
// UV islands propose skins. Paired skins, real seams and panes must agree.
(()=>{
  'use strict';
  const M=globalThis.VW.model;
  const glass=i=>i.part.role==='玻璃'||i.part.alphaMode==='BLEND'&&i.part.alpha<.7;
  const sideOf=i=>i.b[0]*i.b[3]>0?(i.c[0]<0?'l':'r'):null;
  const min=Math.min,max=Math.max,abs=Math.abs;
  function solve(items,o,previous,extras){
    if(o.cabin==='coupe'||items.length>18000)return;
    // An anonymous continuous inner wall can be mistaken for a single wide
    // door on each side. Only reconsider that pair if both are subsequently
    // proven to be liners attached to two distinct doors each.
    const prior=[...previous].filter(([,key])=>key.startsWith('door_'));
    const broad=prior.filter(([i])=>!glass(i)&&i.d[1]>.26&&i.d[2]>.24&&i.d[0]<.16).map(([i])=>i);
    if(prior.length&&(new Set(prior.map(([,k])=>k)).size!==2||
      new Set(broad.map(sideOf)).size!==2||broad.length!==2||
      prior.some(([i])=>i.part.role==='车门'||/door|车门/i.test(i.part.name||''))))return;
    const assigned=new Map(previous);
    for(const [i] of prior)assigned.delete(i);
    const seed=i=>!assigned.has(i)&&i.part.uv&&i.n>=32&&i.d[1]>.27&&i.d[2]>.24&&i.b[2]<0&&i.b[5]>-.06&&
      !glass(i)&&!['内饰','车轮','车灯','底盘'].includes(i.part.role);
    if(!items.some(seed))return;
    let budget=600000;
    const piece=(i,faces)=>{
      const p=i.part,b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
      for(const f of faces)for(let j=f*3;j<f*3+3;j++){
        const k=3*p.indices[j];
        for(let a=0;a<3;a++){const x=p.positions[k+a];b[a]=min(b[a],x);b[a+3]=max(b[a+3],x)}
      }
      return o.item(p,0,faces,b);
    };
    // A point contact never joins two surfaces. Glass can have independent
    // UV charts on the same physical pane, so only split its disconnected edges.
    function patches(i){
      const p=i.part,uv=glass(i)?null:p.uv,t=p.indices;
      if(assigned.has(i)||i.n<2||i.b[1]>.33||i.b[4]<-.33||i.b[5]<-.36||i.b[2]>.43||
        max(abs(i.b[0]),abs(i.b[3]))<.2||i.part.role==='车轮')return [i];
      if((budget-=i.n)<0||i.n>180000)return [i];
      const weld=o.index.patches(p.id)?.weld;
      if(!weld)return [i];
      const parent=Int32Array.from(i.faces,(_,j)=>j);
      function root(j){while(parent[j]!==j){parent[j]=parent[parent[j]];j=parent[j]}return j}
      const match=(a,b)=>!uv||abs(uv[a*2]-uv[b*2])<1e-6&&abs(uv[a*2+1]-uv[b*2+1])<1e-6;
      const edges=new Map();
      for(const [j,f] of i.faces.entries())for(let k=0;k<3;k++){
        let a=t[3*f+k],b=t[3*f+(k+1)%3];
        if(weld[a]===weld[b])continue;
        if(weld[a]>weld[b])[a,b]=[b,a];
        const key=weld[a]*weld.length+weld[b];
        if(!edges.has(key))edges.set(key,[]);
        const neighbors=edges.get(key);
        if(neighbors.length>16)return [i];
        for(const [c,d,r] of neighbors)if(match(a,c)&&match(b,d))parent[root(j)]=root(r);
        neighbors.push([a,b,j]);
      }
      const sets=new Map();
      for(const [j,f] of i.faces.entries()){
        const r=root(j);
        if(!sets.has(r))sets.set(r,[]);
        sets.get(r).push(f);
      }
      return sets.size<2||sets.size>2048?[i]:[...sets.values()].map(q=>piece(i,q));
    }
    const source=new Map(),regions=[];
    const owners=new Map(),aux=new Map();
    for(const i of items){
      for(const j of patches(i)){
        const p={...j,id:String(regions.length)};
        regions.push(p);source.set(p,i);
        if(assigned.has(i))owners.set(p,assigned.get(i));
      }
      if(regions.length>30000||budget<0)return;
    }
    // Reuse the stock geometric classifier, with the same wheel exclusions.
    const held=regions.filter(i=>!owners.has(i)&&broad.includes(source.get(i)));
    for(const i of held)owners.set(i,'interior');
    const result=M.panelGroups(regions,o,owners,aux);
    for(const i of held)owners.delete(i);
    if(result.length!==regions.length||result.some((i,j)=>i!==regions[j]))return;
    const splits=new Map(),near={left:12000000};
    const points=(i,f)=>[0,1,2].map(k=>o.point(i.part,i.part.indices[3*f+k]));
    const edgeCache=new Map();
    const edges=i=>{
      if(edgeCache.has(i))return edgeCache.get(i);
      const m=new Map(),key=v=>v.map(x=>Math.round(x*1e6)).join(':');
      for(const f of i.faces){
        const p=points(i,f),ids=p.map(key);
        for(let k=0;k<3;k++){
          const j=(k+1)%3,a=ids[k],b=ids[j];
          if(a!==b)m.set(a<b?a+'|'+b:b+'|'+a,[p[k],p[j]]);
        }
      }
      edgeCache.set(i,m);return m;
    };
    const contact=(i,j)=>{
      const shared=[],first=edges(i),second=edges(j);
      for(const [k,pair] of first)if(second.has(k))shared.push(...pair);
      return shared;
    };
    const close=(i,set,r,fraction=.15)=>{
      const radius=r*o.dim[1],d=o.index.distances(i,set,radius,near);
      return d?.length>0&&d[Math.floor(d.length*fraction)]<radius*radius;
    };
    function seamLine(strip,start,end,anchor){
      const levels=[];
      for(const [y,z] of [...edges(strip).values()].flat().map(p=>p.slice(1)).sort((a,b)=>a[1]-b[1])){
        if(z<start-(end-start)*.07)continue;
        let row=levels.at(-1);
        if(!row||z-row.z>(end-start)*.018)levels.push(row={z,lo:y,hi:y});
        row.lo=min(row.lo,y);row.hi=max(row.hi,y);
      }
      if(levels.length<2||levels.at(-1).z-levels[0].z<(end-start)*.5)return;
      const line=levels.map(t=>[(t.lo+t.hi)*.5,t.z]);
      if(abs(line[0][0]-anchor)>.014)return;
      if(line[0][1]>start+.005)line.unshift([anchor,start]);
      return z=>{
        if(z<=line[0][1])return line[0][0];
        for(let j=1;j<line.length;j++)if(z<=line[j][1]){
          const [a,l]=line[j-1],[b,h]=line[j];return a+(b-a)*(z-l)/(h-l);
        }
        return line.at(-1)[0];
      };
    }
    function refine(side){
      const F='door_'+side+'f',R='door_'+side+'r',pool=regions.filter(i=>sideOf(i)===side&&
        abs(i.c[0])>.21&&i.b[1]<.34&&i.b[4]>-.34&&i.part.role!=='车轮'&&!assigned.has(source.get(i)));
      const members=k=>pool.filter(i=>owners.get(i)===k),biggest=a=>a.sort((i,j)=>j.d[1]*j.d[2]-i.d[1]*i.d[2])[0];
      const skin=k=>biggest(members(k).filter(i=>!glass(i)&&i.b[2]<.015&&i.d[2]>.24&&i.d[1]>.135&&seed(source.get(i))&&i.n<source.get(i).n));
      const front=skin(F),rear=skin(R);
      if(!front||!rear||front.c[1]<=rear.c[1]||pool.length>5000)return false;
      const seam=contact(front,rear).sort((a,b)=>a[2]-b[2]);
      if(!seam.length||seam.at(-1)[2]-seam[0][2]<.3*min(front.d[2],rear.d[2]))return false;
      const [,splitZ,belt]=seam.at(-1),[,bottomZ,base]=seam[0];
      const long=min(front.d[1],rear.d[1]),back=rear.b[1];
      const panes=pool.filter(i=>glass(i)&&i.d[2]>.05&&i.d[1]>.018&&i.d[0]<.17&&i.c[2]>belt&&
        i.b[2]<belt+.075&&i.b[2]>belt-.075&&i.b[4]<=front.b[4]+.01&&i.b[1]>=back-.003);
      const fw=biggest(panes.filter(i=>i.b[1]>=splitZ-long*.09&&i.d[1]>.28*front.d[1]));
      const rw=biggest(panes.filter(i=>i.b[4]<=splitZ+long*.08&&i.d[1]>.28*rear.d[1]));
      if(!fw||!rw||fw===rw||fw.c[1]<splitZ||rw.c[1]>splitZ||abs(fw.c[0]-front.c[0])>.16||
        abs(rw.c[0]-rear.c[0])>.16||min(fw.b[4],rw.b[4])-max(fw.b[1],rw.b[1])>.08*long)return false;
      const roof=max(fw.b[5],rw.b[5]),height=roof-belt;
      if(height<.065||height>.4)return false;
      const vertical=y=>pool.filter(i=>!glass(i)&&i.d[1]<long*.16&&i.b[5]>roof-height*.28&&i.b[2]<belt+height*.29&&
        abs(i.c[1]-y)<long*.09&&i.d[0]<.16).sort((a,b)=>abs(a.c[1]-y)-abs(b.c[1]-y));
      const midLine=vertical(splitZ).map(i=>seamLine(i,belt,roof,splitZ)).find(Boolean);
      const backLine=vertical(back).map(i=>seamLine(i,belt,roof,back)).find(Boolean);
      const divider=z=>z<=belt?splitZ+(z-belt)*(bottomZ-splitZ)/(base-belt):midLine?midLine(z):splitZ;
      const trailing=z=>backLine?backLine(z):back;
      const overlaps=(i,a,b,pad)=>i.b[1]>=a-pad&&i.b[4]<=b+pad;
      const own=(i,k,zone)=>{owners.set(i,k);if(zone)aux.set(i,zone);else aux.delete(i)};
      own(fw,F);own(rw,R);
      for(const i of pool)if(glass(i)&&i!==fw&&i!==rw&&[F,R].includes(owners.get(i))){owners.delete(i);aux.delete(i)}
      // A surrounding frame shares actual edges with the main pane.
      const frames=new Map();
      for(const [key,skin,pane] of [[F,front,fw],[R,rear,rw]]){
        const frame=pool.filter(i=>!glass(i)&&i!==skin&&i.d[1]>.25*skin.d[1]&&i.d[2]>.5*height&&
          i.b[2]>belt-height*.19&&i.b[5]<roof+height*.2&&overlaps(i,skin.b[1],skin.b[4],.009)&&
          contact(i,pane).length>=4);
        for(const i of frame)own(i,key,'trim');
        frames.set(key,frame);
        if(!frame.length&&contact(skin,pane).length<4&&!close(pane,[skin],.005,.04))return false;
      }
      const quarter=[];
      for(const i of panes){
        if(i===fw||i===rw)continue;
        const k=i.c[1]>splitZ?F:R,door=k===F?front:rear,main=k===F?fw:rw;
        const overlap=min(i.b[4],main.b[4])-max(i.b[1],main.b[1]);
        if(!overlaps(i,door.b[1],door.b[4],.003)||overlap>.12*i.d[1]||i.d[1]>=main.d[1]||
          !(frames.get(k).some(j=>contact(i,j).length>=4)||contact(i,door).length>=4))continue;
        own(i,k,'side');quarter.push(i);
      }
      // Split shared trim only along existing mesh edges. A triangle crossing
      // either seam is ambiguous, so keep the original strip when that happens.
      const epsilon=long*.003;
      for(const i of pool){
        if(owners.has(i)||glass(i)||i.part.role==='内饰'||i.b[2]<belt-height*.085||i.b[5]>roof+height*.14||
           i.d[0]>.14||i.n>12000||i.b[4]>front.b[4]||i.b[1]<back-long*.48)continue;
        const spansB=midLine&&i.b[1]<splitZ-long*.025&&i.b[4]>splitZ+long*.025;
        const spansC=backLine&&i.b[1]<back-long*.025&&i.b[4]>back+long*.025;
        if(!spansB&&!spansC)continue;
        const touched=k=>[...frames.get(k),...quarter.filter(q=>owners.get(q)===k),k===F?front:rear].some(q=>contact(i,q).length>=2);
        if(spansB&&(!touched(F)||!touched(R))||spansC&&!touched(R))continue;
        const byKey=new Map();let bad=false;
        for(const face of i.faces){
          const votes=new Set();
          for(const [,y,z] of points(i,face)){
            const a=y-divider(z),b=y-trailing(z);
            if(abs(a)<=epsilon||abs(b)<=epsilon)continue;
            votes.add(a>0?F:b>0?R:'body');
          }
          if(votes.size>1){bad=true;break}
          const key=[...votes][0]||'body';
          if(!byKey.has(key))byKey.set(key,[]);
          byKey.get(key).push(face);
        }
        if(bad||!byKey.has(R)||spansB&&!byKey.has(F)||spansC&&!byKey.has('body'))continue;
        splits.set(i,[...byKey].map(([k,faces])=>{
          const part=piece(i,faces);
          if(k!=='body')own(part,k,'trim');
          return part;
        }));
      }
      // Seats, fixed sills and long continuous trim cannot qualify as
      // handles. Infer each handle from a bounded pocket on a single skin.
      for(const [key,skin] of [[F,front],[R,rear]]){
        const pockets=pool.filter(i=>owners.get(i)===key&&i!==skin&&i.d[1]>.055*skin.d[1]&&i.d[1]<.38*skin.d[1]&&
          i.d[0]<.04&&i.c[2]<belt&&i.c[2]>belt-.52*skin.d[2]&&i.d[2]<.35*skin.d[2]);
        for(const p of pockets){
          const includes=i=>!owners.has(i)&&!glass(i)&&i.b[2]>=p.b[2]-.009&&i.b[5]<=p.b[5]+.009&&
            abs(i.c[0])>=abs(p.c[0])-.008&&abs(i.c[0]-p.c[0])<.044&&i.d[0]<.052&&overlaps(i,p.b[1],p.b[4],.003);
          for(const h of pool.filter(i=>includes(i)&&i.d[1]>.29*p.d[1]&&close(i,[p],.0028))){
            own(h,key,'trim');
            for(const button of pool)if(includes(button)&&button.d[1]<h.d[1]*.4&&close(button,[h],.002,.6))own(button,key,'trim');
          }
        }
      }
      // Mirror housing, mount and optical inserts may use separate materials.
      // Keep the mirror damage joint. Only a verified mount belongs to the door.
      const mirror='mirror_'+side;
      const housings=pool.filter(i=>!owners.has(i)&&!glass(i)&&i.c[1]>front.c[1]&&
        i.b[4]<front.b[4]+.01&&i.b[2]>belt-.055&&i.b[5]<roof&&i.d[1]>.12*long&&i.d[1]<.38*long&&
        i.d[2]>.23*height&&i.d[2]<height*.85&&abs(i.c[0])>abs(fw.c[0])+.03&&
        max(abs(i.b[0]),abs(i.b[3]))>max(abs(front.b[0]),abs(front.b[3]))+.007);
      for(const h of housings){
        const mount=pool.find(i=>i!==h&&!glass(i)&&i.d[1]<.38*long&&i.d[2]<.8*height&&i.c[1]>front.c[1]&&
          i.b[4]<front.b[4]+.008&&abs(i.c[0])<abs(h.c[0])&&contact(i,h).length>=4&&
          close(i,[front,fw,...frames.get(F)],.005,.10));
        if(!mount)continue;
        own(mount,F,'trim');own(h,mirror);
        for(const i of pool)if(!owners.has(i)&&[0,1,2].every(k=>i.b[k]>=h.b[k]-.006&&i.b[k+3]<=h.b[k+3]+.006)&&
          close(i,[h],.005,.1))own(i,mirror);
      }
      const flatten=i=>splits.has(i)?splits.get(i).flatMap(flatten):[i];
      const liners=M.sideLiners?.({items:regions.flatMap(flatten),o,owned:owners,side,front,rear,divider,piece});
      if(liners)for(const [i,parts] of liners)splits.set(i,parts);
      return true;
    }
    if(!refine('l')||!refine('r')||near.left<=0)return;
    if(broad.some(src=>!held.some(i=>source.get(i)===src&&splits.has(i)&&
      ['f','r'].every(k=>splits.get(i).some(j=>owners.get(j)==='door_'+sideOf(i)+k)))))return;
    // Keep untouched original pieces together. Descriptive names and manual
    // assignments must continue to work on all non-door components.
    const bySource=new Map();
    const append=(src,i)=>{
      if(splits.has(i)){for(const p of splits.get(i))append(src,p);return}
      if(!bySource.has(src))bySource.set(src,[]);
      bySource.get(src).push(i);
    };
    for(const i of regions)append(source.get(i),i);
    const final=[];
    const commit=[];
    for(const [src,list] of bySource){
      if(assigned.has(src)){final.push(src);continue}
      const accepted=list.filter(i=>/^door_|^mirror_/.test(owners.get(i)));
      if(!accepted.length){final.push(src);continue}
      const rest=list.filter(i=>!owners.has(i)||!/^door_|^mirror_/.test(owners.get(i))).flatMap(i=>Array.from(i.faces));
      if(rest.length)final.push(piece(src,rest));
      for(const i of accepted){
        commit.push(i);
        final.push(i);
      }
    }
    // Reject partial or overlapping selections before exposing any bindings.
    const visited=new Map();let count=0;
    for(const i of final){
      if(!visited.has(i.part))visited.set(i.part,new Uint8Array(i.part.triangles));
      const mask=visited.get(i.part);
      for(const f of i.faces){if(f>=mask.length||mask[f])return;mask[f]=1;count++}
    }
    if(count!==items.reduce((n,i)=>n+i.n,0))return;
    for(const [i] of prior){previous.delete(i);extras.delete(i)}
    for(const i of commit){
      previous.set(i,owners.get(i));
      if(aux.has(i))extras.set(i,aux.get(i));
    }
    return final;
  }
  M.sideSeamGroups=solve;
})();
