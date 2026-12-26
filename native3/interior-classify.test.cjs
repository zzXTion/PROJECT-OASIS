'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {classify}=require('./interior-classify.cjs');
const regions=require('./interior-regions.cjs');
const image=(fn,w=96,h=96)=>{
  const rgba=new Uint8ClampedArray(4*w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const k=4*(y*w+x);
    rgba[k+3]=255;rgba.set(fn(x,y),k);
  }
  return {width:w,height:h,rgba};
};
const grey=x=>[x,x,x];
const map=(imageIndex,uv=[0,0,1,0,1,1,0,1])=>({imageIndex,magFilter:9728,uv:Float64Array.from(uv)});
const quad=(x=.096,y=.096)=>({
  positions:new Float64Array([0,0,0,x,0,0,x,y,0,0,y,0]),
  indices:Uint16Array.from([0,1,2,2,3,0]),metalness:0,roughness:.32
});
const cos=x=>Math.cos(2*Math.PI*x);
const twill=(x,y)=>cos((x-y)/8)+.38*cos((x+3*y)/8)+.36*cos((3*x+y)/8);
const read=(f,extra={},mesh=quad())=>classify({...mesh,textures:{base:map(0)},...extra},
  new Map([[0,image((x,y)=>grey(f(x,y)))]]));
