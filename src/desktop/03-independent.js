(() => {
  'use strict';
  const V=globalThis.VW,D=V.desktop;
  const block=768*1024;
  let writing=false;
  async function fetchTable(token,key,info){
    const bytes=new Uint8Array(info.size);
    for(let offset=0;offset<bytes.length;offset+=block){
      const size=Math.min(block,bytes.length-offset);
      const part=D.from64(await D.call('garage.independentRead',{token,key,offset,size}));
      if(part.length!==size)throw Error('车库共享表读取不完整。');
      bytes.set(part,offset);
    }
    if(await V.io.digest(bytes)!==info.sha256)throw Error('车库共享表校验失败。');
    return bytes;
  }
  // The desktop owns the installed files. Only send the newly built private
  // resources and validated tables. Never take paths from the source model.
  D.installIndependent=(result,displayName,progress,options)=>transfer({result,displayName,id:result.summary.id,
    firstSample:options?.firstSample},progress);
  D.manageIndependent=(action,car,group,progress)=>{
    if(!['enable','disable','delete'].includes(action)||!group?.canChange||!group.receipt||!group.scope||
      !group.cars.some(c=>c.id===car.id&&c.previewKey===car.previewKey))throw Error('请刷新车库。');
    return transfer({action,id:car.id,receipt:group.receipt,scope:group.scope,enabled:group.enabled},progress);
  };
  async function transfer({result,displayName,action,id,receipt,scope,enabled,firstSample},progress=()=>{}){
    if(!D.available)throw Error('自动入库需要 Windows 桌面版。');
    if(writing)throw Error('另一辆车正在入库。');
    const appearance=result?.summary.appearance;
    let token;
    writing=true;
    try{
      progress('正在核对正式车库和游戏目录…');
      const profile=D.setup?.profile;
      if(D.directVise?.(profile)&&(!profile.saved||!D.viseAddons(profile)))
        throw Error(profile.directIssue||profile.streamIssue||'请检查游戏和 VISE 目录。');
      await D.refresh();
      const {levels,packs,data}=D.resources;
      if(!levels||!packs||!data)throw Error('请先在桌面设置中选择完整的游戏目录。');
      const plan=await D.call('garage.independentPlan',action?{action,id,receipt,scope,enabled}:{id,displayName:displayName?.trim()||''});
      token=plan.token;
      const previous=plan.previous,game={levels,packs,data,aliases:plan.aliases};
      // Installing a bundled sample may only append a car. The ordinary
      // editor is still allowed to update its existing ID.
      if(firstSample){
        if(!Array.isArray(previous)||previous.some(car=>car.id===id))throw Error('请刷新车库。');
        await firstSample();
      }
      const cfg={game,result,displayName:plan.displayName,previous,classes:{},baseClasses:{},priorBases:{},...(action?{id,action}:{})};
      for(const [key,entry] of Object.entries(plan.tables)){
        const bytes=await fetchTable(token,key,entry);
        if(key==='handling'||key==='content')cfg[key]=bytes;
        else if(key.startsWith('class/'))cfg.classes[key.slice(6)]=bytes;
        else if(key.startsWith('prior/'))cfg.priorBases[key.slice(6)]=bytes;
        else if(key.startsWith('base/'))cfg.baseClasses[key.slice(5)]=bytes;
        else throw Error('车库共享表类型不匹配。');
      }
      progress('正在合并车型目录、操控和车轮数据…');
      const {files,report}=await V.native3engine.garageTables(cfg);
      const payload={...files};
      if(appearance?.mode==='source')for(const suffix of ['color.dgtex','normal.dgtex','vibadge']){
        const key='badges/'+id+'.'+suffix;
        payload[key]=result.files[key];
      }
      const bytes=globalThis.fflate.zipSync(payload,{level:0});
      const sha256=await V.io.digest(bytes);
      await D.call('garage.independentBegin',{token,size:bytes.length,sha256});
      let last=-1;
      for(let offset=0;offset<bytes.length;offset+=block){
        const part=bytes.subarray(offset,offset+block);
        await D.call('garage.independentWrite',{token,offset,bytes:D.to64(part)});
        const percent=Math.floor((offset+part.length)*100/bytes.length);
        if(percent!==last){last=percent;progress('正在传输车辆资源… '+percent+'%')}
      }
      progress('正在写入并复核正式车库…');
      const installed=await D.call('garage.independentCommit',{token});
      token=null;
      if(installed?.id!==id||installed.count!==report.cars.length||
        (action?installed.action!==action||installed.activeCount!==report.activeCount:!installed.enabled))
        throw Error('请在我的车库核对车辆启用状态。');
      return installed;
    }finally{
      if(token)await D.call('garage.independentCancel',{token}).catch(()=>{});
      writing=false;
    }
  };
})();
