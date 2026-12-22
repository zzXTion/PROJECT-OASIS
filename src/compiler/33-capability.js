(() => {
 const V=globalThis.VW;
 V.targetStatus=id=>{
   const item=V.vehicles.get(id),status=Object.hasOwn(V.compiler.coverage,id)?V.compiler.coverage[id]:null;
   if(item&&item.type!=='Car')return {available:false,name:'原生包',message:'该类型暂不支持四轮汽车的 GLB 转换。可在「原生」载入目标车型的成品 ZFT 进行预检。'};
   if(status==='verified'||status==='checked')return {available:true,name:status==='verified'?'可编译':'已查模板',message:status==='verified'?'已通过静态三档模型编译回读。':'原车模板已通过结构核对。实际模型还需编译验证。'};
   return {available:false,name:'原生包',message:status?'原车模板暂不兼容。'+status:'尚无适配的原车索引。可提供三档相容底车 ZFT 或导入原生成品。'};
 };
})();
