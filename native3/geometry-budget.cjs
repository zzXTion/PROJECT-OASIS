'use strict';

// Native3 limits apply to one layer. In particular, Mid's duplicate layer
// must not double its cost. Keep the reducer estimate separate from output.
const pair=([triangles,vertices])=>({triangles,vertices});
function count(parts,indexKey='indices'){
  let triangles=0,vertices=0;
  for(const p of parts){
    triangles+=p[indexKey].length/3;
    vertices+=p.positions.length/3;
  }
  return {triangles,vertices};
}

function report([t,v],[rt,rv],raw,sections,items){
  const rows=new Map();
  function add(parts,stage){
    for(const p of parts){
      const id=p.id??null,link=p.link??null,key=JSON.stringify([id,link]);
      if(!rows.has(key))rows.set(key,{id,link,input:pair([0,0]),selected:pair([0,0])});
      const value=rows.get(key)[stage];
      value.triangles+=p.indices.length/3;
      value.vertices+=p.positions.length/3;
    }
  }
  add(raw,'input');
  add(sections,'selected');
  const emitted=count(items,'ids');
  const pressure=emitted.triangles*v-emitted.vertices*t;
  return {
    limit:pair([t,v]),lampReserve:pair([rt,rv]),initialReducerLimit:pair([t-rt,v-rv]),
    input:count(raw),selected:count(sections),emitted,
    remaining:pair([t-emitted.triangles,v-emitted.vertices]),
    highestUtilization:pressure===0?'equal':pressure>0?'triangles':'vertices',
    parts:[...rows.values()].sort((a,b)=>b.selected.triangles-a.selected.triangles||
      b.selected.vertices-a.selected.vertices)
  };
}
module.exports={report};
