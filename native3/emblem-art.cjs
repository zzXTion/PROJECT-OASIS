'use strict';
// GLB samplers and RGBA8 are already in top-down image space. Work on
// copies: several badges and trim pieces can share the same decoded image.
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const repeat=10497;
function valid(image){
  const {width:w,height:h,rgba}=image||{};
  return Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=4096&&h<=4096&&
    ArrayBuffer.isView(rgba)&&rgba.BYTES_PER_ELEMENT===1&&rgba.length===w*h*4;
}
function extent(uv){
  if(!uv||uv.length<6||uv.length%2)return;
  let u=Infinity,v=Infinity,x=-Infinity,y=-Infinity;
  for(let i=0;i<uv.length;i+=2){
    u=Math.min(u,uv[i]);x=Math.max(x,uv[i]);
    v=Math.min(v,uv[i+1]);y=Math.max(y,uv[i+1]);
  }
  // As in the editor, skip degenerate UVs and widely tiled trim sheets.
  if(x-u>.0001&&y-v>.0001&&x-u<=4&&y-v<=4&&Math.max(Math.abs(u),Math.abs(v))<32)
    return {tiledS:u<0||x>1,tiledT:v<0||y>1};
}
function sameUV(a,b){
  return a===b||a?.length===b.length&&a.every((x,i)=>Math.abs(x-b[i])<1e-5);
}
// Average the source footprint when reducing large images. Weight by
// opacity only for decal colours. Transparent borders must not tint text.
function raster(src,width,height,mask=false){
  if(!src)return new Uint8Array(width*height*4).fill(255);
  const {width:w,height:h,rgba:data}=src;
  if(w===width&&h===height)return new Uint8Array(data);
  const out=new Uint8Array(width*height*4);
  for(let y=0,k=0;y<height;y++)for(let x=0;x<width;x++,k+=4){
    const l=x*w/width,t=y*h/height,r=(x+1)*w/width,b=(y+1)*h/height;
    let red=0,green=0,blue=0,weight=0;
    for(let j=Math.floor(t);j<b;j++)for(let i=Math.floor(l);i<r;i++){
      const offset=4*(j*w+i);
      const area=(Math.min(i+1,r)-Math.max(i,l))*(Math.min(j+1,b)-Math.max(j,t));
      const a=area*(mask?data[offset+3]:255);
      red+=a*data[offset];green+=a*data[offset+1];blue+=a*data[offset+2];weight+=a;
    }
    if(weight){
      out[k]=Math.round(red/weight);out[k+1]=Math.round(green/weight);out[k+2]=Math.round(blue/weight);
      out[k+3]=Math.round(weight/((r-l)*(b-t)));
    }
  }
  return out;
}
function normalMap(src,width,height,scale){
  if(!src)return null;
  const rgba=raster(src,width,height);
  for(let i=0;i<rgba.length;i+=4){
    if(scale!==1||src.width!==width||src.height!==height){
      const x=(rgba[i]-128)*scale,y=(rgba[i+1]-128)*scale,z=rgba[i+2]-128;
      const d=Math.hypot(x,y,z);
      rgba[i]=Math.round(128+x*127/(d||1));rgba[i+1]=Math.round(128+y*127/(d||1));
      rgba[i+2]=d?Math.round(128+z*127/d):255;
    }
    rgba[i+3]=255;
  }
  return {width,height,rgba};
}
function artworkPlan(part,images){
  const {base,normal,mr}=part.textures||{};
  const index=base?.imageIndex??part.imageIndex;
  const uv=part.uv??base?.uv??normal?.uv??mr?.uv,range=extent(uv);
  if(!range||base?.uv&&!sameUV(base.uv,uv)||index!=null&&!part.uv&&!base?.uv)return null;
  const image=index==null?null:images.get(index);
  // A missing base could carry a cutout. Do not turn it into a solid decal.
  if(index!=null&&!valid(image))return null;
  const sampler=index!=null?(base||part):normal?.uv?normal:mr;
  const wrapS=sampler?.wrapS??part.wrapS??repeat,wrapT=sampler?.wrapT??part.wrapT??repeat;
  function compatible(slot){
    if(!slot||!sameUV(slot.uv,uv))return null;
    if(range.tiledS&&(slot.wrapS??repeat)!==wrapS||range.tiledT&&(slot.wrapT??repeat)!==wrapT)return null;
    const src=images.get(slot.imageIndex);
    return valid(src)?src:null;
  }
  const n=compatible(normal),m=compatible(mr);
  if(!image&&!n&&!m)return null;
  // Compare only maps that can actually be used together. A shared sheet
  // may have several owners, each with a different set of UV vertices.
  const key=JSON.stringify([index,n&&normal.imageIndex,n&&normal.scale,m&&mr.imageIndex,
    part.roughness,part.color,part.alphaMode,part.alpha,part.alphaCutoff,wrapS,wrapT]);
  return {key,image,n,m,uv,wrapS,wrapT};
}
function artwork(part,images,maxEdge=1024,plan=artworkPlan(part,images)){
  if(!plan)return null;
  const {image,n,m,uv,wrapS,wrapT}=plan;
  // Keep the higher resolution detail if the base is just a small swatch.
  const sources=[image,m,n].filter(Boolean);
  const w=Math.max(...sources.map(x=>x.width)),h=Math.max(...sources.map(x=>x.height));
  const scale=Math.min(1,maxEdge/Math.max(w,h));
  const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
  const opaque=(part.alphaMode??'OPAQUE')==='OPAQUE',alpha=clamp(part.alpha??1,0,1);
  const threshold=part.alphaMode==='MASK'?clamp(part.alphaCutoff??.5,0,1):.5;
  const rgba=raster(image,width,height,!opaque),rough=m&&raster(m,width,height);
  const bins=new Uint32Array(256),low=[255,255,255],high=[0,0,0];
  let count=0;
  for(let i=0;i<rgba.length;i+=4){
    rgba[i+3]=opaque?255:Math.round(rgba[i+3]*alpha);
    if(rgba[i+3]<255*threshold)continue;
    count++;
    if(rough){
      for(let j=0;j<3;j++){
        low[j]=Math.min(low[j],rgba[i+j]);high[j]=Math.max(high[j],rgba[i+j]);
      }
      bins[rough[i+1]]++;
    }
  }
  if(!count)return null;
  function percentile(f){
    let n=0;
    for(let i=0;i<256;i++)if((n+=bins[i])>=f*count)return i;
  }
  // Green encodes roughness, blue metallic. Only introduce enamel contrast
  // when the visible base is uniform and the roughness has two distinct
  // levels. The majority finish is the background, in either polarity.
  const a=rough&&percentile(.02),b=rough&&percentile(.98);
  const relief=!!rough&&b-a>48&&(part.roughness??1)>.08&&high.every((x,j)=>x-low[j]<=5);
  const reverse=relief&&percentile(.5)>(a+b)/2;
  const hex=part.color??'#ffffff';
  if(!/^#[0-9a-f]{6}$/i.test(hex))return null;
  const tint=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  const ink=Math.max(...high.map((x,j)=>x*tint[j]/255))<145?225:36;
  for(let i=0;i<rgba.length;i+=4){
    const t=relief?clamp((rough[i+1]-a)/(b-a),0,1):0;
    const mix=reverse?1-t:t;
    for(let j=0;j<3;j++)rgba[i+j]=Math.round((1-mix)*rgba[i+j]*tint[j]/255+mix*ink);
  }
  // The game reads the atlas as opaque after masking the geometry. Extend
  // one texel of edge colour for linear filtering, keeping coverage intact.
  if(!opaque&&count<width*height){
    const step=width*4;
    for(let i=0;i<rgba.length;i+=4){
      if(rgba[i+3]>=255*threshold)continue;
      const x=i%step;
      const next=x&&rgba[i-1]>=255*threshold?i-4:x+4<step&&rgba[i+7]>=255*threshold?i+4:
        i>=step&&rgba[i-step+3]>=255*threshold?i-step:
        i+step<rgba.length&&rgba[i+step+3]>=255*threshold?i+step:-1;
      if(next>=0)rgba.copyWithin(i,next,next+3);
    }
  }
  return {color:{width,height,rgba},normal:normalMap(n,width,height,part.textures?.normal?.scale??1),
    relief,threshold,uv,wrapS,wrapT};
}
module.exports={artwork,artworkPlan};
