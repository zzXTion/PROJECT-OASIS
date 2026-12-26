'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {detect}=require('../native3/lamp-evidence.cjs');

// Reuse the anonymous bowl and multicolour atlas without registering the old
// suite. Neither fixture includes model names or known lamp attachment IDs.
const examples=fs.readFileSync(require.resolve('./lamp-evidence-117.test.cjs'),'utf8');
const {front,rear,sheet,merge,bounds}=vm.runInNewContext(examples+'\n({front,rear,sheet,merge,bounds});',{
  require:id=>id==='node:test'?()=>{}:require(id),process:{env:{}},Buffer,Float32Array,Uint32Array
});
const close=(a,b,eps=1e-5)=>assert.ok(Math.abs(a-b)<eps,a+' != '+b);
function sourceProjection({positions:p},sign){
  assert.ok(p instanceof Float32Array&&p.length>0&&p.length%9===0&&p.every(Number.isFinite));
  let total=0;
  for(let i=0;i<p.length;i+=9){
    const area=sign*5e5*((p[i+5]-p[i+2])*(p[i+6]-p[i])-(p[i+3]-p[i])*(p[i+8]-p[i+2]));
    assert.ok(area>0);
    total+=area;
  }
  return total;
}
function check(optic,sign){
  const f=optic.fit;
  assert.ok(f&&f.faces>0&&f.faces<=500);
  assert.equal(optic.fit,f);
  assert.ok(!Object.keys(optic).includes('fit'));
  assert.ok(!Object.keys(f).includes('reference'));
  assert.equal(f.reference.length,optic.sites.length);
  close(f.reference.reduce((sum,r)=>sum+r.targetMm2,0),f.targetMm2,1+f.reference.length*.5);
  const visible=f.reference.reduce((sum,r)=>sum+sourceProjection(r,sign),0);
  assert.ok(visible<=f.targetMm2+1&&visible+1>=f.projectedMm2&&f.projectedMm2>=.99*visible-1);
  assert.equal(f.points.length,optic.sites.length);
  assert.equal(f.indices.length,3*f.faces);
  assert.equal(f.positions.length,9*f.faces);
  assert.equal(f.normals.length,f.positions.length);
  assert.equal(f.stations.length,f.indices.length);
  assert.equal(f.lampUV.length,2*f.indices.length);
  const sites=new Set();
  let area=0,projected=0;
  for(let j=0;j<f.indices.length;j+=3){
    const verts=[0,1,2].map(k=>{
      const i=f.indices[j+k];
      assert.equal(i,j+k);
      const station=f.stations[i],anchor=f.points[station];
      assert.equal(station,f.stations[j]);
      const q=Array.from(f.positions.slice(i*3,i*3+3));
      assert.ok(q.every(Number.isFinite));
      if(q.every((v,k)=>v===anchor[k]))sites.add(station);
      const n=f.normals.slice(i*3,i*3+3);
      close(Math.hypot(...n),1);
      assert.ok(n[1]*sign>0);
      const [u,v]=f.lampUV.slice(i*2,i*2+2);
      assert.ok(u>0&&u<1&&v>0&&v<1);
      close(u,.5+q[0]/9);close(v,.5-q[2]/9);
      return q;
    });
    const [a,b,c]=verts;
    const [x,y,z]=b.map((v,k)=>v-a[k]),[u,v,w]=c.map((v,k)=>v-a[k]);
    const dy=z*u-x*w;
    assert.ok(sign*dy>0,'degenerate or reversed emitted triangle');
    projected+=sign*dy*5e5;
    area+=Math.hypot(y*w-z*v,dy,x*v-y*u)*5e5;
  }
  assert.equal(sites.size,f.points.length);
  close(f.areaMm2,area,1);
  close(f.projectedMm2,projected,1);
  assert.ok(f.targetMm2>=f.projectedMm2);
  return f;
}
test('the aperture retains bowl depth, hides the opaque holder and preserves the glass',()=>{
  const parts=front();
  for(const x of [-.55,.55])parts.push(sheet('support'+x,x,2.04,.05,.021,.21));
  const snapshot=JSON.stringify(parts),found=detect({parts,bounds});
  for(const [key,x] of [['lf',-.55],['rf',.55]]){
    const f=check(found[key],1);
    assert.equal(f.points.length,1);
    assert.ok(f.projectedMm2<.92*f.targetMm2&&f.projectedMm2>.7*f.targetMm2);
    for(const p of [f.positions,f.reference[0].positions])for(let i=0;i<p.length;i+=9){
      const xx=[0,3,6].map(k=>p[i+k]-x);
      assert.ok(Math.min(...xx)>.01049||Math.max(...xx)<-.01049);
      for(const k of [1,4,7])assert.ok(p[i+k]>=1.96&&p[i+k]<2.04);
    }
  }
  assert.equal(JSON.stringify(parts),snapshot);
});
test('two red apertures retain independent uniform addresses without illuminating the white island',()=>{
  const data=rear(),found=detect(data,data.groups);
  for(const key of ['lr','rr']){
    const f=check(found[key],-1);
    assert.equal(f.points.length,2);
    close(f.projectedMm2,2*.12*.105*1e6,1);
    for(let i=0;i<f.stations.length;i++){
      const [x,y,z]=f.positions.slice(3*i,3*i+3);
      close(y,-2.101);
      assert.ok(Math.abs(Math.abs(x)-.63)<.06001);
      assert.ok(Math.abs(z-(f.stations[i]?-.1:.1))<.05251);
    }
    for(const [i,p] of f.points.entries()){
      close(p[2],i?-.1:.1);
      const r=f.reference[i];
      assert.equal(r.targetMm2,12600);
      assert.equal(r.positions.length,18,'two original triangles before inserting the control point');
      for(let j=0;j<r.positions.length;j+=3){
        close(r.positions[j+1],-2.101);
        close(Math.abs(r.positions[j+2]-p[2]),.0525);
      }
    }
    assert.ok(f.faces>4);
  }
});
test('masking one part of a lens removes only the covered polygon',()=>{
  const data=rear();
  data.parts.push(sheet('trim',-.68,-2.12,.1,.04,.12));
  const found=detect(data,data.groups),f=check(found.lr,-1);
  assert.equal(f.points.length,2);
  assert.ok(f.projectedMm2<.90*f.targetMm2&&f.projectedMm2>.84*f.targetMm2);
  assert.deepEqual(f.reference.map(r=>r.targetMm2),[12600,12600]);
  close(sourceProjection(f.reference[0],-1),(.09-.00005)*.105*1e6,1);
  close(sourceProjection(f.reference[1],-1),12600,1);
  for(let i=0;i<f.stations.length;i++)if(f.stations[i]===0)assert.ok(f.positions[3*i]>=-.66);
  const other=check(found.rr,-1);
  assert.equal(other.projectedMm2,other.targetMm2);
});
test('a narrow opaque rib across a rear centre preserves both cells and moves the control into clear red glass',()=>{
  for(const [w,h] of [[.002,.12],[.14,.002],[.021,.12]]){
    const data=rear();
    data.parts.push(sheet('rib',-.63,-2.13,.1,w,h));
    const pair=detect(data,data.groups);
    const left=check(pair.lr,-1),right=check(pair.rr,-1);
    for(const f of [left,right]){
      assert.equal(f.points.length,2);
      assert.equal(f.targetMm2,25200);
    }
    assert.equal(right.projectedMm2,25200);
    close(left.projectedMm2,25200-(w<h?(w+.0001)*.105:(h+.0001)*.12)*1e6,1);
    const axis=w<h?0:2,mid=axis===0?-.63:.1,half=Math.min(w,h)/2;
    for(const q of [pair.lr.q,left.points[0]])assert.ok(Math.abs(q[axis]-mid)>half);
    close(left.points[0][0],pair.lr.q[0]);close(left.points[0][2],pair.lr.q[2]);
    for(let i=0;i<left.reference[0].positions.length;i+=9){
      const dx=[0,3,6].map(j=>left.reference[0].positions[i+j+axis]-mid);
      assert.ok(Math.min(...dx)>half||Math.max(...dx)<-half);
    }
    close(pair.rr.q[0],.63);close(pair.rr.q[2],.1);
  }
});
test('a hidden centre with only edge slivers or no red evidence cannot promote a lamp',()=>{
  for(const width of [.115,.14,.002]){
    const data=rear();
    if(width===.002)delete data.model;
    data.parts.push(sheet('panel',-.63,-2.13,.1,width,.14));
    const pair=detect(data,data.groups);
    for(const key of ['lr','rr']){
      assert.equal(pair[key].sites.length,1);
      close(pair[key].q[2],-.1);
    }
  }
});
test('the per-cell reference survives trimming to the face quota and a change to the emitted mesh',()=>{
  const {fit}=require('../native3/lamp-aperture-fit.cjs');
  const piece=merge('pane',Array.from({length:250},(_,i)=>sheet('strip',(i+.5)/1000,-2,0,.001,.1)));
  const site={piece,b:[0,-2,-.05,.25,-2,.05],x:.1252,z:.01,d:-1};
  const f=fit([site],[],()=>true,()=>true);
  assert.ok(f&&f.faces<=500);
  const [r]=f.reference;
  assert.equal(r.positions.length,500*9);
  assert.equal(r.targetMm2,25000);
  close(sourceProjection(r,-1),25000,1);
  close(f.projectedMm2,24900,1);
  f.positions.fill(0);
  close(sourceProjection(r,-1),25000,1);
});
test('a missing texture cannot turn a weak optical hint into an emitting patch',()=>{
  const data=rear();
  delete data.model;
  const found=detect(data,data.groups);
  assert.equal(found.lr.confidence,'medium');
  assert.equal(found.lr.fit,undefined);
});

