// Direct manipulation commands. Every durable action goes through project.store.
(() => {
 'use strict';
 const V=globalThis.VW,M=V.members,G=V.guideFit, {toast}=V.ui;
 const managed=step=>Object.hasOwn(M.groups,step);
 function center({p,scan,ids}){
   const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
   for(const id of ids){
     const part=scan.by.get(id),e=p.edits[id],offset=G.sum(e?.offset,p.build.bodyOffset);
     const a=e?.tilt?M.rotate(part.positions.slice(),e.tilt):part.positions;
     for(let j=0;j<a.length;j++){
       const i=j%3,v=a[j]+offset[i];
       lo[i]=Math.min(lo[i],v);hi[i]=Math.max(hi[i],v);
     }
   }
   if(!ids.length)throw Error('请先选中要调整的零件。');
   return lo.map((n,i)=>(n+hi[i])/2);
 }
 function create(c,state,change,move){
   function edit(input,mode){
     const {s,p,step,scan,ids,rig}=state(),selected=new Set(ids);
     const list=[...new Set(input)].filter(id=>{
       const a=scan.by.get(id);
       return a&&!scan.wheel(a)&&!p.edits[id]?.noPlate;
     });
     if(!list.length)return toast('没有可编辑的分件。请检查视角或重新选择。');
     if(mode==='split')return split([list[0]]);
     if(mode==='move')return toast('拖动橙色零件或圆点移动整组。需要换成员时切到「编辑成员」。');
     const edits=[];
     for(const id of list){
       const x=scan.by.get(id),on=selected.has(id);
       if(step==='paint'&&!V.model.paintRoles.includes(scan.role(x)))continue;
       const add=mode==='add'||mode!=='remove'&&!on;
       if(on!==add)edits.push([id,add]);
     }
     if(!edits.length)return toast(step==='paint'?'没有可更改的漆面。素材分类有误时，可在「更多工具」中更改。':'这些分件已处于目标状态。');
     if(step!=='paint'&&rig&&!M.socket(s.group,rig.bones)&&edits.some(([id,add])=>add))
       return toast('底车缺少该位置。请换一组，或在活动部件中指定跟随对象。',true);
     s.single=list.length===1?list[0]:null;
     const reassign=edits.filter(([id,add])=>add&&(p.edits[id]?.attach||p.edits[id]?.member&&p.edits[id].member!==s.group));
     if(step!=='paint'&&reassign.length&&!confirm('将 '+reassign.length+' 个分件从原来的绑定转到「'+s.group+'」。继续吗？'))return;
     change(q=>{
       for(const [id,add] of edits){
         if(step==='paint'){(q.edits[id]??={}).paintable=add;continue}
         const previous=M.stepOf(q.edits[id]?.member);
         if(previous&&previous!==step)V.guideData.invalidate(q,previous);
         const parent=step==='plate'&&q.build.plates?.[s.group==='后牌'?'rear':'front']?.model&&
           ids.map(i=>q.edits[i]?.attach).find(Boolean);
         M.assign(q,id,add?s.group:'');
         if(add&&parent)q.edits[id].attach=parent;
         if(!add)q.edits[id].detachedFrom=step;
       }
     });
     if(list.length>1)toast('已更新 '+edits.length+' 个分件'+(list.length>edits.length?'，其余保持原样':'')+'。');
   }
   function split(input){
     const {s,p,scan}=state();
     if(!input.length||input.some(id=>scan.by.get(id)?.sourceId))return toast('这块表面已经是独立的连通区域。');
     const splits=[...(p.splits||[]),...input],sources=new Set(input);
     if(p.sets?.some(g=>g.ids.some(id=>sources.has(id))))return toast('请用左侧「拆组」继续拆分已有组合。');
     const model=V.members.expand({...p,splits},c.model),pieces=model.parts.filter(a=>sources.has(a.sourceId));
     if(pieces.length<2)return toast('这个零件的三角面相连，无法分成独立区域。没有切开表面。');
     if(model.parts.length>1024)return toast('拆分后会超出游戏编译分件上限，已保留原件。',true);
     c.store.commit(q=>{
       q.splits=splits;
       for(const part of pieces)if(q.edits[part.sourceId])q.edits[part.id]=structuredClone(q.edits[part.sourceId]);
       for(const id of input)delete q.edits[id];
       for(const step of ['lights','seat','paint','motion','plate'])V.guideData.invalidate(q,step);
     });
     s.mode='toggle';s.single=null;
     c.model=model;c.viewer?.load(model);c.draw();c.viewer?.focusParts([],s.view);
     toast('已分为 '+pieces.length+' 块独立区域。可按 Ctrl+Z 合并回原件。');
   }
   function mark(q,ids,group){
     for(const id of ids){
       const follow=q.edits[id]?.attach;
       M.assign(q,id,group);
       if(follow)q.edits[id].attach=follow;
     }
   }
   function pivot(pt){
     const {ids,s}=state();
     if(!ids.length)return;
     s.picking=false;
     change(q=>{
       mark(q,ids,'方向盘');
       for(const id of ids)delete q.edits[id].attach;
       M.clearSteering(q.build);
       q.build.steeringPivot=pt;
       V.guideData.invalidate(q,'motion');
     });
     toast('已设置方向盘旋转中心，模型保持原位。制作时将检查底车结构。');
   }
   function place(pt,surfaceId){
     const ctx=state(),{ids,s}=ctx;
     if(surfaceId&&V.plateUI?.placeModel(ctx,pt,change,surfaceId))return;
     s.picking=false;
     const origin=center(state());
     move(ids,pt.map((x,i)=>x-origin[i]));
   }
   function tilt(degrees){
     const {ids,p,scan,s}=state(),point=center(state());
     const axis=Math.abs(scan.axes[0])-1;
     change(q=>{
       mark(q,ids,s.group);
       for(const id of ids){
         const e=q.edits[id],offset=G.sum(p.edits[id]?.offset,p.build.bodyOffset);
         if(!degrees)delete e.tilt;
         else e.tilt={degrees,axis,pivot:e.tilt?.pivot||point.map((v,i)=>v-offset[i])};
       }
     });
   }
   function action(op,key){
     const ctx=state(),{s,step,ids,scan,rig,p}=ctx;
     switch(op){
       case 'splitWindows':return split(V.windows.detect(c.model,ctx.p.build.front).splits.filter(id=>ctx.scan.by.has(id)));
       case 'splitSides':return split(ctx.candidates);
       case 'mode':s.mode=key;s.box=false;s.picking=false;s.axisEdit=null;if(key==='move')s.sweep=0;return c.draw();
       case 'box':s.box=!s.box;s.picking=false;if(!['add','remove'].includes(s.mode))s.mode='add';return c.draw();
       case 'solo':s.solo=!s.solo;s.cabin=false;return c.draw();
       case 'glass':s.glass=!s.glass;return c.draw();
       case 'cabin':s.cabin=!s.cabin;s.solo=false;return c.draw();
       case 'platePart':return change(q=>{
         if(step!=='plate'||!ids.includes(key))throw Error('请先选中号牌。');
         mark(q,[key],s.group);
         const part=q.edits[key];
         if(part.noPlate)delete part.noPlate;else part.noPlate=true;
       });
       case 'exclude':return edit([key],'remove');
       case 'piece':return c.viewer?.focusParts([key],step==='seat'?'side':/后|尾/.test(s.group)?'back':'front');
       case 'recognize':
         if(!confirm('恢复此步骤的初始分组和默认绑定？位置调整会保留。车牌步骤还会恢复牌面角度和显示。'))return;
         s.single=null;s.solo=false;
         return change(q=>M.restore(q,step));
       case 'applyMembers':
         if(!ids.length)return;
         if(rig&&!M.socket(s.group,rig.bones))return toast('参考车缺少对应绑定位置。',true);
         return change(q=>{mark(q,ids,s.group);for(const id of ids)delete q.edits[id].attach});
       case 'pivotCenter':return pivot(center(ctx));
       case 'pivotReset':return change(q=>{M.clearSteering(q.build);V.guideData.invalidate(q,'motion')});
       case 'pivotPick':case 'platePick':
         s.picking=s.picking===op?false:op;s.box=false;
         if(op==='platePick')s.solo=false;
         return c.draw();
       case 'plateMount':{
         const node=M.socket(s.group,rig?.bones||[]);
         if(!node||!ctx.frame)throw Error('请先读取有对应安装点的参考车。');
         return place(G.sourcePoint(ctx.frame,node.world.slice(12,15)));
       }
       case 'plateCenter':{
         const i=Math.abs(scan.axes[0])-1,pt=center(ctx);
         pt[i]=ctx.frame?G.sourcePoint(ctx.frame,[0,0,0])[i]:(c.model.bounds[i]+c.model.bounds[i+3])/2;
         return place(pt);
       }
       case 'spacing':{
         const a=scan.axes[1],delta=[0,0,0];
         delta[Math.abs(a)-1]=Number(key)*Math.sign(a)*(s.group==='前牌'?1:-1)/1000/(ctx.frame?.scale[1]||1);
         return move(ids,delta);
       }
       case 'plateOff':
         s.solo=false;s.picking=false;
         return change(q=>{
           mark(q,ids,s.group);
           for(const id of ids)if(key==='hide')q.edits[id].noPlate=true;else delete q.edits[id].noPlate;
         });
       case 'plateParent':
         s.picking=false;
         return change(q=>{
           mark(q,ids,s.group);
           for(const id of ids)if(key==='stock')delete q.edits[id].attach;else q.edits[id].attach=key;
           V.plateUI?.modelMode(ctx,q,key!=='stock');
         });
     }
   }
   return {edit,action,pivot,place,tilt,mark};
 }
 V.memberUI={create,managed,center};
})();
