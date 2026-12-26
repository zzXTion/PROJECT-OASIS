'use strict';
// Only the faces of this region may vote. A material name, UV atlas or PBR
// scalar can be shared by an entire car, including its printed instruments.
const {describe}=require('./interior-features.cjs');
const {wrap}=require('./cabin-sample.cjs');
const round=x=>Number.isFinite(x)?+x.toFixed(4):0;
const selectors={carbon:7,metal:9,rubber:11,leather:40,plastic:43,wood:43,lacquer:43,fabric:54,suede:54,display:57};

// Short spatial spectra at world-area stratified points. Power from the two
// tangent normal components is combined, avoiding a bias toward either UV axis.
// Fixed budget, no dependency on source texture size and no mutable image cache.
const N=32,S=N*N;
const hann=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(N-1)));
const window2=Float64Array.from({length:S},(_,i)=>hann[i%N]*hann[i>>5]);
const mass=window2.reduce((a,b)=>a+b);
const cos=Float64Array.from({length:N/2},(_,i)=>Math.cos(2*Math.PI*i/N));
const sin=Float64Array.from({length:N/2},(_,i)=>-Math.sin(2*Math.PI*i/N));
const reverse=Uint8Array.from({length:N},(_,i)=>(i&1)<<4|(i&2)<<2|(i&4)|(i&8)>>2|(i&16)>>4);
function fft(re,im,offset,step){
  for(let i=0;i<N;i++)if(i<reverse[i]){
    const k=offset+i*step,l=offset+reverse[i]*step;
    let a=re[k];re[k]=re[l];re[l]=a;
    a=im[k];im[k]=im[l];im[l]=a;
  }
  for(let m=1;m<N;m*=2)for(let i=0;i<N;i+=2*m)for(let j=0;j<m;j++){
    const k=offset+(i+j)*step,l=k+m*step,t=j*(N/(2*m));
    const r=re[l]*cos[t]-im[l]*sin[t],s=im[l]*cos[t]+re[l]*sin[t];
    re[l]=re[k]-r;im[l]=im[k]-s;re[k]+=r;im[k]+=s;
  }
}

