// Resolve workshop choices in source space before simplification. Never mutate
// the source, the project, or the saved member selection while compiling.
(() => {
  'use strict';
  const V=globalThis.VW;
  const defaults=['plateCleanup','lampSides','lampSuggestions','lampPoints','cabinMaterials','deformation'];
  function activate(p){
    p.build.lampDensity??={mode:'adaptive'};
    for(const key of defaults)p.build[key]??=true;
  }
  function placeholder(part,e){
    return V.members.role(part,e)==='车牌'&&part.alphaMode!=='OPAQUE'&&part.alpha===0;
  }
  // Measure only candidate lamp primitives. Weld UV/normal seams for the
  // component count, retaining original coordinates and indexed triangle area.
  const shapes=new WeakMap();
  function measure(part){
    const {positions:p,indices:t}=part;
    if(!p?.length||!t?.length)return;
    if(shapes.has(part))return shapes.get(part);
    const welded=new Map(),ids=new Uint32Array(p.length/3),parent=[],area=[];
    function root(i){
      while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
      return i;
    }
    let size=0,max=0,d=0,first;
    for(let j=0;j<t.length;j+=3){
      let owner;
      for(let k=j;k<j+3;k++){
        const v=t[k],a=v*3;
        if(!ids[v]){
          const key=[p[a],p[a+1],p[a+2]].map(x=>Math.round(x*1e5)).join(',');
          if(!welded.has(key)){
            welded.set(key,parent.length);
            parent.push(parent.length);area.push(0);
          }
          ids[v]=welded.get(key)+1;
        }
        const r=root(ids[v]-1);
        if(owner===undefined)owner=r;
        else if(r!==owner){
          parent[r]=owner;area[owner]+=area[r];
        }
      }
      const a=t[j]*3,b=t[j+1]*3,c=t[j+2]*3;
      const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
      const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
      const face=.5*Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u);
      if(face>0)first??=a;
      area[owner]+=face;size+=face;max=Math.max(max,area[owner]);
    }
    if(!size)return;
    // A twice-swept chord is insensitive to rotation of a swept-back strip.
    for(let pass=0;pass<2;pass++){
      let next=first;
      for(const v of t){
        const k=3*v,s=(p[first]-p[k])**2+(p[first+1]-p[k+1])**2+(p[first+2]-p[k+2])**2;
        if(s>d){d=s;next=k}
      }
      first=next;
    }
    const result={diameter:Math.sqrt(d),area:size,connected:max/size,slender:d/size};
    shapes.set(part,result);return result;
  }
  const turns=/indicator|turn[ _-]?(?:signal|light|lamp)|blinker|转向灯/i;
  function lightCandidate(s,side,fraction){
    if(/chmsl|high[ _-]?mount|(?:center|centre|third|middle)[ _-]?(?:brake|stop)|brakelight_m\b|中央尾灯|高位刹车/i.test(s))return '中央尾灯';
    if(!side)return;
    if(turns.test(s)){
      if(/mirror|repeater|side[ _-]?(?:turn|indicator)|indicator_[lr]m|侧转向灯/i.test(s))return side+'侧转向灯';
      if(/rear|back|indicator_[lr]r|后转向灯/i.test(s))return side+'后转向灯';
      if(/front|indicator_[lr]f|前转向灯/i.test(s))return side+'前转向灯';
      return side+(fraction<.33?'前转向灯':fraction>.67?'后转向灯':'侧转向灯');
    }
    if(/plate[ _-]?(?:light|lamp)|牌照灯/i.test(s))return side==='左'?'牌照灯':'第二牌照灯';
    if(/drl|day[ _-]?(?:light|time|running)|日行灯/i.test(s))return side+'日行灯';
    if(/(?:high|main)[ _-]?beam|headlight[ _-]?hi|远光/i.test(s))return side+'远光';
    if(/low[ _-]?beam|headlight[ _-]?lo|dipped|近光/i.test(s))return side+'前灯';
    if(/(?:brake|stop)[ _-]?(?:light|lamp)|刹车/i.test(s))return side+'刹车灯';
    if(/revers(?:e|ing)|backup[ _-]?(?:light|lamp)|倒车/i.test(s))return side+'倒车灯';
    if(/tail[ _-]?(?:light|lamp)|尾灯/i.test(s))return side+'尾灯';
  }
  function lampsByShape(items,w,rig){
    const strips=items.filter(a=>a.shape.connected>.82&&a.shape.diameter>.085*w&&
      a.shape.diameter<.43*w&&a.shape.slender>8&&a.shape.area>.00015*w*w);
    const beams=items.filter(a=>a.shape.diameter>.04*w&&a.shape.diameter<.125*w&&
      a.shape.slender<8&&a.shape.area>.00035*w*w);
    const anchors=[];
    function mark(a,kind){
      const member=a.side+kind;
      if(!V.members.socket(member,rig.bones))return;
      a.key=member;a.byShape=true;anchors.push(a);
    }
    for(const a of strips)mark(a,'日行灯');
    if(beams.length===2){
      // Common projector layout. Require two comparable lenses at different
      // lateral positions before suggesting an inboard high beam.
      const [inner,outer]=beams.sort((a,b)=>a.sideDistance-b.sideDistance);
      const gap=(outer.sideDistance-inner.sideDistance)/w,ratio=inner.shape.area/outer.shape.area;
      if(gap>.017&&gap<.13&&Math.abs(inner.height-outer.height)<.075*w&&
        Math.abs(inner.depth-outer.depth)<.12*w&&ratio>.45&&ratio<2.2){
        mark(outer,'前灯');mark(inner,'远光');
      }
    }
    for(const a of items){
      if(a.key)continue;
      if(anchors.length&&a.shape.diameter<.05*w){
        // Small secondary emitter: use proximity to the actual nearest
        // surface, not to the middle of a long curved strip.
        let best=(.02*w)**2,nearest;
        const p=a.part.positions;
        for(const b of anchors){
          const q=b.part.positions;
          if(p.length*q.length>1800000)continue;
          for(let i=0;i<p.length;i+=3)for(let j=0;j<q.length;j+=3){
            const d=(p[i]-q[j])**2+(p[i+1]-q[j+1])**2+(p[i+2]-q[j+2])**2;
            if(d<best){best=d;nearest=b}
          }
        }
        if(nearest){a.key=nearest.key;a.byShape=true}
      }
      if(!a.key&&a.emitter&&/headlight|headlamp|前灯|大灯/i.test(a.text))a.key=a.side+'前灯';
    }
  }
  // Two nearly horizontal lamps directly above the source's rear plate are
  // a better match for the plate sockets than for adjacent reverse lights.
  // Plate triangles can be omitted from the output and still give a location.
  function auxiliary(items,plates,w,rig,ix,depthAxis,sign){
    function facing(x,axis){
      const n=x.normals;
      if(!n?.length)return 0;
      let total=0;
      for(let i=axis;i<n.length;i+=3)total+=n[i];
      return total*3/n.length;
    }
    const above=[];
    for(const item of items){
      if(!item.emitter||item.key||!item.side)continue;
      const {part:x,side,sideDistance,fraction,text,center}=item;
      if(fraction>.87&&fraction<1.01&&sideDistance<.16*w&&facing(x,1)<-.85&&
        plates.some(({bounds:b})=>center[1]>=b[4]&&center[1]-b[4]<.045*w&&
          center[ix]>b[ix]&&center[ix]<b[ix+3]&&Math.abs(center[depthAxis]-(b[depthAxis]+b[depthAxis+3])/2)<.046*w))
        above.push(item);
      if(fraction<0||fraction>.32||sideDistance<.36*w||!/side.?marker|side.?indicator|侧标|侧转向/i.test(text)||
        facing(x,ix)*sign*(side==='左'?-1:1)<.25)continue;
      // On some donors the first side repeater is on a mirror. Use the
      // structural parent, not the ordinal suffix or the mesh's name.
      const suffix=side==='左'?'l':'r';
      for(const [key,name] of Object.entries(V.members.groups.lights)){
        if(name!=='indicator_'+suffix+'m'&&name!=='indicator_'+suffix+'m1')continue;
        const node=V.members.socket(key,rig.bones),parent=rig.bones[node?.parent];
        if(parent?.name!=='wing_'+suffix+'f'&&parent?.name!=='bumper_f')continue;
        item.key=key;item.byShape=true;break;
      }
    }
    if(above.length!==2||above[0].side===above[1].side||
        Math.abs(above[0].sideDistance-above[1].sideDistance)>.015*w||
        Math.abs(above[0].center[1]-above[1].center[1])>.012*w||
        Math.abs(above[0].center[depthAxis]-above[1].center[depthAxis])>.015*w)return;
    const keys=['牌照灯','第二牌照灯'].filter(key=>V.members.socket(key,rig.bones));
    if(keys.length!==2)return;
    keys.sort((a,b)=>V.members.socket(a,rig.bones).world?.[12]-V.members.socket(b,rig.bones).world?.[12]);
    for(const a of above){a.key=keys[a.side==='左'?0:1];a.byShape=true}
  }
  // Some GLBs use two coincident primitives, one passive and one emissive.
  // Compare the actual indexed surfaces, never just their bounding boxes.
  function removeLampCopies(model,p,edits,grouped){
    const key=x=>[...x.bounds,x.positions.length,x.indices.length].join(',');
    const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
    const overlays=new Map(),overlap=[];
    for(const x of model.parts){
      const e=edits[x.id];
      if(!e?.member||!V.members.groups.lights[e.member]||e.hidden||e.offset?.some(Boolean)||
         !x.positions?.length||!x.indices?.length||V.members.role(x,e)!=='车灯')continue;
      const k=key(x);
      if(!overlays.has(k))overlays.set(k,[]);
      overlays.get(k).push(x);
    }
    if(!overlays.size)return overlap;
    for(const x of model.parts){
      if(p.edits[x.id]||edits[x.id]||grouped.has(x.id)||x.role!=='车灯'||!x.positions?.length||!x.indices?.length)continue;
      if(overlays.get(key(x))?.some(y=>equal(y.indices,x.indices)&&equal(y.positions,x.positions))){
        edits[x.id]={hidden:true};overlap.push(x.id);
      }
    }
    return overlap;
  }
  function plan(model,p,rig){
    const {front,plateCleanup,lampSides,lampSuggestions}=p.build;
    const grouped=new Set((p.sets||[]).flatMap(g=>g.ids));
    const ix=front.endsWith('Z')?0:2,sign=front==='+Z'||front==='-X'?-1:1;
    const mid=(model.bounds[ix]+model.bounds[ix+3])/2,w=model.bounds[ix+3]-model.bounds[ix];
    const edits={...p.edits},omitted=[],corrected=[],suggested=[],inferred=[],candidates=[],claimed=new Set();
    const depthAxis=ix===0?2:0,forward=front[0]==='+'?1:-1;
    const length=model.bounds[depthAxis+3]-model.bounds[depthAxis];
    const nose=model.bounds[depthAxis+(forward===1?3:0)];
    const plates=lampSuggestions?model.parts.filter(x=>x.role==='车牌'&&!edits[x.id]?.noPlate&&
      x.bounds[ix+3]-x.bounds[ix]>.12*w&&(nose-(x.bounds[depthAxis]+x.bounds[depthAxis+3])/2)*forward>.87*length):[];
    for(const x of model.parts){
      const e=edits[x.id]||{};
      if(e.hidden||e.noPlate)continue;
      if(V.plates?.suppressed?.(x,e,model,p)||plateCleanup&&(placeholder(x,e)||V.plates?.omit(x,e,rig,model,p))){
        edits[x.id]={...e,hidden:true};omitted.push(x.id);continue;
      }
      if(e.attach!==undefined||V.members.role(x,e)!=='车灯')continue;
      const delta=(e.offset?.[ix]||0)+(p.build.bodyOffset?.[ix]||0);
      const edge=Math.max(.001,.015*w);
      const a=(x.bounds[ix]+delta-mid)*sign,b=(x.bounds[ix+3]+delta-mid)*sign;
      const side=Math.max(a,b)<-edge?'左':Math.min(a,b)>edge?'右':'';
      let key=e.member;
      if(key!==undefined){
        if(lampSides&&!grouped.has(x.id)&&side&&/^(?:第二)?[左右]/.test(key)&&side!==key.match(/[左右]/)[0]){
          const next=key.replace(/[左右]/,side);
          if(V.members.socket(next,rig.bones)){
            corrected.push({id:x.id,from:key,to:next});key=next;
            edits[x.id]={...e,member:key};
          }
        }
        if(key)claimed.add(key);
      }else if(lampSuggestions){
        const text=x.name+' '+x.material;
        if(/backfac|housing|blackhole|shell|screw|bracket|trim|底座|支架|螺钉/i.test(text))continue;
        const explicit=/emitter|emissive|lightsource|发光/i.test(text);
        if(!explicit&&/glass|lens|reflect|chrome|housing|plastic|玻璃|灯罩|反射/i.test(text))continue;
        const emitter=explicit||turns.test(text)||/lights?[_ -](?:ch\d|bump|smooth)|drl|day[ _-]?(?:light|time|running)|日行灯|(?:high|low|main)[ _-]?beam|headlight[ _-]?(?:hi|lo)|dipped|远光|近光|chmsl|(?:brake|stop|reverse|reversing|backup)[ _-]?(?:light|lamp)|倒车灯|刹车灯/i.test(text);
        // Anonymous materials are eligible only for geometric suggestions.
        // Named housings, lenses and reflectors stay passive.
        if(!emitter&&(!/^(?:(?:m|mat|material|default|材质)[._ -]*)?\d*$/i.test(x.material||'')||
          /glass|lens|reflect|chrome|housing|plastic|玻璃|灯罩|反射/i.test(text)))continue;
        const fraction=(nose-(x.bounds[depthAxis]+x.bounds[depthAxis+3])/2)*forward/length;
        const key=emitter?lightCandidate(text,side,fraction):undefined,item={key,part:x,side,text,emitter,a,b};
        if(!key){
          const center=k=>(x.bounds[k]+x.bounds[k+3])*.5+(e.offset?.[k]||0)+(p.build.bodyOffset?.[k]||0);
          const depth=(nose-center(depthAxis))*forward,height=center(1);
          const elevation=(height-model.bounds[1])/(model.bounds[4]-model.bounds[1]);
          const sideDistance=Math.abs((a+b)*.5);
          Object.assign(item,{sideDistance,fraction:depth/length,center:[0,1,2].map(center)});
          if(side&&depth>=-.03*length&&depth<.29*length&&sideDistance>.1*w&&elevation>.12&&elevation<.85)
            Object.assign(item,{shape:measure(x),depth,height,sideDistance});
          item.elevation=elevation;
        }
        candidates.push(item);
      }
    }
    auxiliary(candidates,plates,w,rig,ix,depthAxis,sign);
    for(const side of ['左','右'])lampsByShape(candidates.filter(c=>c.side===side&&c.shape&&!c.key),w,rig);
    const unavailable=[],centerSplit=[];
    const index=V.compiler?.lampIndex,donor=p.route==='addon'?p.donor:p.id;
    const slots=index?.cars[donor]?.[3].map(([i])=>index.names[i]);
    const supported=key=>{const b=V.members.socket(key,rig.bones);return b&&(!slots||slots.includes(b.name))};
    const centerMissing=!supported('中央尾灯'),paired=!!(supported('左刹车灯')&&supported('右刹车灯'));
    let centerCount=0,crossing=0;
    for(const item of candidates){
      const {part:x,emitter,side,sideDistance,fraction,elevation,text}=item;
      let {key,byShape}=item;
      // Generic emissive materials often have no named groups. Use only
      // exterior emitters at the ends of the car, after specific matches.
      if(!key&&emitter&&/emissive|emitter|lightsource|发光/i.test(text)&&
          !/turn|indicator|fog|marker|interior|dashboard|转向|雾灯|内饰/i.test(text)&&elevation>.12&&elevation<.88){
        if(side&&sideDistance>.1*w&&fraction>=-.03&&fraction<.28)key=side+'前灯';
        if(fraction>.74&&fraction<1.03){
          if(side&&sideDistance>.09*w)key=side+'尾灯';
          else if(sideDistance<.05*w)key='中央尾灯';
        }
        if(key)byShape=true;
      }
      if(!key||claimed.has(key))continue;
      if(key==='中央尾灯'&&centerMissing){
        centerCount++;
        const crosses=Math.min(item.a,item.b)<-.005*w&&Math.max(item.a,item.b)>.005*w;
        if(crosses)crossing++;
        // Only explicitly opted-in, separate pieces can share the two
        // brake channels. No virtual control or duplicate center geometry.
        if(!crosses&&paired&&p.build.lampCenterSplit&&p.build.lampPoints&&p.build.lampDensity?.mode!=='stock'){
          const lateral=(item.a+item.b)/2;
          key=lateral<0?'左刹车灯':'右刹车灯';
          byShape=true;
          centerSplit.push(x.id);
        }
      }
      if(!supported(key)){unavailable.push({id:x.id,to:key});continue}
      edits[x.id]={...edits[x.id],member:key};
      const record={id:x.id,to:key};
      suggested.push(record);
      if(byShape)inferred.push(record);
    }
    if(p.build.plates?.rear?.off)for(const [id,e] of Object.entries(edits)){
      if(!e.hidden&&['牌照灯','第二牌照灯'].includes(e.member))edits[id]={...e,member:'',detachedFrom:'lights'};
    }
    const overlap=p.build.lampPoints?removeLampCopies(model,p,edits,grouped):[];
    return {edits,omitted,corrected,suggested,inferred,unavailable,overlap,centerCount,crossing,paired,centerSplit};
  }
  V.translation={activate,plan,placeholder};
})();
