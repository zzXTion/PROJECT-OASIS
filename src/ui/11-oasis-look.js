// Map intuitive controls back to the existing source-edit inputs. Positions in the
// UI are millimetres in vehicle space, offsets in the compiler are local GLB units.
(()=>{
 'use strict';
 const V=globalThis.VW,t=(zh,en)=>V.i18n.locale==='en'?en:zh;
 const zero=()=>({front:[0,0,0],rear:[0,0,0],color:''});
 function validate(state){
   if(!state)return;
   if(state.removed!==undefined)state={...zero(),...state};
   if(!(state.color===''||/^#[a-f0-9]{6}$/i.test(state.color))||
     !['front','rear'].every(k=>Array.isArray(state[k])&&state[k].length===3&&state[k].every(n=>Number.isInteger(n)&&Math.abs(n)<=120)))
     throw Error(t('车漆或轮位设置无效','Invalid paint or wheel adjustment'));
 }
 V.ui.oasisLook=(ctx,{paint,wheels},selected,refresh)=>{
   const {el,viewer,get,change,locked}=ctx;
   let state=zero();
   const pane=box=>{
     const node=document.createElement('div');node.dataset.osInput='';node.className='os-look';
     box.append(node);return node;
   };
   const palette=pane(paint);
   paint.querySelector('#nv-paint-scope').after(palette);
   const swatches=['#92f3d3','#ff623b','#204fb3','#d82046','#f7de62','#ebeeea','#282e33'];
   palette.innerHTML=`<strong>${t('车身主色','Body colour')}</strong>
     <div class="os-pigments">${swatches.map(hex=>`<button type="button" data-color="${hex}" title="${hex}" style="--chip:${hex}"></button>`).join('')}
       <input type="color" aria-label="${t('自定义车色','Custom colour')}"></div>
     <div class="os-tone"><output></output><button type="button" class="os-text">${t('还原车色','Original colour')}</button></div>
     <p>${t('预览使用选定颜色。游戏主漆会匹配最接近的游戏色。','Preview uses your choice. The game uses the nearest paint colour.')}</p>`;
   const surfaces=V.ui.oasisSurfaces(ctx,()=>state.color,refresh);
   const controls=pane(wheels),labels=[
     [t('内收','In'),t('轮距','Track'),t('外扩','Out')],
     [t('向后','Back'),t('前后位置','Position'),t('向前','Forward')],
     [t('降低','Lower'),t('轮心高度','Wheel height'),t('抬高','Raise')]
   ];
   wheels.querySelector('.os-wheel-grid').nextSibling.after(controls);
   controls.innerHTML=`<strong></strong>${labels.map(([a,label,b],index)=>`<label><span>${label}<output></output></span>
     <input data-i="${index}" type="range" min="-120" max="120" step="1" value="0"><span>${a}<i>${b}</i></span></label>`).join('')}
     <button type="button" class="os-text">${t('还原本轴','Reset axle')}</button>
     <p>${t('两侧同时调整。请检查轮拱间隙，生成后复核轮位。','Both sides move together. Check arch clearance and verify after building.')}</p>`;
   const axle=()=>selected()?.endsWith('f')?'front':'rear';
   const sliders=[...controls.querySelectorAll('input')],custom=palette.querySelector('input');
   function edits(){
     const {model,groupByKey,paintIds,removed}=get(),rows=Object.create(null);
     if(state.color)for(const id of paintIds)rows[id]={color:state.color};
     surfaces.simple(rows);
     for(const id of removed)rows[id]={hidden:true};
     if(!state.front.some(Boolean)&&!state.rear.some(Boolean))return rows;
     const scale=Number(el('scale').value);if(!scale||!el('front').value)return rows;
     const {local}=V.native3engine.coordinates(model.bounds,el('front').value,scale),origin=local([0,0,0]);
     for(const [k,j] of [['front','f'],['rear','r']]){
       const [x,y,z]=state[k];
       if(!x&&!y&&!z)continue;
       for(const side of ['l','r']){
         const ids=groupByKey.get('wheel_'+side+j)?.ids;
         if(!ids)continue;
         const offset=local([(side==='l'?-x:x)/1000,y/1000,z/1000]).map((x,j)=>x-origin[j]);
         for(const id of ids)if(!removed.has(id))rows[id]={...rows[id],offset};
       }
     }
     return rows;
   }
   function sync(){
     const {groupByKey,paintIds}=get();
     surfaces.rescan();
     palette.hidden=!ctx.paintEnabled();
     ctx.showPaintMatch(state.color);
     for(const b of palette.querySelectorAll('[data-color]'))b.setAttribute('aria-pressed',String(b.dataset.color===state.color));
     if(state.color){
       const match=V.native3engine.paint.nearest(state.color).rgb;
       custom.value=state.color;palette.querySelector('output').textContent=state.color.toUpperCase()+' → '+match;
     }else palette.querySelector('output').textContent=t('沿用模型','From source');
     const k=axle(),suffix=k==='front'?'f':'r';
     controls.hidden=!['l','r'].every(side=>groupByKey.has('wheel_'+side+suffix));
     controls.querySelector('strong').textContent=k==='front'?t('调整前轮','Front axle'):t('调整后轮','Rear axle');
     sliders.forEach((s,i)=>{
       const n=state[k][i];s.value=n;
       s.parentElement.querySelector('output').textContent=(n>0?'+':'')+n+' mm';
     });
   }
   function update(){
     if(locked())return;
     change();sync();viewer?.sync(edits(),null);
   }
   for(const b of palette.querySelectorAll('[data-color]'))b.onclick=()=>{state.color=b.dataset.color;update()};
   custom.oninput=()=>{state.color=custom.value;update()};
   palette.querySelector('.os-text').onclick=()=>{state.color='';update();el('paintMode').onchange()};
   controls.querySelector('button').onclick=()=>{state[axle()]=[0,0,0];update()};
   sliders.forEach((s,i)=>s.oninput=()=>{state[axle()][i]=Number(s.value);update()});
   return {...surfaces,sync,edits,color:()=>state.color,check:validate,restore(data){
     validate(data);
     const {color,front,rear}={...zero(),...data};
     state={color,front:[...front],rear:[...rear]};
   },
     save:()=>get().removed.size||state.color||state.front.some(Boolean)||state.rear.some(Boolean)?{oasisLook:state}:{}};
 };
})();
