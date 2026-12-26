'use strict';
// Reproducible observations, no exports and no game file changes.
const check=require('node:assert/strict'),V=require('./workshop.cjs');
const {withPack,hx}=require('./definitions-probe.cjs');
const {loadTables,inspectLayout,checkLayout}=require('./rig-layout.cjs');
const {readLocal}=require('../tests/template-fixture.cjs');
const R=require('./rig.cjs');
async function audit(game){
  const file=readLocal(game),tables=loadTables(game),layouts=new Map(),native={};
  withPack((read,ids)=>{
    for(const id of ids){
      const record=read('main',id).block('e59aa857').raw,key=hx(record.readUInt32LE(256));
      native[id]=key;
      if(!layouts.has(key))layouts.set(key,inspectLayout(tables,key));
    }
  },game);
  const summary={catalog:Object.keys(native).length,layoutFamilies:layouts.size,globalLayouts:tables.Layouts.rows.size,
    sides:{left:0,right:0,center:0,missing:0},nameTables:{checked:0,overrides:[],differences:[]},
    markers:{files:0,crossTierDifferences:[],repeatedInFile:[],matches:{96:0,100:0,104:0},examplesOfDifferences:{96:[],100:[],104:[]}},common:{}};
  const ids=Object.keys(V.compiler.coverage).filter(x=>V.compiler.coverage[x]==='verified');
  for(const id of ids){
    const levels=await V.compiler.stockTemplates(file,id),[base]=levels;
    const buffer=await base.arrayBuffer(),{bones}=V.compiler.readRig(buffer),d=Buffer.from(buffer,16);
    const p=at=>d.readUInt32LE(at)-0x50000000,sk=p(p(24)+24),tree=p(sk+72),dir=p(sk+32);
    for(const layer of levels){
      const data=layer===base?d:Buffer.from(await layer.arrayBuffer(),16);
      const ptr=k=>data.readUInt32LE(k)-0x50000000,at=ptr(ptr(24)+24);
      const markers=R.skeletonMarkers(data,ptr(at+40),ptr(at+64),data.readUInt16LE(at+108));
      summary.markers.files++;
      if(!data.subarray(at+96,at+108).equals(d.subarray(sk+96,sk+108)))summary.markers.crossTierDifferences.push(layer.name);
      for(const [index,value] of markers.entries()){
        const off=96+index*4,row=at+off,pattern=data.subarray(row,row+4);
        if(data.readUInt32LE(row)===value)summary.markers.matches[off]++;
        else if(summary.markers.examplesOfDifferences[off].length<6)summary.markers.examplesOfDifferences[off].push(layer.name);
        if(data.indexOf(pattern)!==data.lastIndexOf(pattern))summary.markers.repeatedInFile.push([layer.name,off]);
      }
    }
    summary.nameTables.checked++;
    try{
      const radix=R.radix(bones.map(x=>x.name));
      const {data}=R.nameTable(bones.map(({name,index})=>{
        const tag=d.readUInt16LE(p(sk+40)+index*80+74),auto=R.tag(name);
        if(tag!==auto)summary.nameTables.overrides.push({id,index,name,tag,auto});
        return {name,index,tag:R.tag(name,tag),key:R.meta(name)};
      }));
      check.equal(radix.length,d.readUInt16LE(tree+2)+2*bones.length);
      check.equal(data.length,d.readUInt32LE(sk+24)*8);
      check(radix.equals(d.subarray(tree,tree+radix.length))&&data.equals(d.subarray(dir,dir+data.length)));
    }catch{summary.nameTables.differences.push(id)}
    const names=new Map(bones.map(x=>[x.name.toLowerCase(),x]));
    const x=names.get('seat_dside_f')?.world[12];
    summary.sides[x==null?'missing':x<-.01?'left':x>.01?'right':'center']++;
    const key=native[id];
    if(!['8b20ea40','d9d664fe','5633cf1b','2c5c9847'].includes(key))continue;
    const group=summary.common[key]??={cars:0,matched:0,exceptions:[],hierarchy:{}};
    group.cars++;
    const result=checkLayout(layouts.get(key),bones);
    if(result.bindingsOk)group.matched++;else group.exceptions.push(id);
    for(const label of ['seat_dside_f','seat_recline_lf_mover','handle_dside_f','door_dside_f',
      'window_lf','steeringwheel','door_dside_r','handle_dside_r','boot','bonnet','trans_ext_boot']){
      const bone=names.get(label),parent=bones[bone?.parent]?.name||'missing';
      const totals=group.hierarchy[label]??={};
      totals[parent]=(totals[parent]||0)+1;
    }
  }
  return summary;
}
if(require.main===module){
  audit(process.env.VW_GAME).then(x=>console.log(JSON.stringify(x,null,2))).catch(e=>{console.error(e);process.exitCode=1});
}
module.exports={audit};
