// Only filenames identify candidates. Never open unrelated files or run a viewer.
(() => {
  'use strict';
  const V=globalThis.VW;
  const presets=[
    {match:/^(?:mclaren )?senna(?: 2018)?$/i,title:'McLaren Senna',id:'senna',slot:'emerus',stock:'Progen Emerus'},
    {match:/^(?:bugatti )?divo(?: 2019)?$/i,title:'Bugatti Divo',id:'divo',slot:'thrax',stock:'Truffade Thrax'},
    {match:/^(?:ferrari )?roma(?: 2021)?$/i,title:'Ferrari Roma',id:'roma',donor:'carbonizzare'}
  ];
  function describe(filename){
    const base=filename.replace(/\.glb$/i,'').trim();
    const material=/[ _-]materials?$/i.test(base);
    const stem=base.replace(/[ _-]materials?$/i,'').replace(/[ _-]+/g,' ').trim();
    const preset=presets.find(s=>s.match.test(stem));
    const slug=stem.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,48);
    return {name:(stem||base||'未命名车辆').slice(0,120),slug:preset?.id||slug,material,preset};
  }
  function identify(p,name){
    const info=describe(name), prior=describe(p.sourceName);
    if(!p.name||p.name==='未命名车辆'||p.name===prior.name)p.name=info.name;
    if(p.route==='addon'){
      if(!p.id)p.id=info.slug;
      if(!p.donor)p.donor=info.preset?.donor||'';
    }
    return info;
  }
  const glb=name=>/\.glb$/i.test(name)&&!name.startsWith('._');
  const err='没有找到 GLB 模型。请选择含有 .glb 的车辆目录，或直接拖入 .glb 文件。OBJ、贴图和预览网页不能单独导入。';
  function candidates(files){
    const groups=new Map();
    let large=0;
    for(const item of files){
      const file=item.file||item;
      if(!glb(file.name))continue;
      if(file.size>210*1024*1024){large++;continue}
      const relative=(item.path||file.webkitRelativePath||file.name).replaceAll('\\','/');
      if(relative.split('/').includes('__MACOSX'))continue;
      const dir=relative.slice(0,relative.lastIndexOf('/')+1);
      const info=describe(file.name);
      const key=dir+info.name.toLowerCase();
      const group=groups.get(key)||{name:info.name,dir,variants:[]};
      group.variants.push({file,relative,info});
      groups.set(key,group);
    }
    if(!groups.size)throw Error(large?'找到的 GLB 均超过 210 MiB。请减小模型体积。':err);
    for(const g of groups.values())g.variants.sort((a,b)=>Number(b.info.material)-Number(a.info.material)||a.relative.localeCompare(b.relative));
    return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.dir.localeCompare(b.dir));
  }
  // Capture entries during the native drop event, before the data store closes.
  function snapshot(transfer){
    const files=Array.from(transfer.files||[]);
    const entries=Array.from(transfer.items||[],i=>i.webkitGetAsEntry?.()).filter(Boolean);
    return {files,entries,directory:entries.some(e=>e.isDirectory)};
  }
  async function walk(entries){
    let count=0;
    const files=[];
    async function visit(entry,dir,depth){
      if(++count>50000||depth>32)throw Error('目录过大或层级过深，请直接选择单辆车的文件夹。');
      if(entry.isFile){
        if(glb(entry.name))files.push({file:await new Promise((ok,fail)=>entry.file(ok,fail)),path:dir+entry.name});
        return;
      }
      if(!entry.isDirectory||['__MACOSX','.git','node_modules'].includes(entry.name))return;
      const reader=entry.createReader();
      for(;;){
        const batch=await new Promise((ok,fail)=>reader.readEntries(ok,fail));
        if(!batch.length)break;
        for(const e of batch)await visit(e,dir+entry.name+'/',depth+1);
      }
    }
    for(const entry of entries)await visit(entry,'',0);
    return files;
  }
  V.discovery=Object.freeze({glb,describe,identify,candidates,snapshot,walk});
})();
