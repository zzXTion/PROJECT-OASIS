// Each side keeps one vehicle-space centre. Only projections into the editor
// use source units. The editor mesh never enters the model or hit targets.
(()=>{
 'use strict';
 const V=globalThis.VW,C=V.compiler,G=V.guideFit,{btn,toast}=V.ui;
 const side=ctx=>ctx.s.group==='后牌'?'rear':'front';
 const info=ctx=>C.plates?.placement?.(ctx.rig,ctx.p.build,side(ctx));
 const enabled=ctx=>{const slot=info(ctx);return !!slot&&!slot.model};
 const size=ctx=>ctx.rig.plateSpaces?.[ctx.s.group]||[.1615,.0055,.0815];
 const button=(key,text,on=false,cls='g-chip',icon='')=>btn('walk:nativePlate:'+key,text,icon,cls,'aria-pressed="'+on+'"');
 const note=t=>'<p class="g-small">'+t+'</p>';
 const warn=t=>'<p class="g-note caution">'+t+'</p>';
 const targetName=key=>key==='body'?'车身':G.follow[key];
 function surface(ctx,id,resolve){
   const {rig,p,c}=ctx;
   if(!id||!rig)return null;
   resolve??=C.ownerPicker(c.model,p.edits,{front:p.build.front,memberRig:rig,
     rig:p.route==='addon'&&p.donor==='phoenix'?null:rig});
   const key=resolve(id),k=side(ctx),mounts=[k+'Lid',k+'Bumper','body'];
   if(key)return mounts.includes(key)&&C.attachmentInfo(rig,key).supported?key:null;
   // Missing movable parts fall back to chassis in the mesh writer. Never
   // turn such a fallback into an explicit request to fix a plate to it.
   if(mounts.some(name=>ctx.scan.groups?.motion?.[name]?.includes(id)))return null;
   return resolve(id,true)===0?'body':null;
 }
 function hover(ctx,id,resolve){
   const key=surface(ctx,id,resolve);
   return key?'点击后游戏牌跟随'+targetName(key):'仅定位，请手动选择跟随对象。';
 }
 function active(ctx){
   return ctx.ids.filter(id=>{
     const e=ctx.p.edits[id];
     return !e?.noPlate&&!e?.hidden&&!V.translation.placeholder(ctx.scan.by.get(id),e);
   });
 }
 function followPanel(ctx,slot){
   const {rig}=ctx,k=side(ctx),lid=k+'Lid',bumper=k+'Bumper',target=slot.surface;
   const hasLid=C.attachmentInfo(rig,lid).supported,hasBumper=C.attachmentInfo(rig,bumper).supported;
   const owner=target?targetName(target):C.plateOwner(rig,slot.joint)||'原车安装点';
   const current=target&&!C.attachmentInfo(rig,target).supported?
     warn('当前参考车没有'+owner+'，请重新选择跟随对象。'):note('游戏牌跟随'+owner+'。号码由游戏生成。');
   const empty=target===lid&&hasLid&&!ctx.scan.groups.motion[lid]?.length;
   return current+'<div class="g-row g-pair">'+
     (hasLid?button('follow','跟随'+G.follow[lid],target===lid):'')+
     (hasBumper?button('bumper','跟随'+G.follow[bumper],target===bumper):'')+
     button('body','固定车身',target==='body')+button('stock','原车安装点',!target)+'</div>'+
     (!hasLid?note('参考车没有可开启的'+G.follow[lid]+'。'):
       empty?warn('还没有分件跟随'+G.follow[lid]+'。请在「活动部件」中指定盖板。'):'');
 }
 function panel(ctx){
   const {s,p,rig,frame}=ctx,slot=info(ctx);
   if(!rig)return note('读取参考车后，可选择不安装游戏车牌或直接在车上选点。');
   if(!slot)return note('参考车此侧没有独立游戏车牌。要使用游戏号码，请选择有对应牌位的参考车。');
   const {off,position,joint}=slot,pick=s.picking==='nativePlate';
   const toggle='<div class="g-row g-pair">'+button('on','安装游戏牌',!off)+button('off','不安装',off&&!slot.model)+'</div>';
   const extra=button('parts',s.plateParts?'返回游戏车牌':'编辑源模型分件',s.plateParts,'g-link','boxes');
   if(slot.model)return toggle+note('正在使用模型牌，不生成游戏号码。')+
     button('proof','检查车牌跟随',false,'g-option g-fill','box');
   if(off)return toggle+note('这侧不生成游戏车牌，已归入这侧的模型牌也会隐藏。');
   if(!frame)return toggle+note('请先校准车辆朝向和轮位。');
   if(s.plateParts)return toggle+extra;
   const automatic=!p.build.plates?.[side(ctx)]?.position&&(p.build.rearPlateLift&&side(ctx)==='rear'||
     p.build.plateCleanup&&ctx.ids.some(id=>ctx.scan.production?.omitted.includes(id)));
   const inputs=['向右','向前','向上'].map((t,i)=>'<label>'+t+'<input id="gp-pos-'+i+'" type="number" step="1" value="'+Math.round(1000*(position[i]-joint.world[12+i]))+'"></label>').join('');
   return toggle+followPanel(ctx,slot)+'<section class="g-axis-panel">'+
     button('pick',pick?'取消选点':'在车上点选安装位置',pick,(pick?'primary':'g-option')+' g-fill','crosshair')+
     note(pick?'点击盖板、保险杠或车身，同时设置位置和跟随对象。':automatic?'浅色框为参考位置。制作时会自动贴合，点选安装位置可指定准确坐标。':'浅色框显示游戏牌位与尺寸。可单独更改跟随对象。')+
     '<small>相对原位（毫米）</small><div class="cs-pos">'+inputs+'</div>'+
     '<div class="g-row">'+button('in','向内 2 mm')+button('out','向外 2 mm')+button('center','居中')+'</div>'+
     button('snap','贴合车身表面',false,'g-option g-fill')+
     '<div class="g-row between">'+button('view','从侧面看',false,'g-link','eye')+button('reset','恢复原位',false,'g-link','rotate-ccw')+'</div></section>'+
     button('proof','检查游戏牌位与开合',false,'g-option g-fill','box')+extra;
 }
 function set(ctx,change,value,target){
   const k=side(ctx);
   ctx.s.picking=false;ctx.s.box=false;ctx.s.solo=false;ctx.s.plateParts=false;ctx.s.mode='toggle';
   change(q=>{
     const next=q.build.plates??={},edit=next[k]??={};
     if(typeof value==='boolean'){
       delete edit.model;
       if(value)edit.off=true;else delete edit.off;
       if(k==='rear')V.guideData.invalidate(q,'lights');
     }else{
       if(k==='rear')delete q.build.rearPlateLift;
       if(target)edit.surface=target;else if(target===null)delete edit.surface;
       if(value){
         if(!value.every(v=>Number.isFinite(v)&&Math.abs(v)<20))throw Error('车牌安装位置无效。');
         edit.position=value;
       }else delete edit.position;
     }
     if(!Object.keys(edit).length)delete next[k];
     if(!Object.keys(next).length)delete q.build.plates;
     V.guideData.invalidate(q,'fit');
   });
   ctx.c.draw();
 }
 function modelMode(ctx,q,model){
   if(!info(ctx))return;
   const k=side(ctx),settings=q.build.plates??={},edit=settings[k]??={};
   if(model){edit.model=true;delete edit.off}
   else delete edit.model;
   if(!Object.keys(edit).length)delete settings[k];
   if(!Object.keys(settings).length)delete q.build.plates;
   V.guideData.invalidate(q,'motion');
   if(k==='rear')V.guideData.invalidate(q,'lights');
 }
 // Preserve the original primitives, their relative offsets, and any tilt.
 // Resolve the mounting face through the same rig used by the game exporter.
 function attach(ctx,pt,change,key){
   const ids=active(ctx),origin=V.memberUI.center({...ctx,ids});
   const delta=pt?.map((value,i)=>value-origin[i]);
   ctx.s.picking=false;ctx.s.plateParts=true;ctx.s.solo=false;
   change(q=>{
     for(const id of ids){
       V.members.assign(q,id,ctx.s.group);
       const e=q.edits[id];
       e.attach=key;
       if(delta)e.offset=G.sum(e.offset,delta);
     }
     modelMode(ctx,q,true);
   });
   toast('模型牌已跟随'+G.follow[key]+'。可按 Ctrl+Z 撤销。');
 }
 function placeModel(ctx,pt,change,id){
   const key=surface(ctx,id);
   if(!key)return false;
   attach(ctx,pt,change,key);
   return true;
 }
 function nudge(slot,point,n){
   return point.map((v,i)=>v+slot.world[4+i]*n);
 }
 // Find the most protruding triangle inside the actual mounting rectangle.
 // A single centre ray misses lips and trim around recessed plate holders.
 function clearance(ctx,slot,at){
   const {p,scan,frame}=ctx,[w,,h]=size(ctx),m=slot.world;
   const hidden=new Set(scan.production?.omitted);
   let gap=-Infinity;
   for(const part of scan.visible){
     const e=p.edits[part.id]||{};
     if(e.noPlate||hidden.has(part.id)||scan.wheel(part))continue;
     const offset=G.sum(e.offset,p.build.bodyOffset),v=part.positions,f=part.indices;
     const map=frame.axes.map((a,i)=>[Math.abs(a)-1,Math.sign(a)*frame.scale[i],frame.origin[i]-at[i]]);
     const a=new Float64Array(v.length);
     for(let i=0;i<v.length;i+=3){
       const x=(v[i+map[0][0]]+offset[map[0][0]])*map[0][1]+map[0][2];
       const y=(v[i+map[1][0]]+offset[map[1][0]])*map[1][1]+map[1][2];
       const z=(v[i+map[2][0]]+offset[map[2][0]])*map[2][1]+map[2][2];
       for(let j=0;j<3;j++)a[i+j]=x*m[4*j]+y*m[4*j+1]+z*m[4*j+2];
     }
     for(let i=0;i<f.length;i+=3){
       const x=f[i]*3,y=f[i+1]*3,z=f[i+2]*3;
       if(Math.max(a[x+1],a[y+1],a[z+1])<=gap||Math.min(a[x+1],a[y+1],a[z+1])>.45||
         Math.min(a[x],a[y],a[z])>w||Math.max(a[x],a[y],a[z])< -w||
         Math.min(a[x+2],a[y+2],a[z+2])>h||Math.max(a[x+2],a[y+2],a[z+2])< -h)continue;
       let poly=[x,y,z].map(j=>[a[j],a[j+1],a[j+2]]);
       for(const [k,b] of [[0,w],[2,h]])for(const sign of [-1,1]){
         if(!poly.length)break;
         let u=poly.at(-1),d=sign*u[k]-b;
         const out=[];
         for(const t of poly){
           const v=sign*t[k]-b;
           if((d<=0)!==(v<=0))out.push(u.map((n,j)=>n+(t[j]-n)*d/(d-v)));
           if(v<=0)out.push(t);
           u=t;d=v;
         }
         poly=out;
       }
       for(const t of poly)if(t[1]<=.45&&t[1]>=-.45)gap=Math.max(gap,t[1]);
     }
   }
   return gap;
 }
 function place(ctx,pt,change,id,resolve){
   const slot=info(ctx);if(!slot||slot.off||!ctx.frame||ctx.step!=='plate')return;
   const at=C.steering.fromSource(ctx.frame,pt);
   if((side(ctx)==='rear'?-1:1)*at[1]<0)throw Error('请在当前车牌所在的一端选点。');
   const target=surface(ctx,id,resolve);
   snap(ctx,slot,at,change,target||undefined);
   if(id)toast(target?'游戏牌跟随'+targetName(target)+'。可按 Ctrl+Z 撤销。':'只调整了位置。请手动确认跟随对象。',!target);
 }
 function snap(ctx,slot,at,change,target){
   const gap=clearance(ctx,slot,at);
   if(!Number.isFinite(gap))throw Error('附近没有可贴合的车身表面。');
   set(ctx,change,nudge(slot,at,size(ctx)[1]+.002+gap),target);
 }
 function action(ctx,k,change,camera){
   const slot=info(ctx),{s,c}=ctx;
   if(!slot||ctx.step!=='plate')return;
   const pick=s.picking==='nativePlate';
   s.picking=false;s.box=false;s.solo=false;
   if(k==='off'||k==='on')return set(ctx,change,k==='off');
   if(k==='proof')return V.proof.prepare(c,'plate');
   if(slot.off)return;
   const targets={follow:side(ctx)+'Lid',bumper:side(ctx)+'Bumper',body:'body',stock:null};
   if(Object.hasOwn(targets,k)){
     const key=targets[k];
     if(key&&!C.attachmentInfo(ctx.rig,key).supported)throw Error('请重新选择跟随对象或参考车。');
     if(key===(slot.surface??null))return c.draw();
     return set(ctx,change,slot.position,key);
   }
   if(k==='parts'){s.plateParts=!s.plateParts;s.mode='toggle';return c.draw()}
   if(k==='view'){c.draw();return camera('side')}
   if(k==='snap')return snap(ctx,slot,slot.position,change);
   if(k==='pick'){s.picking=pick?false:'nativePlate';s.cabin=false;return c.draw()}
   if(k==='reset')return set(ctx,change,slot.joint.world.slice(12,15),null);
   if(k==='center')return set(ctx,change,[0,...slot.position.slice(1)]);
   if(k==='in'||k==='out')return set(ctx,change,nudge(slot,slot.position,k==='out'?.002:-.002));
 }
 function wire(ctx,listen,change){
   if(ctx.step!=='plate'||ctx.s.tools)return;
   for(let i=0;i<3;i++)listen('#gp-pos-'+i,el=>{
     const slot=info(ctx),pos=slot.position.slice();
     if(!Number.isInteger(el.valueAsNumber)){ctx.c.draw();throw Error('请输入整数毫米。')}
     pos[i]=slot.joint.world[12+i]+el.valueAsNumber/1000;
     set(ctx,change,pos);
     document.getElementById(el.id)?.focus({preventScroll:true});
   });
 }
 function guard(ctx){
   if(!enabled(ctx)||ctx.s.plateParts)return false;
   toast(info(ctx).off?'这侧未安装车牌。':'请先点「在车上点选安装位置」。');return true;
 }
 function preview(ctx){
   if(ctx.step!=='plate'||ctx.s.tools||ctx.s.plateParts||ctx.s.picking||!ctx.frame)return;
   const slot=info(ctx);
   if(!slot||slot.off)return;
   return {world:slot.world,space:size(ctx),frame:ctx.frame};
 }
 function overlay(scene,group,data){
   if(!data)return;
   const T=THREE,{frame,world,space}=data;
   const geom=new T.BoxGeometry(...space.map(v=>v*2)),attr=geom.attributes.position;
   for(let i=0;i<attr.count;i++){
     const a=C.hinges.math.apply([attr.getX(i),attr.getY(i),attr.getZ(i)],world);
     attr.setXYZ(i,...(data.local?data.local(a):G.sourcePoint(frame,a)));
   }
   const mat=new T.MeshBasicMaterial({color:0xffefc8,side:T.DoubleSide,toneMapped:false});
   const mesh=new T.Mesh(geom,mat),edge=new T.EdgesGeometry(geom);
   const line=new T.LineBasicMaterial({color:0xf05c25,depthTest:false,transparent:true,toneMapped:false});
   const outline=new T.LineSegments(edge,line);outline.renderOrder=950;mesh.add(outline);
   mesh.position.copy(group.position);mesh.scale.copy(group.scale);scene.add(mesh);
   return ()=>{scene.remove(mesh);for(const x of [geom,edge,mat,line])x.dispose()};
 }
 V.plateUI={enabled,panel,action,wire,place,placeModel,modelMode,hover,guard,preview,overlay};
})();
