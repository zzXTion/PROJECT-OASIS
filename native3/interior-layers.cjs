'use strict';
// A recipe is registered vehicle-wide. Each zone may independently need
// a stock pass, the original normal chart, or the albedo chart as well.
// Never edit a shared chart or discard UI/ink in order to fit a preset.
const L=require('./interior-library.cjs');
const neutral=rgb=>Array.isArray(rgb)&&rgb.length===3&&Math.max(...rgb)<=137&&
  Math.max(...rgb)-Math.min(...rgb)<=Math.max(4,Math.max(...rgb)*.12);
function channel(z,locked,baked){
  const e=z.evidence,b=z.base;
  if(z.selector===57||e?.kind==='display')return 'display';
  if(locked||!b||!e||z.alpha!=='opaque'||z.protected||e.missing?.length||
    b.pattern?.kind==='artwork'||!neutral(e.rgb))return 'source';
  if(b.kind==='carbon')return b.pattern?.kind==='weave'&&b.pattern.replaceable?'native-weave':'source';
  if(!['leather','plastic','metal','rubber'].includes(b.kind)||b.supported===false||z.texelSpan>16)return 'source';
  // A flat, neutral chip in a palette has no unique ink to restore.
  // Isolated height detail may be retained only if the relief was baked.
  const chips=b.source==='palette'&&z.texelSpan<=3;
  if(!chips&&(e.contrast>3||e.range>14||e.textureSD>4)||e.dots&&!baked)return 'source';
  if(e.kind==='graphic'&&e.reason!=='isolated-relief'||e.evidence?.transmission>0)return 'source';
  if(e.normalRMS>.005||b.kind==='rubber'&&e.normalRMS>.002&&baked||['small-grain','perforated'].includes(e.detail)){
    return baked&&[40,43].includes(z.selector)?'source-normal':'source';
  }
  return 'stock';
}
function assign(a,id,z,profile,locked,legacy){
  const {selector,evidence:e,base:b}=z;
  const baked=a.cabinNormals?.decisions?.[id]==='baked';
  if(z.manual)return require('./interior-choices.cjs').assign(id,z,profile,baked);
  const donor=profile&&L.substrate(b,e,selector,profile.recipe);
  const choice=channel(z,locked,baked);
  let result=legacy;
  // A measured transfer keeps its exact four passes, including the
  // calibrated leather recipe. New evidence can explicitly veto lost ink.
  if(legacy.material&&b?.pattern?.kind==='artwork'){
    result={id,selector,path:'atlas',reason:'source-artwork'};
  }else if(!legacy.material&&donor&&['native-weave','stock','source-normal'].includes(choice)){
    const ref=L.resolve(donor.key),normal=choice==='source-normal';
    const ok=!normal||Object.values(ref.rules).flat().every(({rule:r})=>
      r.slots[0]?.[0]==='791610a0630895eb'&&r.slots[8]?.[0]==='e2a94fec5fcbceb5');
    if(ok)result={id,selector,path:normal?'stock-normal':'stock',material:donor.key,
      detail:choice==='native-weave'?'weave':normal?e.detail:'plain',
      score:donor.score,source:ref.src.id,draw:ref.src.draw};
  }
  const native=!!result.material;
  const display=selector===57&&a.interiorDisplay?.parts?.some(r=>r.id===id&&r.mode==='emissive');
  const pane=a.interiorPanes?.parts?.find(r=>r.id===id);
  const surface={selector,recipe:profile?.recipe??null,surface:profile?.surface??null,
    kind:b?.kind??'unknown',confidence:b?.confidence??0,source:b?.source??'locked',
    ...(native&&b?.kind==='rubber'?{substitute:'plastic'}:{}),
    ...(donor||native?{candidate:result.material??donor.key}:{})};
  const finish=native&&choice==='native-weave'?'native-weave':native?'stock':display?'display':'source';
  // Atlas passes still use the selected native surface row. In a split
  // shader only input 8 is colour, input 0 remains linear control data.
  const detail={color:pane?'pane':finish,normal:pane?'pane':display?'display-mask':result.path==='stock'?'stock':
    baked?'source':'neutral',control:pane?'pane':native?'donor':display?'display':
    profile?.baseControl?'stock-control':'source-pair',
    reason:native&&choice==='native-weave'?b.pattern.reason:native?b?.reason??e.reason:
      b?.pattern?.kind==='artwork'?b.pattern.reason:result.reason};
  const optics=pane?'pane':display?'display':z.alpha??e?.alpha??'unknown';
  return {...result,surface,detailChannels:detail,optics};
}
module.exports={assign,channel};
