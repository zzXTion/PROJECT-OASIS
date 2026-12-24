'use strict';
// Build only. The native host selects a saved garage, retains the private
// files of other cars, supplies old tables, and owns the final transaction.
const assert=require('node:assert/strict');
const T=require('./registration-tables.cjs');
const {previewRegistration,catalog,existingAliases,validateAliases}=require('./registration.cjs');
const {readRecipes,linkCatalogue,readSharedHandling,updateRecipe}=require('./handling.cjs');
const {readStock}=require('./handling-source.cjs');
const {componentFile,components,readClassRows}=require('./registration-components.cjs');
const {plan}=require('./fleet.cjs');
const {vise}=require('./workshop.cjs');
const asBytes=x=>{
  assert(x instanceof Uint8Array&&x.length>0&&x.length<=8*1024*1024);
  return Buffer.from(x);
};
function roster(previous,id,action,displayName){
  assert(Array.isArray(previous)&&previous.length<=32,'独立车辆组的登记数量异常。');
  const ids=previous.map(c=>c.id),updated=!action&&ids.includes(id);
  assert(new Set(ids).size===ids.length,'独立车辆组中存在重复的车型 ID。');
  if(action)assert(ids.includes(id),'独立车辆组中没有此车型 ID。');
  else assert(updated||ids.length<32,'独立车辆组最多同时登记 32 辆车。');
  const cars=previous.map(c=>{
    assert(c.disabled===undefined||typeof c.disabled==='boolean','独立车辆组的启用状态无效。');
    return c.disabled?{id:c.id,displayName:c.displayName,disabled:true}:{id:c.id,displayName:c.displayName};
  });
  const index=ids.indexOf(id);
  if(action==='delete')cars.splice(index,1);
  else if(action==='disable')cars[index].disabled=true;
  else if(action==='enable')delete cars[index].disabled;
  else cars[updated?index:cars.length]={id,displayName}; // Re-installing also re-enables this car.
  for(const c of cars){
    assert(typeof c.displayName==='string'&&c.displayName.trim()===c.displayName&&c.displayName.length&&
      Buffer.byteLength(c.displayName)<=160,'车型显示名无效。');
    vise.indexLine(c.id,c.displayName);
  }
  return {cars,updated,ids};
}
function startupTable(base,old,cars,classes,prior){
  const registry=plan(cars.map(c=>({summary:{id:c.id},displayName:c.displayName})));
  const aliases=[];
  for(const {id} of cars){
    const names=validateAliases(id,prior.get(id));
    for(const [kind,name] of Object.entries(names)){
      if(kind!=='vehicleinfo')registry.addAlias(name);
      aliases.push(name);
    }
  }
  const create=names=>catalog(base,registry.ids,names,classes);
  const before=old==null?[]:existingAliases(asBytes(old));
  if(old!=null)assert(create(before).equals(old));
  const all=before.concat(aliases);
  assert(all.length<=775);
  const bytes=create(all);
  assert.deepEqual(existingAliases(bytes),all);
  return bytes;
}
// Always recover from the saved, complete group. The active projection can
// omit entire classes. priorBases may predate a compatibility car change.
async function garageTables({game,result,displayName,previous=[],action=null,id=result?.summary?.id,
  handling=null,content=null,classes={},baseClasses={},priorBases=baseClasses}){
  assert(action===null?result?.summary&&id===result.summary.id:
    result==null&&['disable','enable','delete'].includes(action),'独立车辆组操作无效。');
  const {cars,updated,ids}=roster(previous,id,action,displayName??id);
  const files={},aliases=new Map(previous.map(c=>[c.id,c.aliases]));
  const summary=result?.summary;
  if(summary){
    const {files:one,report:checked}=await previewRegistration({game,files:result.files,summary,displayName:displayName??id});
    for(const name of Object.keys(one))if(name.startsWith('addon/'))files[name]=one[name];
    assert.equal(Object.keys(files).length,8);
    aliases.set(id,checked.startup);
  }
  const stock=typeof game==='string'?readStock(game):await readSharedHandling(game.data);
  let specs;
  try{
    assert((handling!=null)===(ids.length>0));
    specs=ids.length?readRecipes(stock,asBytes(handling),ids):[];
  }catch{throw Error('独立车辆组的操控表与登记不一致。')}
  const recipes=new Map(specs.map(spec=>[spec.id,spec]));
  const stockClasses=new Map(),retained=new Map();
  const base=async (file,overrides)=>{
    if(Object.hasOwn(overrides,file))return asBytes(overrides[file]);
    if(!stockClasses.has(file))stockClasses.set(file,await T.componentSource(game,file));
    return stockClasses.get(file);
  };
  try{
    for(const [file,bytes] of Object.entries(classes)){
      const rows=readClassRows(await base(file,priorBases),asBytes(bytes),ids,file);
      let last=-1;
      for(const row of rows){
        const index=ids.indexOf(row.summary.id);
        assert(index>last&&!retained.has(row.summary.id));
        last=index;
        retained.set(row.summary.id,row);
      }
    }
    assert.equal(retained.size,ids.length);
  }catch{throw Error('独立车辆组的类别表与登记不一致。')}
  if(summary){
    recipes.set(id,updateRecipe(recipes.get(id),{...summary.handling.values,id}));
    retained.set(id,{summary});
  }
  // Even a last-car delete must first prove the prior handling and class
  // bytes match the receipt. Never emit an empty, stock-only replacement.
  if(action==='delete'){
    try{validateAliases(id,aliases.get(id))}
    catch{throw Error('独立车辆组的车型目录需要重新核对。')}
  }
  const active=cars.filter(c=>!c.disabled),report={cars,updated,activeCount:active.length};
  if(!cars.length)return {files,report};
  const shared=await T.vehicleContent(game);
  async function emit(list,prefix){
    const linked=await linkCatalogue(stock,list.map(car=>recipes.get(car.id)));
    files[prefix+'vehiclehandling.zmt']=Buffer.from(linked.bytes);
    const groups=new Set();
    for(const car of list){
      const row=retained.get(car.id),file=componentFile(row.summary),key=prefix+file;
      groups.add(file);
      files[key]=components(files[key]||await base(file,baseClasses),row.summary,row.lamps).bytes;
    }
    try{
      files[prefix+'vehiclecontent.zmt']=startupTable(shared,content,list,[...groups],aliases);
    }catch{throw Error('独立车辆组的车型目录需要重新核对。')}
  }
  await emit(cars,'');
  if(active.length&&active.length<cars.length)await emit(active,'active/');
  return {files,report};
}
module.exports={garageTables};
