// Track widths use vehicle millimetres in this panel. The project stores a
// per-axle delta in metres and absolute source points for exhaust emitters.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,G=V.guideFit;
 const {$,btn,esc}=V.ui;
 const axles={front:'前轮距',rear:'后轮距'};
 const axis=['左右','前后','高度'];
 const button=(op,label,icon='',kind='g-link',attr='')=>btn('walk:mount:'+op,label,icon,kind,attr);
 const tab=(op,label,active)=>button(op,label,'','g-chip','aria-pressed="'+active+'"');
 const names=ctx=>C.mounts.emitters(ctx.rig).sort((a,b)=>a.world[12]-b.world[12]||a.index-b.index);
 const pick=ctx=>names(ctx).find(b=>b.name===ctx.s.emitter)||names(ctx)[0];
 const point=(ctx,b)=>ctx.p.build.exhaust?.[b.name]||G.sourcePoint(ctx.frame,b.world.slice(12,15));
 const value=(ctx,key)=>Math.round((ctx.p.build.track?.[key]||0)*1000);
 function width(ctx,key,delta){
   const {mounts}=ctx.rig,end=key==='front'?'f':'r';
   return Math.round((mounts['r'+end][0]-mounts['l'+end][0])*1000+delta)+' mm';
 }
 // The original surface is independent of wheel snap and the track slider.
 // Invalidate measurements for model, orientation, donor and body edits only.
 const measurements=new WeakMap();
 function prepare(ctx){
   const {c,p,s,rig,frame,step}=ctx,data=rig?.tireData,F=C.trackFit;
   ctx.tire=null;
   if(!data||!frame||p.build.includeWheels||s.tools)return;
   let targets,arches;
   if(step==='fit'&&s.mountView!=='exhaust'){
     const fingerprint=JSON.stringify([p.route,p.build.front,p.build.bodyOffset,p.edits]);
     let entry=measurements.get(c.model);
     if(entry?.rig!==rig||entry.fingerprint!==fingerprint){
       entry={rig,fingerprint,targets:F.source(c.model,p,frame),arches:C.archEdge.measure(c.model,p,frame,data.tires)};
       measurements.set(c.model,entry);
     }
     ({targets,arches}=entry);
   }
   ctx.tire={...F.inspect(data,targets,arches,p.build.track),targets,arches,data};
 }
 function scene(ctx,visibleIds){
   const {tire,s,scan,c,frame}=ctx;
   if(!tire)return {visibleIds,fitScale:ctx.step==='fit'&&s.view!=='cockpit'&&!s.tools&&ctx.p.build.includeWheels?frame:null};
   const remaining=(visibleIds||scan.visible.map(x=>x.id)).filter(id=>!scan.wheel(scan.by.get(id)));
   const show=!s.solo&&!s.cabin&&s.view!=='cockpit'&&s.picking!=='platePick';
   return {visibleIds:remaining,fitScale:ctx.step==='fit'&&s.view!=='cockpit'?frame:null,tirePreview:show?{model:c.model,frame,tires:tire.tires,
     targets:s.showSource===false?null:tire.targets}:null};
 }
 const size=t=>Math.round(2000*t.halfWidth)+' × '+Math.round(2000*t.radius);
 const mm=n=>(n>0?'+':'')+n;
 function gap(n){
   if(n==null)return '未识别';
   const v=Math.round(Math.abs(n)*10)/10;
   return v===0?'齐平':(n>0?'凸 ':'缩 ')+v;
 }
 function reading(row){
   const cells=k=>row.values.map(v=>'<span>'+gap(v[k])+'</span>').join('');
   return '<span>相对源胎</span>'+cells('diff')+'<span>轮拱估算</span>'+cells('arch');
 }
 function hud(ctx){
   const t=ctx.tire;
   if(!t?.targets||ctx.s.solo||ctx.s.cabin||ctx.s.view==='cockpit')return '';
   const en=V.i18n?.locale==='en';
   const both=k=>{
     const [a,b]=C.trackFit.sides[k].map(id=>size(t.tires[id]));
     return a===b?a:a+' / '+b;
   };
   return '<section class="g-tire-hud"><div class="g-tire-head"><b>胎外沿偏差 · mm</b>'+
     (t.targets.selection.size?button('ghost','源胎轮廓','','g-link','aria-pressed="'+(ctx.s.showSource!==false)+'"'):'')+'</div>'+
     Object.entries(t.rows).map(([k,row])=>'<div class="g-tire-read"><b>'+(en?(k==='front'?'Front':'Rear'):axles[k].slice(0,2))+'</b>'+C.trackFit.sides[k].map((id,i)=>button('zoom-'+id,i?'右侧':'左侧','focus','g-link','title="近看'+G.wheelNames[id]+'"')).join('')+
       '<div id="g-gap-'+k+'">'+reading(row)+'</div></div>').join('')+
     '<div class="g-tire-spec" title="胎宽 × 外径，单位为毫米">胎宽 × 外径 · mm<br>'+(en?'F ':'前 ')+both('front')+'<br>'+(en?'R ':'后 ')+both('rear')+'</div></section>';
 }
 function wheelPanel(ctx){
   const t=ctx.tire,rows=t?.rows;
   const row=([key,label])=>{
     const v=value(ctx,key),r=rows?.[key],name=label.slice(0,2);
     const tip=!r?'':r.wanted==null?'未识别两侧源胎，请手调':!r.valid?'目标超出 ±300 mm，请手调':
       r.asymmetric?'左右不对称，取平均值':'';
     const align=r?.valid?button('align-'+key,'对齐'+name+' · '+mm(r.wanted)+' mm','','g-link'):
       '';
     return `<div class="g-tire-row"><div class="g-axis-summary">
       <label for="g-track-${key}">${label} <output id="g-width-${key}">${width(ctx,key,v)}</output></label>
       <label><input aria-label="${label}调整量（毫米）" type="number" step="1" min="-300" max="300"
         id="g-track-mm-${key}" value="${v}"> mm</label></div>
       <input id="g-track-${key}" type="range" min="-300" max="300" step="1" value="${v}" aria-label="${label}调节">
       <div class="g-axis-summary">${button('view-'+key,'看'+name,'focus')}${align}</div>
       ${tip?'<small>'+tip+'</small>':''}</div>`;
   };
   return (rows?button('align-both','一键对齐源模型胎外沿','crosshair','primary g-fill',rows.front.valid&&rows.rear.valid?'':'disabled'):'')+
     '<p class="g-small">调整量单位为毫米，左右各移一半。正值加宽，负值收窄。</p>'+
     Object.entries(axles).map(row).join('')+
     '<div class="g-axis-summary">'+button('top','俯视对齐','focus')+button('restoreTrack','恢复原轮距','rotate-ccw','g-link',ctx.p.build.track?'':'disabled')+'</div>';
 }
 function exhaustPanel(ctx,list){
   if(!list.length)return '<p class="g-note">参考车没有排气发射点，无法添加尾气效果。</p>';
   const {s,p,frame}=ctx,b=pick(ctx),at=C.steering.fromSource(frame,point(ctx,b));
   const picking=s.picking==='exhaust',active=!!p.build.exhaust?.[b.name];
   const pair=p.build.exhaustAngles?.[b.name]||C.mounts.angles(b.world);
   const mount=C.plates.placement(ctx.rig,p.build,'rear'),plate=mount&&!mount.off&&mount.joint;
   const lift=p.build.rearPlateLift||0;
   const conflict=plate&&Math.abs(mount.position[0]-at[0])<.19&&Math.abs(mount.position[2]-at[2])<.112&&mount.position[1]<at[1];
   const options=list.map((n,i)=>{
     const label='排气口 '+(i+1)+(list.length>1?' · '+n.name:'')+(p.build.exhaust?.[n.name]?' · 已调整':'');
     return '<option value="'+esc(n.name)+'" '+(n===b?'selected':'')+'>'+esc(label)+'</option>';
   }).join('');
   const fields=axis.map((label,i)=>`<label style="flex:1;min-width:0">${label}
     <input type="number" aria-label="排气点${label}偏移（毫米）" style="margin-top:5px;padding:6px" id="g-emitter-${i}" step="1"
       value="${Math.round((at[i]-b.world[12+i])*1000)}"></label>`).join('');
   return `<div class="g-row between"><b>尾气发射点 · ${list.length} 个</b>${button('focus','查看尾管','focus')}</div>
     ${list.length>1?'<select id="g-outlet" aria-label="选择排气发射点">'+options+'</select>':''}
     <p class="g-small">${picking?'在模型上点选排气口中心。位置不合适可重新选点。':'蓝色十字标记当前发射点。选取尾气起点，尾管模型保持原位。'}</p>
     ${button('pick',picking?'取消选点':active?'重新选点':'在模型上选点','crosshair',picking?'primary g-fill':'g-option g-fill')}
     <div class="g-row">${button('rearward','朝正后方','','g-option')}${list.length===2?button('reflect','镜像到另一侧','','g-option',active?'':'disabled'):''}</div>
     <small>烟雾与回火方向 · 正值向右或向上</small>
     <div class="g-row">${['左右角度','上下角度'].map((label,i)=>'<label style="flex:1;min-width:0">'+label+' °<input id="g-flow-'+i+'" type="number" min="'+(i?-90:-180)+'" max="'+(i?90:180)+'" value="'+pair[i]+'"></label>').join('')}</div>
     ${conflict?'<p class="g-note caution">后牌与管口投影重叠，请检查喷射路径。</p>':''}
     ${plate&&p.build.plates?.rear?.position?button('rearPlate','调整后牌位置','','g-option g-fill'):plate?'<div class="g-row">'+button('clear-below','后牌下移避让','','g-option',active?'':'disabled')+button('clear-above','后牌上移避让','','g-option',active?'':'disabled')+'</div><label>原生后牌高度偏移（毫米）<input id="g-plate-lift" type="number" min="-300" max="300" step="1" value="'+lift+'"></label>'+(lift?button('plate-reset','恢复后牌原位'):''):''}
     <p class="g-small">位置与方向会写入游戏挂点。动态烟雾和回火由游戏触发。后牌调整优先于源牌定位。</p>
     <small>相对原位偏移（毫米） · 正值向右、向前、向上</small>
     <div class="g-row">${fields}</div>
     <div class="g-row between">${button('restoreTip','恢复此点','rotate-ccw','g-link',active?'':'disabled')}${list.length>1?button('restoreAll','恢复所有排气点','','g-link',p.build.exhaust?'':'disabled'):''}</div>`;
 }
 function panel(ctx){
   const {rig,frame,s,p}=ctx;
   if(!rig||!frame)return '<p class="g-small">读取参考车后可分别调节前后轮距、定位尾气发射点。</p>';
   const list=names(ctx),out=s.mountView==='exhaust';
   const stale=Object.keys(p.build.exhaust||{}).some(k=>!list.some(x=>x.name===k));
   return '<section class="g-axis-panel" id="g-mounts"><div class="g-axis-modes">'+
     tab('track','前后轮距',!out)+tab('exhaust','排气位置',out)+'</div>'+
     (stale?'<div class="g-note caution">有排气点不适用于当前底车。'+button('restoreAll','清除旧设置')+'</div>':'')+
     (out?exhaustPanel(ctx,list):wheelPanel(ctx))+'</section>';
 }
 function marks(ctx){
   const b=pick(ctx);
   if(!b)return [];
   const applied=ctx.p.build.exhaust?.[b.name];
   const items=[{point:point(ctx,b),label:applied?'已设排气点':'原车排气点',short:'排气点'}];
   if(applied){
     items.push({point:G.sourcePoint(ctx.frame,b.world.slice(12,15)),label:'参考车排气点',short:'原位'});
     const plate=C.plates.placement(ctx.rig,ctx.p.build,'rear');
     if(plate&&!plate.off){
       const xyz=plate.position;
       items.push({point:G.sourcePoint(ctx.frame,xyz),label:'原生后牌中心',short:'后牌'});
     }
   }
   return items;
 }
 function rays(ctx){
   const b=pick(ctx);if(!b)return [];
   const at=point(ctx,b),xyz=C.steering.fromSource(ctx.frame,at),angle=ctx.p.build.exhaustAngles?.[b.name];
   const dir=C.mounts.direction(angle?C.mounts.orientation(angle,xyz):b.world);
   return [[at,G.sourcePoint(ctx.frame,xyz.map((v,i)=>v+.38*dir[i]))]];
 }
 function setFlow(ctx,pair,change){
   const b=pick(ctx),pt=point(ctx,b).slice();
   C.mounts.orientation(pair,C.steering.fromSource(ctx.frame,pt));
   change(q=>{(q.build.exhaust??={})[b.name]=pt;(q.build.exhaustAngles??={})[b.name]=pair});
 }
 function place(ctx,pt,change){
   const b=pick(ctx);
   if(!b||ctx.step!=='fit')return;
   const data={[b.name]:pt.slice()};
   C.mounts.prepare(ctx.rig,ctx.frame,{exhaust:data});
   ctx.s.picking=false;
   change(q=>{q.build.exhaust={...q.build.exhaust,...data}});
 }
 function focus(ctx,camera){
   const candidates=ctx.scan.visible.filter(x=>/exhaust|tail[ _-]?pipe|排气|尾喉/i.test(x.name+' '+x.material));
   camera('back',candidates.map(x=>x.id));
 }
 function action(ctx,op,change,camera){
   const {s,c}=ctx;
   if(ctx.step!=='fit'||!ctx.rig||!ctx.frame)return;
   const picking=s.picking==='exhaust';
   s.picking=false;s.box=false;
   if(op.startsWith('align-')&&ctx.tire?.targets){
     const key=op.slice(6),rows=ctx.tire.rows;
     const ids=key==='both'?Object.keys(axles):[key];
     if(ids.every(k=>rows[k]?.valid&&value(ctx,k)===rows[k].wanted))return V.ui.toast('已是最接近源胎的轮距。');
     s.solo=false;s.cabin=false;
     change(q=>C.trackFit.align(q.build,rows,key));
     return V.ui.toast(ids.map(k=>axles[k].slice(0,2)+' '+mm(rows[k].wanted)+' mm').join('，')+'。已按源胎调整，可撤销。');
   }
   if(op==='ghost')s.showSource=s.showSource===false;
   if(op==='restoreTrack')return change(q=>{delete q.build.track});
   if(op==='restoreAll')return change(q=>{delete q.build.exhaust;delete q.build.exhaustAngles});
   if(op==='rearward')return setFlow(ctx,[0,0],change);
   if(op==='reflect'){
     const b=pick(ctx),other=names(ctx).find(n=>n!==b);
     if(!other||!ctx.p.build.exhaust?.[b.name])return;
     const at=C.steering.fromSource(ctx.frame,point(ctx,b));
     const mid=Object.values(ctx.frame.mounts).reduce((n,a)=>n+a[0]/4,0);
     at[0]=2*mid-at[0];
     const pair=ctx.p.build.exhaustAngles?.[b.name]||C.mounts.angles(b.world);
     const pt=G.sourcePoint(ctx.frame,at);
     C.mounts.prepare(ctx.rig,ctx.frame,{exhaust:{[other.name]:pt}});
     return change(q=>{q.build.exhaust[other.name]=pt;(q.build.exhaustAngles??={})[other.name]=[-pair[0],pair[1]]});
   }
   if(op==='rearPlate')return c.guide.action('step:plate');
   if(op==='plate-reset')return change(q=>{delete q.build.rearPlateLift});
   if(op==='clear-below'||op==='clear-above'){
     const plate=V.members.socket('后牌',ctx.rig.bones);
     const tips=Object.values(ctx.p.build.exhaust||{}).map(pt=>C.steering.fromSource(ctx.frame,pt)[2]);
     if(!plate||!tips.length)return;
     const level=op==='clear-below'?Math.min(...tips)-.16:Math.max(...tips)+.16;
     const lift=Math.round((level-plate.world[14])*1000);
     if(Math.abs(lift)>300)return V.ui.toast('后牌高度超出范围',true);
     return change(q=>{q.build.rearPlateLift=lift});
   }
   if(op==='restoreTip')return change(q=>{
     if(!q.build.exhaust)return;
     delete q.build.exhaust[pick(ctx).name];
     if(q.build.exhaustAngles){
       delete q.build.exhaustAngles[pick(ctx).name];
       if(!Object.keys(q.build.exhaustAngles).length)delete q.build.exhaustAngles;
     }
     if(!Object.keys(q.build.exhaust).length)delete q.build.exhaust;
   });
   s.solo=false;s.cabin=false;
   if(op==='pick')s.picking=!picking&&'exhaust';
   if(op==='exhaust'||op==='track')s.mountView=op;
   c.draw();
   if(op==='focus'||op==='exhaust')focus(ctx,camera);
   if(op==='top'||op==='track')camera('top');
   if(op==='view-front'||op==='view-rear')camera(op==='view-front'?'front':'back');
   if(op.startsWith('zoom-'))camera('wheel-'+op.slice(5));
 }
 // A slider drag is a live preview. Commit once on change so undo restores
 // the full gesture and a cancelled drag never enters the project history.
 function wire(ctx,listen,change){
   const {s,c,p,step,frame,rig}=ctx;
   // Expanding a split or replacing a texture can create a fresh model
   // while the same donor is still loaded in this guide session.
   if(G.rememberRig(c.model,p,rig))c.sync?.();
   if(step!=='fit'||!rig||!frame||!$('#g-mounts'))return;
   const refocus=id=>requestAnimationFrame(()=>{
     if(document.activeElement===document.body)$('#'+id)?.focus({preventScroll:true});
   });
   if(s.mountView==='exhaust'){
     listen('#g-outlet',el=>{s.emitter=el.value;s.picking=false;c.draw();refocus(el.id)});
     listen('#g-plate-lift',el=>{
       const v=el.valueAsNumber;
       if(!Number.isInteger(v)||Math.abs(v)>300){c.draw();throw Error('后牌高度超出范围')}
       change(q=>{if(v)q.build.rearPlateLift=v;else delete q.build.rearPlateLift});
     });
     for(const i of [0,1])listen('#g-flow-'+i,el=>{
       try{setFlow(ctx,[0,1].map(k=>$('#g-flow-'+k).valueAsNumber),change);refocus(el.id)}
       catch(e){c.draw();throw e}
     });
     axis.forEach((_,i)=>listen('#g-emitter-'+i,el=>{
       const b=pick(ctx),v=el.valueAsNumber;
       const at=C.steering.fromSource(frame,point(ctx,b));
       try{
         if(!Number.isFinite(v))throw Error('请输入排气位置相对原位的偏移量。');
         at[i]=b.world[12+i]+v/1000;
         place(ctx,G.sourcePoint(frame,at),change);
         refocus(el.id);
       }catch(e){c.draw();throw e}
     }));
     return;
   }
   for(const key of Object.keys(axles)){
     const slider='#g-track-'+key,input='#g-track-mm-'+key;
     const update=el=>{
       const v=el.valueAsNumber;
       if(!Number.isFinite(v)||Math.abs(v)>300||!Number.isInteger(v)){
         c.draw();throw Error('轮距调整量应为 −300 到 300 之间的整数，单位为毫米。');
       }
       if(value(ctx,key)===v){c.draw();refocus(el.id);return}
       change(q=>{
         const track=q.build.track??={};
         if(v)track[key]=v/1000;else delete track[key];
         if(!track.front&&!track.rear)delete q.build.track;
       });
       refocus(el.id);
     };
     listen(slider,update);
     listen(input,update);
     let pending=false;
     function live(el){
       const n=el.valueAsNumber;
       if(!Number.isInteger(n)||Math.abs(n)>300)return;
       $(el.id===input.slice(1)?slider:input).value=n;
       $('#g-width-'+key).textContent=width(ctx,key,n);
       if(pending)return;
       pending=true;
       requestAnimationFrame(()=>{
         pending=false;
         if(!el.isConnected||c.store.data!==p)return;
         const track={...p.build.track,[key]:$(slider).valueAsNumber/1000},preview={...p,build:{...p.build,track}};
         const fitted=C.fitFrame(c.model,p.edits,{front:p.build.front,track,rig:p.route==='addon'&&p.donor==='phoenix'?null:rig});
         const next={...ctx,p:preview,frame:fitted};
         prepare(next);
         const gap=$('#g-gap-'+key);
         if(gap&&next.tire)gap.innerHTML=reading(next.tire.rows[key]);
         if(!c.viewer)return;
         const markers=G.referenceMarks(next);
         const visibleIds=ctx.scan.visible.filter(x=>!s.hiddenTemp?.has(x.id)).map(x=>x.id);
         if(!next.tire)c.viewer.sync(G.offsets(c.model,preview,true),null,null,0,!!p.build.badgeArtwork);
         c.viewer.assist({front:p.build.front,markers,throughGlass:s.glass,...scene(next,visibleIds),isolate:s.solo,ids:s.group==='body'?[]:ctx.ids});
       });
     }
     listen(slider,live,'oninput');
     listen(input,live,'oninput');
     listen(slider,()=>c.draw(),'onpointercancel');
     listen(slider,el=>requestAnimationFrame(()=>{
       if(el.isConnected&&el.valueAsNumber===value(ctx,key))c.draw();
     }),'onpointerup');
   }
 }
 V.calibration={panel,wire,action,place,marks,prepare,scene,hud,size,rays};
})();
