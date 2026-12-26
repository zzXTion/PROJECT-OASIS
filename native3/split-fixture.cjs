'use strict';
// The same +Z convention and connected cylinder topology as generic.test.cjs.
// Four separate wheels share a single unnamed node, mesh, primitive and material.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const wheelbase=2.72,height=1.38;
const id='split_wheel_qa';
const wheels={};
for(const k of ['rr','lf','lr','rf']){
  const rear=k[1]==='r',radius=rear?.358:.327,halfWidth=rear?.143:.115;
  wheels[k]={radius,halfWidth,center:[(k[0]==='l'?-1:1)*.79,(rear?-1:1)*wheelbase/2,radius-height/2]};
}
function generate(){
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],accessors:[],
    buffers:[{byteLength:0}],bufferViews:[],materials:[{name:'paint'},{}]};
  const chunks=[];
  function accessor(array,position){
    const buffer=doc.buffers[0],n=chunks.length;
    doc.bufferViews.push({buffer:0,byteOffset:buffer.byteLength,byteLength:array.byteLength});
    chunks.push(new Uint8Array(array.buffer));buffer.byteLength+=Math.ceil(array.byteLength/4)*4;
    const info={bufferView:n,componentType:position?5126:5123,type:position?'VEC3':'SCALAR',
      count:array.length/(position?3:1)};
    if(position){
      const extreme=fn=>[0,1,2].map(k=>fn(...array.filter((x,i)=>i%3===k)));
      info.min=extreme(Math.min);info.max=extreme(Math.max);
    }
    doc.accessors.push(info);return n;
  }
  function mesh(name,positions,indices){
    const n=doc.nodes.length;
    doc.scenes[0].nodes.push(n);doc.nodes.push(name?{name,mesh:n}:{mesh:n});
    const p=accessor(new Float32Array(positions.flatMap(([x,y,z])=>[-x,z,y])),true);
    const ix=accessor(new Uint16Array(indices),false);
    doc.meshes.push({primitives:[{attributes:{POSITION:p},indices:ix,material:name?0:1}]});
  }
  function box(name,center,radii,taper=1){
    const points=[],faces=[];
    for(let i=0;i<8;i++)points.push(center.map((x,k)=>x+(i&(1<<k)?1:-1)*radii[k]*(k===0&&i>=4?taper:1)));
    for(let i=0;i<3;i++){
      const k=1<<i,m=1<<((i+1)%3),n=1<<((i+2)%3);
      faces.push(0,n,m,n,m|n,m,k,k|m,k|n,k|m,k|m|n,k|n);
    }
    mesh(name,points,faces);
  }
  box('Body',[0,0,.525],[.951,2.175,.327],.935);
  box('Cabin',[0,-.125,1.1],[.823,1.04,.28],.795);
  const points=[],faces=[];
  for(const {radius,halfWidth,center:[x,y]} of Object.values(wheels)){
    const first=points.length;
    for(let i=0;i<24;i++){
      const theta=i*Math.PI/12,j=first+2*i,next=first+(i+1)%24*2;
      for(const s of [-1,1])points.push([x+s*halfWidth,y+radius*Math.sin(theta),radius*(1+Math.cos(theta))]);
      faces.push(j,next,next+1,j,next+1,j+1);
    }
  }
  mesh(null,points,faces);
  box('Door_left',[-.94,0,.72],[.022,.722,.33]);
  box('Door_right',[.94,0,.72],[.022,.722,.33]);
  box('Steering wheel',[-.38,.54,.875],[.15,.025,.15]);
  return new Uint8Array(V.model._io.write(doc,chunks));
}
function fixture(){
  const bytes=generate(),model=V.model.parse(bytes),merged=model.parts[2];
  assert.equal(model.document.nodes[2].name,undefined);
  assert.equal(model.document.meshes[2].name,undefined);
  assert.equal(model.document.meshes[2].primitives.length,1);
  assert.notEqual(merged.role,'车轮');assert.equal(merged.triangles,192);
  const splits=[merged.id],separate=V.model.splitParts(model,splits);
  const children=separate.parts.filter(p=>p.sourceId===merged.id);
  assert.equal(children.length,4);assert.equal(separate.parts.length,model.parts.length+3);
  assert.equal(V.model.splitParts(separate,[]),model);
  const bindings={};
  for(const p of children){
    assert.equal(p.triangles,48);assert.notEqual(p.role,'车轮');
    const [x,,z]=p.bounds;
    // The local +Z import reverses the mesh X axis. Determine each corner
    // geometrically, independent of the order in which islands were emitted.
    const key=(x>0?'l':'r')+(z>0?'f':'r');
    bindings[p.id]='wheel_'+key;
  }
  assert.equal(new Set(Object.values(bindings)).size,4);
  const ids=m=>m.parts.map(p=>p.id);
  return {bytes,merged:merged.id,splits,bindings,originalIds:ids(model),splitIds:ids(separate),
    triangles:model.parts.reduce((n,p)=>n+p.triangles,0),spec:{id,front:'+Z',bindings}};
}
module.exports={fixture,wheels,wheelbase};
