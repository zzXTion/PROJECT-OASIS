'use strict';
// Source-side material measurements in linear space. A texture's own accessor,
// transform and sampler are independent of the map used for the colour atlas.
const V=require('./workshop.cjs');
const wrap=(x,mode)=>mode===33071?Math.min(1,Math.max(0,x)):
  mode===33648?1-Math.abs(x-2*Math.floor(x/2)-1):x-Math.floor(x);
const unit=x=>Math.min(1,Math.max(0,x));
const srgb=Float64Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4);
const linear=Float64Array.from({length:256},(_,i)=>i/255);
// Symmetric triangle rule followed by low-discrepancy interior probes. Use
// all six permutations so winding and rotated indices cannot bias a vote.
// Non-grid positions also avoid regularly missing every other weave thread.
const probes=[[4/6,1/6,1/6],[1/6,4/6,1/6],[1/6,1/6,4/6]];
for(let i=1;i<=6;i++){
  let u=i*Math.SQRT2%1,v=i*Math.sqrt(3)%1;
  if(u+v>1){u=1-u;v=1-v}
  const w=1-u-v;
  probes.push([u,v,w],[u,w,v],[v,u,w],[v,w,u],[w,u,v],[w,v,u]);
}
function density(map,img,a,b,c,cap){
  const uv=map.uv;
  const span=Math.max(
    img.width*(Math.max(uv[2*a],uv[2*b],uv[2*c])-Math.min(uv[2*a],uv[2*b],uv[2*c])),
    img.height*(Math.max(uv[2*a+1],uv[2*b+1],uv[2*c+1])-Math.min(uv[2*a+1],uv[2*b+1],uv[2*c+1])));
  return Math.min(cap,span<1?3:span<4?9:span<16?21:39);
}
function finish(roughness,metalness){
  return roughness>=.64?'matte':metalness>=.65?'metallic':roughness>=.46?'satin':'solid';
}
function texel(i,n,mode){
  if(i>=0&&i<n)return i;
  if(mode===33071||mode===33648)return i<0?0:n-1;
  return i<0?n-1:0;
}
// Bilinear interpolation in the data's colour space. The glTF specular RGB
// texture is sRGB, its strength is stored separately in a linear alpha lane.
// Coordinates are wrapped before addressing the two neighbours at each edge.
function sampler(map,img,count){
  const uv=map?.uv;
  if(!img||uv?.length!==2*count||!uv.every(Number.isFinite)||
    ![img.width,img.height].every(n=>Number.isInteger(n)&&n>0)||
    img.rgba?.length!==img.width*img.height*4||
    ![map.wrapS,map.wrapT].every(x=>x==null||[10497,33071,33648].includes(x)))return null;
  const {width:w,height:h,rgba}=img,{wrapS:s,wrapT:t}=map;
  let p,q,r,b,fu,fv;
  const nearest=map.magFilter===9728;
  return {
    move(i,j,k,wb=1/6,wc=1/6){
      const x0=uv[2*i],y0=uv[2*i+1];
      const u=wrap(x0+wb*(uv[2*j]-x0)+wc*(uv[2*k]-x0),s)*w;
      const v=wrap(y0+wb*(uv[2*j+1]-y0)+wc*(uv[2*k+1]-y0),t)*h;
      if(nearest){
        p=4*(Math.min(w-1,Math.floor(u))+w*Math.min(h-1,Math.floor(v)));
        return;
      }
      const x=Math.floor(u-.5),y=Math.floor(v-.5);
      const left=texel(x,w,s),right=texel(x+1,w,s),top=texel(y,h,t)*w,bottom=texel(y+1,h,t)*w;
      fu=u-.5-x;fv=v-.5-y;
      p=(left+top)*4;q=(right+top)*4;r=(left+bottom)*4;b=(right+bottom)*4;
    },
    read(channel,curve=linear){
      if(nearest)return curve[rgba[p+channel]];
      return (1-fv)*((1-fu)*curve[rgba[p+channel]]+fu*curve[rgba[q+channel]])+
             fv*((1-fu)*curve[rgba[r+channel]]+fu*curve[rgba[b+channel]]);
    }
  };
}
function measure(part,material={},images=new Map(),face,limit=39){
  const {positions:p,indices:ix,textures={},cabinVertexColor:vc}=part;
  const src=material.pbrMetallicRoughness||{},ex=material.extensions||{};
  const props=part.cabinPbr||V.model._materials.materialProfile(material);
  const rough=src.roughnessFactor??1,metal=src.metallicFactor??1;
  const meta={roughnessExplicit:src.roughnessFactor!=null,metallicExplicit:src.metallicFactor!=null,
    usesMR:!!(src.metallicRoughnessTexture||textures.mr),specularExtension:!!ex.KHR_materials_specular,
    vertexColor:!!vc,unlit:props.unlit};
  const unavailable=reason=>({...meta,available:false,reason});
  if(![rough,metal].every(x=>Number.isFinite(x)&&x>=0&&x<=1))return unavailable('invalid-scalar');
  if(!p?.length||p.length%3||!ix?.length||ix.length%3)return unavailable('invalid-geometry');
  const n=p.length/3;
  if(vc&&(vc.length!==n*4||!vc.every(Number.isFinite)))return unavailable('invalid-vertex-colour');
  const blended=(material.alphaMode??part.alphaMode)==='BLEND';
  const mask=(material.alphaMode??part.alphaMode)==='MASK';
  const a0=part.cabinBaseFactor?.[3]??src.baseColorFactor?.[3]??part.alpha??1;
  const cut=material.alphaCutoff??part.alphaCutoff??.5;
  if(![a0,cut].every(Number.isFinite))return unavailable('invalid-alpha');
  const missing=[],maps={},active=[];
  const refs={base:src.baseColorTexture,mr:src.metallicRoughnessTexture,ao:material.occlusionTexture,
    specular:ex.KHR_materials_specular?.specularTexture,specularColor:ex.KHR_materials_specular?.specularColorTexture,
    clearcoat:ex.KHR_materials_clearcoat?.clearcoatTexture,clearcoatRoughness:ex.KHR_materials_clearcoat?.clearcoatRoughnessTexture,
    transmission:ex.KHR_materials_transmission?.transmissionTexture,sheenColor:ex.KHR_materials_sheen?.sheenColorTexture,
    sheenRoughness:ex.KHR_materials_sheen?.sheenRoughnessTexture};
  for(const key of Object.keys(refs)){
    if(key==='base'&&!mask&&!blended)continue;
    const input=textures[key]??(key==='base'&&!part.cabinGraphic&&part.imageIndex!=null?part:null);
    if(!input&&!refs[key])continue;
    const s=sampler(input,images.get(input?.imageIndex),n);
    if(s){maps[key]=s;active.push(s)}
    else missing.push(key);
  }
  if(missing.length)meta.missing=missing;
  if(missing.includes('mr'))return unavailable('missing-mr-uv-or-image');
  if(missing.includes('base'))return unavailable('missing-alpha-uv-or-image');
  const {mr,base,ao,specular,specularColor,clearcoat,clearcoatRoughness,transmission,sheenColor,sheenRoughness}=maps;
  const bins={solid:0,satin:0,matte:0,metallic:0};
  const ior=Math.max(1,props.ior),dielectric=((ior-1)/(ior+1))**2;
  const f0=[0,0,0],spec=props.specularColorFactor,sheen=props.sheenColorFactor;
  const aoStrength=unit(props.occlusionStrength);
  // Limit extra work on very large assemblies without favouring early
  // faces. The complete source report still observes every triangle.
  const cap=mr&&face?Math.min(limit,ix.length>6000000?3:ix.length>3000000?9:ix.length>1500000?21:39):3;
  const packed=mr&&images.get(textures.mr.imageIndex);
  let covered=0,opaque=0,area=0,masked=0,points=0,ar=0,am=0,rr=0,mm=0;
  let aoSum=0,specSum=0,coatSum=0,coatRSum=0,transSum=0,sheenSum=0,sheenRSum=0;
  for(let j=0;j<ix.length;j+=3){
    const x=ix[j]*3,y=ix[j+1]*3,z=ix[j+2]*3;
    const ax=p[y]-p[x],ay=p[y+1]-p[x+1],az=p[y+2]-p[x+2],bx=p[z]-p[x],by=p[z+1]-p[x+1],bz=p[z+2]-p[x+2];
    const a=ix[j],b=ix[j+1],c=ix[j+2];
    const steps=cap>3?density(textures.mr,packed,a,b,c,cap):3;
    const w=Math.hypot(ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx)/(2*steps);
    if(!Number.isFinite(w))return unavailable('invalid-position');
    if(!w)continue;
    let fr=0,fm=0,ff=0,fc=0,fcr=0,ft=0,fs=0,fw=0,fr2=0,fm2=0;
    for(let k=0;k<steps;k++){
      const weights=probes[k],u=weights[0],v=weights[1],z=weights[2];
      for(let t=0;t<active.length;t++)active[t].move(a,b,c,v,z);
      const alpha=mask||blended?unit(a0*(base?base.read(3):1)*
        (vc?u*vc[4*a+3]+v*vc[4*b+3]+z*vc[4*c+3]:1)):1;
      if(mask&&alpha<cut){masked+=w;continue}
      covered+=w;
      if(!blended||alpha>=254/255)opaque+=w;
      const visible=blended?alpha:1;
      if(visible===0)continue;
      const q=w*visible;
      const R=mr?rough*mr.read(1):rough,M=mr?metal*mr.read(2):metal;
      const specStrength=unit(props.specularFactor)*(specular?specular.read(3):1);
      const coat=unit(props.clearcoatFactor)*(clearcoat?clearcoat.read(0):1);
      const coatR=unit(props.clearcoatRoughnessFactor)*(clearcoatRoughness?clearcoatRoughness.read(1):1);
      const tr=unit(props.transmissionFactor)*(transmission?transmission.read(0):1);
      let reflectance=0,cloth=0;
      for(let ch=0;ch<3;ch++){
        const specRGB=spec[ch]*(specularColor?specularColor.read(ch,srgb):1);
        const reflect=unit(dielectric*specRGB)*specStrength;
        f0[ch]+=q*reflect;
        reflectance+=reflect/3;
        cloth=Math.max(cloth,unit(sheen[ch])*(sheenColor?sheenColor.read(ch,srgb):1));
      }
      if(ao)aoSum+=q*(1+aoStrength*(ao.read(0)-1));
      specSum+=q*specStrength;coatSum+=q*coat;coatRSum+=q*coat*coatR;transSum+=q*tr;
      sheenSum+=q*cloth;sheenRSum+=q*cloth*unit(props.sheenRoughnessFactor)*(sheenRoughness?sheenRoughness.read(3):1);
      area+=q;points++;ar+=q*R;am+=q*M;rr+=q*R*R;mm+=q*M*M;
      bins[finish(R,M)]+=q;
      fr+=visible*R;fm+=visible*M;ff+=visible*reflectance;fc+=visible*coat;
      fr2+=visible*R*R;fm2+=visible*M*M;
      fcr+=visible*coat*coatR;ft+=visible*tr;fs+=visible*cloth;fw+=visible;
    }
    if(face&&fw>0)face(j/3,fr/fw,fm/fw,ff/fw,fc/fw,fc?fcr/fc:0,ft/fw,fs/fw,fw/steps,w*fw,
      Math.max(0,fr2/fw-(fr/fw)**2),Math.max(0,fm2/fw-(fm/fw)**2));
  }
  if(!area)return unavailable('zero-visible-area');
  const R=ar/area,M=am/area;
  for(const k of Object.keys(bins))bins[k]/=area;
  const report={...meta,available:true,opaque:opaque/covered,area,masked,points,roughness:R,metallic:M,
    roughnessSD:Math.sqrt(Math.max(0,rr/area-R*R)),metallicSD:Math.sqrt(Math.max(0,mm/area-M*M)),
    bodyBins:bins,bodyBinOfMean:finish(R,M)};
  if(ao)report.occlusion=aoSum/area;
  if(meta.specularExtension||ex.KHR_materials_ior){
    report.ior=ior;
    if(!missing.includes('specular'))report.specular=specSum/area;
    if(!missing.includes('specular')&&!missing.includes('specularColor'))report.dielectricF0=f0.map(v=>v/area);
  }
  if(ex.KHR_materials_clearcoat&&!missing.includes('clearcoat')){
    report.clearcoat=coatSum/area;
    if(coatSum&&!missing.includes('clearcoatRoughness'))report.clearcoatRoughness=coatRSum/coatSum;
  }
  if(ex.KHR_materials_transmission&&!missing.includes('transmission'))report.transmission=transSum/area;
  if(ex.KHR_materials_sheen&&!missing.includes('sheenColor')){
    report.sheen=sheenSum/area;
    if(sheenSum&&!missing.includes('sheenRoughness'))report.sheenRoughness=sheenRSum/sheenSum;
  }
  return report;
}
module.exports={measure,finish,wrap,sampler};
