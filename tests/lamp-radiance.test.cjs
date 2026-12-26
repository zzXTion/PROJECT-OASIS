'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const V=require('../native3/workshop.cjs');
const stock=require('../native3/lamp-cells.json').cars;
const {cells}=require('../native3/lamp-cells.cjs');
const {levelsFile,readTier}=require('../tools/build-lamp-library.cjs');
const ordinaryControl=/^(?:(?:headlight(?:_hi)?|taillight|brakelight|reversinglight)_[lr]|indicator_[lr][fr])$/;

// Offline calibration. Measure the radial colour profile only on the
// ordinary addressed material of a confirmed stock chamber. No mesh, UV,
// original colour stream or station position is retained.
function profile(p,ix,values,faces,cell){
  const rows=[];
  for(const f of faces){
    const [a,b,c]=ix.slice(3*f,3*f+3).map(v=>3*v);
    const weight=Math.abs((p[b]-p[a])*(p[c+2]-p[a+2])-(p[b+2]-p[a+2])*(p[c]-p[a]));
    if(!weight)continue;
    for(const i of [a,b,c]){
      const sample=values[i/3];
      if(!sample||sample.index!==cell.index)continue;
      const d=((p[i]-cell.center[0])/cell.size[0])**2+((p[i+2]-cell.center[2])/cell.size[2])**2;
      rows.push({d,weight,word:sample.word});
    }
  }
  if(!rows.length)return;
  // Use the dominant class. Take weighted medians of the measured words
  // inside each equal-area quartile, never synthesize a new material ID.
  const weights=new Map();
  for(const {word,weight} of rows)weights.set(word>>>8,(weights.get(word>>>8)||0)+weight);
  const [[type,w]]=Array.from(weights).sort((a,b)=>b[1]-a[1]);
  const sorted=rows.filter(r=>r.word>>>8===type).sort((a,b)=>a.d-b.d);
  let start=0;
  const bands=[[],[],[],[]];
  for(const {word,weight} of sorted){
    const end=start+weight;
    for(const [j,band] of bands.entries()){
      const part=Math.min(end,w*(j+1)/4)-Math.max(start,w*j/4);
      if(part>0)band.push([word,part]);
    }
    start=end;
  }
  return [cell.index,...bands.map(band=>{
    let left=w/8;
    for(const [word,q] of band.sort((a,b)=>a[0]-b[0]))if((left-=q)<=0)return word;
    assert.fail('empty stock colour band');
  })];
}
function survey(game){
  const file=levelsFile(game),cars={};
  try{
    for(const [car,{groups}] of Object.entries(stock)){
      const buffer=readTier(file,car,2),{gpu,levels}=V.native.fragment.layout(buffer),{bones}=V.compiler.readRig(buffer);
      const meshes={},result=cars[car]={};
      for(const draw of levels[0]){
        const f=draw.vb.fields,j=f[8],addressed=draw.effect===0x03b27476;
        if(!j||![0x03b27476,0x29648098,0x59c1d684].includes(draw.effect))continue;
        const ix=V.native.fragment.indices(gpu,draw);
        let pos;
        for(const v of ix){
          const name=bones[gpu['getUint'+j.width*8](j.offset+v*j.width,true)]?.name;
          if(!ordinaryControl.test(name)||!groups[name]?.cells.length)continue;
          pos??=V.native._preview.geometry(gpu,draw.vb).positions;
          const m=meshes[name]??={p:[],ix:[],values:[]};
          m.ix.push(m.p.length/3);m.p.push(pos[3*v],-pos[3*v+2],pos[3*v+1]);
          const color=addressed&&f[13]?.format===38&&f[13].width===4&&gpu.getUint32(f[13].offset+4*v,true);
          const ordinary=(color&65535)===65535&&[1,2].includes(color>>>24)&&
            gpu.getUint8(f[1].offset+4*v+3)===11;
          m.values.push(ordinary?{index:draw.shader,word:color>>>16}:null);
        }
      }
      for(const [name,{p,ix,values}] of Object.entries(meshes)){
        const target=groups[name].cells,regions=cells(p,ix,'xz',{faces:true});
        assert.equal(regions.length,target.length,car+' '+name);
        for(const [i,r] of regions.entries()){
          const cell=target[i];
          assert(Math.abs(r.area-cell.area)<1e-9,car+' '+name+' chamber order');
          if(!cell.selectors[11]||!cell.size[0]||!cell.size[2])continue;
          const mask=profile(p,ix,values,r.faces,cell);
          if(mask)(result[name]??={})[i]=mask;
        }
      }
    }
  }finally{file.close()}
  return {version:1,cars};
}
if(process.argv.includes('--build')){
  const result=survey(process.env.VW_GAME);
  require('node:fs').writeFileSync(require('node:path').join(__dirname,'../native3/lamp-radiance.json'),JSON.stringify(result)+'\n');
  console.log('Measured lamp colours on',Object.keys(result.cars).length,'cars');
}else test('local hi models reproduce the optical colour profiles',{skip:!process.env.VW_GAME},()=>{
  assert.deepEqual(survey(process.env.VW_GAME),require('../native3/lamp-radiance.json'));
});

