// Auxiliary glazing can share a primitive with the main side window but
// follows the door directly. Work with original face islands, before the
// material batches are rebuilt. No new door can be inferred from glass alone.
(()=>{
  'use strict';
  const M=globalThis.VW.model;
  const fixed=/jamb|sill|frame|threshold|pillar|rocker|chassis|hinge|mirror|skirt|console|visor|headliner|roofrail|sunroof|moonroof|panoram|quarter|windshield|windscreen|lamp|light|门槛|门框|铰链|后视镜|立柱|天窗|三角窗|风挡|挡风|车灯/i;
  const label=i=>(i.part.name+' '+i.part.material).replace(/[ ._-]/g,'');
  const glass=i=>i.part.role==='玻璃'||/glass|window|车窗|玻璃/i.test(label(i))||
    i.part.alphaMode==='BLEND'&&i.part.alpha<.75;
  const sameNode=(a,b)=>a.part===b.part||Number.isInteger(a.part.nodeIndex)&&a.part.nodeIndex===b.part.nodeIndex;
  const named=i=>i.part.role==='车门'||/door|车门|[左右][前后]门/i.test(i.part.name);
  const oneSide=(i,k)=>k[5]==='l'?i.b[3]<0:i.b[0]>0;
  // A roof insert is wide and predominantly horizontal in physical space,
  // even when it occupies the same height range as the upper window frame.
  function horizontal(i,o){
    let area=0,up=0;
    for(let j=0;j<i.n;j+=Math.ceil(i.n/96)){
      const p=k=>o.point(i.part,i.part.indices[3*i.faces[j]+k]);
      const a=p(0),edge=k=>p(k).map((x,j)=>(x-a[j])*o.dim[j]);
      const [x,y,z]=edge(1),[u,v,w]=edge(2),s=x*v-y*u;
      area+=Math.hypot(y*w-z*v,z*u-x*w,s);up+=Math.abs(s);
    }
    return up>.58*area;
  }
  function area(i,o){
    const x=Math.abs(i.c[0]),z=i.c[2],[w,l,h]=i.d;
    if(i.b[2]>.18&&z>.25&&x>.055&&x<.31&&w>.045&&l>.045&&l<.36&&
      Math.min(Math.abs(i.b[0]),Math.abs(i.b[3]))>.007&&horizontal(i,o))return 'roof';
    if(!glass(i)||x<.22||w>.18||h<.045)return;
    if(z<.055&&i.b[2]<-.025&&l>.04&&l<.34)return 'lower';
    if(z>.055&&l>.025&&l<.075)return 'side';
  }
  // Count direct seams, never connected components of the entire vehicle.
  // The same corners can belong to fixed seals and movable trim. Quantise
  // in vehicle units to tolerate small rounding differences across materials.
  function seams(items,o){
    const map=new Map(),ids=new Map(),unit=o.dim[1]*.00002;
    function visit(i,add){
      const {positions:p,indices:f}=i.part,cache=new Map();
      function point(k){
        if(cache.has(k))return cache.get(k);
        const key=[0,1,2].map(j=>Math.round(p[3*k+j]/unit)).join('/');
        if(!ids.has(key))ids.set(key,ids.size);
        const id=ids.get(key);cache.set(k,id);return id;
      }
      const seen=new Set();
      for(const face of i.faces)for(let j=0;j<3;j++){
        const a=f[face*3+j],b=f[face*3+(j+1)%3],s=point(a),t=point(b);
        if(s===t)continue;
        const key=Math.min(s,t)+'/'+Math.max(s,t);
        if(seen.has(key))continue;
        seen.add(key);add(key,a,b);
      }
    }
    for(const item of items)visit(item,k=>map.set(k,item));
    return i=>{
      const owners=new Set(),p=i.part.positions;
      let length=0,count=0;
      visit(i,(k,a,b)=>{
        const item=map.get(k);
        if(!item||item===i)return;
        owners.add(item);count++;
        length+=Math.hypot(p[a*3]-p[b*3],p[a*3+1]-p[b*3+1],p[a*3+2]-p[b*3+2]);
      });
      return {length:length/o.dim[1],count,owners:owners.size};
    };
  }
  // Some exporters call the moving inner door shell a jamb. Unlike a
  // stationary reveal, this shell is a sibling of the door in a dedicated
  // door assembly and shares long seams with several moving surfaces.
  // Require matching evidence for both sides. A name alone is insufficient.
  function innerShells(items,o,assigned,keys,extras,close){
    const nodes=o.document?.nodes;
    if(!Array.isArray(nodes))return;
    const family=new Map();
    for(const [id,n] of nodes.entries())if(/door|车门/i.test(n.name)&&Array.isArray(n.children))
      for(const child of n.children)family.set(child,id);
    if(!family.size)return;
    const eligible=i=>!assigned.has(i)&&family.has(i.part.nodeIndex)&&
      /door.*(?:jamb|innerframe)|innerdoorframe|车门内框/i.test(i.part.name)&&
      !/sill|pillar|body|fixed|stationary|piston|strut|hinge|hydraulic|actuator|spring|shock|damper|固定|铰链|立柱|门槛|撑杆|活塞/i.test(label(i));
    const candidates=items.filter(eligible);
    if(!candidates.length||candidates.length>512)return;
    const matches=[];
    for(const key of keys){
      const door=items.filter(i=>assigned.get(i)===key&&oneSide(i,key));
      const skin=door.filter(i=>!glass(i)&&!fixed.test(label(i))&&i.d[1]>.08);
      if(skin.length<2||door.reduce((n,i)=>n+i.n,0)>120000)continue;
      const lo=Math.min(...skin.map(i=>i.b[1])),hi=Math.max(...skin.map(i=>i.b[4]));
      const cores=candidates.filter(i=>oneSide(i,key)&&i.b[1]>=lo-.018&&i.b[4]<=hi+.018&&
        i.d[1]>.7*(hi-lo)&&i.d[1]>.105&&i.d[2]>.26&&i.b[2]<0&&i.n<40000&&
        skin.some(p=>p.part.nodeIndex!==i.part.nodeIndex&&family.get(p.part.nodeIndex)===family.get(i.part.nodeIndex)));
      if(!cores.length||cores.length>4)continue;
      const shared=seams(skin,o);
      for(const core of cores){
        const join=shared(core);
        if(join.owners>=2&&join.count>=10&&join.length>.18)matches.push({key,core,door});
      }
    }
    for(const {key,core,door} of matches){
      if(!matches.some(({key:k,core:c})=>k[5]!==key[5]&&k[6]===key[6]&&
        Math.abs(core.c[0]+c.c[0])<.03&&Math.abs(core.c[1]-c.c[1])<.025&&
        Math.abs(core.c[2]-c.c[2])<.03&&core.d.every((v,j)=>Math.abs(v-c.d[j])<.045)))continue;
      const shell=[core,...door],shared=seams(shell,o);
      for(const i of candidates){
        if(!sameNode(i,core)||!oneSide(i,key))continue;
        if(i!==core){
          // Keep detached hinge hardware out. Only take near-flush
          // decorations and mouldings on the confirmed moving shell.
          const span=Math.max(...i.d.map((v,j)=>v*o.dim[j]))/o.dim[1];
          if(span<.026){
            // A bolt decal beside a fixed actuator can also touch the
            // inner shell. Limit separate tiny inserts to the roof trim.
            if(i.part!==core.part&&(i.n>4||i.b[2]<.18))continue;
            if(!close(i,shell,.001,1))continue;
          }else{
            if(i.n>30000)continue;
            const edges=shared(i);
            if(!(edges.count>=3&&edges.length>.02)&&!close(i,shell,.0025,.8))continue;
          }
        }
        assigned.set(i,key);extras.set(i,'trim');
      }
    }
  }
  function assign(items,o,assigned,keys,extras){
    const budget={left:18000000},unit=o.dim[1];
    const close=(i,skin,limit,fraction)=>{
      const radius=limit*unit,d=o.index.distances(i,skin,radius,budget);
      return d&&d.length&&d[Math.ceil(d.length*fraction)-1]<=radius*radius;
    };
    for(const k of keys){
      const door=items.filter(i=>assigned.get(i)===k&&oneSide(i,k)&&!fixed.test(label(i)));
      if(!door.length||door.length>1024)continue;
      const skin=door.filter(i=>!glass(i)&&Math.abs(i.c[0])>.23);
      if(!skin.some(i=>i.d[1]>.1&&i.d[2]>.12&&i.b[2]<.08))continue;
      const low=Math.min(...skin.map(i=>i.b[1])),high=Math.max(...skin.map(i=>i.b[4]));
      const panes=door.filter(i=>glass(i)&&Math.abs(i.c[0])>.18&&i.c[2]>.055&&i.d[1]>.075&&i.d[2]>.055);
      const nodes=new Set(door.map(p=>p.part.nodeIndex).filter(Number.isInteger)),parts=new Set(door.map(p=>p.part));
      const candidates=[],trim=[];
      for(const i of items){
        if(!oneSide(i,k)||assigned.has(i)&&assigned.get(i)!==k||fixed.test(label(i))||
          i.b[1]<low-.012||i.b[4]>high+.012||i.d[1]>high-low+.012)continue;
        if(!glass(i)&&(assigned.has(i)||!named(i)&&!parts.has(i.part)&&!nodes.has(i.part.nodeIndex)))continue;
        const zone=area(i,o);
        if(zone)candidates.push({i,zone});
        else if(!assigned.has(i)&&!glass(i)&&named(i)&&i.b[2]>.18&&
          i.d[0]<.08&&i.d[1]<.04&&i.d[2]<.065&&skin.some(p=>sameNode(p,i)))trim.push(i);
      }
      if(!candidates.length||candidates.length+trim.length>256||
        door.reduce((n,i)=>n+i.n,0)>120000||candidates.reduce((n,c)=>n+c.i.n,0)>60000)continue;
      const ownedSeam=seams(door.filter(p=>!candidates.some(({i})=>p===i)),o);
      const direct=[];
      for(const row of candidates){
        const {i,zone}=row;
        const sibling=door.some(p=>p!==i&&sameNode(i,p));
        const joins=ownedSeam(i);
        // A short upright pane can be fixed in the pillar. It needs seams
        // with two distinct moving pieces as well as a window sibling.
        if(zone==='side'&&(!sibling||joins.owners<2))continue;
        const shared=joins.length>.012&&(joins.count>=2||joins.length>.05);
        const anchored=sibling||named(i)||joins.owners>=2;
        if(!anchored||!shared&&!(sibling&&panes.length&&close(i,skin,.003,.16)))continue;
        direct.push(row);
      }
      function add(i,zone){assigned.set(i,k);extras.set(i,zone)}
      // Inner glass and the printed perimeter may have no vertices on
      // the door itself. Require broad contact with an accepted surface.
      for(const {i,zone} of candidates){
        if(direct.some(p=>p.i===i)){add(i,zone);continue}
        if(!glass(i))continue;
        const pair=direct.filter(p=>p.zone===zone&&glass(p.i)&&
          Math.abs(i.c[1]-p.i.c[1])<.025&&Math.abs(i.c[0]-p.i.c[0])<.04&&
          Math.abs(i.c[2]-p.i.c[2])<.045&&i.d[1]>.45*p.i.d[1]).map(p=>p.i);
        if(pair.length&&close(i,pair,.003,.7))add(i,zone);
      }
      const roof=direct.filter(p=>p.zone==='roof').map(p=>p.i);
      for(const i of trim)if(roof.some(r=>i.b.every((v,j)=>j<3?v>=r.b[j]-.01:v<=r.b[j]+.01))&&
        close(i,roof,.003,.2))add(i,'trim');
    }
    innerShells(items,o,assigned,keys,extras,close);
  }
  // No grouping record. Use the caller's already expanded source and its
  // local triangle numbers. The native compiler honours explicit bindings.
  function doorExtras(model,spec={}){
    if(!M.regions.index(model).islands())return new Map();
    const {items,options}=M.groupItems(model,spec),assigned=new Map(),extras=new Map(),result=new Map();
    options.document=model.document;
    for(const i of items){
      const match=/^door_([dp])side_([fr])$/.exec(spec.bindings?.[i.part.id]);
      if(!match)continue;
      const side=(match[1]==='d')===options.rightHandDrive?'r':'l',key='door_'+side+match[2];
      if(oneSide(i,key))assigned.set(i,key);
    }
    const regions=M.panelGroups(items,options,assigned,extras);
    if(spec.includeDoorWindows)for(const i of regions){
      if(!extras.has(i)&&assigned.get(i)?.startsWith('door_')&&glass(i)&&
        i.part.role!=='内饰'&&!fixed.test(label(i)))extras.set(i,'main');
    }
    for(const [i,area] of extras){
      const id=i.part.id,key=assigned.get(i);
      if(!result.has(id))result.set(id,[]);
      const records=result.get(id);
      let row=records.find(r=>r.key===key&&r.area===area);
      if(!row){row={key,area,faces:[]};records.push(row)}
      for(const f of i.faces)row.faces.push(f);
    }
    return result;
  }
  Object.assign(M,{assignDoorExtras:assign,doorExtras,roofInsert:(i,o)=>area(i,o)==='roof'});
})();
