(() => {
 const V=globalThis.VW,{$,btn,hint,kv,toast,pick,download}=V.ui;
 const profile=V.api.get('tuning','phoenix');
 function eligible(p){return p.route==='addon'&&p.donor==='phoenix'}
 function render(c,left,ins){
   const p=c.store.data,ready=eligible(p),values=V.tuneValues(p);
   left.innerHTML=`<h2>操控参数</h2><p>Phoenix 参考范围 · 仅适用于此模板</p>
    ${profile.fields.map(f=>`<div class="slider"><div class="row"><b>${f.label}</b><input class="push" type="number" aria-label="${f.label}" id="num-${f.id}" min="${f.min}" max="${f.max}" step="any" value="${values[f.id]}"></div>
     <input type="range" aria-label="调节${f.label}" min="${f.min}" max="${f.max}" step="${f.step}" id="range-${f.id}" value="${values[f.id]}">
     <div class="row"><small>${f.min} – ${f.max}</small><button class="tiny push" data-do="reset:${f.id}">默认 ${f.base} ↶</button></div><small>${f.tip}</small></div>`).join('')}
     ${btn('reset-all','恢复模板值','rotate-ccw','plain block')}`;
   ins.innerHTML=`<h3>调校方案</h3>${kv('使用模板','Phoenix')}${kv('当前车型',p.id||'未设置')}
    ${hint('试车时仅改变一项，保持路线、初速和刹车点相同。发动机惯量不代表极速。')}
    ${btn('download:tune','保存参数方案','download','light block')}${btn('load-tune','导入参数方案','folder-open','light block')}
    <hr><h3>原生操控文件</h3>${ready?`<p>1.0.2.1 · 新增车型。读取本机文件生成独立副本，不写入游戏目录。</p>
      ${btn('new-table','从 data.rpf 创建单车表','plus','primary block')}
      ${btn('open-table','读取并编辑本车记录','folder-open','light block')}
      ${c.handling?.id===p.id?hint('已读取 '+c.handling.count+' 个独立配置。编辑后可另存副本。','good')+btn('write-table','另存修改后的表','download','light block'):''}
      ${btn('append-table','将新车追加到已有表','folder-plus','light block')}
      ${btn('new-binding','从 packs.rpf 生成绑定','link-2','light block')}
      ${hint('有其他新车时，请选追加，保留兼容记录。车型已在表中时，先读取再编辑。表、绑定和定义需配套，勿用单车表覆盖多车表。','warn')}`:
      hint('当前仅保存方案。若要生成独立操控文件，请用添加路线并明确选择 phoenix 参考车。不自动修改其他底车。','warn')+btn('screen:vehicle','查看车型设置','car','light block')}`;
   for(const f of profile.fields){
     const n=$('#num-'+f.id),r=$('#range-'+f.id);
     r.oninput=()=>n.value=r.value;
     r.onchange=n.onchange=()=>{
       const x=n.valueAsNumber;
       if(!Number.isFinite(x)||x<f.min||x>f.max){n.value=values[f.id];toast('超出模板范围 '+f.min+' – '+f.max,true);return}
       r.value=x;c.store.commit(d=>d.tuning[f.id]=x);
     };
   }
 }
 function act(c,action){
   const p=c.store.data;
   if(action==='reset-all')return c.change(d=>d.tuning={});
   if(action.startsWith('reset:'))return c.change(d=>delete d.tuning[action.split(':')[1]]);
   if(action==='load-tune')return pick('.json',async f=>{
     if(f.size>16000)throw Error('请选择本工具导出的参数 JSON。');
     const data=JSON.parse(await f.text());
     if(data.schema!==1||data.profile!=='phoenix'||!data.values||Object.keys(data.values).length!==5)throw Error('不匹配的调校方案。');
     c.change(d=>d.tuning=data.values);
   });
   V.validTarget(p);if(!eligible(p))throw Error('仅支持 Phoenix 独立新增车型。');
   const id=p.id,values=V.tuneValues(p);
   const storeTable=async bytes=>{
     const r=await V.handling.read(bytes,id);
     for(const [key,x] of Object.entries(values))if(Math.abs(r.values[key]-x)>Math.max(.000001,Math.abs(x)*1e-6))throw Error('参数回读不一致，已停止。');
     download({name:'vehiclehandling.zmt',bytes});toast('操控表已通过五项回读。仍需配套绑定和启动注册。');
   };
   if(action==='new-table')return V.desktop.file('data',async f=>storeTable(await V.handling.create(f,id,values)));
   if(action==='new-binding')return V.desktop.file('packs',async f=>download({name:id+'_handlinginfo.zmt',bytes:await V.handling.createBinding(f,id)}));
   if(action==='append-table')return pick('.zmt',async f=>{
     if(f.size>32*V.io.MiB)throw Error('文件超出已支持的操控目录大小。');
     const data=await V.handling.append(await f.arrayBuffer(),id,values);
     await storeTable(data);
     const r=await V.handling.read(data,id);
     c.handling={data,id,count:r.profileCount};c.draw();
     toast('已追加 '+id+'，副本共含 '+r.profileCount+' 台新增车。请另行配套绑定。');
   });
   if(action==='open-table')return pick('.zmt',async f=>{
     if(f.size>32*V.io.MiB)throw Error('文件超出已支持的操控目录大小。');
     const data=await f.arrayBuffer(),r=await V.handling.read(data,id);
     const next={};
     for(const field of profile.fields)next[field.id]=r.values[field.id];
     c.handling={data,id,count:r.profileCount};c.change(d=>d.tuning=next);
     toast('已载入操控表副本。工程保存五项参数，原表不随工程分发。');
   });
   if(action==='write-table'&&c.handling?.id===id)return V.ui.busy(async()=>storeTable(await V.handling.write(c.handling.data,id,values)));
 }
 V.api.register('screen',{api:1,id:'handling',label:'操控',icon:'sliders-horizontal',order:4,render,act});
})();
