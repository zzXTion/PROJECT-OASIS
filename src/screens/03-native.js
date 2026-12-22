(() => {
  const V=globalThis.VW,{$,icon,btn,esc,oz,hint,rows,kv,pick,toast,busy,download}=V.ui;
  const group=c=>c.active?.report.draws.find(d=>c.active.model.parts[d.partIndex]?.id===c.selected);
  function wireAxes(viewer,axes,prefix='native'){
    const field=name=>$('#'+prefix+'-'+name);
    const list=field('axis'),panel=field('motion'),slider=field('angle');
    function apply(){
      const row=axes.find(x=>x.key===list.value);
      panel.hidden=!row;slider.value='0';
      if(!row){viewer.assist(null);return}
      const {key,pivot,axis,ids,a,b}=row;
      const motion={ids,pivot,axis,radians:0};
      // A dynamic plate outline moves with the panel but keeps its ivory
      // colour. Only highlight the actual draws, not the simulated plate.
      const selected=row.drawCount===undefined?ids:ids.slice(0,row.drawCount);
      viewer.assist({ids:selected,hinge:{a,b,editable:false},nativeMotion:motion,steeringIds:key==='steering'?ids:[]});
      viewer.focusParts(ids,key==='steering'?'cockpit':key.endsWith('Door')?'side':key==='frontLid'?'front':'back');
      const limit=key==='steering'?180:key.startsWith('wing')?21:53;
      slider.min=-limit;slider.max=limit;
      field('count').textContent='已回读 '+selected.length+' 个绘制组。正反转仅检查干涉，实际行程请进游戏核对。';
      panel.scrollIntoView({block:'nearest'});
      slider.oninput=()=>{
        const degrees=+slider.value;
        field('degrees').textContent=degrees+'°';
        // Positive travel uses the guided editor's opening convention.
        motion.radians=row.sign*degrees*Math.PI/180;
        viewer.pose(ids,pivot,axis,motion.radians);
      };
      slider.oninput();
    }
    list.onchange=apply;
    field('close').onclick=()=>{slider.value='0';slider.oninput()};
    apply();
  }
  function axisControls(axes,prefix='native'){
    return `<label class="field">成品转轴<select id="${prefix}-axis">${oz('','静止 · 隐藏转轴')+axes.map(x=>oz(x.key,x.label)).join('')}</select></label>
      <div id="${prefix}-motion" hidden><label class="field"><span class="label">检查转动<output id="${prefix}-degrees">0°</output></span>
      <input id="${prefix}-angle" type="range" value="0" min="-53" max="53" aria-label="成品转动角度"></label>
      <button type="button" id="${prefix}-close" class="button small light">恢复静止</button><p id="${prefix}-count"></p></div>`;
  }
  Object.assign(V.native,{axisControls,wireAxes});
  function render(c,left,ins){
    const p=c.store.data,active=c.active,route=V.api.get('route',p.route),items=c.files.filter(f=>f.name.endsWith('.zft'));
    const axes=c.viewer&&active?.model.hingeAxes;
    left.innerHTML=`<h2>原生资源</h2>${btn('native','选择原生文件','folder-plus','primary block')}
      ${hint('可多选三档 ZFT、配套 ZMT、索引 TSV 或 vise-bundle.json。只读原文件。')}
      ${p.id?`<h3>${esc(p.id)} · 必需文件</h3>${route.required(p.id).map(n=>{
        const yes=c.files.some(f=>f.name===n);return `<div class="fileitem ${yes?'ready':''}">${icon(yes?'circle-check':'circle-dashed',15)}${esc(n)}</div>`;
      }).join('')}`:btn('screen:vehicle','设置车型内部名','car','light block')}
      ${items.length?`<label class="field">查看原生模型<select id="zft">${oz('','选择精度档')+items.map(f=>oz(f.name,f.name)).join('')}</select></label>`:''}
      ${active?`<label class="field">文件内层级<select id="lod">${Array.from({length:active.report.levels},(_,n)=>oz(n,'精度层 '+(n+1))).join('')}</select></label>`:''}
      ${active?.model.badgeAtlas?.livery?.length?`<h3>成品涂装 · ${active.model.badgeAtlas.livery.length} 组</h3>
        ${btn('focus-ink','查看成品涂装','focus','primary block')}${hint('取自当前层的实际几何和车包图集。基础车漆为示意色。')}`:''}
      ${active?.model.badgeAtlas?.choices.length?`<h3>成品车标 · ${active.model.badgeAtlas.choices.length} 组</h3>
       <label class="field">回读分件<select id="native-badge">${active.model.badgeAtlas.choices.map(x=>oz(x.id,x.name)).join('')}</select></label>
       ${btn('focus-native-badge','定位成品车标','focus','primary block')}`:''}
      ${axes?.length?axisControls(axes):''}
      ${c.files.length?`<div class="row">${btn('preflight','重新预检','refresh-cw','small light')}${btn('clear-native','移除全部','x','small plain')}</div><details><summary>查看全部 ${c.files.length} 份文件</summary>${c.files.map(f=>kv(f.name,(f.size/V.io.MiB).toFixed(2)+' MB')).join('')}</details>`:''}
      ${c.checks.length?'<h3>预检结果</h3>'+rows(c.checks):''}
      ${active?btn('source-view','返回源模型','box','light block'):''}`;
    if(items.length){
      $('#zft').value=active?.file.name||'';
      $('#zft').onchange=e=>{if(e.target.value)busy(()=>c.preview(e.target.value))};
    }
    if(active){$('#lod').value=active.level;$('#lod').onchange=e=>busy(()=>c.preview(active.file.name,+e.target.value))}
    if($('#native-badge'))$('#native-badge').onchange=()=>act(c,'focus-native-badge');
    if(axes?.length)wireAxes(c.viewer,axes);
    inspect(c);
  }
  function inspect(c){
    const ins=$('#inspector'),a=c.active,d=group(c);
    if(!a){
      ins.innerHTML=`<h3>原生模型检查</h3>${hint('在左侧载入 ZFT 后可选中绘制组，查看、平移或回写纹理坐标。')}<p>支持已识别的未压缩 RSC8 布局。只回写匹配的 UV 通道，保留几何与骨架。</p><hr>${btn('screen:export','查看交付选项','package','light block')}`;
      return;
    }
    const channels=d?.channels||[];
    if(d?.badge&&$('#native-badge'))$('#native-badge').value=c.selected;
    if(!channels.includes(c.channel))c.channel=d?.badge&&channels.includes(3)?3:channels.includes(14)?14:channels[0];
    const e=(c.store.data.uv[a.file.name]||[]).find(x=>x.draw===d?.index&&x.channel===c.channel);
    ins.innerHTML=`<h3>绘制组与 UV</h3>
      <label class="field">绘制组<select id="draw">${oz('','选择分件')+a.report.draws.map(u=>oz(u.index,u.name+(!u.badge&&u.channels.includes(14)?' · 涂装候选':''))).join('')}</select></label>
      ${!channels.length?hint('该组没有可安全编辑的通道，请选其他组。'):`
      <label class="field">纹理坐标<select id="channel">${channels.map(n=>oz(n,n===14?(d?.badge?'通道 14 · 辅助':'通道 14 · 涂装候选'):'通道 '+n+(d?.badge?' · 车标图集':' · 基础图'))).join('')}</select></label>
      <canvas id="uv-chart" width="512" height="512"></canvas><p id="uv-stat"></p>
      ${btn('image','叠加参考图','images','small light block')}
      <div class="duo">${['du','dv'].map(k=>`<label class="field">${k==='du'?'水平 U':'垂直 V'}<input type="number" id="${k}" min="-1" max="1" step="0.0001220703125" value="${e?.[k]||0}"></label>`).join('')}</div>
      <p>相对原始坐标的偏移。1 为整张图宽或高。仅调整当前绘制组。</p>
      ${btn('apply-uv','应用位移','check','primary block')}
      ${btn('save-zft','另存当前 ZFT','download','light block')}
      <h3>同拓扑 UV 交换</h3>
      ${btn('template','导出分件 UV 模板','box','small light block')}${btn('apply-template','回写模板并下载 ZFT','file-up','small light block')}
      ${hint('只接收本版本、同一绘制组的模板。回写生成独立文件，不替换工程。')}`}
      <hr>${btn('geometry','导出此层几何 GLB','download','plain block')}${hint(a.report.warnings.join(' '))}`;
    $('#draw').value=d?String(d.index):'';
    $('#draw').onchange=e=>{
      const found=a.report.draws.find(r=>String(r.index)===e.target.value);
      c.select(found?a.model.parts[found.partIndex].id:null);
    };
    if(!channels.length)return;
    $('#channel').value=String(c.channel);$('#channel').onchange=e=>{c.channel=+e.target.value;inspect(c)};
    $('#du').oninput=$('#dv').oninput=()=>chart(c);chart(c);
  }
  function shift(c) {
    const du=$('#du').valueAsNumber,dv=$('#dv').valueAsNumber;
    if(![du,dv].every(x=>Number.isFinite(x)&&Math.abs(x)<=1))throw Error('请输入 -1 到 1 之间的偏移。');
    return {draw:group(c).index,channel:c.channel,du,dv};
  }
  function chart(c){
    try{
      const art=group(c)?.badge&&c.channel===3?c.active.model.badgeAtlas.color:null;
      const r=V.native.paintChart($('#uv-chart'),c.active.original,{...shift(c),background:c.background||art});
      $('#uv-stat').textContent=r.vertices+' 顶点 · '+r.outside+' 个在图外'+(r.outside?'，可能是重复采样':'');
    }catch(e){$('#uv-stat').textContent=e.message}
  }
  function act(c,action){
    const a=c.active;if(!a)return;
    const opts={draw:group(c)?.index,channel:c.channel};
    switch(action){
      case 'focus-ink':{
        const list=$('#native-axis');
        if(list?.value){list.value='';list.onchange()}
        const ids=a.model.badgeAtlas?.livery;
        if(ids?.length){c.selected=null;c.sync();c.viewer?.focusParts(ids,'editor')}
        return;
      }
      case 'focus-native-badge':{
        const list=$('#native-axis');
        if(list?.value){list.value='';list.onchange()}
        const id=$('#native-badge')?.value;
        if(id){c.select(id);c.viewer?.focusParts([id],'front')}
        return;
      }
      case 'image':return pick('.png,.jpg,.jpeg,.webp',async file=>{
        if(file.size>24*V.io.MiB)throw Error('参考图请小于 24 MiB。');
        const img=new Image(),url=URL.createObjectURL(file);
        try{img.src=url;await img.decode();c.background=img;chart(c)}finally{URL.revokeObjectURL(url)}
      });
      case 'apply-uv':return busy(async()=>{
        const edit=shift(c),name=a.file.name;
        const list=(c.store.data.uv[name]||[]).filter(e=>e.draw!==edit.draw||e.channel!==edit.channel);
        if(edit.du||edit.dv)list.push(edit);
        const data=list.length?V.native.adjustUV(a.original,list):a.original;
        const preview=V.api.get('importer','zft').read(data,a.level);
        await V.native.badgePreview(data,preview,c.store.data.id,c.files);
        V.native.hingePreview?.(data,preview);
        c.store.commit(p=>{if(list.length)p.uv[name]=list;else delete p.uv[name]});
        Object.assign(a,{data,...preview});c.viewer?.load(a.model,'native');c.viewer?.tires(a.tires);c.draw();
        toast('已回读验证。可另存 ZFT 或打包原生资源。');
      });
      case 'save-zft':return download({name:a.file.name,bytes:a.data});
      case 'geometry':return download({name:a.file.name+'-level'+a.level+'.glb',bytes:a.report.glb});
      case 'template':return download({name:a.file.name+'-draw'+opts.draw+'-uv'+opts.channel+'.glb',bytes:V.native.uvTemplate(a.data,opts)});
      case 'apply-template':return pick('.glb',async f=>{
        if(f.size>210*V.io.MiB)throw Error('模板体积过大。');
        const data=V.native.applyGLBUV(a.data,await f.arrayBuffer(),opts);
        download({name:a.file.name,bytes:data});toast('模板回读通过，仅写出所选 UV。');
      });
    }
  }
  V.api.register('screen',{api:1,id:'native',label:'原生',icon:'layers',order:3,render,inspect,act});
})();
