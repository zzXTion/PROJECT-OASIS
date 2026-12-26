'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const O=require('../native3/outlets.cjs');
const car=(...parts)=>({bounds:[-1,-2.4,-.85,1,2.4,.85],parts});
const mesh=()=>({positions:[],indices:[]});
const offset=(p,d,t)=>p.map((v,i)=>v+d[i]*t);
const normalized=p=>p.map(v=>v/Math.hypot(...p));
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x];
const close=(a,b,eps=.00015)=>assert.ok(Math.hypot(...a.map((x,i)=>x-b[i]))<eps,JSON.stringify({a,b}));
function quad(part,a,b,c,d){
  // GLB exports often split every corner for UVs and flat normals.
  for(const p of [a,b,c,a,c,d]){
    part.indices.push(part.positions.length/3);
    part.positions.push(...p);
  }
}
function strip(part,a,b){
  for(let j=0;j<a.length;j++){
    const k=(j+1)%a.length;
    quad(part,a[j],a[k],b[k],b[j]);
  }
}
// The inlet plane is not quite perpendicular to the long tube axis, and
// the exit plane has a different, much steeper normal. All seven rings are
// part of one rolled surface, not seven independent tailpipes.
function pipe(part,{x=.36,depth=.156,r=.036,tilt=.49,slash=.66,n=8}={}){
  const mouth=[x,-2.16,-.39],axis=normalized([.052*Math.sign(x),-Math.cos(tilt),-Math.sin(tilt)]);
  const u=normalized(cross(axis,[0,0,1])),v=cross(u,axis);
  const point=(s,a,b)=>offset(offset(offset(mouth,axis,s),u,a),v,b);
  const ring=(s,size,slope)=>Array.from({length:n},(_,j)=>{
    const t=j*Math.PI*2/n,a=r*size*Math.cos(t),b=r*size*Math.sin(t);
    return point(s+slope*b,a,b);
  });
  const rows=[[-depth,1,.045],[-.0016,1.015,slash],[0,1.04,slash],
    [-.0002,1.08,slash],[-.0016,1.115,slash],[-.042,1.12,0],[-.045,1.19,0]]
    .map(q=>ring(...q));
  for(let j=1;j<rows.length;j++)strip(part,rows[j-1],rows[j]);
  return {mouth,axis,point,depth};
}
function obstruction({point},s=.07,center=0,width=.06){
  const part=mesh(),a=center-width,b=center+width;
  quad(part,point(s,a,-width),point(s,b,-width),point(s,b,width),point(s,a,width));
  return part;
}

function check(item,expected){
  assert.equal(item.blocked,false);
  assert.equal(item.source,'geometry');
  assert.equal(item.boreDepthMm,Math.round(expected.depth*1000));
  close(item.opening,expected.mouth);
  close(item.direction,expected.axis);
  const advance=Math.min(.012,.25*item.radius);
  close(item.position,offset(expected.mouth,expected.axis,advance));
}
test('a slanted rolled tip is measured at the exit across angles, densities and diameters',()=>{
  for(const shape of [
    {x:.03,tilt:0,n:8}, {x:-.37,tilt:.49,n:8,slash:.72},
    {x:.41,tilt:.58,n:16,r:.051,depth:.185},
    {x:.23,tilt:1.03,n:12,r:.026,depth:.112}
  ]){
    const part=mesh(),expected=pipe(part,shape);
    const report=O.resolve(car(part));
    assert.equal(report.items.length,1);
    const [item]=report.items;
    check(item,expected);
    assert.equal(item.reason,'bore');
    assert.equal(item.confidence,'medium');
  }
});
test('one material can contain mirrored pipes, with a separate measurement for each tip',()=>{
  const part=mesh(),right=pipe(part,{x:.47}),left=pipe(part,{x:-.47});
  const before=JSON.stringify(part),report=O.resolve(car(part));
  assert.deepEqual(report.items.map(q=>q.name),['exhaust','exhaust_2']);
  for(const [i,expected] of [left,right].entries()){
    check(report.items[i],expected);
    assert.equal(report.items[i].reason,'bore-pair');
    assert.equal(report.items[i].confidence,'high');
  }
  assert.equal(JSON.stringify(part),before);
  assert.deepEqual(O.detect(car(part)),report.items);
  O.recheck(report,[part,obstruction(left)]);
  assert.equal(report.items.length,1);
  assert.equal(report.items[0].name,'exhaust');
  assert.equal(report.items[0].reason,'bore');
  assert.equal(report.items[0].confidence,'medium');
  check(report.items[0],right);
});
test('a blocked lip, shield or peripheral obstruction cannot create a phantom partner',()=>{
  const part=mesh(),left=pipe(part,{x:-.29}),right=pipe(part,{x:.29});
  for(const block of [obstruction(left,-.01), obstruction(left,.003),
    obstruction(left,.12), obstruction(left,.1,.016,.006)]){
    const report=O.resolve(car(part,block));
    assert.ok(report.skippedBlocked);
    assert.equal(report.items.length,1);
    assert.equal(report.items[0].reason,'bore');
    check(report.items[0],right);
  }
});
test('naming and manual overrides preserve their prior display and placement contracts',()=>{
  const part=mesh(),ref=pipe(part);
  const [named]=O.resolve(car({...part,name:'Exhaust'})).items;
  assert.equal(named.source,'named');assert.equal(named.reason,'named');
  close(named.direction,ref.axis);close(named.opening,ref.mouth);
  const custom={position:ref.mouth,direction:ref.axis,reason:'bore-pair',confidence:'high'};
  const report=O.resolve(car(part,obstruction(ref)),[custom]);
  assert.equal(report.mode,'manual');
  assert.deepEqual(report.items.map(p=>p.source),['manual']);
  assert.ok(report.items[0].blocked);
  close(report.items[0].position,ref.mouth);
  close(report.items[0].direction,ref.axis);
  for(const key of ['confidence','reason','opening','boreDepthMm'])assert.ok(!(key in report.items[0]));
  assert.deepEqual(O.resolve(car(part),[]).items,[]);
});

