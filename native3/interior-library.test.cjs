'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const crypto=require('node:crypto'),vm=require('node:vm');
const library=require('./interior-library.cjs');
const db=require('./interior-library.json');
const catalogue=require('./cabin-recipes.json');
const {flat,flatSquare,cleanPatch}=require('../tools/derive-interior-library.cjs');
const query={selector:40,recipe:0,rgb:[65,65,65],metallic:.001,roughness:.44,detail:'fine',confidence:.85};

test('Stock interior census covers each declared row and all referenced catalogue entries',()=>{
  assert.equal(db.game,catalogue.game);
  assert.deepEqual(['cars','pairedCars','scanned','rows','records','selectors','drawn'].map(k=>library.stats[k]),
    [147,98,25088,5664,612,72,3918]);
  assert.equal(new Set(db.owners).size,db.stats.cars);
  assert.equal(new Set(db.records).size,db.stats.records);
  assert.equal(db.rows.length,db.stats.rows);
  const seen=new Set(),records=new Set();
  for(const [owner,selector,record,bits] of db.rows){
    assert(db.owners[owner]&&selector>=0&&selector<256&&bits>=0&&bits<8);
    assert(!seen.has(256*owner+selector));
    seen.add(256*owner+selector);
    records.add(record);
  }
  assert.equal(records.size,db.records.length);
  assert.equal(db.rows.filter(row=>row[3]).length,db.stats.drawn);
  for(const text of db.records){
    const rec=Buffer.from(text,'hex'),key=i=>rec.readUInt32LE(i).toString(16).padStart(8,'0');
    assert.equal(rec.length,54);assert.equal(rec[52],1);
    const [paint,first,second]=db.surfaces[key(12)];
    for(const id of [key(0),key(24),paint])if(id!=='00000000'){
      assert.match(db.paints[id],/^#[a-f0-9]{6}$/);
      assert(Number.isInteger(db.field12[id]));
    }
    for(const id of [key(28),key(32),first,second])if(id!=='00000000'){
      assert.equal(db.layers[id].length,4);
      assert(db.layers[id].every(Number.isFinite));
    }
  }
  for(const k of ['surfaces','paints','layers','patches'])assert.equal(Object.keys(db[k]).length,db.stats[k]);
  assert.equal(db.stats.sharedRows,3*db.stats.pairedCars);
  assert.equal(db.stats.sharedDrawn,db.aux.filter(row=>row[3]).length);
  for(const s of [7,9,11]){
    const references=library.evidence(s);
    assert.equal(references.length,db.stats.pairedCars);
    assert.equal(new Set(references.map(r=>r.source)).size,references.length);
    assert(references.every(r=>r.interior===0&&catalogue.slots[s].recipes.some(q=>q.record===r.record)));
  }
  assert(library.evidence(54).some(row=>row.families.includes('469ebe36')));
});

test('Every preset has an observed selector, scale, UV patch and matched native passes',()=>{
  assert.equal(db.stats.presets,db.sets.length);
  assert.equal(db.stats.fullBase,db.sets.filter(s=>!s.useLow).length);
  assert.equal(db.stats.rules,db.rules.length);
  const seen=new Set();
  for(const s of db.sets){
    assert(!seen.has(s.key));seen.add(s.key);
    assert(library.presets(s.selector).includes(s.key));
    const {rec,src,rules,patch,useLow}=library.resolve(s.key);
    assert.equal(rec.record,catalogue.slots[s.selector].recipes[s.recipe].record);
    assert.equal(rec.interior,[7,9,11].includes(s.selector)?0:1);
    if(!rec.interior){
      for(const {rule} of [...rules.hi,...rules.mid]){
        assert.equal(rule.slots[0][0],'791610a0630895eb');
        assert.deepEqual(rule.slots[8],rule.slots[0]);
        const f=new Float32Array(new Uint32Array(rule.uniforms).buffer);
        assert.deepEqual([31,32,45,52].map(i=>f[i]),[8,5,0,0]);
      }
    }
    assert(library.evidence(s.selector).some(r=>r.source===src.id&&r.record===rec.record&&r.families.includes(db.families[0])));
    assert(db.stats.unpaired.every(([owner])=>owner!==src.id));
    assert(src.uv4Density>0&&src.uv4Density<=1&&s.area>0&&s.coverage>=.95);
    assert(src.uv[3].every(pair=>pair.every(v=>Number.isInteger(v*8192)&&v>=-4&&v<4)));
    const {size:[w,h],left,top,side}=patch;
    assert(left>=0&&top>=0&&side>=48&&left+side<=w&&top+side<=h);
    assert([left,top,side].every(x=>x%4===0));
    assert.deepEqual([rules.hi.length,rules.mid.length,rules.base.length],[1,2,1]);
    for(const [i,{rule,ctrl}] of [...rules.hi,...rules.mid,...rules.base].entries()){
      assert.equal(rule.effect,i<2?0x4aa38282:0x476ac73a);
      assert.equal(rule.abi,'d85ed935e93800c8');
      assert.deepEqual(rule.render,[0,0,0xff01]);
      assert.equal(rule.slots.length,23);
      assert.equal(rule.uniforms.length,88);
      assert.deepEqual(rule.slots[13],rule.slots[21]);
      if(i<3||useLow)assert.deepEqual(rule.slots,rules.hi[0].rule.slots);
      assert.equal(ctrl.length,5);
      assert.equal(ctrl[0],s.selector*0x1000000);
      assert.equal(ctrl[1],0x3f808000);
      assert.equal(ctrl[2],i<2?null:0xffffffff);
    }
    if(useLow)assert.deepEqual(rules.base[0],rules.mid[1]);
  }
  assert.throws(()=>library.resolve('__proto__'));
  assert.throws(()=>library.resolve(''));
});

test('Opaque shared surfaces keep the vehicle recipe, preserve authored maps and reject mirror-like inputs',()=>{
  const sample={...query,selector:9,recipe:1,metallic:.74,roughness:.27,detail:'plain'};
  const carbon={...sample,selector:7,recipe:0,metallic:.46,roughness:.25};
  for(const q of [sample,{...sample,recipe:0},carbon]){
    const hit=library.match(q);
    assert.equal(hit.recipe,q.recipe);assert.equal(hit.selector,q.selector);
    assert.equal(library.resolve(hit.key).rec.interior,0);
    for(const changes of [{roughness:.03},{normalRMS:.01},{textureSD:3},{contrast:4},
      {rgb:[32,36,43]},{rgb:[220,220,220]},{metallicKnown:false},{roughnessKnown:false},
      {roughnessSD:.11},{metallicSD:.11},{detail:'small-grain'}]){
      assert.equal(library.match({...q,...changes}),null,JSON.stringify(changes));
    }
  }
  assert.equal(library.match({...carbon,recipe:1}),null);
  assert.equal(library.match({...sample,metallic:.05}),null);
  assert.equal(library.match({...carbon,metallic:.82}),null);
  const guide=library.guidance(54);
  assert.equal(guide.finish,'fabric');
  assert.equal(guide.presets,0);
  assert.equal(guide.surface,'cfdf6412');
  assert.equal(guide.related['469ebe36'].usedCars,30);
  assert.equal(guide.colours.length,2);assert.equal(guide.layers.length,2);
  assert.equal(library.guidance(120),null);
  assert.equal(library.guidance(7,-1),null);
  assert.equal(library.match({...sample,selector:54,detail:'suede'}),null);
});

test('The lamp selector needs both an exact 54-byte palette match and explicit ownership approval',()=>{
  const q={...query,selector:11,detail:'plain',recipe:1,roughness:.65};
  assert.equal(library.match(q),null);
  assert.equal(library.match({...q,lampCompatible:1}),null);
  const rows=catalogue.slots[11].recipes;
  assert.equal(library.stats.lampCompatible,4);
  for(const [recipe,r] of rows.entries()){
    const guide=library.guidance(11,recipe),hit=library.match({...q,recipe,lampCompatible:true});
    assert.equal(guide.lampCompatible,recipe===1);
    if(recipe!==1){assert.equal(hit,null);continue}
    assert.equal(hit.record,r.record);
    const data=Buffer.from(r.record,'hex');
    assert.equal(data.length,54);
    const words=Array.from({length:12},(_,i)=>data.readUInt32LE(4*i));
    assert.deepEqual(words,[0x42725904,0xbbe2b9fd,0xe4df46d5,0x10cac127,0x3c003c00,0x3c003c00,
      0x44d6c4d9,0x1086d3d7,0x1086d3d7,0x8f727655,0x8f727655,0]);
    assert(data.subarray(48).every(b=>b===0));
  }
});

test('Neutral leather reproduces all four measured passes from the 1.2.4 in-game trial',()=>{
  const hit=library.match(query);
  assert.equal(hit.key,db.calibration);
  const {rec,rules,src,patch,useLow}=library.resolve(hit.key);
  assert.equal(useLow,false);
  // SHA-256 of the independent trial's exact record, slots, constants and
  // vertex controls. Source identifiers and draw provenance are excluded.
  const profile=[rec,...['hi','mid','base'].flatMap(k=>rules[k].map(({rule,ctrl})=>[rule,ctrl]))];
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(profile)).digest('hex'),
    '19e2194d0575f519f8060b479eb6597205502cc539d49afa68bad9ff42e6280d');
  assert(Math.abs(src.uv4Density-.13129382538501208)<1e-9);
  assert.deepEqual(patch,{size:[1024,1024],left:912,top:0,side:112});
  for(const detail of ['fine','perforated','small-grain','plain']){
    for(const rgb of [[0,0,0],[12,12,12],[89,88,88],[120,120,120]]){
      const q={...query,detail,rgb,roughness:.669,cyclesPerM:9,metallic:1,metallicKnown:false};
      assert.equal(library.match(q).key,hit.key);
      assert.equal(library.match({...q,recipe:undefined}).key,hit.key);
      assert.deepEqual(library.match({...q,model:'sample-one',material:'sample-two',id:4201}),library.match(q));
    }
  }
});

