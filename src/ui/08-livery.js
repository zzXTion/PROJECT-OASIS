(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,P=C.coating,{btn,esc,$,toast,pick}=V.ui;
 const button=(op,label,on=false,glyph='',cls='g-chip',off=false)=>btn('walk:ink:'+op,label,glyph,cls,
   'aria-pressed="'+on+'"'+(off?' disabled':''));
 const range=(id,name,value,min,max,suffix)=>`<label class="ink-range">${name}<input type="range" id="g-ink-${id}" min="${min}" max="${max}" value="${value}" aria-label="${name}"><output>${value}${suffix}</output></label>`;
 const tools=(...choices)=>'<div class="ink-row">'+choices.join('')+'</div>';
 const get=ctx=>ctx.p.build.livery||P.defaults('native');
 const imageLayer=data=>({...P.defaults('image'),image:data,scale:.32,y:.14});
 function prepare(ctx){
   const {p,s,step,c}=ctx;
   if(!p.build.liveryProjection||!c.model)return;
   const layer=get(ctx),editing=step==='paint'&&!s.tools,custom=P.custom(layer);
   if(!editing&&!custom)return;
   try{
     const frame=ctx.frame||C.fitFrame(c.model,p.edits,{front:p.build.front});
     const {map}=P.projection(c.model,p,frame);
     if(!map)throw Error('没有可以展开的车身表面，请先指定漆面。');
     const mode=editing?(s.inkMode||(custom?'drag':'range')):'view';
     const proof=editing&&s.inkProof!=='art'?s.inkProof||(custom?'':'lines'):'';
     ctx.coating={layer,map,proof,frame,mode,edit:editing&&mode!=='range'};
   }catch(e){ctx.coatingError=e.message}
 }
 function panel(ctx){
   const {p,s,coating:d,coatingError,scan}=ctx;
   if(!p.build.liveryProjection)return '';
   const l=get(ctx),{pattern}=l,custom=P.custom(l),mode=d?.mode||'range',proof=d?.proof;
   const test=proof?'<div class="ink-note">检查图仅用于找拉伸和错位，制作时自动移除。</div>':'';
   const info=custom?'将写入三档模型':'仅写入涂装坐标，图案由底车决定';
   const options=[['sides','侧拉花'],['stripe','双条纹'],['image',l.image?'我的图片':'导入图片'],['native','只写坐标']];
   return '<div class="g-ink">'+
     (coatingError?'<p class="g-note caution">'+esc(coatingError)+'</p>':'')+
     '<div class="ink-head"><b>车身图案</b><small>'+info+'</small></div>'+
     tools(...options.map(([k,v])=>button(k,v,k===pattern)))+
     (pattern==='image'?tools(button('import','换图',false,'images','g-link'),button('full','铺满车身',!!l.fill),button('hood','放到车头'),button('place','点选位置',mode==='place'))+
       '<p class="ink-note">图片透明度低于 50% 的区域保留车漆，其余按实色写入。</p>':
       custom?'<label class="ink-colour"><input type="color" aria-label="图案颜色" id="g-ink-color" value="'+esc(l.color)+'">图案颜色 <span>'+esc(l.color.toUpperCase())+'</span></label>':'')+
     (d?tools(button('drag',custom?'拖动图案':'查看车身',mode==='drag'),button('local','局部校正',mode==='local'),button('range','选漆面 · '+scan.paint.length,mode==='range')):'')+
     (mode==='range'?'':mode==='place'?'<p class="ink-note">点一下任意漆面，将图案中心放到那里。可先旋转到车身另一侧。</p>':mode==='local'?
       '<p class="ink-note">从歪斜处拖到目标位置。附近图案会平滑移动，远处保持原位。</p>'+
       range('radius','影响范围',Math.round((s.inkRadius||.14)*100),3,35,'%')+
       tools(button('unwarp','撤销上一处',false,'undo-2','g-link',!l.warps.length),button('resetwarp','清除校正 · '+l.warps.length,false,'rotate-ccw','g-link',!l.warps.length)):
       custom?'<p class="ink-note">在漆面上拖动。滚轮缩放，Shift + 滚轮旋转。拖动空白处环视。</p>'+
         range('scale','大小',Math.round(l.scale*100),5,600,'%')+
         range('angle','旋转',Math.round(l.angle),-180,180,'°'):'')+
     (mode!=='range'?'<div class="ink-head"><b>查看效果</b>'+button('reset','恢复初始位置',false,'rotate-ccw','g-link')+'</div>'+
       tools(button('art',custom?'实际图案':'原车漆面',!proof),button('lines','校准线',proof==='lines'),button('grid','棋盘格',proof==='grid'))+test:'')+
     (!ctx.frame?'<p class="ink-note">当前按源车估算。请先在车轮步骤读取底车再核对位置。</p>':'')+
     '</div>';
 }
 function commit(ctx,l){
   ctx.c.change(q=>{q.build.livery=l;q.build.liveryProjection=true;V.guideData.invalidate(q,'paint')});
 }
 function wire(ctx){
   if(!ctx.coating||ctx.step!=='paint'||ctx.s.tools)return;
   const {c,s}=ctx,layer=get(ctx);
   for(const key of ['scale','angle','radius','color']){
     const el=$('#g-ink-'+key);if(!el)continue;
     const updated=()=>({...layer,[key]:key==='color'?el.value:el.valueAsNumber/(key==='angle'?1:100)});
     el.oninput=()=>{
       el.nextElementSibling.textContent=el.value.toUpperCase()+({scale:'%',angle:'°',radius:'%',color:''})[key];
       if(key==='radius')s.inkRadius=el.valueAsNumber/100;
       else c.viewer?.paintLayer(updated(),true);
     };
     el.onchange=()=>{if(key!=='radius')commit(ctx,updated())};
     el.onblur=()=>{if(el.isConnected&&key!=='radius')c.viewer?.paintLayer(get(ctx))};
   }
 }
 function assist(ctx){
   const {coating:d,s,c}=ctx;
   if(!d)return {};
   const {layer,map,mode}=d,local=mode==='local';
   const response={coating:d,liveryProjection:true,liveryFrame:d.frame};
   if(!d.edit)return response;
   const didMove=(start,end)=>P.move(layer,start,end,s.inkRadius||.14,map.width/map.length);
   const gesture={layer,local,aspect:map.width/map.length,uvAttribute:local?'vwLiveryBase':'vwLivery',
     onPreview:l=>c.viewer.paintLayer(l,l!==layer),onCommit:l=>commit(ctx,l),
     onWarpPreview:(a,b)=>c.viewer.paintLayer(didMove(a,b)),
     onWarpCommit:(a,b)=>{
       if(layer.warps.length>=24){toast('已使用 24 处校正。可撤销一处后继续。',true);return false}
       commit(ctx,didMove(a,b));
     }};
   if(!P.custom(layer)&&!local)delete gesture.onCommit;
   if(mode==='place')gesture.onPlace=([x,y])=>{s.inkMode='drag';commit(ctx,{...layer,x,y})};
   return {...response,liveryGesture:gesture,onBox:null,handles:[],movable:[]};
 }
 function action(ctx,op){
   const {c,s,p}=ctx,l=get(ctx);
   const select=()=>{s.inkMode='drag';s.inkProof='';s.box=false;s.mode='toggle'};
   if(op==='project'||op==='plain'){
     select();
     return c.change(q=>{
       q.build.liveryProjection=op==='project';
       if(op==='plain'&&p.build.liveryProjection&&!q.build.livery)q.build.livery=P.defaults('native');
       if(op==='project'&&!p.build.liveryProjection&&!q.build.livery)q.build.livery=P.defaults('sides');
       V.guideData.invalidate(q,'paint');
     });
   }
   if(op==='import'||op==='image'&&!l.image){
     return pick('.png,.jpg,.jpeg,.webp',async f=>{
       const {data,w,h,reduced}=await P.importImage(f);
       if(c.store.data!==p)throw Error('工程已切换，请重新选择图片。');
       select();commit(ctx,imageLayer(data));
       toast('已导入 '+w+' × '+h+(reduced?'，已缩小并保存到工程。':'，可在车上拖动。'));
     });
   }
   if(['image','sides','stripe','native'].includes(op)){
     select();
     if(op===l.pattern)return c.draw();
     const layer={...P.defaults(op),color:l.color};
     if(l.image)layer.image=l.image;
     return commit(ctx,layer);
   }
   if(['range','drag','local','place'].includes(op)){
     if(op==='place')s.inkProof='';
     s.box=false;s.mode='toggle';s.inkMode=op;return c.draw();
   }
   if(['lines','grid','art'].includes(op)){
     s.inkProof=op==='art'?'art':op;return c.draw();
   }
   if(op==='resetwarp'||op==='unwarp')return commit(ctx,{...l,warps:op==='unwarp'?l.warps.slice(0,-1):[]});
   if(['reset','full','hood'].includes(op)){
     select();
     const hood=op==='hood';
     return commit(ctx,{...l,x:.5,y:hood?.14:.5,scale:hood?.32:1,angle:0,fill:op==='full',warps:[]});
   }
 }
 V.coatingUI={panel,assist,action,wire,prepare,imageLayer};
})();
