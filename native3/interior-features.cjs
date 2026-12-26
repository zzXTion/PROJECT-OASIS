'use strict';
// Read the split primitive *before* cabin chart repacking. A source material
// may cover both a small legend and a large seat on different UV islands.
const {sampler,wrap}=require('./cabin-sample.cjs');
const {linear}=require('./source-colours.cjs');
const {encode}=require('./cabin-raster.cjs');
const unit=x=>Math.min(1,Math.max(0,x));
const round=x=>Number.isFinite(x)?Number(x.toFixed(5)):0;
const channels=[0,1,2];
const valid=x=>Number.isFinite(x)&&x>=0&&x<=1;

function surface(q,a,b,c){
  const x=q[3*b]-q[3*a],y=q[3*b+1]-q[3*a+1],z=q[3*b+2]-q[3*a+2];
  const u=q[3*c]-q[3*a],v=q[3*c+1]-q[3*a+1],w=q[3*c+2]-q[3*a+2];
  return .5*Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u);
}
function chart(uv,a,b,c){
  const u=uv[2*a],v=uv[2*a+1];
  return .5*Math.abs((uv[2*b]-u)*(uv[2*c+1]-v)-(uv[2*c]-u)*(uv[2*b+1]-v));
}
function geometry({positions:q,indices:ix,cabinVertexColor:vc},maps){
  if(!q?.length||q.length%3||!ix?.length||ix.length%3||
    vc&&(vc.length!==4*q.length/3||!vc.every(Number.isFinite)))return 0;
  let area=0;
  for(let j=0;j<ix.length;j+=3){
    const a=ix[j],b=ix[j+1],c=ix[j+2],w=surface(q,a,b,c);
    if(!Number.isFinite(w))return 0;
    if(!w)continue;
    area+=w;
    for(const m of maps)m.area+=chart(m.spec.uv,a,b,c);
  }
  return Number.isFinite(area)&&maps.every(m=>Number.isFinite(m.area))?area:0;
}

// Use a raw source texel for grain measurements, since bilinear filtering
// hides sub-pixel pits. Colour and MR still use each sampler's actual filter.
function pixel({spec:{uv,wrapS,wrapT},img:{width:w,height:h}},a,b,c,u,v,t){
  const s=wrap(uv[2*a]*u+uv[2*b]*v+uv[2*c]*t,wrapS);
  const r=wrap(uv[2*a+1]*u+uv[2*b+1]*v+uv[2*c+1]*t,wrapT);
  return 4*(Math.min(w-1,Math.floor(s*w))+w*Math.min(h-1,Math.floor(r*h)));
}
function luma(data,k){
  return (data[k]+2*data[k+1]+data[k+2])*.25;
}
// Parallel stripes, an isolated logo and random grain do not have a common
// spacing in BOTH axes. Probe only from dark points used by this primitive.
// Require multiple distinct cells to avoid mistaking a tiled single pixel,
// a tiny UV patch or one dark seam for a field of perforations.
function dotted(base,points,mean,sd){
  if(!base||sd<3||points.length<64)return false;
  const {width:w,height:h,rgba:d}=base.img;
  const limit=Math.min(48,Math.floor(Math.min(w,h)/3));
  if(limit<3)return false;
  const hits=new Uint16Array(limit+1),used=new Set(),cut=mean-1.25*sd;
  for(const k of points){
    if(used.has(k)||luma(d,k)>cut)continue;
    const x=k/4%w,y=Math.floor(k/4/w);
    used.add(k);
    for(let r=3;r<=limit;r++){
      const dx=x+r<w?4:-4,dy=y+r<h?4*w:-4*w,half=Math.floor(r/2);
      if(luma(d,k+dx*r)<=cut&&luma(d,k+dy*r)<=cut&&
         luma(d,k+dx*half)>cut&&luma(d,k+dy*half)>cut)hits[r]++;
    }
    if(used.size===128)break;
  }
  if(used.size<8)return false;
  for(let r=3;r<=limit;r++){
    if(hits[r]>.6*used.size)return true;
  }
  return false;
}