test('Conflicting paint, authored details, low confidence and unresolved layers keep the atlas',()=>{
  for(const selector of [7,9,54,57,120,-1,'40',undefined]){
    assert.equal(library.match({...query,selector}),null);
  }
  for(const row of [{rgb:[60,8,2]},{rgb:[180,180,180]},{rgb:[0,2,9]}, {rgb:[255,255,255]},
    {rgb:undefined},{rgb:[0,0]},{rgb:[0,NaN,0]},{rgb:[0,0,-2]}, {recipe:999},{recipe:-1},{recipe:'0'},
    {recipe:2},{recipe:13},{detail:'suede'},{detail:'unknown'},{detail:'graphic'},{confidence:.24},
    {keepGraphic:true},{missing:['normal']},{samples:0},{metallic:.87},{roughness:1},{contrast:63},
    {roughness:NaN},{metallic:Infinity},{confidence:NaN}]){
    assert.equal(library.match({...query,...row}),null,JSON.stringify(row));
  }
  assert.equal(library.match(null),null);
  const plastic=library.match({...query,selector:43,detail:'plain'});
  assert.equal(plastic.kind,'plastic');assert.equal(plastic.recipe,0);
  assert.equal(library.match({...query,recipe:1}).recipe,1);
  assert.equal(library.match({...query,recipe:20,roughness:.94}).recipe,20);
  assert(library.match({...query,roughness:.45}).score>library.match({...query,roughness:.75}).score);
  assert(library.match({...query,metallic:.05}).score>library.match({...query,metallic:.3}).score);
});

