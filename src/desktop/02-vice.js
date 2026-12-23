// ViceMenu belongs to the local VODKA profile. No plugin comes from a vehicle package.
(() => {
 'use strict';
 const V=globalThis.VW,D=V.desktop,{esc,$,toast}=V.ui;
 if(!D.available)return;
 const {btn,tag,call,actions}=D;
 const names={legacy:'可升级',missing:'缺少组件',disabled:'已停用',conflict:'有冲突',installed:'已安装，待游戏验证',loaded:'本次已加载'};
 D.vicePanel=(state,id='')=>{
   if(!state)return '';
   const {status,message,canRestore}=state;
   const style=status==='loaded'?'green':status==='installed'?'':'amber';
   const canCopy=id&&canRestore&&status==='missing';
   return `<div class="dw-vice dw-between"><div>
     <strong>ViceMenu 刷车菜单</strong> ${tag(names[status]||'未确认',style)}
     <p>${esc(message||'请在游戏启动后查看运行日志。')}</p>
   </div>${id&&state.canInstall?btn('setupMenu:'+id,status==='legacy'?'升级 F4 菜单':'安装 F4 菜单','package','soft'):canCopy?btn('restoreVice:'+id,'恢复 ViceMenu','folder-plus','soft'):
     id&&status!=='loaded'?btn('refreshVice','重新检测','scan-line','soft'):''}</div>`;
 };
 actions.setupMenu=async id=>{
   if(!confirm('将内置的中英文 F4 菜单与 ViceHook 安装到当前独立试车配置？已有的旧版工坊菜单将备份，个人设置保持不变。'))return;
   const result=await call('profile.setupInstall',{id});
   await D.setup?.refresh();
   if(D.page==='garage')return D.garage(result.message);
   await D.settings('current');toast(result.message);
 };
 actions.refreshVice=async()=>{
   if(D.page==='garage')return D.garage();
   const cfg=await call('profile.current');
   const panel=$('#desk .dw-vice');
   if(panel&&cfg.id===D.selected?.id&&cfg.vice&&D.launcherPaired(cfg))panel.outerHTML=D.vicePanel(cfg.vice,cfg.id);
   else await D.settings('current');
 };
 actions.restoreVice=async id=>{
   if(!confirm('从原配置复制已核验的 ViceHook.dll 和 ViceMenu.asi 到当前独立试车环境？\n\n这是会随游戏加载的本机插件。仅在信任原配置时继续。不会复制原车模组和脚本，也不会启动游戏。'))return;
   const result=await call('profile.restoreVice',{id});
   if(D.page==='garage')return D.garage(result.message);
   await actions.refreshVice();
   toast(result.message);
 };
})();