function collect(p,maps,area,factor,mode,cut,rough,metal,probe){
  const {indices:ix,positions:q,cabinVertexColor:vc}=p,{base,mr,normal}=maps;
  const n=vc||base||mr||normal?probe?.samples??2048:1;
  const rgb=[0,0,0],rgb2=[0,0,0],lo=[255,255,255],hi=[0,0,0],points=[];
  let at=0,end=0,weight=0,R=0,M=0,R2=0,M2=0,L=0,L2=0,diff=0,nx=0,ny=0,nn=0,n4=0,nd=0;
  // Stratify by world area, not by face count or UV area. Two linear passes
  // keep working memory bounded even on a very highly tessellated component.
  for(let j=0;j<ix.length&&at<n;j+=3){
    let a=ix[j],b=ix[j+1],c=ix[j+2];
    end+=surface(q,a,b,c);
    if((at+.5)*area>=end*n)continue;
    if(a>b)[a,b]=[b,a];
    if(b>c)[b,c]=[c,b];
    if(a>b)[a,b]=[b,a];
    for(;(at+.5)*area<end*n&&at<n;at++){
      let v=(at+.5)*Math.SQRT2%1,t=(at+.5)*Math.sqrt(3)%1;
      if(v+t>1){v=1-v;t=1-t}
      const u=1-v-t;
      if(base)base.s.move(a,b,c,v,t);
      if(mr)mr.s.move(a,b,c,v,t);
      const vertex=k=>vc?u*vc[4*a+k]+v*vc[4*b+k]+t*vc[4*c+k]:1;
      const alpha=unit(factor[3]*vertex(3)*(base?base.s.read(3):1));
      if(probe){
        probe.minAlpha=Math.min(probe.minAlpha,alpha);
        probe.maxAlpha=Math.max(probe.maxAlpha,alpha);
      }
      const w=mode==='BLEND'?alpha:mode==='MASK'&&alpha<cut?0:1;
      if(!w)continue;
      if(probe&&at%probe.interval===Math.floor(probe.interval/2))
        probe.anchors.push([a,b,c,u,v,t]);
      weight+=w;
      const r=rough*(mr?mr.s.read(1):1),m=metal*(mr?mr.s.read(2):1);
      if(probe&&mr){
        probe.mrWeight+=w;
        if(m>=254/255)probe.mrWhite+=w;
      }
      R+=w*r;R2+=w*r*r;M+=w*m;M2+=w*m*m;
      for(let ch=0;ch<3;ch++){
        const x=encode(factor[ch]*vertex(ch)*(base?base.s.read(ch,linear):1));
        rgb[ch]+=w*x;rgb2[ch]+=w*x*x;
        lo[ch]=Math.min(lo[ch],x);hi[ch]=Math.max(hi[ch],x);
      }
      if(base){
        const k=pixel(base,a,b,c,u,v,t),{rgba:d,width}=base.img;
        const y=luma(d,k),near=luma(d,width===1?k:k/4%width===width-1?k-4:k+4);
        L+=w*y;L2+=w*y*y;diff+=w*(y-near)**2;
        points.push(k);
      }
      if(normal){
        const k=pixel(normal,a,b,c,u,v,t),{rgba:d,width,height}=normal.img;
        const right=width===1?k:k/4%width===width-1?k-4:k+4;
        const below=height===1?k:k>=4*width*(height-1)?k-4*width:k+4*width;
        const x=d[k]-127.5,y=d[k+1]-127.5,m=x*x+y*y;
        nx+=w*x;ny+=w*y;nn+=w*m;n4+=w*m*m;
        nd+=w*((d[k]-d[right])**2+(d[k+1]-d[below+1])**2);
      }
    }
  }
  if(!weight||![R,M,L,nn,...rgb].every(Number.isFinite))return null;
  const variance=(sum,sq)=>Math.max(0,sq/weight-(sum/weight)**2);
  const sd=Math.sqrt(variance(L,L2)),nv=Math.max(0,nn/weight-(nx/weight)**2-(ny/weight)**2);
  const normalScale=normal?Math.abs(normal.spec.scale??1):0;
  const spacing=base?.area?base:normal?.area?normal:mr;
  return {
    samples:n,visible:round(weight/n),rgb:rgb.map(x=>Math.round(x/weight)),
    roughness:round(R/weight),metallic:round(M/weight),
    roughnessSD:round(Math.sqrt(variance(R,R2))),metallicSD:round(Math.sqrt(variance(M,M2))),
    uvDensity:spacing?round(Math.sqrt(spacing.area*spacing.img.width*spacing.img.height/area)):0,
    uvArea:spacing?round(spacing.area):0,cyclesPerM:spacing?round(Math.sqrt(spacing.area/area)):0,
    contrast:round(Math.sqrt(Math.max(...channels.map(k=>variance(rgb[k],rgb2[k]))))),
    range:Math.max(...channels.map(k=>hi[k]-lo[k])),
    textureSD:round(sd),texelChange:sd>.2?round(Math.sqrt(diff/weight)/sd):0,
    normalRMS:round(Math.sqrt(nv)*normalScale/127.5),
    normalAspect:normal?round(Math.max(normal.img.width/normal.img.height,normal.img.height/normal.img.width)):0,
    normalPeak:nn&&normalScale?round(n4*weight/(nn*nn)):0,
    normalChange:nv>.2&&normalScale?round(Math.sqrt(nd/weight/nv)):0,
    dots:dotted(base,points,L/weight,sd)
  };
}