const R=require('../native3/lamp-radiance.cjs');
const D=require('../native3/drawing.cjs'),{Arena}=require('../native3/arena.cjs');
const rules=require('../native3/effects-common.cjs').applyCommon(require('../native3/effects.json'));
const name='headlight_l';
function donor(){
  for(const [car,groups] of Object.entries(require('../native3/lamp-radiance.json').cars)){
    for(const [id,row] of Object.entries(groups[name]??{}))if(new Set(row.slice(1)).size>=3){
      const donorIndex=Number(id),{index,selectors}=stock[car].groups[name].cells[donorIndex];
      return {car,source:name,index,donorIndex,selectors};
    }
  }
  assert.fail('no measured radial lamp profiles');
}
function panel(){
  const source=donor(),cells=[],power=[],p=[],ix=[],uv=[],n=[];
  for(let i=0;i<4;i++){
    const x=-.8+i%2*.1,z=Math.floor(i/2)*.1,q={...source,cell:i,center:[x,1.8,z],size:[.08,0,.04],
      gain:1,share:.25,halo:.25};
    cells.push(q);
    for(let j=0;j<=8;j++)for(let k=0;k<=8;k++){
      const v=p.length/3;
      p.push(x+(j-4)*.01,1.8,z+(k-4)*.005);n.push(0,1,0);uv.push(j/8,k/8);
      power.push(q);
      if(j&&k)ix.push(v,v-1,v-10,v-10,v-9,v);
    }
  }
  const fill={positions:Float32Array.from(p),normals:Float32Array.from(n),lampUV:Float32Array.from(uv),
    indices:Uint32Array.from(ix),stations:power.map(()=>0),points:[p.slice(0,3)],cellPower:power};
  return {cells,fill};
}
function encode(level='hi',change=()=>{}){
  const {cells,fill}=panel();
  change(cells,fill);
  const light=require('../native3/lamp-areas.cjs').section(name,fill,1,()=>4096);
  light.cellPower=fill.cellPower;light.surfaceUV='mapped';
  const bones=[{name:'chassis',position:[0,0,0],parent:-1},{name,parent:0,position:fill.points[0],lampControl:true}];
  for(const side of ['lf','rf','lr','rr'])bones.push({name:'wheel_'+side,parent:0,
    position:[side[0]==='l'?-.8:.8,side[1]==='f'?1.2:-1.2,-.2]});
  const a=new Arena(65536),cfg={id:'qa_radiance',bounds:[-1,-2,-.5,1,2,.6],bones,level};
  Object.assign(cfg,D.begin(a,cfg,rules));
  require('../native3/rig.cjs').writeRig(a,cfg);
  const {items:[part]}=D.batch(a,cfg,[light]);
  const {gpu,levels}=V.native.fragment.layout(a.pack()),vb=levels[0][0].vb;
  const lane=ch=>Array.from({length:vb.n*vb.fields[ch].width/4},(_,i)=>gpu.getUint32(vb.fields[ch].offset+i*4,true));
  return {gpu,vb,part,cells,lane};
}
test('four chambers reuse a measured profile and one shared halo station',()=>{
  const {cells,fill}=panel(),{positions:p,indices:ix,cellPower}=fill;
  const first=R.station(fill,cellPower);
  assert(ix.some(i=>first.every((x,k)=>p[3*i+k]===x)));
  for(const c of cells)c.halo=c.cell===3?.25:0;
  const moved=R.station(fill,cellPower);
  assert(ix.some(i=>cellPower[i]===cells[3]&&moved.every((x,k)=>p[3*i+k]===x)));
  assert.equal(R.station({...fill,points:[first,moved]},cellPower),undefined);
  cells[2].car=null;assert.equal(R.station(fill,cellPower),undefined);
});
test('binary colour mask follows area and halo allocations without changing UVs or addresses',()=>{
  const a=encode(),b=encode('hi',c=>{c[0].gain=.5;c[1].gain=1.5}),d=encode('hi',c=>{c[1].halo=.05});
  for(const k of [0,1,2,3,4,8,11,12,14,15,17]){
    assert.deepEqual(a.lane(k),b.lane(k));assert.deepEqual(a.lane(k),d.lane(k));
  }
  assert.deepEqual(new Set(a.lane(15)),new Set([0x20001000]));
  assert.notDeepEqual(a.lane(13),b.lane(13));assert.notDeepEqual(a.lane(13),d.lane(13));
  assert(a.lane(13).every((v,i)=>R.profile(name,a.part.cellPower[i]).slice(1).includes(v>>>16)));
  const verify=()=>R.verifyDraw(a.gpu,a.vb,a.part),report=()=>R.readback(a.gpu,a.vb,name,a.cells);
  verify();const original=report();assert(original.colors>=3);
  // Even a colour drawn from this same permitted palette must be
  // rejected if it replaces the wrong vertex.
  const [first,...rest]=a.lane(13);
  a.gpu.setUint32(a.vb.fields[13].offset,rest.find(x=>x!==first),true);
  assert.throws(verify,/cell colour/);assert.notEqual(report().crc32,original.crc32);
  a.gpu.setUint32(a.vb.fields[13].offset,0,true);
  assert.throws(verify,/cell colour/);assert.throws(report,/cell colour/);
});
test('unmatched chambers remain byte-identical alongside supported ones',()=>{
  const a=encode(),partial=encode('hi',rows=>{rows[0].car=null});
  const old=encode('hi',(_,f)=>delete f.cellPower);
  const measured=a.lane(13),legacy=old.lane(13);
  assert.deepEqual(partial.lane(13),measured.map((x,i)=>partial.part.cellPower[i].cell?x:legacy[i]));
  R.verifyDraw(partial.gpu,partial.vb,partial.part);
  assert(R.readback(partial.gpu,partial.vb,name,partial.cells).colors>1);
});
test('unknown donor, mismatched material and reduced tiers retain the legacy bytes',()=>{
  for(const level of ['hi','mid','base']){
    const baseline=encode(level,(_,f)=>delete f.cellPower);
    const fallback=encode(level,rows=>rows.forEach(c=>c.index=-1));
    assert.deepEqual(fallback.lane(13),baseline.lane(13));
    if(level!=='hi')assert.deepEqual(encode(level).lane(13),baseline.lane(13));
    else assert.deepEqual(encode(level,rows=>rows.forEach(c=>c.car=null)).lane(13),baseline.lane(13));
  }
});

