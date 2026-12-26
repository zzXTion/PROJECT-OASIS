// Per-part source vs packaged colour proof in the build result.
(()=>{
  'use strict';
  const V=globalThis.VW;
  V.ui.cabinReview=function(host,s,api){
    const a=s.appearance,f=a?.cabinFidelity;
    if(!f&&!api)return;
    const en=V.i18n.locale==='en',t=(zh,us)=>en?us:zh;
    function add(parent,tag,text,cls){
      const el=document.createElement(tag);
      if(cls)el.className=cls;
      if(text!=null)el.textContent=text;
      parent.append(el);
      return el;
    }
    const index=rows=>new Map(rows?.map(p=>[p.id,p]));
    const names=new Map(s.assignments?.map(p=>[p.id,p.name]));
    const decals=index(a?.cabinDecals?.parts),samples=index(a?.cabinMaterialStudy?.samples);
    const stock=index(a?.interior?.parts),screens=index(a?.interiorDisplay?.parts),detail=index(a?.interiorDetail?.parts);
    const features=index(a?.interiorFeatures),owners=index(a?.cabinOwnership),parts=index(a?.cabinParts);
    const kinds={wood:t('木饰','Wood'),lacquer:t('亮漆','Lacquer'),carbon:t('碳纤维','Carbon fibre'),metal:t('金属','Metal'),leather:t('皮革','Leather'),
      plastic:t('塑料','Plastic'),fabric:t('织物','Fabric'),suede:t('绒面革','Suede'),rubber:t('橡胶','Rubber'),
      graphic:t('文字与图案','Graphics'),display:t('仪表与屏幕','Displays'),unknown:t('材质待确认','Uncertain material'),
      badge:t('车标','Badge'),legend:t('图标与按键','Icons and controls'),weave:t('缝线','Stitching'),cutout:t('透明裁切','Cutout'),
      perforated:t('穿孔','Perforated'),fine:t('细纹','Fine grain'),'small-grain':t('颗粒','Grained'),plain:t('素面','Plain')};
    const finish=selector=>{
      const key=V.cabin?.fromSelector(selector);
      return (en?kinds[key]:V.cabin?.finishes[key]?.label)||t('饰面','Finish');
    };
    const ownership={'seat-group':t('座椅分组','Seat group'),'cabin-group':t('座舱分组','Cabin group'),
      'seat-zone':t('座椅区域','Seat area'),'cockpit-zone':t('驾驶区','Cockpit'),
      'cabin-shell':t('座舱整体','Cabin shell'),'door-lining':t('车门内衬','Door lining')};
    const channel={base:t('底色','Base colour'),normal:t('法线','Normals'),vertex:t('顶点色','Vertex colour'),
      mr:t('金属度与粗糙度','Metal/rough'),ao:t('环境遮蔽','Occlusion'),specular:t('镜面强度','Specular'),
      specularColor:t('镜面颜色','Specular colour'),clearcoat:t('清漆','Clearcoat'),clearcoatRoughness:t('清漆粗糙度','Coat roughness'),
      transmission:t('透射','Transmission'),sheenColor:t('绒光颜色','Sheen colour'),sheenRoughness:t('绒光粗糙度','Sheen roughness')};
    const reasons={manual:t('手动设置','Manual'),trim:t('装饰件','Trim'),artwork:t('原有图案或屏幕','Artwork or screen'),
      regions:t('旧版保留混合材质','Legacy mixed surface'),alpha:t('保留透明区域','Keep alpha'),
      unavailable:t('缺少材质采样','No material sample'),empty:t('无有效表面','No valid surface'),
      'measurement-mismatch':t('分区面积校验不一致','Region area mismatch'),
      'no-compatible-record':t('未找到兼容的原车材质','No compatible stock material'),
      'authored-detail':t('保留源细节','Keep authored detail'),'authored-weave':t('保留编织纹理','Keep weave'),
      'colour-contrast':t('底色对比强','High colour contrast'),'isolated-relief':t('局部浮雕','Localised relief'),
      'authored-marking':t('模型标记','Authored marking'),'missing-detail-map':t('缺少细节图','Missing detail map'),
      'shared-lamp-slot':t('与灯组共用配色槽','Shared lamp slot'),graphic:kinds.graphic,uncertain:kinds.unknown,
      blend:t('半透明','Translucent'),mask:t('遮罩裁切','Alpha mask'),'missing-alpha':t('透明度未知','Unknown opacity'),
      'zero-area':t('面积为零','Zero area'),'vertex-color':channel.vertex,contrast:t('高对比图案','High contrast'),
      'missing-texture':t('缺少贴图','Missing map'),transmission:channel.transmission,capacity:t('分区数量受限','Region limit'),
      'unverified-metal':t('金属依据不足，避免误用镜面','Unverified metal, avoid mirror finish'),
      'glossy-weave':t('高光编织纹，注意镜面反射','Glossy weave, check reflections'),
      'mixed-surface-map':t('金属度或粗糙度混合','Mixed metal or roughness'),
      'unverified-composite':t('缺少编织纹依据','Unverified weave'),'insufficient-evidence':t('材质依据不足','Insufficient evidence'),
      'unknown-pbr':t('表面参数未知','Unknown surface properties'),'unknown-substrate':t('底材待确认','Unknown substrate'),
      'conflicting-material-hint':t('材质标注与采样冲突','Material hints conflict with samples'),
      'missing-source':t('缺少源贴图','Missing source maps'),'grille-or-vent':t('格栅或风口','Grille or vent'),
      'unresolved-periodic-surface':t('周期性纹理待确认','Unresolved periodic texture'),
      'unresolved-surface':t('表面信息不全','Incomplete surface data'),
      'no-signal':t('无发光信号','No emission signal'),'manual-color':t('手动颜色','Manual colour'),
      'alpha-layer':t('透明图层','Alpha layer'),'missing-map':t('缺少贴图','Missing map'),'shared-chart':t('共用图块','Shared tile'),
      'missing-chart':t('缺少图块','Missing tile'),'coverage-budget':t('覆盖面积受限','Coverage budget'),overlap:t('图块重叠','Overlap'),
      black:t('发光像素全黑','Black emission'),'below-precision':t('发光值低于存储精度','Emission below precision'),
      'no-surface':t('缺少基础表面','No base surface'),'not-cabin':t('非座舱部件','Outside cabin'),unresolved:t('贴图未解析','Unresolved maps')};
    const percent=v=>Math.round(1000*v)/10+'%';
    const join=xs=>[...new Set(xs.filter(Boolean))].join(' · ');
    const levels=['hi','mid','base'],lod={hi:t('高模','High'),mid:t('中模','Medium'),base:t('低模','Low')};
    const routes={pane:t('独立透明面','Cabin lens'),stock:t('原车库','Stock'),relief:t('原车库＋源法线','Stock + source normals'),
      atlas:t('模型图集','Source atlas'),display:t('独立发光屏幕','Emissive screen'),absent:t('未写入','Absent'),unknown:t('未核实','Unverified')};
    // Only readback can establish the actual binding. A mixed parent has
    // no single binding and a reduced LOD may omit entire regions.
    function actual(layer,i){
      if(!layer)return;
      const z=i==null?layer:layer.zones?.find(row=>row.zone===i);
      if(!z?.faces)return i!=null&&layer.faces&&!layer.zones?'unknown':'absent';
      const key=z.binding;
      if(key==='@display')return 'display';
      if(key?.startsWith('z:pane:'))return 'pane';
      if(key?.startsWith('r:'))return 'relief';
      if(key?.startsWith('s:'))return 'stock';
      return key&&key!=='atlas'?'unknown':'atlas';
    }
    function regions(r){
      const f=features.get(r.id),p=stock.get(r.id);
      const zs=f?.zones?.length?f.zones:p?.zones?.length?p.zones:[f];
      return zs.map((z,i)=>{
        const split=zs.length>1;
        const paths=Object.fromEntries(levels.map(l=>[l,actual(r.layers[l],split?i:null)]));
        return {zone:z,plan:p?.zones?.[i]??p,paths};
      });
    }
    // Edits are staged locally until Apply. A saved region belongs to exactly
    // one source partition, even when a regroup has reused the part ID.
    function choices(){
      const key=r=>JSON.stringify([r.id,r.zone,r.stamp]);
      const saved=new Map(api.get().map(r=>[key(r),r])),draft=new Map(saved);
      const types=[40,43,54,7,9];
      const why={uncertain:t('材质依据不足','Insufficient evidence'),conflict:t('材质与通道信息冲突','Conflicting material or channel data'),
        weak:t('识别置信度偏低','Low confidence'),verified:t('有材质依据','Supported by samples'),
        missing:t('缺少有效采样','Missing samples'),protected:t('受保护的表面','Protected surface')};
      const regions=(a?.cabinChoices||[]).filter(r=>r.editable&&types.includes(r.selector))
        .sort((x,y)=>Number(!!y.uncertain)-Number(!!x.uncertain)||y.faces-x.faces)
        .map((r,ordinal)=>{
          const part=r.label||names.get(r.id)||r.id,number=t('分区 ','Region ')+(r.zone+1);
          const title=join([part,r.id,number]),reason=why[r.reason]||why.uncertain;
          const group=ownership[owners.get(r.id)?.reason];
          const b=r.bounds,whole=a.cabinChoiceBounds;
          let position='';
          if(b?.length===6&&whole?.length===6&&b.every(Number.isFinite)&&whole.every(Number.isFinite)){
            const center=(b[0]+b[3]-whole[0]-whole[3])/2,width=whole[3]-whole[0];
            position=b[3]-b[0]>width*.65?t('横跨两侧','Across cabin'):
              Math.abs(center)<width*.10?t('中间','Centre'):center<0?t('左侧','Left'):t('右侧','Right');
          }
          // An area label is approximate. Preserve the original ID and mesh
          // name for inspection, but avoid requiring users to recognise them.
          const knownName=/^(?:object|mesh|node|part|primitive)[ _.-]*\d+(?:[ _.-]*\d+)*$/i.test(part)||part===r.id?'':part;
          const readable=join([position,group||knownName,t('区域 ','Area ')+(ordinal+1)]);
          const auto=r.autoSelector??r.selector;
          return {r,k:key(r),auto,title,readable,reason,search:[title,readable,reason,auto,finish(auto),V.cabin?.fromSelector(auto)].join(' ').toLowerCase()};
        });
      if(!regions.length&&!saved.size)return;
      const known=new Map(regions.map(item=>[item.k,item]));
      const uncertain=regions.filter(item=>item.r.uncertain).length;
      const panel=add(host,'details',null,'nv-cabin-materials');
      panel.id='nv-cabin-choices';
      panel.dataset.osInput='';
      panel.oninput=panel.onchange=e=>e.stopPropagation();
      panel.onkeydown=e=>{
        if(e.key==='Enter'&&e.target.tagName==='INPUT'&&e.target.type==='search')e.preventDefault();
        e.stopPropagation();
      };
      const summary=add(panel,'summary');
      function field(parent,tag,id,label){
        const line=add(parent,'label',label),el=add(line,tag);
        el.id='nv-cabin-choice-'+id;
        el.setAttribute('aria-label',label);
        return el;
      }
      function option(el,value,text){
        const op=add(el,'option',text);
        op.value=String(value);
        return op;
      }
      function button(parent,id,label,fn){
        const b=add(parent,'button',label,'os-action');
        b.id='nv-cabin-choice-'+id;b.type='button';
        b.onclick=()=>{if(!api.locked()&&!b.disabled)fn()};
        return b;
      }
      if(api.bindPick)add(panel,'small',t('可在模型上点选内饰，列表会只显示这块零件的区域。','Pick a cabin part on the model to see only its areas.'));
      const scope=add(panel,'div',null,'nv-two');
      const filter=field(scope,'select','filter',t('筛选','Filter'));
      const pending=option(filter,'uncertain',t('建议查看','Suggested')+' · '+uncertain);
      const manual=option(filter,'manual','');
      let pickedId='';
      const picked=api.bindPick&&option(filter,'picked',t('模型选中部件','Picked part'));
      if(picked)picked.hidden=true;
      option(filter,'all',t('全部可调整','All editable')+' · '+regions.length);
      filter.value=uncertain?'uncertain':'all';
      const query=field(scope,'input','query',t('按位置或材质找','Location or material'));
      query.type='search';query.placeholder=t('如 左侧、皮革','e.g. left, leather');
      const region=field(panel,'select','region',t('部位与分区','Part and region'));
      const description=add(panel,'p');
      const location=add(panel,'details',null,'os-location');
      add(location,'summary',t('查看位置与识别依据','Location and source details'));
      const locator=add(location,'div');
      locator.id='nv-cabin-choice-location';
      let lastLocation;
      function locate(row){
        if(row&&row===lastLocation)return;
        lastLocation=row;
        locator.replaceChildren();locator.hidden=true;
        const car=a?.cabinChoiceBounds,b=row?.bounds;
        const valid=v=>v?.length===6&&v.every(Number.isFinite)&&[0,1,2].every(i=>v[i]<=v[i+3]);
        if(!valid(car)||!valid(b)||[0,1,2].some(i=>car[i+3]<=car[i]||b[i]<car[i]-.002||b[i+3]>car[i+3]+.002))return;
        // Viewed from above and the vehicle's left. Both views point forward
        // to the left, so positive X and positive Z respectively project up.
        const scale=Math.min(210/(car[4]-car[1]),132/(car[3]-car[0]+car[5]-car[2]));
        const length=(car[4]-car[1])*scale,left=(300-length)/2;
        const topHeight=(car[3]-car[0])*scale,sideHeight=(car[5]-car[2])*scale;
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
        svg.setAttribute('viewBox','0 0 300 '+(topHeight+sideHeight+59));
        svg.setAttribute('width','100%');
        svg.setAttribute('role','img');
        svg.setAttribute('aria-label',t('分区范围估计，车头朝左，俯视图上方为车辆右侧','Estimated region bounds. Front points left. Vehicle right is up in plan view.'));
        svg.style.display='block';svg.style.maxWidth='350px';svg.style.margin='auto';
        locator.append(svg);
        function draw(tag,attrs,label){
          const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
          for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));
          if(label)el.textContent=label;
          svg.append(el);
        }
        const mark=(x,y,label)=>draw('text',{x,y,fill:'currentColor','font-size':12,'text-anchor':'middle'},label);
        for(const [axis,y,h] of [[0,18,topHeight],[2,53+topHeight,sideHeight]]){
          mark(22,y+h/2+4,t('车头','Front'));mark(278,y+h/2+4,t('车尾','Rear'));
          mark(150,y-5,axis?t('左侧视图 · 上','Left view · Up'):t('俯视图 · 右侧','Top view · Right'));
          if(!axis)mark(150,y+h+13,t('左侧','Left'));
          draw('rect',{x:left,y,width:length,height:h,fill:'#86939d','fill-opacity':.09,stroke:'#86939d'});
          draw('path',{d:'M'+left+' '+(y+h/2)+'h'+length+' M150 '+y+'v'+h,stroke:'#86939d','stroke-dasharray':'3 3'});
          const x=left+(car[4]-b[4])*scale,v=y+(car[axis+3]-b[axis+3])*scale;
          const w=(b[4]-b[1])*scale,d=(b[axis+3]-b[axis])*scale;
          draw('rect',{x,y:v,width:w,height:d,fill:'#ff993c','fill-opacity':.45,stroke:'#ff993c'});
          draw('circle',{cx:x+w/2,cy:v+d/2,r:3,fill:'#ff993c',stroke:'#542900'});
        }
        add(locator,'small',t('橙色框为分区范围估计，圆点为中心。','Orange box shows estimated bounds. Dot marks the centre.'));
        locator.hidden=false;
      }
      const evidence=add(location,'small');
      const preview=add(location,'div',null,'nv-cabin-avg');
      function swatch(label,value){
        const chip=add(preview,'span');
        add(chip,'i').style.backgroundColor=value;
        chip.append(label+' '+value.toUpperCase());
      }
      const edit=add(panel,'div',null,'nv-two');
      const selector=field(edit,'select','selector',t('基础材质','Base finish'));
      for(const n of types)option(selector,n,finish(n));
      const mode=field(edit,'select','mode',t('表面颜色','Surface colour'));
      option(mode,'auto',t('自动','Automatic'));
      option(mode,'source',t('保留原贴图','Keep texture'));
      const native=option(mode,'stock',t('原车材质配色','Stock material'));
      option(mode,'solid',t('自选纯色','Solid colour'));
      const tone=add(panel,'div',null,'nv-cabin-avg');
      const picker=field(tone,'input','color',t('选择纯色','Pick colour'));
      picker.type='color';
      picker.style.width='100%';
      picker.style.minWidth='76px';
      const hint=add(panel,'small');
      const actions=add(panel,'div',null,'nv-two');
      const reset=button(actions,'reset',t('本区恢复自动','Reset region'),()=>{draft.delete(region.value);refresh()});
      const clear=button(actions,'clear',t('全部恢复自动','Reset all'),()=>{draft.clear();refresh()});
      const stale=button(panel,'stale','',()=>{
        for(const k of draft.keys())if(!known.has(k))draft.delete(k);
        refresh();
      });
      const status=add(panel,'p');
      status.setAttribute('aria-live','polite');
      const submit=add(panel,'div',null,'nv-two');
      const undo=button(submit,'undo',t('撤销暂存','Discard draft'),()=>{
        draft.clear();for(const [k,v] of saved)draft.set(k,v);
        refresh();
      });
      const apply=button(submit,'apply',t('应用全部修改','Apply changes'),()=>{
        try{api.apply([...draft.values()].map(v=>({...v})))}
        catch(e){status.textContent=e.message}
      });
      function update(){
        const active=known.get(region.value),choice=draft.get(region.value);
        locate(active?.r);
        preview.replaceChildren();
        edit.hidden=!active;
        tone.hidden=!active||choice?.mode!=='solid';
        hint.hidden=!active;
        if(active){
          const {r,auto,title,reason}=active;
          selector.value=String(choice?.selector??auto);
          mode.value=choice?.mode??'auto';
          native.disabled=!r.stock?.includes(Number(selector.value));
          const rgb=r.rgb?.map(n=>Math.max(0,Math.min(255,Math.round(n))).toString(16).padStart(2,'0')).join('');
          const base=rgb?'#'+rgb:null;
          const value=choice?.color||base||'#404040';
          if(picker.value!==value)picker.value=value;
          if(base)swatch(t('源底色','Source'),base);
          if(choice?.mode==='solid')swatch(t('自选色','Chosen'),value);
          evidence.textContent=join([title,reason,r.faces+t(' 面',' faces')]);
          const explain={conflict:t('贴图和材质给出的线索不一致。','Texture and material disagree.'),
            missing:t('缺少可用贴图信息。','Texture information is missing.'),
            weak:t('表面特征不明显。','The surface is hard to identify.'),
            uncertain:t('无法确定这块的材质。','Material is uncertain.')};
          description.textContent=join([t('建议使用','Suggested finish')+' '+finish(auto),explain[r.reason]]);
          location.hidden=false;
          hint.textContent=mode.value==='solid'||mode.value==='stock'?
            t('将替换本区原图，包括图中的文字和标记。','This replaces the texture, including printed marks.'):
            mode.value==='source'?t('保留模型贴图，无贴图时沿用模型底色。','Uses the source map or its base colour if untextured.'):
            t('改材质时默认保留原贴图。','Changing the finish keeps the texture by default.');
          if(native.disabled)hint.textContent+=t(' 该材质暂无可用的原车配色。',' No compatible stock palette for this finish.');
        }else{
          location.hidden=true;
          description.textContent=t('没有找到符合条件的区域。可清空搜索或切换到全部。','No matches. Clear search or show all areas.');
        }
        const unmatched=[...draft.keys()].filter(k=>!known.has(k)).length;
        const edited=draft.size-unmatched;
        manual.textContent=t('已手动指定','Manual')+' · '+edited;
        pending.disabled=!uncertain;
        stale.hidden=!unmatched;
        stale.textContent=t('清除未匹配的设置','Remove unmatched settings')+' · '+unmatched;
        reset.disabled=!active||!choice;
        clear.disabled=!draft.size;
        let changes=0;
        for(const k of new Set([...draft.keys(),...saved.keys()])){
          const x=draft.get(k),y=saved.get(k);
          if(x?.mode!==y?.mode||x?.selector!==y?.selector||x?.color!==y?.color)changes++;
        }
        const pendingReview=regions.filter(item=>item.r.uncertain&&!draft.has(item.k)).length;
        summary.textContent=join([t('逐项调整内饰','Adjust cabin finishes'),
          edited&&t('手动 ','Manual ')+edited,unmatched&&t('未匹配 ','Unmatched ')+unmatched]);
        undo.disabled=apply.disabled=!changes;
        status.textContent=changes?changes+t(' 项修改尚未应用。',' pending changes.'):'';
        status.hidden=!changes;
        submit.hidden=!changes;
        actions.hidden=!draft.size;
        if(api.rebuild)apply.textContent=t('应用并重新生成','Apply & rebuild');
        api.onStatus?.({changes,unmatched,pendingReview,total:regions.length,edited});
      }
      function caption(item){
        const choice=draft.get(item.k);
        return (choice?'● ':'')+finish(choice?.selector??item.auto)+' · '+item.readable;
      }
      function refresh(){
        const previous=region.value,q=query.value.trim().toLowerCase();
        region.replaceChildren();
        let first;
        for(const item of regions){
          const {k,r}=item;
          const assigned=draft.get(k)?.selector;
          if(filter.value==='picked'&&r.id!==pickedId||filter.value==='uncertain'&&!r.uncertain||filter.value==='manual'&&!assigned||
            !item.search.includes(q)&&!(assigned&&(assigned+' '+finish(assigned)+' '+V.cabin?.fromSelector(assigned)).toLowerCase().includes(q)))continue;
          const op=option(region,k,caption(item));
          Object.assign(op.dataset,{id:r.id,zone:String(r.zone),stamp:r.stamp,uncertain:String(!!r.uncertain),stock:(r.stock||[]).join(',')});
          if(first===undefined||k===previous)first=k;
        }
        region.disabled=first===undefined;
        region.value=first??'';
        update();
      }
      function stage(){
        const item=known.get(region.value);
        if(!item||api.locked())return;
        const {id,zone,stamp,stock}=item.r,n=Number(selector.value);
        if(mode.value==='auto')draft.delete(item.k);
        else{
          if(mode.value==='stock'&&!stock?.includes(n))mode.value='source';
          // Replacing an obsolete partition at this address must not emit
          // two settings for one part/region. Unrelated stale entries stay.
          if(!draft.has(item.k))for(const [k,prev] of draft)if(prev.id===id&&prev.zone===zone)draft.delete(k);
          draft.set(item.k,{id,zone,stamp,selector:n,mode:mode.value,...(mode.value==='solid'?{color:picker.value}:{})});
        }
        if(filter.value==='manual'&&!draft.has(item.k))return refresh();
        region.selectedOptions[0].textContent=caption(item);
        update();
      }
      api.bindPick?.(id=>{
        const matches=regions.filter(item=>item.r.id===id);
        if(!matches.length)return false;
        panel.open=true;
        pickedId=id;picked.hidden=false;
        picked.textContent=t('点选的零件','Picked part')+' · '+matches.length;
        filter.value='picked';query.value='';
        refresh();
        return true;
      });
      function followSelection(){
        api.highlight?.(known.get(region.value)?.r.id);
      }
      query.oninput=filter.onchange=()=>{refresh();followSelection()};
      region.onchange=()=>{update();followSelection()};
      selector.onchange=()=>{if(mode.value==='auto')mode.value='source';stage()};
      mode.onchange=picker.oninput=picker.onchange=stage;
      refresh();
      return panel;
    }
    if(api){
      const panel=choices();
      if(api.choicesOnly)return panel;
    }
    if(!f)return;
    const rows=f.parts.map(r=>({r,zones:regions(r)}));
    const count=f.parts.filter(r=>r.layers.hi.faces).length;
    const view=add(host,'details',null,'nv-cabin-review');
    add(view,'summary',t('内饰还原核对','Cabin check')+' · '+count+' / '+f.parts.length+t(' 件进入高模',' parts in high detail'));
    const color=(el,c)=>{
      if(!c){el.textContent='—';return}
      const swatch=add(el,'i');
      swatch.style.backgroundColor='rgb('+c.map(Math.round).join(',')+')';
      el.append(c.map(Math.round).join(' '));
    };
    const avg=add(view,'div',null,'nv-cabin-avg');
    for(const [label,val] of [[t('源底色','Source'),f.source],[t('图集','Atlas'),f.atlas]]){
      const block=add(avg,'div');add(block,'small',label);color(add(block,'span'),val);
    }
    const aux=add(avg,'div');add(aux,'small',t('写入法线','Normals'));
    add(aux,'span',(a.cabinNormals?.accepted??0)+' / '+f.parts.length);
    add(view,'p',t('按三角面面积加权，色块表示平均 RGB。图集包含贴花和静态仪表，成品从高模的实际 UV 重新采样。游戏内光照和反射需实测。','Area-weighted RGB. The atlas includes decals and static instruments. Output uses UVs decoded from the high-detail model. Check lighting and reflections in game.'));
    if(a.interior){
      const paths=rows.flatMap(row=>row.zones.map(z=>z.paths.hi));
      const relief=paths.filter(k=>k==='relief').length,lit=paths.filter(k=>k==='display').length;
      const native=relief+paths.filter(k=>k==='stock').length,atlas=paths.filter(k=>k==='atlas').length;
      const pane=paths.filter(k=>k==='pane').length;
      const weave=rows.flatMap(row=>row.zones).filter(z=>z.paths.hi==='stock'&&z.plan?.detailChannels?.color==='native-weave').length;
      const countMasks=type=>[...detail.values()].filter(d=>d.tiers?.hi===type).length;
      const clipped=countMasks('contour'),compact=countMasks('compact'),limited=countMasks('budget');
      add(view,'b',t('高模实际绑定','Verified high-detail bindings'));
      add(view,'p',join([t('原车库 ','Stock ')+native+t(' 区',' regions')+
        (relief?t('（含源法线 ',' (source normals ')+relief+t(' 区）',')'):''),
        routes.atlas+' '+atlas+t(' 区',' regions'),routes.display+' '+lit+t(' 区',' regions'),
        pane&&routes.pane+' '+pane+t(' 区',' regions'),weave&&t('原车碳纤维 ','Native carbon ')+weave+t(' 区',' regions'),
        clipped&&t('轮廓裁切 ','Traced masks ')+clipped+t(' 件',' parts'),
        compact&&t('紧凑裁切 ','Compact masks ')+compact+t(' 件',' parts'),
        limited&&t('面数受限 ','Geometry limited ')+limited+t(' 件',' parts')]));
      add(view,'small',t('未分区的分件按一区计。原车库材质由游戏着色，高模色块只统计图集和屏幕底色。','Unsplit parts count as one region. Output RGB includes atlas and screen base colours only. The game shades stock finishes.'));
      for(const [id,d] of detail)if(d.kind==='badge')
        add(view,'small',t('内饰徽标 ','Cabin badge ')+(names.get(id)||id)+' · '+id+(d.tile?' · '+d.tile.join(' × ')+' px':''));
    }
    if(a.cabinMaterialStudy){
      const m=a.cabinMaterialStudy;
      add(view,'small',t('读取金属粗糙度图 ','Packed metal/rough maps ')+m.read+' · '+
        t('混合材质分区 ','Mixed parts ')+m.mixed+' · '+t('手动保留 ','Manual ')+m.authored);
    }
    if(a.cabinNative){
      const plan=a.cabinNative;
      const details=add(view,'details',null,'nv-cabin-materials');
      add(details,'summary',t('原车材质配套','Stock material records')+' · '+plan.profiles.length+
        (plan.group==='auto'?'':t(' · 实验 ',' · Probe ')+plan.group));
      if(plan.chart)add(details,'p',t('此车写入了测量色卡，色差仅供核对输入。','This vehicle contains test swatches. Its RGB error includes the chart.'));
      add(details,'p',t('每项保留原车的整条配色记录。贴图和染色参数是转换选择，颜色与亮度需在游戏里复核。','Each slot keeps one complete stock record. Check the texture and tint choices in game.'));
      for(const p of plan.profiles){
        const item=add(details,'article');
        add(item,'b',finish(p.selector)+' · '+p.selector);
        const binding=p.baseControl?t('线性常量 / 原色','Linear constant / source'):
          p.white===8?t('原色 / 白','Source / white'):p.white===0?t('白 / 原色','White / source'):t('原色 / 原色','Source / source');
        add(item,'small',(a.interior?t('图集路径 ','Atlas path '):'')+'0 / 8  ·  '+binding+'  ·  UV 14/15 (0, '+p.auxY+')  ·  Tint '+p.tint.join(' / '));
        add(item,'small',t('主配色与表面 ','Paint and surface ')+p.paint+' / '+p.surface+
          t(' · 两层 ',' · Layers ')+p.first+' / '+p.second);
        if(p.source)add(item,'small',t('分区粗糙度 ','Region roughness ')+p.source.roughness.toFixed(3)+
          t(' · 金属度 ',' · Metalness ')+p.source.metallic.toFixed(3));
        const support=p.fallback?t('证据不足，沿用旧路径','Insufficient evidence, legacy path'):
          p.selectorEvidence?t('贴图和坐标参考同槽其他配色','Texture and UV evidence includes other colours in this slot'):
          t('贴图和坐标依据同一记录','Texture and UV evidence from this record');
        add(item,'small',t('同记录高模用车数 ','Stock cars using this record ')+p.usedCars+' · '+support);
        const native=a.interior?.catalogue?.find(r=>r.selector===p.selector);
        if(native)add(item,'small',(native.interior?t('内饰专用','Interior'):t('共用材质','Shared material'))+
          t(' · 同配色可用预设 ',' · Compatible presets ')+native.compatible+
          t(' · 镜面风险分区 ',' · Reflection risks ')+native.guarded+' / '+native.regions);
      }
    }
    const alpha={opaque:t('不透明','Opaque'),blend:reasons.blend,mask:reasons.mask,unknown:reasons['missing-alpha']};
    function material(s){
      if(!s)return '';
      return join([[t('粗糙度','Roughness'),s.roughness,s.roughnessKnown],[t('金属度','Metalness'),s.metallic,s.metallicKnown],
        [channel.specular,s.specular],[t('折射率','IOR'),s.ior],[channel.clearcoat,s.clearcoat],
        [channel.clearcoatRoughness,s.clearcoatRoughness],[channel.transmission,s.transmission],[t('绒光','Sheen'),s.sheen]]
        .filter(([,v,known])=>known!==false&&Number.isFinite(v)).map(([k,v])=>k+' '+v.toFixed(3))
        .concat(s.dielectricF0?t('非金属正入射反射率 ','Dielectric F0 ')+s.dielectricF0.map(percent).join('/'):''));
    }
    function describe(r,{zone:z,plan:p,paths},i,multi){
      const e=z?.evidence,screen=screens.get(r.id),sample=samples.get(r.id);
      const selector=z?.selector??p?.selector??parts.get(r.id)?.selector??sample?.selector??r.layers.hi.selectors[0];
      const manual=z?.manual,base=manual?null:z?.base,channels=p?.detailChannels;
      const skip=manual||sample?.decision==='manual'?'manual':p?.material&&channels?undefined:z?.skip||p?.reason;
      const evidence=e?.evidence,risk=evidence?.risk;
      const keep=paths.hi==='pane'||paths.hi==='display'?true:p?.material&&channels?p.path==='stock-normal':z?.protected||e?.protected||e?.keepGraphic||
        ['manual','alpha','regions','artwork','authored-detail','authored-weave','graphic','shared-lamp-slot'].includes(skip);
      const used=levels.some(l=>['stock','relief'].includes(paths[l]));
      const fallback=levels.filter(l=>p?.material&&paths[l]==='atlas');
      const declined=['no-compatible-record','measurement-mismatch','unavailable','capacity','missing-texture','missing-alpha'].includes(skip);
      const kind=manual?V.cabin?.fromSelector(selector):base?.supported?base.kind:e?.kind||(screen?'display':null);
      const texture=manual&&manual.mode!=='source'?null:e?.detail||p?.detail;
      const label=kinds[kind]||finish(selector);
      const certainty=manual?null:base?.supported?base.confidence:e?.confidence;
      const protection=keep?t('已保护','Protected'):z?.protected===false?t('未保护','Unprotected'):'';
      const title=join([multi?t('分区 ','Region ')+(i+1):'',label,texture&&texture!=='unknown'&&kinds[texture],
        Number.isFinite(certainty)&&t('置信度 ','Confidence ')+percent(certainty),protection,
        paths.hi&&lod.hi+' '+routes[paths.hi]]);
      const slot=selector!=null?t('饰面槽 ','Slot ')+(z?.prior!=null&&z.prior!==selector?z.prior+' → ':'')+selector+
        (finish(selector)!==label?' '+finish(selector):''):'';
      const model=base?.pattern;
      const basis=manual?.mode==='solid'?t('自选纯色 ','Solid colour ')+manual.color.toUpperCase():
        manual?.mode==='source'?t('保留原贴图','Keep texture'):
        manual?.mode==='stock'?t('指定原车材质','Stock finish requested'):
        base?.source==='palette'?t('共用色卡与车内部位','Shared swatches and location'):
        base?.source==='continuity'?t('相邻连续表面','Connected surface'):
        base?.source==='geometry'?t('部件几何','Part geometry'):
        base?.source==='classifier'?t('贴图与物理参数','Texture and physical response'):
        base?.supported?t('名称与表面特征','Name plus surface evidence'):'';
      const layer=join([channels&&t('基底 ','Base ')+(base?.supported?label:finish(selector)),basis,
        used&&p?.surface?.substitute==='plastic'&&t('橡胶使用兼容塑料基底','Polymer backing for rubber'),
        paths.hi==='stock'&&channels?.color==='native-weave'&&t('重复纹由原车碳纤维替代','Stock carbon replaces the repeat'),
        model?.texels&&t('检查纹素 ','Texels checked ')+model.texels,
        model?.kind==='artwork'&&paths.hi==='atlas'&&t('保留源图案','Source artwork retained'),
        screen?.signal==='inferred'&&t('从屏幕图案提取发光','Emission inferred from display art')]);
      const info=join([slot,layer,z?.faces&&t('源模型 ','Source ')+z.faces+t(' 面',' faces'),
        alpha[z?.alpha??e?.alpha],z?.coverage&&z.alpha!=='opaque'&&t('不透明占比 ','Opaque area ')+percent(z.coverage.opaque)]);
      const tiers=levels.filter(l=>paths[l]).map(l=>lod[l]+' '+routes[paths[l]]);
      const source=used&&p?.source?join([t('原车记录 ','Stock reference ')+p.source+' #'+p.draw,
        Number.isFinite(p.score)&&t('匹配度 ','Match ')+percent(p.score)]):'';
      const why=join([skip!=='uncertain'&&reasons[skip],!manual&&reasons[risk],!manual&&reasons[e?.reason],
        screen?.mode==='static'&&t('静态显示','Static screen'),reasons[screen?.reason]]);
      const degraded=join([fallback.length&&fallback.map(l=>lod[l]).join('/')+t('降级为图集',' fell back to the atlas'),
        declined&&t('降级','Fallback'),screen?.mode==='static'&&t('发光降级','Emission fallback')]);
      const text=join([degraded,why]);
      const properties=join([multi&&material(e),
        risk==='unverified-metal'&&evidence.metalExplicit===false&&t('源模型未指定金属度系数','No explicit metal factor'),
        risk==='unverified-metal'&&Number.isFinite(evidence.mrBackgroundWhite)&&
          t('金属通道近白采样占比 ','Near-white metal samples ')+
          t('本区 ','region ')+percent(evidence.mrWhiteFraction)+t('，整图 ',' / sheet ')+percent(evidence.mrBackgroundWhite)]);
      const match=[label,kind,texture,z?.selector,used&&p?.source,title,info,...tiers,text,properties,
        skip,risk,e?.reason,base?.reason,model?.reason,source].filter(Boolean).join(' ').toLowerCase();
      return {title,info,tiers,source,text,degraded,properties,match,label,keep,high:routes[paths.hi],chosen:manual?.color};
    }
    const query=add(view,'input');query.type='search';
    query.placeholder=t('如 皮革、碳纤维、屏幕','e.g. leather, carbon, displays');
    query.setAttribute('aria-label',query.placeholder);
    const box=add(view,'div',null,'nv-cabin-scroll');
    const list=rows.sort(({r:x},{r:y})=>Number(!y.layers.hi.faces)-Number(!x.layers.hi.faces)||
      y.missing.length-x.missing.length||y.addedRedPct-x.addedRedPct||y.area-x.area);
    function prepare({r,zones}){
      const id=r.id,h=r.layers.hi,name=names.get(id)||id,dec=decals.get(id);
      const owner=owners.get(id),surface=detail.get(id),sample=samples.get(id),screen=screens.get(id);
      const multi=zones.length>1;
      const regions=zones.map((z,i)=>describe(r,z,i,multi));
      const caption=join([id,r.tile.join(' × ')+' px',kinds[surface?.kind],
        owner&&t('内饰归属 ','Cabin assignment ')+(ownership[owner.reason]||t('自动','Automatic'))+' '+percent(owner.confidence)]);
      const measured=material(sample?.available?sample:!multi&&zones[0].zone?.evidence);
      const tags=[h.faces+t(' 面',' faces')];
      if(h.selectors.length)tags.push(t('饰面 ','Slots ')+h.selectors.join('/'));
      if(r.normalDegrees!=null&&zones.some(z=>['atlas','relief'].includes(z.paths.hi)))tags.push(t('法线误差 ','Normal error ')+r.normalDegrees.toFixed(2)+'°');
      if(r.mae)tags.push(t('平均绝对色差 ','RGB MAE ')+r.mae.map(x=>x.toFixed(1)).join('/'));
      if(dec?.blended)tags.push(t('贴花合成','Composited'));
      if(h.binding==='@display'){
        if(a.interiorDisplay?.gain)tags.push(t('独立发光 ','Emissive ')+a.interiorDisplay.gain+'×');
        if(screen)tags.push(t('发光像素 ','Lit pixels ')+screen.lit);
      }else if(zones.some(z=>z.paths.hi==='relief')&&h.reliefPct!=null)tags.push(t('起伏覆盖 ','Relief coverage ')+h.reliefPct.toFixed(1)+'%');
      if(surface?.tiers?.hi==='contour')tags.push(t('轮廓裁切','Traced mask'));
      if(surface?.tiers?.hi==='compact')tags.push(t('紧凑裁切','Compact mask'));
      if(surface?.tiers?.hi==='budget')tags.push(t('面数受限','Geometry budget reached'));
      if(dec?.emitted&&h.binding!=='@display')tags.push(t('静态发光图','Static emission'));
      const flags=[];
      if(!h.faces)flags.push(t('未进入高模','Absent from high detail'));
      if(!r.samples)flags.push(t('无有效采样','No valid samples'));
      const channels=keys=>keys.map(k=>channel[k]||t('其他通道','Other channel')).join('/');
      if(r.missing.length)flags.push(t('源数据缺失 ','Missing input ')+channels(r.missing));
      if(sample?.missing?.length)flags.push(t('未读取 ','Unavailable ')+channels(sample.missing));
      if(dec?.missingEmission||dec?.missingBase||dec?.skipped)flags.push(t('贴花输入或采样受限','Limited decal inputs or budget'));
      if(dec?.fallback||dec?.conflicts)flags.push(t('部分透明区域未合成','Partial translucency fallback'));
      const search=[name,caption,surface?.kind,measured,...flags,...tags].join(' ').toLowerCase();
      return {name,caption,search,measured,tags:join(tags),flags:join(flags),regions};
    }
    function renderZone(parent,z){
      add(parent,'strong',z.title);
      if(z.chosen){
        const chip=add(add(parent,'div',null,'nv-cabin-avg'),'span');
        add(chip,'i').style.backgroundColor=z.chosen;
        chip.append(t('指定底色 ','Selected colour ')+z.chosen.toUpperCase());
      }
      if(z.info)add(parent,'small',z.info);
      if(z.properties)add(parent,'small',z.properties);
      if(z.tiers.length>1)add(parent,'small',join(z.tiers.slice(1)));
      if(z.source)add(parent,'small',z.source);
      if(z.text)add(parent,z.degraded?'strong':'small',z.text);
    }
    function show(){
      box.replaceChildren();
      const q=query.value.trim().toLowerCase();
      for(const item of list){
        // Cache only the report's display strings, leaving the project intact.
        const {name,caption,search,measured,tags,flags,regions}=item.display??=prepare(item);
        const matching=q==='保护'||q==='protected'?regions.filter(z=>z.keep):
          q&&!search.includes(q)?regions.filter(z=>z.match.includes(q)):regions;
        if(!matching.length)continue;
        const d=add(box,'article'),r=item.r;
        add(d,'b',name);add(d,'small',caption);
        if(regions.length===1)renderZone(d,regions[0]);
        else{
          const group=add(d,'details');
          const total=regions.length,kept=matching.filter(z=>z.keep).length,down=matching.filter(z=>z.degraded).length;
          add(group,'summary',join([(matching.length===total?'':matching.length+' / ')+total+t(' 个分区',' regions'),
            ...matching.map(z=>z.label),kept&&t('已保护 ','Protected ')+kept,down&&t('降级 ','Fallback ')+down]));
          const high=new Map();
          for(const z of matching)high.set(z.high,(high.get(z.high)||0)+1);
          add(d,'small',lod.hi+' '+join([...high].map(([route,n])=>route+' '+n+t(' 区',' regions'))));
          for(const z of matching)renderZone(group,z);
          group.open=!!q;
        }
        const strip=add(d,'div',null,'nv-cabin-avg');
        for(const [label,val] of [[t('源底色','Source'),r.source],[t('图集','Atlas'),r.atlas],[t('高模','Output'),r.layers.hi.rgb]]){
          const cell=add(strip,'div');add(cell,'small',label);color(add(cell,'span'),val);
        }
        add(d,'small',tags);
        if(measured)add(d,'small',t('整件源参数 ','Part source ')+measured);
        if(flags)add(d,'strong',flags);
      }
      if(!box.childElementCount)add(box,'p',t('没有匹配分件','No matching parts'));
    }
    // Searching a completed report must never invalidate that build.
    query.dataset.osInput='';
    query.oninput=e=>{e.stopPropagation();show()};
    query.onchange=e=>e.stopPropagation();
    query.onkeydown=e=>{if(e.key==='Enter')e.preventDefault();e.stopPropagation()};
    view.ontoggle=()=>{if(view.open&&!box.childElementCount)show()};
  };
})();
