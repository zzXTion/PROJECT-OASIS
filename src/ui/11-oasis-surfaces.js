// Analyse the painted face of a wheel in its original UVs. Keep the wheel joint,
// UVs, tyre and all unrelated colours. Recolour a private copy only at delivery.
(()=>{
 'use strict';
 const V=globalThis.VW,t=(zh,en)=>V.i18n.locale==='en'?en:zh;
 const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
 const spread=a=>Math.max(...a)-Math.min(...a);
 const similar=(a,b)=>{
   const sa=spread(a),sb=spread(b);
   return sa>=33&&sb>=33&&Math.abs(Math.max(...a)-Math.max(...b))<100&&
      a.every((v,j)=>Math.abs((v-Math.min(...a))/sa-(b[j]-Math.min(...b))/sb)<.24);
 };
 function texel(x,n,wrap){
   if(wrap===33071)x=Math.max(0,Math.min(1,x));
   else if(wrap===33648)x=1-Math.abs(1-(x%2+2)%2);
   else x-=Math.floor(x);
   return Math.min(n-1,Math.floor(x*n));
 }
 function face(p,image,front,bounds){
   const {bounds:b,positions:pos,indices:ix,uv,textures}=p;
   const a=front.endsWith('X')?2:0,l=2-a,mid=i=>(b[i]+b[i+3])/2;
   const x=mid(a),y=mid(1),z=mid(l),r=(b[4]-b[1])*.5,w=b[a+3]-b[a];
   const side=Math.sign(x-(bounds[a]+bounds[a+3])/2);
   if(!side||!r||!w||!uv||!image)return;
   const {rgba:d,width,height}=image,m=new Map();
   let total=0;
   for(let j=0;j<ix.length;j+=3){
     const i=ix[j],k=ix[j+1],q=ix[j+2];
     const c=h=>(pos[i*3+h]+pos[k*3+h]+pos[q*3+h])/3;
     if(side*(c(a)-x)<w*.33)continue;
     const radius=(c(1)-y)**2+(c(l)-z)**2;
     if(radius>r*r*.68||radius<r*r*.034)continue;
     const weight=Math.abs((pos[k*3+1]-pos[i*3+1])*(pos[q*3+l]-pos[i*3+l])-
       (pos[q*3+1]-pos[i*3+1])*(pos[k*3+l]-pos[i*3+l]));
     if(weight<1e-12)continue;
     const sample=h=>(uv[i*2+h]+uv[k*2+h]+uv[q*2+h])/3;
     const at=4*(texel(sample(0),width,textures?.base?.wrapS)+width*texel(sample(1),height,textures?.base?.wrapT));
     if(d[at+3]<90)continue;
     const col=[d[at],d[at+1],d[at+2]],key=col.map(c=>c>>4).join('/');
     let row=m.get(key);
     if(!row)m.set(key,row={col,area:0});
     row.area+=weight;total+=weight;
   }
   const best=[...m.values()].sort((a,b)=>b.area-a.area)[0];
   if(best&&best.area>=total*.16&&spread(best.col)>=30)return best.col;
 }
 function retint(source,target,colour){
   const {width,height,rgba}=source,out=new Uint8ClampedArray(rgba);
   const [r,g,b]=rgb(colour),peak=Math.max(...target),span=spread(target);
   const [tr,tg,tb]=target.map(c=>(c-Math.min(...target))/span);
   let count=0;
   for(let i=0;i<out.length;i+=4){
     const x=out[i],y=out[i+1],z=out[i+2],lo=Math.min(x,y,z),hi=Math.max(x,y,z),diff=hi-lo;
     if(!out[i+3]||diff<22||hi<peak*.27)continue;
     if(Math.abs((x-lo)/diff-tr)>.20||Math.abs((y-lo)/diff-tg)>.20||Math.abs((z-lo)/diff-tb)>.20)continue;
     const gain=hi/peak;
     out[i]=r*gain;out[i+1]=g*gain;out[i+2]=b*gain;count++;
   }
   return {width,height,out,count};
 }
 // Keep untouched transparent texels byte-exact. A canvas round trip would
 // premultiply their RGB channels and discard colour on transparent edges.
 function encode({width,height,out}){
   const header=new Uint8Array(13),fields=new DataView(header.buffer);
   fields.setUint32(0,width);fields.setUint32(4,height);header[8]=8;header[9]=6;
   const stride=4*width,raw=new Uint8Array((stride+1)*height);
   for(let y=0;y<height;y++)raw.set(out.subarray(stride*y,stride*(y+1)),(stride+1)*y+1);
   const compressed=fflate.zlibSync(raw,{level:3}),bytes=new Uint8Array(57+compressed.length);
   bytes.set([137,80,78,71,13,10,26,10]);
   const view=new DataView(bytes.buffer);let pos=8;
   for(const [tag,data] of [['IHDR',header],['IDAT',compressed],['IEND',new Uint8Array()]]){
     view.setUint32(pos,data.length);bytes.set(new TextEncoder().encode(tag),pos+4);
     bytes.set(data,pos+8);const end=pos+8+data.length;
     view.setUint32(end,V.native3engine.pngCrc(bytes.subarray(pos+4,end)));
     pos=end+4;
   }
   return bytes;
 }
 V.ui.wheelColours={face,retint,similar};
 const wheel=(p,g)=>/^wheel_/.test(g||'')||p.role==='车轮';
 const protectedPart=p=>/玻璃|车灯|车标|车牌/.test(p.role)||p.alpha<.995||p.pane||p.mirrorLens||
   /tyres?|tires?|rubber|brake|caliper|glass|lens|emblem|badge|轮胎|橡胶|刹车|玻璃|镜片|车标/i.test(p.name+' '+p.material);
 const capName=p=>/wheel.?cover|hub.?cap|rim|aero.?disc|轮毂|轮盖/i.test(p.name+' '+p.material);
 V.ui.oasisSurfaces=(ctx,colour,refresh)=>{
   const {get,el,viewer,host,paintEnabled,paintSelection,applyPaint,eligible,groupLabels}=ctx;
   const section=host.querySelector('[data-section=paint]');
   const covers=document.createElement('details');covers.className='os-more';covers.hidden=true;
   const heading=document.createElement('summary'),caps=document.createElement('div');
   caps.className='os-caps';covers.append(heading,caps);
   section.querySelector('#nv-body-colour').after(covers);
   const source=ctx.original,base=V.native3engine.paint.select(source.parts).primary;
   const anchors=new Set(['wheel_lf','wheel_rf','wheel_lr','wheel_rr']);
   let previous,front,scan=Promise.resolve(),current=[],cancelled=false,epoch=0,cache=new Map(),loading=false;
   const active=()=>paintEnabled()&&el('appearance').value==='source';
   const selected=entry=>get().paintParts[entry.p.id]??entry.auto;
   function canTint(p){
     if(!active())return false;
     return current.some(c=>c.p.id===p.id)||(!protectedPart(p)&&!Number.isInteger(p.imageIndex)&&!wheel(p,get().groupOf.get(p.id)));
   }
   function extraIds(){
     if(!active())return [];
     const {model,paintParts}=get();
     return [...current.filter(selected).map(c=>c.p.id),...Object.keys(paintParts).filter(id=>{
       if(!paintParts[id])return false;
       const p=model.parts.find(p=>p.id===id);
       return p&&!eligible(p)&&!wheel(p,get().groupOf.get(id))&&canTint(p);
     })];
   }
   function simple(rows){
     if(!active()||!colour())return;
     for(const id of extraIds())if(!current.some(c=>c.p.id===id&&c.image))rows[id]={...rows[id],color:colour()};
   }
   function render(c,hex){
     const key=[c.p.imageIndex,c.tone.join(),hex].join(':');
     if(cache.has(key))return cache.get(key);
     const {width,height,out}=retint(c.image,c.tone,hex);
     const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
     canvas.getContext('2d').putImageData(new ImageData(out,width,height),0,0);
     cache.set(key,canvas);
     if(cache.size>8)cache.delete(cache.keys().next().value);
     return canvas;
   }
   function preview(){
     if(cancelled||el('view').value!=='source')return;
     const maps=new Map();
     if(active()&&colour())for(const c of current)if(c.image&&selected(c))maps.set(c.p.id,render(c,colour()));
     viewer?.paintMaps?.(maps);
   }
   function draw(){
     covers.hidden=!active()||!current.length&&!loading;
     if(covers.hidden)return;
     const count=current.filter(selected).length;
     caps.replaceChildren();
     heading.textContent=loading?t('正在识别轮盖…','Finding wheel covers…'):t('轮盖配色','Wheel cover colour')+' · '+count+' / '+current.length;
     if(loading)return;
     function option(text,ids,on){
       const b=document.createElement('button');b.type='button';b.className='os-action';b.textContent=text;
       b.setAttribute('aria-pressed',String(on));b.dataset.cover=ids.length===1?ids[0]:'all';
       b.onclick=()=>applyPaint(ids,on?'no':'yes');caps.append(b);
     }
     if(current.length>1)option(t('全部','All'),current.map(c=>c.p.id),count===current.length);
     for(const c of current)option(groupLabels.get(c.key)||c.p.name,[c.p.id],selected(c));
     const line=document.createElement('p');
     line.textContent=t('选中轮盖后，在上方选色。轮盖颜色在导出时固定。','Select covers and choose a colour above. Cover colours are fixed at export.');
     caps.append(line);
   }
   function rescan(){
     const {model,groupOf}=get(),now=el('front').value;
     if(previous===groupOf&&front===now){draw();preview();return}
     previous=groupOf;front=now;
     const token=++epoch;
     current=[];cache.clear();loading=false;
     const candidates=model.parts.filter(p=>wheel(p,groupOf.get(p.id))&&!p.sourceId&&
       (Number.isInteger(p.imageIndex)&&p.uv||!protectedPart(p)&&capName(p)));
     if(!candidates.length){scan=Promise.resolve();draw();preview();return}
     loading=true;draw();
     scan=V.native3engine.readSourceColours(source,candidates).then(images=>{
       if(token!==epoch||cancelled)return;
       const found=[],bySlot=new Set(),axis=now.endsWith('X')?2:0;
       for(const p of candidates){
         const image=images.get(p.imageIndex);
         const tone=image?face(p,image,now,model.bounds):!Number.isInteger(p.imageIndex)?rgb(p.color):null;
         if(!tone)continue;
         let key=groupOf.get(p.id);
         if(!anchors.has(key)){
           const centre=i=>p.bounds[i]+p.bounds[i+3]-model.bounds[i]-model.bounds[i+3],sg=now.startsWith('-')?-1:1;
           key='wheel_'+(centre(axis)*sg*(axis===2?-1:1)>0?'l':'r')+(centre(2-axis)*sg>0?'f':'r');
         }
         const auto=!!base&&similar(tone,rgb(base));
         if(bySlot.has(key)&&!auto)continue;
         bySlot.add(key);found.push({p,tone,image,key,auto});
       }
       current=found.sort((a,b)=>[...anchors].indexOf(a.key)-[...anchors].indexOf(b.key));
     }).catch(()=>{}).finally(()=>{
       if(cancelled||token!==epoch)return;
       loading=false;paintSelection();refresh();preview();
     });
   }
   async function prepare(buffer){
     await scan;
     if(!active()||!colour()||cancelled)return buffer;
     const list=current.filter(c=>c.image&&selected(c));
     if(!list.length)return buffer;
     const {align,write}=V.model._io,doc=structuredClone(source.document),blocks=[source._source.binary];
     const images=new Map(),hex=V.native3engine.paint.nearest(colour()).rgb;
     for(const c of list){
       const picture=[c.p.imageIndex,...c.tone].join('/');
       if(!images.has(picture)){
         const data=encode(retint(c.image,c.tone,hex)),at=align(doc.buffers[0].byteLength);
         if(data.length>24*1024*1024)throw Error(t('轮盖贴图无法导出','Cannot export wheel cover texture'));
         const view=doc.bufferViews.push({buffer:0,byteOffset:at,byteLength:data.length})-1;
         doc.buffers[0].byteLength=at+data.length;blocks.push(data);
         images.set(picture,doc.images.push({bufferView:view,mimeType:'image/png'})-1);
       }
       const p=c.p,node=doc.nodes[p.nodeIndex];
       if(doc.nodes.some(n=>n!==node&&n.mesh===node.mesh))node.mesh=doc.meshes.push(structuredClone(doc.meshes[node.mesh]))-1;
       const prim=doc.meshes[node.mesh].primitives[p.primitiveIndex],mat=structuredClone(doc.materials[prim.material]);
       const ref=mat.pbrMetallicRoughness.baseColorTexture,tex=doc.textures[ref.index];
       ref.index=doc.textures.push({sampler:tex.sampler,source:images.get(picture)})-1;
       prim.material=doc.materials.push(mat)-1;
     }
     return write(doc,blocks);
   }
   return {rescan,canTint,extraIds,coverCount:()=>current.length,simple,preview,prepare,draw,dispose(){cancelled=true;cache.clear();current=[]}};
 };
})();
