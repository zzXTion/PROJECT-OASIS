(()=>{
 'use strict';
 const V=globalThis.VW,C=V.compiler,{esc}=V.ui;
 function lines(rows,convert){
   return rows.map(({origin,forward})=>[convert(origin),convert(origin.map((v,i)=>v+.85*forward[i]))]);
 }
 function rays(ctx,build=ctx.p.build){
   const {rig,frame,c,s,step,scan}=ctx;
   if(step!=='lights'||s.tools||!frame||!C.beams?.editable(rig,build)||!C.beams.active(rig,build))return [];
   try{
     return lines(C.beams.plan(rig,build,frame,c.model,scan.production?.edits||ctx.p.edits),
       point=>V.guideFit.sourcePoint(frame,point));
   }catch{return []}
 }
 function panel(ctx){
   const {p,rig,frame,s,c,scan}=ctx,b=p.build;
   if(C.beamUnsupported?.has(p.id))return '<p class="g-small">此车型没有通过核对的远景灯组。</p>';
   if(!frame||!C.beams?.editable(rig,b))return '';
   const active=C.beams.active(rig,b),forced=C.beams.active(rig,{fixedHeadlights:b.fixedHeadlights});
   const enabled=forced?'':('<label class="g-check"><input type="checkbox" id="g-beam-enable" '+(active?'checked':'')+'>按灯面校准前灯光束</label>');
   if(!active)return enabled+'<p class="g-small">前灯光束保留原车位置。请在车灯步骤核对灯面和左右出光点。</p>';
   const picking=s.picking==='beam',aim=b.beamAim||{pitch:0,yaw:0};
   const slider=(key,label)=>'<label class="g-density">'+label+'<input type="range" min="-20" max="20" step="0.5" value="'+aim[key]+'" id="g-beam-'+key+'"><output>'+aim[key]+'°</output></label>';
   let message;
   try{
     const rows=C.beams.plan(rig,b,frame,c.model,scan.production?.edits||p.edits);
     const origin=row=>({manual:'手动取点',surface:'贴合灯面',stock:'参考车位置'})[row?.from||'stock'];
     message=['l','r'].map(s=>(s==='l'?'左灯':'右灯')+' · '+origin(rows.find(r=>r.name==='headlight_'+s))).join('　');
     if(!rows.length||rows.some(r=>r.from==='stock'))message+='。仍有原车光束，请在车头取点或指定前灯面。';
   }catch(err){message=err.message}
   const side=s.lastBeamSide&&b.beamOrigins?.[s.lastBeamSide]?s.lastBeamSide:Object.keys(b.beamOrigins||{})[0];
   return enabled+'<details id="g-beams" class="g-axis-panel" '+(picking||s.beamOpen!==false?'open':'')+'><summary>前灯光束</summary>'+
     '<p class="g-small">'+esc(message)+'</p>'+
     '<div class="g-row"><button class="button '+(picking?'primary':'g-option')+'" type="button" id="g-beam-pick">'+
     (picking?'取消选点':'在车头取点')+'</button>'+
     (side?'<button class="button g-option" type="button" id="g-beam-mirror">'+(side==='l'?'镜像到右灯':'镜像到左灯')+'</button>':'')+'</div>'+
     '<p class="g-small">'+(picking?'点选左灯或右灯的出光中心，工坊会识别左右。':'蓝色箭头显示出光方向。正值向上或向外，负值向下或向内。')+'</p>'+
     slider('pitch','上下角度')+slider('yaw','左右张角')+
     '<button type="button" class="button g-link" id="g-beam-reset">恢复自动出光点和水平朝向</button>'+
     (p.route==='addon'?'':'<p class="g-small">'+(C.beamSources?.has(p.id)?
       '在工坊独立试车配置安装时同步替换车的远景投射。':'替换车的远景投射仍由原车控制。')+'</p>')+'</details>';
 }
 function clear(b){delete b.beamAim;delete b.beamOrigins}
 function place(ctx,point,change){
   const {s,frame,step,rig,p}=ctx;
   if(step!=='lights'||!frame||!C.beams.editable(rig,p.build))return;
   const xyz=C.steering.fromSource(frame,point),side=xyz[0]<0?'l':'r';
   if(xyz[1]<=0||Math.abs(xyz[0])<.01||xyz.some((v,i)=>Math.abs(v)>(i===1?8:4)))throw Error('请把出光点放在车头对应侧的灯面上。');
   s.picking=false;s.lastBeamSide=side;
   change(q=>{(q.build.beamOrigins??={})[side]=point.slice()});
   ctx.c.draw();
 }
 function wire(ctx,listen,change){
   if(ctx.step!=='lights')return;
   const {s,p,c,frame}=ctx;
   const cancel=()=>{if(s.picking==='beam')s.picking=false};
   listen('#g-fixedHeadlights',el=>{
     cancel();
     change(q=>{q.build.fixedHeadlights=el.checked;if(!el.checked)clear(q.build)});
   });
   listen('#g-beams',el=>{
     if(!el.isConnected)return;
     s.beamOpen=el.open;
     if(!el.open&&s.picking==='beam'){cancel();c.draw()}
   },'ontoggle');
   listen('#g-beam-enable',el=>{
     cancel();s.beamOpen=true;
     change(q=>{
       if(el.checked){delete q.build.autoBeams;q.build.beamAim={pitch:0,yaw:0}}
       else{clear(q.build);q.build.autoBeams=false}
     });
   });
   listen('#g-beam-pick',()=>{
     s.picking=s.picking==='beam'?false:'beam';s.box=false;s.solo=false;s.beamOpen=true;
     c.draw();
   },'onclick');
   listen('#g-beam-reset',()=>{
     cancel();s.lastBeamSide=null;
     change(q=>{clear(q.build);q.build.beamAim={pitch:0,yaw:0}});
     c.draw();
   },'onclick');
   listen('#g-beam-mirror',()=>{
     const side=p.build.beamOrigins?.[s.lastBeamSide]?s.lastBeamSide:Object.keys(p.build.beamOrigins)[0];
     const xyz=C.steering.fromSource(frame,p.build.beamOrigins[side]);
     xyz[0]*=-1;cancel();
     change(q=>{q.build.beamOrigins[side==='l'?'r':'l']=V.guideFit.sourcePoint(frame,xyz)});
   },'onclick');
   for(const key of ['pitch','yaw']){
     const aim=el=>({pitch:0,yaw:0,...p.build.beamAim,[key]:el.valueAsNumber});
     listen('#g-beam-'+key,el=>{
       el.nextElementSibling.textContent=el.value+'°';
       c.viewer?.previewRays?.(rays(ctx,{...p.build,beamAim:aim(el)}));
     },'oninput');
     listen('#g-beam-'+key,el=>change(q=>{q.build.beamAim=aim(el)}));
   }
 }
 function proof(rows){
   return lines(rows,([x,y,z])=>[x,z,-y]);
 }
 V.beamUI={rays,panel,wire,place,proof};
})();
