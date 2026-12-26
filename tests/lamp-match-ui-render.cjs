'use strict';
// Standalone WebGL proof. Sample the rendered light itself, not the table or
// a shader setting. Two adjacent cells share vertices along their seam.
const path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const src=file=>path.join(__dirname,'..',file);
function fixture(mode){
  VW.native3engine={beamDirection:()=>[0,1,0]};
  const name='headlight_l',halo=mode==='halo';
  const cells=[-1,1].map((sign,i)=>({
    center:[sign*.06,1.95,0],size:[.12,.01,.08],
    share:halo?.5:i?.2:.8,gain:halo?1:i?.4:1.6,halo:i?.05:.8
  }));
  const layers={cells,effects:halo?['power','halo']:['power']};
  const lamps={points:{[name]:[[0,1.95,0]]},sharedHigh:true,opticalFaces:{[name]:true},match:{groups:{[name]:{layers}}}};
  const emitters=[{name,positions:[-.12,1.95,-.04,0,1.95,-.04,.12,1.95,-.04,-.12,1.95,.04,0,1.95,.04,.12,1.95,.04],
    indices:[0,1,3,3,1,4,1,2,4,4,2,5],cellIds:mode==='missing'?undefined:[0,0,1,1]}];
  const original=JSON.stringify([lamps,emitters]);
  window.pristine=()=>JSON.stringify([lamps,emitters])===original;
  VW.ui.lampBench({viewer:{lampBenchSource:()=>({meshes:[]})},coords:{convert:p=>p},bounds:[-1,-2,-.5,1,2,.55],
    lamps,emitters,focusLight:name,labels:{headlight_l:'L'}});
}
async function sample(canvas,halo){
  const frame=await canvas.screenshot();
  return canvas.evaluate(async(el,{data,halo})=>{
    const img=new Image();img.src='data:image/png;base64,'+data;
    await img.decode();
    const ctx=new OffscreenCanvas(img.width,img.height).getContext('2d');
    ctx.drawImage(img,0,0);
    const pixel=x=>ctx.getImageData(Math.round(img.width*x),Math.round(img.height*(halo?.635:.50)),1,1).data[0];
    return [pixel(.38),pixel(.62)];
  },{data:frame.toString('base64'),halo});
}
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
  try{
    for(const locale of ['zh-CN','en-US']){
      const errors=[],page=await browser.newPage({locale,viewport:{width:1180,height:820}});
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console',e=>{if(e.type()==='error')errors.push(e.text())});
      await page.setContent('<!doctype html><html><head></head><body><div id="notice" hidden></div></body></html>');
      await page.evaluate(({locale,icons,localeEntries})=>{window.__VI_SYSTEM_LANGUAGE=locale;window.VW={icons,localeEntries}},
        {locale,icons:require('../vendor/icons.json'),localeEntries:require('../tools/locale.cjs')()});
      for(const f of ['01-base','30-oasis-theme','36-adaptive-lights','36-lamp-bench','36-lamp-match'])
        await page.addStyleTag({path:src('src/style/'+f+'.css')});
      for(const f of ['vendor/three-0.160.1','src/locale/runtime','src/ui/01-dom','src/ui/10-adaptive-lights','src/ui/10-lamp-match','src/ui/10-lamp-bench'])
        await page.addScriptTag({path:src(f+'.js')});
      const b=k=>page.locator('[data-lb='+k+']'),canvas=page.locator('.lb-vehicle'),block=page.locator('.lb-distribution');
      for(const mode of ['gain','halo','missing']){
        await page.evaluate(fixture,mode);
        if(mode==='missing')assert(await block.isHidden());
        else{
          assert(await block.isVisible());
          if(locale.startsWith('en'))assert.doesNotMatch(await block.innerText(),/\p{Script=Han}/u);
          assert.equal(await block.locator('tbody tr').count(),2);
          assert.equal(await b('weighted').getAttribute('aria-pressed'),'true');
          const weighted=await sample(canvas,mode==='halo');
          await b('uniform').click();
          const uniform=await sample(canvas,mode==='halo');
          console.log(locale,mode,{weighted,uniform});
          assert(Math.abs(weighted[0]-weighted[1])>(mode==='halo'?5:60),'the two mapped cells must differ');
          assert(Math.abs(uniform[0]-uniform[1])<5,'uniform comparison must keep the same framing');
          await b('weighted').click();
          assert.deepEqual(await sample(canvas,mode==='halo'),weighted);
          const marker=page.locator('.lb-cell-marker');
          for(const id of [0,1]){
            await page.locator('[data-lb-cell="'+id+'"]').click();
            await marker.waitFor();
            assert.equal(await marker.innerText(),'#'+(id+1));
            const x=await marker.evaluate(e=>parseFloat(e.style.left));
            assert(id===0?x>50:x<50,'front view must mirror vehicle X');
          }
          await b('off').click();assert(await block.isHidden());
          await marker.waitFor({state:'hidden'});
          await b('high').click();assert(await block.isVisible(),'shared high beam uses the same surfaces');
        }
        await b('close').click();
        assert(await page.evaluate(()=>pristine()));
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await browser.close()}
})();
