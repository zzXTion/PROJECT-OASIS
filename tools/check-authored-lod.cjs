'use strict';

const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const V=require('../native3/workshop.cjs');
const E=require('../native3/assemble.cjs');
const {run}=require('../native3/independent.cjs');
const P=require('../native3/lod-panels.cjs');
const {unzipSync}=require('../vendor/fflate-0.8.2.js');

const allowance={base:[29000,54000],mid:[98000,175000],hi:[420000,740000]};

function fixture(){
  const parts=[];
  function addPart(name,color,quads){
    const positions=[],normals=[],indices=[];
    for(const [corners,normal] of quads){
      const n=positions.length/3;
      positions.push(...corners.flat());
      for(let i=0;i<corners.length;i++)normals.push(...normal);
      indices.push(...(corners.length===3?[n,n+1,n+2]:[n,n+1,n+2,n,n+2,n+3]));
    }
    parts.push({name,color,positions,normals,indices});
  }
  const silver=[.38,.46,.51,1],dark=[.06,.07,.08,1],orange=[.8,.31,.06,1];
  const a=[-.77,.30,-1.65],b=[.77,.30,-1.65],c=[.77,.30,1.65],d=[-.77,.30,1.65];
  const lift=([x,y,z])=>[x,y+.47,z];
  const [A,B,C,D]=[a,b,c,d].map(lift);
  addPart('Chassis',silver,[[[a,b,c,d],[0,-1,0]],[[A,D,C,B],[0,1,0]],[[a,A,B,b],[0,0,-1]],
    [[d,c,C,D],[0,0,1]],[[a,d,D,A],[-1,0,0]],[[b,B,C,c],[1,0,0]]]);
  const p=[[-.57,.83,.54],[-.57,.83,1.48],[.57,.83,1.48],[.57,.83,.54]],center=[0,.83,1.01];
  addPart('Bonnet',orange,p.map((v,i)=>[[v,p[(i+1)%4],center],[0,1,0]]));
  addPart('Roof',silver,[[[[-.48,1.32,-.42],[-.48,1.32,.45],[.48,1.32,.45],[.48,1.32,-.42]],[0,1,0]]]);
  for(const [name,x,z] of [['wheel_lf',.84,1.06],['wheel_rf',-.84,1.06],['wheel_lr',.84,-1.06],['wheel_rr',-.84,-1.06]]){
    const point=(side,angle)=>[x+side*.11,.32+.32*Math.cos(angle),z+.32*Math.sin(angle)];
    const quads=[];
    for(let i=0;i<18;i++){
      const low=i*Math.PI/9,high=(i+1)*Math.PI/9,mid=(low+high)/2;
      quads.push([[point(-1,low),point(1,low),point(1,high),point(-1,high)],[0,Math.cos(mid),Math.sin(mid)]]);
      quads.push([[[x-.11,.32,z],point(-1,high),point(-1,low)],[-1,0,0]]);
      quads.push([[[x+.11,.32,z],point(1,low),point(1,high)],[1,0,0]]);
    }
    addPart(name,dark,quads);
  }
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],materials:[],accessors:[],bufferViews:[],buffers:[{}]};
  const chunks=[];
  let length=0;
  function add(values,type,width){
    const index=width===1,bytes=Buffer.alloc(values.length*4);
    for(const [i,value] of values.entries()){
      if(index)bytes.writeUInt32LE(value,i*4);else bytes.writeFloatLE(value,i*4);
    }
    const bufferView=doc.bufferViews.push({buffer:0,byteOffset:length,byteLength:bytes.length})-1;
    chunks.push(bytes);length+=bytes.length;
    return doc.accessors.push({bufferView,componentType:index?5125:5126,count:values.length/width,type})-1;
  }
  for(const [i,p] of parts.entries()){
    const attributes={POSITION:add(p.positions,'VEC3',3),NORMAL:add(p.normals,'VEC3',3)};
    doc.meshes.push({primitives:[{attributes,indices:add(p.indices,'SCALAR',1),material:i}]});
    doc.materials.push({pbrMetallicRoughness:{baseColorFactor:p.color,metallicFactor:0,roughnessFactor:.75}});
    doc.nodes.push({mesh:i,name:p.name});doc.scenes[0].nodes.push(i);
  }
  doc.buffers[0].byteLength=length;
  const json=Buffer.from(JSON.stringify(doc)),padding=Buffer.alloc((4-json.length%4)%4,32);
  const binary=Buffer.concat(chunks),head=Buffer.alloc(12),jsonHead=Buffer.alloc(8),binHead=Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67);head.writeUInt32LE(2,4);head.writeUInt32LE(28+json.length+padding.length+binary.length,8);
  jsonHead.writeUInt32LE(json.length+padding.length);jsonHead.writeUInt32LE(0x4e4f534a,4);
  binHead.writeUInt32LE(binary.length);binHead.writeUInt32LE(0x004e4942,4);
  const bytes=Buffer.concat([head,jsonHead,json,padding,binHead,binary]);
  const spec={id:'lod_panel_test',front:'+Z',cabin:'coupe',appearance:'source',paintMode:'source',tires:'source'};
  spec.bindings=Object.fromEntries(parts.map((p,i)=>[`n${i}p0`,i>=3?p.name:'chassis']));
  return {bytes,spec};
}

