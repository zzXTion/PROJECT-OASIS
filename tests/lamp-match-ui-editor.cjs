'use strict';
// Offline browser check. Run after node build.cjs with Playwright available.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {unzipSync}=require('../vendor/fflate-0.8.2.js');
const {importModel}=require('./vehicle-fixture.cjs'),fixture=require('./lamp-fixture.cjs');
const openLightTools=require('./lamp-tools.cjs');
const json=(bytes,key)=>JSON.parse(Buffer.from(unzipSync(bytes,{filter:f=>f.name===key})[key]));
require('./preview.cjs')(async page=>{
  page.setDefaultTimeout(50000);
  const fit=k=>page.locator('#nv-fit-'+k);
  const download=async selector=>{
    const [d]=await Promise.all([page.waitForEvent('download'),page.click(selector)]);
    assert.equal(await d.failure(),null);
    return fs.readFileSync(await d.path());
  };
  const save=()=>download('.os-commands>.os-action');
  const open=async()=>{
    await page.click('[data-panel=fittings]');
    await openLightTools(page,'lightSetup','match');
  };
  await page.addInitScript(()=>{window.__VI_SYSTEM_LANGUAGE=window.name});
  const langs=process.env.VW_CONTROL_LANGUAGE?[process.env.VW_CONTROL_LANGUAGE]:['zh-CN','en-US'];
  for(const lang of langs){
    const english=lang.startsWith('en');
    await page.setViewportSize(english?{width:1090,height:760}:{width:1440,height:900});
    await page.evaluate(l=>{window.name=l},lang);await page.reload();
    await importModel(page,fixture({loopDay:true}));
    await page.click('#nv-group-run');await page.waitForSelector('[data-active=parts]');
    await open();
    assert.equal(await fit('matchMode').inputValue(),'auto');
    assert.equal(await fit('matchLayers').inputValue(),'auto');
    assert.equal(await fit('rear-auto').getAttribute('aria-pressed'),'true');
    assert.match(await fit('matchCount').innerText(),/147/);
    assert.equal(await fit('matchGroup').locator('option').count(),16);
    if(english)assert.doesNotMatch(await fit('match').innerText(),/\p{Script=Han}/u);
    await fit('matchGroup').selectOption('headlight_l');
    assert.equal(await fit('lamp').inputValue(),'headlight_l');
    const choices=await fit('matchCandidate').locator('option').allTextContents();
    assert(choices.length>1&&choices.length<=3);
    const [car]=await fit('matchCandidate').selectOption({index:1});
    for(const k of ['matchSource','matchStock'])assert.match(await fit(k).getAttribute('d'),/^M/);
    const overflow=await fit('match').evaluate(el=>[el,...el.querySelectorAll('button,figure,div,p,summary')]
      .filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.id||e.className));
    assert.deepEqual(overflow,[]);
    if(process.env.VW_CONTROLS_PREVIEW)
      await fit('match').screenshot({path:process.env.VW_CONTROLS_PREVIEW+'-'+lang+'.png'});
    await fit('matchPreview').click();
    const dialog=page.locator('dialog.lb-bench');
    await dialog.waitFor();
    assert.match(await dialog.locator('.lb-match-preview').innerText(),english?/Preview only/:/仅预览/);
    for(const k of ['low','front'])assert.equal(await dialog.locator('[data-lb='+k+']').getAttribute('aria-pressed'),'true');
    await dialog.locator('[data-lb=close]').click();await dialog.waitFor({state:'detached'});
    const original=json(await save(),'project.json').settings;
    assert.equal(original.lampMatch,undefined);
    assert.equal(await fit('matchCandidate').inputValue(),car);
    await fit('matchApply').click();
    assert.match(await fit('matchResult').innerText(),english?/Pinned/:/已指定/);
    assert(await fit('matchLayerReport').isHidden());
    for(const k of ['matchDiodes','matchTransfer']){
      assert.equal(await fit(k).inputValue(),'auto');
      await fit(k).selectOption('off');
    }
    await fit('matchLayers').selectOption('off');
    for(const k of ['matchDiodes','matchTransfer'])assert(await fit(k).isDisabled());
    assert.match(await fit('matchNote').innerText(),/1\.2\.0/);
    assert.equal(await fit('matchCandidate').inputValue(),car);
    await fit('matchGroup').selectOption('drlight_lf');
    const drl=await fit('matchCandidate').inputValue();
    assert(drl);
    await fit('matchPreview').click();await dialog.waitFor();
    assert.equal(await dialog.locator('[data-lb=day]').getAttribute('aria-pressed'),'true');
    assert.equal(await dialog.locator('[data-lb=low]').getAttribute('aria-pressed'),'false');
    await dialog.locator('[data-lb=close]').click();await dialog.waitFor({state:'detached'});
    await fit('matchApply').click();
    assert.match(await fit('matchResult').innerText(),english?/Pinned/:/已指定/);
    await fit('lamp').selectOption('taillight_r');
    assert.equal(await fit('matchGroup').inputValue(),'taillight_r');
    await fit('matchSkip').click();assert(await fit('matchPicker').isHidden());
    await fit('matchMode').selectOption('off');assert(await fit('matchDetails').isHidden());
    assert(await fit('matchLayers').isDisabled());
    await fit('matchMode').selectOption('auto');assert(await fit('matchDetails').isVisible());
    assert.equal(await fit('matchLayers').inputValue(),'off');
    const saved=await save(),settings=json(saved,'project.json').settings;
    const lampMatch={mode:'auto',layers:'off',diodes:'off',transfer:'off',choices:{headlight_l:car,drlight_lf:drl,taillight_r:'off'}};
    assert.deepEqual(settings.lampMatch,lampMatch);
    await page.click('[data-do=home]');
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.click('[data-do=oasis-project]')]);
    await chooser.setFiles({name:'stock-match.oasis',mimeType:'application/octet-stream',buffer:saved});
    await page.waitForSelector('#nv-form');await open();
    assert.equal(await fit('matchLayers').inputValue(),'off');
    await fit('matchGroup').selectOption('headlight_l');
    assert.equal(await fit('matchCandidate').inputValue(),car);
    assert(await fit('matchApply').isDisabled());
    await fit('matchGroup').selectOption('taillight_r');
    assert.equal(await fit('matchSkip').getAttribute('aria-pressed'),'true');
    await fit('matchReset').click();assert(await fit('matchPicker').isVisible());
    await fit('matchSkip').click();
    await fit('matchLayers').selectOption('auto');
    for(const k of ['matchDiodes','matchTransfer']){
      assert(await fit(k).isEnabled());
      assert.equal(await fit(k).inputValue(),'off');
    }
    await fit('matchGroup').selectOption('headlight_l');
    assert.equal(await fit('matchCandidate').inputValue(),car);
    assert(await fit('matchLayerReport').isHidden());
    await fit('matchLayers').selectOption('off');
    await fit('style-dots').click();assert(await fit('matchDetails').isHidden());
    await fit('style-surface').click();assert(await fit('matchDetails').isVisible());
    assert.equal(await page.locator('#nv-auto').count(),0,'Offline editor required');
    await page.click('[data-panel=finish]');await page.click('#nv-run');
    await page.waitForFunction(()=>!document.querySelector('#nv-form').inert,undefined,{timeout:240000});
    await require('./vehicle-fixture.cjs').acceptFinishes(page);
    assert(await page.locator('#nv-export').isVisible(),await page.locator('#nv-report').innerText());
    const output=await download('#nv-export'),report=json(output,'report.json');
    assert.deepEqual(json(output,'workshop-settings.json').lampMatch,lampMatch);
    assert.equal(report.lamps.match.groups.headlight_l.car,car);
    assert.equal(report.lamps.match.groups.headlight_l.state,'selected');
    assert.equal(report.lamps.match.groups.drlight_lf.car,drl);
    assert.equal(report.lamps.match.groups.drlight_lf.state,'selected');
    assert(report.lamps.match.groups.drlight_lf.effects.includes('layout'));
    assert(report.lamps.ribbon.drlight_lf.matchedPath);
    assert.equal(report.lamps.match.groups.taillight_r.state,'off');
    assert(!Object.values(report.lamps.match.groups).some(g=>g.layers));
    console.log('PASS',lang,car,'stock match preview, selection, reset, fallback, project and export');
  }
});
