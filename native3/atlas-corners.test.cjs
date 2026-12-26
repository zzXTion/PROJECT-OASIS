'use strict';

const assert=require('node:assert/strict');
const test=require('node:test');
const vm=require('node:vm');
const V=require('./workshop.cjs');
const {Arena}=require('./arena.cjs');
const D=require('./drawing.cjs');
const {compact}=require('./atlas-corners.cjs');
const mesh=V.compiler._drawable;

function panel(){
  const positions=Float32Array.of(0,0,0,1,0,0,0,1,0,1,0,0,1,1,0,0,1,0);
  const normals=Float32Array.from({length:positions.length},(_,i)=>Number(i%3===2));
  const badgeUV=Float32Array.of(.1,.2,.4,.2,.1,.5,.4,.2,.4,.5,.1,.5);
  return {id:'panel',name:'Painted cladding',role:'车身',sourceAtlas:true,alpha:1,alphaMode:'OPAQUE',
    bone:0,positions,normals,badgeUV,indices:Uint32Array.of(0,1,2,3,4,5)};
}

function pack(sections,level){
  const a=new Arena(131072);
  const bones=[{name:'chassis',position:[0,0,0],parent:-1},...['lf','rf','lr','rr'].map(side=>({
    name:'wheel_'+side,parent:0,position:[side[0]==='l'?-.8:.8,side[1]==='f'?1.2:-1.2,-.2]}))];
  const cfg={id:'qa_atlas_corners',bounds:[-1,-2,-.5,1,2,.6],bones,level,parts:sections,
    artRefs:V.compiler.badgeTextures.keys('qa_atlas_corners','0123456789abcdef')};
  Object.assign(cfg,D.begin(a,cfg,require('./effects.json')));
  require('./rig.cjs').writeRig(a,cfg);
  const bind=(bone,[x,y,z])=>[bone+1,...[x,y,z].map(v=>Math.round((v+.5)*1000))];
  const {items}=D.batch(a,cfg,sections,bind);
  const layout=V.native.fragment.layout(a.pack());
  mesh.verifyBindings(layout,items);
  const bytes=new Uint8Array(layout.gpu.buffer,layout.gpu.byteOffset,layout.gpu.byteLength);
  return layout.levels.map(group=>group.map(draw=>({
    effect:draw.effect,shader:draw.shader,vertices:draw.vb.n,
    corners:Array.from(V.native.fragment.indices(layout.gpu,draw),id=>Object.fromEntries(
      Object.entries(draw.vb.fields).map(([channel,{width,offset,format}])=>
        [channel,[format,...bytes.subarray(offset+width*id,offset+width*(id+1))]])))
  })));
}

test('the original and compact draws have identical native bytes per ordered corner in every tier',()=>{
  const p=panel(),q={...panel(),id:'separate panel'};
  const compressed=D.compactAtlasCorners([p,q]);
  assert.deepEqual(compressed.map(v=>v.positions.length/3),[4,4]);
  assert.equal(p.positions.length/3,6);
  for(const tier of ['base','mid','hi']){
    const before=pack([p,q],tier),after=pack(compressed,tier);
    for(const [i,[item]] of before.entries()){
      assert.equal(before[i].length,1);
      assert.equal(after[i].length,1);
      assert.equal(item.vertices,12);
      assert.equal(after[i][0].vertices,8);
      assert.deepEqual(after[i][0],{...item,vertices:8});
    }
  }
});

test('position matches alone cannot cross normals, UV seams or mirrored tangent fans',()=>{
  const p=panel(),q=panel(),r=panel();
  p.normals.set([0,.1,1],9);
  p.normals.set([0,.1,1],15);
  q.badgeUV.set([.7,.2],6);
  q.badgeUV.set([.7,.5],10);
  r.badgeUV.set([.4,.5],8);
  r.badgeUV.set([.8,.5],10);
  // A second triangle sharing just its first corner has a different tangent.
  const tangents=mesh.atlasTangents({...r,ids:r.indices});
  assert.notEqual(tangents[1],tangents[3]);
  for(const section of [p,q,r])assert.equal(compact(section),section);
});

