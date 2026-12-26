// Resolve references against the selected File objects only. No URL is fetched.
(() => {
  'use strict';
  const image=/\.(?:png|jpe?g|webp)$/i;
  const slash=s=>s.replaceAll('\\','/');
  const fold=s=>s.normalize('NFC').toLowerCase();
  const controls=/[\x00-\x1f\x7f]/;
  const drive=/^[a-z]:\//i;
  // Keep collisions explicit so results never depend on directory enumeration order.
  function index(map,key,entry){
    const prior=map.get(key);
    if(prior===undefined)map.set(key,entry);
    else if(prior?.file!==entry.file)map.set(key,null);
  }
  function create(items,modelRelative){
    const exact=new Map(),folded=new Map(),names=new Map();
    const base=slash(modelRelative).split('/').slice(0,-1).filter(s=>s&&s!=='.');
    // webkitRelativePath and directory drops both include the picked folder name.
    const floor=base.length?1:0;
    // A unique filename elsewhere in a collection may belong to another car.
    // An explicit ../shared/... reference can still address a common texture.
    const directory=base.length?base.join('/')+'/':'';
    const collection=items.some(item=>{
      const f=item.file||item;
      if(!/\.glb$/i.test(f.name))return false;
      const path=slash((item.file&&item.path)||f.webkitRelativePath||f.name);
      return path.slice(0,path.lastIndexOf('/')+1)!==directory;
    });
    for(const item of items){
      const file=item.file||item;
      if(!image.test(file.name)||file.name.startsWith('._'))continue;
      const raw=(item.file&&item.path)||file.webkitRelativePath||file.name;
      const bits=slash(raw).split('/').filter(s=>s&&s!=='.');
      if(controls.test(raw)||raw.includes(':')||bits.at(-1)!==file.name||
         bits.some(s=>s==='..'||s==='__MACOSX'||s==='.git'||s==='node_modules'))continue;
      const relative=bits.join('/'),entry={file,relative};
      index(exact,relative,entry);
      index(folded,fold(relative),entry);
      if(!collection||relative.startsWith(directory))index(names,fold(file.name),entry);
    }
    return function lookup(uri){
      const invalid={error:'invalid',name:''};
      if(typeof uri!=='string'||!uri.trim()||uri.length>8192||controls.test(uri))return invalid;
      let path;
      try{path=slash(decodeURIComponent(uri.split(/[?#]/,1)[0]))}catch{return invalid}
      if(!path||controls.test(path))return invalid;
      // An old exporter drive path is a filename hint only, never a local path to open.
      path=path.replace(/^file:\/{1,3}(?=[a-z]:\/)/i,'');
      const absolute=drive.test(path);
      if(!absolute&&/^(?:\/|[a-z][a-z0-9+.-]*:)/i.test(path))return {error:'external',name:''};
      if(absolute)path=path.slice(3);
      const bits=path.split('/'),name=bits.at(-1);
      if(!name||name==='.'||name==='..'||path.includes(':'))return invalid;
      const parts=base.slice();
      for(const bit of bits){
        if(!bit||bit==='.')continue;
        if(bit==='..'){
          if(absolute||parts.length<=floor)return invalid;
          parts.pop();
        }else parts.push(bit);
      }
      if(!image.test(name))return {error:'unsupported',name};
      const key=parts.join('/');
      let hit;
      if(!absolute){
        hit=exact.get(key);
        if(hit===undefined)hit=folded.get(fold(key));
      }
      if(hit===undefined)hit=names.get(fold(name));
      return hit||{error:hit===null?'ambiguous':'missing',name};
    };
  }
  globalThis.VW.texturePaths=Object.freeze({create});
})();
