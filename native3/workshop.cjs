'use strict';
const fs=require('node:fs'),path=require('node:path');
globalThis.fflate=require('../vendor/fflate-0.8.2.js');
for(const dir of ['core','model','native','vise','handling','demo','features','compiler']){
  const root=path.join(__dirname,'../src',dir);
  for(const file of fs.readdirSync(root).filter(n=>n.endsWith('.js')).sort()){
    require(path.join(root,file));
    if(dir==='handling'&&file==='01-catalog.js')globalThis.VW.nativeCatalog=globalThis.VW.handling._catalog;
  }
}
module.exports=globalThis.VW;
