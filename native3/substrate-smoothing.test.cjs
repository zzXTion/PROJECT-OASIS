'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {smooth}=require('./substrate-smoothing.cjs');
function zone(kind='unknown',extra={}){
  const selector=({fabric:54,suede:54,leather:40,metal:9})[kind]??43;
  const known=kind!=='unknown';
  return {selector,alpha:'opaque',protected:!known,skip:known?undefined:'contrast',
    evidence:{kind:known?kind:'graphic',confidence:.93,keepGraphic:!known,rgb:known?[58,58,58]:[220,62,20]},
    base:{kind,selector,source:known?'classifier':'prior',confidence:known?.78:.1,
      reason:known?'woven-relief':'insufficient',pattern:{kind:known?'weave':'artwork',replaceable:false}},...extra};
}
// Each cell is a pair of triangles. A thin printed strip shares both of its
// long edges with backing panels. Vary source areas without changing topology.
function strip(widths=[2,.25,2],cells=[0,1,0],zones=[zone('fabric'),zone()]){
  const positions=[],indices=[],uv=[],groups=[];
  let x=0;
  for(let j=0;j<=widths.length;j++){
    positions.push(x,0,0,x,1,0);
    uv.push(x,0,x,1);
    if(j===widths.length)break;
    const a=j*2;
    indices.push(a,a+2,a+1,a+1,a+2,a+3);
    groups.push(cells[j],cells[j]);
    x+=widths[j];
  }
  const p={positions:Float32Array.from(positions),indices:Uint32Array.from(indices),
    textures:{base:{uv:Float32Array.from(uv)}}};
  return {p,groups:Uint32Array.from(groups),zones};
}
function run({p,groups,zones}){
  const before=structuredClone({p,groups,zones});
  const result=smooth(p,groups,zones);
  assert.deepEqual({p,groups,zones},before);
  assert.equal(result.length,zones.length);
  return result;
}
function unchanged(f){
  run(f).forEach((b,i)=>assert.equal(b,f.zones[i].base));
}
test('printed triangles inherit a continuous backing while preserving every detail and the original inference',()=>{
  const f=strip(),[donor,backing]=run(f);
  assert.equal(donor,f.zones[0].base);
  assert.equal(backing.kind,'fabric');assert.equal(backing.selector,54);
  assert.equal(backing.reason,'continuous-substrate');
  assert.equal(backing.source,'continuity');
  assert.equal(backing.confidence,.78);
  assert.deepEqual(backing.pattern,{kind:'artwork',replaceable:false});
  assert.equal(backing.continuity.original,f.zones[1].base);
  assert.deepEqual(backing.continuity.donorZones,[0]);
  assert.equal(backing.continuity.sharedEdges,2);
  assert.equal(backing.continuity.patches,1);
  assert(Math.abs(backing.continuity.minSupport-4/4.25)<1e-8);
  f.zones[1].base=backing;
  unchanged(f);
});
test('near coplanar strips use geometric area despite subdivisions, arbitrary units and vertex colours',()=>{
  const f=strip([10,.1,.1,.1,.1],[0,1,1,1,1],[zone('leather'),zone()]);
  f.zones[1].skip='vertex-color';
  f.p.cabinVertexColor=new Float32Array(4*f.p.positions.length/3).fill(.3);
  f.p.positions[8]=.02;f.p.positions[11]=.02;
  for(const s of [1,1e-5,1e8]){
    const q={...f.p,positions:f.p.positions.map(x=>x*s)};
    const b=run({...f,p:q})[1];
    assert.equal(b.kind,'leather');assert.equal(b.selector,40);
  }
  unchanged(strip([1,2,1]));
  unchanged(strip([.2,3,.2]));
});
test('only shared original edges transfer, never a duplicate endpoint pair, crease, vertex or non-manifold edge',()=>{
  for(const fault of ['duplicate','offset','crease','point','third','sameWinding','degenerate']){
    const f=strip([3,.1],[0,1]),p=f.p;
    const ix=Array.from(p.indices),v=Array.from(p.positions),uv=Array.from(p.textures.base.uv);
    if(fault==='duplicate'||fault==='offset'||fault==='point'){
      // Re-export boundary corners with their own indices and identical UVs.
      for(const old of fault==='point'?[3]:[2,3]){
        const fresh=v.length/3;
        v.push(v[old*3]+(fault==='offset'?.00001:0),v[old*3+1],0);
        uv.push(uv[old*2],uv[old*2+1]);
        for(let j=6;j<ix.length;j++)if(ix[j]===old)ix[j]=fresh;
      }
    }else if(fault==='crease')v[14]=v[17]=.2;
    else if(fault==='sameWinding')ix.splice(6,3,3,4,2);
    else if(fault==='degenerate')ix.splice(6,3,2,2,3);
    else{
      v.push(5,0,0);uv.push(5,0);ix.push(2,6,3);
      f.groups=Uint32Array.from([...f.groups,0]);
    }
    p.positions=v;p.indices=ix;p.textures.base.uv=uv;
    unchanged(f);
  }
});
test('a folded UV chart in any texture space blocks propagation',()=>{
  for(const slot of ['base','mr','normal','emission']){
    const f=strip([2,.1],[0,1]),uv=f.p.textures.base.uv.slice();
    uv[8]=uv[10]=1.9;
    f.p.textures[slot]={uv};
    unchanged(f);
  }
  const f=strip();
  f.p.textures.base.uv.fill(.25);
  assert.equal(run(f)[1].kind,'fabric');
  delete f.p.textures;
  assert.equal(run(f)[1].kind,'fabric');
});
test('each disconnected patch needs a matching local majority, an isolated island prevents a blanket change',()=>{
  const f=strip([5,.2,5,.2],[0,1,0,1]);
  assert.equal(run(f)[1].continuity.patches,2);
  const p=f.p;
  p.positions=[...p.positions,20,0,0,21,0,0,21,1,0];
  p.textures.base.uv=[...p.textures.base.uv,20,0,21,0,21,1];
  p.indices=[...p.indices,10,11,12];f.groups=[...f.groups,1];
  unchanged(f);
});
test('explicit decisions and dissimilar material response cannot be voted away',()=>{
  for(const kind of ['suede','leather','metal','plastic','wood','lacquer','carbon']){
    const z=[zone('fabric'),zone(),zone(kind)];
    unchanged(strip([10,.25,.01],[0,1,2],z));
    unchanged(strip(undefined,undefined,[zone('fabric'),zone(kind)]));
  }
  for(const feature of ['metallic','roughness']){
    const f=strip();
    for(const [i,z] of f.zones.entries()){
      z.evidence[feature+'Known']=true;
      z.evidence[feature]=i?.45:.12;
    }
    unchanged(f);
  }
  const f=strip();
  f.zones[1].evidence.evidence={risk:'unverified-metal'};
  unchanged(f);
});
test('manual edits, true alpha, light, protected missing data and weak guesses are barriers',()=>{
  for(const skip of ['manual','artwork','capacity','missing-alpha','missing-texture','transmission','trim','zero-area']){
    const f=strip();f.zones[1].skip=skip;unchanged(f);
  }
  for(const alpha of ['unknown','blend','mask']){
    const f=strip();f.zones[1].alpha=alpha;unchanged(f);
  }
  for(const change of [{cabinEdit:{color:'#123456'}},{cabinEdit:{cabinFinish:'metal'}},{emblem:true},{cabinGraphic:{}}]){
    const f=strip();Object.assign(f.p,change);unchanged(f);
  }
  for(const change of [{source:'prior'},{source:'manual'},{source:'continuity'},{confidence:.3}]){
    const f=strip();Object.assign(f.zones[0].base,change);unchanged(f);
  }
  const f=strip();f.zones[1].prior=57;unchanged(f);
});
test('no propagation across an intervening unknown zone without a direct edge to a confirmed surface',()=>{
  const f=strip([10,.2,.1],[0,1,2],[zone('fabric'),zone(),zone()]);
  const out=run(f);
  assert.equal(out[1].kind,'fabric');
  assert.equal(out[2],f.zones[2].base);
});
test('donors must agree on kind as well as the numeric selector across different islands',()=>{
  const f=strip([5,.1,.1,.1,5],[0,1,2,1,3],
    [zone('fabric'),zone(),zone('unknown',{alpha:'mask'}),zone('suede')]);
  unchanged(f);
  f.zones[3]=zone('fabric');
  const b=run(f)[1];
  assert.deepEqual(b.continuity.donorZones,[0,3]);
  assert.equal(b.continuity.patches,2);
});
