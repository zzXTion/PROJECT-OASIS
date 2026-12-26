'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const V=require('../native3/workshop.cjs'),A=require('../native3/assemble.cjs');
const {oasisReplace}=require('../native3/oasis-replace.cjs');
const {types}=require('../native3/effects.cjs'),lamps=require('../native3/lamps.cjs');
const rules=require('../native3/effects-common.cjs').applyCommon(require('../native3/effects.json'));
const baseSpec={id:'lens_test',front:'+Z',appearance:'source',lampCovers:{mode:'assist'}};
const front={color:'#ffffff',opacity:.14},rear={color:'#ff0000',opacity:.45};
const source={front,rear};
const tintEngine=require('../native3/lens-shader.cjs');

test('front and rear lens groups follow the four GLB headings and exclude windows',()=>{
  const bounds=[-3,-1,-3,3,1,3],p={name:'light',material:'lens',role:'车灯',
    alphaMode:'BLEND',alpha:.55,bounds:[2.1,-.3,-2.4,2.4,.3,-2.1]};
  for(const [axis,end] of [['+X','front'],['-X','rear'],['+Z','rear'],['-Z','front']]){
    assert.equal(V.model.lensSide(p,bounds,axis),end);
    assert.equal(V.model.lensSide({...p,role:'玻璃'},bounds,axis),undefined);
    assert.equal(V.model.lensSide({...p,alphaMode:'OPAQUE'},bounds,axis),undefined);
    assert.equal(V.model.lensSide({...p,material:'emission mask',lampEmitter:true},bounds,axis),undefined);
  }
});

test('legacy clear trim keeps its atlas offset and inconsistent tint tables fail validation',()=>{
  const old={id:'old',link:'chassis',alpha:.14};
  assert.equal(tintEngine.atlasStart({sourceLenses:[old]}),5);
  const entry={...old,side:'rear',shader:5,color:'#ff0044'};
  const changed=row=>tintEngine.shades({sourceLenses:[entry,{...entry,id:'new',...row}]});
  for(const row of [{shader:4},{shader:7},{alpha:0},{alpha:1},{alpha:NaN},{color:'#ff0045'},{side:'left'}])
    assert.throws(()=>changed(row));
  const copies=Array.from({length:48},(_,i)=>({...entry,id:String(i),alpha:(i+1)/100,shader:5+i}));
  assert.equal(tintEngine.atlasStart({sourceLenses:copies}),53);
  assert.deepEqual(changed({}),[{color:entry.color,opacity:entry.alpha}]);
});

// The pair of projector covers and the rear surrounds are separate from
// the DRLs and tail emitters, which retain their original materials.
function fixture(){
  const {read,write}=V.model._io,{doc,binary}=read(V.demo.create('addon'));
  for(const [name,match,rgba] of [['clear lens',/透镜/,[1,1,1,.14]],['red lens',/尾灯框/,[1,0,0,.45]]]){
    const material=doc.materials.push({name,alphaMode:'BLEND',pbrMetallicRoughness:{baseColorFactor:rgba}})-1;
    for(const n of doc.nodes)if(match.test(n.name))doc.meshes[n.mesh].primitives[0].material=material;
  }
  return {bytes:write(doc,[binary])};
}

function checkCovers(covers,expected){
  assert.deepEqual(covers.map(c=>c.link).sort(),['headlightcase_lf','headlightcase_rf','taillightcase_l','taillightcase_r']);
  assert.equal(new Set(covers.map(c=>c.id)).size,4);
  const slots=new Map();
  for(const {link,color,alpha,shader,glazing} of covers){
    const tone=link.startsWith('head')?expected.front:expected.rear;
    assert.deepEqual({color,opacity:alpha},tone);
    const key=color+' '+alpha+' '+(glazing??'standard');
    assert(Number.isInteger(shader)&&shader>=5);
    if(slots.has(key))assert.equal(slots.get(key),shader);
    slots.set(key,shader);
  }
  assert.deepEqual([...slots.values()].sort((a,b)=>a-b),Array.from(slots,(_,i)=>5+i));
}

