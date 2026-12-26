'use strict';
// node --test tests/lamp-evidence-117.test.cjs
// Optional VW_EVIDENCE_GLB exercises an anonymous, grouped optical fixture.
const test=require('node:test'),assert=require('node:assert/strict');
const {deflateSync,crc32}=require('node:zlib');
const {detect}=require('../native3/lamp-evidence.cjs');
const bounds=[-1,-2.4,-.8,1,2.4,.8],sides=[-1,1];
const {abs}=Math;
const close=(a,b)=>assert(abs(a-b)<1e-6,a+' != '+b);
function part(id,coords,indices,extra={}){
  return {id,link:'chassis',name:'',material:'',role:'车身',roughness:.35,
    positions:Float32Array.from(coords.flat()),indices:Uint32Array.from(indices),...extra};
}
function sheet(id,x,y,z,w,h,extra={}){
  const coords=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([j,k])=>[x+j*w/2,y,z+k*h/2]);
  return part(id,coords,y>0?[0,2,1,0,3,2]:[0,1,2,0,2,3],extra);
}
function merge(id,list,extra={}){
  const positions=[],indices=[],uv=[];
  for(const p of list){
    const count=positions.length/3;
    for(const j of p.indices)indices.push(j+count);
    positions.push(...p.positions);
    if(p.uv)uv.push(...p.uv);
  }
  return part(id,positions,indices,{...extra,...(uv.length?{uv:Float32Array.from(uv)}:{})});
}
function dish(id,x,sag){
  const coords=[[x,1.96,.05]],idx=[];
  for(let k=0;k<16;k++){
    const angle=Math.PI*k/8,dx=.09*Math.cos(angle),dz=.08*Math.sin(angle);
    // A sloped, but flat sheet should have zero paired curvature.
    coords.push([x+dx,1.96+sag+.15*dx,.05+dz]);idx.push(0,1+(k+1)%16,k+1);
  }
  return part(id,coords,idx);
}
function front(sag=.032){
  const f=merge('a',sides.map(s=>dish('i',s*.55,sag)));
  const g=sides.map(s=>sheet('b'+s,.55*s,2.10,.05,.25,.22,
    {role:'玻璃',alphaMode:'BLEND',alpha:.28,link:s<0?'headlightcase_lf':'headlightcase_rf'}));
  return [f,...g];
}

