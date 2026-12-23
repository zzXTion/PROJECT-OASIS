// Shared capabilities for local MCP and the user's chosen chat provider.
// No filesystem, Javascript evaluation, arbitrary bridge or input dispatch.
(()=>{
 'use strict';
 const V=globalThis.VW,C=V.compiler;
 const sessions=new WeakMap();
 function revision(c){
   if(!sessions.has(c.store))sessions.set(c.store,crypto.randomUUID());
   return sessions.get(c.store)+'-'+c.store.generation;
 }
 const text={type:'string'},choice=(...values)=>({...text,enum:values});
 const start={type:'integer',minimum:0,maximum:10000000};
 const page={offset:start,limit:{type:'integer',minimum:1,maximum:60}};
 const ids={type:'array',items:text,maxItems:60};
 const op={type:'object',properties:{type:text},required:['type'],additionalProperties:true};
 const tools=[];
 function tool(name,description,properties={},required=[]){
   tools.push({name:'vishva_'+name,description,inputSchema:{type:'object',properties,required,additionalProperties:false}});
 }
 tool('project','Start here. Read revision, settings, selection, undo and guide. After show native, page through the selected tier’s UV channels here.',page);
 tool('messages','Read recent messages addressed explicitly to the external assistant, or post a reply visible in the workshop. Excludes provider chat and credentials.',{reply:text});
 tool('actions','Read the edit vocabulary, supported values, units, examples, tuning limits and workflow before making changes.');
 tool('parts','Page through source parts with ids, bounds, effective roles, materials and manual bindings. Filter by query or ids.',{...page,query:text,ids});
 tool('geometry','Read indexed triangles with source positions, normals and UVs of one part, for precise picking and component cuts.',{...page,id:text},['id']);
 tool('groups','Inspect detected groups, assignments, splits, and user-created sets. Filter by guide step.',{step:choice(...V.guideData.steps)});
 tool('references','Rank donors by the actual geometry. Set all=true to include the full sound/vehicle catalog. Never switches automatically.',{...page,query:text,all:{type:'boolean'}});
 tool('rig','Read donor or compiled skeleton, cabin clearance, axis frame, and physical wheel centers. XYZ vehicle coordinates are metres, right/forward/up.',{...page,query:text,source:choice('reference','compiled')});
 tool('render','Get a PNG view of the current vehicle. Use source=compiled after build. No desktop screenshot. Optional ids focus source parts.',{source:choice('editor','compiled'),view:choice('current','editor','front','side','back','top','cockpit'),ids});
 tool('edit','Apply ONE undoable edit from vishva_actions to current project. Use the latest revision token. May require user approval. Re-read after a user edit.',{revision:text,op},['revision','op']);
 tool('history','Undo or redo the most recent project change using the editor history. This may include human edits. User approval required.',{revision:text,direction:choice('undo','redo')},['revision','direction']);
 tool('build','Compile all game tiers, read them back and cache the candidate in Finished Preview. Does not replace files or install. Returns warnings and game-space measurements.',{revision:text},['revision']);
 tool('inspect','Inspect a compiled tier, its coverage, real mounts, beams, and seat positions. Use query to filter by source part ID or joint. No game launch.',{tier:choice('hi','mid','base'),layer:start,...page,query:text});
 tool('observe','Read locally recorded driving measurements for this vehicle only, without raw logs or file paths. Requires user approval.');
 tool('export','Prepare an export via the real workshop exporter. User confirms local download. For vehicle packages and native assets, build first. No path argument or installation.',{revision:text,format:choice('project','source','report','tune','kit','native','vicar')},['revision','format']);
 tool('show','Show a guide step, preview or editor workspace. For native UV edits select a tier and layer of an existing project file. No path access.',{revision:text,page:choice(...V.guideData.steps,'parts','surface','vehicle','compile','native','handling','verify','trials','export','proof'),tier:choice('hi','mid','base'),layer:start,mode:choice('result','motion','lamps','damage','windows','mounts','cabin','plate')},['revision','page']);
 const requireOk=(ok,why)=>{if(!ok)throw Error(why)};
 function validate(name,args){
   const t=tools.find(t=>t.name===name);
   requireOk(t&&args&&Object.getPrototypeOf(args)===Object.prototype&&JSON.stringify(args).length<=150000,'Invalid workshop request');
   const schema=t.inputSchema;
   for(const k of schema.required)requireOk(Object.hasOwn(args,k),'Required: '+k);
   for(const [k,v] of Object.entries(args)){
     requireOk(Object.hasOwn(schema.properties,k),'Unknown field: '+k);
     const s=schema.properties[k];
     requireOk(s.type==='array'?Array.isArray(v)&&v.length<=s.maxItems&&v.every(x=>typeof x==='string'&&x.length<=256):
       s.type==='integer'?Number.isInteger(v)&&v>=s.minimum&&v<=s.maximum:
       s.type==='object'?v&&Object.getPrototypeOf(v)===Object.prototype&&typeof v.type==='string':
       typeof v===s.type&&(!s.enum||s.enum.includes(v))&&(s.type!=='string'||v.length<=256),'Invalid field: '+k);
   }
   return name.slice(7);
 }
 const limited=(s,n=120)=>String(s||'').slice(0,n);
 const matches=(q,...s)=>!q||s.join(' ').toLowerCase().includes(q.toLowerCase());
 function slice(list,a){
   const i=a.offset??0,items=list.slice(i,i+(a.limit??25));
   return {total:list.length,offset:i,items,next:i+items.length<list.length?i+items.length:null};
 }
 const compact=(v,limit=12000)=>JSON.stringify(v??null).length<=limit?v:{omitted:true};
 const settings=p=>Object.fromEntries(Object.entries(p.build).map(([k,v])=>[k,k==='livery'&&v?
   {...Object.fromEntries(Object.entries(v).filter(([key,x])=>key!=='image'&&JSON.stringify(x).length<2048))}:compact(v)]));
 function project(c,a={}){
   const p=c.store.data,ctx=c.guide.context;
   return {revision:revision(c),id:p.id,name:limited(p.name),version:p.version,route:p.route,donor:p.donor,
     step:p.guide?.step,tab:c.tab,selection:(ctx?.ids||[c.selected].filter(Boolean)).slice(0,60),guide:p.guide,
     native:c.active&&{file:c.active.file.name,layer:c.active.level,selected:c.selected,
       draws:slice(c.active.report.draws.map(d=>({draw:d.index,channels:d.channels,id:c.active.model.parts[d.partIndex].id})),a)},
     parts:c.model?.parts.length,bounds:c.model?.bounds,triangles:c.model?.triangles,build:settings(p),
     tuning:p.tuning,sound:p.sound?.kind==='custom'?{kind:'custom',volume:p.sound.volume}:p.sound,
     canUndo:c.store.canUndo,canRedo:c.store.canRedo,compiled:!!candidate(c),pendingManualEdit:c.guide.pending};
 }
 function vocabulary(){
   return {operations:V.aiEdits.describe(),steps:V.guideData.steps,
     tuning:V.api.all('tuning').flatMap(x=>x.fields.map(({id,min,max,label})=>({id,min,max,label}))),
     workflow:'Call project first. Never guess part IDs or use names as commands. Coordinates in raw GLB units for geometry, metres in vehicle space for rig. Read edit examples for conversions. Apply one operation per revision. Build and inspect actual game tiers. Only a human confirms install and actual game tests.'};
 }
 function parts(c,a){
   const p=c.store.data;
   return slice(c.model.parts.filter(b=>(!a.ids||a.ids.includes(b.id))&&matches(a.query,b.id,b.name,b.material,p.edits[b.id]?.role||b.role,p.edits[b.id]?.member,p.edits[b.id]?.attach)),a);
 }
 function listParts(c,a){
   const r=parts(c,a),p=c.store.data;
   r.items=r.items.map(b=>({id:b.id,name:limited(b.name),material:limited(b.material),role:p.edits[b.id]?.role||b.role,
     bounds:b.bounds,triangles:b.triangles,paintable:V.model.isPaintable(b,p.edits[b.id]||{}),color:b.color,alpha:b.alpha,
     uv:!!b.uv,texture:b.imageIndex!=null,edits:p.edits[b.id]}));
   return r;
 }
 function geometry(c,a){
   const b=c.model.parts.find(x=>x.id===a.id);
   requireOk(b,'Unknown source part');
   const i=a.offset??0,end=Math.min(i+(a.limit??12),b.triangles),vertices={},items=[];
   for(let j=i;j<end;j++){
     const corners=Array.from(b.indices.subarray(j*3,j*3+3));
     items.push({face:j,corners});
     for(const n of corners)vertices[n]??={xyz:Array.from(b.positions.subarray(3*n,3*n+3)),normal:Array.from(b.normals.subarray(n*3,n*3+3)),uv:b.uv?Array.from(b.uv.subarray(2*n,2*n+2)):null};
   }
   return {id:a.id,total:b.triangles,items,vertices,next:end<b.triangles?end:null};
 }
 function references(c,a){
   const r=C.match.rank(c.model,c.store.data);
   const rows=r.rows.map(x=>({...x,name:V.vehicles.get(x.id)?.name})).filter(x=>(a.all||x.available)&&matches(a.query,x.id,x.name));
   return {...slice(rows,a),source:r.source};
 }
 const person=x=>x&&Object.fromEntries(['seat','delta','margin','roof','floor','clearance','gripError','eye','drop','supported'].map(k=>[k,x[k]]));
 const cabin=v=>v&&({driver:person(v.driver),passenger:person(v.passenger),estimated:true});
 function candidate(c){
   const p=c.store.data;
   if(p.built?.key===V.buildKey(p)&&p.built.guideRevision===V.guideRevision&&c.files.length)return {...p.built,files:c.files,saved:true};
   return V.proof.pending(c);
 }
 function compiled(c){
   const r=candidate(c);
   requireOk(r,'Build the current project first');
   return r;
 }
 async function rig(c,a){
   const p=c.store.data,game=a.source==='compiled';
   let r,space;
   if(game){
     const file=compiled(c).files.find(f=>f.name===p.id+'.zft');
     r=C.readRig(await file.arrayBuffer());
   }else{
     r=c.guide.context?.rig||await V.guideFit.readRig(c);
     if(c.model)space=C.cabinSpace.measure(c.model,p,r);
   }
   const frame=game?null:space?.frame;
   return {...slice(r.bones.filter(b=>matches(a.query,b.name)).map(b=>({name:b.name,index:b.index,parent:b.parent,world:b.world})),a),
     mounts:r.mounts,source:game?'compiled':'reference',frame:frame&&{axes:frame.axes,scale:frame.scale,origin:frame.origin},cabin:cabin(space)};
 }
 async function finished(c,a){
   const result=compiled(c),p=c.store.data,donor=V.guideFit.rigKey(p),tier=a.tier||'hi';
   const name=p.id+(tier==='base'?'':'_'+tier)+'.zft',layer=a.layer??0;
   requireOk(result.rows.some(x=>x.name===name&&x.layer===layer),'Invalid tier or layer');
   const fallback=()=>p.build.includeWheels||c.inputs?.donors?.id===p.id?null:C.tireSpecs?.load(c.inputs?.levels,donor);
   return V.native.finished(result.files,p.id,name,layer,result.saved?p.uv:{},fallback,donor,p.build);
 }
 async function inspect(c,a){
   const out=await finished(c,a),info=out.info;
   const row=compiled(c).rows.find(x=>x.name===c.store.data.id+(!a.tier?'_hi':a.tier==='base'?'':'_'+a.tier)+'.zft'&&x.layer===(a.layer??0));
   const draws=out.report.draws.map(d=>{
     const b=out.model.parts[d.partIndex],{colors,bind,...compiled}=b.compiled||{};
     return {draw:d.index,part:row.drawSources?.[d.index],compiled,bounds:b.bounds,triangles:b.triangles};
   });
   return {tier:a.tier||'hi',...slice(draws.filter(d=>matches(a.query,d.part,JSON.stringify(d.compiled))),a),
      trackMm:info.track,cabin:cabin(info.cabinSpace),damage:{affected:info.affected,vertices:info.vertices,panes:info.panes,glass:info.glass},
      beams:compact(info.beams),mounts:info.mounts.map(({name,xyz,angles,path})=>({name,xyz,angles,blocked:path?.hit})),
      lights:out.audit?.map(({name,stock,count,changed,issue})=>({name,stock,count,changed,issue})),
      axes:out.model.hingeAxes?.map(({key,pivot,axis})=>({key,pivot,axis}))};
 }
 async function render(c,a){
   const native=a.source==='compiled';
   const selection=a.ids||[],view=a.view||'current';
   if(!native&&view==='current'&&!selection.length){
     const data=c.viewer?.thumbnail();requireOk(data,'3D viewport unavailable');
     return {image:data,view,source:c.active?'native':'editor'};
   }
   const out=native?await finished(c,{}):null;
   const model=out?.model||c.model;
   requireOk(!selection.length||!native&&selection.every(id=>model.parts.some(p=>p.id===id)),'Unknown source part');
   const canvas=document.createElement('canvas');
   canvas.style.cssText='position:fixed;left:-2000px;top:0;width:800px;height:450px;pointer-events:none';
   document.body.append(canvas);
   let v;
   try{
     v=V.viewer.create(canvas);
     v.load(model,native?'native':'editor');
     v.sync(native?{}:V.guideFit.offsets(c.model,c.store.data,true),selection[0]||null,null,0,!native&&c.store.data.build.badgeArtwork===true);
     if(native&&!c.store.data.build.includeWheels)v.tires(out.info.tireData);
     const angle=view==='current'?(native?'native':'editor'):view;
     if(selection.length)v.focusParts(selection,angle);else v.view(angle);
     await new Promise(r=>setTimeout(r,180));
     const image=v.thumbnail();requireOk(image,'No preview');
     return {image,view:angle,source:native?'compiled':'source',ids:selection};
   }finally{v?.dispose();canvas.remove()}
 }
 async function build(c,valid,progress){
   if(V.desktop.available){await V.desktop.refresh();V.desktop.attachResources(c)}
   requireOk(valid(),'Project changed');
   if(!candidate(c)&&Object.keys(c.store.data.uv||{}).length)throw Error('Rebuild would discard manual UV changes. Review in the editor.');
   const result=candidate(c)||await V.proof.compileCandidate(c,progress,valid);
   requireOk(valid(),'Project changed');
   const {trackMm,cabin,damage,mounts}=await inspect(c,{limit:1});
   return {readback:true,installed:false,tiers:result.rows.map(({name,layer,triangles,vertices})=>({name,layer,triangles,vertices})),
      receipt:result.receipt,warnings:result.warnings,trackMm,cabin,damage,mounts};
 }
 // Export from the same immutable proof the user sees. Never accept a
 // candidate into the live store or clear its undo stack to save a copy.
 async function exportFile(c,format){
   const p=structuredClone(c.store.data),ctx={...c,store:{data:p}};
   const r=['vicar','native'].includes(format)?compiled(c):candidate(c);
   if(r&&!r.saved&&format!=='source'){
     const {key,rows,warnings,compiler,receipt,files}=r;
     requireOk(!Object.keys(p.uv||{}).length,'Review manual UV changes first');
     p.built={key,rows,warnings,compiler,receipt,guideRevision:V.guideRevision};
     p.trials={};p.version++;ctx.files=files;
   }
   if(format==='vicar')ctx.packageOptions={editable:true};
   return V.api.get('exporter',format).build(ctx);
 }
 async function read(c,key,a,valid,progress){
   const p=c.store.data;
   switch(key){
     case 'project':return project(c,a);
     case 'actions':return vocabulary();
     case 'parts':return listParts(c,a);
     case 'geometry':return geometry(c,a);
     case 'references':return references(c,a);
     case 'groups':{
       const scan=V.guideFit.scan(c),groups={...scan.groups,paint:scan.paint};
       if(c.guide.context)groups[c.guide.context.step]=c.guide.context.groups;
       return {groups:a.step?groups[a.step]:groups,sets:p.sets,splits:p.splits,cuts:p.cuts?.map(({id,part})=>({id,part}))};
     }
     case 'rig':return rig(c,a);
     case 'inspect':return inspect(c,a);
     case 'render':return render(c,a);
     case 'build':return build(c,valid,progress);
     case 'observe':{
       if(V.desktop.setup?.profile?.directVise&&!V.desktop.setup.profile.hostSession)return {measured:false,rows:[]};
       const r=await V.desktop.call('profile.status');
       const rows=V.observation.summarize(r.observation).filter(x=>x.car?.model===p.id);
       return {measured:rows.length>0,rows:rows.map(({n,seat,base,root,cam,seatDelta,shifts,left,right,light})=>
         ({n,seat,base,root,cam,seatDelta,left,right,light,shifts:{...shifts,events:shifts.events.slice(-12)}}))};
     }
     default:throw Error('Unsupported workshop operation');
   }
 }
 V.workshopTools={tools,validate,revision,project,vocabulary,read,candidate,exportFile,listParts};
})();
