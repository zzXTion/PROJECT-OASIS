'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const {MAX,detect,resolve,verify,blocked,blockedByPlate,recheck,reductionParts}=require('./outlets.cjs');
const {fixture}=require('./split-fixture.cjs');
const {build}=require('./assemble.cjs');
const V=require('./workshop.cjs');
const bounds=[-1,-2.3,-.7,1,2.3,.7],tip=[0,-2.2,-.22],rear=[0,-1,0];
const car=(...parts)=>({bounds,parts});
function mesh(name='Part'){
  return {name,positions:[],indices:[]};
}
// Deliberately duplicate positions across every seam and across different
// tubes in the same material. The detector must use the actual index buffer.
function tube(p,center=tip,r=.053,depth=.16,axis=1){
  function vertex(i,s){
    const t=i*2*Math.PI/20,q=center.slice();
    q[axis]+=(axis===1?1:-1)*s;
    q[(axis+1)%3]+=Math.cos(t)*r;
    q[(axis+2)%3]+=Math.sin(t)*r;
    p.indices.push(p.positions.length/3);
    p.positions.push(...q);
  }
  for(let i=0;i<20;i++){
    vertex(i,0);vertex(i+1,0);vertex(i,depth);
    vertex(i+1,0);vertex(i+1,depth);vertex(i,depth);
  }
  return p;
}
function cover(y){
  return {id:'shield',positions:[-.12,y,-.35,.12,y,-.35,0,y,-.08],indices:[0,1,2]};
}
function close(a,b){
  assert.equal(a.length,b.length);
  assert(a.every((v,i)=>Math.abs(v-b[i])<.00001),JSON.stringify({a,b}));
}

test('a pipe ancestor can recover a lone rear contour only with a deep open passage on that primitive',()=>{
  // The far end is beyond the matching distance, leaving one visible lip.
  const p=tube(mesh('Object'),tip,.053,.52);
  assert.equal(detect(car(p)).length,0);
  p.ancestorNames=['Object','Body-ExhaustSteel','Body'];
  const outlets=detect(car(p));
  assert.equal(outlets.length,1);
  assert.equal(outlets[0].source,'named');
  close(outlets[0].direction,rear);
  close(outlets[0].position,[0,tip[1]-.002,tip[2]]);
  assert.deepEqual(resolve(car(p),[]).items,[]);
  for(const depth of [0,.025,-.06])assert.equal(detect(car(p,cover(tip[1]+depth))).length,0);
  for(const name of ['Exhaust_Decoration','Dummy','Tow_Hook','Heat_Shield'])
    assert.equal(detect(car({...p,name})).length,0);
  const ring=tube(mesh('Object'),tip,.053,.013);
  ring.ancestorNames=p.ancestorNames;
  assert.equal(detect(car(ring)).length,0);
  assert.equal(detect(car(ring,{...p,ancestorNames:[]})).length,0);
});

test('stacked anonymous outlets survive welded seams and concentric trim',()=>{
  const p=mesh(),centres=[];
  for(const x of [-.36,.36])for(const z of [-.32,-.17]){
    const q=[x,-2.19,z];centres.push(q);
    tube(p,q);tube(p,q,.046);
  }
  p.positions.push(78,12,84);
  const m=car(p),before=JSON.stringify(m),auto=resolve(m);
  assert.equal(auto.mode,'auto');assert.deepEqual(auto.warnings,[]);
  assert.deepEqual(auto.items.map(p=>p.name),['exhaust','exhaust_2','exhaust_3','exhaust_4']);
  for(const item of auto.items){
    const index=centres.findIndex(q=>Math.hypot(q[0]-item.position[0],q[2]-item.position[2])<1e-5);
    assert(index>=0);centres.splice(index,1);
    assert.equal(item.source,'geometry');assert.equal(item.blocked,false);
    assert(item.radius>.052&&item.radius<.054);
    close(item.direction,rear);assert(Math.abs(item.position[1]+2.192)<1e-5);
  }
  assert.equal(JSON.stringify(m),before);
  assert.deepEqual(resolve(m,[]),{mode:'manual',items:[],warnings:[]});
  assert.deepEqual(resolve(m).items,auto.items);
});

