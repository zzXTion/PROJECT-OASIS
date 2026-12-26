// Map intuitive controls back to the existing source-edit inputs. Positions in the
// UI are millimetres in vehicle space, offsets in the compiler are local GLB units.
(()=>{
 'use strict';
 const V=globalThis.VW,t=(zh,en)=>V.i18n.locale==='en'?en:zh;
 const zero=()=>({front:[0,0,0],rear:[0,0,0],color:''});
 const sides=['front','rear'];
 const wheelLimit=120;
 // Honour explicit joint overrides, including parts moved to a wheel after
 // auto-grouping. The visible model excludes deleted parts.
 function wheelParts({model,groupOf,bindings,removed}){
   const corners={lf:[],rf:[],lr:[],rr:[]};
   for(const p of model.parts){
     if(removed.has(p.id))continue;
     const key=bindings[p.id]||groupOf.get(p.id);
     if(/^wheel_[lr][fr]$/.test(key))corners[key.slice(6)].push(p);
   }
   return corners;
 }
 function wheelDelta(local,side,[x,y,z]){
   const origin=local([0,0,0]);
   return local([(side==='l'?-x:x)/1000,y/1000,z/1000]).map((v,i)=>v-origin[i]);
 }
 // GLB is Y-up for all four headings. Sample the body over the wheel centre
 // and report the vertical distance from the top of the source wheel. This
 // is a local estimate, not a clearance guarantee through steering/travel.
 function archGap(parts,wheel,offset,scale){
   const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
   for(const p of wheel)for(let i=0;i<3;i++){
     b[i]=Math.min(b[i],p.bounds[i]);b[i+3]=Math.max(b[i+3],p.bounds[i+3]);
   }
   const x=(b[0]+b[3])/2+offset[0],z=(b[2]+b[5])/2+offset[2],top=b[4],r=(top-b[1])/2;
   if(!(r>0))return;
   const low=top-r*.25;
   let hit=top+r;
   for(const {bounds:q,positions:v,indices:ix} of parts){
     if(x<q[0]||x>q[3]||z<q[2]||z>q[5]||q[4]<low||q[1]>=hit)continue;
     for(let i=0;i<ix.length;i+=3){
       const a=ix[i]*3,b=ix[i+1]*3,c=ix[i+2]*3;
       const ux=v[b]-v[a],uz=v[b+2]-v[a+2],vx=v[c]-v[a],vz=v[c+2]-v[a+2];
       const det=ux*vz-uz*vx;
       if(!det)continue;
       const dx=x-v[a],dz=z-v[a+2],u=(dx*vz-dz*vx)/det,w=(dz*ux-dx*uz)/det;
       if(u<0||w<0||u+w>1)continue;
       const y=v[a+1]+u*(v[b+1]-v[a+1])+w*(v[c+1]-v[a+1]);
       if(y>=low&&y<hit)hit=y;
     }
   }
   if(hit<top+r)return (hit-top)*scale*1000;
 }
 function validLenses(value){
   return value!==null&&typeof value==='object'&&!Array.isArray(value)&&
     Object.entries(value).every(([side,tone])=>sides.includes(side)&&V.model.lensTint.valid(tone)&&
       tone.opacity>=.01&&tone.opacity<=.99);
 }
 function copyLenses(value){
   if(!value)return;
   const result={};
   for(const side of sides)if(value[side]){
     const {color,opacity}=value[side];
     result[side]={color,opacity};
   }
   if(Object.keys(result).length)return result;
 }
 // These IDs describe generated cabin regions. They may not exist until
 // after grouping and display separation. The compiler matches the stamps.
 function checkOverrides(rows){
   const invalid=()=>{throw Error(t('内饰分区选择无效。请检查材质、颜色或重复分区。','Invalid cabin region choices. Check finishes, colours and duplicate regions.'))};
   if(!Array.isArray(rows)||rows.length>2048)invalid();
   const seen=new Set();
   for(const row of rows){
     if(!row||typeof row!=='object'||Array.isArray(row))invalid();
     const {id,zone,stamp,selector,mode,color}=row;
     const solid=mode==='solid';
     if(!['id','zone','stamp','selector','mode'].every(k=>Object.hasOwn(row,k))||
       Object.keys(row).length!==(solid?6:5)||
       typeof id!=='string'||!id.trim()||id.length>256||id.includes('\0')||
       !Number.isInteger(zone)||zone<0||zone>65535||
       typeof stamp!=='string'||!/^[a-f0-9]{16}$/.test(stamp)||
       ![7,9,40,43,54].includes(selector)||!['source','stock','solid'].includes(mode)||
       mode==='stock'&&selector===54||
       solid&&(!Object.hasOwn(row,'color')||typeof color!=='string'||!/^#[a-f0-9]{6}$/i.test(color)))invalid();
     const key=id+'\0'+zone;
     if(seen.has(key))invalid();
     seen.add(key);
   }
 }
 const copyOverrides=rows=>rows.map(row=>({...row}));
 function validate(state){
   if(!state)return;
   if(state.removed!==undefined)state={...zero(),...state};
   if(state.lensTint!==undefined&&!validLenses(state.lensTint))
     throw Error(t('灯罩颜色或不透明度无效','Invalid lens colour or opacity'));
   if(state.cabinTint!==undefined&&!['lift','raw'].includes(state.cabinTint))
     throw Error(t('内饰贴图设置无效','Invalid cabin texture setting'));
   if(state.cabinOverrides!==undefined)checkOverrides(state.cabinOverrides);
   if((state.finish!==undefined&&!Object.hasOwn(V.model.paintFinishes,state.finish))||
     !(state.color===''||/^#[a-f0-9]{6}$/i.test(state.color))||
     !sides.every(k=>Array.isArray(state[k])&&state[k].length===3&&state[k].every(n=>Number.isInteger(n)&&Math.abs(n)<=wheelLimit)))
     throw Error(t('车漆或轮位设置无效','Invalid paint or wheel adjustment'));
 }
 V.ui.oasisLook=(ctx,{paint,wheels,cabin},selected,refresh,focusWheel)=>{
   const {el,viewer,get,change,locked}=ctx;
   let state=zero();
   const pane=box=>{
     const node=document.createElement('div');node.dataset.osInput='';node.className='os-look';
     box.append(node);return node;
   };
   const palette=pane(paint);
   palette.id='nv-body-colour';
   paint.querySelector('#nv-paint-scope').after(palette);
   const swatches=[['#92f3d3','薄荷绿','Mint'],['#ff623b','橙色','Orange'],['#204fb3','蓝色','Blue'],
     ['#d82046','红色','Red'],['#f7de62','黄色','Yellow'],['#ebeeea','白色','White'],['#282e33','炭灰','Charcoal']];
   palette.innerHTML=`<strong></strong>
     <p role="status"></p>
     <div class="os-pigments">${swatches.map(([hex,cn,en])=>`<button type="button" data-color="${hex}" aria-label="${t(cn,en)}" title="${t(cn,en)} · ${hex}" style="--chip:${hex}"></button>`).join('')}
       <input type="color" aria-label="${t('自定义颜色','Custom colour')}" title="${t('自定义颜色','Custom colour')}"></div>
     <div class="os-tone"><output></output><button type="button" class="os-text">${t('还原颜色','Reset colour')}</button></div>`;
   const pigments=palette.querySelector('.os-pigments'),paintNote=palette.querySelector('p');
   const finish=document.createElement('label');
   finish.textContent=t('主漆质感','Paint finish');
   const material=document.createElement('select');material.id='nv-body-finish';
   material.add(new Option(t('自动 · 根据模型材质','Auto · Match model materials'),''));
   for(const key of Object.keys(V.model.paintFinishes))material.add(new Option(V.ui.paintFinishName(key),key));
   material.onchange=()=>{
     if(locked()||material.disabled)return;
     if(material.value)state.finish=material.value;else delete state.finish;
     update();
   };
   finish.append(material);palette.append(finish);
   const surfaces=V.ui.oasisSurfaces(ctx,()=>state.color,refresh);
   const mappedTrim=p=>(p.role==='内饰'||p.role!=='玻璃'&&!p.paintable&&V.cabin?.trim(p))&&
     p.uv&&Number.isInteger(p.imageIndex)&&
     p.color&&p.color.toLowerCase()!=='#ffffff'&&p.color!=='#000000'&&
     (p.alphaMode!=='BLEND'||p.alpha>=.99);
   let cabinPanel,cabinTint,cabinHelp;
   if(cabin){
     cabinPanel=pane(cabin);
     const label=document.createElement('label');
     label.textContent=t('内饰贴图底色','Cabin texture tint');
     cabinTint=document.createElement('select');cabinTint.id='nv-cabin-tint';
     cabinTint.add(new Option(t('保留底色（默认）','Keep model tint (default)'),''));
     cabinTint.add(new Option(t('减弱底色，适当提亮','Lighten the tint'),'lift'));
     cabinTint.add(new Option(t('去掉底色，仅用贴图','Use untinted textures'),'raw'));
     cabinTint.onchange=()=>{
       if(locked())return;
       if(cabinTint.value)state.cabinTint=cabinTint.value;else delete state.cabinTint;
       update();
     };
     label.append(cabinTint);cabinPanel.append(label);
     cabinHelp=document.createElement('p');cabinHelp.role='status';
     cabinPanel.append(cabinHelp);
   }
   const lenses=pane(paint);
   lenses.id='nv-lens-tint';lenses.hidden=true;
   lenses.innerHTML=`<strong>${t('灯罩调色','Lens tint')}</strong>
     <select id="nv-lens-side" aria-label="${t('选择灯罩','Choose lenses')}">
       <option value="front">${t('前灯罩','Front lenses')}</option>
       <option value="rear">${t('后灯罩','Rear lenses')}</option>
     </select>
     <div class="os-pigments"><label for="nv-lens-color">${t('颜色','Colour')} <output></output></label>
       <input id="nv-lens-color" type="color"></div>
     <label><span>${t('不透明度','Opacity')}<output></output></span>
       <input id="nv-lens-opacity" type="range" min="1" max="99" step="1">
       <span>${t('清透','Clear')}<i>${t('浓色','Deep tint')}</i></span></label>
     <button type="button" id="nv-lens-reset" class="os-text">${t('还原所选灯罩','Reset selected lenses')}</button>
     <p>${t('只调整模型中半透明灯罩的外观，车窗和灯光亮度保持不变。','Changes only the translucent lenses on this model. Windows and light brightness stay unchanged.')}</p>`;
   const side=lenses.querySelector('select'),tint=lenses.querySelector('input[type=color]');
   const opacity=lenses.querySelector('input[type=range]'),reset=lenses.querySelector('button');
   let lastModel,lastFront,groups,lensReport;
   // The fixture inspector can identify a complete source lens by its
   // texture. Never tint a whole GLB part for an individual cut or a
   // synthetic cover. Read defaults from the unedited fixture inspection.
   function setLensReport(model,lamps){
     if(model!==get().model)return;
     const front=el('front').value;
     if(lensReport?.model===model&&lensReport.front===front&&lensReport.report===lamps?.coverReport)return;
     lensReport=undefined;
     if(lamps?.coverReport){
       const rows=new Map((lamps.coverReport.parts||[]).map(row=>[row.id,row]));
       const sources=new Map((lamps.sourceLenses||[]).map(lens=>[lens.id,lens]));
       lensReport={model,front,report:lamps.coverReport,rows,sources};
     }
     lastModel=undefined;
     syncLenses();
     if(state.lensTint&&el('view').value==='source')viewer?.sync(edits(),null);
   }
   function lensGroups(){
     const {model}=get(),front=el('front').value;
     if(model===lastModel&&front===lastFront)return groups;
     lastModel=model;lastFront=front;
     if(lensReport&&(lensReport.model!==model||lensReport.front!==front))lensReport=undefined;
     groups={front:[],rear:[]};
     if(front)for(const p of model.parts){
       if(lensReport){
         const row=lensReport.rows.get(p.id),source=lensReport.sources.get(p.id);
         if(!source||row&&(row.role!=='cover'||row.split||
           Number.isInteger(row.coverFaces)&&row.coverFaces*3!==p.indices.length))continue;
         if(row&&sides.includes(source.side)&&V.model.lensTint.valid({color:source.color,opacity:source.alpha})){
           groups[source.side].push(source);
           continue;
         }
       }
       const key=V.model.lensSide(p,model.bounds,front);
       if(key)groups[key].push(p);
     }
     return groups;
   }
   function lensTones(){
     const parts=lensGroups(),tones={front:null,rear:null};
     for(const key of sides){
       const source=parts[key][0],tone=state.lensTint?.[key];
       if(source)tones[key]={color:tone?.color||source.color||'#ffffff',opacity:tone?.opacity??source.alpha};
     }
     return tones;
   }
   function syncLenses(){
     const parts=lensGroups(),first=sides.find(k=>parts[k].length);
     lenses.hidden=!first;
     if(!first)return;
     for(const option of side.options)option.disabled=!parts[option.value].length;
     if(!parts[side.value]?.length)side.value=first;
     const tone=lensTones()[side.value];
     tint.value=tone.color;
     opacity.value=Math.round(tone.opacity*100);
     const [hex,amount]=lenses.querySelectorAll('output');
     hex.textContent=tint.value.toUpperCase();amount.textContent=opacity.value+'%';
     reset.disabled=!state.lensTint?.[side.value];
   }
   side.onchange=syncLenses;
   tint.oninput=opacity.oninput=()=>{
     if(locked()||!lensGroups()[side.value]?.length)return;
     state.lensTint={...state.lensTint,[side.value]:{color:tint.value,opacity:Number(opacity.value)/100}};
     update();
   };
   reset.onclick=()=>{
     if(locked()||!state.lensTint?.[side.value])return;
     delete state.lensTint[side.value];
     if(!Object.keys(state.lensTint).length)delete state.lensTint;
     update();
   };
   const gap=pane(wheels),controls=pane(wheels),labels=[
     [t('内收','In'),t('轮距','Track'),t('外扩','Out')],
     [t('向后','Back'),t('前后位置','Position'),t('向前','Forward')]
   ];
   wheels.querySelector('.os-wheel-grid').nextSibling.after(gap,controls);
   gap.id='nv-wheel-gap';
   gap.innerHTML=`<strong>${t('轮拱间隙','Wheel arch gap')}</strong>
     <p>${t('两侧同步，范围 ±120 mm。正值向上收轮，负值向下放轮。','Both sides move together up to ±120 mm. Positive raises the wheels, negative lowers them.')}</p>`;
   const limits=`min="-${wheelLimit}" max="${wheelLimit}" step="1" value="0"`;
   const axle=()=>selected()?.endsWith('r')?'rear':'front';
   const gapRows=sides.map(k=>{
     const label=k==='front'?t('前轴','Front axle'):t('后轴','Rear axle');
     const name=label+t('车轮上下位移（毫米）',' wheel offset (mm)');
     const row=document.createElement('div');row.className='os-axle-gap';
     row.innerHTML=`<div><label for="nv-gap-${k}">${label}</label>
       <input type="number" id="nv-gap-${k}" aria-label="${name}" ${limits}> mm
       <button type="button" class="os-text" aria-label="${label} · ${t('还原间隙','Reset gap')}">${t('还原','Reset')}</button></div>
       <input type="range" id="nv-gap-${k}-range" aria-label="${label+t('车轮上下位移滑块',' wheel offset slider')}" ${limits}>
       <div class="os-gap-scale"><span>${t('下放','Lower')}</span><output></output><span>${t('收起','Raise')}</span></div>`;
     gap.append(row);
     const [number,range]=row.querySelectorAll('input'),reset=row.querySelector('button');
     function set(n){
       if(locked()||!Number.isInteger(n)||Math.abs(n)>wheelLimit)return;
       if(n===state[k][2])return;
       state[k][2]=n;update();
     }
     let initial;
     for(const field of [range,number]){
       field.onfocus=()=>{
         if(field===number)initial=state[k][2];
         if(!locked()&&axle()!==k)focusWheel?.('wheel_'+(selected()?.[6]||'l')+k[0]);
       };
       field.oninput=()=>set(field.valueAsNumber);
     }
     // Do not keep the first few digits of an invalid edit, e.g. 15 for 150.
     number.onblur=()=>{
       const n=number.valueAsNumber;
       if(!Number.isInteger(n)||Math.abs(n)>wheelLimit)set(initial);
       number.value=state[k][2];
     };
     reset.onclick=()=>set(0);
     return {k,number,range,reset,output:row.querySelector('output')};
   });
   gap.insertAdjacentHTML('beforeend',`<p>${t('间隙按原轮顶上方的车身估算，取左右较小值。请检查转向和悬挂压缩时是否碰擦。','Estimates use the smaller gap above the two source wheels. Check clearance when steering and under compression.')}</p>`);
   controls.innerHTML=`<strong></strong>${labels.map(([a,label,b],index)=>`<label><span>${label}<output></output></span>
     <input data-i="${index}" type="range" ${limits}><span>${a}<i>${b}</i></span></label>`).join('')}
     <button type="button" class="os-text">${t('还原本轴全部位移','Reset all axle offsets')}</button>`;
   const sliders=[...controls.querySelectorAll('input')],custom=palette.querySelector('input');
   // Vertical changes and redraws reuse the same body intersections.
   function syncGap(){
     if(wheels.hidden)return;
     const data=get(),{model}=data,front=el('front').value,scale=Number(el('scale').value);
     const corners=wheelParts(data),wheelSet=new Set(Object.values(corners).flat());
     const body=model.parts.filter(p=>!wheelSet.has(p)&&!data.removed.has(p.id));
     const signature=JSON.stringify([front,scale,...Object.values(corners).map(ps=>ps.map(p=>p.id))]);
     for(const row of gapRows){
       const {k,number,range,output,reset}=row,[x,y,z]=state[k];
       const pair=['l','r'].map(s=>corners[s+k[0]]);
       const ready=!!front&&scale>0&&pair.every(ps=>ps.length);
       if(k===axle())controls.hidden=!ready;
       range.disabled=number.disabled=!ready;reset.disabled=!z;
       range.value=z;
       if(number!==document.activeElement||number.valueAsNumber!==z)number.value=z;
       const key=signature+'/'+x+'/'+y;
       if(ready&&(row.model!==model||row.key!==key)){
         const {local}=V.native3engine.coordinates(model.bounds,front,scale);
         row.model=model;row.key=key;
         row.base=Math.min(...pair.map((ps,i)=>archGap(body,ps,wheelDelta(local,i?'r':'l',[x,y,0]),scale)));
       }
       const mm=ready?Math.round(row.base-z):NaN;
       output.classList.toggle('os-gap-alert',mm<=0);
       output.textContent=!ready?t('请检查轮组','Check wheel groups'):
         !Number.isFinite(mm)?t('请目视检查','Inspect visually'):
         mm<=0?t('可能碰擦','May rub')+' · '+mm+' mm':t('间隙约 ','Gap ≈ ')+mm+' mm';
     }
   }
   function edits(preview=true){
     const data=get(),{model,paintIds,removed}=data,rows=Object.create(null);
     if(state.color)for(const id of paintIds)rows[id]={color:state.color};
     if(state.finish)for(const id of paintIds)rows[id]={...rows[id],bodyFinish:state.finish};
     surfaces.simple(rows);
     if(state.cabinTint)for(const p of model.parts){
       if(!mappedTrim(p)||rows[p.id]?.color||paintIds.includes(p.id))continue;
       // Change only the colour multiplier. Keep the original texture, UV
       // set, alpha cutoff, per-part finish and source GLB untouched.
       const color=state.cabinTint==='raw'?'#ffffff':
         V.model._materials.colorHex(V.model._materials.linearColor(p.color).map(Math.sqrt));
       rows[p.id]={...rows[p.id],color};
     }
     if(preview&&state.lensTint)for(const side of sides){
       const tone=state.lensTint[side];
       if(tone)for(const p of lensGroups()[side])
         rows[p.id]={...rows[p.id],color:tone.color,lensOpacity:tone.opacity};
     }
     for(const id of removed)rows[id]={hidden:true};
     if(!state.front.some(Boolean)&&!state.rear.some(Boolean))return rows;
     const scale=Number(el('scale').value);if(!scale||!el('front').value)return rows;
     const {local}=V.native3engine.coordinates(model.bounds,el('front').value,scale),corners=wheelParts(data);
     for(const [k,j] of [['front','f'],['rear','r']]){
       const [x,y,z]=state[k];
       if(!x&&!y&&!z)continue;
       for(const side of ['l','r']){
         const offset=wheelDelta(local,side,state[k]);
         for(const {id} of corners[side+j])rows[id]={...rows[id],offset};
       }
     }
     return rows;
   }
   function syncPaint({model,paintIds,paintPrimary}){
     const enabled=ctx.paintEnabled(),body=enabled&&paintIds.length>0;
     // A wheel cover or a solid accent can take a fixed colour without
     // creating a game paint surface. Only the latter has a paint finish.
     const extras=enabled?surfaces.extraIds().length:0,canColour=body||extras>0;
     palette.hidden=!enabled;
     material.value=state.finish||'';
     finish.hidden=material.disabled=!body;
     pigments.hidden=custom.disabled=!canColour;
     for(const b of palette.querySelectorAll('[data-color]')){
       b.disabled=!canColour;
       b.setAttribute('aria-pressed',String(canColour&&b.dataset.color===state.color.toLowerCase()));
     }
     ctx.showPaintMatch(state.color);
     if(!enabled)return;
     el('paint-scope').hidden=!body;
     if(body)el('paint-count').textContent=t('主漆范围 · '+paintIds.length+' 件','Game paint · '+paintIds.length+(paintIds.length===1?' part':' parts'));
     palette.querySelector('strong').textContent=body?t('车身主色','Body colour'):extras?
       t('配件颜色','Accent colour'):t('车身沿用原色','Original body colour');
     let note='';
     if(body){
       if(extras)note=t('另有 '+extras+' 件配件跟随选色，导出后颜色固定。','Matching accents ('+extras+') keep this colour after export.');
     }else if(extras){
       note=t('仅 '+extras+' 件配件跟随选色。车身主漆和质感不变。','Only the selected accents change ('+extras+'). Body paint and finish stay unchanged.');
     }else if(model.parts.some(ctx.eligible)){
       note=t('尚未指定主漆。点选车身部件，选择「随主色」后即可调整颜色和质感。','No paint assigned. Pick a body panel and choose Match paint to enable colour and finish.');
     }else{
       const panels=model.parts.filter(p=>V.model.paintRoles.includes(p.role));
       note=panels.length&&panels.every(p=>Number.isInteger(p.imageIndex)&&p.alphaMode==='BLEND')?
         t('车身使用带透明度的贴图，没有可单独改色的主漆部件。','The body uses alpha-blended textures. Body colour and paint finish are unavailable.'):
         t('没有可用的主漆部件，无法调整车身主色和质感。','No panels support game paint. Body colour and paint finish are unavailable.');
     }
     paintNote.hidden=!note;
     if(paintNote.textContent!==note)paintNote.textContent=note;
     custom.value=state.color||paintPrimary||'#ffffff';
     palette.querySelector('.os-tone').hidden=!state.color;
     palette.querySelector('output').textContent=(canColour?'':t('未应用 · ','Inactive · '))+state.color.toUpperCase();
   }
   function sync(){
     const data=get(),{model,paintIds}=data;
     if(cabinPanel){
       const count=model.parts.filter(p=>mappedTrim(p)&&!paintIds.includes(p.id)).length;
       cabinPanel.hidden=!count&&!state.cabinTint;
       cabinTint.value=state.cabinTint||'';
       const note=!count?t('当前没有可调整的内饰贴图。','No cabin textures can be adjusted.'):
         el('appearance').value!=='source'?t('要导出内饰贴图，请在外观中选择「原色图集」。','Choose Source atlas in Paint to export cabin textures.'):
         t('适用于 '+count+' 个内饰分件。切到第一人称可对比效果。','Applies to '+count+' interior '+(count===1?'part':'parts')+'. Compare in first person.');
       if(cabinHelp.textContent!==note)cabinHelp.textContent=note;
     }
     surfaces.rescan();
     syncLenses();
     syncPaint(data);
     const k=axle();
     syncGap();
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
   function setColour(value){
     if(locked()||value&&custom.disabled)return;
     if(get().showPaint)el('paint-highlight').click();
     if(state.color===value)return;
     state.color=value;update();
   }
   for(const b of palette.querySelectorAll('[data-color]'))b.onclick=()=>setColour(b.dataset.color);
   custom.oninput=()=>setColour(custom.value);
   palette.querySelector('.os-text').onclick=()=>setColour('');
   controls.querySelector('button').onclick=()=>{state[axle()]=[0,0,0];update()};
   sliders.forEach((s,i)=>s.oninput=()=>{state[axle()][i]=Number(s.value);update()});
   const cabinOverrides=()=>copyOverrides(state.cabinOverrides||[]);
   function applyCabinOverrides(rows){
     if(locked())return;
     checkOverrides(rows);
     if(rows.length)state.cabinOverrides=copyOverrides(rows);
     else delete state.cabinOverrides;
     // Per-region bindings are only meaningful on the assembled vehicle.
     // Invalidate the result without painting a whole source primitive.
     change();
   }
   // A reopened project may build before the fixture inspector is opened.
   // The native shader applies saved tints only to identified source lenses.
   return {...surfaces,sync,edits,cabinOverrides,applyCabinOverrides,color:()=>state.color,lensTones,setLensReport,lensTint:()=>copyLenses(state.lensTint),finish:()=>state.finish,check:validate,restore(data){
     validate(data);
     const {color,front,rear}={...zero(),...data};
     state={color,front:[...front],rear:[...rear]};
     const lenses=copyLenses(data?.lensTint);
     if(lenses)state.lensTint=lenses;
     if(data?.finish)state.finish=data.finish;
     if(data?.cabinTint)state.cabinTint=data.cabinTint;
     if(data?.cabinOverrides?.length)state.cabinOverrides=copyOverrides(data.cabinOverrides);
   },
     save:()=>get().removed.size||state.color||state.lensTint||state.finish||state.cabinTint||state.cabinOverrides||state.front.some(Boolean)||state.rear.some(Boolean)?
       {oasisLook:{...state,...(state.cabinOverrides?{cabinOverrides:cabinOverrides()}:{})}}:{}};
 };
 V.ui.oasisLook.check=validate;
})();