test('only ordinary single-batch exterior geometry is considered',()=>{
  const p=panel(),q={...panel(),id:'large panel',indices:new Uint32Array(65532)};
  assert.deepEqual(D.compactAtlasCorners([p,q]),[p,q]);
  assert.deepEqual(D.compactAtlasCorners([p],new Map([[q.id,q]])),[p]);
  for(const extra of [{role:'车轮'},{alphaMode:'MASK'},{cabinFinish:'leather'},{lampHousing:true},
    {damage:true},{bind:new Uint16Array(24)},{colors:new Float32Array(24)},{colors:[0,0,0]},
    {badgeTangents:new Uint32Array(6)},{badgeTangents:[0,0,0]}]){
    const part={...panel(),...extra};
    assert.equal(compact(part),part);
  }
  const repeated=panel();
  repeated.positions.set(repeated.positions.subarray(0,3),3);
  repeated.badgeUV.set(repeated.badgeUV.subarray(0,2),2);
  assert.equal(compact(repeated),repeated);
});

test('matching render corners preserve both aligned source UVs and detached source metadata',()=>{
  const p=panel();
  p.uv=p.badgeUV.slice();
  const a=compact(p);
  assert.deepEqual(a.uv,a.badgeUV);
  const q={...p,uv:Float32Array.of(0,0,.25,.25)};
  const b=compact(q);
  assert.equal(b.positions.length/3,4);
  assert.equal(b.uv,q.uv);
  const seam={...p,uv:p.uv.slice()};
  seam.uv.set([.71,.4],6);
  seam.uv.set([.71,.6],10);
  assert.equal(compact(seam),seam);
});

test('the static browser bundle includes and can run atlas corner compaction',()=>{
  const {bundle}=require('./browser.cjs');
  const full=bundle();
  assert.match(full,/"\.\/atlas-corners\.cjs":function/);
  new vm.Script(full);
  const context=vm.createContext({VW:{...V},TextEncoder,TextDecoder,Float32Array,Uint32Array,Uint16Array,ArrayBuffer},
    {codeGeneration:{strings:false,wasm:false}});
  new vm.Script(bundle('./atlas-corners.cjs')).runInContext(context);
  assert.equal(context.VW.native3engine.compact(panel()).positions.length/3,4);
});

function fixture(){
  const M=V.model;
  const {doc,binary}=M._io.read(V.demo.create('addon'));
  const g=panel(),blocks=[binary],name='Exterior proof patch';
  let offset=M._io.align(binary.length);
  function accessor(data,type,count,componentType){
    const bufferView=doc.bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.byteLength})-1;
    blocks.push(new Uint8Array(data.buffer));
    offset+=M._io.align(data.byteLength);
    return doc.accessors.push({bufferView,componentType,count,type})-1;
  }
  const position=new Float32Array(g.positions.length);
  for(let i=0;i<position.length;i+=3)position.set([g.positions[i]*.3,1.15,g.positions[i+1]*.3-.15],i);
  const material=doc.materials.push({name,pbrMetallicRoughness:{baseColorFactor:[.53,.17,.3,1]}})-1;
  const mesh=doc.meshes.push({name,primitives:[{attributes:{
    POSITION:accessor(position,'VEC3',6,5126),
    NORMAL:accessor(Float32Array.from({length:18},(_,i)=>Number(i%3===1)),'VEC3',6,5126),
    TEXCOORD_0:accessor(g.badgeUV,'VEC2',6,5126)},
    indices:accessor(g.indices,'SCALAR',6,5125),material,extras:{vwRole:'车身'}}]})-1;
  doc.nodes[0].children.push(doc.nodes.push({name,mesh})-1);
  doc.buffers[0].byteLength=offset;
  return {bytes:M._io.write(doc,blocks),name};
}

test('the normal native3 build reclaims original atlas corners before writing tiers',async()=>{
  const {bytes,name}=fixture(),ordinary=D.compactAtlasCorners;
  const gains=[];
  try{
    D.compactAtlasCorners=(sections,refitted)=>{
      const result=ordinary(sections,refitted);
      sections.forEach((p,i)=>{
        if(p.name===name&&p.positions.length>result[i].positions.length)
          gains.push([p.positions.length/3,result[i].positions.length/3]);
      });
      return result;
    };
    const {summary,files}=await require('./assemble.cjs').build({bytes},
      {id:'qa_atlas_roundtrip',front:'+Z',appearance:'source',paintMode:'source',tires:'native'});
    assert(gains.length>0);
    assert(gains.every(([before,after])=>before===6&&after===4));
    assert.equal(summary.installable,false);
    assert(['','_mid','_hi'].every(s=>files['models/qa_atlas_roundtrip'+s+'.zft']));
  }finally{
    D.compactAtlasCorners=ordinary;
  }
});
