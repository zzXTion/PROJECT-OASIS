(() => {
  'use strict';
  const V=globalThis.VW;
  const $=s=>document.querySelector(s);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  function icon(id,size=17) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${V.icons[id]||V.icons.box}</svg>`;
  }
  const btn=(action,name,glyph='',cls='',attr='')=>`<button type="button" class="button ${cls}" data-do="${esc(action)}" ${attr}>${glyph?icon(glyph):''}${esc(name)}</button>`;
  const tool=(id,label,img,attr='')=>btn(id,'',img,'tool',`title="${esc(label)}" aria-label="${esc(label)}" ${attr}`);
  const oz=(a,b)=>`<option value="${esc(a)}">${esc(b)}</option>`;
  const hint=(s,style='')=>`<div class="hint ${style}">${esc(s)}</div>`;
  const rows=checks=>checks.map(r=>`<article class="check ${r.level}">${icon(({pass:'circle-check',error:'triangle-alert',warn:'triangle-alert',info:'info'})[r.level])}<div><b>${esc(r.title)}</b><p>${esc(r.detail)}</p></div></article>`).join('');
  let timeout;
  function toast(msg,isError=false){
    const e=$('#notice');e.hidden=false;e.textContent=msg;e.className=isError?'bad':'';
    clearTimeout(timeout);timeout=setTimeout(()=>e.hidden=true,isError?8500:3200);
  }
  function download({name,bytes}){
    const a=document.createElement('a');a.download=name;a.href=URL.createObjectURL(new Blob([bytes]));
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  }
  function pick(accept,work,multiple=false) {
    const f=$('#pick');f.value='';f.accept=accept;f.multiple=multiple;
    f.onchange=()=>{const files=[...f.files];if(files.length)busy(()=>work(multiple?files:files[0]))};f.click();
  }
  let working=false;
  async function busy(fn,label='正在处理文件…') {
    if(working)return;
    working=true;const b=$('#busy');b.querySelector('span').textContent=label;b.hidden=false;
    try{await new Promise(r=>setTimeout(r,25));return await fn()}
    catch(e){toast(e.message||String(e),true);console.warn(e)}
    finally{working=false;b.hidden=true}
  }
  function modal(title,body){
    const d=$('#dialog');
    d.innerHTML=`<header><h2>${esc(title)}</h2>${tool('close','关闭','x')}</header><div class="modal-content">${body}</div>`;
    d.showModal();
  }
  V.ui={$,esc,icon,btn,tool,oz,hint,rows,toast,download,pick,busy,modal};
})();