function decide(p,mat,names,stats){
  const {roughness:r,metallic:m,roughnessKnown,metallicKnown,normalRMS:h,normalPeak,
    normalChange,textureSD:sd,uvDensity,uvArea,range,contrast,missing,dots}=stats;
  const result=(detail,confidence,reason)=>({...stats,detail,confidence,
    keepGraphic:detail==='graphic'||detail==='unknown'&&missing.length>0,reason});
  const ext=mat.extensions||{},props=p.cabinPbr||{};
  const lit=(props.emissiveStrength??ext.KHR_materials_emissive_strength?.emissiveStrength??1)>0&&
    (props.emissiveFactor??mat.emissiveFactor)?.some(x=>x>0);
  const display=p.cabinGraphic||p.cabinFinish==='display'||p.art?.threshold||p.emblem||
    lit&&(p.textures?.emission||mat.emissiveTexture||props.unlit||ext.KHR_materials_unlit);
  const ink=/decal|logo|emblem|legend|symbol|signature|sticker|typography|lettering|graphic|emboss|print|screen|display|仪表|标识|图案|贴花|印字|屏幕/.test(names);
  const layer=mat.alphaMode??p.alphaMode;
  if(display)return result('graphic',1,'display-or-emission');
  if(layer==='MASK'||layer==='BLEND')return result('graphic',.98,'alpha-layer');
  if(!stats.samples)return result('unknown',0,'no-visible-surface');
  if(missing.includes('base'))return result('unknown',.1,'missing-base');
  if((ink||/label|标签/.test(names)&&uvArea<1)&&(uvDensity||missing.length||stats.area<.01))
    return result('graphic',.92,'authored-marking');
  const isolated=uvArea<=1&&range>32&&contrast<range/7;
  if(!dots&&(contrast>23||range>72||sd>28||isolated))return result('graphic',.93,'colour-contrast');
  // Grilles and isolated relief strips can also contain peaks. Preserve
  // their long, strongly embossed normal maps instead of adding leather.
  if(h>.12&&stats.normalAspect>=4||h>.02&&normalPeak>6&&uvArea<1)
    return result('graphic',.88,'isolated-relief');
  if(stats.metallicSD>.18||stats.roughnessSD>.22)
    return result('graphic',.86,'mixed-surface-map');
  if(metallicKnown&&m>.4||['carbon','metal','rubber'].includes(p.cabinFinish)||
    (props.transmissionFactor??ext.KHR_materials_transmission?.transmissionFactor)>0)
    return result('plain',.88,'other-substrate');

  const nap=/suede|alcantara|microfib(?:re|er)|nubuck|velvet|翻毛|麂皮|绒面|超纤/.test(names);
  const hide=/leather|nappa|hide\b|皮革|真皮|仿皮/.test(names);
  const leather=hide||p.cabinFinish==='leather';
  const perforated=/perforat|(?:^|\W)perf\b|punch|穿孔|打孔/.test(names);
  const small=/small[\W_]*grain|pebbled|coarse|小粒|颗粒|粒纹/.test(names);
  const fine=/fine[\W_]*grain|leather[\W_]*fine|细纹|细粒/.test(names);
  const soft=(props.sheenColorFactor??ext.KHR_materials_sheen?.sheenColorFactor)?.some(x=>x>0);
  const matte=roughnessKnown&&r>=.76;
  const mapped=uvDensity>0;
  const relief=h>.003||sd>.5;
  const variedMR=stats.roughnessSD>.008&&metallicKnown&&m<.2;
  const repeated=uvArea>1||uvDensity>500;
  if(!mapped&&missing.length&&!nap)return result('unknown',.18,'missing-detail-map');
  // Seat belts, carpet and grille patterns can also be periodic. Only
  // infer upholstery on a compatible substrate, even for a named pattern.
  const textile=/fabric|carpet|nylon|cloth|webbing|seat[ _-]*belt|地毯|安全带|尼龙|织物/.test(names);
  const trim=/speaker|air[ _-]*vent|grille|plastic|carbon|paint|扬声器|出风口|格栅|塑料|碳纤|车漆/.test(names);
  // The automatic finish for unnamed parts may be plastic. Treat that as
  // a weak prior when both a dielectric PBR response and grain are present.
  const dielectric=roughnessKnown&&metallicKnown&&m<.2;
  const measured=repeated&&dielectric&&(sd>.5||variedMR||h>.05&&normalChange>1);
  if(!hide&&!nap&&(trim||textile||p.cabinFinish==='plastic'&&!measured)&&(mapped||roughnessKnown))
    return result('plain',.8,'non-leather-surface');
  // Pits have large, localised normal excursions and correlated shoulders.
  // The contrast of the diffuse map alone is unreliable on dark upholstery.
  const pits=h>.012&&normalPeak>5&&normalChange<1.32&&repeated;
  if(dots||pits||perforated&&mapped&&(relief||variedMR&&repeated))
    return result('perforated',perforated||dots ? .94 : .79,
      dots?'repeated-dots':pits?'local-normal-peaks':'perforation-and-texture');
  if(nap&&(matte||soft||h>.02)||matte&&relief&&(leather||soft||h>.05&&normalChange>1.05))
    return result('suede',nap ? .94 : .78,soft?'sheen-and-nap':'matte-nap');
  // Near-flat albedo may be a low-resolution proxy for a separate grain
  // map. A label on a genuinely constant colour swatch is insufficient.
  const subtleGrain=small&&repeated&&(sd>.01||variedMR);
  if(!mapped||!relief&&!subtleGrain&&!(leather&&variedMR&&repeated)){
    if(missing.length)return result('unknown',.18,'missing-detail-map');
    return result('plain',mapped||roughnessKnown||metallicKnown ? .78 : .4,'no-grain');
  }
  if(small&&(relief||subtleGrain)||sd<.5&&h>.015&&normalChange>1.52||
    h>.02&&normalChange>0&&normalChange<1&&repeated)
    return result('small-grain',small ? .89 : .71,'grain-relief');
  if(leather||fine||repeated&&dielectric)
    return result('fine',fine ? .93 : leather ? .8 : .6,'fine-variation');
  return result('unknown',.2,'insufficient-evidence');
}

