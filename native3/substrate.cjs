'use strict';
// A substrate is independent of the overlay that happens to be painted on it.
// Never modify the routing/protection flags or choose a concrete donor here.
const selectors=new Map(Object.entries({
  leather:40,plastic:43,carbon:7,metal:9,fabric:54,suede:54,rubber:43,wood:43,lacquer:43
})); // 11 is shared with the lamps.
const round=n=>+n.toFixed(4);
const words=s=>typeof s!=='string'?'':s.normalize('NFKC').replace(/([a-z])([A-Z])/g,'$1 $2')
  .replace(/([A-Z])([A-Z][a-z])/g,'$1 $2').toLowerCase().replace(/[^a-z\u3400-\u9fff]+/g,' ').trim();
const names=[
  ['suede',/\b(?:alcantara|suede|microsuede|dinamica|nubuck|ultrasuede)\b|翻毛|绒面|麂皮/],
  ['leather',/\b(?:leather(?:ette)?|nappa|napa|hide|leder|cuir|pelle)\b|真皮|皮革|皮质|牛皮/],
  ['carbon',/\b(?:carbon(?:fib(?:er|re))?|cfrp|karbon|cfk)\b|碳纤|碳纖/],
  ['metal',/\b(?:metal|chrome|chromium|alu|alumini?um|inox|steel|brass|titanium|anodi[sz]ed|nickel|copper)\b|金属|铝合金|镀铬|不锈钢/],
  ['rubber',/\b(?:rubber|elastomer|silicone|neoprene|gummi|epdm)\b|橡胶|硅胶/],
  ['wood',/\b(?:wood|woodgrain|walnut|mahogany|teak|veneer|rosewood|ebony)\b|木纹|实木|胡桃木/],
  ['lacquer',/\b(?:lacquer|piano black|pianoblack|piano gloss|black piano)\b|钢琴漆|烤漆/],
  ['plastic',/\b(?:plastic|polymer|polycarbonate|soft touch|softtouch|vinyl|pvc|padded foam|roll bar pad|roll cage pad)\b|塑料|塑胶|搪塑/],
  ['fabric',/\b(?:fabric|cloth|textile|carpet|felt|velour|nylon|canvas|denim|webbing|net|netting|safety net|window net)\b|织物|织带|地毯|尼龙|绒布|防护网/]
];
const marking=/\b(?:decal|logo|badge|emblem|legend|lettering|sticker|graphic|print|printed|inscription|symbol|label|stitch|stitching|thread|seam|icon|text|markings?)s?\b|印花|标识|文字|图标|车标|缝线/;
const transparent=/\b(?:glass|mirror|windshield|windscreen|lens|screen|display|lcd|tft|oled|hud)\b|玻璃|显示屏|镜片|屏幕/;
const hardware=/\b(?:buckle|knob|latch|clip|anchor|button|switch|screw|bolt|bezel|hinge|adjuster|trim ring|handle|spoke|grille|vent)\b|卡扣|按钮|开关|铰链|把手|出风口/;
function label(s){
  const hits=names.filter(([,re])=>re.test(s));
  if(hits.length===1)return hits[0][0];
  if(hits.length>1)return 'mixed';
  if(!hardware.test(s)&&/\b(?:seat ?belt|belt strap|harness strap|headliner|roof lining)\b|安全带|顶棚布/.test(s))return 'fabric';
  return null;
}
function context(p,{partRole,model}){
  const role=typeof partRole==='object'?partRole?.kind??partRole?.role:partRole;
  const material=words(p.material)+' '+words(model?.document?.materials?.[p.materialIndex]?.name);
  const node=words(p.name),component=words(role);
  const ancestors=Array.isArray(p.ancestorNames)?p.ancestorNames.slice(0,4).map(words):[];
  const local=[material,node,component,words(p.role),words(p.link),words(p.member)].join(' ');
  const layers=[['material',material,.96],['node',node,.93],['partRole',component,.86]];
  // Generic exported Object/mesh nodes are common. A nearby assembly can
  // identify the material, except when a more specific child is hardware.
  if(!hardware.test(local)&&!marking.test(local)&&!transparent.test(local)){
    for(const item of ancestors){
      if(!item)continue;
      if(/\b(?:root|scene|vehicle|model|chassis)\b/.test(item))break;
      layers.push(['ancestor',item,.9]);
      if(hardware.test(item)||marking.test(item)||transparent.test(item))break;
    }
  }
  return {layers,local,all:local+' '+ancestors.slice(0,2).join(' ')};
}

