'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {classify}=require('./interior-classify.cjs');
const {infer}=require('./substrate.cjs');

const neutral={
  kind:'unknown',confidence:.15,samples:512,alpha:'opaque',area:.25,range:1,textureSD:.3,
  metallicKnown:true,metallic:0,roughnessKnown:true,roughness:.4,normalRMS:.015,
  rgb:[48,47,48],evidence:{}
};
const card={...neutral,metallic:1,roughness:.08,normalRMS:0,range:0,textureSD:0,
  evidence:{risk:'unverified-metal',mrWhiteFraction:1,mrBackgroundWhite:1}};
function check(output,kind,selector){
  assert.deepEqual(output,JSON.parse(JSON.stringify(output)));
  assert.equal(output.kind,kind,output.reason);
  assert.equal(output.selector,selector);
  assert(output.confidence>=0&&output.confidence<=1);
  return output;
}

test('unsupported names and unverified metal swatches retain the incoming selector',()=>{
  const p={name:'SeatLeather',material:'generic',role:'内饰'};
  for(const e of [null,{},card]){
    const b=check(infer(p,e,54),'unknown',54);
    assert.equal(b.source,'prior');
    assert(!b.supported);
  }
  check(infer({name:'Steel'},{...card,kind:'metal',confidence:.9},43),'unknown',43);
  check(infer({name:'Seat belt buckle',ancestorNames:['Seatbelt','Car']},neutral,9),'unknown',9);
  check(infer({material:'Metallic_Roughness_01'},neutral,40),'unknown',40);
});

test('strong surface measurements win over misleading material and assembly names',()=>{
  const p={name:'Leather',material:'leather',ancestorNames:['DoorMetal']};
  const e={...neutral,kind:'suede',confidence:.88,reason:'matte-nap'};
  const out=check(infer(p,e,40),'suede',54);
  assert.equal(out.source,'classifier');
  assert.equal(out.reason,'matte-nap');
  check(infer({...p,cabinEdit:{cabinFinish:'leather'}},e,40),'leather',40);
  check(infer({...p,cabinGraphic:{}},e,57),'unknown',57);
  check(infer({...p,name:'LCD'},e,57),'unknown',57);
});

test('material cues require compatible measured surfaces, even under graphics',()=>{
  const cases=[
    ['SoftTouchPlastic',{},'plastic',43],
    ['BrushedAluminium',{metallic:.81,evidence:{metalExplicit:true}},'metal',9],
    ['胡桃木饰板',{textureSD:14,rgb:[101,76,47]},'wood',43],
    ['PianoBlack',{roughness:.08,textureSD:.25},'lacquer',43],
    ['Leather',{},'leather',40],
    ['Alcantara',{roughness:.25,normalRMS:.19},'suede',54],
    ['SteeringRubber',{roughness:.08,normalRMS:.004},'rubber',43],
    ['xNet',{roughness:.14,normalRMS:.51,metallic:.17},'fabric',54],
    ['CarbonFiber',{roughness:.13,evidence:{weave:{cross:true,plausible:true}}},'carbon',7]
  ];
  for(const [name,facts,kind,selector] of cases){
    const p={name:'Object_7',material:'Interior',ancestorNames:['Object_05','Interior-'+name+'_12']};
    const e={...neutral,...facts,protected:true,keepGraphic:true,kind:'graphic',reason:'protected-contrast'};
    const before=structuredClone({p,e});
    const out=check(infer(p,e,43,{zone:{protected:true,alpha:'opaque'}}),kind,selector);
    assert.equal(out.source,'ancestor');
    assert(out.supported&&out.confidence>=.65&&!out.pattern.replaceable);
    assert.deepEqual({p,e},before);
  }
});

test('paired spectra identify glossy bundles and isotropic nap without names',()=>{
  const weave={...neutral,roughness:.11,textureSD:7,contrast:5,evidence:{
    weave:{cross:true,bundles:true,plausible:true,periodic:2},
    spectrum:{base:{support:.9},normal:{support:.9}}}};
  const nap={...neutral,normalRMS:.19,normalPeak:1.73,normalChange:.4,evidence:{
    spectrum:{base:{windows:7,high:.77},normal:{anisotropy:.22}}}};
  check(infer({},weave,43),'carbon',7);
  check(infer({},nap,43),'suede',54);
  check(infer({},{...nap,normalPeak:12},43),'unknown',43);
  check(infer({},{...weave,textureSD:0},43),'unknown',43);
});

