// Visual authoring checks stay separate from the native light and paint tables.
(() => {
  const V=globalThis.VW,{$,btn,oz,esc,kv,hint,pick,download,toast}=V.ui;
  const role=(c,a)=>V.members.role(a,c.store.data.edits[a.id]);
  const matching=(c,a)=>{
    const k=role(c,a);
    return c.surface==='涂装'?V.model.paintRoles.includes(k):k===c.surface;
  };
  function render(c,left,right){
    c.surface||='车标';
    if(!c.model){
      left.innerHTML='<h2>外观检查</h2>'+hint('载入模型，对照车标、灯组和漆面分区。')+btn('import','导入 GLB','upload','primary block');
      right.innerHTML=hint('已有 ZFT 的涂装坐标可在「原生」页查看。');return;
    }
    const parts=c.model.parts.filter(a=>matching(c,a));
    const active=c.model.parts.find(a=>a.id===c.selected);
    const lens=c.surface==='车灯',paint=c.surface==='涂装',desktop=V.desktop?.available;
    left.innerHTML=`<h2>外观检查</h2><div class="row">${['车标','车灯','涂装'].map(k=>btn('mode:'+k,k,'','small light','aria-pressed="'+(k===c.surface)+'"')).join('')}</div>
      ${hint(paint?'检查源模型漆面，勾选需要参与涂装的部件。':lens?'点击灯具核对分件和贴图，实际光束和控制在游戏中检查。':'选中标识或点击模型上的任意部件。可下载原图，或只给所选分件替换底色图。')}
      ${paint&&!desktop?`<label class="field">条纹横移<input id="stripe" type="range" min="-35" max="35" value="${c.stripe||0}"></label>`:''}
      ${desktop&&(paint||lens)?(paint?hint('此页尚未读取对应车型的完整原厂漆色和可选图案。可在原生模型中检查已有涂装坐标。','warn')+btn('screen:native','查看原生模型与坐标','layers','light block'):btn('screen:trials','记录实车灯光效果','clipboard-check','light block')):btn('preview-fx',c.previewFx?'关闭预览':paint?'显示校准条纹':lens?'点亮当前分件':'高亮所有车标','scan-eye','light block')}
      <h3>${c.surface}候选 · ${parts.length}</h3>
      ${parts.map(a=>`<button class="part ${c.selected===a.id?'on':''}" data-do="look:${a.id}"><i class="swatch" style="background:${esc(a.color)}"></i><span><strong>${esc(a.name)}</strong><small>${esc(a.material)}</small></span></button>`).join('')||hint('未识别到对应部件。在「分件」中指定用途。')}`;
    const badge=active&&role(c,active)==='车标';
    const blob=active?V.model.image(c.model,active.imageIndex):null;
    right.innerHTML=active?`<h3>${esc(active.name)}</h3>${kv('用途',role(c,active))+kv('材质',active.material)}
      ${paint&&V.model.paintRoles.includes(role(c,active))?`<label class="checkline"><input type="checkbox" id="paintable" ${V.model.isPaintable(active,c.store.data.edits[active.id])?'checked':''}>参与车身喷漆与投影</label>`:''}
      ${badge?V.badgeView.card(active):blob?'<img id="base-map" alt="当前分件底色贴图" style="width:100%;max-height:180px;object-fit:contain;background:#edf1f5;border-radius:8px">':hint('该分件没有可读取的底色图。')}
      ${blob?btn('get-map','下载源底色图','download','light block'):''}
      ${btn('set-map','替换本分件贴图','images','primary block',active.uv?'':'disabled')}
      ${btn('edit-selected','编辑部件用途','pencil','light block')}${btn('view:focus','聚焦分件','focus','plain block')}
      ${hint('贴图更换会写入工程的 GLB 副本，保留同材质的其他分件。请确认原 UV 区域。')}
      `:'<h3>选择一个部件</h3><p>从左侧或车身直接选择。可切换线框检查遮挡。</p>';
    right.innerHTML+='<hr>'+(badge||c.surface==='车标'?V.badgeView.controls(c.store.data):hint('辅助高亮、试灯和校准条纹只在此页显示。车标以外的替换图片仅随源模型保存。','warn'));
    if(badge)V.badgeView.populate($('.vw-badge-preview'),c.model,active,c.store.data.edits[active.id],c.store.data.build.badgeArtwork===true);
    if($('#g-badge-write'))$('#g-badge-write').onchange=el=>c.change(p=>{
      p.build.badgeArtwork=el.target.checked;if(p.guide)V.guideData.invalidate(p,'badge');
    });
    if(blob&&!badge){
      const image=$('#base-map'),url=URL.createObjectURL(blob);image.onload=image.onerror=()=>URL.revokeObjectURL(url);image.src=url;
    }
    if($('#paintable'))$('#paintable').onchange=e=>c.change(p=>{(p.edits[active.id]||={}).paintable=e.target.checked});
    if($('#stripe'))$('#stripe').oninput=e=>{c.stripe=+e.target.value;c.sync()};
  }
  function act(c,action){
    const [op,key]=action.split(':'),a=c.model?.parts.find(x=>x.id===c.selected);
    if(op==='mode'){c.surface=key;c.previewFx=false;c.selected=null;c.draw();return}
    if(op==='preview-fx'){
      if(c.surface==='车灯'&&!a&&!c.previewFx){toast('请先点选要模拟发光的灯面。');return}
      c.previewFx=!c.previewFx;c.draw();return;
    }
    if(op==='look')return c.select(key);
    if(op==='edit-selected'){c.tabTo('parts');c.select(a.id);return}
    if(op==='get-map'){
      const b=V.model.image(c.model,a.imageIndex);download({name:'base-'+a.id+'.'+b.type.split('/')[1],bytes:b});
    }
    if(op==='set-map')return pick('.png,.jpeg,.jpg',async f=>{
      if(f.size>16*V.io.MiB||f.size+c.source.byteLength>200*V.io.MiB)throw Error('图片上限 16 MiB，更新后模型上限 200 MiB。');
      const bmp=await createImageBitmap(f);bmp.close();
      const data=V.model.setTexture(c.model,a.id,new Uint8Array(await f.arrayBuffer()),f.type,{artwork:role(c,a)==='车标'});
      await c.replaceSource(data);
    });
  }
  V.api.register('screen',{api:1,id:'surface',label:'外观',icon:'sun',order:2.5,render,act});
})();
