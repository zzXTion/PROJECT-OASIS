(() => {
 const V=globalThis.VW,{$,esc,btn,oz,kv,hint,toast}=V.ui;
 const current=c=>c.model?.parts.find(p=>p.id===c.selected);
 function list(c){
   if(!c.model)return;
   const p=c.store.data,entries=c.model.parts.filter(part=>{
     const role=V.members.role(part,p.edits[part.id]);
     return (!c.filter||c.filter===role)&&[part.name,part.material,role].join(' ').toLowerCase().includes(c.search.toLowerCase());
   });
   $('#count').textContent=entries.length+' / '+c.model.parts.length+' 个分件';
   $('#parts-list').innerHTML=entries.map(a=>{
     const e=p.edits[a.id]||{};
     return `<button data-do="part:${a.id}" class="part ${c.selected===a.id?'on':''}" title="${esc(a.name)}"><i class="swatch" style="background:${esc(e.color||a.color)}"></i><span><strong>${esc(a.name)}</strong><small>${esc(V.members.role(a,e))} · ${a.triangles.toLocaleString()} 面 ${e.hidden?'· 已隐藏':p.edits[a.id]?'· 已编辑':''}</small></span></button>`;
   }).join('')||hint('没有符合条件的分件。');
 }
 function inspect(c){
   const panel=$('#inspector'),a=current(c),p=c.store.data;
   if(!a){panel.innerHTML=`<h3>选择部件</h3><p>点击车辆表面或左侧列表中的分件，可修改用途、颜色和位置。</p>${hint('橙色高亮只用于选中提示。点击空白区域可看实际颜色。')}${kv('已修改',Object.keys(p.edits).length+' 个分件')}${btn('download:source','导出 GLB','download','light block',c.model?'':'disabled')}`;return}
   const edit=p.edits[a.id]||{};
   panel.innerHTML=`<h3>${esc(a.name)}</h3>${kv('原材质',a.material||'无')}${kv('三角面',a.triangles.toLocaleString())}
     <label class="field">部件用途<select id="role">${V.model.roles.map(s=>oz(s,s)).join('')}</select></label>
     <p>${esc(a.reason||'可手动修正归属')}</p>
     <label class="field">材质基色<input id="color" type="color" value="${esc(edit.color||a.color)}"></label>
     <p>基色会与贴图相乘，仅用于 GLB。取消选中可查看实际颜色。</p>
     ${V.model.paintRoles.includes(V.members.role(a,edit))?`<label class="checkline"><input id="paintable" type="checkbox" ${V.model.isPaintable(a,edit)?'checked':''}>参与车身喷漆与投影</label>`:''}
     <h3>位移 <span class="tiny">源模型单位</span></h3><div class="numrow">${['X','Y','Z'].map((k,i)=>`<label class="field">${k}<input class="offset" type="number" min="-20" max="20" step=".01" value="${edit.offset?.[i]||0}"></label>`).join('')}</div>
     ${btn('hide',edit.hidden?'显示分件':'隐藏分件',edit.hidden?'eye':'eye-off','light block')}
     ${btn('reset-part','恢复该分件','rotate-ccw','plain block',p.edits[a.id]?'':'disabled')}
     ${edit.hidden?hint('导出 GLB 时将省略此分件。工程保留原件。','warn'):''}
     <hr>${btn('download:source','导出 GLB','download','primary block')}`;
   const set=(k,v)=>{
     c.store.commit(next=>{const e=next.edits[a.id]??={};if(k==='role')for(const key of ['member','detachedFrom','noPlate','tilt','paintable','attach','windowMode','glassBinding'])delete e[key];e[k]=v});list(c);inspect(c);
   };
   if($('#paintable'))$('#paintable').onchange=e=>set('paintable',e.target.checked);
   $('#role').value=V.members.role(a,edit);
   $('#role').onchange=e=>set('role',e.target.value);
   $('#color').onchange=e=>set('color',e.target.value);
   for(const input of document.querySelectorAll('.offset'))input.onchange=()=>{
     const xyz=Array.from(document.querySelectorAll('.offset'),n=>n.valueAsNumber);
     if(xyz.some(n=>!Number.isFinite(n)||Math.abs(n)>20)){toast('位移应介于 -20 和 20 之间。',true);inspect(c);return}
     set('offset',xyz);
   };
 }
 V.api.register('screen',{api:1,id:'parts',label:'分件',icon:'boxes',order:2,list,inspect,
   render(c,left){
     left.innerHTML=`<h2>模型分件</h2>`+(c.model?`<div class="search"><input id="query" placeholder="搜索部件、材质" value="${esc(c.search)}" aria-label="搜索部件"><select id="filter" aria-label="分类">${oz('','全部')+V.model.roles.map(s=>oz(s,s)).join('')}</select></div><div class="row"><span class="tiny" id="count"></span>${btn('import','换模型','upload','small plain push')}</div><div id="parts-list"></div>`:btn('import','导入 GLB','upload','light block')+btn('demo','载入练习车','box','plain block'));
     if(c.model){
       $('#filter').value=c.filter;
       $('#query').oninput=e=>{c.search=e.target.value;list(c)};
       $('#filter').onchange=e=>{c.filter=e.target.value;list(c)};
     }
     list(c);inspect(c);
   },
   act(c,action){
     const a=current(c);
     if(action.startsWith('part:'))return c.select(action.split(':')[1]);
     if(!a)return;
     if(action==='hide')c.store.commit(p=>{const e=p.edits[a.id]||={};e.hidden=!e.hidden});
     if(action==='reset-part')c.store.commit(p=>{delete p.edits[a.id]});
     list(c);inspect(c);
   }
 });
})();