// Rasterise just the sampled UV window in the unwrapped chart. An adjacent
// island on the same sheet must never supply the "weave" of a plain swatch.
function cover(indices,uv,w,h,x,y){
  const mask=new Float64Array(S);
  let covered=0,budget=S*256;
  for(let i=0;i<indices.length;i+=3){
    const a=2*indices[i],b=2*indices[i+1],c=2*indices[i+2];
    const ax=uv[a]*w-x-.5,ay=uv[a+1]*h-y-.5;
    const bx=uv[b]*w-x-.5,by=uv[b+1]*h-y-.5;
    const cx=uv[c]*w-x-.5,cy=uv[c+1]*h-y-.5;
    const l=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),r=Math.min(N-1,Math.floor(Math.max(ax,bx,cx)));
    if(l>r)continue;
    const t=Math.max(0,Math.ceil(Math.min(ay,by,cy))),d=Math.min(N-1,Math.floor(Math.max(ay,by,cy)));
    if(t>d)continue;
    const ux=bx-ax,uy=by-ay,vx=cx-ax,vy=cy-ay,det=ux*vy-vx*uy;
    if(!det)continue;
    // Repeated overlapping UVs can cover the same window thousands of times.
    if((budget-=(r-l+1)*(d-t+1))<0)break;
    for(let j=t;j<=d;j++)for(let k=l;k<=r;k++){
      const z=j*N+k;
      if(mask[z])continue;
      const u=((k-ax)*vy-(j-ay)*vx)/det,v=((j-ay)*ux-(k-ax)*uy)/det;
      if(u>=-1e-6&&v>=-1e-6&&u+v<=1.000001)covered+=(mask[z]=window2[z]);
    }
    if(covered>.999*mass)break;
  }
  return covered>=.47*mass?{mask,covered}:null;
}
function addPower(channel,img,data,weights,power){
  const {mask,covered}=weights,re=new Float64Array(S),im=new Float64Array(S);
  let sum=0,varSum=0;
  for(let i=0;i<S;i++)if(mask[i]){
    const j=data[i];
    const z=channel<0?(img[j]+2*img[j+1]+img[j+2])*.25:img[j+channel];
    re[i]=z;sum+=z*mask[i];
  }
  const mean=sum/covered;
  for(let i=0;i<S;i++){
    const v=re[i]-mean;
    varSum+=mask[i]*v*v;re[i]=v*mask[i];
  }
  if(varSum/covered<.09)return;
  for(let i=0;i<N;i++)fft(re,im,N*i,1);
  for(let i=0;i<N;i++)fft(re,im,i,N);
  for(let i=0;i<S;i++)power[i]+=re[i]**2+im[i]**2;
}
// Fold conjugate frequencies for real signals. Ignore the DC neighbourhood
// and Nyquist bins for pitch selection, keeping them in the energy budget.
const bins=[];
for(let y=0;y<=N/2;y++)for(let x=-N/2;x<N/2;x++){
  if((y===0||y===N/2)&&x<=0&&x!==-N/2)continue;
  const r=Math.hypot(x,y);
  bins.push({x,y,r,k:y*N+(x+N)%N,weight:x%16||y%16?2:1});
}
function features(power){
  let total=0,high=0,low=0,xx=0,xy=0,mid=0,peak=0,axis=null;
  for(const b of bins){
    const {x,y,r,k,weight}=b,v=power[k]*weight;
    total+=v;
    if(r>=N/4)high+=v;
    if(r<3)low+=v;
    if(r<3||r>=N/2)continue;
    xx+=v*(x*x-y*y)/(r*r);xy+=v*2*x*y/(r*r);mid+=v;
    if(v>peak){axis=b;peak=v}
  }
  if(!total)return null;
  const f={peak:peak/total,high:high/total,low:low/total,anisotropy:mid?Math.hypot(xx,xy)/mid:0};
  if(!axis||f.peak<.055)return f;
  let crossed=0,lateral=0;
  const {x,y,r}=axis;
  for(const b of bins){
    if(b.r<3||b.r>=N/2)continue;
    const distance=Math.abs(x*b.y-y*b.x)/r;
    if(distance<2.2)continue;
    const v=power[b.k]*b.weight;
    if(distance>.8*b.r&&b.r/r>.45&&b.r/r<2.2)crossed=Math.max(crossed,v);
    lateral=Math.max(lateral,v);
  }
  return {...f,x,y,r,crossed:crossed/total,lateral:lateral/total};
}
// Convert the measured frequency vector through the local UV Jacobian. The
// inverse surface metric accounts for stretching, skew and non-square maps.
function pitchMm(q,uv,w,h,a,b,c,f){
  const cycles=i=>((uv[i*2]-uv[a*2])*w*f.x+(uv[i*2+1]-uv[a*2+1])*h*f.y)/N;
  const u=cycles(b),v=cycles(c);
  let xx=0,xy=0,yy=0;
  for(let k=0;k<3;k++){
    const x=q[b*3+k]-q[a*3+k],y=q[c*3+k]-q[a*3+k];
    xx+=x*x;xy+=x*y;yy+=y*y;
  }
  const det=xx*yy-xy*xy,d=yy*u*u-2*xy*u*v+xx*v*v;
  return det>0&&d>0?1000*Math.sqrt(det/d):0;
}
function summarize(samples){
  const active=samples.filter(Boolean),n=active.length;
  if(!n)return null;
  const average=k=>round(active.reduce((s,f)=>s+f[k],0)/n);
  const result={windows:samples.length,anisotropy:average('anisotropy'),low:average('low'),
    high:average('high'),peak:average('peak'),support:0};
  // Some maps resolve individual strands rather than the entire repeat
  // inside a 32px patch. A pair of perpendicular strand directions has a
  // large fourth angular moment even if the second moment cancels out.
  const directional=active.filter(a=>a.r&&a.anisotropy>.55);
  if(directional.length>=4&&directional.length>=.6*samples.length){
    const moment=n=>{
      let x=0,y=0;
      for(const a of directional){
        const t=n*Math.atan2(a.y,a.x);
        x+=Math.cos(t);y+=Math.sin(t);
      }
      return round(Math.hypot(x,y)/directional.length);
    };
    result.axis=moment(2);result.lattice=moment(4);
  }
  let best=[];
  for(const a of active)if(a.r){
    const hits=active.filter(b=>b.r&&Math.abs(a.r-b.r)<1.6&&
      Math.abs(a.x*b.y-a.y*b.x)<.24*a.r*b.r);
    if(hits.length>best.length)best=hits;
  }
  if(!best.length)return result;
  const mean=key=>best.reduce((s,f)=>s+f[key],0)/best.length;
  const first=best[0],pitch=N/mean('r');
  const physical=best.map(f=>f.mm).filter(v=>v>0).sort((a,b)=>a-b);
  return {...result,support:round(best.length/samples.length),angle:round(Math.atan2(first.y,first.x)*180/Math.PI),
    pitchPx:round(pitch),pitchMm:round(physical[Math.floor(physical.length/2)]),cross:round(mean('crossed')),
    side:round(mean('lateral')),strength:round(mean('peak'))};
}
function scan(p,map,anchors,channels){
  const {spec:{uv,wrapS,wrapT},img:{width:w,height:h,rgba},area:uvArea}=map;
  if(w<N/2||h<N/2||uvArea*w*h<.47*mass)return {};
  const samples=Object.keys(channels).map(()=>[]),used=[];
  for(const [a,b,c,u,v,t] of anchors){
    const x=Math.floor((uv[2*a]*u+uv[2*b]*v+uv[2*c]*t)*w)-N/2;
    const y=Math.floor((uv[2*a+1]*u+uv[2*b+1]*v+uv[2*c+1]*t)*h)-N/2;
    if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||used.some(([i,j])=>Math.hypot(x-i,y-j)<N/3))continue;
    used.push([x,y]);
    const weights=cover(p.indices,uv,w,h,x,y);
    if(!weights)continue;
    const data=new Uint32Array(S);
    for(let k=0;k<S;k++){
      const s=wrap((x+(k%N)+.5)/w,wrapS),r=wrap((y+(k>>5)+.5)/h,wrapT);
      data[k]=4*(Math.min(w-1,Math.floor(s*w))+Math.min(h-1,Math.floor(r*h))*w);
    }
    let j=0;
    for(const list of Object.values(channels)){
      const power=new Float64Array(S);
      for(const c of list)addPower(c,rgba,data,weights,power);
      const f=features(power);
      if(f?.r)f.mm=pitchMm(p.positions,uv,w,h,a,b,c,f);
      samples[j++].push(f);
    }
    if(samples[0].length>=8)break;
  }
  const out={};
  Object.keys(channels).forEach((key,i)=>{
    const v=summarize(samples[i]);
    if(v)out[key]=v;
  });
  return out;
}