// Optional end-to-end fixture. Its path, appearance and cell count are
// outside the matcher. Everything including the registration preview stays
// in memory. An arbitrary multi-aperture headlamp model can be used here.
test('local optical cluster preserves all silhouettes and assigns one address per matched chamber through export',
  {skip:!process.env.VW_CLUSTER_GLB},async t=>{
  const A=require('../native3/assemble.cjs'),vehicle=require('../native3/vehicle.cjs'),L=require('../native3/lamps.cjs');
  const input=vehicle.readInput(process.env.VW_CLUSTER_GLB);
  const args={id:'vi_radiance_test',cabin:'coupe',front:'+Z'};
  const {bindings,reverseFaces,grouping}=V.model.groupModel(V.model.parse(input.bytes),args);
  const run=await A.build(input,{...args,bindings,reverseFaces,grouping,appearance:'source',paintMode:'native',
    tires:'native',lampStyle:'surface',rearLampMode:'auto',lampSampling:'auto',lampSeparation:'auto',
    drlSurface:'switched',drlDensity:100,lampCovers:{mode:'assist'},lampTubes:'auto'});
  const s=JSON.parse(Buffer.from(run.files['report.json']));
  L.verifySettings(s.lamps,JSON.parse(Buffer.from(run.files['settings.json'])));
  const names=Object.keys(s.lamps.opticalFaces??{}).filter(k=>/^headlight_[lr]$/.test(k)&&
    s.lamps.match.groups[k]?.layers?.cells?.length>1);
  assert(names.length>0,'expected a matched multi-aperture group');
  for(const key of names){
    const rows=s.lamps.match.groups[key].layers.cells;
    assert.equal(s.lamps.opticalFaces[key].perCell,true);
    assert.equal(s.lamps.points[key].length,rows.length);
    assert.equal(rows.length,s.lamps.opticalFaces[key].cells);
    assert(Math.abs(rows.reduce((n,c)=>n+c.share,0)-1)<1e-7);
    assert(rows.reduce((n,c)=>n+c.halo,0)<=1+1e-7);
    const masks=s.layers.hi.lights.layers[0].colorMasks[key];
    assert(masks.some(m=>m.vertices>0&&m.colors>0));
    t.diagnostic(JSON.stringify({key,cells:rows.length,shares:rows.map(c=>c.share),masks}));
  }
  for(const level of ['hi','mid','base']){
    const file='models/'+s.id+(level==='base'?'':'_'+level)+'.zft';
    const layout=V.native.fragment.layout(Uint8Array.from(run.files[file]).buffer);
    const report=L.verify(layout,s.bones,s.lamps,level);
    assert.deepEqual(report,s.layers[level].lights);
    for(const layer of report.layers)for(const key of names){
      assert(layer.coverage[key].outlineMatch>=97);
      const n=s.lamps.points[key].length;
      assert.deepEqual(layer.coverage[key].diodes.map(x=>x.u),
        Array.from({length:n},(_,i)=>Math.round(Math.fround((i+.5)/n)*8192)));
    }
    t.diagnostic(level+' '+JSON.stringify(report.layers.map(l=>names.map(k=>l.coverage[k].outlineMatch))));
  }
  if(process.env.VW_GAME){
    const {report}=await require('../native3/registration.cjs').previewRegistration({game:process.env.VW_GAME,...run});
    assert.equal(report.id,args.id);assert.equal(report.installable,false);
  }
});
