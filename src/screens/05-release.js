(() => {
  const V=globalThis.VW,{$,rows,btn,esc,hint,kv,pick,download,toast,identity}=V.ui;
  V.api.register('screen',{api:1,id:'verify',label:'检查',icon:'search-check',order:5,
    render(c,left,right){
      const p=c.store.data;
      const results=V.api.all('rule').flatMap(rule=>{try{return rule.run({project:p,model:c.model})}
        catch(e){return [{title:rule.label,level:'error',detail:e.message}]}});
      left.innerHTML=`<h2>离线检查</h2>${rows(results)}
        <h3>原生预检</h3>${btn('preflight','检查本次资源','scan-line','light block')}
        ${c.files.length?btn('screen:native','查看已选文件','layers','plain block'):btn('native','选择资源','folder-plus','plain block')}
        ${rows(c.checks)}`;
      right.innerHTML=`<h3>运行日志</h3><p>选择同一场游戏的 vise.log 或 ViceHook.log。逐份分析最近会话。</p>
        ${V.desktop?.available&&!V.desktop.setup?.profile?.directVise?btn('garage-log','读取本次启动日志','file-text','primary block'):''}
        ${btn('read-log','选择日志','file-text','light block')}
        ${c.logs.length?rows(c.logs):hint('日志只保留在本次窗口。车标显色、灯光和维修效果需要进游戏观察。')}
        ${btn('screen:trials','填写试车记录','clipboard-check','light block')}`;
    }
  });
  V.api.register('screen',{api:1,id:'trials',label:'试车',icon:'clipboard-check',order:6,
    render(c,left,right){
      const p=c.store.data,tasks=V.trials(p);
      left.innerHTML=`<h2>实机验收</h2><p>建议在同一配置中逐项观察。选择「异常」可查看排查方法，再点同一项可取消。</p>
       ${tasks.map(t=>`<div class="trial"><b>${esc(t.label)}</b><p>${esc(t.task)}</p>
         <div class="row">${[['pass','正常'],['fail','异常'],['skip','略过']].map(([k,l])=>btn('trial:'+t.id+':'+k,l,'','small '+(k==='pass'?'ok':''),'aria-pressed="'+(p.trials[t.id]===k)+'"')).join('')}</div>
         <details ${p.trials[t.id]==='fail'?'open':''}><summary>${esc(t.symptom)}</summary><p>${esc(t.help)}</p>
         ${c.model&&V.guideFit.jobs[t.id]?btn('walk:step:'+V.guideFit.jobs[t.id],'返回'+V.guideFit.classNames[V.guideFit.jobs[t.id]]+'调整','arrow-left','light block'):''}</details></div>`).join('')}`;
      right.innerHTML=`<h3>修订 ${p.version} · 试车记录</h3>${[['pass','通过'],['fail','异常'],['skip','略过'],[undefined,'待测']].map(([k,l])=>kv(l,tasks.filter(t=>p.trials[t.id]===k).length)).join('')}
        ${hint('修改车型、模型、操控或原生文件会重置本版试车结论。改动前请保存当前工程。')}
        <label class="field">复现步骤与备注<textarea rows="6" id="notes" maxlength="6000" placeholder="环境、操作顺序、预期与实际表现">${esc(p.notes)}</textarea></label>
        ${V.desktop?.available&&!V.desktop.setup?.profile?.directVise?btn('trial-save','记入我的车库','clipboard-check','primary block'):''}
        ${btn('download:report','导出诊断记录','file-text','light block')}<p>报告包含备注、车型名、源摘要和检查标题。分享前请检查个人信息。</p>`;
      $('#notes').onchange=e=>c.store.commit(x=>x.notes=e.target.value,'record');
    },
    act(c,action){
      const [op,id,flag]=action.split(':');if(op!=='trial')return;
      const at=$('#panel').scrollTop;
      c.change(p=>{if(p.trials[id]===flag)delete p.trials[id];else p.trials[id]=flag},'record');
      $('#panel').scrollTop=at;
    }
  });
  V.api.register('screen',{api:1,id:'export',label:'导出',icon:'package',order:9,
    render(c,left,right){
      const p=c.store.data,add=p.route==='addon';
      left.innerHTML=`<h2>导出与交付</h2>
        ${V.desktop?.available?btn(c.files.length?'deliver':'make',c.files.length?'检查并安装到车库':'制作并检查安装','package','primary block'):''}
        ${btn('community-export','导出 .viCAR 车辆包','download','light block')}
        <h3>可编辑工程</h3><p>保留源模型、分件修改、原生文件、UV 调整、操控方案和试车结果。</p>
        ${btn('save','保存 .viwork','save','primary block')}
        <hr><h3>模型与制作资料</h3><p>项目配方、编辑后的模型和待编译清单。供继续制作，不能直接安装。</p>
        ${btn('download:source','导出修改后的 GLB','box','light block',c.model?'':'disabled')}
        ${btn('download:kit','制作资料 ZIP','archive','light block')}
        ${btn('download:report','试车诊断记录','file-check','light block')}
        <hr><h3>原生文件</h3>
        <p>${add?'按 VISE 0.9.0 核对已编译的三档模型和新增定义，输出资源与独立索引。仍需匹配的启动目录和注册。':'按已编译或导入的三档原生模型和已应用的 UV 变更，生成 mods/stream 目录。'}</p>
        ${btn('check-package','预检并生成'+(add?'新增暂存包':'替换模型包'),'package','primary block')}
        ${hint('导出 ZIP 只保存文件。GLB 几何改动需要重新编译。独立贴图、额外组件和本机操控表未合入原生包。','warn')}`;
      right.innerHTML=identity(p)+`<hr><h3>交付范围</h3>${kv('源模型修改',Object.keys(p.edits).length+' 个部件')}
       ${kv('原生输入',c.files.length+' 份')+kv('原生 UV',Object.values(p.uv).flat().length+' 项')}
       ${add&&V.vise.supportsAddon(p.donor)?`<h3>独立定义</h3><p>用本机 1.0.2.1 的 packs.rpf 生成所选参考车的独立定义。另存后在「原生」页加入工程。</p>${btn('definition','生成车辆定义','file-up','light block')}`:''}
       ${btn('screen:native','管理原生资源','layers','light block')}${hint('工程及本机生成文件可能包含游戏素材，仅供本机测试。请勿直接分发。')}`;
    },
    act(c,action){
      if(action==='community-export')return V.desktop.share(c);
      if(action==='definition'){
        const p=c.store.data;V.validTarget(p);
        if(!V.vise.supportsAddon(p.donor)||p.route!=='addon')throw Error('请选择可独立新增的参考车。');
        return V.desktop.file('packs',async f=>download({name:p.id+'_vehicleinfostr.zmt',bytes:await V.vise.createVehicleInfo(f,p.id,p.donor)}));
      }
      if(action==='check-package')return V.ui.busy(async()=>{
        const result=await c.preflight();
        if(!result.ok){c.tabTo('verify');return toast('发现未通过项，请先核对原生文件。',true)}
        await c.export('native');
      });
    }
  });
})();
