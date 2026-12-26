'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {detect}=require('../native3/lamp-cluster-rear.cjs');
const {create}=require('../native3/lamp-context.cjs');
const F=require('../native3/lamp-fitted.cjs');
const bounds=[-1,-2.45,-.75,1,2.45,.75];
function sheet(id,parent,link,{x=0,y=-1.98,z=.07,w=.3,h=.06,u=.2,...extra}={}){
  return {id,parent,link,name:'Object',role:'玻璃',material:'Glass',alphaMode:'BLEND',alpha:1,imageIndex:3,
    positions:Float32Array.from([[-1,-1],[1,-1],[1,1],[-1,1]].flatMap(([a,b])=>[x+a*w/2,y,z+b*h/2])),
    indices:Uint32Array.of(0,1,2,0,2,3),uv:Float32Array.of(u,.5,u,.5,u,.5,u,.5),...extra};
}
function join(p,q){
  return {...p,positions:Float32Array.of(...p.positions,...q.positions),uv:Float32Array.of(...p.uv,...q.uv),
    indices:Uint32Array.of(...p.indices,...q.indices.map(j=>j+p.positions.length/3))};
}
function sides(){
  return ['l','r'].flatMap((side,i)=>{
    const x=i ? .65 : -.65,link='taillightcase_'+side;
    return [sheet('insert'+side,'Rear_Lights',link,{x}),
      sheet('shell'+side,'Rear_Light_Cover',link,{x,w:.38,h:.12,y:-2,u:.7})];
  });
}
function centre(opts={}){
  return [sheet('bar','Red_Light_Bar','chassis',{w:1.22,h:.02,z:.13,...opts}),
    sheet('shield','Tail_Light_Cover','chassis',{w:1.3,h:.04,z:.13,y:-2,u:.7})];
}
const sample=(_,u)=>u<.3?[220,5,10,255]:u<.6?[47,48,52,255]:u<.8?[110,110,110,175]:[255,180,10,255];
function run(parts,read=sample,box=bounds){
  // Only the ancestor node and damage membership identify these primitives.
  const nodes=[{name:'root',children:[]}],children=[],model={document:{nodes},parts:[]};
  for(const {id,link,parent} of parts){
    nodes[0].children.push(nodes.length);
    nodes.push({name:parent,children:[nodes.length+1]});
    model.parts.push({id,nodeIndex:nodes.length});
    nodes.push({name:'Object'});
    if(link!=='chassis')children.push({role:'lamp',ids:[id],name:link});
  }
  const scene={parts:parts.map(({parent,link,...p})=>link==='chassis'?{...p,link}:p),model,children,bounds:box};
  return detect(scene,{...create(scene),sample:read});
}
function verify(out,count=1){
  assert.deepEqual(Object.keys(out),['lr','rr']);
  for(const [key,opt] of Object.entries(out)){
    const s=key[0],f=opt.fit;
    assert.equal(opt.confidence,'high');
    assert.equal(opt.reason,'cluster');
    assert.equal(opt.link,'taillightcase_'+s);
    assert.equal(opt.id,'insert'+s);
    assert.equal(opt.lensId,'shell'+s);
    assert.equal(opt.sites.length,count);
    assert.equal(F.compareSource(f).length,count);
    assert(f.faces>0&&f.faces<=2000&&f.faces*3===f.indices.length);
    assert(f.normals.every((v,k)=>k%3!==1||v<0));
    assert.deepEqual(f.points,opt.sites.map(t=>t.q));
    assert(f.indices.some(j=>opt.q.every((v,k)=>v===f.positions[3*j+k])));
    assert.equal(F.measure(f.positions,f.indices).projectedMm2,f.projectedMm2);
  }
}
test('anonymous children use only the visible red UV patch of a shared atlas',()=>{
  const parts=sides();
  const grey=sheet('grey','Decor','chassis',{x:-.65,z:.116,h:.028,u:.44});
  parts[0]=join(join(parts[0],grey),parts[0]);
  const before=structuredClone(parts),out=run(parts);
  verify(out);
  assert.deepEqual(parts,before);
  assert.deepEqual(out.lr.fit,run(parts.slice().reverse()).lr.fit);
  for(const o of Object.values(out))assert.equal(o.fit.projectedMm2,18000);
  const moved=(v,k)=>v*.72+[.22,-.28,.16][k%3];
  verify(run(parts.map(p=>({...p,positions:p.positions.map(moved)})),sample,bounds.map(moved)));
});
test('untagged paired lamps with separate images require geometry, visibility and neutral covers',()=>{
  const parts=sides().map((p,i)=>({...p,parent:'Node',name:'Mesh',material:'',imageIndex:i+10}));
  verify(run(parts));
  verify(run(parts.map(p=>({...p,imageIndex:2}))));
  const alter=(index,props)=>parts.map((p,i)=>i===index?{...p,...props}:p);
  assert.deepEqual(run(alter(1,{positions:parts[1].positions.map((v,k)=>k%3===1?-2.34:v)})),{});
  assert.deepEqual(run(alter(3,{positions:parts[3].positions.map((v,k)=>k%3===1?-1.97:v)})),{});
  assert.deepEqual(run(alter(2,{positions:parts[2].positions.map((v,k)=>k%3===0?v+.05:v)})),{});
  assert.deepEqual(run(parts,(p,u)=>u<.3?sample(p,u):[205,80,20,170]),{});
  assert.deepEqual(run([...parts,{...parts[1],id:'ambiguous'}]),{});
  assert.deepEqual(run(alter(0,{link:'chassis'})),{});
  assert.deepEqual(run(alter(0,{parent:'RainLight'})),{});
});
test('lens clipping and nearer opaque geometry leave the real hole in the emitting area',()=>{
  const parts=sides();
  parts[1]=sheet('shelll','TailLightLens',parts[0].link,{x:-.65,y:-2,w:.24,h:.08,u:.7});
  const rib=sheet('rib','Bracket','chassis',{x:-.65,w:.04,h:.09,y:-2.1,role:'车身',alphaMode:'OPAQUE'});
  const out=run([...parts,rib]);
  verify(out);
  assert(Math.abs(out.lr.fit.projectedMm2-12000)<15);
  assert(Math.abs(out.lr.q[0]+.65)>.0199);
  assert.equal(out.rr.fit.projectedMm2,18000);
  const dark=sheet('hardware','Trim','chassis',{x:-.65,w:.4,h:.12,y:-2.05,u:.42});
  assert.deepEqual(run([...parts,dark]),{},'opaque shared texture under the glass role');
  assert.deepEqual(run([...parts,sheet('wall','Panel','chassis',{y:-2.06,w:1.9,h:.4,role:'车身',alphaMode:'OPAQUE'})]),{});
});
test('a continuous red strip on another parent is reported, never bound to a side',()=>{
  const signal=sheet('red','RainLight','brakelight_m',{z:-.25,w:.15});
  const out=run([...sides(),...centre(),signal]);
  verify(out);
  for(const o of Object.values(out)){
    assert.equal(o.separateBar,true);
    assert.equal(o.fit.projectedMm2,18000);
    assert(o.fit.positions.every((v,k)=>k%3!==0||Math.abs(v)>.49));
  }
  const [left,shield]=centre({x:-.35,w:.5}),[right]=centre({x:.35,w:.5});
  for(const pair of [[join(left,right),shield],centre({u:.5}),centre({y:-2.3}),centre({link:'brakelight_m'})])
    assert.equal(run([...sides(),...pair]).lr.separateBar,undefined);
});
test('same-mount mirror strips may join as separate cells without doubling coverage',()=>{
  const parts=sides();
  for(const side of ['l','r']){
    const x=side==='l'?-.24:.24,link='taillightcase_'+side;
    parts.push(sheet('band'+side,'Tail_Light_Bar',link,{w:.48,h:.02,x}),
      sheet('window'+side,'Tail_Light_Cover',link,{w:.48,h:.04,x,u:.7,y:-2}));
  }
  const out=run(parts);
  verify(out,2);
  for(const o of Object.values(out)){
    assert(o.sites.every(s=>s.link===o.link));
    assert.equal(o.fit.projectedMm2,27600);
  }
  const bars=run(parts.slice(4));
  for(const side of ['l','r']){
    const o=bars[side+'r'];
    assert.equal(o.id,'band'+side);
    assert.equal(o.link,'taillightcase_'+side);
    assert.equal(o.fit.projectedMm2,9600);
  }
});
test('reject absent, dark, amber, translucent or incoherent insert samples and false covers',()=>{
  for(const bad of [undefined,[45,47,50,255],[255,175,0,255],[230,0,0,128]]){
    assert.deepEqual(run(sides(),(p,u)=>u<.3?bad:sample(p,u)),{});
  }
  const tinted=sides().map((p,i)=>i%2?p:{...p,color:'#ff0000'});
  assert.deepEqual(run(tinted,(p,u)=>u<.3?[225,225,225,255]:sample(p,u)),{});
  for(const change of [{imageIndex:-1},{alphaMode:'MASK'},{coverRole:'exclude'},{coverRole:'housing'},
    {uv:null},{edit:{hidden:true}},{nativePaint:true},{link:'brakelight_m'},{link:'taillightcase_r'},
    {color:'#003333'},{indices:[0,2,1,0,3,2]},{indices:[0,1,77]},{positions:[NaN]}]){
    const parts=sides();
    Object.assign(parts[0],change);
    assert.deepEqual(run(parts),{},JSON.stringify(change));
  }
  const parts=sides();
  parts[0].uv[0]=.95;
  assert.deepEqual(run(parts),{});
  assert.deepEqual(run(sides(),(_,u)=>u<.3?[230,0,3,255]:[95,95,95,255]),{});
  assert.deepEqual(run(sides().slice(1)),{});
  assert.deepEqual(run(centre()),{});
});
test('no substitution of rear fog, rain, stop, reflector, turn, reversing, trim or whole shell',()=>{
  for(const parent of ['RainLight','CHMSL','Brake_Light','RearLight_Fog','TailLamp_StopLight','RearLight_Reflector',
    'TailLight_TurnSignal','RearLight_Reverse','RearLight_Emblem','RearLamp_Badge','WindowLight','MirrorLamp']){
    const parts=sides();
    parts[0].parent=parent;
    assert.deepEqual(run(parts),{},parent);
  }
  for(const props of [{x:.65},{x:-.2},{y:1.92},{z:-.52},{h:.58},{w:1.5}]){
    const parts=sides();
    parts[0]=sheet('insertl','TailLamp',parts[0].link,{x:-.65,...props});
    assert.deepEqual(run(parts),{});
  }
});
test('combined and separate controls preserve source footprints, with a bounded total face budget',()=>{
  const out=run(sides());
  for(const sharedBrake of [true,false]){
    const lamps={style:'surface',sharedBrake,points:{},sources:{},parents:{},surfaces:{},recognition:{},opticalCandidates:{}};
    for(const [key,o] of Object.entries(out))for(const mode of sharedBrake?['taillight']:['taillight','brakelight']){
      const k=mode+'_'+key[0];
      lamps.points[k]=o.fit.points;lamps.parents[k]=o.link;lamps.sources[k]='model';
      lamps.recognition[k]={id:o.id,optical:true};lamps.opticalCandidates[k]=o;
    }
    F.attach(lamps,{parts:[],bounds},{});
    F.verify(lamps,{});
    assert.equal(Object.values(lamps.opticalFaces).reduce((n,f)=>n+f.projectedMm2,0),36000);
  }
});
test('optional grouped GLB preserves matched physical mounts through the surface plan',
  {skip:!process.env.VW_REAR_CLUSTER_GLB},()=>{
    const D=require('../native3/vehicle.cjs'),{model:M}=require('../native3/workshop.cjs');
    const input=D.readInput(process.env.VW_REAR_CLUSTER_GLB);
    const base={id:'vi_rear_probe',front:process.env.VW_REAR_CLUSTER_FRONT||'+Z',cabin:process.env.VW_REAR_CLUSTER_CABIN||'coupe'};
    const {model,grouping,bindings,reverseFaces}=M.groupModel(M.parse(input.bytes),base);
    const spec={...base,grouping,bindings,reverseFaces,lampStyle:'surface',rearLampMode:'combined',
      lampSeparation:'auto',lampCovers:{mode:'assist'},lampTubes:'auto',drlSurface:'switched'};
    const m=D.vehicle(input,spec),scene={parts:m.parts,bounds:m.bounds,children:m.damageParts,model};
    const out=detect(scene),splitSpec={...spec,rearLampMode:'separate'};
    const split=D.vehicle(input,splitSpec).lamps;
    const triangles=f=>Array.from({length:f.faces},(_,i)=>f.positions.slice(9*i,9*i+9).join(','));
    assert.deepEqual(Object.keys(out),['lr','rr']);
    for(const [key,o] of Object.entries(out)){
      const name='taillight_'+key[0],f=m.lamps.opticalFaces[name];
      assert.equal(o.link,m.lamps.parents[name]);
      assert.equal(o.id,f.id);
      assert.equal(m.lamps.recognition[name].reason,'cluster');
      assert.equal(m.lamps.recognition[name].separateBar,o.separateBar);
      assert.deepEqual(f.sourceCells,F.compareSource(o.fit));
      assert.equal(f.faces,o.fit.faces);
      assert(f.faces<=2000);
      const whole=triangles(m.lamps.fills[name]),brake='brakelight_'+key[0];
      const both=[split.fills[name],split.fills[brake]].flatMap(triangles);
      assert.equal(new Set(whole).size,whole.length);
      assert.deepEqual(whole.sort(),both.sort());
    }
    assert(Object.values(m.lamps.fills).reduce((sum,f)=>sum+f.faces,0)<=12000);
    F.verify(m.lamps,spec);
    F.verify(split,splitSpec);
  });
