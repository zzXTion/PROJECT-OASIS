'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const M=require('../native3/workshop.cjs').model;

// Coordinates in this synthetic fixture are vehicle-relative. Parts are
// packed as a soup with independent normals/UVs across every shared edge.
function scene(){
  const parts=[];
  function add(triangles,options={}){
    const n=triangles.length*3,positions=Float32Array.from(triangles.flat().flatMap(([x,y,z])=>[-x*2,z*1.65,y*4.8]));
    const p={name:'',material:'',alphaMode:'OPAQUE',alpha:1,role:'车身',...options,
      id:'n'+parts.length+'p0',triangles:n/3,vertices:n,positions,bounds:M._space.transformPositions(positions),
      normals:new Float32Array(n*3),uv:Float32Array.from({length:n*2},(_,i)=>i/(2*n)),
      indices:Uint32Array.from({length:n},(_,i)=>i)};
    parts.push(p);return p;
  }
  add([[[-.5,-.5,-.5],[.5,.5,-.5],[0,0,.5]]],{role:'底盘'});
  function run(options={}){
    const m={parts,bounds:[-1,-.825,-2.4,1,.825,2.4],document:{},
      vertices:parts.reduce((n,p)=>n+p.vertices,0),triangles:parts.reduce((n,p)=>n+p.triangles,0)};
    const {grouping,model,bindings}=M.groupModel(m,{front:'+Z',cabin:'sedan',...options});
    const saved=M.restoreGroups(m,[],JSON.parse(JSON.stringify(grouping)));
    assert.equal(m.triangles,saved.triangles);
    const owners=new Map(grouping.groups.flatMap(g=>g.ids.map(id=>[id,g.key])));
    const groups=p=>{
      const q=new Array(p.triangles).fill(owners.get(p.id)),cut=grouping.cuts.find(c=>c.id===p.id);
      for(const [i,spans] of (cut?.spans??[]).entries())for(let j=0;j<spans.length;j+=2){
        q.fill(owners.get(p.id+'g'+(i+1)),spans[j],spans[j]+spans[j+1]);
      }
      return q;
    };
    for(const p of model.parts){
      const q=saved.parts.find(x=>x.id===p.id);
      assert.deepEqual(q.indices,p.indices);assert.deepEqual(q.uv,p.uv);
    }
    return {groups,owner:p=>owners.get(p.id),bindings,model,grouping};
  }
  return {add,run};
}
const pane={role:'玻璃',alphaMode:'BLEND',alpha:.4};
function rect(fn,u0,u1,v0,v1,n=1){
  const faces=[];
  for(let k=0;k<n;k++){
    const a=u0+(u1-u0)*k/n,b=u0+(u1-u0)*(k+1)/n;
    faces.push([fn(a,v0),fn(b,v0),fn(b,v1)],[fn(b,v1),fn(a,v1),fn(a,v0)]);
  }
  return faces;
}
const side=x=>(y,z)=>[x,y,z],back=y=>(x,z)=>[x,y,z],top=z=>(x,y)=>[x,y,z];

