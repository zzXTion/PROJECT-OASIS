'use strict';
// Authoring schema for the standalone two-seat layout. This reads only
// serializer field definitions; no layout row or embedded pointers are saved.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {loadTables}=require('./rig-layout.cjs');
const hex=n=>n.toString(16).padStart(8,'0');
function collect(game){
  const {LSCH:s,LENM:e,LRSC:h}=loadTables(game).Layouts.sections;
  assert.equal(h.readUInt32LE(0),0x50524430);assert.equal(h.readUInt32LE(4),122);
  const count=h.readUInt16LE(56),enumCount=h.readUInt16LE(58);
  const group={types:['8cf46649','d25ffb01'],enums:[]},types={},enums={};
  let cursor=count*32;
  for(let i=0;i<count;i++){
    const p=32*i,tag=hex(s.readUInt32LE(p)),schema=hex(s.readUInt32LE(p+4)),fields=[];
    for(let j=0;j<s.readUInt16LE(p+30);j++,cursor+=16){
      fields.push([hex(s.readUInt32LE(cursor)),s.readUInt32LE(cursor+4),
        hex(s.readUInt32LE(cursor+8)),hex(s.readUInt32LE(cursor+12))]);
    }
    if(!i){
      assert.equal(tag,'70a06c31');
      assert.equal(s.readUInt32LE(p+24),56);
      assert.deepEqual(fields,require('./definitions-schema.cjs').types.d25ffb01.fields.slice(0,2));
      continue;
    }
    const key=tag==='00000100'||tag==='00000101'?'layout_'+tag:tag;
    group.types.push(tag);
    types[key]={tag,schema,flags:s.readUInt32LE(p+8),unknown:s.readUInt32LE(p+12),
      size:s.readUInt32LE(p+24),unk:s.readUInt16LE(p+28),fields};
  }
  assert.equal(cursor,s.length);
  cursor=enumCount*24;
  for(let i=0;i<enumCount;i++){
    const p=i*24,tag=hex(e.readUInt32LE(p)),schema=hex(e.readUInt32LE(p+4)),fields=[];
    for(let j=0;j<e.readUInt32LE(p+16);j++,cursor+=16){
      const v=e.readBigInt64LE(cursor);
      assert(Number.isSafeInteger(Number(v)));assert.equal(e.readUInt32LE(cursor+12),0);
      fields.push([Number(v),hex(e.readUInt32LE(cursor+8))]);
    }
    group.enums.push(tag);enums[tag]={tag,schema,fields};
  }
  assert.equal(cursor,e.length);
  return {groups:{layout:group},types,enums};
}
if(require.main===module){
  const data=collect(process.env.VW_GAME),out=path.join(__dirname,'rig-schema.cjs');
  if(process.argv[2]==='--emit'){
    fs.writeFileSync(out,"'use strict';\n// Numeric descriptors for layout authoring. Reproduce with rig-schema-source.cjs.\nmodule.exports="+
      JSON.stringify(data).replace(/\},"((?:layout_)?[a-f0-9]{8})":\{/g,'},\n"$1":{')+';\n',{flag:'wx'});
  }
  assert.deepEqual(data,require(out));
  console.log('Global layout schema checked. No vehicle data exported.');
}
module.exports={collect};
