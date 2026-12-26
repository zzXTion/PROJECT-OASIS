'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('./interior-choices.cjs'),L=require('./interior-library.cjs');
const source=()=>({id:'shared',name:'interior',materialIndex:4,imageIndex:2,
  indices:new Uint32Array([0,1,2,0,2,3]),uv:new Float32Array([0,0,1,0,1,1,0,1]),
  positions:new Float32Array([0,0,0,1,0,0,1,1,0,0,1,1])});
const region=()=>({selector:43,alpha:'opaque',faces:1,protected:false,skip:'uncertain',
  base:{supported:false},evidence:{kind:'unknown',samples:22,keepGraphic:true,protected:true,rgb:[46,42,42]}});
const override={id:'shared',zone:0,stamp:C.stamp(source(),[0]),selector:40,mode:'solid',color:'#7a21FF'};
const profile={recipe:0,surface:9,baseControl:true};
test('review addresses only the original source faces, survives rename, rejects stale mesh and UV edits',()=>{
  const p=source(),requests=C.index([override]),list=[],z=region(),other=region();
  p.name='something else';
  C.review(requests,list,p,z,0,[0]);C.review(requests,list,p,other,1,[1]);
  assert.deepEqual(z.manual,override);assert.equal(z.selector,40);assert.equal(other.selector,43);
  assert.equal(list[0].autoSelector,43);assert.equal(list[0].reason,'uncertain');
  assert.deepEqual(list[0].bounds,[0,0,0,1,1,0]);assert.deepEqual(list[1].bounds,[0,0,0,1,1,1]);
  assert.notEqual(C.stamp(p,[1]),override.stamp);p.uv[0]=.6;
  const stale=region();C.review(requests,[],p,stale,0,[0]);assert(!stale.manual);
  const warnings=[];assert.deepEqual(C.swatches({interiorFeatures:[{zones:[stale]}]},warnings,[override]),[]);
  assert.equal(warnings.length,1);
});
test('protected optics and graphics and conflicting or malformed requests are never force applied',()=>{
  for(const change of [{alpha:'blend'},{protected:true},{selector:57},{evidence:{kind:'graphic'}},
    {evidence:{kind:'display'}},{base:{pattern:{kind:'artwork'}}}]){
    const z={...region(),...change},list=[];
    C.review(C.index([override]),list,source(),z,0,[0]);
    assert.equal(list[0].editable,false);assert(!z.manual);
  }
  for(const changes of [{color:'#DDD'},{mode:'source'},{selector:11},{stamp:'broken'},{zone:1.2},{id:' '},{extra:1}])
    assert.throws(()=>C.index([{...override,...changes}]));
  assert.throws(()=>C.index([override,override]));
  assert.throws(()=>C.index([{id:'shared',stamp:override.stamp,zone:1,mode:'stock',selector:54}]));
});
test('stock choices resolve all four renderer passes with a matching registered recipe, source stays on atlas',()=>{
  for(const selector of [7,9,40,43,54]){
    const q={id:'shared',zone:0,stamp:override.stamp,mode:'source',selector};
    const z={...region(),manual:q,selector};
    const s=C.assign(q.id,z,profile,true);
    assert.equal(s.path,'atlas');assert.equal(s.detailChannels.normal,'source');assert(!s.material);
    if(selector===54)continue;
    q.mode='stock';
    const r=C.assign(q.id,z,profile,true),ref=L.resolve(r.material);
    assert.equal(ref.src.recipe,0);assert.equal(ref.src.selector,selector);
    assert.deepEqual(['base','mid','hi'].map(k=>ref.rules[k].length),[1,2,1]);
    assert.equal(r.path,'stock');assert.equal(r.surface.source,'manual');
    assert.throws(()=>C.assign(q.id,z,{...profile,recipe:9999},false));
  }
});
test('solid colour gets a private atlas swatch and UV on only the selected render copy and survives byte checks',()=>{
  const p=source(),z=region(),a={cabinChoices:[],interiorFeatures:[{id:p.id,zones:[z,region()]}]};
  C.review(C.index([override]),a.cabinChoices,p,z,0,[0]);
  const q=C.assign(p.id,z,profile,false),patch=C.swatches(a,[],[override]);
  assert.equal(q.color,'#7a21ff');
  const tiles={[patch[0].id]:{x:4,y:4,width:4,height:4}};
  C.collect(a,patch,tiles);assert.deepEqual(tiles,{});
  a.interior={parts:[{id:p.id,zones:[q,{}]}]};
  const piece={id:p.id,badgeUV:p.uv,cabinFinish:'leather',cabinZone:0},second={...piece,cabinZone:1};
  const sections=C.paint(a,[piece,second]);
  assert.equal(sections[1],second);assert(sections[0].badgeUV.every(n=>n===6/2048));
  assert.equal(piece.badgeUV[0],0);
  const rgba=new Uint8Array(2048*4*8);
  for(let y=4;y<8;y++)for(let x=4;x<8;x++)rgba.set([122,33,255,255],4*(y*2048+x));
  const settings={cabinOverrides:[override]};
  C.validate(a,settings,rgba);assert.throws(()=>C.validate(a,{},rgba));
  rgba[4*(4*2048+4)]++;
  assert.throws(()=>C.validate(a,settings,rgba));
});