// Optional independent ray test against the final vehicle-space scene.
if(process.env.VW_EVIDENCE_GLB)test('all fitted vertices and centres have clear sight lines to the viewer',()=>{
  const V=require('../native3/workshop.cjs'),D=require('../native3/vehicle.cjs');
  const input=D.readInput(process.env.VW_EVIDENCE_GLB);
  const spec={id:'vi_optical_probe',front:process.env.VW_EVIDENCE_FRONT||'+Z',
    cabin:process.env.VW_EVIDENCE_CABIN||'suv',rightHandDrive:false};
  const {model,grouping,bindings,reverseFaces}=V.model.groupModel(V.model.parse(input.bytes),spec);
  const car=D.vehicle(input,{...spec,grouping,bindings,reverseFaces,lampStyle:'surface',
    lampSeparation:'auto',lampCovers:{mode:'assist'}});
  const optics=detect({...car,model});
  const opaque=car.parts.filter(p=>p.role!=='玻璃'&&p.alpha!==0&&p.coverRole!=='cover'&&p.alphaMode!=='BLEND');
  for(const key of ['lf','rf','lr','rr']){
    const sign=key.endsWith('f')?1:-1,f=check(optics[key],sign);
    assert.ok(f.projectedMm2>.35*f.targetMm2);
    const visible=point=>{
      const start=[point[0],point[1]-.00795*sign,point[2]];
      const hit=V.native.traceExhaust(opaque,{point:start,direction:[0,0,sign]},2);
      assert.equal(hit.distance,2,'occluded '+key+' at '+point+' by '+hit.hit);
    };
    for(let i=0;i<f.positions.length;i+=9){
      const tri=[0,3,6].map(j=>Array.from(f.positions.slice(i+j,i+j+3)));
      for(const p of tri)visible(p);
      visible(tri[0].map((v,k)=>(v+tri[1][k]+tri[2][k])/3));
    }
  }
});
