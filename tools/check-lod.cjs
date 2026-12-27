'use strict';

const fs=require('node:fs');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {unzipSync}=require('../vendor/fflate-0.8.2.js');
require('../src/native/01-fragment.js');
require('../src/native/02-preview.js');
require('../src/compiler/05-rig.js');
const {native,compiler}=globalThis.VW;
const {nondegenerate,makeTree,measure}=require('./lod-surface.cjs');

const MiB=1024*1024;
const faceSpan=2**18; // The native layout caps each draw at 2048 × 128 faces.
const targetFaceLimit=300000;
const pairBudget={nodes:2000000,triangles:2000000};
const tiers={base:['base'],mid:['mid-near','mid-far'],hi:['hi']};
const pairs=[['hi','mid-near'],['hi','mid-far'],['mid-near','mid-far'],
  ['mid-near','base'],['mid-far','base'],['hi','base']];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

function readBundle(file){
  const stat=fs.statSync(file);
  assert(stat.isFile()&&stat.size<=512*MiB,'Expected a build ZIP no larger than 512 MiB.');
  const seen=new Set();
  const models=unzipSync(fs.readFileSync(file),{filter(entry){
    if(!/^models\/[a-z0-9_]{1,52}\.zft$/.test(entry.name))return false;
    assert(seen.size<3&&!seen.has(entry.name)&&entry.originalSize>0&&entry.originalSize<=128*MiB,
      'Duplicate, extra or oversized native model entry.');
    seen.add(entry.name);
    return true;
  }});
  const names=Object.keys(models);
  const heads=names.filter(name=>name.endsWith('_hi.zft')&&models[name.slice(0,-7)+'.zft']);
  assert.equal(heads.length,1,'Expected one set of matching Base, Mid and Hi native models.');
  const base=heads[0].slice(0,-7);
  assert(names.length===3&&Object.hasOwn(models,base+'_mid.zft'),'Expected all three native model files.');
  return {model:base.slice(7),files:{base:models[base+'.zft'],mid:models[base+'_mid.zft'],hi:models[heads[0]]}};
}

function readTier(bytes,tier){
  const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
  const {gpu,levels}=native.fragment.layout(buffer),{bones}=compiler.readRig(buffer);
  const rig=sha(JSON.stringify(bones.map(({name,parent,local})=>[name,parent,local])));
  assert.equal(levels.length,tiers[tier].length,'Unexpected native layer count in '+tier+'.');
  return levels.map((level,i)=>{
    const groups=new Map(),draws=new Map();
    const summary={layer:tiers[tier][i],draws:level.length,packedFaces:0,indexPadding:0,zeroArea:0,knownFaces:0,
      unknown:{unsupportedJoint:0,mixedJoint:0,jointOutOfRange:0}};
    function address(id){
      return {draw:Math.floor(id/faceSpan),face:id%faceSpan};
    }
    function corners(id){
      const {draw,face}=address(id),{positions,indices}=draws.get(draw);
      return [0,1,2].map(j=>{
        const at=3*indices[3*face+j];
        return [positions[at],positions[at+1],positions[at+2]];
      });
    }
    for(const d of level){
      const indices=native.fragment.indices(gpu,d),count=indices.length/3;
      const f=d.vb.fields[8];
      summary.packedFaces+=d.ib.faces;
      summary.indexPadding+=d.ib.faces-count;
      if(f?.format!==0||![1,2].includes(f.width)){
        summary.unknown.unsupportedJoint+=count;
        continue;
      }
      const {positions}=native._preview.geometry(gpu,d.vb);
      draws.set(d.index,{positions,indices});
      const joint=f.width===1?i=>gpu.getUint8(f.offset+i):i=>gpu.getUint16(f.offset+i*2,true);
      for(let i=0;i<count;i++){
        const face=d.index*faceSpan+i;
        if(!nondegenerate(corners(face))){summary.zeroArea++;continue;}
        const a=joint(indices[3*i]),b=joint(indices[3*i+1]),c=joint(indices[3*i+2]);
        if(!bones[a]||!bones[b]||!bones[c]){summary.unknown.jointOutOfRange++;continue;}
        if(a!==b||a!==c){summary.unknown.mixedJoint++;continue;}
        const name=bones[a].name;
        if(!groups.has(name))groups.set(name,{faces:[],corners,address});
        groups.get(name).faces.push(face);
        summary.knownFaces++;
      }
    }
    const unknown=Object.values(summary.unknown).reduce((a,b)=>a+b,0);
    return {rig,summary,groups,unknown};
  });
}

function compare(layers,samples){
  const byName=new Map(layers.map(l=>[l.summary.layer,l]));
  const jobs=pairs.map(([from,to])=>({from:byName.get(from),to:byName.get(to),budget:{...pairBudget},
    result:{layers:[from,to],rigMatches:byName.get(from).rig===byName.get(to).rig,bones:[]}}));
  const names=[...new Set(layers.flatMap(l=>[...l.groups.keys()]))].sort();
  for(const name of names){
    const trees=new Map();
    function direction(src,dst,budget){
      if(dst.faces.length>targetFaceLimit)return {status:'target-face-limit'};
      if(!budget.nodes||!budget.triangles)return {status:'budget-exhausted',measuredSamples:0};
      if(!trees.has(dst))trees.set(dst,makeTree(dst));
      return measure(src,trees.get(dst),samples,budget);
    }
    for(const {from,to,budget,result} of jobs){
      const a=from.groups.get(name),b=to.groups.get(name);
      if(!a&&!b)continue;
      const row={bone:name,faces:[a?.faces.length??0,b?.faces.length??0]};
      if(!result.rigMatches)row.status='rig-mismatch';
      else if(!a||!b)row.status=(a?to:from).unknown?'unknown-on-other-layer':'missing-on-other-layer';
      else {
        row.status=from.unknown||to.unknown?'known-subsets':'matched';
        row.fromTo=direction(a,b,budget);
        row.toFrom=direction(b,a,budget);
      }
      result.bones.push(row);
    }
  }
  return jobs.map(({result})=>result);
}

function audit(file,{samples=128}={}){
  assert(Number.isInteger(samples)&&samples>=4&&samples<=2048,'Samples must be an integer from 4 to 2048.');
  const {model,files}=readBundle(file);
  const sha256=Object.fromEntries(Object.entries(files).map(([tier,bytes])=>[tier,sha(bytes)]));
  const layers=Object.entries(files).flatMap(([tier,bytes])=>readTier(bytes,tier));
  return {schema:1,model,sha256,
    method:{frame:'packed-rest-pose',group:'same decoded bone',units:'mm',samplesPerBonePerDirection:samples,
      targetFaceLimit,workPerLayerPair:pairBudget},
    layers:layers.map(l=>l.summary),comparisons:compare(layers,samples)};
}

module.exports={audit,readBundle};
if(require.main===module)try{
  const [file,flag,count,...extra]=process.argv.slice(2);
  const usage='Usage: node tools/check-lod.cjs <built.zip> [--samples N]';
  if(file==='--help'&&flag===undefined)console.log(usage);
  else{
    assert(file&&!file.startsWith('--')&&!extra.length&&(!flag||flag==='--samples'&&count!==undefined),usage);
    console.log(JSON.stringify(audit(file,{samples:count===undefined?undefined:Number(count)}),null,2));
  }
}catch(error){
  console.error(error.message);
  process.exitCode=1;
}
