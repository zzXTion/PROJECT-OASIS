// Optional panel. The base archive, project settings, ordinary Add button
// and current vehicle remain unchanged while running comparison builds.
(()=>{
  'use strict';
  const V=globalThis.VW;
  const t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
  const title=g=>({
    A:t('原配色与采样基准','Original colours and sampling'),
    B:t('对比 A · 辅助坐标改为 (0, 1)','vs A · auxiliary UVs at (0, 1)'),
    C:t('对比 A · 位置 8 引用白图','vs A · white map in slot 8'),
    D:t('对比 A · 位置 0 引用白图','vs A · white map in slot 0'),
    E:t('色卡基准','Reference chart'),
    F:t('对比 E · 位置 8 引用白图','vs E · white map in slot 8'),
    G:t('对比 E · 位置 0 引用白图','vs E · white map in slot 0'),
    H:t('对比 A · 新版材质方案','vs A · new material setup'),
    I:t('对比 E · 新版方案加色卡','vs E · new setup with chart'),
    J:t('对比 A · 位置 0 引用公用控制图','vs A · common control map in slot 0'),
    K:t('对比 E · 位置 0 引用公用控制图','vs E · common control map in slot 0'),
    L:t('对比 A · 第一层染色设为 0','vs A · first tint set to 0'),
    M:t('对比 A · 第二层染色设为 0','vs A · second tint set to 0'),
    N:t('对比 A · 两层染色都设为 0','vs A · both tints set to 0'),
    O:t('对比 H · 新版保留两层染色','vs H · new setup with both tints at 1'),
    P:t('对比 E · 色卡 Alpha 改为 0','vs E · chart alpha set to 0'),
    Q:t('对比 I · 新版色卡 Alpha 改为 0','vs I · new setup with chart alpha at 0')
  })[g];
  function make(parent,tag,text,cls){
    const node=document.createElement(tag);
    if(text)node.textContent=text;
    if(cls)node.className=cls;
    parent.append(node);return node;
  }
  function button(parent,label,cls='os-action'){
    const b=make(parent,'button',label,cls);b.type='button';return b;
  }
  V.ui.cabinTestReady=function({host,base,rebuild,installable,stopped,lock,warning}){
    const engine=V.native3engine.cabinLab;
    const run=crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8,'0');
    const disabled=new Set(),checks=new Map();
    host.replaceChildren();host.parentElement.hidden=false;
    make(host,'p',t('先拍 A 与 H，再按需要补测。各组从同一 GLB 单独生成，保留普通车。请固定车位、时间、视角和天气，等曝光稳定后再截图。',
      'Start with A and H. Each test rebuilds the same GLB with a separate ID. Use the same position, time, camera and weather. Let exposure settle before each screenshot.'));
    make(host,'strong',t('实验批次 ','Test batch ')+run);
    const presets=make(host,'div','','lab-shortcuts');
    for(const pattern of ['AH','AHO','ALMN','ABCD','EFGI','AEJK','EIPQ']){
      const b=button(presets,[...pattern].join(' · '));
      b.onclick=()=>select(pattern);
    }
    const list=make(host,'div','','lab-options');
    for(const {group} of engine.groups){
      const row=make(list,'label');
      const input=make(row,'input');input.type='checkbox';input.value=group;
      input.id='nv-lab-group-'+group;
      make(row,'b',group);make(row,'span',title(group));
      checks.set(group,input);
      input.onchange=update;
    }
    make(host,'p',t('白图和控制图来自原车。色卡以灰阶与彩色条带替代内饰底色，仅用于测量。',
      'The white and control maps use stock references. The test chart replaces cabin colours with gray and coloured bands.'));
    const plan=button(host,'','os-action os-good');plan.id='nv-lab-plan';
    const detail=make(host,'div','','lab-confirm');detail.hidden=true;
    const note=make(host,'p','','lab-note');note.setAttribute('role','status');
    const offline=make(host,'details','','lab-offline');
    make(offline,'summary',t('单组离线导出','Export one comparison'));
    make(offline,'p',t('点击字母生成并下载独立压缩包。离线导出不写入车库。','Click a letter to build and download a ZIP. No garage changes.'));
    const files=make(offline,'div','','lab-shortcuts');
    function picked(){
      return [...checks].filter(([,box])=>box.checked&&!box.disabled).map(([g])=>g);
    }
    function update(){
      detail.hidden=true;detail.replaceChildren();
      const n=picked().length;
      plan.textContent=t('核对 '+n+' 辆实验车','Review '+n+' test builds');
      plan.disabled=!n;
      note.textContent=installable?t('确认前请先退出游戏。','Exit the game before confirming.'):
        t('当前为离线页面。加入车库需使用 Windows 工坊。','Use the Windows workshop to add vehicles to your garage.');
    }
    function select(pattern){
      for(const [g,box] of checks)box.checked=!box.disabled&&pattern.includes(g);
      update();
    }
    function progress(message){
      note.textContent=message;
      for(const node of document.querySelectorAll('#busy span,.os-progress'))node.textContent=message;
    }
    async function build(row){
      const next=await rebuild(row.id,line=>{
        if(stopped())throw Error(t('生成已停止。','Build stopped.'));
        progress(row.group+' · '+line);
        return new Promise(resolve=>setTimeout(resolve,12));
      },{group:row.group});
      return engine.checkBuild(base,next,row);
    }
    for(const {group} of engine.groups){
      const b=button(files,group);b.title=title(group);
      b.onclick=async()=>{
        if(stopped())return;
        lock(true);
        try{
          const [row]=engine.plan(run,[group]);
          const pack=await build(row);
          if(stopped())return;
          V.ui.download({name:row.id+'.zip',bytes:globalThis.fflate.zipSync(pack.files,{level:1})});
          note.textContent=t('已生成离线包 ','Built ')+row.id+'.zip';
        }catch(e){note.textContent=e.message}finally{lock(false)}
      };
    }
    plan.onclick=()=>{
      if(stopped()||!picked().length)return;
      const rows=engine.plan(run,picked());
      detail.replaceChildren();detail.hidden=false;
      make(detail,'strong',t('将新增并启用 '+rows.length+' 辆','Add and enable '+rows.length+' vehicles'));
      for(const row of rows)make(detail,'code',row.displayName+'  ·  '+row.id);
      make(detail,'p',t('逐车加入，不覆盖已有编号。如果中途停止，已加入的车辆会保留。试车后可在「我的车库」按 MAT 批号移除。',
        'Each vehicle is added separately. Existing IDs are protected. Any finished additions remain if interrupted. Remove the MAT vehicles in My garage after testing.'));
      if(warning)make(detail,'p',warning,'lab-warn');
      const confirm=button(detail,t('确认加入 '+rows.length+' 辆实验车','Add '+rows.length+' vehicles'),'os-action os-good');
      confirm.id='nv-lab-confirm';confirm.disabled=!installable;
      button(detail,t('取消','Cancel')).onclick=()=>{detail.hidden=true;detail.replaceChildren()};
      detail.scrollIntoView({block:'nearest'});
      confirm.onclick=async()=>{
        if(!installable||stopped()||!detail.contains(confirm)||rows.some(r=>disabled.has(r.group))||
            picked().join('')!==rows.map(r=>r.group).join(''))return;
        lock(true);confirm.disabled=true;
        // A lost reply can mean a native commit did happen. Do not retry
        // the same batch or let a stale confirmation update an existing car.
        for(const {group} of rows){
          disabled.add(group);
          const box=checks.get(group);box.disabled=true;box.checked=false;
        }
        try{
          const done=await V.ui.cabinBatch({plan:rows,stopped,progress,build});
          update();
          note.textContent=t('已加入 ','Added ')+done.join(' · ')+' / '+run+t('。在新增载具中寻找 MAT。如未自动同步，请打开车库同步菜单。',
            '. Look for MAT in the add-on menu. Sync in My garage if needed.');
        }catch(e){
          update();
          note.textContent=e.message+t(' 如需重试，请先核对车库，重新生成基准后再选组。',' Check the garage first. Rebuild the base before retrying.');
        }finally{lock(false);note.scrollIntoView({block:'nearest'})}
      };
    };
    select('AH');
  };
})();
