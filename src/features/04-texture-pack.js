// Turn a folder import into the same portable source used by previews, projects
// and builds. The original files are read-only. Never resolve a URL on disk or online.
(() => {
  'use strict';
  const V=globalThis.VW;
  const limit=210*1024*1024;
  function mime(bytes){
    if([137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return 'image/png';
    if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
    if(String.fromCharCode(...bytes.subarray(0,4))==='RIFF'&&
       String.fromCharCode(...bytes.subarray(8,12))==='WEBP')return 'image/webp';
  }
  async function embed(source,{items=[],relative=''}={}){
    const {align,read,write}=V.model._io;
    const {doc,binary}=read(source);
    const lookup=V.texturePaths.create(items,relative);
    const images=new Map(),problems=new Map();
    function report(error,name){
      problems.set(error+'\0'+name,{error,name});
    }
    // Resolve every reference before opening a file. Multiple image slots can
    // share the same bytes without merging their texture or sampler settings.
    for(const [index,img] of (doc.images||[]).entries()){
      if(img.uri==null||V.model.embeddedImageURI(img.uri))continue;
      const ref=/^data:/i.test(img.uri)?{error:'inline'}:lookup(img.uri);
      if(ref.error){report(ref.error,ref.name||'#'+(index+1));continue}
      if(!images.has(ref.file))images.set(ref.file,[]);
      images.get(ref.file).push(img);
    }
    if(problems.size)return {issues:[...problems.values()]};
    if(!images.size)return {source,count:0};
    const views=doc.bufferViews||=[];
    const blocks=[binary];
    let offset=align(binary.byteLength);
    for(const [input,slots] of images){
      let bytes,type;
      try{
        const file=input.getFile?await input.getFile():input;
        if(offset+align(file.size)>limit)return {issues:[{error:'size',name:input.name}]};
        bytes=new Uint8Array(await file.arrayBuffer());
        type=mime(bytes);
        if(!type||bytes.byteLength!==file.size){report('invalidImage',input.name);continue}
        // Check that the same decoder used for preview can read the image.
        // Store the original bytes, preserving alpha and colour information.
        if(typeof createImageBitmap==='function'){
          try{
            const decoded=await createImageBitmap(new Blob([bytes],{type}),{resizeWidth:1,resizeHeight:1});
            decoded.close();
          }catch{report('invalidImage',input.name);continue}
        }
      }catch{report('unreadable',input.name);continue}
      const bufferView=views.length;
      views.push({buffer:0,byteOffset:offset,byteLength:bytes.byteLength});
      blocks.push(bytes);
      offset+=align(bytes.byteLength);
      for(const img of slots){
        delete img.uri;
        img.bufferView=bufferView;
        img.mimeType=type;
      }
    }
    if(problems.size)return {issues:[...problems.values()]};
    doc.buffers[0].byteLength=offset;
    return {source:write(doc,blocks,limit),count:images.size};
  }
  V.texturePack=Object.freeze({embed});
})();