async function manifest(bytes,spec){
  const panel=E.vehicle({bytes},spec).parts.find(p=>p.id==='n1p0');
  const corners=[0,1,4,7];
  const positions=corners.flatMap(i=>Array.from(panel.positions.slice(3*i,3*i+3)));
  const normals=corners.flatMap(i=>Array.from(panel.normals.slice(3*i,3*i+3)));
  return {version:1,sourceSha256:await V.io.digest(bytes),panels:[
    {level:'base',id:panel.id,positions,normals,indices:[0,1,2,0,2,3]},
    {level:'mid',id:panel.id,positions,normals,indices:[0,1,3,1,2,3]},
  ]};
}

function witness(bytes,entry){
  const layout=V.native.fragment.layout(Uint8Array.from(bytes).buffer);
  const position=value=>[value[0],value[2],-value[1]];
  const target=entry.indices.map(i=>position(entry.positions.slice(3*i,3*i+3)));
  return layout.levels.map(draws=>{
    const evidence=[];
    for(const draw of draws){
      if(layout.gpu.getUint16(draw.vb.fields[8].offset,true)!==0)continue;
      const ids=V.native.fragment.indices(layout.gpu,draw);
      const {positions:p}=V.native._preview.geometry(layout.gpu,draw.vb);
      for(let j=0;j<ids.length;j+=3){
        const actual=Array.from(ids.slice(j,j+3),k=>Array.from(p.slice(3*k,3*k+3)));
        for(let t=0;t<target.length;t+=3){
          if(target.slice(t,t+3).every((a,i)=>a.every((v,k)=>Math.abs(v-actual[i][k])<=.00014)))evidence.push(t/3);
        }
      }
    }
    return evidence.sort();
  });
}

