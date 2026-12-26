// Classify connected islands in vehicle coordinates. A primitive can cover both
// sides of the car, so a suffix on the source node never decides left/right.
(() => {
  'use strict';
  const M=globalThis.VW.model;
  const compact=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s_.:/-]+/g,'');
  const side=(kind,x)=>kind+(x<0?'_l':'_r');
  const glass=/glass|winds(?:hield|heild|creen)|window|glswindow|玻璃|风挡|挡风|车窗/;
  const cockpit=/dashboard|dashpad|dashstructure|instrument|gauge|speedometer|tachometer|cluster|odometer|headupdisplay|navscreen|infotain|int(?:symbols|light)|interiorlight|cabinlight|console|centerstack|仪表|中控|氛围灯|阅读灯|内饰灯/;
  const trim=/interior|cockpit|cabin|shifter|steeringcolumn|steeringshaft|pedal|doorcard|doortrim|pillartrim|headliner|visors?|speaker|seatbelt|harness|footwell|carpet|内饰|座舱|顶棚|转向柱|踏板|安全带|门内衬/;
  const lamp=/head(?:light|lamp)|tail(?:light|lamp)|(?:rear|front|daytime|running|reverse|reversing|brake|stop|turn|fog|position|marker|signal|plate|led|parking|backup|high|low)light|lamp|chmsl|lightbulb|lightemissive|sidemarker|turnsignal|indicator|blinker|(?:low|high|main)beam|(?:glass|lens)[lrc][htf]l|drl|日行灯|大灯|前灯|尾灯|后灯|雾灯|远光|近光|刹车灯|制动灯|转向灯|倒车灯|车灯|灯罩|示宽灯/;
  const fixed=/trunkbay|trunkfloor|bootfloor|enginebay|hoodscoopbase|wheelarch|fender|bumper|splitter|diffuser|grille|wiper|doorjamb|doorsill|底盘|翼子板|保险杠|雨刷|门槛|机舱|行李厢地板/;
  const steering=/steeringwheel|steerwheel|steeringrim|steeringhub|^steering$|^steer$|volant|方向盘/;
  const fixedControls=/column|shaft|stalk|dashboard|instrument|turnsignal|wiper|转向柱|转向轴|拨杆|仪表|雨刷/;
  const seat=/seat|headrest|headrestraint|座椅|坐垫|座垫|头枕/;
  const rearPane=({c:[x,y,z],d:[w,l,h]})=>Math.abs(x)<.055&&y<-.14&&z>.09&&
    w>.35&&w<.88&&l<.32&&h>.115&&h<.55;
  function classify(item,name,material) {
    const {part:{role,alphaMode,alpha},c:[x,y,z],d:[w,l,h]}=item;
    const ax=Math.abs(x),ay=Math.abs(y),label=name+' '+material;
    const cabin=ay<.34 && ax<.39;
    // An optical cover is part of the lamp. Instrument glass and an internal
    // rear-view mirror stay with the cabin, as do emissive display glyphs.
    if(/mirror|后视镜|倒车镜|反光镜/.test(label)||role==='后视镜'){
      if(ax<.19 && cabin)return 'interior';
      if(ax>.26 && ay<.31 && w<.22 && l<.21)return side('mirror',x);
      return 'body';
    }
    if(cabin && (steering.test(name)||steering.test(material)) && w<.34 && l<.19 && h<.48)
      return fixedControls.test(label)?'interior':'steering';
    if(cabin && (cockpit.test(name)||/seatbelt|harness|安全带|^floor(?:label)?$/.test(name)))return 'interior';
    if(cabin && seat.test(label) && !/seatbelt|harness|安全带/.test(label)){
      if(/rearseat|seat(?:rear|row[23]|(?:lr|rl|rr)(?=label| |$))|backseat|benchseat|后排|后座/.test(label) || y<-.22)return 'seat_rear';
      // A single connected row cannot be detached into two front buckets.
      return ax>.035 && w<.4 ? side('seat',x) : 'interior';
    }
    if(cabin && (cockpit.test(material)||trim.test(name)))return 'interior';
    if(ay>.12 && l<.32 && (role==='车灯'||lamp.test(label)||/^lights?(?:front|rear|lf|rf|lr|rr)/.test(name)||
        (ay>.27 && /(?:^|[0-9 ])(?:light[sfr]?|led|lens|emissive)(?:$|[0-9 ])/.test(label))))return 'lights';
    if(fixed.test(name))return 'body';
    if(/enginecover|enginelid|发动机盖/.test(label) && Math.abs(y)>.12)return y>0?'hood':'trunk';
    if(/bonnet|hood|frunk|fronttrunk|引擎盖|机盖|前盖|前备箱/.test(label)||role==='前盖')return y>.03?'hood':'body';
    if(/trunk|bootlid|tailgate|decklid|hatchbacklid|rearhatch|后盖|尾盖|尾门|后备箱|行李厢盖/.test(label)||
       /^boot(?:mesh)?\d*$/.test(name)||role==='后盖')
      return y<-.03?'trunk':'body';
    if(/spoiler|wing|尾翼|扰流板/.test(label))return y<-.12?'wing':'body';
    const pane=glass.test(label)||role==='玻璃';
    if((pane||alphaMode==='BLEND'&&alpha<.75)&&rearPane(item))return 'glass';
    if(pane && ay>.34 && w<.32 && h<.22 && l<.19 && z<.22)return 'lights';
    if(pane && ay<.43 && l<.58)return 'glass';
    if(trim.test(material)||role==='内饰'||(cabin && /^(floor|vents|speed|dash)$/.test(name)))return 'interior';
    if(role==='车轮'||role==='底盘'||role==='车门'||role==='车标'||role==='车牌')return 'body';
    // Only genuinely transparent cabin-size panels qualify without glass tags.
    if(alphaMode==='BLEND' && alpha<.75 && z>.06 && ay<.31 && h>.08 &&
      ((w>.35 && l<.32 && ax<.1)||(w<.17 && l>.105 && l<.34 && ax>.21)))return 'glass';
    return null;
  }
  function inside(child,parent,pad){
    return pad.every((v,j)=>child.b[j]>=parent.b[j]-v && child.b[j+3]<=parent.b[j+3]+v);
  }
  // Bound pair search for noisy inputs. Require comparable dimensions and
  // opposing locations instead of assigning the nearest unmatched accessory.
  function paired(items){
    const largest=items.sort((a,b)=>b.n-a.n).slice(0,48);
    let best=Infinity,result=[];
    for(const a of largest)if(a.c[0]<0)for(const b of largest)if(b.c[0]>0){
      const gap=Math.hypot(a.c[0]+b.c[0],a.c[1]-b.c[1],a.c[2]-b.c[2]);
      const diff=Math.max(...a.d.map((v,j)=>Math.abs(v-b.d[j])/Math.max(v,b.d[j],.01)));
      const score=gap+diff*.05+1/Math.sqrt(a.n+b.n);
      if(gap<.033 && diff<.3 && score<best){result=[a,b];best=score;}
    }
    return result;
  }
  // For unnamed lids, reject steep bumpers using the fraction of surface
  // projected onto the ground. Sample in the original physical proportions.
  function horizontal(item,{point,dim}){
    const {part,faces}=item;
    if(!point||!faces?.length||!part.indices)return false;
    let area=0,top=0;
    for(let i=0;i<faces.length;i+=Math.ceil(faces.length/256)){
      const vertex=j=>point(part,part.indices[3*faces[i]+j]);
      const a=vertex(0),delta=p=>p.map((v,k)=>(v-a[k])*dim[k]);
      const [x,y,z]=delta(vertex(1)),[u,v,w]=delta(vertex(2)),nz=x*v-u*y;
      area+=Math.hypot(y*w-z*v,z*u-x*w,nz);
      top+=Math.abs(nz);
    }
    return top>area*.72;
  }
  // Rear glass provides a reference edge on a sedan and an opening on a
  // hatchback. A horizontal parcel shelf under the pane is not a boot lid.
  function rearLid(unknown,panes,available,o){
    if(!o.point||!panes.length||panes.length>16)return;
    const ranked=[];
    for(const i of unknown){
      const {b,c:[x,y],d:[w,l,h],part:p}=i;
      if(!available(i)||o.panelLocked?.(p)||p.alphaMode==='BLEND'&&p.alpha<.98||i.n<12||Math.abs(x)>.045||
         w<.39||w>.91||y>-.30||l>.29||b[5]<.045||h>.8||
         /bumper|grille|diffuser|trim|shelf|floor|liner|roof|undertray|decal|livery|玻璃|后杠|底盘/i.test(p.name+' '+p.material))continue;
      for(const pane of panes){
        const g=pane.b;
        const hatch=h>.32&&b[2]<g[2]-.12&&b[5]>=g[5]-.035&&
          b[0]<=g[0]+.01&&b[3]>=g[3]-.01&&b[1]<=g[1]+.01&&b[4]>=g[4]-.025;
        const deck=h<.36&&l>.07&&b[1]<g[1]-.055&&Math.abs(b[4]-g[1])<Math.min(.035,.18*l)&&
          Math.abs(b[5]-g[2])<.12&&w>.76*pane.d[0];
        if(!hatch&&!deck)continue;
        // Prefer the outer layer beside the window over a wider interior
        // backing that can extend down to the cargo floor.
        ranked.push({i,hatch,rank:b[5]-b[1]-.5*Math.abs(w-pane.d[0])-.25*h});
        break;
      }
      if(ranked.length>64)return;
    }
    for(const {i,hatch} of ranked.sort((a,b)=>b.rank-a.rank)){
      // The candidate must be a substantial projected surface. This keeps
      // gaskets and window mouldings from moving instead of the outer skin.
      const a=hatch?2:1,{part,faces,d}=i,stride=Math.ceil(faces.length/4096);
      let area=0;
      for(let k=0;k<faces.length;k+=stride){
        const v=j=>o.point(part,part.indices[faces[k]*3+j]),p=v(0),q=v(1),r=v(2);
        area+=Math.abs((q[0]-p[0])*(r[a]-p[a])-(q[a]-p[a])*(r[0]-p[0]));
      }
      if(area*stride>2*d[0]*d[a]*(hatch ? .23:.34))return i;
    }
  }
  function bodyGroups(items,options={},assigned=new Map()){
    const out=new Map(),unknown=[],cabin=[],found=new Set(assigned.values()),labels=new Map();
    for(const item of items){
      if(assigned.has(item))continue;
      const p=item.part;
      if(!labels.has(p))labels.set(p,[compact(p.name),compact(p.material)]);
      const [name,mat]=labels.get(p);
      let key=classify(item,name,mat);
      // An unlabelled light source can be a dash display. Restrict this
      // fallback to compact, exterior emitters at the ends of the car.
      if((!key||key==='glass'||key==='body')&&options.emissive?.has(p)&&
         ['其他','车身','玻璃'].includes(p.role)&&Math.abs(item.c[1])>.285&&
         item.d[1]<.19&&item.d[2]<.4&&item.c[2]>-.36&&item.c[2]<.33)key='lights';
      if(!key)unknown.push(item);
      if(!key || (key==='interior' && !cockpit.test(name+' '+mat) &&
          !/steeringcolumn|shifter|doorcard|console|pedal|mirror|seatbelt|安全带/.test(name+' '+mat)))cabin.push(item);
      if(key)found.add(key);
      out.set(item,key||'body');
    }
    const available=i=>out.get(i)==='body'||out.get(i)==='interior';
    function collect(key,anchor,source,pad,prior){
      if(!anchor)return;
      prior?.set(anchor,out.get(anchor));
      out.set(anchor,key);
      for(const i of source)if(available(i)&&inside(i,anchor,pad)){
        prior?.set(i,out.get(i));
        out.set(i,key);
      }
    }
    // A low deck can be as flat and wide as a spoiler. Check the window
    // joint first. A separate wing or roof lip remains eligible below.
    const rearPanes=items.filter(i=>out.get(i)==='glass'&&rearPane(i));
    if(!found.has('trunk')){
      const rear=rearLid(unknown,rearPanes,available,options);
      if(rear){out.set(rear,'trunk');found.add('trunk')}
    }
    // Geometry supplements missing semantics only. A named part always wins.
    if(!found.has('wing')){
      // A parcel shelf, the rear screen surround and a folded roof can
      // have the same span as an aerofoil. Look for an exposed top surface
      // at the trailing edge of the deck or just above the rear glass.
      const panes=items.filter(i=>out.get(i)==='glass'&&rearPane(i));
      const trimOnly=i=>/gasket|weatherstrip|parcel|shelf|windowframe|headliner|convertibletop|softtop|密封|搁板|顶篷/.test(labels.get(i.part).join(' '))||
        /^(gap|seal|frit|rubber|weatherstrip|seam)\d*$/.test(labels.get(i.part)[1]);
      const wing=unknown.filter(({c:[x,y,z],d:[w,l,h],n})=>n>=32 && Math.abs(x)<.045 &&
        y<-.3 && z>.15 && w>.51 && l>.022 && l<.19 && h<.21).sort((a,b)=>b.d[0]-a.d[0])
        .slice(0,32).find(i=>{
          if(!available(i)||trimOnly(i)||options.panelLocked?.(i.part)||i.part.alphaMode==='BLEND')return false;
          const above=panes.some(p=>i.c[2]>=p.b[5]&&i.b[1]<p.b[4]&&i.b[4]>p.b[1]);
          if(!above&&(i.b[1]>-.4||panes.some(p=>i.b[1]>=p.b[1]-.012&&i.b[4]<=p.b[4]+.02)))return false;
          return !options.point||horizontal(i,options);
        });
      if(wing)collect('wing',wing,unknown.filter(i=>i===wing||!trimOnly(i)&&!options.panelLocked?.(i.part)),[.015,.012,.038]);
    }
    if(!found.has('mirror_l')&&!found.has('mirror_r')){
      const mirrors=paired(unknown.filter(({c:[x,y,z],d:[w,l,h],n})=>
        n>=40 && Math.abs(x)>.38 && y>.015 && y<.24 && z>.05 && z<.32 &&
        w>.025 && w<.15 && l>.006 && l<.085 && h>.04 && h<.17));
      for(const i of mirrors)collect(side('mirror',i.c[0]),i,unknown,[.012,.01,.017]);
    }
    const dim=options.dim||[1.85,4.6,1.4];
    if(!found.has('steering')){
      const sign=options.rightHandDrive?1:-1;
      const wheel=cabin.filter(({c:[x,y,z],d:[w,l,h],n})=>{
        const ratio=w*dim[0]/(h*dim[2]);
        return n>=100 && sign*x>.07 && sign*x<.29 && y>-.08 && y<.2 && z>-.035 && z<.25 &&
          w>.11 && w<.24 && h>.14 && h<.39 && ratio>.72 && ratio<1.7 && l*dim[1]<.55*w*dim[0];
      }).sort((a,b)=>b.n-a.n)[0];
      // A large depth allowance also captures the stationary column and
      // dash controls behind a shallow rim. Scale it with the rim itself.
      if(wheel){
        const depth=Math.min(.017,.15*wheel.d[0]*dim[0]/dim[1]);
        const controls=cabin.filter(i=>!fixedControls.test(labels.get(i.part).join(' ')));
        // A bounding-box estimate is provisional when an anonymous mesh
        // also contains a shell and seats. Never mark named controls here.
        const prior=new Map();
        collect('steering',wheel,controls,[.015,depth,.018],prior);
        Object.defineProperty(out,'estimatedSteering',{value:{wheel,prior}});
      }
    }
    if(!found.has('seat_l')&&!found.has('seat_r')){
      const seats=paired(cabin.filter(({c:[x,y],b,d:[w,l,h],n})=>
        n>=80 && Math.abs(x)>.09 && Math.abs(x)+w/2<.38 && y>-.2 && y<.09 &&
        w>.15 && w<.32 && l>.08 && l<.28 && h>.39 && b[2]<-.16 && b[5]>.085));
      // Above the cushion, the front half of a seat's bounding box is empty
      // space. Keep nearby dash controls and the steering column out of it.
      for(const i of seats)collect(side('seat',i.c[0]),i,
        cabin.filter(p=>p.c[1]<i.c[1] || p.b[5]<i.c[2]+.035),[.009,.013,.035]);
    }
    for(const key of ['hood','trunk'])if(!found.has(key)){
      const panes=key==='trunk'?rearPanes:items.filter(i=>out.get(i)==='glass'&&
        Math.abs(i.c[0])<.06&&i.c[1]>.05&&i.c[2]>.08&&i.d[0]>.35&&i.d[2]>.115);
      const candidates=unknown.filter(i=>{
        const {c:[x,y,z],d:[w,l,h],n}=i;
        if(options.panelLocked?.(i.part)||i.part.alphaMode==='BLEND'&&i.part.alpha<.98||
           panes.some(p=>i.b[1]>=p.b[1]-.022&&i.b[4]<=p.b[4]+.03&&i.b[5]<=p.b[5]))return false;
        return available(i) && n>=32 && Math.abs(x)<.04 && (key==='hood'?y:-y)>.23 &&
          Math.abs(y)<.43 && z>-.095 && z<.24 && w>.44 && w<.93 && l>.115 && l<.35 && h<.36;
      }).sort((a,b)=>b.d[0]*b.d[1]-a.d[0]*a.d[1]);
      const lid=candidates.slice(0,8).find(i=>horizontal(i,{...options,dim}));
      if(lid)out.set(lid,key);
    }
    return out;
  }
  M.bodyGroups=bodyGroups;
})();
