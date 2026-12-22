'use strict';
// Resource names in the preview are logical. A HANDLING_FILE is opened from the
// platform mount and must not depend on the streaming catalogue seeing its stem.
const assert=require('node:assert/strict');
const handlingPath='platform:/data/vehiclehandling.zmt';
function planMounts(manifest,cars,classes){
  const entries=Object.keys(manifest);
  const addon=[],shared=[],indexes=[];
  for(const name of entries){
    if(name==='vehiclehandling.zmt')continue;
    if(/^addon\/[a-z0-9_]+\.(zft|zmt)$/.test(name))addon.push(name);
    else if(name==='vehiclecontent.zmt'||(name.endsWith('.zmt')&&Object.hasOwn(require('./registration-source.cjs').index,name)))shared.push(name);
    else if(/^VehicleForge\/(addons|resources)\.tsv$/.test(name))indexes.push(name);
    else throw Error('Unexpected resource in registration plan: '+name);
  }
  const handling=manifest['vehiclehandling.zmt'];
  assert(handling&&handling.bytes>0&&/^[a-f0-9]{64}$/i.test(handling.sha256),'missing handling table');
  assert(indexes.length===2&&shared.length===1+classes&&shared.includes('vehiclecontent.zmt'));
  assert(cars>=1&&addon.length===cars*8&&addon.filter(f=>f.endsWith('.zft')).length===3*cars);
  return {addon,shared,indexes,handling:{file:'vehiclehandling.zmt',type:'HANDLING_FILE',
    path:handlingPath,sha256:handling.sha256,verifiedInSession:false}};
}
module.exports={planMounts,handlingPath};
