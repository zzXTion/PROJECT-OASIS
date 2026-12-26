'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const {types}=require('./effects.cjs');
const diode=require('./diode-strip.cjs');
const damage=require('./paint-damage.cjs');
const {pack,streams}=damage;

// A shared paint material can also be present on a steering wheel emblem,
// a belt buckle or a rim. Respect the actual joint after grouping/rebinding.
function eligible(p){
  if(!V.model.paintRoles.includes(p.role)||p.nativeTire||p.pane||p.mirrorLens||p.lampU||p.sourceLens)return false;
  if(p.link&&!damage.allowed(p.link)||p.sourceLink&&!damage.allowed(p.sourceLink))return false;
  if((p.alphaMode&&p.alphaMode!=='OPAQUE')||(p.alpha!=null&&p.alpha<.995))return false;
  if(p.role==='后视镜'&&V.compiler.mirrorLens(p))return false;
  const label=(p.name+' '+p.material).toLowerCase();
  return !/carbon|fib(?:er|re)glass|rubber|tyre|tire|brake|caliper|steering|interior|dashboard|cockpit|seatbelt|seat[_ -]|glass|window|windscreen|lens|emblem|badge|grille|碳纤|橡胶|轮胎|轮毂|方向盘|内饰|座椅|玻璃|镜片|车标|格栅/.test(label);
}
function area({positions:v,indices:t},sample){
  let sum=0;
  for(let i=0;i<t.length;i+=3){
    const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
    const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2];
    const u=v[c]-v[a],w=v[c+1]-v[a+1],h=v[c+2]-v[a+2];
    const weight=Math.hypot(y*h-z*w,z*u-x*h,x*w-y*u)/2;
    if(sample)sample(t[i],t[i+1],t[i+2],weight);
    sum+=weight;
  }
  return sum;
}
// The game has one shared primary surface. Pick its finish by visible area,
// so a dense trim mesh cannot turn a painted van into bare metal. A packed
// MR texture modulates both factors. Its multipliers are not measurements.
function pixel(x,wrap,n){
  if(wrap===33648)x=1-Math.abs(((x%2)+2)%2-1);
  else if(wrap!==33071)x-=Math.floor(x);
  return Math.max(0,Math.min(n-1,Math.floor(x*n)));
}
function finish(panels,images){
  let size=0,rough=0,metal=0;
  const clamp=x=>Math.max(0,Math.min(1,x));
  for(const p of panels){
    const map=p.textures?.mr,image=map&&images?.get(map.imageIndex);
    if(image&&map.uv?.length===p.positions.length/3*2){
      // Sample the centre of each actual triangle. UV transforms were
      // applied on import. G and B are linear glTF data, never sRGB.
      const {uv,wrapS,wrapT}=map,{width,height,rgba}=image;
      const r=clamp(p.roughness??1)/255,m=clamp(p.metalness??1)/255;
      area(p,(a,b,c,weight)=>{
        const x=pixel((uv[2*a]+uv[2*b]+uv[2*c])/3,wrapS,width);
        const y=pixel((uv[2*a+1]+uv[2*b+1]+uv[2*c+1])/3,wrapT,height);
        const offset=4*(x+width*y);
        size+=weight;rough+=weight*r*rgba[offset+1];metal+=weight*m*rgba[offset+2];
      });
      continue;
    }
    const weight=area(p);
    if(!Number.isFinite(weight)||weight<=0)continue;
    const scalar=!p.textures?.mr&&Number.isFinite(p.roughness)&&Number.isFinite(p.metalness);
    const specified=scalar&&(p.roughness!==1||p.metalness!==1);
    size+=weight;
    rough+=weight*(specified?clamp(p.roughness):.36);
    metal+=weight*(specified&&p.metalnessSpecified!==false?clamp(p.metalness):0);
  }
  if(!size)return;
  if(rough/size>=.64)return 'matte';
  if(metal/size>=.65)return 'metallic';
  if(rough/size>=.46)return 'satin';
  return 'solid';
}
// Rank colours by painted surface area, not tessellation density. Only
// untextured, primary body finishes participate in automatic selection.
function select(parts,paintParts={},sourceIds){
  assert(paintParts&&typeof paintParts==='object'&&!Array.isArray(paintParts),'invalid paint selection');
  // A binding change can turn a previously painted part into glass or a
  // tyre. Validate saved IDs in the editor model. Only surviving, eligible
  // parts are considered for the final mesh below.
  // The editor's own grouped islands can also have a sourceId. Follow it
  // only on additional child pieces made by the physical split pass.
  const sourceOf=p=>p.sourceLink?p.sourceId:p.id;
  const known=new Set(sourceIds??parts.map(sourceOf));
  for(const [id,value] of Object.entries(paintParts))
    assert(known.has(id)&&typeof value==='boolean','invalid paint override '+id);
  const candidates=new Map(),weights=new Map();
  for(const p of parts){
    if(!eligible(p)||!/^#[0-9a-f]{6}$/i.test(p.color))continue;
    const colour=p.color.toLowerCase(),tag=p.material||'';
    const marked=p.paintable??/paint|body[_ -]?colou?r|车漆|喷漆/i.test(tag);
    const auto=marked&&!Number.isInteger(p.imageIndex)&&
      !/secondary|accent|stripe|decal|livery|trim|plastic|副色|副漆|贴花|拉花/i.test(tag);
    const source=sourceOf(p);
    const manual=Object.hasOwn(paintParts,source)?paintParts[source]:undefined;
    if(!auto&&!manual)continue;
    const size=area(p);
    if(!(size>0&&Number.isFinite(size)))continue;
    candidates.set(p.id,{colour,auto,manual,size});
    if(auto)weights.set(colour,(weights.get(colour)||0)+size);
  }
  function dominant(areas){
    let primary=null,largest=0;
    for(const [colour,size] of areas)if(size>largest){primary=colour;largest=size}
    return primary;
  }
  const primary=dominant(weights);
  // Excluding a panel must not silently transfer the paint mask to another
  // colour. A manual-only selection can supply a missing primary colour.
  const ids=[],selected=new Map();
  for(const [id,{auto,colour,manual,size}] of candidates){
    if(!(manual??(auto&&colour===primary)))continue;
    ids.push(id);selected.set(colour,(selected.get(colour)||0)+size);
  }
  return {ids,primary:selected.has(primary)?primary:dominant(selected)};
}

// Fit once in vehicle coordinates, before any LOD reduction. All four
// render layers and neighbouring panels then agree at the same position.
function frame(parts){
  const map=V.compiler.surfaceMap.fit(parts);
  assert(map,'missing body paint projection');
  return map;
}
// Reuse the textured surface tangent generator without changing the primary
// paint selector or binding this draw to a source atlas.
function tangents(part,uv){
  const count=uv.length/2,bytes=new Uint8Array(count*4);
  V.compiler._drawable.badgeVertices({bytes,count,lanes:[{ch:11,start:0,width:4}]},
    {positions:part.positions,normals:part.normals,ids:part.ids??part.indices,badgeUV:uv});
  return new DataView(bytes.buffer);
}
function offsets(fields){
  const starts={};
  for(const ch of [1,12,13,3,4,14,15]){
    const f=fields[ch];
    if(ch===13&&!f)continue;
    assert(f?.width===4&&f.format===([1,12,13].includes(ch)?38:40),'invalid body paint lane');
    starts[ch]=f.offset??f.start;
  }
  return starts;
}
function apply(vb,part,map){
  assert.equal(vb.count,part.positions.length/3);
  const view=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.byteLength);
  const starts=offsets(Object.fromEntries(vb.lanes.map(l=>[l.ch,l])));
  const uv=streams(part,map,13 in starts,(i,ch,value)=>view.setUint32(starts[ch]+i*4,value,true));
  const lane=vb.lanes.find(l=>l.ch===11);
  if(lane)vb.bytes.set(new Uint8Array(tangents(part,uv).buffer),lane.start);
}
function verify(gpu,vb,part,map){
  assert.equal(vb.n,part.positions.length/3);
  const starts=offsets(vb.fields);
  const uv=streams(part,map,13 in starts,(i,ch,value)=>
    assert.equal(gpu.getUint32(starts[ch]+i*4,true),value,'native paint stream mismatch'));
  const lane=vb.fields[11];
  if(lane){
    const expected=tangents(part,uv);
    for(let i=0;i<vb.n;i++)assert.equal(gpu.getUint32(lane.offset+4*i,true),expected.getUint32(4*i,true),
      'native paint tangent mismatch');
  }
}
// Source IDs are coalesced into draws per joint and surface. Follow the
// actual joint stream on every layer, including the low pass in the mid ZFT.
// No source model or fitted projection is available on later registration.
function checkDraws({levels,gpu,buffer},bones,level,summary){
  const a=summary.appearance,paint=a?.paint;
  if(!paint)return [];
  assert.equal(levels.length,level==='mid'?2:1,'unexpected paint layers');
  const parts=new Map(summary.assignments.map(p=>[p.id,p]));
  // Render-only instrument faces keep their original collision and motion
  // owner. Require the reported parent, chart and actual source assignment.
  for(const {id,evidence:e} of a.interiorDisplay?.parts??[]){
    if(!e||id===e.source)continue;
    const parent=parts.get(e.source);
    assert(parent?.link==='chassis'&&!parent.pane&&(!parts.has(id)||
      parts.get(id).link===parent.link&&parts.get(id).inferredDisplay?.source===e.source)&&
      id.startsWith(e.source+'~display')&&/^[1-9]\d*$/.test(id.slice(e.source.length+8))&&
      Object.hasOwn(a.tiles,e.source)&&Object.hasOwn(a.tiles,id)&&
      a.cabinParts.some(r=>r.id===id&&r.selector===57)&&
      !a.paint.ids.includes(e.source)&&!a.paint.ids.includes(id)&&
      require('./interior-display-infer.cjs').qualifies(e),'invalid instrument face owner');
    parts.set(id,{id,link:parent.link});
  }
  const covers=new Set(summary.lamps?.sourceLenses?.map(p=>p.link)||
    summary.assignments.filter(p=>p.sourceLens).map(p=>p.link));
  const targets=new Set(),atlas=new Set(),fixed=new Set();
  const passes=require('./atlas-shader.cjs').passes(a,null,level),cabin=new Set(),interior=new Map();
  if(a.doorEdges)for(const p of a.doorEdges.panels)cabin.add(p.link+'/'+a.doorEdges.selector);
  for(const {id,selector,regions} of a.cabinParts||[]){
    assert(Object.hasOwn(a.tiles,id)&&parts.has(id)&&a.cabinFinishes.includes(selector)&&
      V.cabin.fromSelector(selector)&&!interior.has(id),'invalid cabin finish assignment');
    interior.set(id,selector);
    cabin.add(parts.get(id).link+'/'+selector);
    for(const region of regions||[]){
      assert(a.cabinFinishes.includes(region.selector)&&V.cabin.fromSelector(region.selector),'invalid cabin region selector');
      cabin.add(parts.get(id).link+'/'+region.selector);
    }
  }
  const ids=new Set(paint.ids);
  assert(ids.size===paint.ids.length&&(!ids.size||paint.mode==='native'),'invalid paint targets');
  for(const id of ids){
    const p=parts.get(id);
    assert(p&&!p.pane&&damage.allowed(p.link)&&(!p.sourceLink||damage.allowed(p.sourceLink)),'invalid paint joint');
    targets.add(p.link);
  }
  for(const id of Object.keys(a.tiles||{})){
    const p=parts.get(id);
    assert(a.mode==='source'&&p&&!p.pane&&!ids.has(id),'invalid paint atlas target');
    if(!interior.has(id))atlas.add(p.link);
  }
  for(const [id,p] of parts)if(!ids.has(id)&&!p.pane&&!Object.hasOwn(a.tiles||{},id))fixed.add(p.link);
  const lined=new Set();
  if(level!=='base'&&summary.outlets?.rigBindings){
    const {rig,items,rigBindings}=summary.outlets;
    assert(rig&&Array.isArray(rigBindings)&&rigBindings.length<=2*items.length,'invalid exhaust binding');
    const seen=new Set();
    for(const {part,socket,bone,faces} of rigBindings){
      const p=parts.get(part),key=socket+'/'+bone;
      assert(p?.link==='chassis'&&!p.pane&&!ids.has(part)&&Number.isInteger(faces)&&faces>0,'invalid exhaust surface');
      assert(items.some(s=>s.name===socket)&&!seen.has(key),'invalid exhaust socket');
      assert(['exhaust_tip_lr','exhaust_midsec_mesh'].includes(bone)&&bones.some(b=>b.name===bone),'invalid exhaust mesh');
      seen.add(key);
      (Object.hasOwn(a.tiles||{},part)?atlas:fixed).add(bone);
    }
  }
  for(const id of a.lining?.ids||[]){
    const p=parts.get(id);
    assert(p?.sourceLink==='chassis'&&damage.allowed(p.link)&&p.link!=='chassis'&&!p.pane,'invalid panel lining');
    lined.add(p.link);
    (a.mode==='source'?atlas:fixed).add(p.link);
  }
  const legacy=/^0\.12\.[12]$/.test(summary.tool);
  return levels.map((draws,i)=>{
    const low=level==='base'||i===1,body=low?types.low:types.paint;
    const plan=require('./interior-plan.cjs');
    const atlasStart=diode.atlasStart(draws,summary.lamps,level,a)+plan.extra(a,level);
    const slots=diode.slotsIn(draws,summary.lamps,level);
    if(ids.size&&!legacy)damage.verifyMaterial(buffer,gpu.byteOffset,low);
    const seen=new Set(),backs=new Map();
    let triangles=0;
    for(const draw of draws){
      const {effect,shader,vb}=draw,{n,fields}=vb;
      const joint=fields[8],colour=fields[1];
      assert(n>0&&joint?.width===2&&colour?.width===4,'invalid paint streams');
      const index=gpu.getUint16(joint.offset,true),name=bones[index]?.name;
      const selector=gpu.getUint8(colour.offset+3);
      const bound=require('./interior-render.cjs').binding(buffer,a,level,i,shader);
      const projector=bones[index]?.lampControl&&/^headlight_[lr]$/.test(name)&&
        summary.lamps?.drlSurface==='switched'&&summary.lamps?.strips?.[name]?.projectorFaces===60;
      assert(name,'invalid paint binding');
      if(bones[index].lampLens){
        const tube=summary.lamps?.ribbon?.[bones[bones[index].parent].name]?.emitter==='tube';
        assert(selector===255&&effect===types.trim&&shader===(tube?slots.cover:3),'lamp lens has the wrong material');
      }else if(require('./interior-pane.cjs').is(bound)){
        const pane=require('./interior-pane.cjs'),owner=pane.get(a,bound);
        assert(parts.get(owner.id)?.link===name&&interior.get(owner.id)===43,'unassigned cabin pane');
        pane.verifyDraw(gpu,draw,bones[index]);
      }else if(effect===types.trim){
        assert(covers.has(name)&&fixed.has(name),'unexpected transparent lamp cover');
        require('./lamp-lenses.cjs').checkDraw(gpu,draw,bones[index]);
      }else if(bones[index].lampControl){
        const r=summary.lamps?.ribbon?.[name];
        if(level!=='base'&&r?.ledFloor&&effect===0x5a693bbe){
          assert(selector===255&&r.emitter==='tube'&&shader===slots.ledIndex,'invalid static lamp floor binding');
        }else if(level!=='base'&&(diode.usesDiode(r)||r?.emitter==='tube'&&effect===diode.effect)){
          assert(selector===255&&effect===diode.effect&&shader===slots.dynamicIndex,'invalid strip paint binding');
        }else{
          assert((selector===11||projector&&selector===23)&&effect===(low?types.low:types.lamp)&&shader===(low?1:2),
            'lamp emitter uses a paint surface');
        }
      }else if(bound){
        if(bound===plan.displayKey)assert(effect===0x5a693bbe&&selector===255&&cabin.has(name+'/57'),'wrong screen binding');
        else assert(effect===body&&cabin.has(name+'/'+selector),'wrong original surface binding');
      }else if(effect===types.glass||effect===types.lamp){
        assert(selector===255&&shader===(effect===types.glass?4:2),'glass or lamp uses a paint surface');
      }else{
        assert.equal(effect,body,'unexpected paint effect');
        if(selector===120||V.cabin.fromSelector(selector)){
          const pass=passes.indexOf(require('./cabin-native.cjs').material(a,selector));
          assert(pass>=0&&shader===atlasStart+i*passes.length+pass&&
            (selector===120?atlas.has(name):cabin.has(name+'/'+selector)),'wrong paint atlas binding');
          if(selector===120&&lined.has(name)){
            const {x,y}=a.lining.tile,lane=fields[3],uv=pack((x+2)/2048,(y+2)/2048);
            const ids=V.native.fragment.indices(gpu,draw);
            let count=0;
            for(let j=0;j<ids.length;j+=3){
              if(gpu.getUint32(lane.offset+4*ids[j],true)===uv&&
                 gpu.getUint32(lane.offset+4*ids[j+1],true)===uv&&
                 gpu.getUint32(lane.offset+4*ids[j+2],true)===uv)count++;
            }
            backs.set(name,(backs.get(name)||0)+count);
          }
        }else{
          assert.equal(shader,low?1:0,'wrong paint shader');
          if(selector===0){
            assert(targets.has(name),'unexpected native paint binding');
            seen.add(name);
            const indices=V.native.fragment.indices(gpu,draw),count=indices.length/3;
            assert(Number.isInteger(count)&&count>0,'empty native paint draw');
            if(!legacy)damage.checkDraw(gpu,offsets(fields),n,indices,name,low);
            triangles+=count;
          }else{
            // Base-level lamps share the low opaque shader. Ordinary
            // unpainted panels in palette mode use the same selector.
            assert(selector===255&&fixed.has(name)&&(low||a.mode!=='source'||a.requested==='palette'&&(a.emblems?.length||a.doorEdges)),'wrong fixed paint binding');
          }
        }
      }
      const starts=selector===0&&offsets(fields);
      if(starts)assert.equal(13 in starts,low,'wrong paint declaration');
      for(let k=0;k<n;k++){
        const at=4*k;
        const tag=gpu.getUint8(colour.offset+at+3);
        assert(gpu.getUint16(joint.offset+2*k,true)===index&&(projector?tag===11||tag===23:tag===selector),
          'mixed paint binding');
        if(!starts||!legacy)continue;
        const word=ch=>gpu.getUint32(starts[ch]+at,true);
        const c12=word(12),uv=word(4);
        assert(word(1)===0&&(c12>>>8)===0x48ff80&&(c12&255)>=48&&(!low||word(13)===255)&&
          word(3)===pack(.004,.996)&&uv===word(14)&&uv===word(15)&&(uv&65535)<=8192&&(uv>>>16)<=8192,
          'invalid native paint attributes');
      }
    }
    assert(seen.size===targets.size&&triangles<=paint.triangles,'missing or excess native paint coverage');
    if(a.mode==='source'&&a.lining&&summary.layers){
      const shell=summary.layers[level].shells;
      let total=0;
      for(const {name,back,edges} of shell.panels){
        assert(lined.has(name)&&back>0&&edges>=0&&(backs.get(name)||0)>=back+edges,'missing panel lining '+name);
        backs.set(name,backs.get(name)-back-edges);
        total+=back+edges;
      }
      assert.equal(shell.triangles,total,'panel lining triangle count mismatch');
    }
    return triangles;
  });
}
module.exports={select,eligible,frame,apply,verify,checkDraws,finish,partition:damage.partition,damageReport:damage.damageReport,
  nearest:require('./palette-colours.cjs').nearest};