function measuredAlpha(p,images,model,group,probe,f){
  const declared=probe.source.alphaMode??p.alphaMode??'OPAQUE';
  const actual=group?.alpha;
  if(actual==='mask'||actual==='blend'||actual==='unknown')return actual;
  if(declared==='OPAQUE')return 'opaque';
  if(!['BLEND','MASK'].includes(declared)||!f.samples||f.missing.includes('base'))return 'unknown';
  if(declared==='MASK'?probe.minAlpha<probe.cut:probe.minAlpha<254/255)return declared.toLowerCase();
  if(actual==='opaque')return 'opaque';
  // Direct callers without a partition must still account for partial alpha
  // between the probes, e.g. a single cut-out texel on an instrument panel.
  const {groups}=require('./interior-regions.cjs').partition(p,images,model);
  if(groups.some(g=>g.alpha==='unknown'))return 'unknown';
  return groups.some(g=>g.alpha!=='opaque')?declared.toLowerCase():'opaque';
}
function hints(names){
  const n=names.join(' ').toLowerCase().replace(/metal(?:lic|ness)(?:[\W_]*roughness)?/g,' ');
  return {
    display:/display|(?<!wind)screen|(?:^|\W)(?:lcd|oled|tft|hud)(?:\W|$)|屏幕|显示屏|儀表盤|仪表盘/.test(n),
    graphic:/decal|logo|emblem|badge|legend|symbol|signature|sticker|typography|letter|graphic|emboss|print|stitch|seam|(?<!sil)icon|thread|switch|button|标识|图案|贴花|印字|缝线|车标|按键/.test(n),
    carbon:/carbon|cfrp|(?:^|[_\W])cf(?:[_\W]|\d|$)|碳纤|碳纖|カーボン/.test(n),
    suede:/suede|alcantara|microfib(?:re|er)|nubuck|velvet|翻毛|麂皮|绒面|超纤/.test(n),
    leather:/leather|nappa|hide\b|皮革|真皮|仿皮/.test(n),
    wood:/wood|walnut|veneer|mahogany|timber|木饰|木纹|木紋|胡桃木/.test(n),
    lacquer:/lacquer|piano(?:[ _-]*(?:black|finish)|[_\W]|$)|black[ _-]*piano|钢琴漆|钢琴黑/.test(n),
    frame:/bezel|frame|surround|housing|(?:^|[_ .-])edge|边框|边饰|外壳/.test(n),
    strap:/webbing|seat[ _-]*belt|(?:^|[_\W])belt(?:[_\W]|$)|harness|strap|安全带|织带/.test(n),
    fabric:/fabric|carpet|nylon|cloth|textile|canvas|地毯|尼龙|织物/.test(n),
    rubber:/rubber|silicone|neoprene|橡胶|硅胶/.test(n),
    plastic:/plastic|polymer|pvc|polycarb|塑料|树脂/.test(n),
    metal:/chrome|steel|alumin|brass|titanium|(?<!painted)metal|alloy|镀铬|钢(?!琴)|铝|金属/.test(n),
    grille:/grille|speaker|mesh[ _-]*grid|grid|air[ _-]*vent|扬声器|出风口|格栅/.test(n)
  };
}
function cues([node,material,source,...images]){
  const direct=hints([material,source]),texture=hints(images);
  const all=hints([node,material,source,...images]);
  const types=['carbon','suede','fabric','leather','plastic','rubber','metal','strap','wood','lacquer'];
  // A seat-belt object may contain a metal buckle and a plastic cover.
  // A borrowed base image can conflict with both the material and normal.
  // Prefer the material over its container, retaining conflicting map cues
  // for testing against the measured surface. Keep all artwork warnings.
  if(types.some(k=>direct[k]))for(const k of types)all[k]=direct[k]||texture[k];
  all.frame=all.frame&&all.display&&(!direct.display||direct.frame);
  return all;
}

