'use strict';
// A material atlas for opaque draws. The caller decodes GLB base-colour
// images to top-down RGBA8 and keeps glass on its separate render pass.
// All coordinates are in source GLB orientation, including KHR transforms
// already applied by V.model.parse. No canvas or game files are needed.
const SIZE=2048, PAD=8, REPEAT=10497, MIRROR=33648, CLAMP=33071;
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
function count(part){
  const n=part.vertexCount??part.count??(part.positions?part.positions.length/3:part.uv?part.uv.length/2:1);
  if(!Number.isSafeInteger(n)||n<0||part.uv&&part.uv.length!==2*n)throw Error('Invalid source UV count for '+part.id);
  return n;
}
function domain(uv){
  let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity;
  for(let i=0;i<uv.length;i+=2){
    const s=uv[i],t=uv[i+1];
    a=Math.min(a,s);b=Math.min(b,t);c=Math.max(c,s);d=Math.max(d,t);
  }
  if(![a,b,c,d].every(Number.isFinite))throw Error('Non-finite source UV');
  // Share nominal sheets across separate parts, e.g. four wheels. Outside
  // the unit square bake the full range. Per-vertex modulo would interpolate
  // across the wrong side of a seam on any triangle crossing an integer.
  if(a>=0&&c<=1){a=0;c=1}
  if(b>=0&&d<=1){b=0;d=1}
  return [a,b,c,d];
}
function wrap(value){
  if(value==null)return REPEAT;
  if(![REPEAT,MIRROR,CLAMP].includes(value))throw Error('Invalid GLB sampler wrap');
  return value;
}
function describe(p,images){
  const n=count(p),hex=p.color??'#ffffff';
  if(!/^#[0-9a-f]{6}$/i.test(hex))throw Error('Invalid source colour for '+p.id);
  const tint=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  const src=n&&p.uv&&p.imageIndex!=null?images.get(p.imageIndex):null;
  if(!src)return {key:hex.toLowerCase(),tint,goalW:4,goalH:4};
  const {width:w,height:h,rgba}=src;
  if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||
    !ArrayBuffer.isView(rgba)||rgba.BYTES_PER_ELEMENT!==1||rgba.length!==w*h*4)
    throw Error('Invalid source RGBA for '+p.id);
  const box=domain(p.uv),sw=wrap(p.wrapS??p.textures?.base?.wrapS),tw=wrap(p.wrapT??p.textures?.base?.wrapT);
  const key=JSON.stringify([p.imageIndex,tint,sw,tw,box]);
  // Give detailed one-off sheets first claim on native resolution. A small
  // repeating weave can cover dozens of periods in both directions.
  const du=box[2]-box[0],dv=box[3]-box[1];
  const goalW=clamp(Math.ceil(w*du),1,du>1?1024:SIZE-2*PAD);
  const goalH=clamp(Math.ceil(h*dv),1,dv>1?1024:SIZE-2*PAD);
  // Give lettering more sheet space in models with many large trim textures.
  const priority=p.art?2:1;
  return {key,tint,src,box,sw,tw,goalW:Math.min(SIZE-2*PAD,goalW*priority),
    goalH:Math.min(SIZE-2*PAD,goalH*priority),art:p.art};
}
function layout(items){
  items.sort((a,b)=>b.goalH-a.goalH||b.goalW-a.goalW);
  function pack(scale){
    let left=0,top=0,row=0;
    for(const t of items){
      const width=t.src?Math.max(1,Math.floor(t.goalW*scale)):4;
      const height=t.src?Math.max(1,Math.floor(t.goalH*scale)):4;
      if(left+width+2*PAD>SIZE){left=0;top+=row;row=0}
      if(top+height+2*PAD>SIZE)return false;
      const tile=t.tile={x:left+PAD,y:top+PAD,width,height};
      if(t.src)tile.box=t.box;
      row=Math.max(row,height+2*PAD);left+=width+2*PAD;
    }
    return true;
  }
  if(pack(1))return;
  let lo=0,hi=1;
  for(let i=0;i<12;i++){
    const mid=(lo+hi)/2;
    if(pack(mid))lo=mid;else hi=mid;
  }
  if(!pack(lo))throw Error('Too many independent source colours for one atlas');
}
// Box-filter a source sheet before repeating it. This bounds aliasing
// and avoids allocating a raster as large as its repeated UV range.
function filtered(src,du,dv,w,h){
  while(true){
    const {width:sw,height:sh,rgba:data}=src;
    const sx=sw>1&&sw*du>w*1.5?2:1,sy=sh>1&&sh*dv>h*1.5?2:1;
    if(sx===1&&sy===1)return src;
    const width=Math.ceil(sw/sx),height=Math.ceil(sh/sy),rgba=new Uint8Array(4*width*height);
    for(let y=0,j=0;y<sh;y+=sy)for(let x=0;x<sw;x+=sx,j+=4){
      const i=4*(y*sw+x),a=sx===2&&x+1<sw?4:0,b=sy===2&&y+1<sh?sw*4:0;
      for(let k=i;k<i+4;k++)rgba[j+k-i]=(data[k]+data[k+a]+data[k+b]+data[k+a+b]+2)>>2;
    }
    src={width,height,rgba};
  }
}
function axis(start,span,n,size,mode){
  const out=new Int32Array(n);
  for(let i=0;i<n;i++){
    let x=start+(i+.5)*span/n;
    if(mode===REPEAT)x-=Math.floor(x);
    if(mode===MIRROR)x=1-Math.abs(x-2*Math.floor(x/2)-1);
    out[i]=clamp(Math.floor(x*size),0,size-1);
  }
  return out;
}
function paint(color,normal,item){
  const {tile:{x,y,width:w,height:h},box,tint,sw,tw,art}=item;
  let u,v,src=item.src,n=art?.normal;
  if(art?.threshold>0)item.alpha=new Uint8Array(w*h);
  if(src){
    const du=box[2]-box[0],dv=box[3]-box[1];
    src=filtered(src,du,dv,w,h);
    if(n)n=filtered(n,du,dv,w,h);
    u=axis(box[0],du,w,src.width,sw);
    v=axis(box[1],dv,h,src.height,tw);
  }
  // Extend all four sides and corners. At 2048 px the packed native UV
  // step is one quarter texel. Leave extra room for texture filtering.
  for(let j=-PAD;j<h+PAD;j++){
    const row=src?v[clamp(j,0,h-1)]*src.width:0;
    let at=4*((y+j)*SIZE+x-PAD);
    for(let i=-PAD;i<w+PAD;i++,at+=4){
      const k=src?4*(row+u[clamp(i,0,w-1)]):0;
      for(let c=0;c<3;c++)color[at+c]=src?Math.round(src.rgba[k+c]*tint[c]/255):tint[c];
      if(n)for(let c=0;c<3;c++)normal[at+c]=n.rgba[k+c];
      if(item.alpha&&i>=0&&i<w&&j>=0&&j<h)item.alpha[j*w+i]=src.rgba[k+3];
      color[at+3]=255;
    }
  }
}
function makeAtlas(parts,images=new Map()){
  const unique=new Map(),refs=new Map();
  for(const p of parts){
    const id=String(p.id);
    if(p.id==null||!id||refs.has(id))throw Error('Invalid or duplicate material part id '+id);
    const item=describe(p,images);
    if(!unique.has(item.key))unique.set(item.key,item);
    refs.set(id,unique.get(item.key));
  }
  const items=[...unique.values()];
  layout(items);
  const color=new Uint8Array(SIZE*SIZE*4),normal=new Uint8Array(color.length);
  // Same neutral normal as src/compiler/15-badge-art.js.
  new Uint32Array(normal.buffer).fill(0xffff8080);
  for(const t of items)paint(color,normal,t);
  const tiles=Object.fromEntries(Array.from(refs,([id,item])=>[id,item.tile]));
  const masks=new Map();
  for(const [id,item] of refs)if(item.alpha?.some(x=>x<item.art.threshold*255))masks.set(id,item.alpha);
  return {color,normal,tiles,masks};
}
function coordinates(part,tile){
  const {x,y,width:w,height:h,box}=tile,uv=part.uv,out=new Float32Array(count(part)*2);
  const u=box&&box[2]-box[0],v=box&&box[3]-box[1];
  for(let i=0;i<out.length;i+=2){
    const s=uv&&u?(uv[i]-box[0])/u:.5,t=uv&&v?(uv[i+1]-box[1])/v:.5;
    if(!Number.isFinite(s)||!Number.isFinite(t))throw Error('Invalid source UV for '+part.id);
    out[i]=(x+clamp(s*w,.5,w-.5))/SIZE;
    out[i+1]=(y+clamp(t*h,.5,h-.5))/SIZE;
  }
  return out;
}
module.exports={makeAtlas,coordinates};
