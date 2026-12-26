'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {partition,view}=require('./interior-regions.cjs');
const uv4=Float32Array.of(0,0,1,0,1,1,0,1);
function shape({side=1,gap=1,panels=1,mode='OPAQUE',image=0,magFilter=9728}={}){
  const positions=[],uv=[],indices=[];
  for(let i=0;i<panels;i++){
    const x=i*(side+gap),j=i*4;
    positions.push(x,0,0,x+side,0,0,x+side,side,0,x,side,0);
    uv.push(i/panels,0,(i+1)/panels,0,(i+1)/panels,1,i/panels,1);
    indices.push(j,j+1,j+2,j+2,j+3,j);
  }
  const coords=Float32Array.from(uv);
  return {role:'内饰',id:'x',positions:Float32Array.from(positions),indices:Uint32Array.from(indices),alphaMode:mode,
    ...(image==null?{textures:{}}:{uv:coords,imageIndex:image,textures:{base:{uv:coords,imageIndex:image,magFilter}}})};
}
function pixels(w,h,color){
  const rgba=new Uint8Array(w*h*4);
  for(let i=0;i<w*h;i++)rgba.set(color(i%w,Math.floor(i/w)),4*i);
  return {width:w,height:h,rgba};
}
const white=(w=2,h=2)=>pixels(w,h,()=>[255,255,255,255]);
function covered(p,r){
  const hit=new Uint8Array(p.indices.length/3);
  r.groups.forEach((g,j)=>{
    const part=view(p,g);
    assert.equal(part.indices.length,g.faces.length*3);
    assert.equal(part.positions,p.positions);
    for(let i=0;i<g.faces.length;i++){
      const q=g.faces[i];
      assert(!hit[q]);hit[q]++;
      assert.equal(r.faceGroups[q],j);
      assert.deepEqual(part.indices.slice(3*i,3*i+3),p.indices.slice(3*q,3*q+3));
    }
  });
  assert(hit.every(v=>v===1));
}
test('actual alpha footprint separates opaque, blended and hidden islands of the same anonymous material',()=>{
  const p=shape({panels:4,mode:'BLEND'}),images=new Map([[0,pixels(4,1,x=>[90,90,90,[255,128,0,255][x]])]]);
  const r=partition(p,images);
  covered(p,r);
  const group=k=>r.groups[r.faceGroups[k*2]];
  assert.equal(group(0).alpha,'opaque');
  assert.equal(group(0).protected,false);
  assert.equal(group(1).alpha,'blend');assert(group(1).protected);
  assert.equal(group(2).coverage.invisible,1);
  assert.equal(group(3).alpha,'opaque');
  assert.equal(r.coverage.partial,.25);assert.equal(r.coverage.invisible,.25);
  assert.equal(r.coverage.opaque,.5);
  assert.equal(view(p,group(0)).alphaMode,'OPAQUE');
  assert.equal(view(p,group(0)).interiorRegion,group(0));
  assert.equal(p.alphaMode,'BLEND');
});
test('a single transparent texture pixel survives despite missing all three barycentric samples',()=>{
  const p=shape({mode:'MASK'}),images=new Map([[0,pixels(256,256,(x,y)=>[13,13,13,x===191&&y===6?0:255])]]);
  const r=partition(p,images);covered(p,r);
  assert.equal(r.groups[r.faceGroups[0]].alpha,'mask');
  assert.equal(r.groups[r.faceGroups[1]].alpha,'opaque');
  assert.equal(r.coverage.min,0);
  const solid=partition({...p,alphaMode:'OPAQUE'},images);
  assert.equal(solid.coverage.opaque,1);assert(!solid.groups.some(g=>g.protected));
});
test('mask cutoff is tested after multiplication of texture, linear factor and vertex alpha',()=>{
  const p=shape({mode:'MASK'}),maps=new Map([[0,pixels(1,1,()=>[33,33,33,200])]]);
  p.cabinVertexColor=new Float32Array(16).fill(1);
  for(let i=3;i<16;i+=4)p.cabinVertexColor[i]=.75;
  p.cabinBaseFactor=[1,1,1,.75];
  p.alphaCutoff=.45;
  const low=partition(p,maps);assert.equal(low.coverage.invisible,1);assert.equal(low.groups[0].alpha,'mask');
  p.alphaCutoff=.44;
  const high=partition(p,maps);assert.equal(high.coverage.opaque,1);assert(!high.groups[0].protected);
  p.cabinVertexColor[0]=.125;
  assert(partition(p,maps).groups.every(g=>g.reason==='vertex-color'));
});
test('missing opacity input remains protected; emission is never read as alpha',()=>{
  const p=shape({mode:'BLEND'}),maps=new Map();
  const r=partition(p,maps);
  assert.deepEqual(r.coverage.missing,['base']);assert.equal(r.coverage.unknown,1);
  assert.equal(r.groups[0].alpha,'unknown');assert(r.groups[0].protected);
  const q=shape({mode:'BLEND',image:null});
  q.cabinGraphic={imageIndex:0,uv:q.uv};q.imageIndex=0;
  q.textures.emission={imageIndex:0,uv:uv4};
  maps.set(0,pixels(2,2,()=>[100,180,240,0]));
  const lit=partition(q,maps);
  assert.equal(lit.coverage.opaque,1);assert(lit.groups[0].protected);
});
test('sampler filtering, repeat, mirror and clamp are local to the actual base UV',()=>{
  const p=shape({mode:'BLEND'}),q=p.textures.base,maps=new Map([[0,pixels(2,1,x=>[42,42,42,x?0:255])]]);
  q.uv=Float32Array.of(1.1,0,1.4,0,1.4,1,1.1,1);
  assert.equal(partition(p,maps).coverage.opaque,1);
  q.wrapS=33648;assert.equal(partition(p,maps).coverage.invisible,1);
  q.wrapS=33071;assert.equal(partition(p,maps).coverage.invisible,1);
  q.wrapS=10497;q.magFilter=9729;
  assert(partition(p,maps).groups.every(g=>g.alpha==='blend'));
  q.uv=new Float32Array(8).fill(.25);
  assert.equal(partition(p,maps).groups[0].alpha,'opaque');
});
test('an unnamed one-texel printed stripe stays on the authored chart',()=>{
  const p=shape(),images=new Map([[0,pixels(128,128,x=>x===50?[240,180,40,255]:[10,10,10,255])]]);
  const r=partition(p,images);covered(p,r);
  assert(r.groups.every(g=>g.protected&&g.reason==='contrast'));
});
test('a repeated bright narrow inscription stays independent of tiled grain and smooth colour gradients',()=>{
  const p=shape(),map=img=>new Map([[0,img]]);
  p.uv[2]=p.uv[4]=17;
  const ink=pixels(128,64,(x,y)=>y===32?[240,210,20,255]:[10,10,10,255]);
  assert(partition(p,map(ink)).groups.every(g=>g.reason==='contrast'));
  const grain=pixels(32,32,(x,y)=>(x+y)%2?[155,155,155,255]:[30,30,30,255]);
  assert(partition(p,map(grain)).groups.every(g=>g.reason==='surface'));
  const gradient=pixels(32,32,(x,y)=>[x*7,x*7,x*7,255]);
  assert(partition(p,map(gradient)).groups.every(g=>g.reason==='surface'));
  p.alphaMode='BLEND';grain.rgba[3]=0;
  assert(partition(p,map(grain)).groups.every(g=>g.reason==='blend'));
});
test('a constant swatch uses the actual filtered alpha rather than separate neighbour extrema',()=>{
  const p=shape({mode:'MASK',magFilter:9729});
  p.uv.fill(.5);
  const images=new Map([[0,pixels(2,1,x=>[x*255,0,0,x*255])]]);
  p.alphaCutoff=.5;
  const r=partition(p,images);
  assert.equal(r.coverage.min,.5);assert.equal(r.coverage.max,.5);
  assert.equal(r.groups[0].alpha,'opaque');assert(!r.groups[0].protected);
  p.alphaCutoff=.501;
  assert.equal(partition(p,images).groups[0].alpha,'mask');
});
test('nearest mirrored filtering keeps alpha at an exact boundary with one collapsed UV axis',()=>{
  const p=shape({mode:'BLEND'});
  for(let i=0;i<p.uv.length;i+=2)p.uv[i]=1.5;
  p.textures.base.wrapS=33648;
  const images=new Map([[0,pixels(2,8,x=>[20,20,20,x?0:255])]]);
  const r=partition(p,images);
  assert.equal(r.coverage.min,0);assert.equal(r.coverage.max,0);
  assert.equal(r.coverage.invisible,1);
  assert(r.groups.every(g=>g.alpha==='blend'));
});
test('a hard one-group cap preserves a homogeneous material and protects mixed alpha',()=>{
  const p=shape({panels:7,mode:'BLEND'}),cfg={maxGroups:1};
  const groups=img=>partition(p,new Map([[0,img]]),null,cfg).groups;
  assert.equal(groups(white())[0].reason,'surface');
  const mixed=groups(pixels(7,1,x=>[10,10,10,x<3?255:192]));
  assert.equal(mixed.length,1);assert(mixed[0].protected);assert.equal(mixed[0].alpha,'unknown');
});
test('a discontinuity in authored vertex colours survives duplicated positions and UVs',()=>{
  const p=shape({panels:2,gap:0,image:null});
  p.cabinVertexColor=new Float32Array(32).fill(1);
  for(let i=0;i<32;i+=4)p.cabinVertexColor[i]=i<16 ? .7 : .75;
  const r=partition(p);
  assert.equal(r.groups.length,2);assert(r.groups.every(g=>g.reason==='vertex-color'));
});
test('welds exact duplicated edge corners only across matching UV sets, retains face selectors',()=>{
  const p=shape({panels:2,gap:0}),images=new Map([[0,white()],[1,white()]]);
  assert.equal(partition(p,images).groups.length,1);
  const uv=Float32Array.from([...uv4,...uv4]);
  p.textures.normal={uv,imageIndex:1};
  assert.equal(partition(p,images).groups.length,2);
  delete p.textures.normal;
  p.cabinFaceSelectors=Uint8Array.of(43,43,54,54);
  const q=partition(p,images);covered(p,q);assert.equal(q.groups.length,2);
  for(const g of q.groups)assert(view(p,g).cabinFaceSelectors.every(x=>x===g.selector));
});
test('a material boundary inside one connected UV island keeps different surface groups',()=>{
  const p=shape({panels:2,gap:0}),maps=new Map([[0,white()],[1,pixels(2,1,x=>[255,x?0:220,x?255:0,255])]]);
  p.textures.mr={uv:p.uv,imageIndex:1,magFilter:9728};
  const q=partition(p,maps);covered(p,q);
  assert.equal(q.groups.length,2);
  assert.notEqual(q.faceGroups[0],q.faceGroups[2]);
});
test('opaque material reference, flags and coverage are isolated from source node identity',()=>{
  const p=shape();p.materialIndex=0;p.interiorDetail='cutout';
  const model={document:{materials:[{alphaMode:'BLEND'}]}};
  const q=partition(p,new Map([[0,white()]]),model);
  assert(!q.groups[0].protected);assert.equal(view(p,q.groups[0]).interiorDetail,undefined);
  assert.equal(p.interiorDetail,'cutout');assert.equal(model.document.materials[0].alphaMode,'BLEND');
  p.interiorDetail='legend';assert(partition(p,new Map([[0,white()]]),model).groups[0].protected);
});
test('many detached triangles, zero area and a huge repeated chart remain bounded without losing faces',()=>{
  const p=shape({panels:1500,mode:'BLEND'});
  p.indices[p.indices.length-1]=p.indices[p.indices.length-2];
  p.uv[0]=-100000;
  const r=partition(p,new Map([[0,white()]]),null,{maxGroups:4});
  covered(p,r);
  assert(r.groups.length<=4);assert(r.expandedFaces>0);assert(r.islands>=1500);
  const empty=partition({...p,indices:new Uint32Array(0)});
  assert.equal(empty.groups.length,0);
  const zero=partition({...p,indices:Uint32Array.of(2,2,2)});
  assert.equal(zero.groups[0].reason,'zero-area');assert(zero.groups[0].protected);
});