test('the CLI writes requested Base and both Mid index streams and retains the normal Hi resource',async t=>{
  const {bytes,spec}=fixture(),panels=await manifest(bytes,spec);
  const control=await E.build({bytes},spec);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'oasis-lod-panels-'));
  const files=['model.glb','settings.json','panels.json','out.zip'].map(name=>path.join(dir,name));
  t.after(()=>{for(const file of files)if(fs.existsSync(file))fs.unlinkSync(file);fs.rmdirSync(dir);});
  const [input,config,sidecar,out]=files;
  fs.writeFileSync(input,bytes);fs.writeFileSync(config,JSON.stringify(spec));fs.writeFileSync(sidecar,JSON.stringify(panels));
  await run(['--input',input,'--config',config,'--lod-panels',sidecar,'--out',out]);
  const zip=unzipSync(fs.readFileSync(out)),report=JSON.parse(new TextDecoder().decode(zip['report.json']));
  assert.deepEqual(report.bones,JSON.parse(JSON.stringify(control.summary.bones)));
  assert.deepEqual(report.appearance,JSON.parse(JSON.stringify(control.summary.appearance)));
  assert.equal(report.authoredLodSource,panels.sourceSha256);
  assert(!Object.hasOwn(control.summary,'authoredLodSource'));
  for(const kind of ['color','normal']){
    const name=`badges/${spec.id}.${kind}.dgtex`;
    assert.deepEqual(zip[name],control.files[name]);
  }
  assert(!report.layers.hi.authoredPanels&&report.layers.base.authoredPanels.length===1&&report.layers.mid.authoredPanels.length===1);
  for(const level of ['base','mid'])assert.equal(report.layers[level].trianglesPerLayer,control.summary.layers[level].trianglesPerLayer-2);
  const suffix={base:'',mid:'_mid',hi:'_hi'};
  const resource=level=>`models/${spec.id}${suffix[level]}.zft`;
  assert.deepEqual(zip[resource('hi')],control.files[resource('hi')]);
  assert.deepEqual(witness(zip[resource('base')],panels.panels[0]),[[0,1]]);
  assert.deepEqual(witness(zip[resource('mid')],panels.panels[1]),[[0,1],[0,1]]);
  assert.deepEqual(witness(control.files[resource('base')],panels.panels[0]),[[]]);
});

test('invalid source, wheel ownership, repeated entries and degenerate triangles fail closed',async()=>{
  const {bytes,spec}=fixture(),sidecar=await manifest(bytes,spec),entry=sidecar.panels[0];
  const make=panels=>E.build({bytes,lodPanels:{...sidecar,panels}},spec);
  await assert.rejects(E.build({bytes,lodPanels:{...sidecar,sourceSha256:'0'.repeat(64)}},spec),/SHA-256 differs/);
  await assert.rejects(make([entry,entry]),/Duplicate LOD panel/);
  await assert.rejects(make([{...entry,id:'n3p0'}]),/opaque chassis exterior/);
  await assert.rejects(make([{...entry,indices:[0,1,1]}]),/Degenerate LOD panel/);
  await assert.rejects(make([{...entry,id:'n200p0'}]),/missing or ambiguous/);
});

test('a panel inherits its source tile and cannot use the budget reserved for other sections',async()=>{
  const positions=Float32Array.of(0,0,0,1,0,0,0,1,0),indices=Uint32Array.of(0,1,2);
  const normals=Float32Array.of(0,0,1,0,0,1,0,0,1),uv=Float32Array.of(.1,.2,.3,.4,.2,.5);
  const original={id:'n0p0',role:'前盖',link:'chassis',bone:0,alpha:1,alphaMode:'OPAQUE',positions,normals,indices,uv};
  const part={...original,sourceAtlas:true,badgeUV:Float32Array.of(.3,.4,.5,.6,.4,.7)};
  const tile={x:100,y:200,width:64,height:64,box:[0,0,1,1]},appearance={tiles:{n0p0:tile}};
  const bytes=new Uint8Array([1]),sourceSha256=await V.io.digest(bytes);
  const row={level:'base',id:'n0p0',positions:[...positions],normals:[...normals],indices:[...indices],uv:[...uv]};
  const lodPanels=await P.prepare({bytes,lodPanels:{version:1,sourceSha256,panels:[row]}},allowance);
  const m={originalParts:[original],lodPanels,appearance},fixed={...original,id:'n1p0'};
  assert.throws(()=>P.apply(m,'base',[part,fixed],[part,fixed],[2,5]),/assembled base budget/);
  const output=P.apply(m,'base',[part,fixed],[part,fixed],[2,6]);
  assert.equal(output.sections[1],fixed);
  assert.deepEqual(output.sections[0].badgeUV,require('../native3/source-colours.cjs').coordinates({positions,uv},tile));
  assert.equal(output.sections[0].uv,undefined);
  assert.equal(part.uv,uv);
  const outside={...row,uv:[1.25,...row.uv.slice(1)]};
  const changed=await P.prepare({bytes,lodPanels:{version:1,sourceSha256,panels:[outside]}},allowance);
  assert.throws(()=>P.apply({...m,lodPanels:changed},'base',[part],[part],[1,3]),/within the source tile domain/);
});
