'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const V=require('./workshop.cjs'),M=V.model,{vehicle}=require('./vehicle.cjs'),T=require('./tires.cjs');
const spec={id:'wheel_group_evidence',front:'+Z',cabin:'coupe'};
const source=()=>V.demo.create('addon');
function result(bytes,grouped,appearance='palette'){
  const {bindings,reverseFaces,grouping}=JSON.parse(JSON.stringify(grouped));
  const m=vehicle({bytes},{...spec,bindings,reverseFaces,grouping,appearance});
  const before=m.parts;T.prepare(m,{tires:'source'});
  assert.equal(m.parts.length,before.length);
  for(const [i,p] of m.parts.entries()){
    assert.equal(p.indices,before[i].indices);
    assert.equal(p.positions,before[i].positions);
  }
  return m;
}
function grouped(bytes,options={}){
  const {bindings,reverseFaces,grouping}=M.groupModel(M.parse(bytes),{...spec,...options});
  return {bindings,reverseFaces,grouping};
}

test('nested brake names and numbered tyre material namespaces need a matching axle and shape',()=>{
  const {doc,binary}=M._io.read(source()),expected=[];
  for(const [i,n] of doc.nodes.slice().entries()){
    if(!/卡钳|制动盘/.test(n.name))continue;
    const pad=n.name.includes('卡钳'),front=n.name.includes('前'),k=(n.name.includes('左')?'l':'r')+(front?'f':'r');
    const primitive=doc.meshes[n.mesh].primitives[0];
    const label=pad?'Brake':'Disk';
    const material=front?'Metal':'MAT_Tire_'+label+'1';
    primitive.material=doc.materials.push({...doc.materials[primitive.material],name:material})-1;
    if(front){
      const parent=doc.nodes.find(node=>node.children?.includes(i));
      const inner=doc.nodes.push({name:'Object',children:[i]})-1;
      parent.children[parent.children.indexOf(i)]=doc.nodes.push({name:pad?'Wheel-Caliper-Pad':'Wheel-BrakeDisc',children:[inner]})-1;
      n.name='Object_'+i;
    }else n.name='Asset:Mesh_'+label+'_01:'+material+'_0';
    expected.push(['n'+i+'p0',(pad?'caliper_':'brakedisc_')+k]);
  }
  assert.equal(expected.length,8);
  const bytes=M._io.write(doc,[binary]),group=grouped(bytes);
  for(const mode of ['source','palette']){
    const m=result(bytes,group,mode);
    for(const [id,link] of expected){
      const p=m.parts.find(p=>p.id===id);
      assert.equal(p.link,link,id);
      assert.equal(m.bones[m.bones[p.bone].parent].suspensionRole,link.startsWith('caliper')?'camber':'hub');
    }
  }
});

test('one-sided clues, rotor fragments, lugs and valve stems cannot borrow a caliper label',()=>{
  const m=vehicle({bytes:source()},spec);
  const pads=m.parts.filter(p=>p.name.includes('卡钳'));
  assert.equal(pads.length,4);
  const wheel=pads.map(p=>p.link);
  for(const p of pads){
    p.material='Metal';p.name='Object';p.ancestorNames=['','Caliper'];
    if(p.link==='wheel_rf')p.ancestorNames=[];
    if(p.link==='wheel_lr')p.name='ValveStem';
    if(p.link==='wheel_rr')p.name='lug nut';
  }
  T.prepare(m,{tires:'source'});
  assert.deepEqual(pads.map(p=>m.parts.find(q=>q.id===p.id).link),wheel);
  const m2=vehicle({bytes:source()},spec);
  const fragments=m2.parts.filter(p=>p.name.includes('卡钳'));
  for(const p of fragments)Object.assign(p,{material:'Metal',name:'Object',ancestorNames:['BrakeDisc']});
  T.prepare(m2,{tires:'source'});
  assert(fragments.every(p=>m2.parts.find(q=>q.id===p.id).link===p.link));
});

test('inboard caliper paint does not recruit a fender, strut, suspension or a random dark patch',()=>{
  const m=M.parse(source()),pad=m.parts.find(p=>p.name==='左前卡钳');
  for(let i=0;i<pad.positions.length;i+=3)pad.positions[i]-=.105;
  pad.bounds[0]-=.105;pad.bounds[3]-=.105;pad.role='其他';
  const testCase=(name,material)=>{
    Object.assign(pad,{name,material});
    const {items,options}=M.groupItems(m,spec);
    const g=M.wheelGroups(items,options);
    return g.get(items.find(i=>i.part===pad));
  };
  assert.equal(testCase('Body','Caliper_Red'),'wheel_lf');
  for(const n of ['Fender','Strut','Suspension','Wheel_Arch','Brake_Hose'])
    assert.equal(testCase(n,'Caliper_Red'),undefined,n);
  assert.equal(testCase('Body','Plastic'),undefined);
});