// Read the CPU material directly. A correct report alone is insufficient
// when a replacement rewrites the shader group and rekeys the atlas.
function checkTier(bytes,t,level){
  const layout=V.native.fragment.layout(Uint8Array.from(bytes).buffer);
  const {levels,gpu,buffer}=layout,cpu=new DataView(buffer,16,gpu.byteOffset-16);
  const u=p=>cpu.getUint32(p,true),ref=p=>u(p)-0x50000000;
  const table=ref(ref(ref(24)+16)+16);
  const covers=t.lamps.sourceLenses,byLink=new Map(covers.map(c=>[c.link,c]));
  function checkShader(slot,name,tone){
    const shader=ref(table+slot*8),data=ref(shader+8),keys=ref(shader+32);
    assert.equal(u(shader),types[name]);
    const profile=tone?.glazing;
    const rule=profile===undefined?rules[name]:require('../native3/lamp-glazing.cjs').rule(profile);
    const uniforms=rule.uniforms.slice();
    if(tone){
      assert.equal(cpu.getUint16(shader+56,true),256);
      assert.equal(u(shader+60),0xff02);
      const i=rules.trim.keys.indexOf(0xf08653a5);
      assert.equal(u(keys+4*i),0xf08653a5);
      assert.equal(u(keys+4*i+4),0x01003003);
      const rgba=Float32Array.from([...V.model._materials.linearColor(tone.color),tone.alpha]);
      uniforms.splice(12,4,...new Uint32Array(rgba.buffer));
    }
    assert.deepEqual(uniforms.map((_,i)=>u(data+8+4*i)),uniforms,name+' slot '+slot);
  }
  checkShader(2,'lamp');
  checkShader(3,'trim');
  checkShader(4,'glass');
  for(const cover of covers)checkShader(cover.shader,'trim',cover);
  assert.deepEqual(lamps.verify(layout,t.bones,t.lamps),t.layers[level].lights);
  assert.equal(levels.length,level==='mid'?2:1);
  for(const draws of levels){
    const missing=new Set(byLink.keys());
    assert(draws.some(d=>d.effect===types.glass));
    assert(draws.some(d=>d.shader>=7),'expected atlas after the two cover shaders');
    for(const {vb,shader,effect} of draws){
      if(effect===types.glass)assert.equal(shader,4);
      if(effect===types.lamp)assert.equal(shader,2);
      if(effect!==types.trim)continue;
      const bone=t.bones[gpu.getUint16(vb.fields[8].offset,true)];
      if(bone.lampLens){assert.equal(shader,3);continue;}
      assert.equal(shader,byLink.get(bone.name)?.shader);
      missing.delete(bone.name);
    }
    assert.equal(missing.size,0);
  }
  // Corrupt only a private tint, retaining the original draw and shader ID.
  const data=ref(ref(table+8*covers[0].shader)+8);
  cpu.setFloat32(data+56+12,.93,true);
  assert.throws(()=>lamps.verify(layout,t.bones,t.lamps));
  return Buffer.from(buffer,gpu.byteOffset,gpu.byteLength);
}

for(const mode of ['off','auto']){
const spec={...baseSpec,lampMatch:{layers:mode}};
test('optical covers share a slot only when colour, opacity and material match, layers '+mode,{skip:!V.demo?.create},()=>{
  const input=fixture();
  for(const tone of [rear,{...rear,opacity:.31},{...rear,color:'#ff8800'}]){
    const model=A.vehicle(input,{...spec,lensTint:{front:tone}});
    if(mode==='off')assert.ok(model.lamps.sourceLenses.every(c=>c.glazing===undefined));
    else assert.ok(model.lamps.sourceLenses.some(c=>c.glazing!==undefined));
    checkCovers(model.lamps.sourceLenses,{front:tone,rear});
  }
});

test('GLB covers and rear override survive all standalone and replacement tiers without changing lights or windows, layers '+mode,
  {skip:!V.demo?.create},async()=>{
    const input=fixture(),lensTint={rear:{color:'#d42a12',opacity:.63}};
    const original=await A.build(input,spec),built=await A.build(input,{...spec,lensTint});
    const base=original.summary,t=built.summary;
    checkCovers(base.lamps.sourceLenses,source);
    checkCovers(t.lamps.sourceLenses,{front,...lensTint});
    assert.deepEqual(JSON.parse(Buffer.from(built.files['settings.json'])).lensTint,lensTint);
    assert.deepEqual(t.glassBones,base.glassBones);
    assert(t.glassBones.length>0&&t.lamps.points.headlight_l.length>0&&t.lamps.points.taillight_r.length>0);
    assert(Object.keys(t.lamps.lenses).length>0,'fixture needs at least one synthetic cover');
    for(const key of ['points','sources','parents','surfaces','strips','lenses','controlMode','style'])
      assert.deepEqual(t.lamps[key],base.lamps[key],key);
    for(const {id,link} of t.lamps.sourceLenses){
      assert.equal(base.lamps.sourceLenses.find(c=>c.id===id)?.link,link);
      assert(!Object.hasOwn(t.appearance.tiles,id)&&!t.appearance.paint.ids.includes(id));
    }
    const target='shifter',z=await oasisReplace({...built,target});
    const replacement=globalThis.fflate.unzipSync(z.bytes);
    for(const [level,suffix] of [['base',''],['mid','_mid'],['hi','_hi']]){
      const name='models/'+spec.id+suffix+'.zft';
      assert.deepEqual(t.layers[level].lights,base.layers[level].lights);
      const gpu=checkTier(original.files[name],base,level);
      assert(gpu.equals(checkTier(built.files[name],t,level)),level+' GPU data changed by tint');
      const stream='mods/stream/'+target+'/'+target+suffix+'.zft';
      assert(gpu.equals(checkTier(replacement[stream],t,level)),level+' GPU data changed by retargeting');
    }
  });
}
