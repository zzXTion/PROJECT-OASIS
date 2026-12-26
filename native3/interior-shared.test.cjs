'use strict';
// Real GLB -> assembler -> four serialized passes. Only the second build
// substitutes one classifier result, since a flat swatch is not evidence
// of carbon weave. Neither build replaces the library, writer or reader.
const {test}=require('node:test'),assert=require('node:assert/strict');
const V=require('./workshop.cjs'),A=require('./assemble.cjs');
const B=V.compiler.badgeMaterials,lib=require('./interior-library.cjs');
const C=require('./interior-classify.cjs'),R=require('./interior-render.cjs');
const finish=require('./lamp-finishes.cjs'),catalogue=require('./cabin-recipes.json');
const id='shared_fixture',spec={id,front:'+Z',appearance:'source',paintMode:'native',tires:'native'};
function fixture(){
  const src=Buffer.from(V.demo.create('addon')),n=src.readUInt32LE(12),doc=JSON.parse(src.subarray(20,20+n));
  const samples=[
    ['右座椅头枕','brushed metal',.2,.32,1],
    ['左座椅头枕','carbon fiber',.015,.33,.1],
    ['右运动座椅','bright metal',.75,.32,1]
  ];
  for(const [name,label,grey,roughnessFactor,metallicFactor] of samples){
    const node=doc.nodes.find(x=>x.name===name);
    const primitive=doc.meshes[node.mesh].primitives[0];
    primitive.material=doc.materials.push({name:label,pbrMetallicRoughness:{
      baseColorFactor:[grey,grey,grey,1],metallicFactor,roughnessFactor}})-1;
  }
  for(const node of doc.nodes)if(/^[左右]镜片$/.test(node.name))node.name=node.name[0]+'后视镜镜片';
  const json=Buffer.from(JSON.stringify(doc)),payload=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
  const bytes=Buffer.concat([src.subarray(0,20),payload,src.subarray(20+n)]);
  bytes.writeUInt32LE(bytes.length,8);bytes.writeUInt32LE(payload.length,12);
  return Uint8Array.from(bytes).buffer;
}
function record(stream,selector){
  return [['3d9aef8b',12],['f5908771',36],['b5feb11f',6]].map(([tag,w])=>
    stream[tag].subarray(w*selector,w*(selector+1)).toString('hex')).join('');
}
function external(layout,draws,bones,surfaces){
  const {gpu}=layout,parts=[];
  for(const d of draws){
    const joint=d.vb.fields[8];
    if(!joint)continue;
    const name=bones[joint.width===2?gpu.getUint16(joint.offset,true):gpu.getUint8(joint.offset)].name;
    if(!/^(mirror_|headlight|taillight)/.test(name))continue;
    const selector=gpu.getUint8(d.vb.fields[1].offset+3);
    assert(!surfaces.get(d.index),'an exterior draw was assigned a cabin finish');
    const fields=Object.entries(d.vb.fields).map(([ch,f])=>[ch,V.vise.hashBytes(
      new Uint8Array(gpu.buffer,gpu.byteOffset+f.offset,d.vb.n*f.width))]);
    parts.push({name,selector,effect:d.effect,fields,indices:[...V.native.fragment.indices(gpu,d)]});
  }
  for(const side of ['l','r'])for(const role of ['mirror','headlight','taillight'])
    assert(parts.some(p=>p.name===role+'_'+side),'missing exterior witness '+role+'_'+side);
  for(const side of ['l','r']){
    const mounted=parts.filter(p=>p.name==='mirror_'+side);
    assert.deepEqual(mounted.map(p=>p.selector).sort((x,y)=>x-y),[0,120],'expected a painted shell and a private lens');
  }
  return parts;
}
// A matching report alone cannot prove these are stock passes. Damage an
// actual stock uniform in a private copy and require the reader to reject it.
function rejectChangedUniform(buffer,shader,a){
  const copy=buffer.slice(0),d=new DataView(copy,16),ptr=offset=>d.getUint32(offset,true)-0x50000000;
  const list=ptr(ptr(ptr(24)+16)+16),material=ptr(list+8*shader),data=ptr(ptr(material+8));
  d.setUint32(data,d.getUint32(data,true)^1,true);
  assert.throws(()=>R.verify(V.native.fragment.layout(copy),a,'hi',new Map(),
    V.compiler.badgeTextures.keys(id,a.revision)),/interior constant mismatch/);
}
async function verify({files,summary},injected){
  const a=summary.appearance,part=name=>summary.assignments.find(p=>p.name===name).id;
  const read=name=>{
    const key=part(name),p=a.interior.parts.find(r=>r.id===key);
    const row=a.interiorFeatures.find(r=>r.id===key),evidence=row.evidence??row.zones[0].evidence;
    const fidelity=a.cabinFidelity.parts.find(r=>r.id===key);
    return {p,evidence,fidelity};
  };
  const metal=read('右座椅头枕'),carbon=read('左座椅头枕'),bright=read('右运动座椅');
  assert.equal(metal.evidence.reason,'metallic-response');
  assert.deepEqual(metal.evidence.rgb,[124,124,124]);
  assert.equal(metal.p.selector,9);
  assert.equal(bright.evidence.kind,'metal');
  assert(bright.evidence.rgb.every(x=>x>137));
  assert.equal(bright.p.path,'atlas');
  assert((bright.p.zones??[bright.p]).every(z=>z.path==='atlas'));
  assert.equal(carbon.p.selector,7);
  assert.equal(carbon.evidence.reason,injected?'test-only-carbon':'unverified-composite');
  if(!injected)assert.equal(carbon.p.path,'atlas');
  const direct=injected?[metal,carbon]:[metal];
  const stream=require('./definitions-prd.cjs').inspect('stream',Buffer.from(files['definitions/'+id+'_vehicleinfostr.zmt'])).byTag;
  for(const {p} of direct){
    assert.equal(p.path,'stock');
    const src=lib.resolve(p.material);
    const row=a.cabinNative.profiles.find(r=>r.selector===p.selector);
    assert.equal(src.src.selector,p.selector);assert.equal(src.src.recipe,row.recipe);
    assert.equal(src.rec.interior,0);
    assert.equal(record(stream,p.selector),catalogue.slots[p.selector].recipes[row.recipe].record);
  }
  const keys=direct.map(({p})=>'s:'+p.material).sort(),usage=new Map(),exterior=[];
  assert.equal(a.interior.runtimeVerified,false);
  await require('./appearance.cjs').validate(summary,files);
  const list=Object.entries(files).filter(([n])=>n.startsWith('models/')||n.startsWith('badges/'))
    .map(([n,bytes])=>new File([bytes],n.split('/').pop()));
  assert.equal(await V.badges.validate(id,list),true);
  for(const [level,suffix] of [['base',''],['mid','_mid'],['hi','_hi']]){
    assert.deepEqual(a.interior.tiers[level],{passes:keys,disabled:false});
    const buffer=files['models/'+id+suffix+'.zft'].buffer,layout=V.native.fragment.layout(buffer);
    assert.equal(layout.levels.length,level==='mid'?2:1);
    const surfaces=B.surfaces(buffer,layout,a.keys,a.cabinNative);
    const extra=B.previewInteriors(buffer,layout,a.keys);
    require('./cabin-native.cjs').verify(layout,a,level,surfaces);
    R.verify(layout,a,level,surfaces,V.compiler.badgeTextures.keys(id,a.revision));
    require('./cabin-fidelity.cjs').readback(a,layout,level,null,surfaces);
    finish.scan(usage,layout,summary.bones);
    for(const [layer,draws] of layout.levels.entries()){
      const bare=V.api.get('importer','zft').read(buffer,layer);
      V.native.describe(buffer,bare);
      for(const row of bare.report.draws)if(surfaces.get(row.index))
        assert(!bare.model.parts[row.partIndex].compiled.light,'interior flagged as a lamp without private maps');
      for(const {p,fidelity} of direct){
        const row=fidelity.layers[level];
        assert(row.draws.length>0);
        for(const [index] of row.draws){
          const d=draws[index],f=d.vb.fields;
          assert.equal(R.binding(buffer,a,level,layer,d.shader),'s:'+p.material);
          assert.equal(layout.gpu.getUint8(f[1].offset+3),p.selector);
          assert(extra.get(d.index)?.stock);
          const imported=bare.model.parts[bare.report.draws.find(x=>x.index===d.index).partIndex];
          assert(imported.cabinStock&&!imported.compiled.light);
          if(level==='hi')rejectChangedUniform(buffer,d.shader,a);
        }
      }
      exterior.push(external(layout,draws,summary.bones,surfaces));
    }
  }
  assert.equal(exterior.length,4);
  assert.deepEqual(finish.selected(usage),[11]);
  return {exterior,rows:[11,23,34].map(s=>record(stream,s)),lighting:summary.definitions.lighting};
}
test('real metal transfer, unverified carbon retention, and synthetic carbon transfer keep all exterior witnesses',async t=>{
  const natural=await A.build({bytes:fixture()},spec);
  const before=await verify(natural,false);
  const original=C.classify;
  const mock=t.mock.method(C,'classify',(p,...args)=>{
    const e=original(p,...args);
    if(p.material!=='carbon fiber')return e;
    assert.equal(e.reason,'unverified-composite');
    return {...e,kind:'carbon',selector:7,confidence:.91,reason:'test-only-carbon',
      detail:'plain',protected:false,keepGraphic:false};
  });
  let synthetic;
  try{synthetic=await A.build({bytes:fixture()},spec)}
  finally{mock.mock.restore()}
  const after=await verify(synthetic,true);
  assert.deepEqual(after,before);
});
