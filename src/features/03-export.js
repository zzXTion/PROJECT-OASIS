(() => {
  const V=globalThis.VW, {json,archive,digest}=V.io;
  function register(id,label,build) {V.api.register('exporter',{api:1,id,label,build})}
  const base=p=>V.vise.validId(p.id)?p.id:'vehicle';
  const text=s=>fflate.strToU8(s);
  const display=s=>V.i18n?.text(s)??s;
  const instructions=s=>text(display(s));
  const out=(name,bytes)=>({name,bytes});
  async function editedFiles(ctx) {
    const p=ctx.store.data;
    return Promise.all(ctx.files.map(async f=>{
      const edits=p.uv[f.name];
      return edits?.length?new File([V.native.adjustUV(await f.arrayBuffer(),edits)],f.name):f;
    }));
  }
  V.editedFiles=editedFiles;
  register('project','保存工程',async c=>out(base(c.store.data)+'.viwork',await V.io.pack(c)));
  register('source','导出编辑后的 GLB',async c=>{
    if(!c.model)throw Error('请先载入 GLB。');
    const data=V.model.exportGLB(c.model,V.guideFit?.offsets(c.model,c.store.data)||c.store.data.edits);
    V.model.parse(data);
    return out(base(c.store.data)+'-edited.glb',data);
  });
  register('report','导出试车记录',async c=>{
    const p=c.store.data;
    return out(base(p)+'-report.json',json({workshop:V.version,route:p.route,id:p.id,version:p.version,notes:p.notes,
      readback:p.built?.key===V.buildKey(p)?p.built.receipt:undefined,
      sound:p.sound?.kind==='custom'?{kind:'custom',volume:p.sound.volume}:p.sound,
      trials:V.trials(p).map(t=>({item:display(t.label),state:p.trials[t.id]||'pending'})),source:p.sourceKey,
      checks:(c.checks||[]).map(({level,title})=>({level,title:display(title)})),logs:(c.logs||[]).map(({level,title})=>({level,title:display(title)}))}));
  });
  const stockHandling=p=>p.route==='addon'&&p.donor&&p.donor!=='phoenix';
  register('tune','导出操控方案',async c=>{
    const p=c.store.data;
    if(stockHandling(p))throw Error('此参考车沿用原车操控，没有独立的 Phoenix 操控方案。');
    return out(base(p)+'-handling.json',json({schema:1,profile:'phoenix',model:p.id,values:V.tuneValues(p)}));
  });
  register('kit','导出制作资料',async c=>{
    const p=c.store.data; V.validTarget(p);
    const plan=stockHandling(p)?{profile:p.donor,mode:'stock',applied:false}:{profile:'phoenix',values:V.tuneValues(p),applied:false};
    const entries={'recipe.json':json(p),'handling-plan.json':json(plan)};
    if(c.model)entries['vehicle.glb']=new Uint8Array((await V.api.get('exporter','source').build(c)).bytes);
    const required=V.api.get('route',p.route).required(p.id);
    entries['说明.txt']=instructions(['此包是制作资料，不能直接安装。','目标环境 VISE 0.9.0','需要另行准备的原生资源',...required,
      'GLB 和操控方案尚未编译到原生文件。不得用清单覆盖已有配置。'].join('\r\n'));
    if(p.route==='addon'){
      entries['draft/addons.tsv']=text(V.vise.indexLine(p.id,p.name)+'\n');
      entries['draft/resources.tsv']=text(V.vise.resourceList(p.id,c.files.some(f=>f.name===p.id+'_handlinginfo.zmt')));
    }
    return out(p.id+'-project.zip',archive(entries));
  });
  async function vehiclePackage(c,extras){
    const p=c.store.data; V.validTarget(p);
    const needsRebuild=!p.built&&(c.model||p.sourceKey)&&V.behavior?.plan(p);
    if(needsRebuild||p.built&&p.built.key!==V.buildKey(p))throw Error('源模型或编译配置已经变化，请重新编译或撤销相应修改。');
    const files=await editedFiles(c),check=await V.api.get('runtime','vise').inspect({route:p.route,id:p.id,donor:p.donor,files});
    if(!check.ok||check.checks.some(a=>a.level==='error'))throw Error('未通过原生预检。请在「原生」中查看缺失或冲突项。');
    const add=p.route==='addon', entries={}, manifest={version:1,route:p.route,id:p.id,sourceEditsApplied:!!p.built,compiler:p.built?(p.built.compiler||'phoenix-static-v1'):null,hashes:{}};
    const names=V.api.get('route',p.route).required(p.id);
    const handling=add&&files.some(f=>f.name===p.id+'_handlinginfo.zmt');
    if(handling)names.push(p.id+'_handlinginfo.zmt');
    const lampName=V.compiler?.lamps?.filename(add?p.donor:p.id);
    const lamps=lampName&&files.some(f=>f.name===lampName);
    if(p.built?.receipt?.some(t=>t.startsWith('游戏灯点 · '))&&!lamps)throw Error('此成品缺少灯点表，请重新制作。');
    if(lamps&&!add)names.push(lampName);
    const nativeOnly=!p.built&&!c.model&&!p.sourceKey;
    if(!add&&V.compiler?.beamSources?.has(p.id)&&(p.built?.receipt?.includes('前灯出光点与方向已逐档回读')||
      nativeOnly&&p.nativeBeams===p.id))manifest.sharedBeams=true;
    for(const name of names){
      const file=files.find(f=>f.name===name);
      if(!file)throw Error('缺少 '+name);
      const path=(add?'resources/':'mods/stream/'+p.id+'/')+name;
      const data=await file.arrayBuffer();
      entries[path]=new Uint8Array(data);
      manifest.hashes[path]=await digest(data);
    }
    if(add){
      // Bindings are compiler evidence, never loose overrides of a donor.
      if(lamps){
        const key='bindings/lamps.zmt';
        entries[key]=new Uint8Array(await files.find(f=>f.name===lampName).arrayBuffer());
        manifest.hashes[key]=await digest(entries[key]);names.push(lampName);
      }
      if(p.built&&Object.keys(p.build.exhaust||{}).length||nativeOnly&&p.nativeExhaust===p.donor)manifest.sourceExhaust=true;
      const behavior=(p.built||nativeOnly)&&V.behavior?.plan(p);
      if(behavior)manifest.transport=behavior;
      entries['index/addons.tsv']=text(V.vise.indexLine(p.id,p.name)+'\n');
      entries['index/resources.tsv']=text(V.vise.resourceList(p.id,handling));
    }
    const badges=files.filter(f=>V.badges?.extra?.(f.name));
    if(p.built?.receipt?.some(t=>/^(车标图案|车身涂装|内饰材质) · /.test(t))&&badges.length!==3)throw Error('此成品缺少车标、涂装或内饰资源，请重新制作。');
    for(const f of badges){
      const key='badges/'+f.name;
      entries[key]=new Uint8Array(await f.arrayBuffer());
      manifest.hashes[key]=await digest(entries[key]);names.push(f.name);
    }
    if(extras){
      manifest.displayName=p.name;
      manifest.author=extras.author||'';
      if(extras.preview)entries['preview.png']=extras.preview;
      if(extras.editable){
        // A saved project may contain an older menu label or an unrelated environment report.
        const editable=c.files.filter(f=>names.includes(f.name));
        if(add)for(const n of ['addons.tsv','resources.tsv'])editable.push(new File([entries['index/'+n]],n));
        entries['project.viwork']=await V.io.pack({...c,files:editable});
      }
    }
    if(p.sound)await V.engineSound.write(p,entries,manifest);
    entries['workshop.json']=json(manifest);
    entries['说明.txt']=instructions([add?'新增车型 · 原生资源暂存包':'替换车型 · VISE 0.9.0 模型覆盖包',
      add?'此包未生成本机启动目录和原车关联。需匹配的宿主完成启动准备与注册。不要直接覆盖全局索引。':
      manifest.sharedBeams?'请用新版 Windows 工坊安装到独立试车配置。单独复制模型会缺少远景投射。':
      badges.length||lamps?'请使用 Windows 版 PROJECT OASIS 0.10.2 或更新版本安装完整车辆包，单独复制三个模型文件将缺少附加资源。':'关闭游戏，使用已启用 vise-vfs 的独立测试目录。检查同名冲突后，按目录放入 mods/stream。停用时移出本包的专属子目录。',
      ...(Object.values(p.build.plates||{}).some(x=>x?.surface&&!x.off&&!x.model)?
        ['请使用 Windows 版 PROJECT OASIS 0.10.3 或更新版本安装并核对运行日志。']:
        manifest.transport||manifest.sharedBeams||lamps||p.built?.receipt?.includes('前灯出光点与方向已逐档回读')?
        ['请使用 Windows 版 PROJECT OASIS 0.10.2 或更新版本安装并核对运行日志。']:
        stockHandling(p)?['参考车为 '+p.donor+'，沿用原厂操控和部件，请使用 Windows 版 PROJECT OASIS 0.9.0 或更新版本完成注册。']:[]),
      ...(lamps?[add?'独立灯点已封装，安装时仅写入新增车型。':'本车包含灯点目录 '+lampName+'。同目录只可启用一份，切换前请停用另一份。']:[]),
      ...(manifest.sourceExhaust?['已指定排气口。安装时停用参考车尾管挂件，保留自定义尾气和回火位置。']:[]),
      ...(p.sound?['请使用 Windows 版 PROJECT OASIS 0.9.2 或更新版本安装声浪。',manifest.engineSound?
        '发动机声浪 · '+manifest.engineSound:'自定义声浪叠加 · '+manifest.soundVolume+'%。请安装工坊菜单，从工坊启动并保持工坊运行。']:[]),
      p.built?'静态几何候选。保留模板关联，外观、交互和车损需另行验证。':'外部原生文件。GLB 编辑未编入。',
      '外部贴图库、额外脚本和操控目录不会自动合入。请核对车辆依赖，在隔离配置重启并实测。'].join('\r\n'));
    return out(p.id+(extras?'.viCAR':(add?'-addon-staging':'-vise-replace')+'.zip'),archive(entries));
  }
  register('native','导出原生资源包',c=>vehiclePackage(c));
  register('vicar','车辆包',c=>vehiclePackage(c,c.packageOptions||{}));
})();
