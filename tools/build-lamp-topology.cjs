'use strict';
// Derive cell-to-address ownership from the *referenced* vertices of the
// verified high-detail lamps. The runtime only needs summary counts. Keep
// no stock vertices, UV values, station coordinates, names of GLB inputs or
// direct scene references in the output.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const V=require('../native3/workshop.cjs');
const {levelsFile,readTier,emitters}=require('./build-lamp-library.cjs');
const {stationGroups}=require('./lamp-cells-stock.cjs');
const {cells}=require('../native3/lamp-cells.cjs');
const library=require('../native3/lamp-library.json').cars;
const chambers=require('../native3/lamp-cells.json').cars;
const actions=require('../native3/lamp-actions.json').cars;
const out=path.join(__dirname,'../native3/lamp-topology.json');
function examine(mesh,points,regions){
  const n=points.length,used=new Set(),owner=new Set();
  let cross=0,unsupported=0;
  const bins=mesh.addresses.map(u=>u>=0&&u<8192?Math.floor(u*n/8192):-1);
  assert.equal(bins.length*3,mesh.positions.length);
  for(let i=0;i<mesh.indices.length;i+=3){
    const addresses=mesh.indices.slice(i,i+3).map(j=>bins[j]);
    for(const k of addresses)if(k<0)unsupported++;else used.add(k);
    if(new Set(addresses).size!==1)cross++;
  }
  // The UV address on each isolated island must agree with the nearest
  // physical station, not merely be distinct from the neighbouring address.
  const independent=()=>{
    const stations=stationGroups(mesh,regions,points);
    if(stations.some(a=>a.length!==1))return false;
    const faces=new Set();
    for(const [i,region] of regions.entries()){
      const slot=points.indexOf(stations[i][0]);
      if(slot<0||owner.has(slot)||!region.faces.length)return false;
      owner.add(slot);
      for(const f of region.faces){
        if(faces.has(f)||bins[mesh.indices[3*f]]!==slot)return false;
        faces.add(f);
      }
    }
    return faces.size*3===mesh.indices.length;
  };
  return {stations:n,used:used.size,cells:regions.length,
    discrete:!unsupported&&!cross&&n>0&&n===used.size&&n===regions.length&&independent()};
}
async function build(game){
  const file=levelsFile(game),cars={};
  try{
    const names=Object.keys(actions).sort();
    assert.deepEqual(names,Object.keys(library).sort());
    assert.deepEqual(names,Object.keys(chambers).sort());
    for(const car of names){
      const {groups}=await V.native.lamps.load(file,car);
      const {meshes}=emitters(readTier(file,car,2),groups,'hi',false,true);
      const summary=cars[car]={};
      for(const name of [...groups.keys()].sort()){
        const g=groups.get(name),t=library[car].groups[name],mesh=meshes.get(name);
        assert.equal(g.count,t.n);
        assert.equal(g.changed,false);
        if(!mesh||t.tier!=='hi'||t.source!=='mesh'||t.caution)continue;
        const regions=cells(mesh.positions,mesh.indices,t.plane,{faces:true});
        assert.equal(regions.length,chambers[car].groups[name].cells.length,car+' '+name);
        summary[name]=examine(mesh,g.points,regions);
      }
    }
  }finally{file.close()}
  return {version:1,cars};
}
if(require.main===module)(async()=>{
  const result=await build(process.env.VW_GAME);
  const rows=Object.values(result.cars).flatMap(x=>Object.values(x));
  if(process.argv.includes('--check'))assert.deepEqual(result,JSON.parse(fs.readFileSync(out,'utf8')));
  else fs.writeFileSync(out,JSON.stringify(result)+'\n');
  console.log({cars:Object.keys(result.cars).length,groups:rows.length,
    discrete:rows.filter(x=>x.discrete).length,multi:rows.filter(x=>x.discrete&&x.cells>1).length});
})().catch(e=>{console.error(e);process.exitCode=1});
module.exports={build,examine};
