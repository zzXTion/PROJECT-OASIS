// Only called after the editor has shown and confirmed the exact test IDs.
// Native commits are per car. Never roll back a completed car on a later error.
(()=>{
  'use strict';
  const V=globalThis.VW;
  const check=(ok,message)=>{if(!ok)throw Error(message)};
  function copyPlan(plan){
    check(Array.isArray(plan)&&plan.length>0&&plan.length<=17,'对照组数量有误。');
    const run=plan[0]?.id?.split?.('_')[1];
    return Array.from(plan,(row,i)=>{
      const {id,displayName,group}=row||{};
      check(typeof group==='string'&&/^[A-Q]$/.test(group)&&(!i||group>plan[i-1].group)&&
        typeof run==='string'&&/^[a-f0-9]{8}$/.test(run)&&id==='mat_'+run+'_'+group.toLowerCase(),
        '实验编号或组别顺序有误。');
      check(displayName==='MAT '+group+' / '+run,'请核对实验车名称和批次。');
      return Object.freeze({id,displayName,group});
    });
  }
  V.ui.cabinBatch=async function({plan,build,progress=()=>{},stopped=()=>false}){
    const D=V.desktop,rows=copyPlan(plan),done=[];
    check(D?.available&&D.installIndependent&&D.work,'请在 Windows 工坊中加入车库。');
    const live=()=>check(!stopped(),'实验已停止。');
    let profile,runner,pending;
    async function current(){
      const p=await D.call('profile.current');
      check(p?.saved&&p.id&&(!profile||p.id===profile&&p.runner===runner),'车库配置已变化，请重新核对。');
      return p;
    }
    function roster(cars){
      check(Array.isArray(cars),'无法读取独立车库清单。');
      check(cars.length+rows.length-done.length<=32,'剩余独立车辆名额不足，最多 32 辆。');
      const occupied=new Set(cars.map(c=>c.id.toLowerCase()));
      for(const row of rows){
        if(done.includes(row.group))check(occupied.has(row.id),'已写入的实验车清单发生变化。');
        else check(!occupied.has(row.id),'编号 '+row.id+' 已存在，未覆盖。');
      }
    }
    async function run(){
      live();
      const cfg=await current();
      profile=cfg.id;runner=cfg.runner;
      progress('正在核对所有实验编号和车库容量…');
      // Each native plan checks the normal vehicle roster as well. Release
      // its token before requesting another or handing off to the installer.
      for(const {id,displayName} of rows){
        live();
        const p=await D.call('garage.independentPlan',{id,displayName});
        check(p?.token,'未收到车库预检令牌。');
        try{roster(p.previous)}
        finally{await D.call('garage.independentCancel',{token:p.token})}
      }
      for(const row of rows){
        live();
        const report=text=>progress(row.group+' 组 · '+text);
        report('正在生成 '+row.id+'…');
        const result=await build(row);
        live();
        check(result?.files&&result.summary?.id===row.id&&result.summary.appearance?.cabinNative?.group===row.group,
          row.group+' 组生成结果与确认的实验编号或组别不符。');
        await current();
        live();
        // The firstSample path checks that this ID is new in the actual
        // desktop plan and rechecks our state before uploading anything.
        const firstSample=async()=>{
          await current();
          roster((await D.call('garage.independent')).cars);
          live();
        };
        pending=row.group;
        const receipt=await D.installIndependent(result,row.displayName,report,{firstSample});
        check(receipt?.enabled&&receipt.id===row.id&&!receipt.updated,'没有收到匹配的新增车辆回执。');
        done.push(row.group);pending=null;
        // Bridge.independentCommit already invokes SyncAfterChange under
        // the user's menu policy. A menu problem is not a failed install.
        const p=await current();
        D.setup?.update?.(p);
        check(!p.menuIssue,'车辆已写入，请在「我的车库」重试同步菜单。'+(p.menuIssue||''));
        report(p.directVise&&!p.autoMenu?'已加入。请在「我的车库」同步菜单。':'已加入并启用。');
      }
    }
    // D.work catches exceptions and returns undefined when busy. Pass
    // failures through the lock so the editor can show partial completion.
    const outcome=await D.work(async()=>{
      try{await run();return {ok:true}}catch(error){return {error}}
    },'正在准备内饰对照组…');
    if(!outcome?.ok){
      const reason=outcome?String(outcome.error?.message||outcome.error):'工坊忙，请稍候。';
      const state=done.length?'已确认写入 '+done.join('、')+' 组。':'目前没有确认写入的组。';
      throw Error(reason+' '+state+(pending?pending+' 组状态待确认。':'')+'请先核对车库，避免重复添加。');
    }
    return done;
  };
})();
