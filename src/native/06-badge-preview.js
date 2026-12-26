// Render only data read from the finished files. No source GLB or source
// badge canvas participates in the native preview.
(() => {
 'use strict';
 const V=globalThis.VW, N=V.native, {check,readBadgeNormals,layout}=N.fragment;
 const cache=new WeakMap();
 async function readAtlas(files,id,packageView){
   const T=V.compiler.badgeTextures;
   // The standalone viewer gets a validated high-level ZFT and the three
   // atlas files from the desktop package bridge, without the other levels.
   // The editor has all files and can repeat the whole-model validation.
   if(!packageView)check(await V.badges.validate(id,files),'缺少车标资源。');
   const catalog=files.find(f=>f.name===id+'.vibadge');
   check(catalog&&catalog.size>0&&catalog.size<=4096,'缺少有效的车标依赖目录。');
   const rows=T.readCatalog(new Uint8Array(await catalog.arrayBuffer()),id);
   const atlas={keys:[]};
   for(const kind of ['color','normal']){
     const file=files.find(f=>f.name===id+'.'+kind+'.dgtex');
     check(file?.size===T.SIZE*T.SIZE*4+512,'车标图集长度错误。');
     const info=T.decode(new Uint8Array(await file.arrayBuffer()));
     check(info.kind===kind,'车标贴图类型错误。');
     const image=document.createElement('canvas');
     image.width=image.height=T.SIZE;
     const pixels=new Uint8ClampedArray(info.rgba.buffer,info.rgba.byteOffset,info.rgba.byteLength);
     image.getContext('2d').putImageData(new ImageData(pixels,T.SIZE,T.SIZE),0,0);
     if(kind==='color')atlas.ink=!!V.compiler.liveryArt?.hasInk(info.rgba);
     atlas[kind]=image;atlas.keys.push(info.key.toString(16));
   }
   check(atlas.keys[0]<atlas.keys[1]&&rows.every(r=>atlas.keys.every(k=>r.keys.includes(k))),'车标贴图与本车依赖目录不一致。');
   return atlas;
 }
 function load(files,id,packageView){
   if(packageView)return readAtlas(files,id,true);
   const prior=cache.get(files);
   if(prior?.id===id&&prior.refs.length===files.length&&files.every((f,i)=>f===prior.refs[i]))return prior.task;
   const task=readAtlas(files,id);
   cache.set(files,{id,refs:files.slice(),task});
   return task;
 }
 N.badgePreview=async function badgePreview(buffer,{model,report},id,files,{packageView=false}={}){
   if(!files?.some(f=>V.badges?.extra?.(f.name)))return;
   const B=V.compiler.badgeMaterials,atlas=await load(files,id,packageView);
   const keys=B.keys(buffer);
   check(atlas.keys.every(k=>keys.includes(k)),'当前模型未引用这套车标贴图。');
   const parsed=layout(buffer),ids=B.surfaces(buffer,parsed,atlas.keys);
   const extras=B.previewInteriors(buffer,parsed,atlas.keys);
   const {gpu,draws}=parsed,choices=[],livery=[],cabin=[];
   for(const row of report.draws){
     const extra=extras.get(row.index);
     if(!ids.has(row.index)&&!extra)continue;
     const p=model.parts[row.partIndex],draw=draws[row.index];
     if(extra?.pane){
       const {finish,color,opacity}=extra;
       Object.assign(p,{role:'内饰',cabinPane:true,cabinFinish:finish,color,alpha:opacity,
         alphaMode:'BLEND',metalness:0,roughness:.12});
       p.name=row.name='内饰 · 仪表透明盖 · 绘制 '+row.index;
       row.cabinPane=true;row.cabinFinish=finish;
       cabin.push({id:p.id,name:p.name,finish,pane:true});continue;
     }
     if(extra?.stock){
       // Stock patch coordinates may legitimately be negative. They have no
       // dependency on the GLB colour sheet loaded by this viewer.
       const finish=extra.finish,{label,metalness,roughness}=V.cabin.finishes[finish];
       Object.assign(p,{role:'内饰',cabinStock:true,cabinFinish:finish,color:'#414950',metalness,roughness});
       p.name=row.name='内饰 · '+label+'（示意） · 绘制 '+row.index;
       row.cabinStock=true;row.cabinFinish=finish;
       cabin.push({id:p.id,name:p.name,finish,stock:true});continue;
     }
     check(p.uv?.length===draw.vb.n*2,'车标底色坐标无效。');
     p.badgeNormalUV=readBadgeNormals(gpu,draw);
     p.role='车标';p.color='#ffffff';p.metalness=0;p.roughness=.55;
     const mid=i=>(p.bounds[i]+p.bounds[i+3]-model.bounds[i]-model.bounds[i+3])/2;
     const x=mid(0),z=mid(2);
     const label=(z<0?'前部':'后部')+(Math.abs(x)>.12?(x<0?'左侧':'右侧'):'中央');
     row.badge=true;
     const finish=extra?.finish??ids.get(row.index);
     if(extra?.screen){p.cabinScreen=row.cabinScreen=true;p.screenGain=extra.gain}
     if(finish){
       const {label,roughness,metalness}=V.cabin.finishes[finish];
       p.role='内饰';p.cabinFinish=row.cabinFinish=finish;
       p.roughness=roughness;p.metalness=metalness;
       p.name=row.name='内饰 · '+label+' · 绘制 '+row.index;
       cabin.push({id:p.id,name:p.name,finish});
       continue;
     }
     if(atlas.ink&&V.compiler.liveryArt.isInk(p.uv)){
       p.name=row.name='车身涂装 · '+label+' · 绘制 '+row.index;
       row.livery=true;p.liveryInk=true;
       livery.push(p.id);continue;
     }
     p.name=row.name='车标 · '+label+' · 绘制 '+row.index;
     choices.push({id:p.id,name:row.name,score:z+Math.abs(x)});
   }
   check(choices.length||livery.length||cabin.length,'当前精度层未找到内饰、车标或涂装材质。');
   if(atlas.ink)check(livery.length,'当前精度层没有读取到涂装表面。');
   choices.sort((a,b)=>a.score-b.score);
   model.badgeAtlas={...atlas,choices,livery,cabin};
   if(cabin.length){
     report.warnings[0]=extras.size?
       '屏幕取自成品图集。游戏库内饰使用示意色，屏幕亮度和材质反射请在游戏中核对。':
       '内饰的表面类型、底色与法线来自成品。反射、光泽和光照为预览效果，请在游戏中核对。';
     return;
   }
   if(livery.length){
     report.warnings[0]='涂装来自车包内的图集和实际绘制组。基础车漆为示意色，真实光照和反射请试车核对。';
     return;
   }
   report.warnings[0]='车标使用成品中的颜色、法线与纹理坐标。其余材质为示意色。导出此层几何 GLB 不含车标贴图。';
 };
})();
