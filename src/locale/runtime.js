(() => {
  'use strict';
  // Keep game data, identifiers, form values and project records in their original language.
  // Only localize UI text, accessible labels and explicitly human-readable reports.
  const V=globalThis.VW, table=V.localeEntries;
  delete V.localeEntries;
  const language=tag=>/^zh(?:[-_]|$)/i.test(tag)?'zh-CN':'en';
  // Only the hosted workshop inherits a language chosen on the OASIS site.
  // Read once at startup so an edit in progress is never reloaded.
  function siteLanguage(){
    const url=globalThis.location;
    if(!url||!/^https?:$/.test(url.protocol)||!/\/vehicles\/(?:index\.html)?$/.test(url.pathname))return;
    try{
      const value=globalThis.localStorage.getItem('oasis.site.language');
      if(value==='zh'||value==='en')return value;
    }catch{} // Storage may be disabled.
  }
  const locale=language(globalThis.__VI_SYSTEM_LANGUAGE||siteLanguage()||globalThis.navigator?.language||globalThis.navigator?.languages?.[0]||'en');
  const han=/\p{Script=Han}/u;
  const byFirst=new Map(),original=new WeakMap(),names=new Set();
  const english=locale==='en';
  const keep=s=>{
    if(english&&typeof s==='string'&&han.test(s)&&s.length<=1024){
      if(names.size>=100)names.delete(names.values().next().value);
      names.add(s);
    }
    return s;
  };
  if(english) {
    for(const key of Object.keys(table)){
      const c=key[0];
      if(!byFirst.has(c))byFirst.set(c,[]);
      byFirst.get(c).push(key);
    }
    for(const list of byFirst.values())list.sort((a,b)=>b.length-a.length);
  }
  const punctuation={'。':'. ','，':', ','：':': ','；':'. ','！':'! ','？':'? ','、':', ','（':' (','）':')','「':'“','」':'”','【':'[','】':']','　':' '};
  // Match complete instructions first. Shorter terms cover counters and messages assembled at runtime.
  const paths=/(?:[A-Za-z]:\\|\\\\)[^\r\n\t，。！？「」<>"]+|[\p{L}\d_\-.]+\.(?:glb|viwork|vicar|zip|png|jpe?g|zft|zmt|asi|dll|exe|txt|json|lua|rpf|tsv)\b/giu;
  function translate(s){
    if(!han.test(s))return s;
    if(Object.hasOwn(table,s))return table[s];
    let out='',afterWord=false;
    for(let i=0;i<s.length;){
      const ch=s[i],match=byFirst.get(ch)?.find(k=>s.startsWith(k,i));
      const value=match?table[match]:punctuation[ch]??ch;
      if(afterWord&&/[.!?]$/.test(out)&&/^[A-Z“]/.test(value))out+=' ';
      if((match||afterWord)&&/[\p{L}\d%)\]”]$/u.test(out)&&/^[\p{L}\d“]/u.test(value))out+=' ';
      if(match&&/[.,?!]/.test(value.slice(-1))&&s[i+match.length]==='。')i++;
      out+=value;
      afterWord=!!match;
      i+=match?.length||1;
    }
    return out.replace(/\b1 parts\b/g,'1 part').replace(/\b1 items\b/g,'1 item').replace(/ +([.,:!?%)])/g,'$1').replace(/ {2,}/g,' ').trimEnd()+(s.endsWith(' ')?' ':'');
  }
  function text(s){
    if(!english||typeof s!=='string'||!han.test(s))return s;
    if(Object.hasOwn(table,s))return table[s];
    const parts=[];
    const save=str=>'\u0001'+(parts.push(str)-1)+'\u0002';
    let masked=s.replace(paths,save);
    for(const name of names)if(name.length>=2&&masked.includes(name)&&!Object.hasOwn(table,name))
      masked=masked.replaceAll(name,save);
    return translate(masked).replace(/\u0001(\d+)\u0002/g,(token,n)=>parts[n]??token);
  }
  const nativeConfirm=globalThis.confirm;
  const confirmNamed=(name,message)=>nativeConfirm.call(globalThis,(name?name+'\n':'')+text(message));
  V.i18n=Object.freeze({language,locale,text,keep,confirmNamed,source:element=>original.get(element)??element.textContent});
  if(typeof document==='undefined')return;
  document.documentElement.lang=locale;
  if(!english)return;
  document.title=text(document.title);
  const attrs=['title','placeholder','aria-label','aria-description','aria-valuetext','alt','label','data-full'];
  const omit='script,style,template,noscript,textarea,code,[translate="no"],[contenteditable="true"]';
  function display(node){
    const el=node.nodeType===3?node.parentElement:node;
    if(!el?.closest||el.closest(omit))return;
    if(node.nodeType===3){
      if(!han.test(node.data))return;
      const en=text(node.data);
      if(en===node.data)return;
      if(el.localName==='option'){
        original.set(el,el.textContent);
        if(!el.hasAttribute('value'))el.value=el.textContent;
      }
      node.data=en;
    }else if(el.hasAttributes()){
      for(const attr of attrs){
        const value=el.getAttribute(attr);
        if(value&&han.test(value)){
          const en=text(value);
          if(en!==value)el.setAttribute(attr,en);
        }
      }
    }
  }
  function tree(root){
    if(!root.isConnected)return;
    display(root);
    if(root.nodeType!==1||root.matches(omit))return;
    const walk=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
      acceptNode:n=>n.nodeType===1&&n.matches(omit)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT
    });
    while(walk.nextNode())display(walk.currentNode);
  }
  const observer=new MutationObserver(records=>{
    for(const row of records){
      if(row.type==='childList')row.addedNodes.forEach(tree);
      else if(row.target.isConnected)display(row.target);
    }
  });
  tree(document.body);
  observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:attrs});
  for(const key of ['confirm','prompt','alert']){
    const native=window[key];
    window[key]=(message,...args)=>native.call(window,text(message),...args);
  }
})();
