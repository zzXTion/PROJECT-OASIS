// Pause only presentation work. File transfers, saves and builds still run.
(()=>{
 'use strict';
 if(typeof window==='undefined'||typeof document==='undefined')return;
 const V=globalThis.VW,root=document.documentElement,app=document.getElementById('app');
 let nativeActive=window.__VI_FOREGROUND,focused=document.hasFocus(),present=true,active,stage;
 function sync(){
   const next=present&&!document.hidden&&(nativeActive??focused);
   const visible=next&&!app.inert;
   const changed=next!==active,stageChanged=stage!==visible;
   active=next;stage=visible;
   if(changed){
     root.toggleAttribute('data-oasis-background',!active);
     window.dispatchEvent(new Event('oasis-foreground'));
   }
   if(stageChanged)window.dispatchEvent(new Event('oasis-stage'));
 }
 V.ui.foreground=Object.freeze({
   get active(){return active},
   get stage(){return stage},
   setHost(value){if(typeof value==='boolean'){nativeActive=value;sync()}},
   wait(){
     if(active)return Promise.resolve();
     return new Promise(resolve=>window.addEventListener('oasis-foreground',resolve,{once:true}));
   }
 });
 // On Windows, the native top-level form owns activation. Focus within its
 // child WebView can change even though the user is still in the workshop.
 window.addEventListener('focus',()=>{focused=true;sync()});
 window.addEventListener('blur',()=>{focused=false;sync()});
 window.addEventListener('pageshow',()=>{present=true;focused=document.hasFocus();sync()});
 window.addEventListener('pagehide',()=>{present=false;sync()});
 document.addEventListener('visibilitychange',()=>{focused=document.hasFocus();sync()});
 new MutationObserver(sync).observe(app,{attributes:true,attributeFilter:['inert']});
 sync();
})();