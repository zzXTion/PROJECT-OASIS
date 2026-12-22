(()=>{
 'use strict';
 const V=globalThis.VW,B=V.behavior;
 function panel({p,s}){
   if(p.route!=='addon'||!B.entries.has(p.donor)||!['leftDoor','rightDoor'].includes(s.attach))return '';
   const m=B.entry(p);
   return '<details id="g-entry" class="g-entry" '+(s.showEntry?'open':'')+'><summary>人物进出位置'+(m?' · 已启用':'')+'</summary>'+
     '<label class="g-check"><input type="checkbox" id="g-entry-enabled" '+(m?'checked':'')+'> 对照入口标记</label>'+
     '<p class="g-small">原生入口 · '+B.nativePoint(p,s.attach).map(x=>Math.round(x*1000)).join(' / ')+' mm</p>'+
     (m?'<p class="g-small">标记供对齐门洞。游戏沿用原生入口，手动标记不会改变人物动作。</p>'+
       ['向外','向前','向上'].map((label,i)=>'<label class="g-entry-axis"><span>'+label+'</span><input aria-label="'+label+'" type="range" min="'+(-B.limits[i])+'" max="'+B.limits[i]+'" step="1" value="'+m[i]+'"><output>'+m[i]+' mm</output></label>').join('')+
       '<button type="button" class="g-link" id="g-entry-reset">恢复参考车标记</button>':
       '<p class="g-small">使用游戏默认入口。</p>')+'</details>';
 }
 function wire({p,c,s,frame}){
   const panel=document.getElementById('g-entry');if(!panel)return;
   function commit(value){
     s.showEntry=true;
     c.change(q=>{q.build.entryOffset=value;V.guideData.invalidate(q,'motion')});
   }
   panel.ontoggle=()=>{if(panel.isConnected&&!!s.showEntry!==panel.open){s.showEntry=panel.open;c.draw()}};
   panel.querySelector('#g-entry-enabled').onchange=e=>commit(e.target.checked?[0,0,0]:false);
   const reset=panel.querySelector('#g-entry-reset');
   if(reset)reset.onclick=()=>commit([0,0,0]);
   panel.querySelectorAll('input[type=range]').forEach((el,i)=>{
     const value=()=>{const m=B.entry(p).slice();m[i]=Number(el.value);return m};
     el.oninput=()=>{
       el.nextElementSibling.textContent=el.value+' mm';
       const target=B.point({...p,build:{...p.build,entryOffset:value()}},s.attach);
       if(target&&frame)c.viewer?.previewMarker?.('entry',V.guideFit.sourcePoint(frame,target));
     };
     el.onchange=()=>commit(value());
   });
 }
 V.entryUI={panel,wire};
})();
