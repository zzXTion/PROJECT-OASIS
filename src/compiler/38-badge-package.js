(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,art=V.badges;
 const names=id=>[id+'.color.dgtex',id+'.normal.dgtex',id+'.vibadge'];
 const extra=name=>/\.(dgtex|vibadge)$/i.test(name);
 const fail=why=>{throw Error('车辆图集 · '+why)};
 const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
 const filesOf=(files,id)=>files.filter(f=>[id+'.zft',id+'_mid.zft',id+'_hi.zft'].includes(f.name));
 const file=(data,name)=>new File([data],name,{type:'application/octet-stream',lastModified:0});
 async function validate(id,files){
   if(!files.some(f=>extra(f.name)))return false;
   const ns=names(id),textures=C.badgeTextures,found=files.filter(f=>extra(f.name));
   if(found.length!==3||ns.some(n=>!found.find(f=>f.name===n)))fail('请提供同车的彩色、法线和依赖目录。');
   const [a,b,c]=ns.map(n=>found.find(f=>f.name===n));
   if(a.size!==16777728||b.size!==16777728||c.size>4096)fail('图集大小不符。');
   const col=textures.inspect(new Uint8Array(await a.arrayBuffer())),normal=textures.inspect(new Uint8Array(await b.arrayBuffer()));
   const raw=new Uint8Array(await c.arrayBuffer()),rows=textures.readCatalog(raw,id);
   if(col.kind!=='color'||normal.kind!=='normal'||col.key>=normal.key||col.key<=0xffff56e7c92d3d03n||
      rows.some(r=>r.keys.at(-2)!==col.key.toString(16)||r.keys.at(-1)!==normal.key.toString(16)))fail('贴图库与三个模型引用不一致。');
   const models=filesOf(files,id);
   if(!equal(raw,await textures.catalog(id,models)))fail('三档模型与贴图依赖目录不一致，请重新制作。');
   // A valid directory alone does not prove that each layer reaches its
   // own shader, or that the trim and enamel selectors survived a reimport.
   const keys=[col.key.toString(16),normal.key.toString(16)];
   for(const model of models)C.badgeMaterials.surfaces(await model.arrayBuffer(),null,keys);
   return true;
 }
 async function packageArt(id,atlas,files){
   const ns=names(id),textures=C.badgeTextures;
   for(const [i,kind] of ['color','normal'].entries()){
     const key=atlas.keys[kind].key,rgba=atlas[kind];
     const bytes=textures.encode({key,kind,rgba}),back=textures.decode(bytes);
     if(back.key!==key||back.kind!==kind||!equal(back.rgba,rgba))fail('图集回读与预览像素不符。');
     files.push(file(bytes,ns[i]));
   }
   files.push(file(await textures.catalog(id,filesOf(files,id)),ns[2]));
 }
 Object.assign(art,{validate,packageArt,names,extra});
})();
