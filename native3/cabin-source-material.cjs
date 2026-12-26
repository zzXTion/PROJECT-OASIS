'use strict';
const V=require('./workshop.cjs');
const {loadImages}=require('./colour-input.cjs');
const {measure,sampler}=require('./cabin-sample.cjs');
const {finishes,fromSelector}=V.cabin;
const auxSlots=['mr','ao','specular','specularColor','clearcoat','clearcoatRoughness','transmission','sheenColor','sheenRoughness'];
const selector=name=>finishes[name].selector;
const manual=p=>{
  const name=(p.cabinEdit??p.edit)?.cabinFinish;
  return !!name&&name!=='auto';
};

// Only the existing opaque cabin selectors have a verified write/read path.
// Studio roughnesses are proxies for choosing between them. Never pack F0,
// AO or metalness into unverified alpha lanes or multiply them into albedo.
function response(p,mat,images){
  const named=V.cabin.label(p),base=p.cabinFinish;
  const pbr=mat.pbrMetallicRoughness||{},ext=mat.extensions||{};
  const mr=!!p.textures?.mr,metalEvidence=mr||pbr.metallicFactor!=null;
  const glossEvidence=mr||pbr.roughnessFactor!=null||!!ext.KHR_materials_clearcoat;
  const props=p.cabinPbr||V.model._materials.materialProfile(mat);
  const lamp=props.emissiveStrength>0&&props.emissiveFactor.some(x=>x>0);
  if(manual(p))return {reason:'manual'};
  if(p.role!=='内饰'&&!p.cabinOwnership)return {reason:'trim'};
  if(p.cabinGraphic||lamp&&props.unlit||named==='display')return {reason:'graphic',fixed:'display'};
  if(props.unlit)return {reason:'unlit'};
  // A glTF emissive map is independent of unlit. It can illuminate both
  // controls and screens. Only promote distinct instrument-sized panels
  // with measured lit and dark regions, never every use of a shared map.
  if(lamp&&p.textures?.emission&&(mat.alphaMode??'OPAQUE')==='OPAQUE'){
    const screen=emissivePanels(p,props,images);
    if(screen)return {reason:'graphic',fixed:'display',screen};
  }
  // Preserve explicitly authored substrates. Only opaque regions of an
  // otherwise generic atlas can supply evidence for a different substrate.
  if(named)return {reason:'label'};
  if(!metalEvidence&&!glossEvidence&&!ext.KHR_materials_sheen)return {reason:'insufficient'};
  const fallback=base==='metal'&&!metalEvidence?'plastic':base;
  // Compare the normal-incidence GGX highlight against a neutral dielectric
  // (peak approximately proportional to F0 / roughness^4). This adjusts the
  // nearest preset only. It does not replace the measured source values.
  function choose(r,m,f0,coat,coatR,transmission,sheen,opacity){
    if(transmission>0||opacity<.99)return fallback;
    if(metalEvidence&&m>=.65)return 'metal';
    if(sheen>0)return 'fabric';
    if(!glossEvidence||base==='leather')return fallback;
    if(metalEvidence&&m>.35)return fallback;
    const equivalent=f0>0?Math.min(1,r*Math.pow(.04/f0,.25)):1;
    const width=(1-coat)*equivalent**2+coat*coatR**2;
    // Use a low-gloss dielectric for matte regions only when closer to its
    // response than to plastic. A smooth substrate is not proof of a screen,
    // and MR alone cannot distinguish a leather grain from a carbon weave.
    const matte=finishes.fabric.roughness**2,plastic=finishes.plastic.roughness**2;
    return Math.abs(width-matte)<Math.abs(width-plastic)?'fabric':'plastic';
  }
  return {reason:mr?'mr':'factors',choose};
}
// Share edges only between exactly coincident corners. A seam may duplicate
// vertex indices, while a nearby unconnected switch has its own substrate.
function neighbours({positions:p,indices:ix}){
  const n=p.length/3,ids=new Uint32Array(n),vertices=new Map();
  for(let i=0;i<n;i++){
    const key=p[3*i]+'/'+p[3*i+1]+'/'+p[3*i+2];
    let id=vertices.get(key);
    if(id===undefined)vertices.set(key,id=i);
    ids[i]=id;
  }
  vertices.clear();
  const edges=new Map(),adj=new Int32Array(ix.length).fill(-1);
  for(let i=0;i<ix.length;i++){
    const a=ids[ix[i]],b=ids[ix[i%3===2?i-2:i+1]];
    if(a===b)continue;
    const key=a<b?a*n+b:b*n+a,other=edges.get(key);
    if(other===undefined){edges.set(key,i);continue}
    // Do not bridge coincident sheets over non-manifold edges.
    if(other<0)continue;
    if(adj[other]!==-1){
      const near=3*adj[other],face=Math.floor(other/3);
      for(let j=near;j<near+3;j++)if(adj[j]===face)adj[j]=-1;
      adj[other]=-1;edges.set(key,-1);continue;
    }
    adj[i]=Math.floor(other/3);adj[other]=Math.floor(i/3);
  }
  return adj;
}
// A woven map describes subtriangle reflectance, not triangular plates of
// two different materials. In regions where individual triangles mix the
// two responses, require a coherent neighbourhood before changing surface.
function coherent(part,tags,uncertain,weights,fallback,sample){
  const n=tags.length,previous=tags.slice();
  let mixed=0;
  for(let i=0;i<n;i++)if(uncertain[i])mixed+=weights[i];
  sample.mixedPixels=mixed/sample.area;
  const seen=new Uint8Array(n),queue=new Uint32Array(n),core=new Uint8Array(n);
  const adj=neighbours(part);
  for(let i=0;i<n;i++){
    if(!tags[i]||uncertain[i])continue;
    core[i]=1;
    for(let j=3*i;j<3*i+3;j++){
      const k=adj[j];
      if(k>=0&&(uncertain[k]||tags[k]!==tags[i]))core[i]=0;
    }
  }
  const votes=new Float64Array(256);
  for(let seed=0;seed<n;seed++)if(!seen[seed]&&tags[seed]){
    queue[0]=seed;seen[seed]=1;votes.fill(0);
    let total=0,unstable=0,end=1,cuts=0,links=0,dominant=fallback;
    for(let at=0;at<end;at++){
      const i=queue[at],tag=tags[i];
      total+=weights[i];
      if(uncertain[i])unstable+=weights[i];
      else votes[tag]+=weights[i];
      for(let j=i*3;j<i*3+3;j++){
        const k=adj[j];if(k<0||!tags[k])continue;
        if(!seen[k]){queue[end++]=k;seen[k]=1}
        links++;if(tags[k]!==tag)cuts++;
      }
    }
    const texture=unstable>total/3||(end>4&&cuts*3>links);
    for(let j=0;j<end;j++){
      const t=previous[queue[j]];
      if(votes[t]>votes[dominant])dominant=t;
    }
    if(texture&&votes[dominant]<total*2/3)dominant=fallback;
    for(let j=0;j<end;j++){
      const i=queue[j],tag=previous[i];
      let same=0,different=0,inside=0;
      for(let h=i*3;h<i*3+3;h++){
        const k=adj[h];if(k<0||!previous[k])continue;
        if(previous[k]===tag&&!uncertain[k]){same++;inside+=core[k]}
        else different++;
      }
      if(uncertain[i]||texture&&tag!==dominant&&(!core[i]||inside!==same||inside<2)||
          !same&&different>=2&&end>3)tags[i]=dominant;
    }
  }
  let changed=0;
  for(let i=0;i<n;i++)if(tags[i]!==previous[i])changed++;
  sample.suppressedFaces=changed;
}
// Evaluate the authored emission coordinates, including repeat/clamp and
// separate UV transforms. A single primitive can hold several displays.
// It must be safe to route the whole primitive, including its small rims.
function emissivePanels(p,props,images){
  const {positions:v,indices:f,textures:{emission:t}}=p,img=images?.get(t.imageIndex);
  const owner=p.cabinOwnership;
  const cockpit=(p.role==='其他'||p.role==='车身')&&owner?.id===p.id&&
    owner?.reason==='cockpit-zone'&&owner.confidence>=.9;
  if(!img||!v?.length||v.length%3||!f?.length||f.length%3||f.length>3*8192||v.length>3*24576||
    p.role!=='内饰'&&!cockpit||p.link!=='chassis'||p.cabinEdit?.color||p.edit?.color||
    p.nativePaint||p.sourceLens||p.lampName||p.lampLens||p.lampHousing||p.mirrorLens||
    p.diodeStrip||p.ledFloor||p.emblem||props.transmissionFactor>0||
    (p.alphaMode??'OPAQUE')!=='OPAQUE'||(p.alpha??1)<.99||
    /badge|emblem|logo|sticker|decal|speaker|grille|switch|button|legend|label|lamp|lens|mirror|glass|bezel|车标|贴纸|按钮|开关|玻璃|镜面/i
      .test([p.name,p.material].join(' ')))return;
  const s=sampler(t,img,v.length/3),uv=t.uv,scale=props.emissiveFactor;
  const peak=Math.max(...scale);
  if(!s||!(peak>0&&Number.isFinite(peak)&&Number.isFinite(props.emissiveStrength))||
    !scale.every(x=>x>=0&&Number.isFinite(x)))return;
  const adj=neighbours(p),visited=new Uint8Array(f.length/3);
  let total=0,accepted=0,panels=0,lit=0;
  const count=2048;
  for(let seed=0;seed<visited.length;seed++)if(!visited[seed]){
    const group=[seed],mass=[],lo=[Infinity,Infinity,Infinity,Infinity],hi=lo.map(()=>-Infinity);
    let area=0,projected=0,chart=0,largest=0,plane;
    visited[seed]=1;
    for(let i=0;i<group.length;i++){
      const j=3*group[i],a=3*f[j],b=3*f[j+1],c=3*f[j+2];
      const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2];
      const u=v[c]-v[a],r=v[c+1]-v[a+1],w=v[c+2]-v[a+2];
      const nx=y*w-z*r,ny=z*u-x*w,nz=x*r-y*u;
      const weight=.5*Math.hypot(nx,ny,nz);
      if(!Number.isFinite(weight))return;
      mass.push(weight);area+=weight;projected+=.5*Math.abs(ny);
      if(weight>largest){largest=weight;plane={a,nx,ny,nz}}
      const A=2*f[j],B=2*f[j+1],C=2*f[j+2];
      chart+=.5*Math.abs((uv[B]-uv[A])*(uv[C+1]-uv[A+1])-(uv[C]-uv[A])*(uv[B+1]-uv[A+1]));
      for(let k=j;k<j+3;k++){
        const next=adj[k],q=f[k];
        if(next>=0&&!visited[next]){visited[next]=1;group.push(next)}
        const values=[v[3*q],v[3*q+2],uv[2*q],uv[2*q+1]];
        for(let h=0;h<4;h++){lo[h]=Math.min(lo[h],values[h]);hi[h]=Math.max(hi[h],values[h])}
      }
    }
    total+=area;
    if(area<.004||group.length<2)continue;
    const [width,height,du,dv]=hi.map((q,k)=>q-lo[k]);
    if(!(width>=.075&&width<=1.1&&height>=.045&&height<=.5&&width/height>=.4&&width/height<=6&&
      projected>.65*area&&projected>.6*width*height&&projected<1.06*width*height&&
      du*img.width>=32&&dv*img.height>=24&&chart*img.width*img.height>=1500&&
      chart>=.55*du*dv&&chart<=1.08*du*dv&&du<=1.05&&dv<=1.05))return;
    const {a,nx,ny,nz}=plane;
    for(const face of group)for(let j=3*face;j<3*face+3;j++){
      const k=3*f[j],offset=(v[k]-v[a])*nx+(v[k+1]-v[a+1])*ny+(v[k+2]-v[a+2])*nz;
      if(Math.abs(offset)>.06*Math.min(width,height)*2*largest)return;
    }
    // Stratify by world area so a finely tessellated button does not
    // dominate a dark dashboard. Probe each panel independently.
    if(++panels>8)return;
    let dark=0,light=0,bright=0,end=0,at=0;
    for(let i=0;i<group.length;i++){
      const j=3*group[i];
      end+=mass[i];
      while(at<count&&(at+.5)*area<end*count){
        let x=(at+.5)*Math.SQRT2%1,y=(at+.5)*Math.sqrt(3)%1;
        if(x+y>1){x=1-x;y=1-y}
        s.move(f[j],f[j+1],f[j+2],x,y);
        const value=Math.max(s.read(0)*scale[0],s.read(1)*scale[1],s.read(2)*scale[2])/peak;
        if(value<.12)dark++;
        if(value>.22)light++;
        if(value>.55)bright++;
        at++;
      }
    }
    if(dark<count*.25||light<count*.005||light>count*.7||bright<3)return;
    accepted+=area;lit+=light;
  }
  if(panels&&accepted>=.985*total)return {panels,source:'emission-map',samples:panels*count,lit};
}
function classify(part,mat,images,limit){
  const rule=response(part,mat,images),size=part.indices?.length/3;
  const perFace=rule.choose&&
    (part.textures?.mr||auxSlots.slice(2).some(k=>part.textures?.[k]))&&Number.isSafeInteger(size);
  const tags=perFace?new Uint8Array(size):null;
  // Keep connectivity and its transient edge table bounded. Extremely
  // large single primitives still receive the within-face confidence gate.
  const spatial=tags&&size<=262144&&part.positions.length<=3*524288;
  const weights=spatial?new Float64Array(size):null;
  const uncertain=spatial?new Uint8Array(size):null;
  const fallback=selector(part.cabinFinish);
  const area=new Map();
  const region=tags?new Float32Array(size*3):null;
  const sample=measure(part,mat,images,rule.choose?(i,r,m,f0,coat,coatR,tr,sheen,opacity,w,rv,mv)=>{
    let s=selector(rule.choose(r,m,f0,coat,coatR,tr,sheen,opacity));
    // A standard deviation larger than half the gap between dielectric
    // and metal votes, or crossing a matte boundary, weakens this vote.
    const weak=mv>.15**2||rv>.15**2&&r>.55&&m<.65;
    if(spatial){weights[i]=w;uncertain[i]=Number(weak)}
    else if(tags&&weak)s=fallback;
    if(tags){tags[i]=s;region[i*3]=w;region[i*3+1]=r;region[i*3+2]=m;}
    area.set(s,(area.get(s)||0)+w);
  }:null,limit);
  if(!sample.available)return {sample,reason:rule.reason==='manual'?'manual':'unavailable',primary:fallback};
  if(rule.fixed){
    if(rule.screen&&sample.missing?.length)return {sample,reason:'incomplete',primary:fallback};
    if(rule.screen)sample.screen=rule.screen;
    return {sample,reason:rule.reason,primary:selector(rule.fixed)};
  }
  if(!rule.choose||sample.missing?.some(k=>k!=='ao'))
    return {sample,reason:rule.choose?'incomplete':rule.reason,primary:fallback};
  if(spatial&&(area.size>1||!area.has(fallback)&&uncertain.some(Boolean))){
    coherent(part,tags,uncertain,weights,fallback,sample);
    area.clear();
    for(let i=0;i<size;i++)if(tags[i])area.set(tags[i],(area.get(tags[i])||0)+weights[i]);
  }
  // Use visible area, never face count, to determine a single fallback.
  const order=[...area].sort(([a,x],[b,y])=>y-x||Number(b===fallback)-Number(a===fallback)||a-b);
  const primary=order[0]?.[0]??fallback;
  const out={sample,reason:rule.reason,primary};
  if(tags&&order.length>1){
    const totals=new Map();
    for(let i=0;i<tags.length;i++){
      // Degenerate and completely transparent faces have no PBR vote.
      const s=tags[i]||primary;
      tags[i]=s;
      totals.set(s,(totals.get(s)||0)+1);
    }
    const sums=new Map();
    for(let i=0;i<size;i++){
      const key=tags[i],w=region[i*3];if(!w)continue;
      if(!sums.has(key))sums.set(key,{selector:key,area:0,roughness:0,metallic:0});
      const a=sums.get(key);a.area+=w;a.roughness+=w*region[i*3+1];a.metallic+=w*region[i*3+2];
    }
    sample.regionSamples=Array.from(sums.values(),a=>({...a,roughness:Math.min(1,a.roughness/a.area),metallic:Math.min(1,a.metallic/a.area)}));
    out.tags=tags;
    out.regions=[...totals].sort(([a],[b])=>a-b).map(([selector,faces])=>({selector,faces}));
  }
  return out;
}

