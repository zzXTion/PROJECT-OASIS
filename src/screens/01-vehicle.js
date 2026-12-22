(() => {
  const V=globalThis.VW,{$,esc,icon,btn,oz,hint}=V.ui;
  const kv=(label,value)=>`<div class="kv"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
  function identity(p){
    const r=V.api.get('route',p.route),id=p.id;
    if(!id&&p.route==='replace')return '<h3>替换原车</h3>'+hint('点「按分类选择替换目标」选择原车。可随时更换，导出前会再次核对身份。');
    let note='';
    try{V.validTarget(p);if(p.route==='replace'&&!V.stock.has(id))note='原车目录无此名称，请核对目标槽位。'}
    catch(e){note=e.message}
    return `<h3>${esc(r.label)}</h3>${kv('内部名',id||'未设置')}${V.vise.validId(id)?kv('车型标识',V.vise.hashId(id)):''}
      ${note?hint(note,'warn'):hint(p.route==='addon'?'未与本机 327 个原车名冲突。仍需检查其他模组。':'找到对应的原车身份。','good')}
      ${hint(r.note)}`;
  }
  V.ui.kv=kv;V.ui.identity=identity;
  V.api.register('screen',{api:1,id:'vehicle',label:'车型',icon:'car',order:1,
    render(c,panel,ins){
      const p=c.store.data,r=V.api.get('route',p.route),add=p.route==='addon',model=c.model;
      panel.innerHTML=`<h2>车型设置</h2>
        ${btn('folder',model?'从文件夹更换模型':'一键识别车辆文件夹','folder-open',model?'light block':'primary block')}
        <button style="margin-top:10px" class="drop" data-do="import">${icon('upload',22)}${esc(p.sourceName||'导入源模型')}<span class="tiny">${model?'点击更换模型':'支持内嵌资源的静态 GLB 2.0'}</span></button>
        <label class="field">显示名称<input id="name" maxlength="120" value="${esc(p.name)}"></label>
        ${btn('gallery',add?'分类选择参考车':'按分类选择替换目标','car','primary block')}
        <label class="field">${r.target}<input id="id" maxlength="48" autocomplete="off" spellcheck="false" placeholder="例如 ${r.hint}" ${add?'':'list="stock"'} value="${esc(p.id)}"></label>
        ${add?`<label class="field">参考车内部名<input id="donor" list="stock" maxlength="48" placeholder="例如 carbonizzare" value="${esc(p.donor)}"></label>`:''}
        <datalist id="stock">${V.stock.ids.map(n=>oz(n,n)).join('')}</datalist>
        <p>按车名、品牌或原型查找，也可直接填写内部名。</p>
        ${V.desktop?.available&&model?btn('make','制作并检查安装','package','primary block'):''}
        ${btn('screen:parts','编辑分件','boxes','light block',model?'':'disabled')}
        ${btn('screen:compile','进入编译','combine','light block',model?'':'disabled')}
        ${btn('native','已有原生资源','layers','light block')}
        ${!model?btn('demo','载入练习车','box','plain block'):''}`;
      function inspect(){
        const state=c.store.data,info=V.discovery.describe(state.sourceName),s=info.preset;
        const detected=model&&s?.slot&&state.route==='replace'?`<h3>已识别 · ${esc(s.title)}</h3>
          ${kv('原型对应',s.stock)}
          ${!state.id?btn('suggest','选用 '+s.stock,'circle-check','light block')+hint('根据文件名推荐。你也可以选择任意其他原车。'):hint('当前目标由你选择，原型仅供参考。')}
          <hr>`:'';
        const target=V.vehicles.get(state.id),availability=V.targetStatus(state.id);
        ins.innerHTML=detected+(!add&&target?kv('替换目标',target.name)+kv('分类',target.category)+hint(availability.message,availability.available?'good':'warn'):'')+identity(c.store.data)+`<hr><h3>模型信息</h3>`+(model?kv('分件',model.parts.length)+kv('三角面',model.triangles.toLocaleString())+
          kv('材质',model.materialCount)+kv('纹理',model.textureCount)+kv('宽 × 高 × 长',[0,1,2].map(i=>(model.bounds[i+3]-model.bounds[i]).toFixed(2)).join(' × '))+
          hint('尺寸使用源模型坐标单位，按 X、Y、Z 计算。'):hint('可先创建工程，再导入源模型或原生文件。'))+
          '<hr><h3>制作路径</h3><p>替换路线读取所选原车的骨架与轮位。新增编译会读取所选参考车并单独注册车型。已有成品 ZFT 时，可从「原生」预检打包。</p>';
      }
      for(const key of ['name','id','donor']){
        const elem=$('#'+key);if(!elem)continue;
        elem.onchange=()=>{
          const s=key==='name'?elem.value.trim():elem.value.trim().toLowerCase();
          elem.value=s;
          if(key==='id')c.handling=null;
          c.store.commit(x=>x[key]=s);inspect();
        };
      }
      inspect();
    }
  });
})();