test('only symmetric fasteners in the same caliper volume and node follow the upright',()=>{
  const m=vehicle({bytes:source()},spec),check=[];
  for(const q of m.parts.filter(p=>p.name.includes('卡钳'))){
    const mid=[0,1,2].map(j=>(q.bounds[j]+q.bounds[j+3])/2);
    for(const [kind,shift] of [['bolt',0],['loose',.13],['other',0]]){
      const id=kind==='other'?'n9999p'+q.id.slice(1,-2):q.id.slice(0,-1)+(shift?2:1);
      const scale=(v,i)=>mid[i%3]+(v-mid[i%3])*.36+(i%3===2?shift:0);
      m.parts.push({...q,id,material:'Bolt',name:'Body',bounds:q.bounds.map(scale),positions:q.positions.map(scale)});
      check.push([id,kind==='bolt'?'caliper_'+q.link.slice(-2):q.link]);
    }
  }
  T.prepare(m,{tires:'source'});
  for(const [id,link] of check)assert.equal(m.parts.find(p=>p.id===id).link,link,id);
});

// One source primitive contains a complete annulus and an offset caliper.
// The GLB has no brake-specific attributes or saved partition information.
function combined(){
  const bytes=source(),m=M.parse(bytes),{doc,binary}=M._io.read(bytes);
  const blocks=[binary],expected=[];
  function accessor(array,type){
    const width=type==='VEC3'?3:1;
    const view=doc.bufferViews.push({buffer:0,byteOffset:M._io.align(doc.buffers[0].byteLength),byteLength:array.byteLength})-1;
    doc.buffers[0].byteLength=doc.bufferViews[view].byteOffset+array.byteLength;
    blocks.push(new Uint8Array(array.buffer));
    return doc.accessors.push({bufferView:view,count:array.length/width,componentType:width===3?5126:5125,type})-1;
  }
  for(const p of m.parts.filter(p=>p.name.includes('卡钳'))){
    const disc=m.parts.find(q=>q.name===p.name.replace('卡钳','制动盘'));
    const center=[0,1,2].map(j=>(disc.bounds[j]+disc.bounds[j+3])/2);
    const pos=[...p.positions],indices=[...p.indices],start=p.vertices;
    const count=48;
    for(let j=0;j<count;j++){
      const theta=2*Math.PI*j/count;
      for(const radius of [.10,.20])pos.push(center[0],center[1]+radius*Math.sin(theta),center[2]+radius*Math.cos(theta));
      const a=start+2*j,b=start+2*((j+1)%count);
      indices.push(a,b,b+1,b+1,a+1,a);
    }
    const primitive=doc.meshes[p.meshIndex].primitives[0];
    primitive.attributes={POSITION:accessor(Float32Array.from(pos),'VEC3')};
    primitive.indices=accessor(Uint32Array.from(indices),'SCALAR');
    const parent=doc.nodes.find(n=>n.children?.includes(disc.nodeIndex));
    parent.children=parent.children.filter(id=>id!==disc.nodeIndex);
    expected.push({id:p.id,pad:p.triangles,disc:count*2});
  }
  return {bytes:M._io.write(doc,blocks),expected};
}

test('mixed annulus and caliper cut on source faces, reopen twice, keep four wheel groups and separate owners',()=>{
  const {bytes,expected}=combined(),plan=grouped(bytes),sourceModel=M.parse(bytes);
  assert.equal(expected.length,4);
  for(let round=0;round<2;round++){
    const saved=JSON.parse(JSON.stringify(plan));
    const restored=M.restoreGroups(sourceModel,[],saved.grouping);
    const m=result(bytes,saved);
    assert.equal(saved.grouping.groups.filter(g=>g.key.startsWith('wheel_')).length,4);
    for(const {id,pad,disc} of expected){
      const child=id+'g1',key=plan.bindings[id].slice(-2);
      assert.equal(plan.bindings[child],plan.bindings[id]);
      assert(!saved.grouping.auxiliaryDoorIds?.includes(child));
      assert.equal(restored.parts.find(p=>p.id===child).triangles,disc);
      for(const [pid,joint,n] of [[id,'caliper_',pad],[child,'brakedisc_',disc]]){
        const p=m.parts.find(p=>p.id===pid);
        assert.equal(p.link,joint+key);
        assert.equal(p.indices.length/3,n);
      }
    }
  }
});

test('manual ownership is preserved, and replaying older unsplit cuts never invents sections',()=>{
  const {bytes,expected}=combined();
  const forced=Object.fromEntries(expected.map(p=>[p.id,'chassis']));
  const saved=grouped(bytes,{bindings:forced});
  for(const {id} of expected){
    assert(!saved.grouping.cuts.some(c=>c.id===id));
    assert.equal(saved.bindings[id],'chassis');
  }
  const m=result(bytes,saved);
  for(const {id} of expected)assert.equal(m.parts.find(p=>p.id===id).link,'chassis');
  const split=grouped(bytes);
  for(const {id} of expected)saved.bindings[id]=split.bindings[id];
  const old=result(bytes,saved);
  for(const {id,pad,disc} of expected){
    assert.equal(old.parts.find(p=>p.id===id).indices.length/3,pad+disc);
    assert(!old.parts.find(p=>p.id===id+'g1'));
  }
});