test('mixed named, anonymous, side and upward outlets use their own axes',()=>{
  const list=detect(car(tube(mesh('Tail_pipe'),[-.6,-2.1,-.28]),
    tube(mesh(),[.6,-2.1,-.28]),tube(mesh(),[.99,.21,-.31],.055,.23,0),
    tube(mesh('排气管'),[0,-1.65,.55],.054,.15,2)));
  assert.equal(list.length,4);
  close(list[0].direction,rear);close(list[2].direction,rear);
  assert.equal(list[0].source,'named');assert.equal(list[2].source,'geometry');
  close(list[3].direction,[1,0,0]);close(list[1].direction,[0,0,1]);
});

test('mirrored side pipes with the same fore-aft position are two separate emitters',()=>{
  const right=tube(mesh(),[.99,.21,-.31],.055,.23,0);
  const left={...right,positions:right.positions.map((x,i)=>i%3?x:-x)};
  const list=detect(car(right,left));
  assert.equal(list.length,2);
  close(list[0].direction,[-1,0,0]);close(list[1].direction,[1,0,0]);
});

test('a raised slash cut follows the tube through the dark inner bore, not the upward lip normal',()=>{
  const bore=mesh('exhaust_hole'),shell=mesh('stainless'),angle=.46,s=Math.sin(angle),c=Math.cos(angle);
  const axis=[0,-c,s],start=[-.19,-1.93,.08],end=start.map((x,k)=>x+.16*axis[k]);
  function ring(p,t,d,slope){
    const y=.04*Math.sin(t),x=.04*Math.cos(t),z=d-slope*y;
    p.indices.push(p.positions.length/3);
    p.positions.push(start[0]+x,start[1]+s*y-c*z,start[2]+c*y+s*z);
  }
  for(const [p,from,to,slope] of [[bore,-.07,0,0],[shell,0,.16,1.08]]){
    for(let j=0;j<32;j++){
      const a=j*Math.PI/16,b=(j+1)*Math.PI/16;
      ring(p,a,from,0);ring(p,b,from,0);ring(p,b,to,slope);
      ring(p,a,from,0);ring(p,b,to,slope);ring(p,a,to,slope);
    }
  }
  const side=tube(mesh('Tail_pipe'),[.96,.1,-.2],.048,.19,0);
  const m=car(bore,shell,side),report=resolve(m);
  assert.equal(report.items.length,2);
  const [angled,lateral]=report.items;
  close(angled.direction,axis);close(angled.opening,end);
  assert.equal(angled.lipAdvanceMm,160);
  assert(angled.position[1]<end[1]&&angled.position[2]>end[2]);
  close(lateral.direction,[1,0,0]);assert.deepEqual(report.warnings,[]);
  const [manual]=resolve(m,[{position:start,direction:axis}]).items;
  close(manual.position,start);close(manual.direction,axis);
  assert.equal(manual.lipAdvanceMm,undefined);
  const [anonymous]=detect(car({...shell,name:'Part'}));
  assert.equal(anonymous.source,'geometry');
  close(anonymous.opening,end);close(anonymous.direction,axis);
});

test('a split sleeve with no complete outer ring ends where the pipe opens',()=>{
  const start=[0,-1.92,-.19],inside=tube(mesh('exhaust_hole'),start,.05,.085);
  const sleeve=tube(mesh('exhaust trim'),[0,-2.09,-.19],.05,.17);
  // Missing end panels leave one sector open.
  sleeve.indices.length-=6;
  const report=resolve(car(inside,sleeve));
  assert.equal(report.items.length,1);
  const [p]=report.items;
  assert(Math.abs(p.lipAdvanceMm-170)<1);
  assert(p.position[1]<-2.09&&p.position[1]>-2.104);
  close(p.direction,rear);
});

test('probe near and peripheral obstacles, retaining manual locations and directions',()=>{
  const near=cover(tip[1]-.004);
  assert.deepEqual(detect(car(tube(mesh('exhaust')),near)),[]);
  const partial=resolve(car(tube(mesh('exhaust_hole')),tube(mesh(),[.65,-2.18,-.2]),near));
  assert.equal(partial.items.length,1);assert(partial.skippedBlocked);
  assert.match(partial.warnings.join(''),/已跳过/);
  const side={id:'edge',positions:[.014,-2.33,-.24,.04,-2.33,-.24,.025,-2.33,-.19],indices:[0,1,2]};
  assert.deepEqual(detect(car(tube(mesh()),side)),[]);
  const manual=resolve(car(near),[{position:tip,direction:rear}]);
  assert(manual.items[0].blocked);
  close(manual.items[0].position,tip);close(manual.items[0].direction,rear);
  assert.match(manual.warnings.join(''),/遮挡/);
});