function describe(p,images=new Map(),model,probe){
  const index=p.materialIndex??(model?.parts?.find(x=>x.id===p.id)??
    (p.sourceId!=null&&model?.parts?.find(x=>x.id===p.sourceId)))?.materialIndex;
  const doc=model?.document,source=doc?.materials?.[index]??{},pbr=source.pbrMetallicRoughness??{};
  const mat=probe?.alphaMode?{...source,alphaMode:probe.alphaMode}:source;
  const refs={base:pbr.baseColorTexture,mr:pbr.metallicRoughnessTexture,normal:mat.normalTexture};
  const maps={},missing=[],names=[p.name,p.material,mat.name];
  const count=(p.positions?.length??0)/3;
  for(const key of Object.keys(refs)){
    const spec=key==='base'?(p.cabinGraphic||p.textures?.base||(p.imageIndex!=null?p:null)):p.textures?.[key];
    if(!spec&&!refs[key])continue;
    const img=images.get(spec?.imageIndex),s=sampler(spec,img,count);
    names.push(doc?.images?.[spec?.imageIndex]?.name,doc?.textures?.[refs[key]?.index]?.name);
    if(!s||key==='normal'&&!Number.isFinite(spec.scale??1)){missing.push(key);continue}
    maps[key]={s,img,spec,area:0};
  }
  const color=p.cabinGraphic?.color??p.color;
  const tint=typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color)?
    channels.map(i=>linear[parseInt(color.slice(1+i*2,3+i*2),16)]):[1,1,1];
  const factor=(p.cabinGraphic?null:p.cabinBaseFactor??pbr.baseColorFactor)??tint;
  const rgba=[factor[0],factor[1],factor[2],factor[3]??p.alpha??1];
  const rough=pbr.roughnessFactor??p.roughness??1,metal=pbr.metallicFactor??p.metalness??1;
  const area=geometry(p,Object.values(maps));
  const good=valid(rough)&&valid(metal)&&rgba.every(valid);
  // Optional scratch data is consumed synchronously by the region classifier.
  // Do not return samplers, model references or image data in a build report.
  if(probe)Object.assign(probe,{area,source,maps,names,anchors:[],minAlpha:1,maxAlpha:0,mrWeight:0,mrWhite:0,
    cut:mat.alphaCutoff??p.alphaCutoff??.5});
  const sample=area&&good&&collect(p,maps,area,rgba,mat.alphaMode??p.alphaMode,
    mat.alphaCutoff??p.alphaCutoff??.5,rough,metal,probe);
  const stats={
    missing,area:round(area),roughnessKnown:!missing.includes('mr')&&(!!maps.mr||pbr.roughnessFactor!=null||valid(p.roughness)&&p.roughness!==1),
    metallicKnown:!missing.includes('mr')&&(!!maps.mr||pbr.metallicFactor!=null||valid(p.metalness)&&p.metalnessSpecified!==false),
    ...(sample||{samples:0,rgb:channels.map(i=>encode(valid(rgba[i])?rgba[i]:1)),
      roughness:valid(rough)?rough:1,metallic:valid(metal)?metal:1,uvDensity:0,uvArea:0,cyclesPerM:0})
  };
  return decide(p,mat,names.join(' ').toLowerCase(),stats);
}
module.exports={describe};
