(() => {
  'use strict';
  const V=globalThis.VW,{$,icon,esc,btn,modal,busy,toast}=V.ui;
  function folder(work){
    const picker=$('#vehicle-folder');
    if(!('webkitdirectory' in picker))return toast('请将车辆文件夹拖入窗口，或直接选择 GLB 文件。',true);
    picker.value='';
    picker.onchange=()=>{
      const files=Array.from(picker.files);
      picker.value='';
      if(files.length)busy(()=>work(files),'正在识别车辆文件夹…');
    };
    picker.click();
  }
  function choose(files,route,accept){
    const groups=V.discovery.candidates(files);
    if(groups.length===1&&groups[0].variants.length===1)
      return accept(groups[0].variants[0].file,route);
    function show(){
      const d=$('#dialog');
      modal('选择你的汽车',`<p>找到 ${groups.length} 辆车。${route?'选好后将导入当前工程。':'先看模型，再决定怎么使用。'}</p>
        ${groups.length>5?'<input type="search" id="match-filter" placeholder="按名称或目录查找" aria-label="查找车辆">':''}
        <div id="vehicle-list">${groups.map((group,i)=>`
          <article class="vehicle-match">
            <div class="match-line">${icon('car',20)}<strong translate="no">${esc(group.name)}</strong><span class="push"></span>
              ${btn('use:'+i,route?'导入':'查看模型','arrow-right','small primary')}</div>
            ${group.variants.length>1?`<select aria-label="选择 ${esc(group.name)} 的模型版本" id="variant-${i}">${group.variants.map(({file,info},j)=>V.ui.oz(j,file.name+(info.material?' · 材质版':''))).join('')}</select>`:''}
            <div class="match-info" id="path-${i}"></div>
          </article>`).join('')}</div>
        <p hidden id="no-results">没有匹配的车辆，试试其他关键词。</p>`);
      groups.forEach((g,i)=>{
        const select=$('#variant-'+i);
        function describe(){
          const {file,relative}=g.variants[Number(select?.value||0)];
          $('#path-'+i).textContent=relative+'  ·  '+(file.size/V.io.MiB).toFixed(1)+' MiB';
        }
        if(select)select.onchange=describe;
        describe();
      });
      const list=$('#vehicle-list'), filter=$('#match-filter');
      if(filter)filter.oninput=()=>{
        const term=filter.value.trim().toLowerCase();
        let count=0;
        groups.forEach((g,i)=>{
          list.children[i].hidden=!(g.dir+g.name).toLowerCase().includes(term);
          if(!list.children[i].hidden)count++;
        });
        $('#no-results').hidden=count>0;
      };
      list.onclick=e=>{
        const button=e.target.closest('button[data-do]');
        if(!button)return;
        e.stopPropagation();
        const [,i]=button.dataset.do.split(':');
        const {file}=groups[i].variants[Number($('#variant-'+i)?.value||0)];
        d.close();
        busy(()=>accept(file,route,show),'正在读取 '+file.name+'…');
      };
      d.addEventListener('close',()=>{list.onclick=null;list.replaceChildren()},{once:true});
    }
    show();
  }
  Object.assign(V.ui,{folder,chooseVehicle:choose});
})();