test('a final manual plate can veto an auto point while the remaining sockets stay numbered',()=>{
  const m=car(tube(mesh()),tube(mesh(),[.45,-2.18,-.22]));
  const report=resolve(m);
  assert.equal(report.items.length,2);
  const plates={rear:{mode:'game',position:[0,-2.26,-.22]}};
  recheck(report,m.parts,plates);
  assert.equal(report.items.length,1);assert.equal(report.items[0].name,'exhaust');
  assert(Math.abs(report.items[0].position[0]-.45)<.0001);
  assert.match(report.warnings.join(''),/已跳过/);
});

test('coarse tiers cannot weld staggered tips across a shared material or forget existing masks',()=>{
  const p=mesh('tailpipe');
  const items=[[-.65,-2.07,-.284],[-.533,-2.17,-.284]].map(center=>{
    tube(p,center,.043,.154);
    return {position:[center[0],center[1]-.002,center[2]],direction:rear,radius:.044};
  });
  Object.assign(p,{id:'tips',link:'chassis',normals:new Float32Array(p.positions.length).fill(1),
    lampEdge:new Uint8Array(p.positions.length/3)});
  const grid={...mesh(),id:'grid',link:'chassis',normals:[]};
  for(let j=0;j<25;j++)for(let k=0;k<25;k++){
    const a=grid.positions.length/3;
    grid.positions.push(k/20,-1.7,j/20);grid.normals.push(0,-1,0);
    if(k<24&&j<24)grid.indices.push(a,a+1,a+25,a+1,a+26,a+25);
  }
  const parts=[p,grid],protectedParts=reductionParts(parts,{items});
  assert.equal(reductionParts(parts),parts);
  assert.equal(reductionParts(parts,{items:[]}),parts);
  assert.equal(protectedParts[1],grid);
  assert.equal(protectedParts[0].lampEdge,p.lampEdge);
  assert.equal(p.outletEdge,undefined);
  assert(protectedParts[0].outletEdge.some(Boolean)&&protectedParts[0].outletEdge.some(x=>!x));
  const before=V.compiler._reduce(parts,185,370),after=V.compiler._reduce(protectedParts,185,370);
  const obstructed=lod=>items.map(q=>blocked(lod.sections,q.position,q.direction,undefined,q.radius));
  assert(obstructed(before).some(Boolean));
  assert.deepEqual(obstructed(after),[false,false]);
  assert(after.triangles<=185&&after.vertices<=370);
});

test('ignore shallow grille openings, solid recesses and unrelated hardware',()=>{
  assert.deepEqual(detect(car(tube(mesh(),tip,.05,.005))),[]);
  assert.deepEqual(detect(car(tube(mesh()),cover(-2.2))),[]);
  assert.deepEqual(detect(car(tube(mesh(),[0,2.15,-.22]))),[]);
  for(const role of ['车轮','车灯','车牌','玻璃','车标'])
    assert.deepEqual(detect(car({...tube(mesh('exhaust')),role})),[]);
  const empty=resolve(car());
  assert.equal(empty.items.length,0);assert.match(empty.warnings.join(''),/未识别/);
});

test('manual plume and plate checks include rotated, replaced and removed plates',()=>{
  const point=[0,-2,-.22],obstacle=cover(-2.15),o=resolve(car(obstacle),[{position:point}]);
  assert(o.items[0].blocked);assert.match(o.warnings.join(''),/遮挡/);
  const rearPlate={rear:{mode:'game',position:[0,-2.18,-.22],tilt:27,yaw:-30}};
  assert(blockedByPlate(point,rear,rearPlate));
  assert(!blockedByPlate([.18,-2,-.22],rear,rearPlate));
  assert(!blockedByPlate(point,[0,1,0],rearPlate));
  assert(!blockedByPlate([0,-1,-.22],rear,rearPlate));
  assert(blocked([],point,[0,-2,0],rearPlate));
  recheck(o,[],rearPlate);assert(o.items[0].blocked);assert.match(o.warnings.join(''),/车牌/);
  recheck(o,[],{rear:{mode:'off'}});assert(!o.items[0].blocked);assert.deepEqual(o.warnings,[]);
  assert(!blocked([cover(-2.7)],point,rear));
});

