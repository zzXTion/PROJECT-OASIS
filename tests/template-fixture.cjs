'use strict';
const fs=require('node:fs'),path=require('node:path');
function readLocal(game=process.env.VW_GAME, name='levels.rpf') {
  if (!game) throw Error('Set VW_GAME to the test Game directory.');
  if(!['levels.rpf','packs.rpf','data.rpf'].includes(name)) throw Error('Unknown test archive');
  const source=path.join(game,name);
  return {name,size:fs.statSync(source).size,slice(start,end){
    if (!(start>=0&&end<=this.size&&end>start&&end-start<16*1024*1024)) throw Error('Invalid local slice');
    const f=fs.openSync(source,'r');
    try {
      const data=Buffer.alloc(end-start);
      if(fs.readSync(f,data,0,data.length,start)!==data.length)throw Error('Truncated resource');
      return new Blob([data]);
    } finally {fs.closeSync(f);}
  }};
}
function loadModules() {
  for(const dir of ['model','native','vise']) {
    const root=path.join(__dirname,'../src',dir);
    for(const f of fs.readdirSync(root).filter(x=>x.endsWith('.js')).sort())require(path.join(root,f));
  }
  require('../src/features/00-catalog.js');
  require('../src/compiler/00-templates.js');
}
async function loadTemplates(id='phoenix',game=process.env.VW_GAME) {
  loadModules();
  return globalThis.VW.compiler.templates(readLocal(game),id);
}
module.exports={readLocal,loadTemplates,loadModules};