test('selected faces establish door and dashboard extents; a small control cannot borrow panel geometry',()=>{
  const p={link:'door_dside_f',positions:[-.66,-.5,-.3,-.64,.6,.1,-.6,.5,.25,-.66,.1,.01,-.64,.1,.02,-.65,.11,.01],
    indices:[0,1,2,3,4,5],bounds:[-.66,-.5,-.3,-.6,.6,.25]};
  const out=check(infer(p,card,9,{zone:{area:.25,faces:[0]}}),'plastic',43);
  assert.equal(out.source,'geometry');
  check(infer(p,card,9,{zone:{area:.0001,faces:[1]}}),'unknown',9);
  check(infer({...p,name:'door handle'},card,9),'unknown',9);
  check(infer({role:'内饰',bounds:[-.68,.41,.15,.68,.73,.34]},card,9),'plastic',43);
  check(infer({role:'内饰',bounds:[-.68,-.73,.15,.68,-.41,.34]},card,9),'unknown',9);
  check(infer({role:'内饰',bounds:[-.75,-1,-.4,.75,1,.6]},card,9,
    {zone:{islands:16,area:1.1}}),'plastic',43);
});

test('a split rim needs actual grip arcs, not a steering wheel link alone',()=>{
  const p={link:'steeringwheel',bounds:[-.2,-.01,-.2,.2,.02,.2],positions:[],indices:[]};
  for(let j=0;j<=32;j++)for(const r of [.165,.2]){
    const t=j*Math.PI/32;
    p.positions.push(r*Math.sin(t),0,r*Math.cos(t));
    if(j&&r===.2){
      const i=2*j;
      p.indices.push(i-2,i-1,i,i-1,i+1,i);
    }
  }
  check(infer(p,card,43),'leather',40);
  check(infer({...p,name:'SteeringWheelButton'},card,43),'unknown',43);
  check(infer({...p,positions:p.positions.map(x=>x*.28)},card,43),'unknown',43);
  check(infer({...p,link:'chassis'},card,43),'unknown',43);
});

function chart(){
  const width=192,height=96,rgba=new Uint8ClampedArray(width*height*4);
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const t=Math.PI/4,v=63+10*Math.cos(t*(i-j))+4*Math.cos(t*(i+3*j))+3*Math.cos(t*(3*i+j));
    rgba.set(i<96?[v,v,v,255]:[255,0,32,255],4*(i+width*j));
  }
  const spec={imageIndex:0,uv:[0,0,.5,0,.5,1,0,1],magFilter:9728};
  const p={indices:[0,1,2,2,3,0],positions:[0,0,0,.096,0,0,.096,.096,0,0,.096,0],
    roughness:.07,metalness:1,textures:{base:spec}};
  const images=new Map([[0,{width,height,rgba}]]);
  const e=classify(p,images);
  return {p,e,images,rgba,width};
}
test('classified twill can replace only its own atlas island after the source texels repeat',()=>{
  const {p,e,images}=chart(),before=structuredClone({p,e,images});
  const out=check(infer(p,e,43,{images}),'carbon',7);
  assert.equal(out.pattern.kind,'weave',JSON.stringify(out.pattern));
  assert(out.pattern.replaceable);
  assert.equal(out.pattern.texels,96*96);
  assert.equal(out.pattern.residual,0);
  assert.deepEqual({p,e,images},before);
  assert(!infer(p,e,43).pattern.replaceable);
  assert(!infer(p,e,43,{images,zone:{alpha:'blend'}}).pattern.replaceable);
  assert(!infer({...p,name:'Logo'},e,43,{images}).pattern.replaceable);
  assert(!infer({...p,cabinEdit:{color:'#999999'}},e,43,{images}).pattern.replaceable);
  assert(!infer(p,{...e,normalPeak:17},43,{images}).pattern.replaceable);
});
test('small lettering missed by the spectrum sample blocks replacement even within the weave palette',()=>{
  for(const tint of [[250,250,250],[255,32,60],[63,63,63]]){
    const {p,e,images,rgba,width}=chart();
    for(let i=0;i<11;i++)for(let j=0;j<13;j++)if(i===0||i===10||j===6)
      rgba.set(tint,4*((31+j)*width+i+46));
    const out=check(infer(p,e,43,{images}),'carbon',7);
    assert(!out.pattern.replaceable,JSON.stringify(out.pattern));
    assert.equal(out.pattern.kind,'artwork');
  }
});
test('enormous repeat counts and invalid texture geometry cannot authorize a stock replacement',()=>{
  const {p,e,images}=chart();
  for(const uv of [[0,0,1e8,0,1e8,1e8,0,1e8],[0,0,NaN,0,1,1,0,1],[]]){
    const out=infer({...p,textures:{base:{imageIndex:0,uv}}},e,43,{images});
    assert(!out.pattern.replaceable);
  }
});
