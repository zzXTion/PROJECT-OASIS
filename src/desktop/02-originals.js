// The original profile is a read-only source. Changes target only the independent garage.
(() => {
 'use strict';
 const V=globalThis.VW,D=V.desktop,{esc}=V.ui;
 if(!D.available)return;
 const {btn,tag,actions,call}=D;
 let current;
 function statusTone(item){
   // A partial mount or a menu entry alone cannot confirm the vehicle.
   if(['已加载','本次已加载','本次已挂载 Divo 三档模型','本次游戏已确认 Roma 为可用车型'].includes(item.status)){
     // Older profiles report model registration without any texture evidence.
     if(item.key==='roma'&&item.texture?.tone!=='green')return item.texture?'amber':'';
     return 'green';
   }
   return item.active||item.status==='请检查'?'amber':'';
 }
 function textureLine(texture){
   if(!texture)return '';
   const tone=['green','amber','red'].includes(texture.tone)?texture.tone:'';
   const message=texture.message||(texture.status==='启动时将准备贴图目录'?'下次从车库打开启动器时，工坊会自动准备贴图目录。':'');
   return `<div class="dw-texture">
     <div><strong>车辆贴图</strong> ${tag(texture.status||'待确认',tone)}</div>
     ${message?`<p>${esc(message)}</p>`:''}
   </div>`;
 }
 function bootLine(item){
   if(item.key!=='roma'||!item.finishVersion||item.status==='请检查')return '';
   const {active,boot,finishNeedsUpdate}=item;
   const label=finishNeedsUpdate?'待更新':boot?'已加载':'已安装';
   const readings={closed:'闭合',raised:'已抬起',full:'完全打开',broken:'后盖损坏',unknown:'读数不一致'};
   const sample=id=>Object.hasOwn(readings,id)?readings[id]:'未记录';
   const note=finishNeedsUpdate?
     (active?'下次从工坊打开启动器时，会备份旧脚本并启用原生交互。':'下次启用 Roma 时会自动更新后备箱脚本。'):
     (!active?'启用后由游戏处理后备箱和物品交互。':
      !boot?'由游戏处理开关和取物。尚未读取到新版脚本的启动记录。':
      boot.stopped?'开合记录已暂停，游戏仍自行处理交互。':
      boot.roma||boot.stock?'最近一次试车采样　Roma · '+sample(boot.roma)+'　Carbonizzare · '+sample(boot.stock):
      '已启用原生交互。坐稳后下车，走到车尾开关后盖，可在这里查看记录。');
   return `<div class="dw-texture dw-boot"><div><strong>后备箱交互</strong> ${tag(esc(item.finishVersion)+' · '+label,finishNeedsUpdate||boot?.stopped?'amber':'')}</div><p>${esc(note)}</p></div>`;
 }
 function allowed(items,key,mode){
   if(key==='both')return mode==='enable'&&['divo','roma'].every(k=>allowed(items,k,mode));
   const item=items.find(i=>i.key===key);
   return !!item&&(item.active?mode==='disable'&&item.canDisable:mode==='enable'&&item.canEnable);
 }
 function status(state){
   if(!state)return '';
   const rows=(state.items||[]).map(item=>`<div class="dw-row"><div>
     <strong>${esc(item.name)}</strong> ${tag(item.status||(item.active?'已启用，待测试':'未启用'),statusTone(item))}
     ${item.message?`<p>${esc(item.message)}</p>`:''}
     ${textureLine(item.texture)}${bootLine(item)}
   </div></div>`).join('');
   return `<section class="dw-originals" aria-label="原配置车辆">
     <div class="dw-between"><div><h2>原配置车辆</h2>
       <p>来自 ${esc(state.source)}　·　显示最近一次试车日志。退出游戏后保留上次结果。</p></div></div>
     ${state.warning?`<p class="dw-warn">${esc(state.warning)}</p>`:''}${rows}
   </section>`;
 }
 function cards({items,blocked,source}){
   const both=!blocked&&allowed(items,'both','enable');
   return items.map((item,i)=>{
     const {key,name,status,active,message}=item,mode=active?'disable':'enable';
     const label=active?'停用':status?.includes('停用')?'重新启用':'启用';
     const [title,kind]=name.split(' · ');
     const check=status==='请检查';
     return `<article class="dw-card dw-entry dw-original-entry" data-original-id="${esc(key)}">
       <div class="dw-image"><div class="dw-portrait">${V.ui.icon('car',42)}</div>
         ${tag(check?status:active?'已启用':'已停用',check?'amber':active?'green':'')}</div>
       <h2 translate="no">${esc(title)}</h2>
       <p>原配置${kind?' · '+esc(kind):''}</p>
       <p${check?' class="dw-warn"':''}>${esc(message||status||'')}</p>
       <div class="dw-controls">${btn(mode+'Original:'+key,label,'','dw-car-toggle',blocked||!allowed(items,key,mode))}</div>
       <details><summary>管理车辆</summary>
         <p>来自 <span translate="no">${esc(source||'')}</span></p>
         ${status?tag(status,statusTone(item)):''}
         ${textureLine(item.texture)}${bootLine(item)}
         ${i===0&&both?btn('enableOriginal:both','恢复两辆','undo-2','soft'):''}
       </details>
     </article>`;
   }).join('');
 }
 async function forGarage(cfg,running){
   current=null;
   if(!cfg.saved||!cfg.isolated||!cfg.id)return '';
   const id=cfg.id;
   try{
     const state=await call('profile.originals',{id});
     if(!state)return '';
     const busy=!!(running||cfg.launcherOpen);
     current={...state,id,items:state.items||[],busy,blocked:!!(state.blocked||state.recover||busy)};
     return {...current,cards:cards(current)};
   }catch(e){
     return {items:[],warning:'无法读取原配置车辆。 '+e.message};
   }
 }
 async function change(key,mode){
   const state=current;
   if(D.page!=='garage'||!state||state.blocked||!allowed(state.items,key,mode))throw Error('请刷新车库，检查当前车辆状态。');
   const enable=mode==='enable';
   const vehicles=state.items.filter(item=>item.key===key||key==='both');
   const lines=[`在独立车库中${enable?'启用':'停用'}${vehicles.map(i=>i.name).join(' 和 ')}？`, ''];
   if(vehicles.some(i=>i.key==='divo'))lines.push('Divo 只涉及三档模型文件。');
   if(vehicles.some(i=>i.key==='roma')){
     lines.push('Roma 包含本机 75 号原配置中已校验的插件和脚本。'+(enable?'它们将安装到独立车库并随游戏加载，请仅在信任来源时继续。':'停用只影响独立车库中的副本。'));
     if(enable)lines.push('后备箱使用工坊内置的 RomaFinish 75.1，由游戏处理开合和取物。');
   }
   lines.push('','工坊安装的其他车辆会保留，不会更改存档或原始配置。');
   if(!confirm(lines.join('\n')))return;
   const result=await call('profile.changeOriginals',{id:state.id,key,mode});
   await D.garage(result.message);
 }
 actions.enableOriginal=key=>change(key,'enable');
 actions.disableOriginal=key=>change(key,'disable');
 actions.recoverOriginal=async()=>{
   const state=current;
   if(D.page!=='garage'||!state?.recover||state.busy)throw Error('请刷新车库，检查当前车辆状态。');
   if(!confirm('恢复上次中断前的原配置车辆状态？'))return;
   const result=await call('profile.changeOriginals',{id:state.id,mode:'recover',key:'both'});
   await D.garage(result.message);
 };
 D.originals={forGarage,status};
})();
