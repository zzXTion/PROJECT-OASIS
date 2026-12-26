'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {describe}=require('./interior-features.cjs');

function image(width,height,colour){
  const rgba=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const k=4*(x+y*width);
    rgba[k+3]=255;rgba.set(colour(x,y),k);
  }
  return {width,height,rgba};
}
const plane=(edge=1)=>({
  positions:new Float32Array([0,0,0,edge,0,0,edge,edge,0,0,edge,0]),
  indices:new Uint16Array([0,1,2,2,3,0]),
  roughness:.53,metalness:.02,role:'内饰'
});
const map=(imageIndex,x=0,y=0,w=1,h=1)=>({imageIndex,magFilter:9728,
  uv:new Float32Array([x,y,x+w,y,x+w,y+h,x,y+h])});
const grey=v=>[v,v,v];
function check(result){
  assert.deepEqual(JSON.parse(JSON.stringify(result)),result);
  assert.deepEqual(result.rgb.length,3);
  assert(result.rgb.every(v=>Number.isInteger(v)&&v>=0&&v<=255));
  for(const v of [result.roughness,result.metallic,result.confidence])assert(v>=0&&v<=1);
  assert.equal(typeof result.keepGraphic,'boolean');
  assert(result.reason.length);
}

test('split primitive uses independent base and MR charts, linear tint, vertex colour and material fallback',()=>{
  const base={...map(0,1,0,1,1),wrapS:33648};
  const mr={...map(1,-2,0,.5,1),wrapS:33071};
  const images=new Map([
    [0,image(2,2,(x,y)=>[x?200:100,y?80:120,255])],
    [1,image(2,1,x=>x?[250,255,255]:[240,153,51])]
  ]);
  const p={...plane(),id:'part',sourceId:'src',textures:{base,mr},
    cabinBaseFactor:[1,1,.5,1],cabinVertexColor:Float32Array.from({length:16},(_,i)=>i%4===2 ? .5 : 1)};
  const doc={parts:[{id:'src',materialIndex:0}],document:{materials:[{pbrMetallicRoughness:{
    roughnessFactor:.5,metallicFactor:.25,baseColorFactor:[.1,.1,.1,1]
  }}]}};
  const before=structuredClone({p,images,doc});
  const f=describe(p,images,doc);
  check(f);
  assert.deepEqual(f.rgb,[150,100,137]);
  assert.equal(f.roughness,.3);assert.equal(f.metallic,.05);
  assert.equal(f.uvDensity,2);assert.equal(f.cyclesPerM,1);
  assert.equal(f.keepGraphic,true);
  assert.deepEqual({p,images,doc},before);
  assert.deepEqual(f,describe({...p,indices:[2,1,0,0,2,3]},images,doc));
});

test('world area weights samples and ignores degenerate triangles and unused atlas regions',()=>{
  const positions=[0,0,0,3,0,0,0,1,0,0,0,0,1,0,0,0,1,0];
  const base={imageIndex:0,magFilter:9728,uv:[.125,.5,.125,.5,.125,.5,.375,.5,.375,.5,.375,.5]};
  const images=new Map([[0,image(4,1,x=>grey([50,90,0,255][x]))]]);
  const p={positions,indices:[0,1,2,3,4,5,2,2,2],textures:{base}};
  const f=describe(p,images);
  assert.equal(f.area,2);assert.deepEqual(f.rgb,[60,60,60]);
  assert.equal(f.detail,'plain');assert.equal(f.keepGraphic,false);
  const tile={...plane(),...map(0,0,0,.25,1)};
  const left=describe(tile,images);
  assert.deepEqual(left.rgb,[50,50,50]);assert.equal(left.keepGraphic,false);
  assert.equal(describe({...tile,...map(0,.5,0,.5,1)},images).detail,'graphic');
});

test('periodic pits require a two-axis repeat and are distinct from stripes, a logo and smooth leather',()=>{
  const p={...plane(.2),textures:{base:map(0)}};
  const read=fn=>describe(p,new Map([[0,image(64,64,(x,y)=>grey(fn(x,y)?25:155))]]));
  const dots=read((x,y)=>x%8<2&&y%8<2);
  assert.equal(dots.detail,'perforated');assert.equal(dots.keepGraphic,false);
  assert.equal(read((x,y)=>x<16&&y<16).detail,'graphic');
  assert.equal(read(x=>x%8<2).detail,'graphic');
  assert.equal(read((x,y)=>x===15&&y>30).keepGraphic,true);
  assert.equal(describe({...p,material:'perforated leather'},new Map([[0,image(64,64,()=>grey(130))]])).detail,'plain');
  const swatch={...p,material:'small grain leather',textures:{base:map(0,0,0,5,5)}};
  assert.equal(describe(swatch,new Map([[0,image(64,64,()=>grey(130))]])).detail,'plain');
});

