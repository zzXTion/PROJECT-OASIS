'use strict';
// One transparent pass for a verified homogeneous instrument cover. No
// lamp, damage, broken-window, opaque-atlas or display-emission sampler.
const assert=require('node:assert/strict'),I=require('./interior-display-infer.cjs');
const prefix='z:pane:',key=id=>prefix+id,is=k=>typeof k==='string'&&k.startsWith(prefix);
const effect=0x389206d1;
// Three independent original interior-owned transparent draws use this
// colour tag. The neutral variant has 0 in the second control and the
// centred neutral third control, unlike the exterior light lens (2).
const controls={1:0xffe0ff3f,3:0,4:0,12:0,13:0x00808000,14:0x1fff0001,15:0x1fff0001};
const hex=rgb=>'#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
const excluded=/lamp|mirror|light|visor|window|windshield|logo|badge|decal|sticker|legend|button|switch|emblem|stitch|symbol|车窗|后视镜|按键|缝线|车标|贴花|灯罩/i;
function suitable(row,r){
  const e=row?.evidence,z=row?.zones?.[0],c=row?.coverage;
  return row?.zones?.length===1&&row.islands===1&&row.selector===43&&z.alpha==='blend'&&z.protected&&
    c?.partial===1&&c.min===c.max&&c.min>=.035&&c.max<=.70&&!c.missing?.length&&
    e?.roughnessKnown&&e.roughness<=.25&&e.metallicKnown&&e.metallic<=.08&&
    e.normalRMS<=.02&&e.contrast===0&&e.range===0&&e.textureSD===0&&e.missing?.length===0&&
    Array.isArray(e.rgb)&&e.rgb.length===3&&e.rgb.every(n=>Number.isFinite(n)&&n>=0&&n<=255)&&
    r?.covered>=128&&r.covered===r.fallback&&!r.degenerate&&!r.conflicts&&!r.skipped&&!r.blended&&
    !r.missingEmission&&!r.missingBase&&!r.emitted;
}
const validShape=g=>g&&g.width>=.062&&g.width<=.32&&g.aspect>=1.28&&g.aspect<=4.7&&
  g.height>=.035&&g.height<=.25&&g.fill>=.8&&g.fill<=1.04;
