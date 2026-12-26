// A candidate is temporary until the author applies it. Only source IDs and
// explicit exclusions belong in the recipe. Every score comes from the fitter.
(()=>{
  'use strict';
  const V=globalThis.VW,t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
  const carName=id=>V.vehicles?.get?.(id)?.name||id;
  const whole=g=>['auto','partial','selected'].includes(g?.state);
  const layered=g=>!!g?.layers?.effects?.length;
  const applied=g=>whole(g)||layered(g);
  const score=n=>Number.isFinite(n)?Math.round(n)+'%':'';
  const describe=g=>g?.reason==='shared'?t('共用灯面','Shared surface'):({
    auto:t('已自动匹配','Auto fit'),partial:t('已局部适配','Partial fit'),
    review:t('待选择','Review'),selected:t('已指定','Pinned'),
    fallback:t('按模型生成','From model'),manual:t('手动优先','Manual'),
    off:t('匹配已关闭','Matching off')
  })[g?.state]??t('无预览','Unavailable');
  function explain(g){
    const reasons={
      disabled:t('匹配已关闭，保留模型灯具和手动设置。','Matching is off. The model and manual settings are preserved.'),
      manual:t('保留手动灯光参数、选区或停用设置。','Manual settings, drawn areas and disabled lights take priority.'),
      shared:t('与另一功能共用灯面，跟随主灯组。','Shares the surface and settings of another function.'),
      noSurface:t('未找到可靠灯面。可在模型上圈选或添加灯点。','No reliable surface. Draw an area or add a point on the model.'),
      incompatible:t('灯具结构或功能不同，沿用模型方案。','The structure or function differs. Using the model layout.'),
      weak:t('相似度不足，沿用模型方案。','The score is too low. Using the model layout.'),
      review:t('候选仅供试看。选用前沿用模型方案。','Preview a candidate. The model layout stays active until you apply it.'),
      unavailable:t('指定的原车已不适合此灯组。可重新选择或恢复自动。','The pinned car no longer fits. Choose another or reset to automatic.'),
      fit:t('按模型实际灯面贴合。','Fitted to the model surface.'),
      safety:t('对齐未通过检查，沿用模型方案。','Alignment failed validation. Using the model layout.')
    };
    const effects={
      density:t('灯点密度','Point density'),layout:t('灯点排列','Point layout'),
      projection:t('投射位置','Beam origin'),aim:t('光轴角度','Aim'),preset:t('原生光源组','Native light group'),
      sharedBrake:t('尾灯与制动共用','Shared tail and brake'),sharedHigh:t('远近光共用','Shared low and high beams'),
      daytimeIndicators:t('日行灯兼转向','DRL with indicator'),independent:t('独立控制','Independent controls')
    };
    const list=(g?.effects??[]).map(k=>effects[k]).filter(Boolean);
    const reason=layered(g)&&!whole(g)?t('整组未套用，其余部分按模型生成。','No whole-group fit. Remaining parts follow the model.'):reasons[g?.reason];
    return [reason,list.join(t('、',', '))].filter(Boolean).join(' · ');
  }
  function summary(match,lamps){
    if(!match?.groups)return t('预览暂不可用','Preview unavailable');
    const groups=Object.values(match.groups),used=groups.filter(applied).length;
    const count=groups.filter(layered).length,review=groups.filter(g=>!layered(g)&&g.state==='review').length;
    const n=Object.values(lamps?.opticalFaces??{}).reduce((s,f)=>s+(f.perCell?f.stations:0),0);
    const effects=Object.keys(lamps?.photometry??{}).length;
    return used+t(' 组已适配',' fitted')+(count?' ('+count+t(' 分层',' layered')+')':'')+
      (review?' · '+review+t(' 待选',' to review'):'')+
      (n?' · '+n+t(' 个独立灯点',' individual points'):'')+
      (effects?' · '+effects+t(' 个原车光源组',' stock light groups'):'');
  }
  function choice(settings,name,id){
    const choices={...settings?.choices};
    if(id)choices[name]=id;
    else delete choices[name];
    const next={mode:settings?.mode??'auto'};
    for(const k of ['layers','diodes','transfer'])if(settings?.[k]!==undefined)next[k]=settings[k];
    if(Object.keys(choices).length)next.choices=choices;
    return next;
  }
  function layerMode(settings,value,key='layers'){
    const next={mode:'auto',...settings};
    if(value==='off')next[key]='off';
    else delete next[key];
    return next;
  }
  const slotLabel=slot=>({
    heads:t('独立远近光','Separate beams'),sharedHeads:t('共用远近光','Shared beams'),
    day:t('日行灯','Daytime'),tail:t('尾灯','Tail'),sharedBrake:t('联动制动','Linked brake'),
    brake:t('制动','Brake'),frontTurn:t('前转向','Front turn'),rearTurn:t('后转向','Rear turn'),reverse:t('倒车','Reverse')
  })[slot]??t('光源组','Lights');
  function pointLabel(output){
    if(!output?.perCell)return '';
    return output.stations+t(' 个灯室独立寻址',' individually addressed cells')+
      (output.groups.some(g=>g.slot==='sharedHeads')?t(' · 共用一束道路光',' · one shared road beam'):'');
  }
  function opticalReport(output){
    if(!output?.groups?.length&&!output?.perCell)return '';
    const {esc}=V.ui;
    const body=output.groups.map(q=>{
      const presets=[(q.high?t('近光 ','Low '):t('预设 ','Preset '))+q.preset,
        q.high&&t('远光 ','High ')+q.high,q.secondary&&t('辅助 ','Auxiliary ')+q.secondary].filter(Boolean);
      const method=q.method==='topology'?t('灯室与寻址匹配','Cell and point match'):
        q.method==='compatible'?t('兼容光源组','Compatible group'):q.car?t('同源匹配','Direct fit'):t('沿用原有光效','Existing lighting');
      return '<div><b>'+slotLabel(q.slot)+'</b> · '+esc([q.car&&carName(q.car),method,score(q.score)].filter(Boolean).join(' · '))+
        '<small>'+esc([t('组 ','Group ')+q.id,...presets].join(' · '))+'</small></div>';
    }).join('');
    const label=pointLabel(output)||output.stations+t(' 个灯点',' light points');
    return '<div class="ol-optics"><strong>'+label+'</strong>'+body+'</div>';
  }
  // Use the resolved per-side fractions as returned. Halo and gain have
  // different units, and neither should be inferred from a similarity score.
  function allocation(cells,interactive=false){
    if(!cells?.length)return '';
    const percent=n=>Number.isFinite(n)?+(100*n).toFixed(1)+'%':'—';
    const gain=n=>Number.isFinite(n)?n.toFixed(2)+'×':'—';
    const label=(cell,i)=>interactive&&cell.center?.length===3&&cell.center.every(Number.isFinite)?
      '<button type="button" data-lb-cell="'+i+'" aria-pressed="false" aria-label="'+t('定位灯室 ','Locate cell ')+'#'+(i+1)+'">#'+(i+1)+'</button>':'#'+(i+1);
    return '<table class="ol-allocation"><thead><tr>'+
      [t('灯室','Cell'),t('亮度份额','Share'),t('面亮度','Gain'),t('光晕权重','Halo')].map(x=>'<th scope="col">'+x+'</th>').join('')+
      '</tr></thead><tbody>'+cells.map((c,i)=>'<tr><th scope="row">'+label(c,i)+'</th><td>'+
        '<span>'+percent(c.share)+'</span><meter min="0" max="1" value="'+(Number.isFinite(c.share)?c.share:0)+'" aria-hidden="true"></meter>'+
        '</td><td>'+gain(c.gain)+'</td><td>'+percent(c.halo)+'</td></tr>').join('')+'</tbody></table>';
  }
  function layerReport(layers,lights,group,output){
    if(!layers)return '';
    const {esc}=V.ui,cells=layers.cells??[],effects={
      glazing:t('灯罩材质','Lens material'),layout:t('灯室排列','Cell layout'),cells:t('单体灯室','Individual cells'),
      power:t('亮度分配','Light distribution'),halo:t('光晕叠加控制','Halo overlap control'),preset:t('原生光源组','Native light group')
    };
    function source(label,ref,notice){
      const position=ref?.car&&ref.source?(lights[ref.source]||ref.source)+
        (Number.isInteger(ref.donorIndex)&&ref.donorIndex>=0?' #'+(ref.donorIndex+1):''):'';
      return '<div class="ol-donor"><span>'+label+'</span><span>'+
        (ref?.car?esc(carName(ref.car)):t('沿用当前方案','Unchanged'))+
        (position||notice?'<small>'+esc([position,notice].filter(Boolean).join(' · '))+'</small>':'')+'</span><b>'+score(ref?.car?ref.score:null)+'</b></div>';
    }
    const used=layers.effects??[],items=used.map(e=>effects[e]).filter(Boolean);
    const retained=layers.shell&&!used.includes('glazing')?t('候选未套用','Candidate unused'):'';
    const sourceCar=whole(group)?group.car:layers.layout?.car??cells[0]?.car;
    return '<div class="ol-donors">'+source(t('外罩','Lens'),layers.shell,retained)+source(t('排列','Layout'),layers.layout)+
      (cells.length?cells.map((c,i)=>source(t('灯室 ','Cell ')+'#'+(i+1),c)).join(''):source(t('灯室','Cells')))+
      (!output&&used.includes('preset')&&sourceCar?source(t('光源组','Lights'),{car:sourceCar}):'')+'</div>'+
      opticalReport(output)+
      (items.length?'<p>'+t('已适配','Adapted')+' · '+items.join(t('、',', '))+'</p>':'')+
      allocation(cells)+(cells.length?'<p>'+t('本侧份额和光晕仅供相对预览，无法据此推算实际流明。面亮度按发光面积换算，光晕权重用于控制叠加。',
        'Shares and halos are relative previews per side. Actual lumens cannot be inferred. Gain accounts for area. Halo weights limit overlap.')+'</p>':'');
  }
  function layerNote(g,settings,pinned){
    if(layered(g)||g?.state==='manual'||g?.state==='off'||g?.reason==='shared')return '';
    if(settings?.layers==='off')return t('已跳过分层，仅使用整组匹配。','Layer matching is off. Using whole-group matching.');
    if(pinned)return t('指定原车后不再分层。恢复自动可重新匹配。','Pinned groups skip layers. Reset to allow layer matching.');
    if(g?.reason==='noSurface')return '';
    return whole(g)?t('没有合适的分层来源，沿用整组匹配。','No suitable layers. Keeping the whole-group fit.'):
      t('分层和整组均未套用，按模型生成。','No layers or whole group applied. Using the model layout.');
  }
  // Twelve columns in vehicle X, eight rows from bottom to top. Compare
  // normalised silhouettes only, without inferring dimensions from the masks.
  function outline(rows){
    if(rows?.length!==8)return '';
    let d='';
    for(let y=0;y<8;y++)for(let x=0;x<12;x++)if(rows[y]&(1<<x))d+='M'+x+' '+(7-y)+'h1v1h-1z';
    return d;
  }
  function markup({section,select,btn,duo}){
    const shape=(id,label)=>'<figure><svg viewBox="0 0 12 8" aria-hidden="true" shape-rendering="crispEdges">'+
      '<path id="nv-fit-'+id+'" fill="currentColor"></path></svg><figcaption>'+label+'</figcaption></figure>';
    return section('match',t('原车灯组匹配','Stock lamp matching')+' <span id="nv-fit-matchStatus"></span>',
      duo(select('matchMode',t('全车匹配','All lights'),{auto:t('自动匹配','Automatic'),off:t('关闭 · 按模型','Off · Model')}),
        select('matchLayers',t('分层适配','Layer matching'),{auto:t('自动分层','Automatic'),off:t('仅整组','Whole groups only')}))+
      '<output id="nv-fit-matchCount"></output>'+
      '<div id="nv-fit-matchDetails">'+
      duo(select('matchDiodes',t('灯芯寻址','Emitter addressing'),{auto:t('自动分室','Per cell · Auto'),off:t('沿用基础方案','Keep basic setup')}),
        select('matchTransfer',t('原车光效','Stock lighting'),{auto:t('检索兼容组','Find compatible'),off:t('沿用基础方案','Keep basic setup')}))+
      select('matchGroup',t('灯光功能与当前结果','Light function and result'))+
      '<div class="ol-match-result" role="status"><b id="nv-fit-matchResult"></b><p id="nv-fit-matchReason"></p><p id="nv-fit-matchNote"></p></div>'+
      '<div id="nv-fit-matchLayerReport"></div>'+btn('matchTest',t('试亮本组','Test this group'))+
      duo(btn('matchReset',t('本组恢复自动','Reset this light')),btn('matchSkip',t('本组不匹配','Skip this light')))+
      '<div id="nv-fit-matchPicker">'+
        select('matchCandidate',t('整组候选 · 相似度','Whole-group candidate · similarity'))+
        '<div id="nv-fit-matchShapes">'+shape('matchSource','GLB')+shape('matchStock',t('原车','Stock'))+
          '<small>'+t('轮廓分别缩放，仅比较形状。','Outlines scaled individually to compare shapes.')+'</small></div>'+
        duo(btn('matchPreview',t('仅预览','Preview only')),btn('matchApply',t('选用此车','Use for this light')))+
        '<p>'+t('指定原车将替代本组分层匹配。','Pinning a car replaces layer matching for this group.')+'</p>'+
      '</div>'+
      '<p>'+t('未匹配的灯组按模型生成。手动灯位和停用设置始终保留。','Unmatched lights use the model layout. Manual positions and disabled lights are kept.')+'</p></div>');
  }
  function install(a,{update,watch,bind,preview}){
    const {$,key,lights}=a;
    const settings=()=>a.state().manual.lampMatch;
    const report=()=>a.heads()?.lamps?.match;
    const group=()=>report()?.groups?.[key()];
    const candidate=()=>group()?.candidates?.find(c=>c.car===$('matchCandidate').value);
    let previousGroup,previousModel,previousSettings,previousReport;
    function compare(){
      const row=candidate(),g=group();
      const source=outline(g?.mask),stock=outline(row?.mask);
      $('matchShapes').hidden=!source||!stock;
      $('matchSource').setAttribute('d',source);
      $('matchStock').setAttribute('d',stock);
      $('matchApply').disabled=!row||g?.state==='selected'&&row.car===g.car;
    }
    function paint(){
      const match=report(),m=settings(),name=key(),{model,manual}=a.state(),g=group(),off=m?.mode==='off';
      const dots=manual.lampStyle==='dots';
      const pinned=m?.choices?.[name],changed=previousModel!==model||previousSettings!==m;
      const status=off?t('关闭','Off'):dots?t('点阵灯','Dot matrix'):summary(match);
      $('matchMode').value=off?'off':'auto';
      $('matchLayers').value=m?.layers==='off'?'off':'auto';
      $('matchLayers').disabled=off||dots;
      for(const [id,k] of [['matchDiodes','diodes'],['matchTransfer','transfer']]){
        $(id).value=m?.[k]==='off'?'off':'auto';
        $(id).disabled=off||dots||m?.layers==='off';
      }
      $('matchStatus').textContent=status;
      $('matchCount').textContent=off?t('沿用模型生成逻辑。已选原车会保留，重新开启后生效。','Using model layouts. Pinned cars are kept for when matching is turned back on.'):
        dots?t('点阵灯沿用模型灯点。选择「连续灯面」可匹配原车。','Dot matrix keeps model points. Choose Continuous to enable stock matching.'):
        !match?t('暂时无法计算。请用「全车试灯」检查灯光设置。','Check your settings in Test lights. Matching is unavailable.'):
        t('参考库 · ','Library · ')+match.count+t(' 辆原车 · 来源评分为相似度',' stock cars · Scores show similarity');
      $('matchDetails').hidden=off||dots||!match;
      if(off||dots||!match){previousGroup=undefined;return}
      if(previousReport!==match){
        const list=Object.entries(lights).map(([k,label])=>{
          const item=match.groups[k];
          const result=layered(item)?t('已分层','Layered'):whole(item)&&item.car?[carName(item.car),score(item.score)].join(' '):describe(item);
          return new Option(label+' · '+result,k);
        });
        $('matchGroup').replaceChildren(...list);
      }
      $('matchGroup').value=name;
      const saved=pinned&&pinned!=='off'&&pinned!==g?.car?t('已保存 ','Saved ')+carName(pinned):'';
      const base=whole(g)&&g.car?carName(g.car)+' '+score(g.score):'';
      const state=layered(g)?t('已分层适配','Layered fit'):describe(g);
      $('matchResult').textContent=[state,layered(g)&&base?t('整组 ','Group ')+base:base,saved].filter(Boolean).join(' · ');
      $('matchReason').textContent=explain(g);
      $('matchNote').textContent=layerNote(g,m,pinned);
      $('matchLayerReport').hidden=!g?.layers;
      const output=g?.layers&&V.native3engine?.lightChannel?.(a.heads()?.lamps,name);
      $('matchLayerReport').innerHTML=layerReport(g?.layers,lights,g,output);
      $('matchTest').hidden=!applied(g);
      $('matchReset').disabled=!pinned;
      $('matchSkip').disabled=pinned==='off';
      $('matchSkip').setAttribute('aria-pressed',String(pinned==='off'));
      const rows=(g?.candidates??[]).filter(c=>c.score>=60).slice(0,3);
      $('matchPicker').hidden=!rows.length||g.state==='manual'||pinned==='off';
      const select=$('matchCandidate');
      const pick=previousGroup===name&&!changed?select.value:g?.car;
      select.replaceChildren(...rows.map(c=>new Option(carName(c.car)+' · '+score(c.score),c.car)));
      if(rows.some(c=>c.car===pick))select.value=pick;
      compare();
      previousModel=model;previousGroup=name;previousSettings=m;previousReport=match;
    }
    watch('matchMode',mode=>update({lampMatch:{...settings(),mode}}));
    watch('matchLayers',mode=>update({lampMatch:layerMode(settings(),mode)}));
    watch('matchDiodes',mode=>update({lampMatch:layerMode(settings(),mode,'diodes')}));
    watch('matchTransfer',mode=>update({lampMatch:layerMode(settings(),mode,'transfer')}));
    watch('matchGroup',name=>{
      $('lamp').value=name;
      $('lamp').dispatchEvent(new Event('change',{bubbles:true}));
    });
    watch('matchCandidate',compare);
    const set=id=>update({lampMatch:choice(settings(),key(),id)});
    bind('matchReset',()=>set(null));
    bind('matchSkip',()=>set('off'));
    bind('matchTest',()=>preview(null,key()));
    bind('matchApply',()=>{const c=candidate();if(c)set(c.car)});
    bind('matchPreview',()=>{
      const c=candidate(),name=key();
      if(c)return preview({name,car:c.car,label:lights[name]+' · '+carName(c.car)+' '+score(c.score),settings:choice(settings(),name,c.car)});
    });
    return {paint};
  }
  V.ui.lampMatch={markup,install,summary,describe,explain,outline,choice,applied,allocation,layerReport,layerMode,pointLabel,slotLabel};
})();