// Approximate strip width from surface area and a chord. Use only the
// referenced faces, so unrelated hardware sharing the buffer has no vote.
function strip({indices,positions:v},area){
  let a=indices[0]*3,length=0;
  for(let pass=0;pass<2;pass++){
    let far=a,d=0;
    for(const j of indices){
      const b=j*3,s=(v[b]-v[a])**2+(v[b+1]-v[a+1])**2+(v[b+2]-v[a+2])**2;
      if(s>d){far=b;d=s}
    }
    a=far;length=Math.sqrt(d);
  }
  const width=area/length;
  return length>.16&&width>.012&&width<.12&&length>5*width;
}

function weave(spectrum){
  // Recurrent peaks with secondary lobes away from the primary axis describe
  // a lattice. Pure diagonal stripes, a single seam, dots with no strand
  // structure, or noisy high-frequency maps are insufficient on their own.
  const stable=Object.values(spectrum).filter(v=>v.windows>=2&&v.support>=.5&&v.strength>.07);
  const diagonal=v=>Math.abs(Math.sin(v.angle*Math.PI/90))>.58;
  const aligned=(a,b)=>Math.abs(Math.sin((a.angle-b.angle)*Math.PI/180))<.22&&
    Math.min(a.pitchMm,b.pitchMm)>.8*Math.max(a.pitchMm,b.pitchMm);
  const bundles=Object.values(spectrum).some(a=>a.axis<.72&&a.lattice>.65);
  let cross=false,twill=false,registration=false;
  for(const a of stable){
    if(a.cross>.029||a.side>.045&&a.side>.38*a.strength&&a.anisotropy<.55)cross=true;
    if(diagonal(a)&&a.side>.005&&a.side>.022*a.strength)twill=true;
    if(stable.some(b=>b!==a&&aligned(a,b)))registration=true;
  }
  return {cross,twill,bundles,registration,periodic:stable.length,
    plausible:stable.some(v=>v.pitchMm>=.15&&v.pitchMm<=15)};
}

