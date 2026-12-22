(() => {
 const V=globalThis.VW,{$,btn,esc,hint,oz,kv,pick,busy,download,toast}=V.ui;
 function render(c,left,right){
   const p=c.store.data,add=p.route==='addon',adapter=V.api.all('compiler').find(x=>x.accepts(p)),ready=!!adapter;
   c.inputs||={};
   V.desktop?.attachResources?.(c);
   const manual=!add&&c.inputs.donors?.id===p.id,ability=V.targetStatus(p.id);
   const target=V.vehicles.get(p.id);
   const names=add?['levels','packs',...(p.build.independentHandling?['data']:[])]:manual||!ability.available?[]:['levels'];
   const identity=(()=>{try{V.validTarget(p);return ''}catch(e){return e.message}})();
   const ok=ready&&c.model&&!identity&&(add||manual||ability.available)&&names.every(n=>c.inputs[n]);
   left.innerHTML=`<h2>原生编译</h2>
     <p>GLB → 三档游戏模型</p>
     ${!c.model?btn('import','先载入 GLB','upload','primary block'):kv('源文件',p.sourceName)}
     ${add?(ready?hint('参考车 '+esc(p.donor)+' · 独立新增 '+esc(p.id),'good'):hint('请选择已验证的新增参考车。','warn')+btn('adopt','选择参考车','arrow-left-right','light block')):
       (p.id?kv('替换目标',target?.name||p.id):'')+btn('gallery',p.id?'改选其他原车':'分类选择原车','car','light block')+
       (p.id?(manual?hint('使用自备三档底车，编译时核对原车身份与骨架。','good'):hint(ability.message,ability.available?'good':'warn')):'')}
     ${identity?hint(identity,'warn')+btn('screen:vehicle','填写车型信息','car','light block'):''}
     <label class="field">源模型车头方向<select id="front">${['+Z','-Z','+X','-X'].map(n=>oz(n,n+(n==='+Z'?'　默认':''))).join('')}</select></label>
     <label class="checkline"><input type="checkbox" id="includeWheels" ${p.build.includeWheels?'checked':''}>保留源轮组，可能重叠</label>
     <label class="checkline"><input type="checkbox" id="liveryProjection" ${p.build.liveryProjection?'checked':''}>跨部件涂装</label>
     ${p.build.liveryProjection?hint(V.compiler.coating.custom(p.build.livery)?'制作时写入当前图案与贴图。回到「引导制作 → 车漆」可在车上调整。':'按车身曲面生成连续坐标。可在「引导制作 → 车漆」添加自定义图案。'):''}
     ${add?`<label class="checkline"><input type="checkbox" id="independentHandling" ${p.build.independentHandling?'checked':''}>生成独立操控表及绑定</label>`:''}
     <h3>本机游戏数据 · 1.0.2.1</h3>
     <p>${V.desktop?.available?'已确认的游戏目录会自动提供下方资源。':!add&&ability.available&&!manual?'选择游戏目录的 levels.rpf，自动读取 '+esc(p.id)+' 三档模板。':''}仅按需读取，不写回游戏。</p>
     ${V.desktop?.available?btn('settings','检查游戏位置','folder-open','plain block'):''}
     ${!add&&ready?(manual?btn('stock-input','取消自备模板','x','light block'):btn('donor-input','自备三档底车 ZFT','layers','plain block')):''}
     ${!add&&p.id&&!ability.available&&!manual?btn('screen:native','使用已完成的原生模型','layers','light block'):''}
     ${names.map(n=>btn('input:'+n,(c.inputs[n]?'已选　':'选择　')+n+'.rpf',c.inputs[n]?'circle-check':'folder-open','light block')).join('')}
     ${btn('compile','编译并回读三档模型','boxes','primary block',ok?'':'disabled')}
     ${p.built?btn('screen:native','检查已生成的模型','scan-line','light block'):''}`;
   right.innerHTML=`<h3>输出范围</h3><p>按所选底车生成三档模型。${p.build.badgeArtwork?'已开启车标写入。制作后检查彩色图、法线和三档依赖。':'已关闭车标图案写入。可在「车标」或「外观」中开启。'}请在十步引导中设置内饰、灯点和外壳形变，点「成品预览」核对写入结果。</p>
     ${hint('模板决定基础的碰撞、驾驶位和原生关联。轮距、车窗、开门及损伤需实测。','warn')}
     ${add?hint('新增资源仍需本机启动资源和注册支持。生成文件不等同于游戏已识别新车。'):''}
     ${p.built?`<h3>上次编译</h3>${hint(p.built.key===V.buildKey(p)?'当前源模型与编译记录一致。':'源模型或配置已改变，需要重新编译。',p.built.key===V.buildKey(p)?'good':'warn')}
       ${p.built.rows.map(row=>kv(row.name+' / '+(row.layer+1),Number(row.triangles).toLocaleString()+' 面')).join('')}
       ${p.built.warnings.map(w=>hint(w,'warn')).join('')}`:''}
     ${c.table&&c.table.key===V.buildKey(p)&&c.table.tune===JSON.stringify(V.tuneValues(p))?btn('catalog','单独下载操控表','download','light block')+hint('操控表仅供本机使用，未包含在发布包和工程存档。勿直接覆盖已有多车表。'):''}`;
   for(const key of ['front','includeWheels','liveryProjection','independentHandling']){
     const input=$('#'+key);
     if(input){if(key==='front')input.value=p.build.front;input.onchange=()=>c.change(d=>d.build[key]=key==='front'?input.value:input.checked)}
   }
 }
 function act(c,action){
   const [op,k]=action.split(':'),p=c.store.data;
   if(op==='adopt'){
     return V.ui.gallery(c);
   }
   if(op==='stock-input'){delete c.inputs.donors;c.draw();return}
   if(op==='donor-input')return pick('.zft',async files=>{
     const donor=await V.compiler.inspectDonor(files,p.id);
     c.inputs.donors={id:p.id,files:donor.files};c.draw();
     toast('底车已通过预检，'+donor.rig.count+' 根骨骼。');
   },true);
   if(op==='input')return pick('.rpf',f=>{
     if(f.name.toLowerCase()!==k+'.rpf')throw Error('此处应选择 '+k+'.rpf。');
     c.inputs[k]=f;c.draw();
   });
   if(op==='catalog'&&c.table)return download({name:'vehiclehandling.zmt',bytes:c.table.data});
   if(op==='compile')return busy(async()=>{
     const adapter=V.api.all('compiler').find(x=>x.accepts(p));
     const result=await adapter.build({project:p,model:c.model,inputs:c.inputs,progress:s=>$('#busy span').textContent=s});
     const installed=await c.installCandidate(result);
     if(installed&&result.catalog){
       c.table={data:result.catalog,key:result.key,tune:JSON.stringify(V.tuneValues(p))};
       toast('已生成模型与绑定。请返回「编译」单独下载本机操控表。');
     }
   },'准备构建…');
 }
 V.api.register('screen',{api:1,id:'compile',label:'编译',icon:'combine',order:4.5,render,act});
})();
