'use strict';
// node tests/check-door-edges.cjs                         (synthetic)
// node tests/check-door-edges.cjs input.glb [--front +Z] [--cabin suv] [--right]
// Optional --appearance neutral|source|palette --color '#13253c' --material metal
// Build the four render layers in RAM. No game, garage or output path.
const assert=require('node:assert/strict'),{parseArgs}=require('node:util');
const V=require('../native3/workshop.cjs'),M=V.model;
const A=require('../native3/assemble.cjs'),D=require('../native3/vehicle.cjs');
const edges=require('../native3/door-edges.cjs'),appearance=require('../native3/appearance.cjs');
const atlas=require('../native3/atlas-shader.cjs'),{pack}=require('../native3/paint-damage.cjs');
const limits={base:[29000,54000],mid:[98000,175000],hi:[420000,740000]};
const expectedSelectors={matte:43,satin:7,metal:9};
const id='vi_door_edges_qa';
const point=(p,i)=>Array.from(p.slice(3*i,3*i+3));

// Add a second panel to a demo door. Witness a short strip between a
// source edge and the same edge on its translated copy. Supply the same
// faces twice with reversed winding to catch coincident backfaces.
function fixture(){
  const {read,write}=M._io,{doc,binary}=read(V.demo.create('addon'));
  const node=doc.nodes.find(n=>doc.meshes[n.mesh]?.primitives[0].extras?.vwRole==='车门');
  const copy=doc.nodes.push({...node,name:'Test inner panel',translation:[.08,0,0]})-1;
  doc.nodes.find(n=>n.children?.includes(doc.nodes.indexOf(node))).children.push(copy);
  const src={bytes:write(doc,[binary])},outer='n'+doc.nodes.indexOf(node)+'p0',innerId='n'+copy+'p0';
  const link='door_pside_f',spec={id,front:'+Z',bindings:{[outer]:link,[innerId]:link},closeDoorEdges:true};
  function plans(model){
    const [a,b]=[outer,innerId].map(key=>model.parts.find(p=>p.id===key));
    const [i,j]=a.indices;
    const positions=Float32Array.from([point(a.positions,i),point(a.positions,j),
      point(b.positions,j),point(b.positions,i)].flat());
    const plan={id:outer,innerId,edge:'rear',link,positions,indices:[0,1,2,2,3,0]};
    return [plan,{...plan,indices:[0,3,2,2,1,0]}];
  }
  return {src,spec,outer,innerId,plans};
}

// Compare the indexed, oriented triangles on disk with planner coordinates,
// independently of draw order, UV splits and consolidation by material.
function readback(layout,t,level,model,plans,spec){
  const info=t.appearance.doorEdges,{x,y}=info.tile,uv=pack((x+2)/2048,(y+2)/2048);
  const {convert}=D.coordinates(model.bounds,spec.front,spec.scale??1);
  const source=[];
  for(const p of plans)for(let i=0;i<p.indices.length;i+=3){
    const face=[0,1,2].map(j=>convert(point(p.positions,p.indices[i+j])));
    source.push({link:p.link,face});
  }
  const {gpu,levels}=layout,r=t.layers[level];
  assert.equal(levels.length,level==='mid'?2:1);
  assert.equal(r.doorEdges.triangles,source.length);
  assert.deepEqual(edges.verify(layout,t.bones,level,t.appearance,r.motion,t.lamps),r.doorEdges);
  let maxError=0,corrupt;
  for(const draws of levels){
    const todo=source.slice();
    for(const draw of draws){
      const {fields}=draw.vb,lane=fields[3],color=fields[1],joint=fields[8];
      if(!lane||gpu.getUint8(color.offset+3)!==info.selector)continue;
      const link=t.bones[gpu.getUint16(joint.offset,true)].name;
      const ids=V.native.fragment.indices(gpu,draw),q=V.native._preview.geometry(gpu,draw.vb).positions;
      for(let i=0;i<ids.length;i+=3){
        if(gpu.getUint32(lane.offset+4*ids[i],true)!==uv)continue;
        corrupt=color.offset+4*ids[i]+3;
        const abc=[0,1,2].map(j=>{
          const v=ids[i+j],k=3*v;
          assert.equal(gpu.getUint32(lane.offset+4*v,true),uv);
          assert(gpu.getUint16(fields[17].offset+8*v,true)<32768,'Rigid door edge');
          return [q[k],-q[k+2],q[k+1]];
        });
        const match=todo.findIndex(p=>p.link===link&&p.face.every((v,j)=>v.every((a,k)=>Math.abs(a-abc[j][k])<=.00014)));
        assert(match>=0,'Extra, reversed or displaced face on '+link);
        const [{face}]=todo.splice(match,1);
        face.forEach((p,j)=>p.forEach((a,k)=>{maxError=Math.max(maxError,Math.abs(a-abc[j][k]))}));
      }
    }
    assert.equal(todo.length,0,'Missing edge triangle in '+level);
  }
  // Mutate a copy of the decoded in-memory buffer only. The reader must
  // reject a corner incorrectly assigned to the primary paint channel.
  assert(Number.isInteger(corrupt));
  const previous=gpu.getUint8(corrupt);
  gpu.setUint8(corrupt,0);
  try{assert.throws(()=>edges.verify(layout,t.bones,level,t.appearance,r.motion,t.lamps))}
  finally{gpu.setUint8(corrupt,previous)}
  return Math.round(maxError*1e7)/1e4;
}