async function apply(parts,model,detail,baseImages=new Map(),build,fullMR=false){
  if(!detail.cabinParts?.length)return;
  const slots=new Map(detail.cabinParts.map(p=>[p.id,p]));
  const cabin=parts.filter(p=>p.cabinFinish&&slots.has(p.id));
  const sources=new Map((model?.parts||[]).map(p=>[p.id,p]));
  const requests=new Map();
  for(const p of cabin)for(const slot of auxSlots){
    const map=p.textures?.[slot];
    if(map?.uv&&!baseImages.has(map.imageIndex))requests.set(map.imageIndex,map);
  }
  // Give the source maps a separate, bounded decoding pass. Release it
  // before normal and decal baking. Avoid re-decoding shared ORM textures.
  const audit={},priority=fullMR?new Set(cabin.map(p=>p.textures?.mr?.imageIndex).filter(i=>requests.has(i))):undefined;
  const images=requests.size&&model?.document?
    await loadImages(model,[...requests.values()],audit,priority):new Map();
  for(const [k,img] of audit.cabinSources??[])images.set(k,img);
  for(const [k,img] of baseImages)images.set(k,img);
  const samples=[];
  const faces=cabin.reduce((n,p)=>n+(p.indices?.length||0)/3,0);
  const limit=faces>2000000?3:faces>1000000?9:faces>500000?21:39;
  let mixed=0,read=0,refined=0,unavailable=0,authored=0;
  for(const p of cabin){
    const src=sources.get(p.id)??sources.get(p.sourceId);
    const materialIndex=p.materialIndex??src?.materialIndex;
    // An omitted material is legal in glTF. Also accept a standalone
    // source map with no document material table from older workshop files.
    const mat=materialIndex==null?{}:model?.document?.materials?.[materialIndex];
    const slot=slots.get(p.id),original=slot.selector;
    delete slot.regions;delete p.cabinFaceSelectors;
    if(!mat){
      samples.push({id:p.id,original,selector:original,available:false,reason:'source-unresolved'});
      unavailable++;continue;
    }
    const {sample,reason,primary,tags,regions}=classify(p,mat,images,limit);
    if(tags){
      p.cabinFaceSelectors=tags;slot.regions=regions;mixed++;
    }
    p.cabinFinish=fromSelector(primary);slot.selector=primary;
    if(primary!==original)refined++;
    if(sample.available&&sample.usesMR)read++;
    if(!sample.available||sample.missing?.length)unavailable++;
    if(reason==='manual')authored++;
    samples.push({id:p.id,original,selector:primary,materialIndex:materialIndex??null,decision:reason,...sample});
  }
  detail.cabinFinishes=[...new Set(detail.cabinParts.flatMap(p=>p.regions?.map(r=>r.selector)??[p.selector]))].sort((a,b)=>a-b);
  detail.cabinMaterialStudy={mode:'source-pbr-discrete',read,refined,mixed,authored,unavailable,samples};
  if(unavailable&&build?.warnings)build.warnings.push('有 '+unavailable+' 个内饰分件缺少可用的材质采样或贴图，已保留可用信息及原有饰面。');
  return images;
}
module.exports={apply,measure,classify};
