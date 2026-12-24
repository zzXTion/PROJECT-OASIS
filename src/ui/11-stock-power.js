// Preview a stock setup without editing workshop values or adding undo entries.
(()=>{
  'use strict';
  const V=globalThis.VW;
  V.ui.stockPower=({el,locked,change,applyStock,getStock,canKeepSound})=>{
    const api=V.stockPower,en=V.i18n?.locale==='en',t=(zh,english)=>en?english:zh;
    const classes=en?
      ['Compact','Sedan','SUV','Coupe','Muscle','Sports classic','Sports','Super','Motorcycle','Off-road','Industrial','Utility','Van','Cycle','Boat','Helicopter','Plane','Service','Emergency','Military','Commercial']:
      ['紧凑车','轿车','SUV','轿跑','肌肉车','经典跑车','跑车','超级跑车','摩托车','越野车','工业车辆','工具车','厢型车','自行车','船艇','直升机','飞机','服务车辆','紧急车辆','军用车辆','商用车辆'];
    classes[29]=t('皮卡','Pickup');
    classes[30]=t('四轮越野摩托','Quad bike');
    const group=c=>c.notes.includes('quad')?30:c.cls===28?29:c.cls;
    const className=id=>classes[id]||t('类别 ','Class ')+id;
    const notes={
      mixed:t('同时含发动机和电机音频。试车台仅模拟主要驱动。','Has engine and motor audio. The bench simulates the primary drive.'),
      multi:t('原厂电驱有多个传动比，沿用游戏配置。','The original electric drive retains its multiple ratios.'),
      motor:t('原车仅含电机音频，保留原厂传动设定。','Motor-only audio with the original transmission.'),
      quad:t('四轮越野摩托。车身与坐姿仍使用自定义车的设置。','Quad bike. Body and seating still use your custom setup.')
    };
    const name=id=>V.vehicles?.get?.(id)?.name||id;
    const cars=api.cars.slice().sort((a,b)=>name(a.id).localeCompare(name(b.id))||a.id.localeCompare(b.id));
    const index=new Map(cars.map(c=>[c.id,c]));
    const root=document.createElement('section');
    root.id='nv-stock-power';
    root.setAttribute('data-os-input','');
    root.innerHTML=`
      <div class="nsp-switch" role="group" aria-label="${t('参数来源','Settings source')}">
        <button type="button" id="nv-stock-manual">${t('手动调教','Manual')}</button>
        <button type="button" id="nv-stock-toggle" aria-controls="nv-stock-picker" aria-expanded="false">${t('套用原车','Use stock car')}</button>
      </div>
      <div class="nsp-body" hidden>
        <div id="nv-stock-current" hidden>
          <div class="nsp-meta">
            <strong id="nv-stock-status"></strong>
            <button type="button" id="nv-stock-edit" aria-controls="nv-stock-picker"></button>
          </div>
          <div id="nv-stock-summary"></div>
        </div>
        <div id="nv-stock-picker" hidden>
          <div class="nsp-search">
            <input type="search" id="nv-stock-search" autocomplete="off" spellcheck="false"
              placeholder="${t('车型名或 ID','Name or ID')}" aria-label="${t('搜索原车名或 ID','Find stock car by name or ID')}">
            <select id="nv-stock-class" aria-label="${t('车辆类别','Vehicle class')}"></select>
          </div>
          <select id="nv-stock-car" aria-label="${t('选择原车','Choose a stock car')}"></select>
          <div id="nv-stock-preview" hidden></div>
        </div>
        <div class="nsp-footer">
          <label><input id="nv-stock-sound" type="checkbox" checked>${t('随原车声浪','Use stock sound')}</label>
          <button id="nv-stock-apply" type="button" disabled>${t('应用参数','Apply settings')}</button>
        </div>
        <p id="nv-stock-message" role="status"></p>
      </div>`;
    const q=k=>root.querySelector('#nv-stock-'+k),search=q('search'),category=q('class'),car=q('car');
    const body=root.querySelector('.nsp-body'),manual=q('manual'),toggle=q('toggle'),edit=q('edit'),picker=q('picker');
    const preview=q('preview'),sound=q('sound'),apply=q('apply'),message=q('message'),status=q('status');
    category.add(new Option(t('全部类别','All classes'),''));
    for(const cls of [...new Set(cars.map(group))].sort((a,b)=>a-b))category.add(new Option(className(cls),String(cls)));
    const hint=t('套用原车基础操控和动力，保留独立 ID 与模型。应用后可在顶部撤销。','Use stock handling and power. Keep your ID and model. You can undo this change in the toolbar.');
    const applied=t('已沿用原车基础操控和动力，保留独立 ID 与模型。切回手动可恢复之前的调校。','Stock handling and power are active. Your ID and model stay intact. Switch to Manual to restore your previous tuning.');
    function say(text,error=false){
      message.textContent=text;
      message.classList.toggle('nsp-error',error);
    }
    const fmt=(v,unit='')=>Number.isFinite(v)?v+unit:'—';
    const label=id=>name(id)===id?id:name(id)+' · '+id;
    function render(node,c){
      const b=c.driveBiasFront;
      const drive=b===0?t('后驱','RWD'):b===1?t('前驱','FWD'):
        b>0&&b<1?t('四驱 · 前 ','AWD · ')+Number((b*100).toFixed(2))+t('%','% front'):'';
      const meta=document.createElement('div'),list=document.createElement('dl');
      meta.className='nsp-meta';
      const kind=document.createElement('strong'),gears=document.createElement('span');
      const kindText=c.notes.includes('mixed')?t('双动力音频','Engine & motor audio'):
        c.type==='ev'?t('纯电车','Electric'):t('燃油车','Combustion');
      kind.textContent=[kindText,drive].filter(Boolean).join(' · ');
      gears.textContent=fmt(c.gears,t(' 挡',c.gears===1?' gear':' gears'));
      meta.append(kind,gears);
      const values=[
        ['rpm',t('曲线最高转速','Max curve RPM'),fmt(c.maxRpm,' rpm')],
        ['speed',t('变速箱最高速度原值','Gearbox max (raw)'),fmt(c.maxSpeed)],
        ['mass',t('车重','Mass'),fmt(c.massKg,' kg')],
        ['kw',t('估算峰值功率','Est. peak power'),Number.isFinite(c.powerKw)?fmt(+c.powerKw.toFixed(1),' kW'):'—']
      ];
      for(const [key,title,value] of values){
        const cell=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');
        dt.textContent=title;dd.textContent=value;dd.dataset.stockMetric=key;cell.append(dt,dd);list.append(cell);
      }
      node.replaceChildren(meta,list);
      const extra=(c.notes||[]).map(k=>notes[k]).filter(Boolean);
      if(extra.length){
        const note=document.createElement('p');
        note.className='nsp-notes';note.textContent=extra.join(' ');node.append(note);
      }
    }
    let current,linked,editing=false;
    const choice=()=>editing?car.value:current;
    const changed=()=>index.has(choice())&&(choice()!==current||sound.checked!==linked);
    function refresh(){
      const id=choice(),candidate=editing&&id&&id!==current?index.get(id):null;
      const force=index.has(id)&&!canKeepSound(index.get(id));
      sound.disabled=force;
      if(force)sound.checked=true;
      body.hidden=!editing&&!current;
      picker.hidden=!editing;
      q('current').hidden=!current;
      q('summary').hidden=!!candidate;
      preview.hidden=!candidate;
      if(candidate)render(preview,candidate);
      toggle.setAttribute('aria-expanded',String(editing));
      edit.setAttribute('aria-expanded',String(editing));
      edit.textContent=editing?t('取消更换','Cancel'):t('更换','Change');
      apply.disabled=locked()||!changed();
      if(editing&&car.disabled)say(t('没有匹配的车辆，请换个关键词或类别。','No match. Try another name or class.'));
      else if(current&&changed())say(t('当前仍沿用 '+current+'。点「应用参数」确认更改。','Still using '+current+'. Click Apply settings to confirm.'));
      else say((current?applied:hint)+(force?t(' 手动声浪不匹配，已联动原车声浪。',' Using matching stock audio for this power source.'):''));
    }
    function filter(prefer){
      const text=search.value.trim(),lower=text.toLowerCase();
      const hits=text?new Set(V.vehicles?.search?.(text).map(c=>c.id)||[]):null;
      const rows=cars.filter(c=>(category.value===''||String(group(c))===category.value)&&
        (!hits||hits.has(c.id)||c.id.toLowerCase().includes(lower)||name(c.id).toLowerCase().includes(lower)));
      const exact=rows.find(c=>c.id.toLowerCase()===lower||name(c.id).toLowerCase()===lower);
      const options=rows.map(c=>new Option(label(c.id),c.id));
      const title=rows.length?t('选择原车','Choose a car')+' · '+rows.length:t('无匹配车型','No matches');
      car.replaceChildren(new Option(title,''),...options);
      car.disabled=!rows.length;
      car.value=exact?.id||rows.find(c=>c.id===prefer)?.id||((text||rows.length===1)?rows[0]?.id:'')||'';
      refresh();
    }
    function sync(){
      const value=getStock(),id=value?.id||'',useSound=value?.sound!==false;
      const active=!!id;
      root.dataset.mode=active?'stock':'manual';
      manual.setAttribute('aria-pressed',String(!active));
      toggle.setAttribute('aria-pressed',String(active));
      // History, reopening a project and external changes may all change the active car.
      // Unrelated edits must leave a search or uncommitted choice in progress.
      if(current!==id||linked!==useSound){
        current=id;linked=useSound;editing=false;
        sound.checked=linked;
        status.textContent=active?t('当前 · ','Active · ')+label(id):'';
        if(active&&index.has(id))render(q('summary'),index.get(id));
        else q('summary').replaceChildren();
        search.value='';category.value='';
        refresh();
      }
      apply.disabled=locked()||!changed();
    }
    function openPicker(){
      if(locked())return;
      editing=!editing;
      search.value='';category.value='';
      if(editing)filter(current);
      else{sound.checked=linked;refresh()}
    }
    function commit(id){
      if(locked()||(id&&!changed()))return;
      try{
        if(id)applyStock(id,{sound:sound.checked});
        else applyStock(null);
        change();sync();
      }catch(e){
        say(V.i18n?.text?.(e.message)||e.message||t('未能套用参数。','Could not apply settings.'),true);
      }
    }
    // Picker events stay out of the workshop form and project history.
    for(const evt of ['input','change'])root.addEventListener(evt,e=>e.stopPropagation());
    root.addEventListener('keydown',e=>{
      if(e.key==='Enter'&&e.target.tagName==='INPUT'){
        if(!e.isComposing)e.preventDefault();
        e.stopPropagation();
      }
    });
    search.oninput=()=>filter();
    category.onchange=()=>filter(car.value);
    car.onchange=refresh;sound.onchange=refresh;
    toggle.onclick=edit.onclick=openPicker;
    manual.onclick=()=>{
      if(current)commit(null);
      else if(editing)openPicker();
    };
    apply.onclick=()=>{if(choice())commit(choice())};
    el('motor-bar').before(root);
    sync();
    return {sync};
  };
})();