async function check(src,spec,model,plans,engine=A){
  const off=D.vehicle(src,{...spec,closeDoorEdges:false});
  const m=D.vehicle(src,spec);
  assert(!off.doorEdges&&m.doorEdges);
  assert.deepEqual(m.bones,off.bones);
  assert.deepEqual(m.doorFit,off.doorFit);
  assert.deepEqual(m.points,off.points);
  assert.deepEqual(m.parts.map(p=>[p.id,p.link,p.indices.length]),off.parts.map(p=>[p.id,p.link,p.indices.length]));
  assert(m.doorEdges.parts.every(p=>!p.paintable&&p.role==='内饰'&&p.link===m.bones[p.bone].name));
  const {summary:t,files}=await engine.build(src,spec);
  await appearance.validate(t,files);
  atlas.validateFinishes(t.appearance,t.definitions);
  const info=t.appearance.doorEdges;
  assert.equal(info.material,spec.doorEdgeMaterial??'matte');
  assert.equal(info.color,(spec.doorEdgeColor??'#000000').toLowerCase());
  assert.equal(info.selector,expectedSelectors[info.material]);
  assert.equal(info.panels.length,plans.length);
  assert.equal(t.sourceTriangles,off.parts.reduce((n,p)=>n+p.indices.length/3,0));
  assert(!Object.hasOwn(t.appearance.tiles,'@door-edges'));
  assert.equal(t.assignments.length,off.parts.length);
  assert(!t.assignments.some(p=>p.id.includes('@edge-')));
  assert(!t.appearance.paint?.ids.some(s=>s.includes('@edge-')));
  const tiers={};
  let reference;
  for(const [level,[faces,vertices]] of Object.entries(limits)){
    const r=t.layers[level];
    assert(r.trianglesPerLayer<=faces&&r.verticesPerLayer<=vertices);
    assert(r.doorEdges.layers.every(row=>Object.keys(row.counts).every(link=>r.motion[link].follows)));
    for(const row of r.doorEdges.layers){
      if(!reference)reference=row;
      assert.deepEqual(row,reference,'Different edge or damage contacts between layers');
    }
    const name=t.id+(level==='base'?'':'_'+level)+'.zft';
    const layout=V.native.fragment.layout(files['models/'+name].slice().buffer);
    const maxErrorMm=readback(layout,t,level,model,plans,spec);
    tiers[level]={layers:r.layers,faces:r.trianglesPerLayer,vertices:r.verticesPerLayer,maxErrorMm};
  }
  return {color:info.color,material:info.material,selector:info.selector,panels:plans.length,...reference,tiers};
}

async function synthetic(){
  const {src,spec,innerId,plans}=fixture(),model=M.parse(src.bytes),planner=M.doorEdgePlans;
  try{
    M.doorEdgePlans=()=>{throw Error('Unexpected call while disabled')};
    for(const value of [undefined,false,1,'true'])assert(!D.vehicle(src,{...spec,closeDoorEdges:value}).doorEdges);
    M.doorEdgePlans=()=>[];
    assert(!D.vehicle(src,spec).doorEdges);
    M.doorEdgePlans=plans;
    assert(!D.vehicle({...src,edits:{[innerId]:{offset:[.04,0,0]}}},spec).doorEdges);
    assert(!D.vehicle(src,{...spec,bindings:{...spec.bindings,[innerId]:'chassis'}}).doorEdges);
    assert.throws(()=>D.vehicle(src,{...spec,doorEdgeColor:'#fff'}));
    assert.throws(()=>D.vehicle(src,{...spec,doorEdgeMaterial:'unknown'}));
    const m=D.vehicle(src,spec);
    assert.throws(()=>edges.reduce(m.parts,undefined,m.doorEdges,1,1),/预算/);
    const expected=plans(model).slice(0,1),out=[];
    const bundle=require('../native3/browser.cjs').bundle();
    assert(bundle.includes('door-edges.cjs'));
    require('node:vm').runInThisContext(bundle);
    out.push(await check(src,{...spec,appearance:'source'},model,expected,V.native3engine));
    out.push(await check(src,{...spec,appearance:'neutral',doorEdgeColor:'#C0a060',doorEdgeMaterial:'satin'},model,expected));
    out.push(await check(src,{...spec,appearance:'palette',doorEdgeColor:'#324254',doorEdgeMaterial:'metal'},model,expected));
    return out;
  }finally{M.doorEdgePlans=planner}
}

async function main(){
  const file=process.argv[2];
  if(!file)return synthetic();
  assert(/\.glb$/i.test(file),'Expected a GLB');
  const {values:o}=parseArgs({args:process.argv.slice(3),options:{front:{type:'string'},cabin:{type:'string'},
    right:{type:'boolean'},appearance:{type:'string'},color:{type:'string'},material:{type:'string'}}});
  const src=D.readInput(file),original=M.parse(src.bytes);
  const settings={id,front:o.front??'+Z',cabin:o.cabin??'suv',rightHandDrive:!!o.right};
  const out=M.groupModel(original,settings);
  const spec={...settings,bindings:out.bindings,grouping:out.grouping,reverseFaces:out.reverseFaces,
    closeDoorEdges:true,appearance:o.appearance??'source',doorEdgeColor:o.color,doorEdgeMaterial:o.material};
  const plans=M.doorEdgePlans(out.model,spec);
  assert(plans.length,'No open, matching pair of door panels in this model');
  return check(src,spec,out.model,plans);
}
main().then(report=>console.log(JSON.stringify(report,null,2))).catch(error=>{console.error(error);process.exitCode=1});