// Bounds on a region view are inherited from the complete primitive. Derive
// them from the referenced positions so a small switch cannot look like a door.
function shape(p,zone){
  const ix=p.indices,v=p.positions,faces=zone?.faces;
  const subset=faces?.length!=null&&faces.length*3!==ix?.length;
  const size=subset?faces.length*3:ix?.length;
  if(!size||!v?.length){
    if(p.bounds?.length===6&&p.bounds.every(Number.isFinite))return {bounds:p.bounds};
    return {};
  }
  const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  const offset=i=>(subset?ix[faces[Math.floor(i/3)]*3+i%3]:ix[i])*3;
  for(let i=0;i<size;i++){
    const j=offset(i);
    for(let k=0;k<3;k++){
      const x=v[j+k];
      if(!Number.isFinite(x))return {};
      if(x<b[k])b[k]=x;
      if(x>b[k+3])b[k+3]=x;
    }
  }
  return {bounds:b,offset,size};
}
function rim(p,{bounds:local,size,offset}){
  if(!offset||size<48)return false;
  // A steering ring is often split into a left and right UV island. Fit the
  // parent ellipse, but require a substantial arc of *this* island to lie on
  // it. A badge or spoke in the same primitive has no vote.
  const b=p.bounds?.length===6?p.bounds:local;
  const sx=b[3]-b[0],sy=b[4]-b[1],sz=b[5]-b[2];
  if(sx<.245||sx>.52||sz<.68*sx||sz>1.2*sx||sy>.55*sx)return false;
  const sectors=new Set(),v=p.positions;
  let n=0,outer=0;
  for(let i=0;i<size;i+=Math.max(1,Math.floor(size/768))){
    const j=offset(i),x=2*(v[j]-b[0])/sx-1,z=2*(v[j+2]-b[2])/sz-1;
    const r=Math.hypot(x,z);
    if(r>=.68&&r<=1.09){
      outer++;
      sectors.add(Math.floor((Math.atan2(z,x)+Math.PI)*8/Math.PI)%16);
    }
    n++;
  }
  return outer>=.77*n&&(sectors.size>=13||
    sectors.size>=6&&local[5]-local[2]>.74*sz&&local[3]-local[0]>.28*sx);
}
function geometry(p,e,zone,s,ambiguous){
  if(!e?.rgb?.length||e.rgb.length!==3||!e.rgb.every(Number.isFinite)||hardware.test(s))return;
  const max=Math.max(...e.rgb),dark=max<=102&&max-Math.min(...e.rgb)<=Math.max(8,.15*max);
  const area=zone?.area??e.area;
  if(!dark||!(area>0)||!ambiguous&&e.metallicKnown&&e.metallic>=.5)return;
  const g=shape(p,zone),b=g.bounds;
  if(!b)return;
  const x=b[3]-b[0],y=b[4]-b[1],z=b[5]-b[2];
  const side=Math.abs(b[0]+b[3])/2;
  if(/\b(?:steering ?wheel|steering rim|wheel grip)\b|方向盘/.test(s)&&rim(p,g))
    return ['leather',.68,'steering-grip-ring'];
  const door=/\bdoor(?:card|panel)?\b|门板|车门/.test(s);
  if(door&&area>.05&&x<.46*y&&y>.55&&z>.22&&side>.32)
    return ['plastic',.71,'moulded-door-panel'];
  const dash=/\b(?:dash|dashboard|dash board|instrument panel|dashpad|fascia)\b|仪表台|仪表板|中控台/.test(s);
  if(x>.84&&x>1.8*y&&z>.06&&z<.62&&area>.05&&side<.24&&
    (dash||b[1]>.02&&b[1]<.95&&b[5]>.1&&b[5]<.75))
    return ['plastic',dash ? .75 : .66,'moulded-dashboard'];
  // A single flat swatch across many non-adjacent cabin panels supplies
  // neither a metallic response nor evidence of a particular upholstery.
  if(ambiguous&&area>.3&&zone?.islands>=4&&x>1&&x<2.2&&y>1&&y<3&&z>.45&&
    z<1.5&&b[1]<-.25&&b[4]>.25&&side<.22&&e.range<8&&e.normalRMS<.008&&
    /内饰|\b(?:interior|cabin|cockpit)\b/.test(s))
    return ['plastic',.65,'shared-cabin-swatch'];
  if(/\b(?:seat|bolster|headrest|armrest)\b|座椅|扶手|头枕/.test(s)&&area>.07&&
    ['perforated','small-grain','fine'].includes(e.detail)&&!e.evidence?.weave?.periodic)
    return ['leather',.69,'upholstery-grain'];
}
function corroborate(k,e,s,ambiguous){
  const w=e?.evidence?.weave;
  if(!e?.samples||e.missing?.length||!e.rgb?.length||!e.metallicKnown||!e.roughnessKnown)return;
  const dielectric=e.metallic<.38,soft=dielectric&&e.roughness>=.28;
  const l=Math.max(...e.rgb),dark=l<116&&l-Math.min(...e.rgb)<18;
  const variable=e.normalRMS>.01||e.textureSD>1||e.roughnessSD>.012;
  switch(k){
    case 'carbon':
      if(dark&&e.roughness<.54&&w?.plausible&&(w.twill||w.cross||w.bundles))return 'woven-composite';
      break;
    case 'metal':
      if(!ambiguous&&e.metallic>.64&&(e.evidence?.metalExplicit||e.metallicSD>.001||
        e.evidence?.mrBackgroundWhite<.8&&e.evidence?.mrWhiteFraction<.5))return 'metal-response';
      break;
    case 'suede':
      if(dielectric&&!w?.periodic&&(e.evidence?.sheen||e.roughness>=.58||e.normalRMS>.08&&e.textureSD<8))
        return 'dielectric-nap';
      break;
    case 'leather':
      if(soft&&!w?.periodic&&(variable||e.detail==='perforated'))return 'dielectric-grain';
      break;
    case 'fabric':
      if(dielectric&&(e.evidence?.sheen||e.roughness>=.43||e.normalRMS>.08||w?.periodic||
        e.uvDensity>500&&variable&&/\b(?:net|seat ?belt|nylon|strap|harness)\b|安全带|尼龙/.test(s)))
        return 'textile-relief';
      break;
    case 'plastic':
      if(dielectric&&!w?.periodic&&e.roughness<.92)return 'dielectric-trim';
      break;
    case 'rubber':
      if(dielectric&&!w?.periodic&&dark&&(soft||e.normalRMS>.002))return 'dark-elastomer';
      break;
    case 'wood':
      if(dielectric&&!w?.periodic&&e.textureSD>1&&(e.evidence?.spectrum?.base?.anisotropy>.35||
        e.rgb[0]>e.rgb[2]+8))return 'wood-grain';
      break;
    case 'lacquer':
      if(dielectric&&!w?.periodic&&dark&&e.roughness<.25&&e.textureSD<6)return 'smooth-coating';
      break;
  }
}
function physical(e){
  if(!e?.samples||e.missing?.length||!e.rgb?.length||!e.roughnessKnown||!e.metallicKnown)return;
  const v=e.evidence,w=v?.weave,b=v?.spectrum?.base,n=v?.spectrum?.normal;
  const max=Math.max(...e.rgb),neutral=max-Math.min(...e.rgb)<12;
  if(!neutral||max>=105)return;
  // A glossy crossed weave may have its colour and normal stored at octave
  // pitches. A single highlight or a flat metallic swatch cannot prove it.
  if(w?.bundles&&w.cross&&w.plausible&&w.periodic>=2&&b?.support>=.75&&n?.support>=.75&&
    e.normalRMS<.08&&e.roughness<.25&&e.contrast<12&&e.textureSD>2&&e.textureSD<16)
    return ['carbon',.8,'crossed-glossy-weave'];
  if(e.metallic<.2&&e.roughness>.2&&e.normalRMS>.12&&e.normalPeak<3&&e.normalChange<.85&&
    e.textureSD<3&&b?.windows>=4&&b.high>.55&&n?.anisotropy<.35&&!w?.periodic)
    return ['suede',.68,'isotropic-soft-nap'];
}
function infer(p,e,prior,options={}){
  const c=context(p,options),zone=options.zone??p.interiorRegion;
  const output=(kind,confidence,reason,source,selector=selectors.get(kind)??prior)=>({
    kind,selector,confidence,reason,source,supported:source!=='prior',
    pattern:pattern(p,e,kind,c,zone,options.images)
  });
  const keep=reason=>output('unknown',0,reason,'prior',prior);
  const edit=p.cabinEdit;
  if(edit?.color||edit?.cabinFinish&&edit.cabinFinish!=='auto'){
    const k=selectors.has(edit.cabinFinish)?edit.cabinFinish:'unknown';
    return output(k,1,'manual-selection','manual',prior);
  }
  if(prior===57||p.cabinGraphic||e?.kind==='display'||e?.evidence?.transmission>0||
    p.emblem||p.role==='车标'||transparent.test(c.local))return keep('dedicated-surface');
  const ambiguous=e?.evidence?.risk==='unverified-metal'||e?.reason==='ambiguous-metal-swatch'||
    !e?.evidence?.metalExplicit&&e?.evidence?.mrWhiteFraction>=.85;
  const measured=selectors.has(e?.kind)&&Number.isFinite(e.confidence)&&e.confidence>=.6&&
    e.confidence<=1&&!(ambiguous&&e.kind==='metal');
  if(measured)return output(e.kind,e.confidence,e.reason??'measured-response','classifier');
  const physicalGuess=physical(e);
  if(physicalGuess)return output(...physicalGuess,'classifier');
  for(const [source,s,confidence] of c.layers){
    const k=label(s);
    if(!k)continue;
    if(k==='mixed')break;
    const reason=corroborate(k,e,s,ambiguous);
    if(reason)return output(k,round(confidence-.08),reason,source);
    break;
  }
  if(transparent.test(c.all)||marking.test(c.all))return keep('isolated-detail');
  const guess=geometry(p,e,zone,c.all,ambiguous);
  if(guess)return output(...guess,'geometry');
  return keep(ambiguous?'unverified-metal':'insufficient-evidence');
}
// Build a bit mask of texel centres actually inside the region. Sampling a
// rectangular crop would include unrelated markings on a shared atlas.
// Limit work, including overlapping tiles. An incomplete scan cannot grant
// permission to discard any source map.
function mappedTexels(p,zone,spec,img){
  const {width:w,height:h,rgba}=img,{uv}=spec,ix=p.indices,faces=zone?.faces;
  if(!ix?.length||!uv||!Number.isInteger(w)||!Number.isInteger(h)||w<2||h<2||
     w*h>67108864||rgba?.length!==4*w*h)return;
  const bits=new Uint8Array(Math.ceil(w*h/8));
  const subset=faces?.length!=null&&faces.length*3!==ix.length;
  const count=subset?faces.length:ix.length/3;
  let used=0,budget=8000000;
  function address(x,n,mode){
    if(x>=0&&x<n)return x;
    if(mode===33071)return Math.max(0,Math.min(x,n-1));
    const i=((x%n)+n)%n;
    return mode===33648&&(Math.floor(x/n)&1)?n-i-1:i;
  }
  // Sort by y, then intersect each half-open horizontal scanline with
  // the long edge and the corresponding short edge.
  for(let i=0;i<count;i++){
    const j=3*(subset?faces[i]:i);
    let a=2*ix[j],b=2*ix[j+1],c=2*ix[j+2];
    if(uv[a+1]>uv[b+1])[a,b]=[b,a];
    if(uv[b+1]>uv[c+1])[b,c]=[c,b];
    if(uv[a+1]>uv[b+1])[a,b]=[b,a];
    const x=uv[a]*w,y=uv[a+1]*h,u=uv[b]*w,v=uv[b+1]*h,r=uv[c]*w,t=uv[c+1]*h;
    if(!(Math.max(Math.abs(x),Math.abs(y),Math.abs(u),Math.abs(v),Math.abs(r),Math.abs(t))<1e11))return;
    for(let row=Math.ceil(y-.5);row<t-.5;row++){
      const k=row+.5,X=x+(r-x)*(k-y)/(t-y),Y=k<v?x+(u-x)*(k-y)/(v-y):u+(r-u)*(k-v)/(t-v);
      const start=Math.ceil(Math.min(X,Y)-.5),end=Math.floor(Math.max(X,Y)-.5);
      if((budget-=2+end-start)<0)return;
      const base=address(row,h,spec.wrapT)*w;
      for(let col=start;col<=end;col++){
        const n=base+address(col,w,spec.wrapS),bit=1<<(n&7);
        if(!(bits[n>>3]&bit)){bits[n>>3]|=bit;used++}
      }
    }
  }
  if(used<96)return;
  return {bits,used};
}