// A shared MR texture with a predominantly white blue channel is a weak
// witness for metal. Its minority of coloured texels may be letters, and
// filtering these can hide most exactly-white pixels in a thin inscription.
// Use this context only to withhold a mirror finish, never to assign one.
function whiteBackground({width,height,rgba}){
  const size=width*height,n=Math.min(size,1024);
  let count=0;
  for(let i=0;i<n;i++){
    const j=size===n?i:Math.floor(((i+.5)*Math.SQRT2%1)*size);
    if(rgba[4*j+2]>=254)count++;
  }
  return count/n;
}

function classify(p,images=new Map(),model,group=p.interiorRegion){
  const probe={samples:group?.protected?256:1024,interval:group?.protected?16:64,
    alphaMode:group?.alpha==='opaque'?'OPAQUE':null};
  const f=describe(p,images,model,probe),mat=probe.source,props=p.cabinPbr??{},ext=mat.extensions??{};
  const alpha=measuredAlpha(p,images,model,group,probe,f),h=cues(probe.names);
  const {roughness:r,metallic:m,roughnessKnown:rk,metallicKnown:mk,normalRMS:n,textureSD:sd}=f;
  const upper=Math.max(...f.rgb),chroma=upper-Math.min(...f.rgb);
  const neutral=chroma<=Math.max(6,.18*upper),dark=upper<123;
  const coat=props.clearcoatFactor??ext.KHR_materials_clearcoat?.clearcoatFactor??0;
  const sheen=(props.sheenColorFactor??ext.KHR_materials_sheen?.sheenColorFactor)?.some(x=>x>0)??false;
  const transmission=props.transmissionFactor??ext.KHR_materials_transmission?.transmissionFactor??0;
  const emission=(props.emissiveFactor??mat.emissiveFactor)?.some(x=>x>0)&&
    (props.emissiveStrength??ext.KHR_materials_emissive_strength?.emissiveStrength??1)>0;
  // Record this independently of the artwork decision. A printed badge or
  // grille on a shared sheet can have the same white MR.B placeholder as
  // upholstery, yet its source colour and normal must remain untouched.
  const white=probe.mrWeight?probe.mrWhite/probe.mrWeight:0;
  const explicit=mat.pbrMetallicRoughness?.metallicFactor!=null||p.metalnessSpecified===true;
  const background=probe.maps.mr&&!explicit&&mk&&m>=.68?whiteBackground(probe.maps.mr.img):null;
  const implicit=!!probe.maps.mr&&!explicit&&mk&&m>=.68&&
    (white>=.6||m>.98||background>=.85&&white>0);
  const evidence={alphaSource:group?.coverage?.source??'sample',alphaMin:round(probe.minAlpha),
    alphaMax:round(probe.maxAlpha),chroma,coat:round(coat),sheen,transmission:round(transmission),
    hints:Object.keys(h).filter(k=>h[k]),spectrum:{},metalExplicit:explicit,mrWhiteFraction:round(white),
    mrBackgroundWhite:background==null?null:round(background),
    risk:implicit&&!h.metal?'unverified-metal':null};
  const result=(kind,confidence,reason,detail='plain')=>{
    const protect=['display','graphic','unknown','wood','lacquer'].includes(kind);
    return {...f,kind,confidence,reason,detail,alpha,keepGraphic:protect,protected:protect,
      selector:selectors[kind]??null,evidence};
  };
  const skip=(reason,risk)=>{if(risk)evidence.risk=risk;return result('unknown',.15,reason,'unknown')};
  const ink=reason=>result('graphic',.96,reason,'graphic');

  const frame=h.frame&&!emission&&!p.cabinGraphic&&!props.unlit&&!ext.KHR_materials_unlit;
  if(!frame&&(p.cabinFinish==='display'||p.cabinGraphic||p.interiorDetail==='display'||h.display))
    return result('display',.96,'display-source','graphic');
  if(p.emblem||p.role==='车标'||emission||props.unlit||ext.KHR_materials_unlit||h.graphic||
     p.interiorDetail&&p.interiorDetail!=='cutout'&&!(frame&&p.interiorDetail==='display')||
     !frame&&f.reason==='authored-marking')return ink('authored-marking');
  if(transmission>0)return skip('transmission');
  if(alpha==='unknown'||!f.samples)return skip('unresolved-surface');
  if(alpha!=='opaque')return ink('alpha-layer');
  if(group?.protected)return ['artwork','contrast','vertex-color'].includes(group.reason)?
    ink('protected-'+group.reason):skip('protected-'+(group.reason??'region'));
  if(f.missing.length)return skip('missing-source');
  if(h.grille)return skip('grille-or-vent');
  if(f.reason==='isolated-relief')return ink(f.reason);
  const contrast=f.reason==='colour-contrast';
  if(contrast&&!(n>.12&&f.normalPeak<3&&f.contrast<20&&sd<25))return ink(f.reason);

  const spec=evidence.spectrum=spectrum(p,f,probe);
  const w=evidence.weave=weave(spec);
  const dielectric=mk&&m<.23,gloss=rk&&r<.53;
  const pattern=w.twill||w.cross;
  // A diagonal twill can repeat along both axes too. A sparse, high-contrast
  // field of actual holes must stay distinct from low-contrast woven strands.
  const pits=f.dots&&(!w.twill||f.range>72||f.contrast>23);
  const relief=n>.003||sd>.5||f.roughnessSD>.005;
  const other=h.suede||h.fabric||h.leather||h.rubber||h.plastic;
  const mixed=f.metallicSD>.18||f.roughnessSD>.22;
  const metalHint=mk&&m>=.68;
  // A woven sheet can also carry bright lettering. Two independently
  // periodic channels allow a substrate inference, but the artwork must
  // remain in its own atlas instead of being replaced with a stock chart.
  if(contrast){
    if(dielectric&&!mixed&&w.cross&&w.periodic>=2&&w.plausible&&!h.metal&&!h.carbon&&
       !h.rubber&&!h.plastic&&!h.leather&&!h.suede)
      return {...result('fabric',.74,'woven-with-artwork','graphic'),protected:true,keepGraphic:true};
    return ink(f.reason);
  }
  // A glTF exporter can omit a scalar equal to the default 1. Accept
  // that case only for bright, neutral, smooth, untextured metal.
  const defaultMetal=!explicit&&!probe.maps.mr&&!probe.maps.base&&
    mat.pbrMetallicRoughness?.roughnessFactor<.16&&neutral&&upper>145;
  if(!mixed&&h.metal&&(explicit&&metalHint||defaultMetal)&&m>=.95&&rk&&r<.28&&
    f.metallicSD<.05&&f.range<40&&!w.periodic&&!h.carbon)
    return result('metal',.96,'polished-metal-response');
  if(frame&&(f.range>40||sd>10||n>.08))return ink('frame-artwork');
  if(!mixed&&dielectric&&!h.metal&&!h.carbon&&!h.leather&&!h.rubber&&!h.suede){
    const [red,green,blue]=f.rgb,grain=spec.base;
    const warm=red>green+7&&green>blue+4;
    const directional=grain?.windows>=2&&grain.anisotropy>.48&&!pattern;
    const smoothCoat=coat>.6&&(props.clearcoatRoughnessFactor??
      ext.KHR_materials_clearcoat?.clearcoatRoughnessFactor??0)<.16;
    if(!h.fabric&&!h.strap&&rk&&sd>2&&directional&&
      (h.wood&&(warm||coat>.1)||warm&&smoothCoat&&!other&&!w.periodic&&grain.anisotropy>.7))
      return result('wood',h.wood ? .91 : .72,'directional-grain');
    if(!h.wood&&!h.fabric&&!h.strap&&rk&&neutral&&upper<80&&n<.015&&sd<4&&!w.periodic&&
      ((h.lacquer||frame)&&(r<.24||smoothCoat)||!other&&smoothCoat&&r<.18))
      return result('lacquer',h.lacquer ? .92 : .76,'smooth-dark-finish');
    if(!h.plastic&&(h.strap||!other&&w.cross&&w.plausible)&&
      (sheen||rk&&r>=.5)&&strip(p,probe.area))
      return result('fabric',h.strap ? .92 : .75,'webbing-strip');
  }
  if(frame&&!h.metal)return ink('passive-display-frame');
  if(h.wood||h.lacquer||h.strap&&!h.fabric)return skip('unverified-trim');
  if(!mixed&&h.suede&&dielectric&&(sheen||rk&&r>=.66))
    return result('suede',.93,'suede-and-matte','suede');
  // An authored twill may be encoded as a metallic contrast pattern. Test
  // the repeat *before* treating MR variance as unrelated material islands.
  const measuredTwill=w.twill&&w.plausible&&w.periodic&&spec.base?.windows>=4&&spec.base.support>=.75&&
    spec.base.strength>=.1&&(w.registration||gloss&&r<.25&&n<.05);
  if((!other&&!h.metal||measuredTwill)&&pattern&&!pits&&neutral&&dark&&
     (gloss||coat>.1)&&(w.plausible||h.carbon)&&(!mixed||w.registration)&&
     (h.carbon||w.twill||w.registration&&n<.12)){
    evidence.risk=r<.16?'glossy-weave':null;
    return result('carbon',h.carbon||w.registration ? .93 : .81,'woven-composite');
  }
  if(mixed)return skip('mixed-surface-map');
  // Blank white MR and a dark constant chip provide no local evidence
  // of a metallic surface, even when an exporter calls the whole sheet steel.
  if(implicit&&neutral&&dark&&r<.16&&f.range<=4&&sd<=2&&n<.005&&!w.periodic)
    return skip('ambiguous-metal-swatch','unverified-metal');
  if(h.carbon){
    if(!other&&!h.metal&&gloss&&m<.68&&relief&&neutral&&dark){
      if(w.bundles)return result('carbon',.88,'crossed-fiber-directions');
      if(w.periodic)return result('carbon',.77,'carbon-and-periodic-map');
    }
    return skip('unverified-composite');
  }
  if(metalHint){
    // Uniform B=255 in an MR atlas and omitted metallicFactor also occur
    // on neutral colour swatches. They do not establish a metal substrate.
    if(other||!h.metal&&(implicit||!relief||w.periodic||r<.16||!rk))
      return skip('ambiguous-metal-swatch','unverified-metal');
    return result('metal',h.metal ? .94 : .72,'metallic-response');
  }
  if(h.metal||mk&&m>.4)return skip('ambiguous-metal-response','unverified-metal');
  if(!rk&&!mk)return skip('unknown-pbr');

  if(h.fabric&&dielectric&&(sheen||rk&&r>=.44||pattern))
    return result('fabric',.93,'textile-response');
  if(h.rubber&&dielectric&&rk&&r>=.32&&!pattern)return result('rubber',.9,'rubber-response');
  if(h.plastic&&dielectric&&!pattern)return result('plastic',.88,'polymer-response');
  if(h.leather&&dielectric&&rk&&r>=.18&&!pattern){
    const detail=['small-grain','fine','perforated'].includes(f.detail)?f.detail:'plain';
    return result('leather',relief ? .93 : .73,'leather-response',detail);
  }
  if(other)return skip('conflicting-material-hint');
  if(!dielectric||!rk)return skip('unknown-substrate');
  if(f.detail==='perforated'&&!w.periodic&&r>=.25)return result('leather',.74,'repeated-pits','perforated');
  if(pattern&&!pits&&(r>.58||sheen||w.cross&&n>.12&&w.periodic>=2))
    return result('fabric',.78,'woven-relief');
  if(w.periodic)return skip('unresolved-periodic-surface');
  const granular=spec.normal&&spec.normal.high>.28&&spec.normal.anisotropy<.45&&n>.008;
  if(r>=.75&&granular&&(sheen||f.detail==='suede'))return result('suede',.73,'matte-nap','suede');
  if(sheen&&r>.45&&relief)return result('fabric',.7,'sheen-and-texture');
  if(r>=.25&&r<.74&&granular&&f.uvDensity>450&&(sd>.5||f.roughnessSD>.008))
    return result('leather',.68,'isotropic-grain',f.detail==='small-grain'?'small-grain':'fine');
  return skip('insufficient-evidence');
}
function spectrum(p,f,{maps,anchors}){
  const out={};
  if(maps.base&&f.textureSD>.6)Object.assign(out,scan(p,maps.base,anchors,{base:[-1]}));
  if(maps.normal&&f.normalRMS>.003)Object.assign(out,scan(p,maps.normal,anchors,{normal:[0,1]}));
  if(maps.mr&&(f.metallicSD>.003||f.roughnessSD>.002))
    Object.assign(out,scan(p,maps.mr,anchors,{roughness:[1],metallic:[2]}));
  return out;
}
module.exports={classify};