test('BC5 reader excludes damaged channels and interpolant endpoints outside the neutral range',()=>{
  const block=Buffer.alloc(8);
  block[0]=block[1]=128;
  assert(flat(block,0));
  block[7]=0xe0;
  assert(!flat(block,0)); // BC4 index 7 selects 255 when endpoints are equal.
  block.fill(0);
  block[0]=130;block[1]=123;
  // In 8-entry mode index 3 selects (5*130+2*123)/7 = 128.
  block.writeUIntLE(0x6db6db,2,3);block.writeUIntLE(0x6db6db,5,3);
  assert(flat(block,0));
  block[6]=0;
  assert(!flat(block,0));
  const pixels=Buffer.alloc(64*64);
  for(let y=4;y<16;y++)for(let x=3;x<15;x++){
    const p=16*(16*y+x);
    pixels[p]=pixels[p+8]=128;
  }
  assert.deepEqual(flatSquare(pixels,64),{size:[64,64],left:12,top:16,side:48});
  pixels[16*(16*10+9)+8]=151;
  assert.equal(flatSquare(pixels,64),null);
  assert.equal(cleanPatch({fmt:28,w:1024,h:1024}),null);
  assert.throws(()=>flatSquare(pixels,60));
});

test('Browser-only runtime resolves the exact same presets without a file loader',()=>{
  const source=require('./browser.cjs').bundle('./interior-library.cjs'),context={VW:{},TextEncoder,TextDecoder};
  vm.runInNewContext(source,context);
  for(const q of [query,{...query,selector:43},{...query,detail:'graphic'}]){
    const actual=context.VW.native3engine.match(q);
    assert.deepEqual(JSON.parse(JSON.stringify(actual)),library.match(q));
  }
});