function ring(y,r,shape='round'){
  return Array.from({length:16},(_,i)=>{
    const t=i*Math.PI/8,x=Math.cos(t),z=Math.sin(t);
    const scale=shape==='square'?r/Math.max(Math.abs(x),Math.abs(z)):r;
    return [x*scale,y,z*scale-.35];
  });
}
test('two annular trim strips, an eyelet, and a square hitch receiver are not tailpipes',()=>{
  const trim=mesh(),eye=mesh(),hitch=mesh();
  for(const y of [-2.15,-2.01])strip(trim,ring(y,.047),ring(y,.052));
  strip(eye,ring(-2.15,.052),ring(-2.10,.052));
  strip(hitch,ring(-2.24,.037,'square'),ring(-2.02,.037,'square'));
  for(const p of [trim,eye,hitch])assert.deepEqual(O.detect(car(p)),[]);
});
test('normal parallel rings still establish a passage when there is real wall depth',()=>{
  const part=mesh();
  strip(part,ring(-2.15,.047),ring(-2.01,.047));
  const [item]=O.resolve(car(part)).items;
  assert.equal(item.source,'geometry');
  assert.equal(item.reason,'rings');
  close(item.position,[0,-2.152,-.35]);
  close(item.direction,[0,-1,0]);
});

// Optional in-memory export of a caller-provided paired, anonymous GLB.
if(process.env.OASIS_EXHAUST_FIXTURE)test('preview and all exported draw levels agree on both measured bores',async()=>{
  const bytes=require('node:fs').readFileSync(process.env.OASIS_EXHAUST_FIXTURE);
  const V=require('../native3/workshop.cjs'),A=require('../native3/assemble.cjs');
  const base={id:'anon_pipe_check',front:'+Z',cabin:'suv',rightHandDrive:false,scale:1,exhaustEffect:'sport'};
  const {model,grouping,bindings,reverseFaces}=V.model.groupModel(V.model.parse(bytes),base);
  const spec={...base,grouping,bindings,reverseFaces};
  const preview=A.vehicle({}, {...spec,geometryOnly:true},model).outlets;
  const {files,summary}=await A.build({bytes},spec);
  assert.deepEqual(preview.items,summary.outlets.items);
  assert.equal(summary.definitions.exhaustEffect,'sport');
  assert.equal(preview.items.length,2);
  for(const p of preview.items){
    assert.equal(p.reason,'bore-pair');assert.equal(p.confidence,'high');
    assert.ok(p.boreDepthMm>0&&!p.blocked);
  }
  for(const suffix of ['','_mid','_hi']){
    const file=files['models/'+spec.id+suffix+'.zft'];
    const result=O.verify(Uint8Array.from(file).buffer,summary.outlets,true);
    assert.equal(result.count,2);
    assert.ok(result.paths.length>=2&&result.paths.every(p=>!p.blocked));
  }
});
