// Gallery changes only the target selected by the user. A suggested car is never a command.
(() => {
 'use strict';
 const V=globalThis.VW,{$,modal,esc,icon,toast}=V.ui;
 function gallery(c,special=false){
   const p = c.store.data,replace=p.route==='replace',key=replace?'id':'donor',selected=p[key];
   const preset=V.discovery.describe(p.sourceName).preset;
   const suggested=replace?preset?.slot:preset?.donor;
   const inventory=special?V.vehicles.items.filter(x=>V.doorLayouts.includes(x.id)):V.vehicles.items,d=$('#dialog');
   let category='',limit=48;
   const rank=V.compiler.match.rank(c.model,p,inventory);
   const supported=item=>rank.byId.get(item.id)?.available;
   const measured=!!rank.source&&rank.measured>0, wheels=rank.source?.method==='wheels';
   const metrics=rank.source?.dimensions;
   const functional=rank.rows.some(r=>r.fit);
   function fitText(f,short=false){
     if(!f)return '';
     const room=!f.driver?'无驾驶座':f.roof==null?'顶高待核': '座位至外顶约 '+f.roof+' mm';
     const door=f.doorCount<2?'无双前门':f.special?'特殊门':'常规门';
     const coverage=f.coverage==null?'形变待核':'形变范围约 '+f.coverage+'%';
     const names=Object.entries(V.members.groups.lights);
     const lampNames=list=>list.map(key=>names.find(([,n])=>n===key)?.[0]||key).join(' / ');
     const lamps='灯组数 '+f.lamps+(f.missing.length?'，缺 '+f.missing.length:'');
     const exhaust='排气点 '+f.exhaust+(f.shortfall?'，缺 '+f.shortfall:'');
     if(short)return '<span class="vf-metrics"><span class="'+(f.roof!=null&&f.roof<720?'vf-warn':'')+'">'+room+'</span><span>'+coverage+'</span><span>'+[door,lamps,exhaust].join(' · ')+'</span></span>';
     return [room,f.other!=null?'副驾约 '+f.other+' mm':'',f.grip!=null?'方向盘偏差约 '+f.grip+' mm':'',
       door,f.hinge!=null?'铰链偏差约 '+f.hinge+' mm':'',f.wing?'主动尾翼':f.lacksWing?'无主动尾翼':'',
       lamps,lampNames(f.missing),f.rigid.length?'未测到灯面形变 '+lampNames(f.rigid):'',
       exhaust,f.pipes?'有外挂尾管':'',f.shift!=null?'排气偏差约 '+f.shift+' mm':'',coverage].filter(Boolean).join(' · ');
   }
   let pending=rank.byId.get(selected)?.available||replace?selected:'';
   function current(){
     if(replace)return selected?'已选 '+selected:'点击卡片选择';
     return pending?(pending===selected?'当前 · ':'待确认 · ')+pending:'请选择参考车';
   }
   function tag(id){
     if(id===pending)return id===selected?'已选':'待确认';
     const row=rank.byId.get(id);
     if(measured && row.available && row.error!=null && row.order<3)return '推荐 '+(row.order+1);
     return !measured&&row.available&&id===suggested?'推荐':'';
   }
   function measures(row){
     if(!row.dimensions)return '无尺寸数据';
     const [l,w,h,b,f,r,n,t]=row.dimensions;
     const body=(row.bodyHeight?'车身包围盒长宽高 ':'长宽高 ')+l+' × '+w+' × '+h+' mm';
     if(!row.fourWheels)return body+(row.bodyError==null?'':' · 仅按长宽高估算的外形差 '+(100*row.bodyError).toFixed(1)+'%')+' · 无标准四轮数据，不参与四轮推荐';
     return body+' · 轴距 '+b+' mm · 前后轮距 '+f+' / '+r+' mm · 前后悬 '+n+' / '+t+' mm';
   }
   const method=wheels?
     '按车身和四轮位置估算，比较长宽高、轴距、轮距、前后悬和横向拉伸。':
     '未识别完整四轮，比例差仅按车身长宽高估算。';
   const categories=['',...V.vehicles.categories];
   const counts=new Map(categories.map(k=>[k,k?inventory.filter(t=>t.category===k).length:inventory.length]));
   d.classList.add('garage');
   d.addEventListener('close',()=>{d.classList.remove('garage');d.replaceChildren()},{once:true});
   modal(special?'选择带原生特殊门配置的底车':replace?'选择要替换的原车':'选择新增车型的参考车',`<div class="garage-bar">
     <div class="garage-search">${icon('search',18)}<input id="garage-query" aria-label="搜索车型" type="search" placeholder="车名、品牌、原型、内部名或编号" autocomplete="off"></div>
     <label class="checkline"><input type="checkbox" id="garage-supported" ${replace?'':'checked'}>${replace?'仅看可编译':'仅看可新增'}</label>
     ${V.ui.stockPreviews.statusButton}
   </div>
   <div class="garage-match">
     <div><strong>${replace?'可编译替换':'支持新增'} ${rank.available} 辆 · ${special?'当前范围':'全库'}有尺寸 ${rank.total} 辆</strong>
       <span>${rank.full} 辆含四轮位置，${rank.bodyOnly} 辆仅车身${measured?' · '+(wheels?'源车轴距占车长 '+(100*metrics[3]/metrics[0]).toFixed(1)+'%':'仅按车身估算')+' · 比例差越小越接近':' · 导入完整车辆后可比较比例'}</span>
     </div>
     ${functional?'<label class="checkline"><input type="checkbox" id="garage-slots">灯组和排气点够用</label>':''}
     ${measured?'<label class="checkline"><input type="checkbox" id="garage-rank" checked>'+(functional?'综合适配优先':'尺寸优先')+'</label>':''}
   </div>
   <div class="garage-body">
     <div id="garage-tabs">${categories.map((category,i)=>`<button type="button" data-cat="${i}"><span>${esc(category||'全部车型')}</span><small>${counts.get(category)}</small></button>`).join('')}</div>
     <section class="garage-main">
       <div class="garage-result"><span id="garage-count" aria-live="polite"></span><span id="garage-current" aria-live="polite">${esc(current())}</span></div>
       <div id="garage-results"></div>
     </section>
   </div>
   <div class="garage-note">
     <div>${functional?'<span id="vf-summary"></span><br>外顶高度含车顶厚度。形变范围按外壳采样与底车区域包围盒估算，以成品回读为准。<br>':measured?method+'比例接近仍需检查轮拱和活动部件。<br>':''}
       ${replace?'「原生包」车型需自备成品或兼容模板。':'仅 Phoenix 支持独立操控，其他参考车沿用原车操控。'}
       <span class="garage-art-note">「原车模型」仅展示车身几何。</span>
     </div>
     ${replace?'':`<button type="button" class="button primary" id="garage-confirm" ${pending?'':'disabled'}>确认参考车</button>`}
   </div>`);
   const search=$('#garage-query'),only=$('#garage-supported'),order=$('#garage-rank');
   const results=$('#garage-results'),tabs=$('#garage-tabs'),slots=$('#garage-slots');
   const previews=V.ui.stockPreviews.watch(results,d.querySelector('.gallery-local'),d);
   const eligible=item=>{
     const f=rank.byId.get(item.id)?.fit;
     return (!only.checked||supported(item))&&(!slots?.checked||f&&!f.missing.length&&!f.shortfall);
   };
   function detail(id){
     const row=rank.byId.get(id);
     if(functional)$('#vf-summary').textContent=row?.fit?id+' · '+fitText(row.fit):'综合比较尺寸、座舱、活动部件、灯光、排气和车损。';
   }
   results.addEventListener('focusin',e=>detail(e.target.closest('[data-vehicle]')?.dataset.vehicle||pending));
   results.addEventListener('mouseover',e=>detail(e.target.closest('[data-vehicle]')?.dataset.vehicle||pending));
   results.addEventListener('mouseleave',()=>detail(pending));
   detail(pending);
   function render(more=false){
     const items=V.vehicles.search(search.value,category).filter(x=>(!special||inventory.includes(x))&&eligible(x));
     if(!search.value.trim())items.sort((a,b)=>order?.checked?
       rank.byId.get(a.id).order-rank.byId.get(b.id).order:
       Number(supported(b))-Number(supported(a))||Number(b.id===suggested)-Number(a.id===suggested)||Number(b.id===pending)-Number(a.id===pending));
     $('#garage-count').textContent=(category||'全部车型')+' · '+items.length+' 辆';
     for(const b of tabs.querySelectorAll('button')){
       const k=categories[+b.dataset.cat];
       b.setAttribute('aria-pressed',String(k===category));
       const n=only.checked||slots?.checked?inventory.filter(t=>(!k||t.category===k)&&eligible(t)).length:counts.get(k);
       b.querySelector('small').textContent=n;
     }
     const html=items.slice(more?limit:0,more?limit+48:limit).map(row=>{
       const {id,name,prototype,category:group}=row,status=V.targetStatus(id),picked=id===pending;
       const badge=replace?status.name:supported(row)?'可新增':'不支持新增';
       const match=rank.byId.get(id),label=tag(id);
       const diff=match.error==null?'':(match.error*100).toFixed(1)+'%';
       const dimensions=match.dimensions;
       return `<button class="vehicle-card" type="button" data-vehicle="${esc(id)}" aria-pressed="${picked}" ${!replace&&!match.available?'disabled':''}
         title="${esc([name+' / '+id+(prototype?' / '+prototype:''),measures(match),fitText(match.fit)].filter(Boolean).join(' · '))}">
         <span class="vehicle-thumb" data-stock-preview="${esc(id)}">
           ${V.ui.stockPreviews.art(row)}
           <span class="choice-tag" ${label?'':'hidden'}>${label}</span>
         </span>
         <strong>${esc(name)}</strong>
         <span class="vehicle-id">${esc(id)} <span class="eligibility ${supported(row)?'supported':''}">${badge}</span></span>
         <span class="vehicle-detail">${esc(group+(prototype?' · '+prototype:''))}</span>
         <span class="vehicle-fit">${match.fourWheels?`
           ${diff?'<b>比例差 '+diff+'</b>':'车长 '+(dimensions[0]/1000).toFixed(2)+' m'}
           <span>轴距 ${(dimensions[3]/1000).toFixed(2)} m</span>`:
           dimensions?'仅车身 '+dimensions.map(v=>(v/1000).toFixed(2)).join(' × ')+' m'+(match.bodyError==null?'':'<span>外形差 '+(100*match.bodyError).toFixed(1)+'%</span>'):'无尺寸数据'}</span>
         ${fitText(match.fit,true)}
       </button>`;
     }).join('');
     if(more){limit+=48;results.querySelector('#more-cars')?.remove()}else{results.replaceChildren();results.scrollTop=0}
     results.insertAdjacentHTML('beforeend',(html||'<p class="empty-cars">未找到车辆。试试切换至全部车型或清空搜索。</p>')+
       (items.length>limit?'<button type="button" class="button light" id="more-cars">显示更多车型</button>':''));
     previews.refresh();
   }
   const reset=()=>{limit=48;render()};
   search.oninput=reset;only.onchange=reset;
   if(order)order.onchange=reset;
   if(slots)slots.onchange=reset;
   tabs.onclick=e=>{const b=e.target.closest('[data-cat]');if(b){category=categories[+b.dataset.cat];reset()}};
   function apply(id){
     if(!rank.byId.has(id)||(!replace&&!V.vise.supportsAddon(id)))return;
     if(special&&replace&&id!==selected&&!confirm('将更换游戏中的替换车型并采用新车的动作和驾驶设置。原车的轮距调整、排气点、转轴和支点会复位，请重新校准。继续吗？'))return;
     if(!replace&&id!==selected&&['track','exhaust','hinges','seatAnchors','steeringPivot','rearPlateLift','plates','fixedHeadlights','beamAim','beamOrigins','wingLever','wingFixed'].some(k=>p.build[k]!=null)&&
       !confirm('更换参考车会重置轮距、排气、后牌、乘员与转轴设置。是否继续？'))return;
     if(id!==selected&&c.files?.length&&!confirm('工程已有原生文件。改选后将保留这些文件，须重新编译或换成新目标的文件才能打包。继续吗？'))return;
     d.close();
     const stockHandling=!replace&&id!=='phoenix';
     if(id!==selected||stockHandling&&p.build.independentHandling){
       c.handling=null;c.table=null;
       if(c.inputs)delete c.inputs.donors;
       c.change(q=>{q[key]=id;if(stockHandling)q.build.independentHandling=false});
     }
     if(c.model&&c.startGuide)c.startGuide();
     else toast((replace?'替换目标已选定 · ':'已选参考车 · ')+V.vehicles.get(id).name);
   }
   if(!replace)$('#garage-confirm').onclick=()=>apply(pending);
   results.onclick=e=>{
     if(e.target.closest('#more-cars'))return render(true);
     const button=e.target.closest('[data-vehicle]');if(!button||button.disabled)return;
     const id=button.dataset.vehicle;
     if(replace)return apply(id);
     pending=id;
     detail(pending);
     $('#garage-current').textContent=current();
     $('#garage-confirm').disabled=false;
     for(const card of results.querySelectorAll('[data-vehicle]')){
       const value=card.dataset.vehicle,badge=card.querySelector('.choice-tag');
       card.setAttribute('aria-pressed',String(value===pending));
       badge.textContent=tag(value);badge.hidden=!badge.textContent;
     }
   };
   reset();search.focus();
 }
 V.ui.gallery=gallery;
})();