test('manual input validation, disabled exhaust and legacy source angles',()=>{
  const m=car(tube(mesh())),one={position:tip},legacy={src:{exhaust:{exhaust:[1,0,0]},exhaustAngles:{exhaust:[90,0]}},
    point:x=>[x[0]-.5,-2.18,0]};
  assert.throws(()=>resolve(m,Array(MAX+1).fill(one)),/数量/);
  for(const p of [null,{},[1,2],[NaN,-2,0],[0,-3,0]])assert.throws(()=>resolve(m,[{position:p}]),/位置/);
  for(const direction of [[0,0,0],[1,2],[1,0,NaN]])assert.throws(()=>resolve(m,[{...one,direction}]),/方向/);
  assert.throws(()=>resolve(m,[],{extraJoints:{exhaust:{}}}),/同时/);
  const report=resolve(m,undefined,legacy);assert.equal(report.mode,'legacy');
  close(report.items[0].position,[.5,-2.18,0]);close(report.items[0].direction,[1,0,0]);
  assert.equal(resolve(m,[],legacy).items.length,0);
  close(resolve(m,[one],legacy).items[0].direction,rear);
});

test('final plate selection checks manual plume paths without moving a chosen socket',async()=>{
  const f=fixture(),outlets=[{position:[0,-2.18,-.11]}];
  for(const manual of [false,true]){
    const rear={mode:'game',...(manual?{position:[0,-2.24,-.11]}:{})};
    const {summary:s,files}=await build({bytes:f.bytes,splits:f.splits},{...f.spec,outlets,plates:{rear}});
    assert.deepEqual(s.outlets.items[0].position,outlets[0].position);
    assert.equal(s.outlets.items[0].blocked,manual);
    assert.equal(s.outlets.warnings.some(x=>x.includes('穿过车牌')),manual);
    if(manual)assert.deepEqual(s.plates.rear.position,rear.position);
    for(const suffix of ['','_mid','_hi']){
      const data=files['models/'+f.spec.id+suffix+'.zft'],buf=Uint8Array.from(data).buffer;
      const result=verify(buf,s.outlets,true),layers=suffix==='_mid'?[0,1]:[0];
      assert.deepEqual(result.paths,layers.map(layer=>({layer,name:'exhaust',blocked:manual})));
      assert.deepEqual(result.paths,s.layers[suffix.slice(1)||'base'].outletPaths);
      assert.deepEqual(new Uint8Array(buf),new Uint8Array(data));
      assert.equal(verify(buf,s.outlets).paths,undefined);
    }
  }
});