// Accept uniformity only across the entire UV rectangle, including the
// filtering footprint. A sparse icon or line is enough to reject a pane.
function uniform(g,t){
  const left=Math.floor(g.lo[3]*t.w-.5),right=Math.ceil(g.hi[3]*t.w-.5);
  const top=Math.floor(g.lo[4]*t.h-.5),bottom=Math.ceil(g.hi[4]*t.h-.5);
  if(left<0||top<0||right>=t.w||bottom>=t.h||right-left<3||bottom-top<3||
     (right-left+1)*(bottom-top+1)>1048576)return;
  const start=4*(t.w*top+left);
  for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
    const offset=4*(t.w*y+x);
    for(let c=0;c<4;c++)if(t.d[start+c]!==t.d[offset+c])return;
  }
  return (right-left+1)*(bottom-top+1);
}
function capture(rows,a,m,spec){
  if(spec?.appearance!=='source'||spec.cabinProbe||!a.interiorFeatures)return;
  const b=I.cockpit(m);if(!b)return;
  const parts=[],features=new Map(a.interiorFeatures.map(r=>[r.id,r]));
  for(const {p,blend,tex,col,emit,report} of rows){
    const r=features.get(p.id);
    if(!blend||!tex||col||emit||!suitable(r,report)||p.role!=='内饰'||p.link!=='chassis'||
       p.pane||p.lampLens||p.lampName||p.sourceLens||p.cabinGraphic||p.nativePaint||p.textures?.emission||
       p.cabinPbr?.unlit||p.cabinPbr?.emissiveFactor?.some(v=>v>0)||p.cabinEdit?.color||p.edit?.color||
       p.cabinEdit?.cabinFinish&&p.cabinEdit.cabinFinish!=='auto'||
       excluded.test([p.name,p.material].join(' '))||p.indices.length>12288||!p.uv||
       !p.uv.every((x,i)=>x===tex.uv[i]))continue;
    const groups=I.components(p,b,{faces:4096});
    if(groups.length!==1||groups[0].length*3!==p.indices.length)continue;
    const g=I.geometry(p,b,groups[0],null,true);
    if(!validShape(g))continue;
    const texels=uniform(g,tex);if(!texels)continue;
    const {width,height,aspect,fill}=g;
    parts.push({id:p.id,color:hex(r.evidence.rgb),opacity:r.coverage.min,width,height,aspect,fill,texels});
    if(parts.length>4)return;
  }
  if(parts.length)a.interiorPanes={version:1,runtimeVerified:false,parts};
}
function get(a,k){
  const row=a?.interiorPanes?.parts?.find(r=>key(r.id)===k);
  assert(row,'unknown transparent instrument owner');
  return row;
}
function validate(a){
  const report=a?.interiorPanes;if(!report)return;
  assert(a.cabinNative?.group==='auto'&&a.interior?.version>=2&&report.version===1&&report.runtimeVerified===false&&
    Array.isArray(report.parts)&&report.parts.length>0&&report.parts.length<=4,'invalid instrument pane report');
  const used=new Set();
  for(const p of report.parts){
    const {id,color,opacity,texels}=p,r=a.interiorFeatures.find(r=>r.id===id);
    const item=a.interior.parts.find(r=>r.id===id);
    assert(!used.has(id)&&item?.path==='atlas'&&!item.zones&&suitable(r,a.cabinDecals?.parts.find(v=>v.id===id))&&
      validShape(p)&&Number.isSafeInteger(texels)&&texels>=16&&texels<=1048576&&
      color===hex(r.evidence.rgb)&&opacity===r.coverage.min,'invalid instrument pane evidence');
    used.add(id);
    const f=a.cabinFidelity.parts.find(r=>r.id===id);
    assert(f?.translucentPct===100&&f.source.every((v,i)=>Math.abs(v-r.evidence.rgb[i])<1.1),'invalid pane source');
    for(const level of ['base','mid','hi']){
      const t=a.interior.tiers[level],d=f.layers[level],active=!t.disabled&&d.faces>0;
      assert(t.passes.includes(key(id))===active&&d.binding===(active?key(id):undefined),'pane layer mismatch');
    }
  }
}
function applyVB(vb,p){
  assert(p.role==='内饰'&&!p.lampName&&!p.pane&&!p.lampU&&!p.lampLens&&!p.sourceLens);
  const out=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.length);
  for(const [ch,v] of Object.entries(controls)){
    const lane=vb.lanes.find(r=>r.ch===Number(ch));
    assert.equal(lane?.width,4);
    for(let i=0;i<vb.count;i++)out.setUint32(lane.start+4*i,v,true);
  }
}
function verifyDraw(gpu,d,bone){
  assert(d.effect===effect&&d.shader>=5&&d.vb.n>0&&(!bone||bone.name==='chassis'&&!bone.lampControl&&!bone.lampLens),
    'instrument pane must be attached to the cabin');
  for(const [ch,v] of Object.entries(controls)){
    const f=d.vb.fields[ch];
    assert.equal(f?.width,4);
    for(let i=0;i<d.vb.n;i++)assert.equal(gpu.getUint32(f.offset+4*i,true),v,'instrument pane control mismatch');
  }
}
// The tint ABI is shared with other transparent trim. The slot is owned
// by the interior material pass and never registered as an exterior light.
const rule=(entry,a,base)=>require('./lens-shader.cjs').withTint(base,get(a,entry));
function verifyMaterial(buffer,gpuOffset,slot,a,entry){
  return require('./lens-shader.cjs').read(buffer,gpuOffset,slot,get(a,entry));
}
module.exports={capture,key,is,get,validate,rule,applyVB,verifyDraw,verifyMaterial,effect};