// Tiny embedded two-colour map, with genuine PNG chunks and UVs. A shared
// sheet contains red and white, and is also used by unrelated body trim.
function atlas(){
  function chunk(name,data){
    const b=Buffer.alloc(12+data.length);
    b.writeUInt32BE(data.length,0);b.write(name,4);data.copy(b,8);
    b.writeUInt32BE(crc32(b.subarray(4,b.length-4)),b.length-4);return b;
  }
  const header=Buffer.alloc(13);header.writeUInt32BE(2,0);header.writeUInt32BE(1,4);
  header[8]=8;header[9]=6;
  const row=Buffer.from([0,161,8,4,255,240,240,240,255]);
  const binary=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(row)),chunk('IEND',Buffer.alloc(0))]);
  return {document:{images:[{bufferView:0,mimeType:'image/png'}],bufferViews:[{byteLength:binary.length}]},
    _source:{binary}};
}
function rear(){
  const windows=[],supports=[],groups={lr:[],rr:[]};
  for(const s of sides)for(const z of [-.1,.1,.29]){
    const x=s*.63,u=z>.2?.75:.25;
    const pane=sheet('window',x,-2.1,z,.12,.105);
    pane.uv=Float32Array.from([u,.5,u,.5,u,.5,u,.5]);
    windows.push(pane);
    supports.push(sheet('lining',x,-2.084,z,.14,.13));
    groups[s<0?'lr':'rr'].push({q:[x,-2.085,z],byRole:'taillight'});
  }
  const properties={alphaMode:'BLEND',alpha:.65,imageIndex:0,color:'#ffffff'};
  const layers=[merge('one',windows,properties),merge('two',windows,{...properties,alpha:.42})];
  return {parts:[...layers,merge('support',supports)],bounds,model:atlas(),groups};
}
test('anonymous mirrored reflector bowls behind actual glass provide independent optical centres',()=>{
  const parts=front(),original=structuredClone(parts);
  const found=detect({parts,bounds});
  assert.deepEqual(Object.keys(found),['lf','rf']);
  for(const [key,s] of [['lf',-1],['rf',1]]){
    const a=found[key];
    assert.equal(a.confidence,'high');assert.equal(a.reason,'optics');
    assert.equal(a.sites.length,1);assert.equal(a.id,'a');assert.equal(a.lensId,'b'+s);
    close(a.q[0],s*.55);close(a.q[1],2.1015);close(a.q[2],.05);
  }
  assert.deepEqual(parts,original);
  assert.deepEqual(detect({parts,bounds},{},['rf']),{rf:found.rf});
  assert.deepEqual(detect({parts,bounds},{},['lr','rr']),{});
  assert.deepEqual(detect({parts,bounds},{},[]),{});
});
test('reject a lone cover, sloped trim, convex caps, windows and hidden bowls',()=>{
  for(const parts of [front().slice(1),front().slice(0,2),front(0),front(-.05)]){
    assert.deepEqual(detect({parts,bounds}),{});
  }
  for(const changes of [{coverRole:'exclude'},{pane:'windscreen'},{link:'mirror_l'},{fixedGlass:true}]){
    const parts=front();
    Object.assign(parts[1],changes);
    assert.deepEqual(detect({parts,bounds}),{});
  }
  for(const y of [2.05,2.15]){
    const parts=[...front(),sheet('opaque',-.55,y,.05,.23,.19)];
    assert.deepEqual(detect({parts,bounds}),{});
  }
});
test('two red apertures per side survive coincident layers and a shared white UV island',()=>{
  const f=rear(),pair=detect(f,f.groups);
  assert.deepEqual(Object.keys(pair),['lr','rr']);
  for(const [key,s] of [['lr',-1],['rr',1]]){
    const a=pair[key];
    assert.equal(a.confidence,'high');assert.equal(a.redEvidence,'texture');
    assert.equal(a.sites.length,2);assert.deepEqual(a.q,a.sites[0].q);
    for(const [i,p] of a.sites.entries()){
      close(p.q[0],s*.63);close(p.q[1],-2.1015);close(p.q[2],i?-.1:.1);
      assert(['one','two'].includes(p.id));
    }
  }
  assert.deepEqual(detect(f,f.groups,['rr']),{rr:pair.rr});
  f.parts.push(sheet('block',-.63,-2.13,.1,.14,.14));
  const blocked=detect(f,f.groups);
  for(const a of Object.values(blocked)){
    assert.equal(a.sites.length,1);
    close(a.sites[0].q[2],-.1);
  }
});
test('invalid and oversized maps give no high-confidence colour evidence',()=>{
  for(const bad of ['missing','truncated','oversize','damaged']){
    const f=rear(),bin=f.model._source.binary;
    if(bad==='missing')delete f.model;
    if(bad==='truncated')f.model.document.bufferViews[0].byteLength=7;
    if(bad==='oversize')bin.writeUInt32BE(32768,16);
    if(bad==='damaged')bin[bin.length-1]^=1;
    if(bad==='truncated')for(const p of f.parts.slice(0,2))p.color='#eb0804';
    const found=detect(f,f.groups);
    assert(found.lr&&found.rr);
    for(const q of Object.values(found)){
      assert.equal(q.confidence,'medium');assert(!q.redEvidence);
    }
  }
});
test('side-facing markers, flat painted bodywork and white lenses do not become automatic red lamps',()=>{
  const f=rear();
  for(const p of f.parts.slice(0,2))Object.assign(p,{alphaMode:'OPAQUE',alpha:1,color:'#e0130c'});
  assert.deepEqual(detect(f,f.groups),{});
  for(const p of f.parts.slice(0,2)){
    p.alphaMode='BLEND';p.alpha=.4;p.color='#ffffff';
    for(let j=0;j<p.uv.length;j+=2)p.uv[j]=.75;
  }
  assert.deepEqual(detect(f,f.groups),{});
  for(const p of f.parts.slice(0,2)){
    delete p.imageIndex;p.color='#ed030c';
    for(let j=0;j<p.positions.length;j+=3){
      const x=p.positions[j];p.positions[j]=Math.sign(x)*.87;
      p.positions[j+1]+=abs(x)-.63;
    }
  }
  assert.deepEqual(detect(f,f.groups),{});
});
test('real grouped model has paired centres, unobscured lenses and independent red UV evidence',
  {skip:!process.env.VW_EVIDENCE_GLB},()=>{
  const V=require('../native3/workshop.cjs'),D=require('../native3/vehicle.cjs');
  const input=D.readInput(process.env.VW_EVIDENCE_GLB);
  const args={id:'vi_optical_probe',cabin:process.env.VW_EVIDENCE_CABIN||'suv',
    front:process.env.VW_EVIDENCE_FRONT||'+Z',rightHandDrive:false};
  const grouped=V.model.groupModel(V.model.parse(input.bytes),args);
  const {parts,bounds}=D.vehicle(input,{...args,grouping:grouped.grouping,bindings:grouped.bindings,
    reverseFaces:grouped.reverseFaces,lampStyle:'surface',lampSeparation:'auto',lampCovers:{mode:'assist'}});
  const detected=detect({parts,bounds,model:grouped.model});
  for(const side of ['l','r']){
    const front=detected[side+'f'],rear=detected[side+'r'];
    assert.equal(front.confidence,'high');assert.equal(rear.confidence,'high');
    assert.equal(rear.redEvidence,'texture');
    assert(parts.some(p=>p.id===front.lensId&&p.id!==front.id));
    assert(rear.sites.length>=1&&rear.sites.length<=4);
    for(const p of [front,...rear.sites]){
      assert(p.q.every(Number.isFinite)&&p.diameter>0);
      assert(parts.some(o=>o.id===p.id&&o.link===p.link));
    }
  }
});