test('stock and modifier sockets round trip at zero, one, four, ten, eleven and sixteen outlets in every tier',async()=>{
  const f=fixture(),list=Array.from({length:MAX},(_,i)=>({position:[-.75+.1*i,-2.18,-.24],direction:[Math.sin(i),-1,.2]}));
  for(const n of [0,1,4,10,11,MAX]){
    const outlets=list.slice(0,n),{summary,files}=await build({bytes:f.bytes,splits:f.splits},{...f.spec,outlets});
    assert.deepEqual(JSON.parse(new TextDecoder().decode(files['settings.json'])).outlets,outlets);
    assert.equal(summary.outlets.items.length,n);
    assert.equal(summary.outlets.warnings.some(s=>s.includes('最多有 4')),n>4);
    for(const suffix of ['','_mid','_hi']){
      const data=files['models/'+f.spec.id+suffix+'.zft'],buffer=data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);
      assert.equal(verify(buffer,summary.outlets).count,n);
      const rig=V.compiler.readRig(buffer),byName=new Map(rig.bones.filter(b=>/^(?:mod_)?exhaust(?:_\d+)?$/.test(b.name)).map(b=>[b.name,b]));
      assert.equal(byName.size,n);
      const branch=rig.bones.filter(b=>b.name.includes('exhaust'));
      assert.equal(branch.length,n?n+5:0);
      assert.equal(!!summary.outlets.rig,n>0);
      if(n){
        assert.deepEqual(branch.map(b=>b.name),['exhaust_midsec_engineRev','exhaust_midsec_mesh','exhaust_pipe_break',
          ...summary.outlets.items.map(p=>p.name),'exhaust_tip_lr','mod_attach_exhaust_lr']);
        assert.deepEqual(branch.slice(0,3).map(b=>b.parent),[0,branch[0].index,branch[0].index]);
        assert(branch.slice(3).every(b=>b.parent===branch[2].index));
      }
      for(const [i,p] of outlets.entries()){
        const b=byName.get(i>=10?['mod_exhaust','mod_exhaust_1','mod_exhaust_2','mod_exhaust_3','mod_exhaust_4','mod_exhaust_5'][i-10]:
          i?'exhaust_'+(i+1):'exhaust');
        assert.equal(b.end,b.index+1);
        assert.equal(rig.bones[b.parent].name,'exhaust_pipe_break');
        close(b.world.slice(12,15),p.position);
        close(V.compiler.mounts.direction(b.world),p.direction.map(x=>x/Math.hypot(...p.direction)));
      }
      if(!n)continue;
      const bad=JSON.parse(JSON.stringify(summary.outlets));
      bad.items[0].position[1]+=.05;
      assert.throws(()=>verify(buffer,bad),/回读/);
      assert.throws(()=>verify(buffer,{...summary.outlets,rig:undefined}),/回读/);
      assert.throws(()=>verify(buffer,{...summary.outlets,rig:{...summary.outlets.rig,pipe:[3,3,3]}}),/pivot/);
      assert.throws(()=>verify(buffer,{...summary.outlets,items:[]}),/数量/);
      if(n>10)assert.throws(()=>verify(buffer,{...summary.outlets,modifierSockets:false}),/数量/);
    }
  }
});

test('derive outlet pivots from the car and ignore private attachment data',async()=>{
  const f=fixture(),input={bytes:f.bytes,splits:f.splits};
  const spec={...f.spec,outlets:[{position:tip,direction:[.3,-1,.01]}],
    exhaustRig:{mid:[10,20,30],pipe:[40,50,60]},rigBindings:[{part:'bogus'}]};
  const {summary,files}=await build(input,spec),saved=JSON.parse(new TextDecoder().decode(files['settings.json']));
  for(const key of ['mid','pipe'])assert(summary.outlets.rig[key].every((n,i)=>n>=summary.bounds[i]&&n<=summary.bounds[i+3]));
  assert.equal(saved.exhaustRig,undefined);assert.equal(saved.rigBindings,undefined);
  assert.deepEqual(spec.exhaustRig.pipe,[40,50,60]);
  for(const name of ['exhaust_midsec_engineRev','exhaust_midsec_mesh','exhaust_pipe_break','exhaust_tip_lr','mod_attach_exhaust_lr']){
    const point={position:[0,0,0]};
    await assert.rejects(build(input,{...spec,extraJoints:{[name]:point}}),/invalid exhaust hierarchy/);
    await assert.rejects(build(input,{...spec,extraJoints:{interloper:{...point,parent:name}}}),/invalid exhaust hierarchy/);
    await assert.rejects(build(input,{...spec,bindings:{...spec.bindings,body:name}}),/invalid exhaust binding/);
  }
});

