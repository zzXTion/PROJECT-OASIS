// Change only the three known fragment labels. Append storage to the CPU
// section, leaving native offsets, the original strings, and all GPU data
// intact. Compiled models use full pages. Raw templates can have a short tail.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,base=0x50000000;
 const need=(ok,msg)=>{if(!ok)throw Error(msg)};
 function relabel(buffer,source,requested){
   const data=new DataView(buffer);
   const cpu=data.getUint32(8,true)-6,gpu=data.getUint32(12,true)-2;
   need(data.getUint32(0,true)===0x38435352&&data.getUint32(4,true)===0x1f62&&
     cpu>=176&&gpu>0&&!(cpu%16||gpu%16)&&16+cpu+gpu===data.byteLength,'新增车模板分段无效。');
   const view=new DataView(buffer,16,cpu);
   const ptr=(at,n)=>{
     const p=view.getUint32(at,true)-base;
     need(p>=0&&p+n<=cpu&&!view.getUint32(at+4,true),'原车模型名称引用越界。');
     return p;
   };
   const map=ptr(8,10),secondary=ptr(16,32)+24,tagged=ptr(24,176)+168;
   const encoder=new TextEncoder();
   const label=(at,value)=>{
     const bytes=encoder.encode(value+'\0'),p=ptr(at,bytes.length);
     need(bytes.every((x,i)=>x===view.getUint8(p+i)),'原车模型内部身份不匹配。');
     return p;
   };
   need(label(168,source)===label(secondary,source),'原车模型名称引用不一致。');
   label(tagged,source+'.#ft');
   const runs=view.getUint8(map+8);
   // Some stock two-run maps end exactly on a page boundary. Appending
   // both labels fills their previously empty short run.
   need(runs===2||runs===1&&cpu%65536===0,'原车模型分页方式不受支持。');
   const size=cpu+(runs===1?65536:(cpu+128)%65536?128:144);
   need(size<=32*1024*1024&&size+gpu+16<=128*1024*1024,'新增车成品超过模型容量。');
   const out=new Uint8Array(16+size+gpu),next=new DataView(out.buffer);
   out.set(new Uint8Array(buffer,0,16+cpu));
   out.set(new Uint8Array(buffer,16+cpu),16+size);
   next.setUint32(8,size+6,true);
   for(const [at,text,fields] of [[cpu,requested,[168,secondary]],[cpu+64,requested+'.#ft',[tagged]]]){
     const bytes=encoder.encode(text+'\0');
     need(bytes.length<=64,'新增车型名称过长。');
     out.set(bytes,16+at);
     for(const p of fields)next.setBigUint64(16+p,BigInt(base+at),true);
   }
   return out.buffer;
 }
 function identity(buffer,fileName,id,donor){
   need(V.vise.supportsAddon(donor)&&!V.vise.reservedId(id),'请使用支持的参考车和独立内部名。');
   const suffix=['','_mid','_hi'].find(s=>fileName===donor+s+'.zft');
   need(suffix!==undefined,'文件名与新增底车不符。');
   const name=id+suffix;
   return {name:name+'.zft',buffer:relabel(buffer,donor+suffix,name)};
 }
 async function addonTemplates(levels,id,donor='phoenix'){
   need(V.vise.supportsAddon(donor)&&!V.vise.reservedId(id),'请使用支持的参考车和独立内部名。');
   if(donor==='phoenix')return C.templates(levels,id);
   const stock=await C.stockTemplates(levels,donor),target=await C.inspectDonor(stock,donor),files=[];
   for(const original of target.files){
     const {name,buffer}=identity(await original.arrayBuffer(),original.name,id,donor);
     const file=new File([buffer],name,{lastModified:0,type:'application/octet-stream'});
     const info=await V.vise.probeResource(file);
     await V.vise.checkAddonRig(donor,info.skeletonKey);
     need(!info.conflicts,'新增模型回读时骨架错位。');
     V.native.fragment.layout(buffer);
     files.push(file);
   }
   return files;
 }
 C.addonTemplates=addonTemplates;
 C.addonIdentity=identity;
})();