// GLCM contrast is the mean squared difference of a pair of samples at
// a fixed displacement. Compute this moment directly (no 256x256 matrix).
// Search for a return to the same phase, then inspect the full chart for
// exceptional colours and non-repeating marks, including tiny inscriptions.
function repetition(img,{bits,used}){
  const {width:w,height:h,rgba:d}=img;
  const has=i=>bits[i>>3]&(1<<(i&7));
  const luma=i=>(d[4*i]+2*d[4*i+1]+d[4*i+2])*.25;
  const probes=[],interval=used/2048;
  let at=0,lo=255,hi=0,chroma=0,sum=0,sum2=0;
  for(let j=0;j<bits.length;j++)if(bits[j]){
    for(let i=j*8;i<j*8+8;i++)if(has(i)){
      const k=i*4,v=luma(i),red=d[k]-d[k+1],blue=d[k+2]-d[k+1];
      lo=Math.min(lo,v);hi=Math.max(hi,v);sum+=v;sum2+=v*v;
      chroma=Math.max(chroma,Math.abs(red),Math.abs(blue),Math.abs(red-blue));
      if(at++>=probes.length*interval)probes.push(i);
    }
  }
  const sd=Math.sqrt(Math.max(0,sum2/used-(sum/used)**2));
  const stats={texels:used,span:round(hi-lo),chroma,sd:round(sd)};
  if(sd<.8)return stats;
  const contrasts=[];
  for(let step=1;step<=16;step++)for(const [x,y] of [[step,0],[0,step],[step,step],[-step,step]]){
    const delta=y*w+x;
    let n=0,q=0;
    for(const i of probes){
      const col=i%w+x;
      if(col<0||col>=w||i+delta>=w*h||!has(i+delta))continue;
      q+=(luma(i)-luma(i+delta))**2;n++;
    }
    if(n>=.3*probes.length)contrasts.push({x,y,step,contrast:q/n});
  }
  const best=contrasts.filter(a=>a.step>1&&contrasts.some(b=>b.step<a.step&&
    a.x*b.y===b.x*a.y&&b.contrast>sd*sd)).sort((a,b)=>a.contrast-b.contrast)[0];
  if(!best)return stats;
  const delta=best.y*w+best.x;
  // A printed letter can be the exact same grey as a fibre. Quantise
  // five-pixel neighbourhoods relative to this region's mean and variance.
  // A repeated thread produces the same local configurations throughout
  // the chart. Rare configurations concentrated together suggest ink.
  const bins=new Uint8Array(6**5),sample=new Uint32Array(bins.length*8);
  const mean=sum/used,scale=1.6/sd;
  const token=i=>Math.max(0,Math.min(5,Math.floor(3+(luma(i)-mean)*scale)));
  let max=0,q=0,n=0;
  for(let j=0;j<bits.length;j++)if(bits[j]){
    for(let i=j*8;i<j*8+8;i++)if(has(i)){
      const x=i%w,col=x+best.x;
      if(x&&x<w-1&&has(i-1)&&has(i+1)&&has(i-w)&&has(i+w)){
        const code=token(i)+6*(token(i+1)+6*(token(i-1)+6*(token(i-w)+6*token(i+w))));
        if(bins[code]<8)sample[code*8+bins[code]++]=i;
        else bins[code]=9;
      }
      if(col<0||col>=w||i+delta>=w*h||!has(i+delta))continue;
      const jump=Math.abs(luma(i)-luma(i+delta));
      max=Math.max(max,jump);q+=jump*jump;n++;
    }
  }
  // Overlapping 8x8 windows, stride 4. The bucket arrays are bounded by
  // the validated source dimensions and the number of possible tokens.
  const stride=Math.ceil(w/4)+1,counts=new Uint8Array(stride*(Math.ceil(h/4)+1));
  const rare=Math.max(1,Math.min(8,Math.floor(used/4096)));
  let cluster=0;
  for(let k=0;k<bins.length;k++)if(bins[k]<=rare)for(let j=0;j<bins[k];j++){
    const i=sample[k*8+j],start=((i%w)>>2)+(Math.floor(i/w)>>2)*stride;
    cluster=Math.max(cluster,++counts[start],++counts[start+1],++counts[start+stride],++counts[start+stride+1]);
  }
  stats.cluster=cluster;
  if(n>=used*.25)Object.assign(stats,{offset:[best.x,best.y],residual:round(Math.sqrt(q/n)/sd),max:round(max)});
  return stats;
}
function pattern(p,e,kind,c,zone,images){
  const reject=(reason,pattern='unknown',stats)=>({kind:pattern,replaceable:false,reason,...stats});
  if(!e)return reject('missing-evidence');
  if(p.cabinGraphic||p.emblem||e.keepGraphic&&e.kind!=='unknown'||zone?.protected||
    e.kind==='display'||e.kind==='graphic'||marking.test(c.all)||e.evidence?.hints?.includes('graphic'))
    return reject('protected-graphic','artwork');
  if((zone?.alpha??e.alpha)!=='opaque'||p.cabinEdit?.color||
    p.cabinEdit?.cabinFinish&&p.cabinEdit.cabinFinish!=='auto'||e.missing?.length)
    return reject('unverified-source');
  const w=e.evidence?.weave,base=e.evidence?.spectrum?.base;
  if(!w?.periodic&&e.range<=4&&e.textureSD<=1&&e.normalRMS<=.005&&
    !p.cabinVertexColor&&!e.keepGraphic)return reject('flat-colour','plain');
  if(kind!=='carbon'||!w?.periodic||!(w.twill||w.cross)||!w.plausible)return reject('no-repeat-proof');
  if(p.cabinVertexColor||e.normalPeak>5||e.roughnessSD>.18&&!w.registration||
     e.metallicSD>.18&&!w.registration)return reject('authored-variation','artwork');
  const aligned=w.registration&&w.periodic>=3&&base?.support>=.8&&base.strength>=.1;
  if(!(base?.windows>=(aligned?2:4)&&base.support>=.5&&base.strength>=.07))return reject('weak-albedo-repeat');
  if(!(e.range<=48&&e.contrast<=15&&e.textureSD<=19&&e.rgb?.length===3&&Math.max(...e.rgb)<125))
    return reject('colour-contrast','artwork');
  const spec=p.textures?.base??p,img=images?.get?.(spec.imageIndex);
  const mask=img&&mappedTexels(p,zone,spec,img);
  if(!mask)return reject('incomplete-coverage');
  const stats=repetition(img,mask);
  // In a small source tile a perfectly repeated motif can itself be rare.
  // Require a corresponding phase mismatch before treating it as print.
  if(stats.span>Math.min(56,Math.max(16,6*stats.sd))||stats.chroma>18||stats.max>34||
    stats.cluster>=7&&stats.max>Math.max(4,stats.sd))
    return reject('local-mark','artwork',stats);
  if(!(stats.residual<=.55))return reject('irregular-repeat','unknown',stats);
  if(base.support<.6&&!(stats.residual<.1&&stats.max<=4))
    return reject('weak-albedo-repeat','unknown',stats);
  return {kind:'weave',replaceable:true,reason:'repeated-neutral-weave',...stats};
}
module.exports={infer};