test('full-height movable frames outrank thin gap strips of the same size, fixed quarters stay put',()=>{
  const {add,run}=scene(),pairs=[];
  for(const k of [-1,1]){
    const x=.405*k,q=side(x),w=side(.394*k);
    const trim=add([...rect(q,.01,.21,-.29,-.28),...rect(q,.01,.013,-.28,.41)]);
    const skin=add([...rect(q,.01,.21,-.29,.13,10),...rect(q,.01,.03,.13,.41),...rect(q,.19,.21,.13,.41)]);
    const glass=add(rect(w,.03,.19,.14,.398),pane),quarter=add(rect(w,-.15,-.005,.14,.38),pane);
    pairs.push({key:k<0?'door_lf':'door_rf',skin,trim,glass,quarter});
  }
  const {owner,groups}=run();
  for(const p of pairs){
    assert(groups(p.skin).every(t=>t===p.key));assert.equal(owner(p.glass),p.key);
    assert.equal(owner(p.quarter),'glass');
  }
  const manual=run({bindings:{[pairs[0].skin.id]:'chassis'}});
  assert.equal(manual.bindings[pairs[0].skin.id],'chassis');
  assert(!manual.groups(pairs[0].skin).some(g=>g.startsWith('door_')));
});
test('a point contact does not drag the rear quarter into a moving door, but a shared edge stays welded',()=>{
  for(const sharedEdge of [false,true]){
    const {add,run}=scene(),sides=[];
    for(const k of [-1,1]){
      const q=side(.4*k),skin=rect(q,-.236,-.024,-.29,.165,12);
      const outer=rect(q,-.445,-.236,-.29,sharedEdge ? .165:.42,10);
      sides.push({p:add([...skin,...outer]),n:skin.length,key:k<0?'door_lr':'door_rr'});
      add(rect(side(.375*k),-.22,-.03,.175,.38),pane);
    }
    const {groups}=run();
    for(const {p,n,key} of sides){
      assert.deepEqual(groups(p).slice(0,n),Array(n).fill(sharedEdge?'body':key));
      assert(groups(p).slice(n).every(g=>g==='body'));
    }
  }
});
test('a single anonymous surface is insufficient, a declared rear door retains its physical side',()=>{
  const {add,run}=scene();
  const q=add(rect(side(-.405),-.22,-.035,-.27,.165,10));
  add(rect(side(-.390),-.215,-.04,.17,.40),pane);
  assert.equal(run().owner(q),'body');
  q.name='door_dside_r.001';
  const r=run({rightHandDrive:true});
  assert.equal(r.owner(q),'door_lr');assert.equal(r.bindings[q.id],'door_pside_r');
});
test('the outer boot meets the rear pane, the shelf underneath remains fixed even if the lid is absent',()=>{
  const {add,run}=scene();
  const window=add(rect((x,y)=>[x,y,.17+(y+.36)*1.15],-.29,.29,-.36,-.17,12),pane);
  const shelf=add(rect(top(.15),-.38,.38,-.36,-.21,22));
  assert.equal(run().owner(shelf),'body');
  const lid=add(rect(top(.16),-.31,.31,-.488,-.359,20));
  const wing=add(rect(top(.27),-.285,.285,-.481,-.436,18));
  const r=run();
  assert.equal(r.owner(wing),'wing');
  assert.equal(r.owner(lid),'trunk');assert.equal(r.owner(window),'glass');assert.equal(r.owner(shelf),'body');
  assert.equal(run({bindings:{[lid.id]:'chassis'}}).owner(lid),'body');
});
test('a tall hatch surrounds separate breakable glass without moving the bumper or inner backing',()=>{
  const {add,run}=scene();
  const w=add(rect(back(-.455),-.25,.25,.14,.39,16),pane);
  const lid=add(rect(back(-.46),-.31,.31,-.1,.41,12));
  const inner=add(rect(back(-.45),-.34,.34,-.35,.39,20));
  const bumper=add(rect(back(-.49),-.42,.42,-.35,-.095,19));
  const lip=add(rect(top(.45),-.29,.29,-.472,-.428,18));
  const {owner}=run();
  assert.equal(owner(w),'glass');assert.equal(owner(lid),'trunk');
  assert.equal(owner(lip),'wing');
  assert.equal(owner(inner),'body');assert.equal(owner(bumper),'body');
});
test('a wide shelf under a windscreen cannot become a hood, and a manual link wins over geometry',()=>{
  const {add,run}=scene();
  add(rect((x,y)=>[x,y,.47-y],-.31,.31,.11,.32,10),pane);
  const shelf=add(rect(top(.12),-.39,.39,.165,.311,20));
  assert.equal(run().owner(shelf),'body');
  const skin=add(rect(top(.12),-.30,.30,.321,.46,20));
  assert.equal(run().owner(skin),'hood');
  const fixed=run({bindings:{[skin.id]:'chassis'}});
  assert.equal(fixed.owner(skin),'body');
  assert.equal(fixed.bindings[skin.id],'chassis');
});
test('a door-owned mirror lens retains lamp role, proximity alone and manual bindings cannot capture it',()=>{
  const {add,run}=scene();
  const door={name:'Door LF',role:'车门'},lamp={role:'车灯',name:'side repeater'};
  add(rect(side(-.39),-.02,.18,-.22,.16,20),door);
  const lens=add(rect((x,z)=>[x,.10+(z-.195)*.04,z],-.477,-.396,.195,.219,10),lamp);
  assert(!run().owner(lens).startsWith('door_'));
  add(rect(back(.10),-.49,-.385,.16,.255,10),door);
  const detached=add(rect(back(.105),-.47,-.40,.194,.215,8),lamp);
  const r=run();
  assert.equal(r.owner(lens),'door_lf');
  assert.equal(r.model.parts.find(p=>p.id===lens.id).role,'车灯');
  assert(!r.owner(detached).startsWith('door_'));
  assert(!run({bindings:{[lens.id]:'chassis'}}).owner(lens).startsWith('door_'));
});
