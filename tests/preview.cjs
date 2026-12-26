const {chromium}=require('playwright'),path=require('node:path'),{pathToFileURL}=require('node:url');
async function run(work) {
 const b=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try {
  const p=await b.newPage({viewport:{width:1420,height:870},acceptDownloads:true});
  const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.log(e)});
  p.on('console',e=>{if(['warning','error'].includes(e.type())&&!/deprecated|stall|GPU|WebGL performance/i.test(e.text()))console.log(e.type(),e.text().slice(0,430))});
  p.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(0,600))});
  p.setDefaultTimeout(10000);
  await p.goto(pathToFileURL(path.resolve(process.env.VW_PREVIEW_HTML||'dist/PROJECT-OASIS.html')).href);
  await p.waitForTimeout(500);
  await work(p);if(errors.length)throw Error(errors.join('\n'));
 }finally{await b.close()}
}
if(require.main===module)run(async p=>{await p.screenshot({path:'tests/start.png'});});
module.exports=run;
