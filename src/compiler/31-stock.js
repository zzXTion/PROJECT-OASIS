// Unmodified stock fragments for a replacement, preserving each car's identities, materials and rig.
(() => {
  'use strict';
  const V=globalThis.VW,C=V.compiler;
  const need=(ok,msg)=>{if(!ok)throw Error(msg)};
  const sum=arr=>arr.reduce((n,r)=>n+r[2],0);
  async function stockTemplates(file,id){
    need(Object.hasOwn(C.stockIndex,id)&&V.stock.has(id),'暂无该车的内置模板位置，可手动选择三档原车 ZFT。');
    need(file?.size===76155065056&&file.name?.toLowerCase()==='levels.rpf','请选择本机 1.0.2.1 版本的原始 levels.rpf。');
    need(typeof DecompressionStream!=='undefined'&&globalThis.crypto?.subtle,'浏览器不支持解压和校验，请用新版 Edge 或 Chrome。');
    const files=[];
    for(const [i,[nc,blocks]] of C.stockIndex[id].entries()){
      const cpu=sum(blocks.slice(0,nc)),gpu=sum(blocks.slice(nc)),name=id+['','_mid','_hi'][i]+'.zft';
      need(cpu>0&&gpu>0&&!(cpu%16||gpu%16)&&cpu+gpu<128*1024*1024,name+' 数据分段不支持。');
      const data=new Uint8Array(16+cpu+gpu);
      const head=new DataView(data.buffer);
      [0x38435352,0x1f62,cpu|6,gpu|2].forEach((v,j)=>head.setUint32(j*4,v,true));
      let pos=16;
      for(const [start,bytes,plain,checksum] of blocks){
        const limit=pos+plain,from=pos;
        try{
          const reader=file.slice(start,start+bytes).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
          for(;;){
            const {done,value}=await reader.read();
            if(done)break;
            if(pos+value.length>limit){await reader.cancel();throw Error()}
            data.set(value,pos);pos+=value.length;
          }
        }catch{throw Error(name+' 无法读取原车分段，检查游戏版本或用原始三档 ZFT。')}
        need(pos===limit&&await V.io.digest(data.subarray(from,pos))===checksum,name+' 分段校验未通过，请核对当前版本。');
      }
      files.push(new File([data],name,{lastModified:0}));
    }
    return files;
  }
  C.stockTemplates=stockTemplates;
})();