const signal=(x,y)=>65+10*twill(x,y);
const label=(result,kind)=>{
  assert.equal(result.kind,kind,result.reason);
  assert.equal(result.keepGraphic,result.protected);
  assert.deepEqual(result,JSON.parse(JSON.stringify(result)));
  assert(result.confidence>=0&&result.confidence<=1);
};
test('region-specific weave survives a metallic atlas with no authored material name',()=>{
  const p={...quad(),textures:{base:map(0),mr:map(1),normal:map(2)},metalness:1,roughness:1};
  const images=new Map([[0,image((x,y)=>grey(signal(x,y)))],
    [1,image((x,y)=>[255,65+12*twill(x,y),125+98*twill(x,y)])],
    [2,image((x,y)=>[128+12*twill(x,y),128+8*twill(x,y),253])]]);
  const before=structuredClone({p,images}),f=classify(p,images);
  assert.deepEqual({p,images},before);
  label(f,'carbon');assert.equal(f.selector,7);
  assert(f.metallicSD>.18&&f.evidence.weave.registration&&f.evidence.weave.twill);
  for(const s of Object.values(f.evidence.spectrum)){
    assert(s.support>=.5&&s.windows>1);
    assert(Math.abs(s.pitchMm-Math.sqrt(32))<.1);
    assert(Math.abs(s.angle-135)<1);
  }
  const rot=classify({...p,indices:[2,1,0,0,3,2]},images);
  assert.deepEqual(rot,f);
});
test('world pitch uses the surface metric even on a stretched non-square UV chart',()=>{
  const f=read(signal,{metalness:1,roughness:.06},quad(.192,.096));
  label(f,'carbon');
  assert.equal(f.evidence.risk,'glossy-weave');
  assert(Math.abs(f.evidence.spectrum.base.pitchMm-8/Math.hypot(.5,1))<.01);
  label(read(signal,{},quad(2,2)),'unknown');
});
test('isolated strokes, stripes, dotted relief, close neighbours and random grain do not simulate twill',()=>{
  for(const fn of [
    x=>80+14*cos(x/8),(x,y)=>80+14*cos((x+y)/8),(x,y)=>80+14*cos((x+y)/6.5),
    (x,y)=>x%8===0&&y%8===0?1:88,(x,y)=>x===y?240:35,
    (x,y)=>65+(Math.sin(x*75+y*53)*3891%11)
  ])assert.notEqual(read(fn,{metalness:1,roughness:.09}).kind,'carbon');
  const p={...quad(),textures:{base:map(0,[.45,0,.55,0,.55,1,.45,1])},metalness:1};
  const imgs=new Map([[0,image((x,y)=>grey(x>39&&x<57?42+3*cos(y/8):signal(x,y)))]]);
  const r=classify(p,imgs);
  const blank=classify(p,new Map([[0,image((x,y)=>grey(42+3*cos(y/8)))]]));
  assert.deepEqual(r.evidence.spectrum,blank.evidence.spectrum);
  assert.equal(r.evidence.spectrum.base.angle,90);
  assert.notEqual(r.kind,'carbon');
});
test('region face indices confine all samples on a shared opaque and transparent sheet',()=>{
  const pos=Array.from(quad().positions);
  const p={...quad(),positions:pos.concat(pos),indices:[0,1,2,2,3,0,4,5,6,6,7,4],
    textures:{base:map(0,[0,0,.5,0,.5,1,0,1,.5,0,1,0,1,1,.5,1])},
    materialIndex:0,alphaMode:'BLEND',metalness:1};
  const model={document:{materials:[{alphaMode:'BLEND'}]}};
  const images=new Map([[0,image((x,y)=>x<96?grey(signal(x,y)):[255,32,11,63],192,96)]]);
  const before=structuredClone({p,images,model});
  const {groups}=regions.partition(p,images,model);
  assert.equal(groups.length,2);
  const [a,b]=groups.map(g=>classify(regions.view(p,g),images,model));
  label(a,'carbon');assert.equal(a.alpha,'opaque');assert.deepEqual(a.rgb,[65,65,65]);
  label(b,'graphic');assert.equal(b.alpha,'blend');assert.deepEqual(b.rgb,[255,32,11]);
  assert.deepEqual({p,images,model},before);
});
test('declared BLEND and MASK are evaluated from actual coverage including a single cutout texel',()=>{
  for(const alphaMode of ['BLEND','MASK']){
    const p={...quad(),material:'plastic',alphaMode,textures:{base:map(0)}};
    const imgs=new Map([[0,image(()=>grey(99))]]);
    const a=classify(p,imgs);
    label(a,'plastic');assert.equal(a.alpha,'opaque');
    const hole=structuredClone(imgs);hole.get(0).rgba[3]=0;
    const b=classify(p,hole);
    label(b,'graphic');assert.equal(b.alpha,alphaMode.toLowerCase());
    const translucent=classify({...p,alpha:.7},imgs);
    assert.equal(translucent.kind,alphaMode==='MASK'?'plastic':'graphic');
  }
});
test('smooth neutral swatches and MR metallic defaults cannot force a mirror finish',()=>{
  for(const v of [0,45,127,240]){
    const a=read(()=>v,{metalness:1,roughness:.08});
    label(a,'unknown');assert.equal(a.evidence.risk,'unverified-metal');assert.equal(a.selector,null);
    const b=read(()=>v);
    label(b,'unknown');
  }
  const p={...quad(),materialIndex:0,textures:{mr:map(0),normal:map(1)},metalness:1};
  const m={document:{materials:[{pbrMetallicRoughness:{metallicRoughnessTexture:{index:0}}}],
    images:[{name:'Metallic_Roughness'}]}};
  const maps=new Map([[0,image(()=>[255,224,255])],[1,image((x,y)=>[121+x%11,132-y%9,255])]]);
  label(classify(p,maps,m),'unknown');
  label(classify({...p,material:'brushed aluminium'},maps,m),'metal');
  label(classify({...p,material:'leather'},maps,m),'unknown');
});
test('metallic evidence survives artwork, contrast, transparent and protected-region exits',()=>{
  const p={...quad(),metalness:1,materialIndex:0,textures:{base:map(0),mr:map(1)}};
  const images=new Map([[0,image(x=>grey(x<48?12:225))],
    [1,image(x=>[0,110,x<72?255:219])]]);
  const model={document:{materials:[{pbrMetallicRoughness:{metallicRoughnessTexture:{index:1}}}]}};
  for(const extra of [{},{name:'button icon'},{alphaMode:'BLEND',alpha:.4},
    {interiorRegion:{alpha:'opaque',protected:true,reason:'contrast'}}]){
    const f=classify({...p,...extra},images,model);
    label(f,'graphic');assert.equal(f.evidence.risk,'unverified-metal');
    assert(f.metallicKnown&&f.metallic>.85&&f.evidence.mrWhiteFraction>.2);
    const g=classify({...p,...extra,material:'brushed steel'},images,model);
    assert.equal(g.evidence.risk,null);assert.equal(g.metallic,f.metallic);
  }
  model.document.materials[0].pbrMetallicRoughness.metallicFactor=1;
  assert.equal(classify(p,images,model).evidence.risk,null);
});
test('thin decals inherit an ambiguous white MR background without borrowing its average',()=>{
  const p={...quad(),name:'legend',metalness:1,
    textures:{mr:map(0,[0,0,.07,0,.07,1,0,1])}};
  const sheet=bg=>new Map([[0,image(x=>[0,100,x===0?255:x<7?199:bg])]]);
  const plain=classify(p,sheet(0)),shared=classify(p,sheet(255));
  for(const f of [plain,shared]){
    label(f,'graphic');assert(f.evidence.mrWhiteFraction<.2);
  }
  assert.equal(plain.metallic,shared.metallic);
  assert.equal(plain.evidence.risk,null);
  assert.equal(shared.evidence.risk,'unverified-metal');
});
test('explicit material, relief and PBR must be compatible with the candidate finish',()=>{
  const q=quad();
  for(const [material,roughness,metalness,kind] of [
    ['small-grain leather',.35,.02,'leather'],['leather',.02,1,'unknown'],
    ['silicone rubber',.6,.01,'rubber'],['rubber',.04,.8,'unknown'],
    ['Nylon fabric',.76,.02,'fabric'],['alcantara',.9,0,'suede'],
    ['suede',.14,0,'unknown'],['polymer plastic',.39,0,'plastic'],
    ['titanium',.48,.96,'metal'],['chrome',.55,.1,'unknown'],
    ['carbon',.25,.21,'unknown'],['speaker grille',.6,0,'unknown']
  ])label(classify({...q,material,roughness,metalness}),kind);
  const rough=read(signal,{roughness:.81});
  label(rough,'fabric');
  label(read(signal,{material:'woven cloth',roughness:.8}),'fabric');
});
test('directional wood grain and lacquer retain the original colour chart',()=>{
  const panel={...quad(),material:'Walnut veneer',textures:{base:map(0)}};
  const grain=image((x,y)=>[136,92,60].map(v=>v+10*Math.sin(.6*x+.4*cos(y/64))+2*cos(x/4)));
  const wood=classify(panel,new Map([[0,grain]]));
  label(wood,'wood');assert(wood.keepGraphic);assert.equal(wood.selector,43);
  label(classify(panel,new Map([[0,image(()=>[136,92,60])]])),'unknown');
  const black={...quad(),color:'#1a1b1b',roughness:.13};
  for(const material of ['钢琴漆','piano_black','display bezel']){
    const f=classify({...black,material});
    label(f,'lacquer');assert(f.keepGraphic);assert.equal(f.selector,43);
  }
  label(classify(black),'unknown');
  label(classify({...black,cabinPbr:{clearcoatFactor:.84}}),'lacquer');
  label(classify({...black,material:'piano_black',roughness:.9}),'unknown');
  label(classify({...black,material:'screen frame',roughness:.65}),'graphic');
  label(classify({...black,material:'screen frame',cabinPbr:{emissiveFactor:[1,1,1]}}),'display');
});
test('a textile strip needs matching size and response, and never selects the buckle',()=>{
  const belt={...quad(.55,.048),material:'seat_belt',roughness:.7};
  label(classify(belt),'fabric');
  label(classify({...belt,material:''}),'unknown');
  label(classify({...belt,roughness:.11}),'unknown');
  label(classify({...belt,...quad(.05,.045),roughness:.7}),'unknown');
  const bezel={...quad(),name:'screen frame',material:'plastic chrome',materialIndex:0};
  const model={document:{materials:[{pbrMetallicRoughness:{metallicFactor:1,roughnessFactor:.05}}]}};
  const f=classify(bezel,new Map(),model);
  label(f,'metal');assert.equal(f.evidence.risk,null);assert.equal(f.selector,9);
  label(classify({...bezel,name:'',material:''},new Map(),model),'unknown');
  const metal={...bezel,material:'chrome',metalness:1,metalnessSpecified:false,color:'#d9d9da'};
  delete model.document.materials[0].pbrMetallicRoughness.metallicFactor;
  label(classify(metal,new Map(),model),'metal');
  label(classify({...metal,material:'',name:''},new Map(),model),'unknown');
});
test('the physical finish beats conflicting parent-node and borrowed texture names',()=>{
  label(classify({...quad(),name:'seatBelt',material:'aluminium',metalness:.89}),'metal');
  label(classify({...quad(),name:'seatBelt',material:'plastic',roughness:.72}),'plastic');
  const p={...quad(),material:'microfibre',roughness:.9,textures:{base:map(0),normal:map(1)}};
  const m={document:{images:[{name:'carbon_fill'},{name:'suede_normal'}]}};
  const f=classify(p,new Map([[0,image(()=>grey(41))],
    [1,image((x,y)=>[120+(x*37+y*11)%16,121+(y*37+x*13)%17,255])]]),m);
  label(f,'suede');assert.equal(f.selector,54);
});
test('normal-only bundles distinguish crossing fibres, random grain and a flat placeholder',()=>{
  const p={...quad(),material:'carbon fibre',color:'#454547',textures:{normal:map(0)}};
  const bundles=image((x,y)=>x<48?[128+22*cos(x/6),128,253]:[128,128+22*cos(y/6),253]);
  const woven=classify(p,new Map([[0,bundles]]));
  label(woven,'carbon');assert(woven.evidence.weave.bundles);
  const disabled=classify({...p,textures:{normal:{...map(0),scale:0}}},new Map([[0,bundles]]));
  label(disabled,'unknown');assert.deepEqual(disabled.evidence.spectrum,{});
  let state=5;
  function noise(){state=(1664525*state+1013904223)>>>0;return (state>>>24)/255-.5}
  const images=new Map([[0,image(()=>[128+30*noise(),128+30*noise(),253])],
    [1,image(()=>grey(60+10*noise()))]]);
  const plain={...quad(),textures:{normal:map(0),base:map(1)}};
  const grain=classify(plain,images);
  label(grain,'leather');assert.equal(grain.reason,'isotropic-grain');
  label(classify({...plain,roughness:.91,cabinPbr:{sheenColorFactor:[.2,.2,.2]}},images),'suede');
});
test('artwork, displays, unlit and transmitted surfaces remain protected',()=>{
  for(const [params,kind] of [[{material:'screen'},'display'],[{cabinFinish:'display'},'display'],
    [{material:'stitch'},'graphic'],[{name:'badge'},'graphic'],[{cabinPbr:{unlit:true}},'graphic'],
    [{cabinPbr:{emissiveFactor:[.7,1,1]}},'graphic'],[{cabinPbr:{transmissionFactor:.1}},'unknown'],
    [{interiorRegion:{alpha:'opaque',protected:true,reason:'capacity'}},'unknown']]){
    const f=read(signal,params);
    label(f,kind);assert(f.protected);
  }
  label(read(x=>x<48?10:190),'graphic');
});
test('a periodic textile can keep its bright printed legend on the source atlas',()=>{
  const p={...quad(),textures:{base:map(0),normal:map(1)},roughness:.71};
  const images=new Map([[0,image((x,y)=>grey(x>89&&y>89?200:72+9*cos(x/8)))],
    [1,image((x,y)=>[128+34*cos(x/8),128+23*cos(y/7),248])]]);
  const f=classify(p,images);
  label(f,'fabric');assert.equal(f.selector,54);
  assert.equal(f.reason,'woven-with-artwork');assert(f.keepGraphic&&f.protected);
  assert(f.evidence.weave.cross&&f.evidence.weave.periodic>=2);
  const flat=classify({...p,textures:{base:map(0)}},images);
  label(flat,'graphic');
});
test('empty geometry, unavailable channels and mixed substrates have bounded JSON fallbacks',()=>{
  for(const p of [{},{...quad(),indices:[0,0,0]},{...quad(),textures:{mr:map(3)}},
    {...quad(),roughness:NaN},{...quad(),indices:[0,4,5]}]){
    const f=classify(p);
    label(f,'unknown');assert(f.protected);
  }
  const mixed=classify({...quad(),metalness:1,textures:{mr:map(1)}},
    new Map([[1,image(x=>[255,100,x<48?0:255])]]));
  label(mixed,'unknown');assert.equal(mixed.reason,'mixed-surface-map');
});
