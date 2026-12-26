'use strict';
// Slots are output ABI selectors. Input part IDs and names never choose a recipe.
// Only use a complete observed tuple. Never substitute a literal "white paint".
const assert=require('node:assert/strict');
const db=require('./cabin-recipes.json');
const modes=['same','white8','white0','control0'].flatMap(x=>['00','01','10','11'].map(t=>x+t));
const white=['e2a94fec5fcbceb5',0xece40a20],control=['791610a0630895eb',0xf557773d];
const gray=[32,64,96,128,160,192,224,255].map(x=>[x,x,x]);
const swatches=[gray,[[192,64,64],[64,192,64],[64,64,192],[192,192,64],[64,192,192],[192,64,192],[128,128,128],[240,240,240]]];
const groupOf=probe=>{
  if(probe===undefined)return 'auto';
  assert(probe&&Object.keys(probe).length===1&&typeof probe.group==='string'&&/^[A-Q]$/.test(probe.group),'invalid cabin probe');
  return probe.group;
};
function mode(p){return (p.baseControl?'control0':p.white===null?'same':'white'+p.white)+p.tint.join('')}
function profile(a,s){
  const p=a?.cabinNative?.profiles.find(p=>p.selector===s);
  assert(p,'missing cabin native profile');return p;
}
function material(a,s){return s===120?false:a?.cabinNative?mode(profile(a,s)):true}
function planPasses(a,selectors){
  const used=new Set(selectors.map(s=>material(a,s)));
  return [false,...modes].filter(m=>used.has(m));
}
function samples(a,s){
  let w=0,m=0,r=0,manual=false;
  const rows=a.cabinMaterialStudy?.samples||[];
  for(const [i,t] of rows.entries()){
    const q=t.regionSamples?.find(b=>b.selector===s);
    if(!q&&(t.regionSamples||t.selector!==s))continue;
    if(t.decision==='manual'){manual=true;continue}
    if(!t.available||t.missing?.includes('mr')||!['mr','factors'].includes(t.decision)&&!t.usesMR)continue;
    const p=q||t;
    if(!(p.area>0))continue;
    // Do not let dummy metallic maps or a near-mirror composite select
    // the vehicle-wide layer pair. Keep those measurements in the report.
    const observation=a.interiorFeatures?.[i];
    const zones=observation?.zones?.filter(z=>z.selector===s);
    if(zones?.some(z=>z.evidence.evidence?.risk)){
      for(const z of zones){
        const e=z.evidence;
        if(e.evidence?.risk||!e.roughnessKnown||!e.metallicKnown||!e.samples||!(z.area>0))continue;
        w+=z.area;r+=e.roughness*z.area;m+=e.metallic*z.area;
      }
      continue;
    }
    w+=p.area;r+=p.roughness*p.area;m+=p.metallic*p.area;
  }
  return w&&!manual?{roughness:+(r/w).toFixed(5),metallic:+(m/w).toFixed(5)}:null;
}
// Reported ranges serve only as distance features, never as an engine equation.
function candidates(selector){
  const rows=db.slots[selector]?.recipes;
  assert(rows&&rows.length,'unsupported cabin selector');
  const base=rows[0];
  return rows.filter((r,i)=>!i||r.usedCars>=2&&r.paint===base.paint&&r.surface===base.surface&&
    r.interior===base.interior&&db.layers[r.first]&&db.layers[r.second]&&r.vertexControlSame>0);
}
function choose(selector,source){
  const rows=candidates(selector);
  if(!source||rows.length===1)return rows[0];
  const gap=(x,l,h)=>Math.max(0,Math.min(l,h)-x,x-Math.max(l,h));
  const distance=id=>{
    const v=db.layers[id];
    if(!v)return Infinity;
    const [ml,mh,rl,rh]=v;
    return Math.hypot(gap(source.roughness,rl,rh),gap(source.metallic,ml,mh));
  };
  // Require observed support for the *complete* alternative. Both layers
  // matter. Without a measured blend weight use their RMS distance.
  const score=r=>r!==rows[0]&&!evidence(r).backed?Infinity:Math.hypot(distance(r.first),distance(r.second));
  return rows.reduce((a,b)=>score(b)<score(a)?b:a);
}
function evidence(row){
  const compatible=row.patterns.filter(p=>p.controls.join(',')==='3.5,2.5,0,0'&&p.normal==='same'&&
    p.cars>=2&&p.vertexControlSame>0&&(p.color==='same'||p.white==='8'));
  const count=white=>compatible.filter(p=>(p.white==='8')===white).reduce((s,p)=>s+(white?p.sameControlNear01Flat0White8:p.sameControlNear01),0);
  const same=count(false),split=count(true);
  return {same,split,backed:same+split>0};
}
function match(a,selector,group){
  const automatic=['auto','H','I','O','Q'].includes(group);
  const source=samples(a,selector);
  let row=choose(selector,automatic?source:null);
  // All draws at one selector share this registration record. If the
  // numeric optimum has no compatible passes, weigh only physically
  // eligible zones. Never change a user's explicit choice, never create
  // a synthetic layer pair, and never trade away an existing transfer.
  if(automatic&&group==='auto'&&a.interiorFeatures&&[7,40,43].includes(selector)&&
     !a.cabinMaterialStudy?.samples?.some(t=>t.selector===selector&&t.decision==='manual')){
    const lib=require('./interior-library.cjs'),recipes=db.slots[selector].recipes;
    const matched=new Set(lib.presets(selector).map(k=>lib.resolve(k).src.recipe));
    if(!matched.has(recipes.indexOf(row))){
      const eligible=a.interiorFeatures.flatMap(r=>r.zones||[]).filter(z=>z.selector===selector&&
        z.base&&z.area>0&&require('./interior-layers.cjs').channel(z,false,a.cabinNormals?.accepted>0)!=='source');
      let best=0;
      for(const alt of candidates(selector)){
        const index=recipes.indexOf(alt);
        if(!matched.has(index)||!evidence(alt).backed)continue;
        let weight=0;
        for(const z of eligible){
          const hit=lib.substrate(z.base,z.evidence,selector,index);
          if(hit)weight+=z.area*hit.score;
        }
        if(weight>best){best=weight;row=alt}
      }
    }
  }
  // Rare colours may be present in many VSTs but actually drawn in just
  // one matched car. Keep the full VST tuple; for texture/UV evidence only,
  // widen to the same shader, layout, controls and selector. Never mix ABIs.
  if(group==='auto'&&a.interiorFeatures?.some(r=>(r.zones??[r]).some(z=>
       z.manual?.mode==='stock'&&z.selector===selector))){
    const lib=require('./interior-library.cjs'),recipes=db.slots[selector].recipes;
    if(!lib.manual(selector,recipes.indexOf(row)))
      row=candidates(selector).find(r=>lib.manual(selector,recipes.indexOf(r)))??row;
  }
  const exact=evidence(row);
  const {same,split,backed}=exact.backed?exact:evidence(db.slots[selector]);
  const whiteSlot=automatic?null:['C','F'].includes(group)?8:['D','G'].includes(group)?0:null;
  const auxY=Number(automatic?backed:group==='B');
  // The split pattern's first sample is linear control data and its second
  // input a white sRGB constant. Keep a measured flat control and replace
  // only the colour-bearing input with the authored atlas.
  const baseControl=automatic?split>same:group==='J'||group==='K';
  // Source RGB already contains the artist's tint. Disable additional tint
  // on colour-bearing inputs. This is a testable conversion hypothesis.
  const tint=automatic&&backed&&group!=='O'?[0,0]:[Number(!['L','N'].includes(group)),Number(!['M','N'].includes(group))];
  return {selector,paint:row.paint,surface:row.surface,first:row.first,second:row.second,
    recipe:db.slots[selector].recipes.indexOf(row),source,usedCars:row.usedCars,same,split,
    ...(!exact.backed&&backed?{selectorEvidence:true}:{}),
    white:whiteSlot,baseControl,auxY,tint,fallback:automatic&&!backed};
}
function create(a,probe){
  const group=groupOf(probe);
  assert(a.cabinParts?.length&&a.cabinFinishes?.length,'需要已识别的内饰和原色图集。');
  const profiles=a.cabinFinishes.map(s=>match(a,s,group));
  return {version:1,group,profiles,chart:['E','F','G','I','K','P','Q'].includes(group),
    ...(['P','Q'].includes(group)?{transparentChart:true}:{}),tiers:{},shadingVerified:false};
}
function chart(a,tiles,rgba,verify=false){
  // Refuse to overwrite any shared exterior texel, even on allocation fallback.
  const cabin=new Set(a.cabinParts.map(p=>p.id)),mask=new Uint8Array(2048*2048);
  const boxes=Object.entries(tiles);
  for(const [id,t] of boxes){
    const {x,y,width:w,height:h}=t;
    assert([x,y,w,h].every(Number.isInteger)&&x>=0&&y>=0&&w>0&&h>0&&x+w<=2048&&y+h<=2048,'invalid chart');
    if(!cabin.has(id))for(let j=y;j<y+h;j++)mask.fill(1,2048*j+x,2048*j+x+w);
  }
  const done=new Set();
  for(const [id,{x,y,width:w,height:h}] of boxes){
    if(!cabin.has(id))continue;
    const key=[x,y,w,h].join('/');
    if(done.has(key))continue;
    done.add(key);
    const dx=Math.max(1,Math.min(16,Math.floor(w/8))),dy=Math.max(1,Math.min(16,Math.floor(h/2)));
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const k=2048*(y+j)+x+i;
      assert(!mask[k],'图块与车外共用，不能安全生成色卡。');
      const rgb=w<8||h<2?gray[3]:swatches[Math.floor(j/dy)%2][Math.floor(i/dx)%8];
      for(let c=0;c<4;c++){
        const byte=c===3?(a.cabinNative.transparentChart?0:255):rgb[c];
        if(verify)assert.equal(rgba[k*4+c],byte,'cabin chart mismatch');
        else rgba[k*4+c]=byte;
      }
    }
  }
  assert(done.size,'empty test chart');
}
function validate(summary,files,rgba){
  const a=summary.appearance,plan=a?.cabinNative;
  const settings=files['settings.json']&&JSON.parse(new TextDecoder().decode(files['settings.json']));
  if(!plan){
    assert(!settings?.cabinProbe&&!(['1.2.4','1.2.5','1.1.0','1.1.1'].includes(summary.tool)&&a?.cabinParts?.length),'missing cabin conversion');return;
  }
  assert(['1.2.4','1.2.5','1.1.0','1.1.1'].includes(summary.tool)&&settings,'incompatible cabin conversion');
  require('./interior-choices.cjs').validate(a,settings,rgba);
  require('./interior-plan.cjs').validate(summary);
  const expected=create(a,settings.cabinProbe);
  assert.deepEqual({...plan,tiers:{}},expected,'cabin recipe changed');
  assert.deepEqual(Object.keys(plan.tiers).sort(),['base','hi','mid']);
  for(const passes of Object.values(plan.tiers)){
    assert(Array.isArray(passes)&&passes.length&&passes.length<=4,'invalid native passes');
    assert.deepEqual(passes,[false,...modes].filter(p=>passes.includes(p)),'invalid native pass order');
  }
  if(plan.chart)chart(a,a.tiles,rgba,true);
}
function verify(layout,a,level,bindings){
  const plan=a?.cabinNative;if(!plan)return;
  const {gpu,levels}=layout,passes=plan.tiers[level];
  assert(bindings,'missing cabin bindings');
  for(const draws of levels){
    const used=new Set();
    for(const d of draws){
      const f=d.vb.fields;
      if(!bindings.has(d.index))continue;
      const s=gpu.getUint8(f[1].offset+3);
      assert(s===120||plan.profiles.some(p=>p.selector===s));
      const k=material(a,s);used.add(k);
      if(!k)continue;
      const p=profile(a,s),expected=p.auxY*0x20000000;
      for(const j of [14,15]){
        assert(f[j]?.width===4&&f[j].format===40,'native UV format mismatch');
        for(let i=0;i<d.vb.n;i++)assert.equal(gpu.getUint32(f[j].offset+4*i,true),expected,'native cabin auxiliary coordinate mismatch');
      }
    }
    assert.deepEqual(passes,[false,...modes].filter(k=>used.has(k)),'unused cabin pass');
  }
}
module.exports={create,chart,validate,mode,material,profile,planPasses,verify,white,control,candidates,choose,groupOf};
