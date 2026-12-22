// Assembly names are editor metadata. Physical motion is always stored on
// each selected output primitive, never inferred from a group's display name.
(()=>{
 'use strict';
 const V=globalThis.VW,M=V.model;
 const flip={leftDoor:'rightDoor',rightDoor:'leftDoor',leftMirror:'rightMirror',rightMirror:'leftMirror'};
 const opposite=k=>flip[k]||(/^左|^右/.test(k)?(k[0]==='左'?'右':'左')+k.slice(1):k);
 function assign(q,model,ids,key,label,rig){
   const byId=new Map(model.parts.map(part=>[part.id,part])),chosen=new Set(ids);
   const member=V.members.stepOf(key),motion=Object.hasOwn(V.guideFit.follow,key);
   if(!ids.length||chosen.size!==ids.length)throw Error('请重新选择分件。');
   if(rig&&((motion&&key!=='body'&&!V.compiler.attachmentInfo(rig,key).supported)||
       (member&&!V.members.socket(key,rig.bones))))throw Error('所选参考车没有对应位置。请改选跟随对象或更换参考车。');
   for(const id of ids){
     const part=byId.get(id);
     if(!part||q.edits[id]?.hidden||q.edits[id]?.noPlate)throw Error('请先恢复已停用的部件。');
     if(!q.build.includeWheels&&V.guideFit.wheel(part,q))throw Error('车轮正在用于定位。请在车轮步骤选择源轮组，或移除选中的轮胎。');
     if(key==='keep')continue;
     const e=q.edits[id]??={};
     if(member){
       delete e.attach;
       V.members.assign(q,id,key);
     }else if(motion){
       e.attach=key;delete e.windowMode;delete e.glassBinding;
       if(key==='wing')delete q.build.wingFixed;
     }else if(key==='moving'){
       if(rig&&!['window_lf','window_rf'].every(name=>rig.bones.some(b=>b.name===name)))throw Error('这辆底车没有完整的独立侧窗位置，请改为随门固定。');
       V.members.assign(q,id,'');delete e.member;delete e.attach;
       e.role='玻璃';e.windowMode='moving';
     }else if(key==='paint'){
       if(!M.paintRoles.includes(V.members.role(part,e)))throw Error('选区包含玻璃、内饰或其他非漆面。请先移除这些区域。');
       e.paintable=true;
     }else if(key==='omit')e.hidden=true;
     else throw Error('请选择组合用途。');
   }
   const sets=(q.sets||[]).map(s=>({...s,ids:s.ids.filter(id=>!chosen.has(id))})).filter(s=>s.ids.length);
   if(key!=='omit')sets.push({label,ids:ids.slice()});
   q.sets=sets;
   M.cuts.validate(q);
 }
 M.assembly={assign,opposite};
})();
