// Find assemblies across material boundaries. A name is only useful when
// its geometry also fits on one side. All coordinates here are car-relative.
(()=>{
  'use strict';
  const M=globalThis.VW.model;
  const doorName=/door|车门|[左右][前后]门/i;
  const fixed=/jamb|frame|sill|threshold|pillar|fender|rocker|belt|hinge|mirror|skirt|chassis|wheel|floor|dashboard|speakergrilleframe|门槛|门框|铰链|后视镜|立柱|轮胎|底盘/i;
  const nonPanel=/^(玻璃|车灯|车轮|车标|后视镜|车牌|底盘)$/;
  const side=i=>i.c[0]<0?'l':'r';
  const oneSide=i=>i.b[0]*i.b[3]>0;
  const tag=i=>(i.part.name||'').replace(/[ ._-]/g,'');
  const key=(i,rear)=>'door_'+side(i)+(rear?'r':'f');
  function namedDoor(i,cabin){
    if(!oneSide(i)||Math.abs(i.c[1])>.33||Math.abs(i.c[0])<.11||i.d[1]>.53||i.part.role==='车灯')return;
    const name=tag(i);
    if(fixed.test(name)||(!doorName.test(name)&&i.part.role!=='车门'))return;
    const rear=/rear|door(?:card|handle|trim|panel)?(?:lr|rr|rl|[dp]sider)|后门/i.test(name);
    if(rear&&cabin==='coupe')return;
    return key(i,rear);
  }
  function reflected(a,b){
    return Math.abs(a.c[0]+b.c[0])<.024&&Math.abs(a.c[1]-b.c[1])<.012&&Math.abs(a.c[2]-b.c[2])<.032&&
      a.d.every((v,k)=>Math.abs(v-b.d[k])<(.023+.09*v));
  }
  function doorSize(i){
    return oneSide(i)&&Math.abs(i.c[0])>.29&&Math.abs(i.c[0])+i.d[0]/2>.36&&i.d[0]<.215&&
      Math.abs(i.c[1])<.175&&i.d[1]>.14&&i.d[1]<.435&&i.d[2]>.245&&i.d[2]<.825&&
      i.b[2]<.015&&i.b[5]>-.06&&i.b[1]>-.32&&i.b[4]<.32;
  }
  function likelyWindow(i){
    return (i.part.role==='玻璃'||i.part.alphaMode==='BLEND'&&i.part.alpha<.75||/glass|window|车窗/i.test(tag(i)+' '+i.part.material))&&
      oneSide(i)&&Math.abs(i.c[0])>.18&&Math.abs(i.c[1])<.235&&i.d[1]>.075&&i.d[1]<.4&&i.d[2]>.055&&i.c[2]>.055;
  }
  // A return lip, seal or gap strip can have the same bounding rectangle
  // as the door. Measure how much material actually covers that rectangle.
  function sideFill(i,o){
    const {indices}=i.part,stride=Math.ceil(i.n/4096);
    let area=0;
    for(let j=0;j<i.n;j+=stride){
      const f=3*i.faces[j],a=o.point(i.part,indices[f]),b=o.point(i.part,indices[f+1]),c=o.point(i.part,indices[f+2]);
      area+=Math.abs((b[1]-a[1])*(c[2]-a[2])-(b[2]-a[2])*(c[1]-a[1]));
    }
    return Math.min(1,area*stride/(2*i.d[1]*i.d[2]));
  }
  function paneFits(i,w){
    if(side(w)!==side(i)||overlaps(i,w)<.57)return false;
    if(Math.abs(i.b[5]-w.b[2])<.18)return true;
    // A door with an integral upper frame surrounds the pane instead of
    // ending at its lower edge. The glass must sit inside that frame.
    return w.b[2]>i.c[2]&&w.b[5]<=i.b[5]+.035&&w.b[5]>i.b[5]-.11&&
      w.b[0]>=i.b[0]-.04&&w.b[3]<=i.b[3]+.04&&w.b[1]>=i.b[1]-.02&&w.b[4]<=i.b[4]+.02;
  }
  function fragment(i,o,faces){
    const {positions:p,indices:t}=i.part,b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
    for(const f of faces)for(let k=3*f;k<3*f+3;k++)for(let a=0;a<3;a++){
      const x=p[3*t[k]+a];
      b[a]=Math.min(b[a],x);b[a+3]=Math.max(b[a+3],x);
    }
    return o.item(i.part,i.id,faces,b);
  }
  // Point contacts at a corner do not weld a door to the adjacent body
  // panel. Split only along full original edge components. The hypothetical
  // pieces are discarded unless a matching pane and opposite skin exist.
  function edgeCandidates(i,o){
    const weld=o.index.patches(i.part.id)?.weld;
    if(!weld)return [];
    const a=Int32Array.from(i.faces,(_,j)=>j),first=new Map(),t=i.part.indices;
    function root(k){while(a[k]!==k){a[k]=a[a[k]];k=a[k]}return k}
    for(const [j,f] of i.faces.entries())for(let k=0;k<3;k++){
      const x=weld[t[3*f+k]],y=weld[t[3*f+(k+1)%3]];
      if(x===y)continue;
      const id=Math.min(x,y)*weld.length+Math.max(x,y);
      if(first.has(id))a[root(j)]=root(first.get(id));else first.set(id,j);
    }
    const pieces=new Map();
    for(const [j,f] of i.faces.entries()){
      const r=root(j);
      if(!pieces.has(r))pieces.set(r,[]);
      pieces.get(r).push(f);
    }
    if(pieces.size<2||pieces.size>512)return [];
    return [...pieces.values()].filter(f=>f.length>=16).map(f=>fragment(i,o,f)).filter(doorSize);
  }
  function overlaps(a,b){
    return Math.max(0,Math.min(a.b[4],b.b[4])-Math.max(a.b[1],b.b[1]))/Math.min(a.d[1],b.d[1]);
  }
  function envelope(list){
    const b=[1,1,1,-1,-1,-1];
    for(const i of list)for(let j=0;j<3;j++){b[j]=Math.min(b[j],i.b[j]);b[j+3]=Math.max(b[j+3],i.b[j+3])}
    return {b,c:b.slice(0,3).map((x,j)=>(x+b[3+j])/2),d:b.slice(0,3).map((x,j)=>b[3+j]-x)};
  }
  function neighbours(items,options,assigned,keys){
    // Check true point-to-triangle distance, not just box overlap. Restrict
    // attachment to one hop so a strip of trim can't absorb the whole car.
    const budget={left:28000000},unit=options.dim[1],radius=.014*unit;
    for(const target of keys){
      const skin=items.filter(i=>assigned.get(i)===target),{b}=envelope(skin);
      if(!skin.length)continue;
      for(const i of items){
        if(budget.left<=0)return;
        if(assigned.has(i)||options.panelLocked?.(i.part)||!oneSide(i)||nonPanel.test(i.part.role)||fixed.test(tag(i))||/seat|steer|座椅|方向盘/i.test(tag(i)))continue;
        if(i.b[0]<b[0]-.012||i.b[3]>b[3]+.012||i.b[1]<b[1]-.006||i.b[4]>b[4]+.006||
          i.b[2]<b[2]-.022||i.b[5]>b[5]+.022)continue;
        const d=options.index.distances(i,skin,radius,budget);
        if(!d)break;
        if(d[d.length>>1]<(unit*.0032)**2&&d[Math.floor(d.length*.875)]<radius*radius)assigned.set(i,target);
      }
    }
  }
  // A mirror repeater can be labelled as a body light even when its shell
  // belongs to the door. Require a door-owned projecting housing, enclosure
  // and near-contact with real triangles. Keep the original optical role.
  function doorMirrorLights(items,o,assigned,keys){
    const unit=o.dim[1],budget={left:4000000};
    for(const key of ['door_lf','door_rf']){
      if(!keys.has(key))continue;
      const zone=i=>oneSide(i)&&side(i)===key[5]&&Math.abs(i.c[0])>.38&&i.c[1]>.005&&i.c[1]<.24&&
        i.c[2]>.04&&i.c[2]<.38&&i.d[1]<.10&&i.d[2]<.18;
      const shell=items.filter(i=>assigned.get(i)===key&&zone(i)&&i.d[0]>.045&&i.d[2]>.035&&
        i.part.role!=='车灯'&&i.part.role!=='玻璃'&&!o.panelLocked?.(i.part));
      if(!shell.length||shell.length>64)continue;
      const {b}=envelope(shell);
      for(const p of items){
        if(p.part.role!=='车灯'||assigned.has(p)||o.panelLocked?.(p.part)||!zone(p)||p.n>8192||
          p.b.some((v,j)=>j<3?v<b[j]-.006:v>b[j]+.006))continue;
        const d=o.index.distances(p,shell,.003*unit,budget);
        if(!d)return;
        if(d.length&&d[Math.floor(.9*d.length)]<(.002*unit)**2&&d[0]<(.00035*unit)**2)assigned.set(p,key);
      }
    }
  }
  function panelGroups(items,o,assigned,extras=new Map()){
    const keys=new Set([...assigned.values()].filter(k=>k.startsWith('door_')));
    function add(i,k){if(k&&!assigned.has(i)){assigned.set(i,k);keys.add(k)}}
    for(const i of items)add(i,namedDoor(i,o.cabin));

    // Some exports label only materials. Search for a symmetric pair of
    // isolated outer frames whose side windows meet at matching mesh edges.
    const joined=new Set();
    if(!keys.size&&o.cabin==='coupe'){
      const doors=o.index.doors(o.front,true);
      for(const [field,k] of [['leftDoor','door_lf'],['rightDoor','door_rf']]){
        const faces=new Map(Object.entries(doors[field]).map(([id,f])=>[id,new Set(f)]));
        for(const i of items)if(faces.get(i.part.id)?.has(i.faces[0])&&!fixed.test(tag(i))){
          add(i,k);joined.add(k);
        }
      }
    }
    const windows=items.filter(i=>!o.panelLocked?.(i.part)&&likelyWindow(i)&&!M.roofInsert(i,o));
    const pieces=[];
    // A real crease loop in an otherwise welded exterior can separate a
    // panel. Leave the source intact when the visible line is texture only.
    for(const i of items){
      if(assigned.has(i)||nonPanel.test(i.part.role)||i.part.role==='内饰'||fixed.test(tag(i))||
         i.n<8||i.d[1]<.13||i.d[2]<.0006||!(i.d[1]>.24||i.d[0]>.38))continue;
      const cuts=M.seamPanels(i,o,keys);
      if(cuts?.length)pieces.push({i,cuts});
    }
    const regions=items.slice();
    for(const {i,cuts} of pieces){
      const used=new Set();
      for(const {patch,group} of cuts){
        if(group.startsWith('door_'))add(patch,group);
        else assigned.set(patch,group);
        regions.push(patch);
        for(const f of patch.faces)used.add(f);
      }
      const rest=i.faces.filter(f=>!used.has(f));
      if(rest.length)regions[+i.id]={...i,n:rest.length,faces:rest};
      else regions[+i.id]=null;
    }
    for(let i=regions.length-1;i>=0;i--)if(!regions[i])regions.splice(i,1);
    // Separate side skins can have no name and no common vertices with
    // their glass. Pair opposite sides and rank by exterior reach and
    // agreement with a cabin window. Reject fixed pillars and sill strips.
    const candidates=[],owner=new Map(),cut=new Set(pieces.map(q=>q.i));
    let budget=200000;
    for(const i of items){
      if(assigned.has(i)||cut.has(i)||nonPanel.test(i.part.role)||i.part.role==='内饰'||fixed.test(tag(i))||
          o.panelLocked?.(i.part))continue;
      if(doorSize(i))candidates.push(i);
      else if(o.cabin!=='coupe'&&oneSide(i)&&i.n>=18&&i.n<=budget&&i.d[1]>.32&&i.d[2]>.28&&
          Math.abs(i.c[0])>.28&&i.b[2]<0&&windows.some(w=>side(w)===side(i)&&overlaps(i,w)>.78)){
        budget-=i.n;
        for(const p of edgeCandidates(i,o)){candidates.push(p);owner.set(p,i)}
      }
    }
    if(candidates.length<=256){
      const pairs=[],selected=new Map();
      const scores=new Map();
      for(const i of candidates){
        const pane=windows.some(w=>paneFits(i,w));
        if(!pane&&(owner.has(i)||!(i.d[0]<.075&&i.d[1]>.17&&i.d[2]>.31&&i.d[2]<.68&&Math.abs(i.c[0])>.36)))continue;
        const fill=sideFill(i,o);
        if(fill<.18)continue;
        scores.set(i,(pane?1:0)+Math.abs(i.c[0])+i.d[1]-.2*Math.abs(i.c[1])+.06*i.d[2]+.35*fill);
      }
      for(const [i,a] of scores)if(i.c[0]<0)for(const [j,b] of scores)if(j.c[0]>0&&reflected(i,j)){
        const score=a+b+(i.part===j.part ? .12:0)-(o.cabin==='coupe'&&i.c[1]<-.025 ? .6:0);
        pairs.push({i,j,score});
      }
      for(const {i,j} of pairs.sort((a,b)=>b.score-a.score)){
        const rear=o.cabin!=='coupe'&&i.c[1]<-.025;
        if(keys.has(key(i,rear))||keys.has(key(j,rear)))continue;
        for(const p of [i,j]){
          add(p,key(p,rear));joined.add(key(p,rear));
          const whole=owner.get(p);
          if(whole){
            if(!selected.has(whole))selected.set(whole,new Set());
            for(const f of p.faces)selected.get(whole).add(f);
            regions.push(p);
          }
        }
      }
      for(const [whole,used] of selected){
        const rest=whole.faces.filter(f=>!used.has(f)),j=regions.indexOf(whole);
        if(rest.length)regions[j]=fragment(whole,o,rest);
        else regions.splice(j,1);
      }
    }
    // Side glass follows its panel. Fixed quarter lights and windscreens
    // remain selectable in the glass group.
    for(const k of keys){
      const panels=regions.filter(i=>assigned.get(i)===k);
      const env=envelope(panels);
      if(env.d[1]<.11)continue;
      for(const w of windows){
        if(assigned.has(w)||side(w)!==k[5]||overlaps(w,env)<.8||w.d[1]>.39||w.b[1]<env.b[1]-.028||w.b[4]>env.b[4]+.025)continue;
        if(/quarter|windshield|windscreen|pillar|三角窗|风挡/i.test(tag(w)))continue;
        if(w.b[2]-env.b[5]>.075)continue;
        add(w,k);
      }
    }
    if(joined.size)neighbours(regions,o,assigned,joined);
    M.assignDoorExtras(regions,o,assigned,keys,extras);
    doorMirrorLights(regions,o,assigned,keys);
    return regions;
  }
  M.panelGroups=panelGroups;
})();
