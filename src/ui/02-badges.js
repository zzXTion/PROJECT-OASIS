// One decoded artwork per source part and tint. The material panel and the
// vehicle request the same result; neither owns the compiler's canvas.
(() => {
 'use strict';
 const V=globalThis.VW;
 function artwork(model,part,edit={}){
   if(!V.badges?.preview||!V.badges.eligible(part))return null;
   return V.badges.preview(model,part,edit);
 }
 // Use includeable, independently replaceable material primitives. A front
 // group can include a grille, internal trim and two fenders as well as a logo.
 function preferred(parts){
   const score=p=>(p.imageIndex!=null&&p.uv?4:0)+(p.alphaMode==='MASK'?3:0)+
     (/badge|emblem|logo|车标|徽章/i.test(p.material)?2:0)+(p.textures?.normal?1:0)+
     (/hood|bumper|bonnet|trunk|boot|nose|车头|前盖|车尾/i.test(p.name)?2:0);
   return parts.reduce((best,p)=>!best||score(p)>score(best)?p:best,null);
 }
 function controls(p){
   const enabled=p.build.badgeArtwork===true;
   return `<label class="vw-badge-write"><input id="g-badge-write" type="checkbox" ${enabled?'checked':''}>制作时写入车标图案</label>
     <p class="g-small">${enabled?'应用到整车符合条件的车标。以制作后的回读清单为准，光照与反射需进游戏核对。':'当前只预览源模型材质。制作时不写入车标图案。'}</p>`;
 }
 function card(part){
   if(!part)return '';
   const channels=[['base','底色'],['normal','法线'],['mr','金属与粗糙度']].filter(([k])=>part.textures?.[k]?.uv);
   return `<section class="vw-badge-preview">
     <header><strong>车标图案</strong><small>${channels.map(([,label])=>label).join(' · ')||'几何分件'}</small></header>
     <div hidden class="badge-plate"><canvas id="g-map" role="img" aria-label="车标图案预览"></canvas></div>
     <small class="badge-preview-note">正在检查分件材质…</small>
   </section>`;
 }
 async function populate(element,model,part,edit,enabled){
   if(!element||!part)return;
   const note=element.querySelector('.badge-preview-note'),canvas=element.querySelector('canvas');
   let bitmap;
   try{
     const result=enabled?await artwork(model,part,edit):null;
     if(!element.isConnected)return;
     let image=result?.image;
     if(!image){
       const src=part.textures;
       const lane=src?.normal&&src?.mr?'mr':src?.base?'base':src?.normal?'normal':src?.mr?'mr':null;
       if(!lane){
         note.textContent='这个分件没有图案贴图。请在模型上检查立体形状。';
         return;
       }
       const blob=V.model.image(model,src[lane].imageIndex);
       if(!blob)throw Error('无法读取图案贴图。');
       bitmap=await createImageBitmap(blob);image=bitmap;
       if(!element.isConnected)return;
       const name={mr:'金属与粗糙度图',normal:'法线图',base:'底色图'}[lane];
       note.textContent='源材质 · '+name+'。'+(enabled?'未生成独立车标图案。':'三维视图按源材质显示。');
     }else note.textContent=result.note||'图案预览。实际写入请查看制作记录。';
     const k=Math.min(1,600/image.width,240/image.height);
     canvas.width=Math.max(1,Math.round(image.width*k));canvas.height=Math.max(1,Math.round(image.height*k));
     canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
     canvas.parentElement.hidden=false;
     element.dataset.kind=result?.image?'artwork':'source';
   }catch(err){note.textContent='车标预览未完成。'+err.message}
   finally{bitmap?.close()}
 }
 V.badgeView={artwork,preferred,card,controls,populate};
})();
