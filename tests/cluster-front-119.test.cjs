'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {deflateSync,crc32}=require('node:zlib');
const {create}=require('../native3/lamp-context.cjs');
const {detect}=require('../native3/lamp-cluster-front.cjs');
const {compareSource}=require('../native3/lamp-fitted.cjs');

// The four texels are the front cover, a projector, an opaque socket and
// amber glass. One material on one primitive can contain all four.
function atlas(){
  function chunk(tag,data){
    const out=Buffer.alloc(data.length+12);
    out.writeUInt32BE(data.length,0);out.write(tag,4);data.copy(out,8);
    out.writeUInt32BE(crc32(out.subarray(4,out.length-4)),out.length-4);return out;
  }
  const header=Buffer.alloc(13);header.writeUInt32BE(4,0);header.writeUInt32BE(1,4);
  header[8]=8;header[9]=6;
  const row=Buffer.from([0,104,104,104,60,120,120,130,85,30,30,30,255,241,100,20,89]);
  const binary=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(row)),chunk('IEND',Buffer.alloc(0))]);
  return {document:{images:[{bufferView:0,mimeType:'image/png'}],bufferViews:[{byteLength:binary.length}]},
    _source:{binary}};
}
function assembly({count=3,sag=.012,back=true,cap=true,screen=0,texel=1,steps=24,depth=2,fold=false}={}){
  const parts=[],children=[];
  for(const sign of [-1,1]){
    const x=sign*.55,width=count*.073+.05,positions=[],indices=[],uv=[];
    function point(x,y,z,t){
      uv.push((t+.5)/4,.5);positions.push(x,y,z);return positions.length/3-1;
    }
    function sheet(cx,y,cz,w,h,t){
      const i=point(cx-w/2,y,cz-h/2,t);
      point(cx+w/2,y,cz-h/2,t);point(cx+w/2,y,cz+h/2,t);point(cx-w/2,y,cz+h/2,t);
      indices.push(i,i+2,i+1,i,i+3,i+2);
    }
    if(cap)sheet(x,depth,0,width,.14,0);
    if(back)sheet(x,1.82,0,width,.14,2);
    // A thin decorative insert above the row, under the same outer glass.
    sheet(x,1.9,.049,.036,.028,1);
    for(let i=0;i<count;i++){
      const cx=x+sign*.073*(i-(count-1)/2);
      const centre=point(cx,1.85+sag,0,texel);
      for(let j=0;j<steps;j++){
        const a=2*Math.PI*j/steps;
        point(cx+.026*Math.cos(a),1.85,.024*Math.sin(a),texel);
        indices.push(centre,centre+1+(j+1)%steps,centre+1+j);
      }
      if(fold){
        const behind=point(cx,1.84,0,texel);
        for(let j=0;j<steps/4;j++)indices.push(behind,centre+2+j,centre+1+j);
      }
      if(sign<0&&i===0&&screen)sheet(cx,1.96,0,screen,.075,2);
    }
    const id='p'+parts.length;
    parts.push({id,material:'',name:'',alphaMode:'BLEND',imageIndex:0,alpha:1,
      positions:Float32Array.from(positions),indices:Uint32Array.from(indices),uv:Float32Array.from(uv)});
    children.push({name:'headlightcase_'+(sign<0?'lf':'rf'),role:'lamp',ids:[id]});
  }
  return {parts,children,bounds:[-1,-2.3,-.8,1,2.3,.8],model:atlas()};
}
const run=m=>detect(m,create(m));
function check(m,count){
  const optics=run(m);
  for(const key of ['lf','rf']){
    const o=optics[key];
    assert.ok(o,'missing '+key);
    assert.equal(o.reason,'cluster');assert.equal(o.confidence,'high');
    assert.equal(o.link,'headlightcase_'+key);
    assert.equal(o.sites.length,count);assert.equal(o.fit.reference.length,count);
    assert.ok(o.fit.faces>0&&o.fit.faces<=2000);
    assert.ok(!Object.keys(o).includes('fit'));
    const quality=compareSource(o.fit);
    assert.equal(quality.length,count);
    for(const c of quality){
      assert.ok(c.outlineMatch>=97);
      assert.ok(Math.abs(c.emittedMm2-c.visibleMm2)<=Math.max(1,c.visibleMm2*.02));
    }
    for(const [i,s] of o.sites.entries()){
      assert.equal(s.link,o.link);assert.ok(s.id&&s.lensId);
      assert.ok(s.q[1]>o.fit.points[i][1]);
      assert.equal(s.q[0],o.fit.points[i][0]);assert.equal(s.q[2],o.fit.points[i][2]);
    }
  }
  return optics;
}
test('anonymous shared material provides mirrored arrays of different sizes, with no shell emission',()=>{
  for(const count of [2,3,5]){
    const m=assembly({count}),snapshot=structuredClone(m.parts),o=check(m,count);
    assert.deepEqual(m.parts,snapshot);
    for(const {fit} of Object.values(o)){
      assert.ok(fit.reference.every(r=>r.positions.length===24*9));
      assert.ok(fit.faces>=count*24&&fit.faces<=count*26);
      for(let i=0;i<fit.positions.length;i+=3){
        assert.ok(fit.positions[i+1]>1.85&&fit.positions[i+1]<1.864);
        assert.ok(Math.abs(fit.positions[i+2])<.025);
      }
    }
    for(const [i,p] of m.parts.entries())Object.assign(p,{name:'mesh '+i,material:'random '+i,link:m.children[i].name});
    m.children=[];
    const again=check(m,count);
    assert.deepEqual(again.lf.fit.positions,o.lf.fit.positions);
  }
});
test('a local opaque rib excludes just its footprint, including the control point',()=>{
  const m=assembly({screen:.005}),o=check(m,3);
  const centre=-.55+.073;
  assert.ok(o.lf.fit.projectedMm2<o.rf.fit.projectedMm2);
  for(const p of o.lf.sites)assert.ok(Math.abs(p.q[0]-centre)>.0025);
  const v=o.lf.fit.positions;
  for(let i=0;i<v.length;i+=9){
    const xs=[v[i],v[i+3],v[i+6]];
    assert.ok(Math.min(...xs)>centre+.0025||Math.max(...xs)<centre-.0025);
  }
});
test('overlapping front-facing folds in a projector lens do not double the visible area',()=>{
  const {lf}=check(assembly({fold:true}),3),basic=check(assembly(),3).lf;
  assert.ok(lf.fit.targetMm2>basic.fit.targetMm2*1.2);
  assert.ok(Math.abs(lf.fit.projectedMm2-basic.fit.projectedMm2)<basic.fit.projectedMm2*.01);
});
test('reject a lone projector, decorative panes, missing depth, opaque or amber cells and occlusion',()=>{
  for(const opts of [{count:1},{sag:0},{sag:-.01},{back:false},{cap:false},{depth:1.83},
    {texel:2},{texel:3},{screen:.07}])assert.deepEqual(run(assembly(opts)),{},JSON.stringify(opts));
  const noMap=assembly();delete noMap.model;
  assert.deepEqual(run(noMap),{});
  const excluded=assembly();excluded.parts[0].coverRole='exclude';
  assert.deepEqual(run(excluded),{});
  const asymmetric=assembly();asymmetric.parts.pop();
  assert.deepEqual(run(asymmetric),{});
});
test('dense arrays may borrow budget from simple projectors while respecting the side limit',()=>{
  const o=check(assembly({count:3,steps:256}),3);
  assert.ok(o.lf.fit.faces>=768&&o.lf.fit.faces<=774);
  assert.deepEqual(run(assembly({count:3,steps:800})),{});
});
if(process.env.VW_CLUSTER_GLB)test('grouped front optics match each visible source island',()=>{
  const V=require('../native3/workshop.cjs'),D=require('../native3/vehicle.cjs');
  const input=D.readInput(process.env.VW_CLUSTER_GLB);
  const spec={id:'vi_cluster_probe',front:process.env.VW_CLUSTER_FRONT||'+Z',
    cabin:process.env.VW_CLUSTER_CABIN||'coupe',rightHandDrive:false};
  const {model,grouping,bindings,reverseFaces}=V.model.groupModel(V.model.parse(input.bytes),spec);
  const car=D.vehicle(input,{...spec,grouping,bindings,reverseFaces,lampStyle:'surface',
    lampSeparation:'auto',lampCovers:{mode:'assist'}});
  const scene={...car,model},count=Number(process.env.VW_CLUSTER_CELLS||4);
  const pair=check(scene,count);
  for(const [key,o] of Object.entries(pair)){
    const name='headlight_'+key[0],meta=car.lamps.opticalFaces[name];
    assert.equal(car.lamps.recognition[name].reason,'cluster');
    assert.deepEqual(meta.sourceCells,compareSource(o.fit));
    const points=car.lamps.points[name];
    const anchor=points.find(p=>meta.origin[0]===p[0]&&meta.origin[2]===p[2]);
    assert.ok(anchor,'beam must remain aligned with the chosen cell');
    if(meta.perCell){
      assert.equal(meta.stations,count);
      assert.equal(points.length,count);
      for(const [i,{source}] of meta.addresses.entries())assert.deepEqual(points[i],o.fit.points[source]);
    }else assert.equal(points.length,1);
    assert.ok(meta.origin[1]>anchor[1]);
    assert.ok(o.fit.projectedMm2>.9*o.fit.targetMm2);
  }
  const anonymous=scene.parts.map(p=>({...p,name:'',material:'',member:''}));
  const again=check({...scene,parts:anonymous},count);
  for(const key of ['lf','rf'])assert.deepEqual(again[key].fit.positions,pair[key].fit.positions);
});