test('anonymised normal maps reveal repeated pits, small grain and low-gloss nap',()=>{
  const p={...plane(.04),textures:{normal:map(1)}};
  const read=(fn,params={})=>describe({...p,...params},new Map([[1,image(64,64,fn)]]));
  const pits=(x,y)=>(x%12<3&&y%12<3)?[148,143,250]:[128,128,255];
  assert.equal(read(pits).detail,'perforated');
  const grain=(x,y)=>[x%2?131:124,y%2?131:124,255];
  assert.equal(read(grain).detail,'small-grain');
  const nap=(x,y)=>[110+((x*31+y*7)%35),110+((y*23+x*13)%35),253];
  assert.equal(read(nap,{roughness:.94}).detail,'suede');
  assert.equal(read(grain,{textures:{normal:{...map(1),scale:0}}}).detail,'plain');
  assert.equal(read(nap,{metalness:.95,material:'suede'}).detail,'plain');
  const strip=image(128,16,(x,y)=>x%8<2&&y<10?[176,172,237]:[128,128,255]);
  assert.equal(describe(p,new Map([[1,strip]])).keepGraphic,true);
});

test('an independent MR map supplies data when relief is unavailable and protects mixed substrates',()=>{
  const p={...plane(),material:'perforated leather',textures:{mr:map(0,0,0,5,5),normal:map(1)},
    roughness:1,metalness:1};
  const read=fn=>describe(p,new Map([[0,image(32,32,fn)]]));
  const f=read((x,y)=>[0,120+((x+y)%32),0]);
  assert.deepEqual(f.missing,['normal']);
  assert(f.roughnessKnown&&f.metallicKnown&&f.roughnessSD>.01);
  assert.equal(f.metallic,0);assert.equal(f.detail,'perforated');
  assert.equal(read(x=>[0,64,x%2?255:0]).keepGraphic,true);
  assert.equal(read(()=>[0,127,0]).detail,'unknown');
});

test('similar spatial frequencies on a belt, grille or carpet do not imply leather',()=>{
  const imageMap=new Map([[1,image(32,32,(x,y)=>x%8<2&&y%8<2?[153,148,245]:[128,128,255])]]);
  const p={...plane(.02),roughness:.83,textures:{normal:map(1)}};
  assert.equal(describe(p,imageMap).detail,'perforated');
  for(const material of ['seat_belt','nylon','carpet','speaker_perforated','plastic']){
    assert.equal(describe({...p,material},imageMap).detail,'plain');
  }
  assert.equal(describe({...p,material:'paint',cabinFinish:'leather'},imageMap).detail,'plain');
  assert.equal(describe({...p,material:'air vent',cabinFinish:'leather'}).keepGraphic,true);
});

test('matching names alone cannot select grain or suede and a texture can contradict the node label',()=>{
  const p={...plane(.05),material:'leather',name:'floor_label',textures:{base:map(2,0,0,4,4)}};
  const images=new Map([[2,image(64,64,(x,y)=>grey(126+((x*7+y*3)%9)))]]);
  const f=describe(p,images);
  assert.equal(f.detail,'fine');assert.equal(f.uvArea,16);assert(Math.abs(f.uvDensity-5120)<.001);
  const matte=describe({...p,roughness:.92},images);
  assert.equal(matte.detail,'suede');
  assert.equal(describe({...plane(),material:'suede',roughness:.21}).detail,'plain');
  assert.equal(describe({...plane(),material:'leather_fine'}).detail,'plain');
  const renamed=describe({...p,name:'',material:''},images);
  assert.equal(renamed.detail,'fine');assert(renamed.confidence<f.confidence);
  const untiled=describe({...plane(),material:'suede',roughness:.85});
  assert.equal(untiled.detail,'suede');
});

test('alpha coverage, emissive screens and authored markings preserve original artwork',()=>{
  const p={...plane(),textures:{base:map(0)},material:'leather'};
  const images=new Map([[0,image(2,1,x=>x?[0,20,200,0]:[180,50,0,255])]]);
  for(const alphaMode of ['MASK','BLEND']){
    const f=describe({...p,alphaMode},images);
    assert.equal(f.keepGraphic,true);
    assert.deepEqual(f.rgb,[180,50,0]);assert(Math.abs(f.visible-.5)<.01);
  }
  const emission={...map(0),color:'#ffffff'};
  for(const part of [
    {...p,cabinGraphic:emission},
    {...p,textures:{emission},cabinPbr:{emissiveFactor:[0,1,0]}},
    {...plane(),cabinFinish:'display'},
    {...p,name:'embossed legend',cabinBaseFactor:[0,0,0,1]}
  ]){
    const f=describe(part,images);
    assert.equal(f.detail,'graphic');assert.equal(f.keepGraphic,true);
  }
});

test('unresolved maps, degenerate input and invalid data have bounded, serialisable fallbacks',()=>{
  const p={...plane(),textures:{base:map(0),mr:map(1)},color:'#123456'};
  const f=describe(p);
  check(f);assert.deepEqual(f.missing,['base','mr']);assert.equal(f.detail,'unknown');
  assert.equal(f.keepGraphic,true);assert.deepEqual(f.rgb,[18,52,86]);
  assert.equal(f.roughnessKnown,false);assert.equal(f.metallicKnown,false);
  for(const part of [{},{...p,indices:[0,0,0]},{...p,indices:[0,1,8]},
    {...p,cabinVertexColor:[NaN]},{...p,cabinBaseFactor:[NaN,0,.1,1]},
    {...p,metalness:Infinity},{...p,textures:{base:{imageIndex:0,uv:[NaN]}}}]){
    const result=describe(part,new Map([[0,image(8,8,()=>grey(97))]]));
    check(result);assert.equal(result.detail,'unknown');
  }
});
