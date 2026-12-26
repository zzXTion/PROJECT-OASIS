(() => {
  'use strict';
  const V=globalThis.VW,{$,icon,esc,btn,modal,busy,toast}=V.ui;
  const t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
  function textureNotice(count){
    toast(t('已嵌入 '+count+' 张外部贴图。原文件未修改。','Embedded '+count+' external texture'+(count===1?'':'s')+'. Original files unchanged.'));
  }
  function textureIssues(file,issues){
    const labels={
      missing:t('未找到','Missing'),ambiguous:t('有多个同名文件','Multiple matches'),
      invalid:t('路径无效或超出所选目录','Invalid path or outside the selected folder'),
      unsupported:t('格式不支持','Unsupported format'),external:t('无法读取外部地址','Non-local reference'),
      inline:t('内嵌图片格式不支持','Unsupported embedded image'),unreadable:t('文件无法读取','Unreadable file'),
      invalidImage:t('图片损坏或格式不符','Invalid image'),size:t('嵌入后超出 210 MiB','Exceeds 210 MiB with textures')
    };
    const has=key=>issues.some(row=>row.error===key);
    const retry=!has('external')&&!has('unsupported')&&!has('inline');
    const help=[];
    if(has('missing')||has('invalid')||has('unreadable'))help.push(t(
      '请选择同时包含 GLB 和贴图的文件夹，保留原来的子文件夹结构。',
      'Choose the folder containing both the GLB and its textures. Keep the original subfolders.'));
    if(has('ambiguous'))help.push(t('有同名贴图。请只选择这辆车的文件夹，或按模型中的路径放好文件。','Choose just this car’s folder or restore the original paths to distinguish files with the same name.'));
    if(has('unsupported')||has('inline')||has('invalidImage'))help.push(t(
      '请使用有效的 PNG、JPEG 或 WebP。转换格式后也要更新模型中的文件引用。',
      'Use valid PNG, JPEG or WebP images. If you convert a file, update its reference in the model too.'));
    if(has('external'))help.push(t('不会读取网络地址。请在导出工具中改用本地相对路径或嵌入图片。','OASIS does not fetch remote files. Export with local relative paths or embedded images.'));
    if(has('size'))help.push(t('请减小贴图体积。模型与贴图合计不能超过 210 MiB。','Reduce texture sizes so the combined model fits within 210 MiB.'));
    const title=issues.every(row=>row.error==='missing')?t('需要模型的贴图','Textures needed'):t('请检查贴图','Check textures');
    const d=$('#dialog'),overlay=$('#busy'),wasBusy=!overlay.hidden;
    modal(title,'<section class="os-import os-texture-issues" translate="no"><strong>'+esc(file.name)+'</strong>'+
      help.map(s=>'<p>'+esc(s)+'</p>').join('')+
      '<ul>'+issues.map(({error,name})=>'<li><bdi>'+esc(name)+'</bdi> · '+esc(labels[error])+'</li>').join('')+'</ul>'+
      (retry&&'webkitdirectory' in $('#vehicle-folder')?
        btn('folder',t('选择文件夹','Choose folder'),'folder-open'):'')+
      btn('close',t('取消导入','Cancel import'))+'</section>');
    overlay.hidden=true;
    // Resume this exact import (including a garage edit) after picking a folder.
    // The outer busy call owns the operation, so do not start a second one.
    return new Promise(resolve=>{
      const pick=d.querySelector('[data-do="folder"]');
      let selection;
      function finish(){
        if(d.open)return;
        d.removeEventListener('close',finish);
        if(pick)pick.onclick=null;
        overlay.hidden=!wasBusy;
        resolve(selection);
      }
      d.addEventListener('close',finish);
      if(pick)pick.onclick=e=>{
        e.stopPropagation();
        const input=document.createElement('input');
        input.type='file';input.webkitdirectory=true;input.multiple=true;
        input.onchange=()=>{
          if(!d.open||!pick.isConnected||!input.files.length)return;
          const items=Array.from(input.files);
          const models=items.filter(f=>f.name===file.name&&f.size===file.size);
          selection={items,relative:models.length===1?models[0].webkitRelativePath:file.name};
          d.close();
        };
        input.click();
      };
    });
  }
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
    const load=({file,relative},again)=>accept(file,route,again,{items:files,relative});
    if(groups.length===1&&groups[0].variants.length===1)
      return load(groups[0].variants[0]);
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
        const variant=groups[i].variants[Number($('#variant-'+i)?.value||0)];
        d.close();
        busy(()=>load(variant,show),'正在读取 '+variant.file.name+'…');
      };
      d.addEventListener('close',()=>{list.onclick=null;list.replaceChildren()},{once:true});
    }
    show();
  }
  Object.assign(V.ui,{folder,chooseVehicle:choose,textureIssues,textureNotice});
})();
