'use strict';
// Collect optical evidence without changing the editor's material, grouping,
// or damage ownership. Grouped children keep their source node index.
const {png,dimensions}=require('./colour-input.cjs');
const cache=new WeakMap();
const axes={headlightcase_lf:'lf',headlightcase_rf:'rf',taillightcase_l:'lr',taillightcase_r:'rr'};
const texel=(u,n,mode)=>{
  if(mode===33648)u=Math.abs(u-2*Math.round(.5*u));
  else if(mode!==33071)u-=Math.floor(u);
  return Math.max(0,Math.min(n-1,Math.floor(u*n)));
};
// Share a byte- and pixel-bounded decode budget across both ends of this GLB.
// An unreadable map supplies no evidence, not a black or opaque sample.
function images(model){
  const bin=model?._source?.binary,doc=model?.document;
  if(!bin?.subarray||!doc)return ()=>undefined;
  if(cache.has(bin)&&cache.get(bin).doc===doc)return cache.get(bin).decode;
  const decoded=new Map();
  let bytes=24*1024*1024,pixels=16*1024*1024;
  function read(i){
    const img=doc.images?.[i],view=doc.bufferViews?.[img?.bufferView];
    if(img?.mimeType!=='image/png'||!view||view.buffer>0)return;
    const start=view.byteOffset??0,n=view.byteLength;
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(n)||start<0||n<33||n>bytes||start+n>bin.length)return;
    const block=bin.subarray(start,start+n);
    try{
      const [w,h]=dimensions(block,'image/png');
      if(w&&h&&w<=4096&&h<=4096&&w*h<=pixels){
        bytes-=n;pixels-=w*h;
        return png(block,w,h);
      }
    }catch{/* Optional colour evidence must not block inspection or manual edits. */}
  }
  function decode(p){
    const i=p.imageIndex;
    if(!Number.isInteger(i)||i<0||!p.uv)return;
    if(!decoded.has(i)&&decoded.size<16)decoded.set(i,read(i));
    return decoded.get(i);
  }
  cache.set(bin,{doc,decode});
  return decode;
}
function create({parts,model,children}){
  const decode=images(model);
  const orig=new Map((model?.parts??[]).map(p=>[p.id,p]));
  const nodes=model?.document?.nodes??[],parents=new Map(),owners=new Map(),labels=new Map();
  for(let i=0;i<nodes.length;i++)for(const j of nodes[i].children??[])parents.set(j,i);
  for(const group of children??[])if(group.role==='lamp')
    for(const id of group.ids??[])owners.set(id,group.name);
  const source=p=>orig.get(p.coverSourceId??p.id)??orig.get(p.originId)??orig.get(p.id?.split('@')[0]);
  const optical=/lamp|light|lens|emiss|reflector|projector|indicator|signal|blinker|(?:high|low|main)[ ._-]*beam|(?:^|[^a-z])(?:led|drl|chmsl)(?:$|[^a-z])|灯|透镜|转向|近光|远光|反光碗/i;
  const owner=p=>p.link??owners.get(p.id);
  function label(p){
    const key=p.coverSourceId??p.id;
    if(!labels.has(key)){
      const m=source(p),node=m?.nodeIndex??p.nodeIndex;
      const mesh=model?.document?.meshes?.[m?.meshIndex]?.name;
      const fields=[p.name,p.material,p.member];
      if(mesh&&optical.test(mesh))fields.push(mesh);
      // Skip anonymous wrappers. Stop at a scene/vehicle root rather than
      // propagating the name of the entire asset to every piece of trim.
      let i=parents.get(node);
      for(let n=0;n<32&&i!=null&&parents.has(i);n++,i=parents.get(i)){
        const name=nodes[i]?.name;
        if(!name||/^(?:object|mesh|node|group|primitive|geometry|part)?[ ._\d-]*$/i.test(name))continue;
        if(/^(?:scene|root|sketchfab|gltf[_ .-]?scene)/i.test(name))break;
        // A "front door" transform above an entire vehicle is not evidence
        // that a rear light belongs to the front. Use the nearest optical
        // ancestor only and never inherit a bare positional word.
        if(optical.test(name)||/^(?:rain|brake|reverse|tail|stop|plate|fog|turn)[ ._\d-]*$/i.test(name)){
          fields.push(name);break;
        }
      }
      labels.set(key,fields.filter(Boolean).join(' '));
    }
    return labels.get(key);
  }
  function sample(p,u,v){
    if(!Number.isFinite(u)||!Number.isFinite(v))return;
    const img=decode(p);
    if(!img)return;
    const {width:w,height:h,rgba}=img;
    const i=4*(texel(u,w,p.wrapS)+w*texel(v,h,p.wrapT));
    return [rgba[i],rgba[i+1],rgba[i+2],rgba[i+3]];
  }
  const mounts=new Set(),layers=new Map(),ambiguous=new Set();
  for(const p of parts??[]){
    const corner=axes[owner(p)];
    if(!corner||p.edit?.hidden||p.coverRole==='exclude')continue;
    mounts.add(corner);
    if(p.alphaMode!=='BLEND'||!p.uv||!Number.isInteger(p.imageIndex)||!p.indices?.length)continue;
    const key=corner+'/'+p.imageIndex;
    if(!layers.has(key))layers.set(key,[]);
    layers.get(key).push(p);
  }
  // Check the actual pixels, not the exporter-assigned material category.
  // An atlas carrying both opaque hardware and clear optics cannot tell
  // us which of its many surfaces emits light. Send these to the spatial
  // fit unless the author or an emissive channel already disambiguated it.
  for(const list of layers.values()){
    if(list.length<2||!list.some(p=>p.role==='车灯'&&!p.lampEmitter&&!p.coverRole))continue;
    let clear=false,solid=false;
    for(const p of list){
      const {indices:t,uv}=p;
      const step=3*Math.max(1,Math.ceil(t.length/48));
      for(let i=0;i<t.length&&!(clear&&solid);i+=step){
        const at=k=>(uv[2*t[i]+k]+uv[2*t[i+1]+k]+uv[2*t[i+2]+k])/3;
        const a=sample(p,at(0),at(1))?.[3]*(p.alpha??1)/255;
        if(a>.035&&a<.87)clear=true;
        if(a>=.96)solid=true;
      }
    }
    if(clear&&solid)for(const p of list)if(!p.coverRole&&!p.edit?.role&&!p.lampEmitter&&
      !Number.isInteger(p.lampTexture))ambiguous.add(p);
  }
  return {label,owner,source,sample,decode,mounts,ambiguous};
}
module.exports={create,texel,images};
