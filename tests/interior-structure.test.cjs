'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const M=require('../native3/workshop.cjs').model;

// The mesh is a single generic triangle soup. Identifiers below exist only
// in the oracle, never in attributes, object labels or GLB material names.
function fixture({side=1,front='+Z',scale=1,pan='bucket',wheel='ring',hub=true,tilt=.58,steps=64,
                  role='其他',alphaMode='OPAQUE',reverseOrder=false}={}){
  const triangles=[];
  function triangle(tag,a,b,c){triangles.push({tag,points:[a,b,c]})}
  function box(tag,x,y,z,w,h,l){
    const p=Array.from({length:8},(_,i)=>[x+(i&1 ? .5:-.5)*w,y+(i&2 ? .5:-.5)*h,z+(i&4 ? .5:-.5)*l]);
    for(const [a,b,c,d] of [[0,1,3,2],[5,4,6,7],[0,4,5,1],[3,7,6,2],[0,2,6,4],[5,7,3,1]]){
      triangle(tag,p[a],p[b],p[c]);triangle(tag,p[a],p[c],p[d]);
    }
  }
  const seat=(x,w,rear)=>{
    box('seat',x,rear ? .57:.51,rear?-1:-.24,w,.14,.44);
    if(pan!=='backless')box('back',x,rear ? .9:.86,rear?-1.27:-.49,w,.52,.135);
  };
  box('floor',0,.14,0,2,.28,5);
  box('roof',0,1.45,-.17,1.68,.1,2.15);
  box('mirrors',.93,.92,.6,.14,.09,.09);
  box('mirrors',-.93,.92,.6,.14,.09,.09);
  box('arms',.91,.69,-.49,.04,.04,.18);
  box('outside',0,.48,2.39,1.54,.115,.11);
  if(pan==='bench')seat(0,1.26,false);
  else {seat(.37,.54,false);seat(-.37,.54,false)}
  seat(0,1.26,true);
  box('dash',0,.81,.47,1.24,.16,.20);
  function assembly(x){
    const circle=(r,i)=>{
      const t=(i%steps)*2*Math.PI/steps;
      return [x+r*Math.cos(t),.9+r*Math.sin(t),.16+tilt*r*Math.sin(t)];
    };
    if(wheel!=='none')for(let i=0;i<steps;i++){
      if(wheel==='arc'&&i>steps*.65)break;
      const a=circle(.195,i),b=circle(.195,i+1);
      if(wheel==='disc')triangle('rim',a,b,circle(0,i));
      else if(wheel==='fan'){
        // A convex polygon can fill the centre with no centre vertex.
        if(i>0&&i<steps-1)triangle('rim',a,b,circle(.195,0));
      }
      else{
        const c=circle(.164,i+1),d=circle(.164,i);
        triangle('rim',a,b,c);triangle('rim',c,d,a);
      }
    }
    if(hub)box('hub',x,.9,.16,.11,.10,.032);
    box('spoke',x+.114,.9,.16,.115,.024,.02);
    box('spoke',x-.114,.9,.16,.115,.024,.02);
    box('shaft',x,.85,.302,.031,.036,.302);
  }
  assembly(.37*side);
  if(wheel==='double')assembly(-.37*side);
  // Interleave disconnected surfaces to exercise multiple original-index
  // spans. Duplicate every corner so connectivity cannot depend on UV seams.
  const ordered=reverseOrder?triangles.reverse():triangles.map((t,i)=>[t,(i*41)%127]).sort((a,b)=>a[1]-b[1]).map(t=>t[0]);
  const axis=([x,y,z])=>({'+Z':[x,y,z],'-Z':[-x,y,-z],'+X':[z,y,-x],'-X':[-z,y,x]})[front].map(c=>c*scale);
  const positions=Float32Array.from(ordered.flatMap(t=>t.points.flatMap(axis)));
  const bounds=M._space.transformPositions(positions),n=positions.length/3;
  const uv=Float32Array.from({length:n*2},(_,i)=>((i*17)%201)/201);
  const part={id:'n0p0',role,alphaMode,alpha:1,name:'',material:'',materialIndex:0,
    positions,bounds,indices:Uint32Array.from({length:n},(_,i)=>i),vertices:n,triangles:n/3,
    paintable:true,normals:Float32Array.from({length:3*n},(_,i)=>i%3===1?1:0),
    textures:{normal:{uv:uv.slice().reverse(),imageIndex:0}},uv};
  return {m:{parts:[part],vertices:n,triangles:n/3,bounds,document:{materials:[{}]}},
    tags:ordered.map(t=>t.tag),spec:{front,cabin:'coupe',rightHandDrive:side<0}};
}
const turn=new Set(['rim','spoke','hub']),fixed=new Set(['seat','back','dash','shaft']);
const inside=tag=>turn.has(tag)||fixed.has(tag);
function checkCase(options={},overrides={}){
  const {m,tags,spec}=fixture(options),src=m.parts[0];
  const result=M.groupModel(m,{...spec,...overrides}),{model,grouping,bindings}=result;
  const replay=M.restoreGroups(m,[],JSON.parse(JSON.stringify(grouping)));
  const active=overrides.rightHandDrive==null||spec.rightHandDrive===overrides.rightHandDrive;
  assert.equal(src.role,options.role??'其他');
  assert(src.paintable);
  assert.equal(model.triangles,tags.length);assert.equal(replay.triangles,tags.length);
  assert.equal(grouping.cabinSurfaceIds?.length,active?2:1);
  const role=new Map(grouping.groups.flatMap(g=>g.ids.map(id=>[id,g.key])));
  const seen=new Set();
  for(const p of model.parts){
    const saved=replay.parts.find(x=>x.id===p.id);
    assert.deepEqual(p.indices,saved.indices);
    assert.equal(saved.role,p.role);
    assert.equal(saved.paintable,p.paintable);
    for(let i=0;i<p.indices.length;i++){
      const local=p.indices[i],v=p._sourceVertices[local],tag=tags[Math.floor(v/3)];
      assert.equal(v%3,i%3);
      assert(!seen.has(v));seen.add(v);
      assert.equal(grouping.cabinSurfaceIds.includes(p.id),inside(tag),tag);
      assert.equal(p.role==='内饰',inside(tag),tag);
      if(inside(tag)){
        assert.equal(p.paintable,false);
        assert.equal(role.get(p.id),active&&turn.has(tag)?'steering':'interior',tag);
      }
      assert.equal(bindings[p.id]==='steeringwheel',active&&turn.has(tag),tag);
      for(const [from,to,width] of [[src.uv,p.uv,2],[src.normals,p.normals,3],[src.positions,p.positions,3],
        [src.textures.normal.uv,p.textures.normal.uv,2]])for(let j=0;j<width;j++)assert.equal(to[local*width+j],from[v*width+j]);
    }
  }
  assert.equal(seen.size,src.indices.length);
  return {m,result};
}
test('a single unnamed body supports bucket seats, a bench and off-centre controls on either driving side',()=>{
  checkCase();
  checkCase({pan:'bench',role:'车身',front:'+X',scale:10,side:-1,reverseOrder:true});
  checkCase({front:'-Z',scale:.01,side:-1});
  checkCase({front:'-X',side:1},{rightHandDrive:true});
});
test('a shallow steering rim in a dense primitive still provides local seat evidence',()=>{
  checkCase({tilt:.18,steps:84});
  checkCase({tilt:.18,steps:1024,reverseOrder:true});
});
test('a planar steering annulus with a solid central hub can be retained and split',()=>{
  checkCase({tilt:0,steps:40});
});
test('a shallow solid disk in an anonymous mixed shell must not be transformed into a steering wheel',()=>{
  for(const options of [{wheel:'disc',steps:128},{wheel:'fan',steps:4096,reverseOrder:true}]){
    const {m,spec}=fixture({...options,tilt:.18}),{grouping}=M.groupModel(m,spec);
    assert.equal(grouping.cabinSurfaceIds,undefined,JSON.stringify(options));
    assert(!grouping.groups.some(g=>g.key==='steering'),JSON.stringify(options));
  }
});
test('existing separate and named steering controls retain their original bindings',()=>{
  for(const name of ['','SteeringWheel']){
    const {m,spec,tags}=fixture({wheel:name?'disc':'ring',steps:128,tilt:.18});
    const [body,rim]=M.partitionFaces(m.parts[0],Uint8Array.from(tags,t=>Number(t==='rim')),2);
    rim.name=name;rim.id='n1p0';
    const {grouping,bindings}=M.groupModel({...m,parts:[body,rim]},spec);
    assert.equal(grouping.cabinSurfaceIds,undefined);
    assert.equal(bindings[rim.id],'steeringwheel');
    assert.equal(rim.role,'其他');
  }
});
test('confirming a mixed steering rim does not sever controls in other primitives',()=>{
  for(const tag of ['hub','spoke']){
    const {m,spec,tags}=fixture({steps:128,tilt:.18});
    const [body,control]=M.partitionFaces(m.parts[0],Uint8Array.from(tags,t=>Number(t===tag)),2);
    control.id='n1p0';
    const {grouping,bindings}=M.groupModel({...m,parts:[body,control]},spec);
    assert.equal(bindings[control.id],'steeringwheel',tag);
    assert.equal(grouping.cabinSurfaceIds?.length,tag==='hub'?undefined:2);
    assert(grouping.groups.find(g=>g.key==='steering').ids.length>=2);
  }
});
test('a missing, partial, solid or ambiguous rim cannot authorize an automatic cabin split',()=>{
  for(const options of [{hub:false},{wheel:'none'},{wheel:'disc',steps:128},{wheel:'arc'},{wheel:'double'},{pan:'backless'},{wheel:'fan'}]){
    const {m,spec}=fixture(options),{grouping}=M.groupModel(m,spec);
    assert.equal(grouping.cabinSurfaceIds,undefined,JSON.stringify(options));
    assert(!grouping.groups.some(g=>g.key==='steering'),JSON.stringify(options));
  }
});
test('explicit binding, paint intent, other owners and translucent source take precedence over structure',()=>{
  for(const [options,opt] of [
    [{},{bindings:{n0p0:'door_dside_f'}}],[{},{paintParts:{n0p0:false}}],[{},{paintParts:{n0p0:true}}],
    [{role:'车标'},{}],[{role:'玻璃'},{}],[{role:'车轮'},{}],[{alphaMode:'BLEND'},{}]
  ]){
    const {m,spec}=fixture(options);
    const {grouping,bindings,model}=M.groupModel(m,{...spec,...opt});
    assert.equal(grouping.cabinSurfaceIds,undefined,JSON.stringify([options,opt]));
    if(opt.bindings)assert(Object.values(bindings).every(link=>link==='door_dside_f'));
    assert(model.parts.every(p=>p.role!=='内饰'));
  }
  const {m,spec}=fixture(),{items,options}=M.groupItems(m,spec);
  const recover=(a=new Map(),d=new Map(),o=options)=>M.cabinStructure(items,o,a,d,spec);
  assert(recover().size>0);
  assert.equal(recover(undefined,undefined,{...options,linerCuts:new Map([[m.parts[0],[]]])}).size,0);
  const rim=items.find(x=>x.n===128);
  assert(rim);
  assert.equal(recover(new Map([[rim,'door_lf']])).size,0);
  assert.equal(recover(undefined,new Map([[rim,'lamp_lf']])).size,0);
  assert.equal(recover(undefined,undefined,{...options,point:undefined}).size,0);
  assert.equal(M.cabinStructure(items.filter(i=>i.d[1]<.52),options,new Map(),new Map(),spec).size,0);
});
test('manual regroup after replay supersedes the source cabin marker, incompatible markers are rejected',()=>{
  const {m,result:{grouping}}=checkCase();
  const snapshot=JSON.stringify(grouping),copy=()=>JSON.parse(snapshot);
  const change=copy(),old=change.groups.find(g=>g.key==='interior'),key=old.ids[0];
  change.groups=change.groups.filter(g=>g!==old);
  change.groups.find(g=>g.key==='body').ids.push(...old.ids);
  const restored=M.restoreGroups(m,[],change);
  const moved=restored.parts.find(p=>p.id===key);
  assert.equal(moved.role,m.parts[0].role);assert.equal(moved.paintable,m.parts[0].paintable);
  for(const make of [
    g=>g.cabinSurfaceIds.push(g.cabinSurfaceIds[0]),
    g=>g.cabinSurfaceIds.push('unknown-id'),
    g=>{g.auxiliaryDoorIds=[g.cabinSurfaceIds[0]]},
    g=>{g.cabinSurfaceIds=true}
  ]){
    const bad=copy();make(bad);
    assert.throws(()=>M.restoreGroups(m,[],bad),/大件归类/);
  }
  const legacy=copy();delete legacy.cabinSurfaceIds;
  assert(M.restoreGroups(m,[],legacy).parts.every(p=>p.role===m.parts[0].role));
  assert.deepEqual(JSON.parse(snapshot),grouping);
});
