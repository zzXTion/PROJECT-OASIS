'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const V=require('./workshop.cjs'),P=require('./interior-plan.cjs'),R=require('./interior-render.cjs');
const library=require('./interior-library.cjs');
const neutral={rgb:[32,32,32],confidence:.96,detail:'fine',roughness:.35,metallic:.01,keepGraphic:false};
const slot=40,recipe=0;
function appearance(){
  const rows=[
    ['surface',neutral],['grain',{...neutral,detail:'small-grain'}],['pierced',{...neutral,detail:'perforated'}],
    ['printed',{...neutral,keepGraphic:true}],['vivid',{...neutral,rgb:[120,40,48]}],
    ['seam',neutral],['missing',{...neutral,missing:['mr']}],['manual',null]
  ];
  const a={cabinNative:{profiles:[{selector:slot,recipe,surface:library.guidance(slot,recipe).surface}],group:'auto'},
    cabinParts:rows.map(([id])=>({id,selector:slot})),
    interiorFeatures:rows.map(([id,evidence])=>({id,selector:slot,...(evidence?{evidence}:{skip:'manual'})})),
    interiorDetail:{parts:[{id:'seam',kind:'weave'}]},cabinNormals:{decisions:{grain:'flat',pierced:'baked'}}};
  P.prepare(a);
  return a;
}
test('stock material selection respects a shared recipe and authored artwork',()=>{
  const a=appearance();
  assert.deepEqual(a.interior.parts.map(x=>x.path),['stock','stock','stock-normal','atlas','atlas','atlas','atlas','atlas']);
  const m=P.keys(a,'hi');
  assert.equal(m.get('surface'),m.get('grain'));
  assert.equal(m.get('pierced').slice(2),m.get('surface').slice(2));
  assert.equal(P.keys(a,'base').get('pierced'),m.get('surface'));
  const key=m.get('pierced'),ref=P.reference(key);
  const original=structuredClone(ref.rules),refs=V.compiler.badgeTextures.keys('private_test','1234567890abcdef');
  for(const level of ['hi','mid'])for(const [layer,r] of ref.rules[level].entries()){
    const rule=R.rule(key,level,layer,refs);
    assert.deepEqual(rule.uniforms,r.rule.uniforms);
    for(let i=0;i<23;i++)assert.deepEqual(rule.slots[i],[13,21].includes(i)?
      [refs.normal.key.toString(16),refs.normal.token]:r.rule.slots[i]);
  }
  assert.deepEqual(ref.rules,original);
});
test('native patch uses original chart orientation and assigns usable UVs to islands without a chart',()=>{
  const ref=library.resolve(library.match({...neutral,selector:slot,recipe}).key);
  const ids=new Uint16Array([0,1,2,3,4,5]);
  const positions=new Float32Array([0,0,0,1,0,0,0,1,0, 0,0,0,0,1,0,0,0,1]);
  const part={ids,positions,badgeUV:new Float32Array([0,0,.25,0,0,.25,0,0,0,0,0,0]),
    cabinRanges:[{id:'a',first:0,end:3},{id:'b',first:3,end:6}]};
  const initial=structuredClone(part),tile={width:512,height:512,box:[0,0,1,1]};
  const uv=R.remap(part,{tiles:{a:tile,b:tile}},ref);
  assert.deepEqual(part,initial);
  const {left,top,size:[w,h],side}=ref.patch;
  for(let j=0;j<uv.length;j+=2){
    const x=(uv[j]+1)*w,y=uv[j+1]*h;
    assert(x>=left+7&&x<=left+side-7&&y>=top+7&&y<=top+side-7);
  }
  for(const i of [0,6])assert((uv[i+2]-uv[i])*(uv[i+5]-uv[i+1])>(uv[i+4]-uv[i])*(uv[i+3]-uv[i+1]));
});
test('only the remaining atlas owner is never silently displaced by a stock finish',()=>{
  const a=appearance(),surface={id:'surface',badgeUV:[0,0],cabinFinish:'leather',sourceAtlas:true,indices:[0,1,2]};
  assert.equal(P.select(a,'hi',[surface])[0].interiorKey,undefined);
  assert.deepEqual(a.interior.tiers.hi,{passes:[],disabled:true});
});
test('budget counts combined draws and keeps native controls on both sides of the index boundary',()=>{
  const a=appearance(),D=require('./drawing.cjs');
  const p={id:'surface',badgeUV:[0,0],cabinFinish:'leather',sourceAtlas:true,bone:0,indices:[0,1,2]};
  const list=Array.from({length:1500},()=>p);
  list.push({...p,id:'printed'});
  const result=P.select(a,'hi',list);
  assert.equal(D.drawCount(result),2);
  assert.equal(a.interior.tiers.hi.disabled,false);
  const source={...p,positions:new Float32Array([0,0,0,1,0,0,0,1,0]),normals:new Float32Array(9),
    badgeUV:new Float32Array(6),indices:Uint32Array.from({length:65538},(_,i)=>i%3),
    interiorKey:result[0].interiorKey,cabinRanges:[{id:'surface',first:0,end:65538}]};
  const parts=V.compiler._drawable.split([source],1,1);
  assert.equal(parts.length,2);
  assert(parts.every(r=>r.interiorKey===source.interiorKey&&r.cabinRanges[0].end===r.ids.length));
});
