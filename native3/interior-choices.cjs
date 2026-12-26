'use strict';
// Choices address a measured region, never a material shared across the car.
// Recompute the identity before changing any routing or allocation.
const assert=require('node:assert/strict');
const lib=require('./interior-library.cjs');
const selectors=[7,9,40,43,54],stock=selectors.filter(s=>lib.presets(s).length>0);
const key=(id,zone)=>id+'\0'+zone;
function index(rows=[]){
  assert(Array.isArray(rows)&&rows.length<=2048,'内饰手动选择过多或格式无效');
  const out=new Map();
  for(const q of rows){
    assert(q&&!Array.isArray(q)&&['id','zone','stamp','selector','mode'].every(k=>Object.hasOwn(q,k))&&
      typeof q.id==='string'&&q.id.trim().length>0&&q.id.length<=256&&!q.id.includes('\0')&&
      Number.isInteger(q.zone)&&q.zone>=0&&q.zone<=65535&&typeof q.stamp==='string'&&/^[a-f0-9]{16}$/.test(q.stamp)&&
      selectors.includes(q.selector)&&['source','stock','solid'].includes(q.mode)&&
      (q.mode!=='stock'||stock.includes(q.selector))&&
      (q.mode==='solid'?Object.hasOwn(q,'color')&&typeof q.color==='string'&&/^#[a-f0-9]{6}$/i.test(q.color):!Object.hasOwn(q,'color'))&&
      Object.keys(q).every(k=>['id','zone','stamp','selector','mode','color'].includes(k)),'内饰选择无效');
    const k=key(q.id,q.zone);
    assert(!out.has(k),'内饰分区选择重复');
    out.set(k,q);
  }
  return out;
}
function stamp(p,faces,bounds){
  // Two rolling checksums on the local face set and referenced geometry.
  // These are for stale edits, not authentication. Never hash a label.
  let a=0x811c9dc5,b=0x9e3779b9;
  function mix(n){
    a=Math.imul(a^n,16777619);
    b=Math.imul(b+n,0x85ebca6b);b^=b>>>13;
  }
  mix(p.materialIndex??-1);mix(p.indices.length);mix(p.imageIndex??-1);
  for(let i=0;i<(faces?.length??p.indices.length/3);i++){
    const face=faces?faces[i]:i;
    mix(face);
    for(let j=0;j<3;j++){
      const v=p.indices[3*face+j];mix(v);
      for(let k=0;k<3;k++){
        const x=p.positions[3*v+k];mix(Math.round(x*1e5));
        if(bounds){bounds[k]=Math.min(bounds[k],x);bounds[k+3]=Math.max(bounds[k+3],x)}
      }
      if(p.uv){mix(Math.round(p.uv[2*v]*1e6));mix(Math.round(p.uv[2*v+1]*1e6))}
    }
  }
  return [a,b].map(n=>(n>>>0).toString(16).padStart(8,'0')).join('');
}
function reason(z){
  const e=z.evidence,b=z.base;
  if(z.alpha!=='opaque'||z.protected||z.selector===57||e?.kind==='display'||e?.kind==='graphic'||
    (e?.kind!=='unknown'&&(e?.keepGraphic||e?.protected))||b?.pattern?.kind==='artwork')return 'protected';
  if(!e||e.missing?.length||!e.samples)return 'missing';
  if(e.evidence?.risk||e.reason==='ambiguous-metal-swatch'||
    (b?.supported&&e.confidence>=.75&&e.selector&&b.selector!==e.selector))return 'conflict';
  if(!b?.supported||z.skip==='uncertain')return 'uncertain';
  return b.confidence<.76?'weak':'verified';
}
function review(requests,list,p,z,zone,faces){
  const why=reason(z),editable=why!=='protected',id=p.id;
  const bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  const autoSelector=z.selector,sig=stamp(p,faces,bounds),q=requests.get(key(id,zone));
  if(editable&&q&&q.stamp===sig){
    z.manual={...q};
    z.selector=q.selector;
  }
  list.push({id,zone,autoSelector,bounds:bounds.map(x=>+x.toFixed(5)),stamp:sig,selector:z.selector,faces:z.faces??p.indices.length/3,reason:why,
    uncertain:editable&&why!=='verified',editable,label:String(p.name||id).slice(0,150),
    rgb:z.evidence?.rgb?.slice(0,3)??null,stock:editable?stock:[]});
}
function swatches(a,warnings,overrides){
  const colors=new Set(),applied=[];
  for(const row of a.interiorFeatures??[])for(const z of row.zones??[row])if(z.manual){
    const q=z.manual;
    applied.push(q);
    if(q.mode==='solid')colors.add(q.color.toLowerCase());
  }
  if(applied.length<(overrides?.length||0))warnings.push('有 '+(overrides.length-applied.length)+
    ' 个内饰选择已失效或位于受保护表面，本次未套用。请在内饰材质确认中重新选择。');
  return Array.from(colors,color=>({id:'@cabin-choice-'+color.slice(1),color}));
}
function collect(a,inputs,tiles){
  if(!inputs.length)return;
  a.cabinSwatches={};
  for(const {id,color} of inputs){
    const t=tiles[id];
    assert(t&&t.width===4&&t.height===4,'手动内饰色块分配失败');
    a.cabinSwatches[color]={x:t.x,y:t.y,width:4,height:4};
    delete tiles[id];
  }
}
function assign(id,z,profile,baked){
  const {selector,mode}=z.manual;
  const row={id,selector,path:'atlas',reason:'manual-'+mode,optics:'opaque',
    surface:{selector,recipe:profile.recipe,surface:profile.surface,source:'manual',confidence:1,
      kind:require('./cabin-recipes.json').slots[selector].finish},
    detailChannels:{color:mode,normal:mode==='stock'?'stock':mode==='solid'||!baked?'neutral':'source',
      control:mode==='stock'?'donor':profile.baseControl?'stock-control':'source-pair',reason:'manual-'+mode}};
  if(mode==='stock'){
    const hit=lib.manual(selector,profile.recipe,z.evidence);
    assert(hit,'所选材质缺少兼容的原车配套，请改用原图或指定颜色');
    const ref=lib.resolve(hit.key);
    Object.assign(row,{path:'stock',material:hit.key,source:ref.src.id,draw:ref.src.draw,score:hit.score,detail:'plain'});
    row.surface.candidate=hit.key;
  }
  if(mode==='solid')row.color=z.manual.color.toLowerCase();
  return row;
}
function tile(a,row,zone){
  if(!row)return;
  const q=row.zones?row.zones[zone]:row;
  if(q?.color&&q.detailChannels?.color==='solid'){
    const t=a.cabinSwatches?.[q.color];
    assert(t,'缺少已指定的内饰颜色');return t;
  }
}
function paint(a,sections){
  if(!a.cabinSwatches)return sections;
  const rows=new Map(a.interior.parts.map(r=>[r.id,r]));
  return sections.map(p=>{
    if(!p.badgeUV||!p.cabinFinish)return p;
    const t=tile(a,rows.get(p.id),p.cabinZone);
    if(!t)return p;
    const badgeUV=new Float32Array(p.badgeUV.length);
    for(let i=0;i<badgeUV.length;i+=2){
      badgeUV[i]=(t.x+2)/2048;badgeUV[i+1]=(t.y+2)/2048;
    }
    return {...p,badgeUV};
  });
}
function validate(a,settings,rgba){
  const input=index(settings?.cabinOverrides);
  const listed=new Map(a.cabinChoices?.map(r=>[key(r.id,r.zone),r]));
  const used=new Set(),byId=new Map(a.interiorFeatures?.map(r=>[r.id,r]));
  for(const r of byId.values())for(const [i,z] of (r.zones??[r]).entries()){
    const q=z.manual;
    const k=key(r.id,i),hint=listed.get(k);
    if(hint&&hint.editable&&hint.stamp===input.get(k)?.stamp)assert(q,'手动内饰选择已丢失');
    if(!q)continue;
    assert(hint?.editable&&hint.stamp===q.stamp&&q.selector===hint.selector,'内饰分区已变化');
    assert(q.id===r.id&&q.zone===i&&q.selector===z.selector&&reason(z)!=='protected','无效内饰选择');
    assert.deepEqual(input.get(key(r.id,i)),q,'手动内饰设置不一致');
    if(q.mode==='solid')used.add(q.color.toLowerCase());
  }
  assert.deepEqual([...used].sort(),Object.keys(a.cabinSwatches??{}).sort(),'手动色块与设置不一致');
  for(const color of used){
    const {x,y,width,height}=a.cabinSwatches[color];
    assert(width===4&&height===4&&Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<=2044&&y<=2044);
    const expected=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)).concat(255);
    for(let j=y;j<y+4;j++)for(let i=x;i<x+4;i++){
      const k=(j*2048+i)*4;
      assert(expected.every((v,c)=>rgba[k+c]===v),'内饰指定颜色回读不符');
    }
  }
}
module.exports={index,stamp,review,swatches,collect,assign,paint,tile,validate,reason};