test('only complete separate tubes become moving mesh islands and keep their atlas UVs',()=>{
  const {prepare}=require('./pipe-mesh.cjs');
  const names=['chassis','exhaust_midsec_mesh','exhaust_tip_lr'],bones=names.map(name=>({name}));
  const make=q=>({...q,role:'车身',id:'mixed',link:'chassis',bounds,bone:0,
    positions:Float32Array.from(q.positions),indices:Uint32Array.from(q.indices),
    normals:Float32Array.from(q.positions,x=>-x),
    badgeUV:Float32Array.from({length:2*q.positions.length/3},(_,i)=>i/700)});
  const emit=()=>({items:[{name:'exhaust',position:tip,direction:rear}]});
  const pipe=tube(mesh()),sleeve=[0,tip[1]+.14,tip[2]];
  tube(pipe,sleeve,.045,.13);
  const unrelated=cover(-1.7);
  pipe.indices.push(...unrelated.indices.map(i=>i+pipe.positions.length/3));pipe.positions.push(...unrelated.positions);
  const whole=make(pipe),before=structuredClone(whole),report=emit();
  const chunks=prepare([whole],bones,report).get(whole);
  assert.deepEqual(whole,before);
  assert.deepEqual(report.rigBindings.map(b=>b.bone).sort(),names.slice(1));
  assert.deepEqual(chunks.map(c=>[c.link,c.indices.length]),[[names[0],3],[names[1],120],[names[2],120]]);
  for(const q of chunks)for(let i=0;i<q.vertices;i++){
    const j=q._sourceVertices[i];
    assert.deepEqual(q.badgeUV.slice(2*i,2*i+2),whole.badgeUV.slice(2*j,2*j+2));
    assert.deepEqual(q.positions.slice(3*i,3*i+3),whole.positions.slice(3*j,3*j+3));
    assert.deepEqual(q.normals.slice(3*i,3*i+3),whole.normals.slice(3*j,3*j+3));
  }
  const short=make(tube(mesh(),tip,.05,.02)),other={...whole,id:'twin'};
  const panel=make(tube(mesh()));
  panel.positions[3]=.9;
  const cap=tube(mesh());
  for(let i=1;i<19;i++)cap.indices.push(0,6*i,6*(i+1));
  for(const group of [[whole,other],[short],[panel],[make(cap)],...[{link:'wheel_lf'},{link:'door_dside_f'},{pane:'window_lf'},
    {sourceLens:true},{nativePaint:true},{emblem:true},{sourceLink:'door_dside_f'}].map(o=>[{...whole,...o}])])
    assert.equal(prepare(group,bones,emit()),undefined);
  const bad=emit();bad.items[0].blocked=true;
  assert.equal(prepare([whole],bones,bad),undefined);
  for(const axis of [0,2]){
    const side=emit(),part=make(tube(mesh(),tip,.05,.15,axis));
    side.items[0].direction=[0,0,0];side.items[0].direction[axis]=1;
    assert.deepEqual(prepare([part],bones,side).get(part).map(p=>p.link),['exhaust_tip_lr']);
  }
});

test('old vehicle packages can still replay all sixteen numbered exhaust sockets',async()=>{
  const f=fixture(),items=Array.from({length:MAX},(_,i)=>({
    name:i?'exhaust_'+(i+1):'exhaust',position:[-.75+.1*i,-2.18,-.24],direction:rear
  }));
  const extraJoints=Object.fromEntries(items.map(({name,position})=>[name,{position}]));
  const {files}=await build({bytes:f.bytes,splits:f.splits},{...f.spec,extraJoints});
  const report={mode:'manual',items};
  for(const suffix of ['','_mid','_hi']){
    const buf=Uint8Array.from(files['models/'+f.spec.id+suffix+'.zft']).buffer;
    assert.equal(verify(buf,report).count,MAX);
    assert.throws(()=>verify(buf,{...report,modifierSockets:true}),/数量/);
  }
});

test('exhaust flame selection needs a socket and preserves turbo and rear game plate through registration',async()=>{
  const f=fixture(),input={bytes:f.bytes,splits:f.splits};
  const cfg={...f.spec,plates:{rear:{mode:'game'}},turbo:3,exhaustEffect:'blue',outlets:[]};
  await assert.rejects(build(input,cfg),/排气口/);
  const result=await build(input,{...cfg,outlets:[{position:[-.5,-2.18,-.24]}]});
  const {definitions:d}=result.summary;
  assert.equal(d.exhaustEffect,'blue');assert.equal(d.exhaustPart,'5760579b');
  assert.equal(d.turbo,3);assert.equal(d.gamePlates,true);
  assert.equal(result.summary.outlets.items.length,1);
  if(!process.env.VW_GAME)return;
  const {previewRegistration}=require('./registration.cjs');
  await previewRegistration({...result,game:process.env.VW_GAME});
  result.summary.definitions.exhaustEffect='red';
  await assert.rejects(previewRegistration({...result,game:process.env.VW_GAME}));
});
