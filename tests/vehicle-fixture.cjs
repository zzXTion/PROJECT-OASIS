'use strict';
// Keep deterministic geometry in the test runner. Only a normal GLB or
// editable archive crosses into the application under test.
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
function create(route='addon',colour){
  const folder=path.resolve(__dirname,'../src/model');
  for(const name of fs.readdirSync(folder).filter(n=>n.endsWith('.js')).sort())require(path.join(folder,name));
  require('./demo-surface.cjs');
  require('./demo-vehicle.cjs');
  return Buffer.from(globalThis.VW.demo.create(route,colour));
}
function file(name='Fixture.glb',route='addon'){
  return {name,mimeType:'model/gltf-binary',buffer:create(route)};
}
async function importModel(page,model=file()){
  await page.click('[data-do="import-vehicle"]');
  const [input]=await Promise.all([page.waitForEvent('filechooser'),page.click('[data-do="pick-model"]')]);
  await input.setFiles(model);
  await page.waitForSelector('#nv-form');
  if(await page.locator('#nv-start-editing').isVisible())await page.click('#nv-start-editing');
}
async function acceptFinishes(page){
  if(!await page.locator('#nv-material-next').isVisible())return;
  await page.click('#nv-material-next');
  await page.waitForFunction(()=>!document.querySelector('#nv-form').inert);
}
async function routes(page){
  const back=page.locator('[data-do="standalone-back"]');
  if(!await back.isVisible())await page.click('#nv-project-tools > summary');
  await back.click();
  await page.waitForSelector('[data-do="route:replace"]');
}
async function legacy(page,route='replace',screen='guide'){
  const id=route==='addon'?'mistral_gt':'phoenix';
  const opened=await page.evaluate(async({route,source,id,screen})=>{
    const p=VW.project.create(route);
    const bytes=Uint8Array.from(atob(source),c=>c.charCodeAt(0)).buffer;
    p.id=id;p.name='Fixture '+(route==='addon'?'B':'A');
    if(route==='addon')p.donor='phoenix';
    p.sourceName=p.name+'.glb';p.sourceKey=await VW.io.digest(bytes);
    const archive=await VW.io.pack({store:{data:p},files:[],source:bytes});
    if(!await VW.app.open(new File([archive],'Fixture.viwork')))return;
    const ctx=VW.app.current();
    if(ctx.tab!==screen)await ctx.tabTo(screen);
    return [ctx.store.data.id,ctx.store.data.route,ctx.tab,!!ctx.model?.parts.length];
  },{route,id,source:create(route).toString('base64'),screen});
  assert.deepEqual(opened,[id,route,screen,true]);
}
module.exports={create,file,importModel,acceptFinishes,routes,legacy};
