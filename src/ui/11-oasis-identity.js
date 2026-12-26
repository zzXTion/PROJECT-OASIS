// The garage display label is independent of the build ID. Keep the original
// form fields as the single source of truth for save, restore and undo.
(()=>{
 'use strict';
 const V=globalThis.VW;
 const t=(cn,en)=>V.i18n.locale==='en'?en:cn;
 V.ui.vehicleIdentity=({el,host,installable,freshImport,defaultId,locked},{base,commands,rail,main,title,config,field,action,add,go})=>{
   const id=el('id'),name=installable?el('name'):null;
   let starting=!!(installable&&freshImport),custom=id.value!==defaultId,lastId=id.value;
   const box=add(base,'details','os-ident'),summary=add(box,'summary');
   summary.id='nv-identity';
   const body=add(box,'div','os-ident-body');
   add(body,'div','os-kicker',t('车型 ID','Vehicle ID'));
   const row=add(body,'div','os-options');
   const standard=action(row,t('沿用默认 ID','Use default ID'),()=>{
     custom=false;
     if(id.value!==defaultId){id.value=defaultId;id.dispatchEvent(new Event('input',{bubbles:true}))}
     sync();
   });
   const manual=action(row,t('自定义 ID','Custom ID'),()=>{custom=true;sync();id.focus();id.select()});
   const current=add(body,'div','os-current-id'),idLine=field('id');
   body.append(idLine);
   idLine.firstChild.textContent=t('输入车型 ID','Enter vehicle ID');
   const format=add(body,'small','',t('最多 48 个字符，只用小写英文字母、数字和下划线。','Up to 48 lowercase letters, digits or underscores.'));
   id.setAttribute('aria-describedby','nv-id-help');format.id='nv-id-help';
   if(name){
     const nameLine=field('name');
     nameLine.firstChild.textContent=t('F4 菜单名称（可选）','F4 menu name (optional)');
     body.append(nameLine);
     const note=add(body,'small','',t('留空时，新车显示车型 ID，已入库的车沿用原名。','Leave blank to show the ID for new cars or keep the current garage name.'));
     note.id='nv-menu-help';name.setAttribute('aria-describedby',note.id);
   }
   add(body,'p','os-id-warning',t('入库时相同 ID 会更新原车。想保留两个版本，请换一个 ID。','The same ID updates that garage entry. Use another ID to keep both versions.'));
   const start=action(body,t('开始调整','Start editing'),accept,'os-action os-good','arrow-right');
   start.id='nv-start-editing';
   const accessibleName=()=>name?.value.trim()||id.value;
   function validate(){
     id.setCustomValidity(id.validity.patternMismatch||!id.value?t('请输入 1 至 48 个小写字母、数字或下划线。','Enter 1–48 lowercase letters, digits or underscores.'):'');
     if(name)name.setCustomValidity(new TextEncoder().encode(name.value.trim()).length>160?t('请缩短菜单名称，最多 160 字节。','Shorten the menu name to 160 bytes or less.'):'');
   }
   function sync(){
     if(lastId!==id.value){custom=document.activeElement===id||id.value!==defaultId;lastId=id.value}
     validate();
     const active=starting&&host.dataset.active==='setup';
     if(active)title.textContent=t('给这辆车起名','Name your vehicle');
     host.classList.toggle('os-naming',active);
     if(active)box.open=true;
     start.hidden=!active;
     commands.inert=active;
     if(!locked())rail.inert=main.inert=active;
     summary.textContent=(installable?t('车辆名称','Vehicle name'):t('车型 ID','Vehicle ID'))+' · '+accessibleName();
     summary.title=id.value;
     current.hidden=custom;idLine.hidden=format.hidden=!custom;
     current.textContent=id.value;
     standard.setAttribute('aria-pressed',String(!custom));
     manual.setAttribute('aria-pressed',String(custom));
     if(name)name.placeholder=id.value;
   }
   function accept(){
     if(locked())return;
     validate();
     if(!id.reportValidity()||name&&!name.reportValidity())return;
     starting=false;box.open=false;go('setup');
     summary.focus({preventScroll:true});
   }
   function edit(){
     go('setup');box.open=true;config.scrollTop=0;
     (name||manual).focus({preventScroll:true});
   }
   id.addEventListener('input',sync);
   name?.addEventListener('input',sync);
   box.addEventListener('keydown',e=>{
     if(e.key==='Enter'&&e.target.tagName==='INPUT'&&!e.isComposing&&starting){e.preventDefault();accept()}
   });
   return {sync,edit,accept,accessibleName,get starting(){return starting}};
 };
})();
