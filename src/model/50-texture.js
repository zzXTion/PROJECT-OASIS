// Assign an image to one material partition. Clone shared instances to avoid cross-car paint.
(() => {
  const M=globalThis.VW.model;
  M.setTexture=(model,partId,data,mime,{artwork}={})=>{
    const {align,check,write}=M._io;
    check(['image/png','image/jpeg'].includes(mime)&&data instanceof Uint8Array&&data.byteLength>0&&data.length<=16*1024*1024,'请使用 16 MiB 以内的 PNG 或 JPEG。');
    const signature=mime==='image/png'?[137,80,78,71,13,10,26,10]:[255,216,255];
    check(data.length>signature.length && signature.every((byte,i)=>data[i]===byte),'图片格式与内容不匹配，请重新选择 PNG 或 JPEG 文件。');
    check(model?._source,'请先打开 GLB 源文件。');
    const part=model.parts.find(p=>p.id===partId);
    check(part?.uv,'该部件没有可用的贴图坐标。');
    check(!part.sourceId,'独立区域暂不支持单独换贴图。为避免改到其他区域，本次未写入。');
    const doc=structuredClone(model.document);
    const {binary}=model._source;
    const node=doc.nodes[part.nodeIndex];
    if(doc.nodes.some(n=>n!==node&&n.mesh===node.mesh))node.mesh=doc.meshes.push(structuredClone(doc.meshes[node.mesh]))-1;
    const prim=doc.meshes[node.mesh].primitives[part.primitiveIndex];
    const at=align(binary.length);
    const view=doc.bufferViews.push({buffer:0,byteOffset:at,byteLength:data.length})-1;
    doc.buffers[0].byteLength=at+data.length;
    const img=(doc.images||=[]).push({bufferView:view,mimeType:mime})-1;
    const mat=structuredClone(doc.materials?.[prim.material]||{}),pbr=mat.pbrMetallicRoughness||={};
    if(artwork??(part.role==='车标')){
      // A new logo replaces the old lettering, including its relief and
      // metal mask. The cloned material keeps the source UV transform.
      delete mat.normalTexture;
      delete mat.occlusionTexture;
      delete pbr.metallicRoughnessTexture;
      pbr.baseColorFactor=[1,1,1,1];
      pbr.metallicFactor=0;
      pbr.roughnessFactor=.5;
      mat.alphaMode=mime==='image/png'?'MASK':'OPAQUE';
      mat.alphaCutoff=.5;
      mat.extras={...mat.extras,vwBadgeArtwork:true};
    }
    const texture=pbr.baseColorTexture||={};
    const tex={source:img};
    if(doc.textures?.[texture.index]?.sampler!=null)tex.sampler=doc.textures[texture.index].sampler;
    texture.index=(doc.textures||=[]).push(tex)-1;
    prim.material=(doc.materials||=[]).push(mat)-1;
    return write(doc,[binary,data]);
  };
})();
