// Plans are derived from the current, visible grouped model. Store the
// appearance and export choice in the recipe, never the comparison view.
(()=>{
  'use strict';
  const V=globalThis.VW,t=(zh,en)=>V.i18n?.locale==='en'?en:zh;
  const triangles=n=>t(n+' 个三角面',n+(n===1?' triangle':' triangles'));
  const gaps=n=>t(n+' 处开口',n+(n===1?' gap':' gaps'));
  const validColor=s=>typeof s==='string'&&/^#[a-f\d]{6}$/i.test(s);
  V.ui.doorEdgeControl=({el,viewer,locked,change,groupLabels,pause})=>{
    const edgeNames={front:t('前缘','leading edge'),rear:t('后缘','trailing edge'),bottom:t('底边','bottom edge')};
    const finishes={matte:t('哑光','Matte'),satin:t('半哑光','Satin'),metal:t('金属','Metal')};
    const panel=el('door-edges');
    panel.innerHTML='<hr><div class="oa-door-caption" id="nv-edge-count"></div>'+
      '<label>'+t('核对位置','Inspect location')+'<select id="nv-edge-location"></select></label>'+
      '<div class="nv-door-actions" id="nv-edge-preview">'+
      '<button type="button" id="nv-edge-focus"></button><button type="button" id="nv-edge-compare"></button></div>'+
      '<small id="nv-edge-state" role="status"></small>'+
      '<div class="nv-two"><label>'+t('补面颜色','Fill colour')+
      '<input type="color" id="nv-doorEdgeColor" value="#000000"></label>'+
      '<label>'+t('补面材质','Fill material')+'<select id="nv-doorEdgeMaterial">'+
      Object.entries(finishes).map(([k,s])=>'<option value="'+k+'">'+s+'</option>').join('')+'</select></label></div>'+
      '<button type="button" id="nv-edge-sample" hidden>'+t('取内衬色','Use liner colour')+'</button>'+
      '<div class="nv-auto"><label><input type="checkbox" id="nv-closeDoorEdges" autocomplete="off" aria-describedby="nv-edge-note">'+
      t('导出时补齐这些门边','Fill these door edges on export')+'</label>'+
      '<small id="nv-edge-note">'+t('只补上方列出的门边。预览不会改变导出选项。','Only the listed edges will be filled. Previewing does not change the export option.')+'</small></div>';
    const toggle=el('closeDoorEdges'),location=el('edge-location'),focus=el('edge-focus'),compare=el('edge-compare');
    const color=el('doorEdgeColor'),material=el('doorEdgeMaterial'),sample=el('edge-sample');
    const caption=el('viewname');
    let plans=[],labels=[],index=-1,original=false,source=false,rendered=null,linerColor=null,right=false;
    let previousCaption=null;
    const enabled=()=>plans.length>0&&toggle.checked;
    const style=()=>({doorEdgeColor:color.value,doorEdgeMaterial:material.value});
    const settings=()=>enabled()?{closeDoorEdges:true,...style()}:{};
    const save=()=>plans.length&&!enabled()&&(color.value!=='#000000'||material.value!=='matte')?style():settings();
    function doorKey(p){
      const side=p.link.startsWith('door_dside_')===right?'r':'l';
      return 'door_'+side+p.link.at(-1);
    }
    const position=p=>groupLabels.get(doorKey(p))+' · '+edgeNames[p.edge];
    const label=p=>position(p)+' · '+triangles(p.triangles??p.indices.length/3);
    function match(key){
      const door='door_'+(key.startsWith('right')?'r':'l')+(key.endsWith('Rear')?'r':'f');
      const first=plans.findIndex(p=>doorKey(p)===door);
      if(first>=0)location.value=String(first);
    }
    function report(summary){
      // The writer may skip a panel whose joint changed during the build.
      const d=summary.appearance?.doorEdges;
      if(!d?.panels?.length)return plans.length?{title:t('本次保留原门边','Door edges left as modelled'),labels:[]}:null;
      const n=d.panels.length;
      const title=[t('已补齐 '+n+' 处门边','Door edges filled · '+n),d.color,finishes[d.material]].join(' · ');
      return {title,labels:d.panels.map(label)};
    }
    function check(p){
      if(p.closeDoorEdges!==undefined&&typeof p.closeDoorEdges!=='boolean'||
        p.doorEdgeColor!==undefined&&!validColor(p.doorEdgeColor)||
        p.doorEdgeMaterial!==undefined&&(typeof p.doorEdgeMaterial!=='string'||!Object.hasOwn(finishes,p.doorEdgeMaterial)))
        throw Error(t('车门补面设置无效。','Invalid door edge settings.'));
    }
    function draw(){
      const scene=viewer(),active=index>=0,available=source&&!!scene?.doorEdges;
      const target=available&&(active||enabled())?plans:null;
      if(active){
        if(previousCaption===null){
          pause?.();
          previousCaption=caption.textContent;
        }
        caption.textContent=position(plans[index])+' · '+(original?t('原样','Original'):t('补面','Fill'));
      }else if(previousCaption!==null){
        caption.textContent=previousCaption;previousCaption=null;
      }
      if(target||rendered){
        if(rendered?.plans!==target||rendered.index!==index||rendered.original!==original||
           rendered.doorEdgeColor!==color.value||rendered.doorEdgeMaterial!==material.value){
          scene?.doorEdges?.(target||[],index,original,style());
          rendered=target?{plans,index,original,...style()}:null;
        }
      }
      if(!plans.length)return;
      el('edge-preview').hidden=!available;
      focus.textContent=active?t('返回整车','Whole car'):t('定位并高亮','Locate and highlight');
      focus.setAttribute('aria-pressed',String(active));
      compare.textContent=original?t('查看补面','Show fill'):t('查看原样','Show original');
      compare.setAttribute('aria-pressed',String(original));
      el('edge-state').textContent=!available?t('可在源模型的三维视图中核对位置。','Use the source 3D view to inspect the locations.'):
        active?(original?t('原样','Original'):t('高亮补面','Highlighted fill'))+' · '+labels[index]:
        enabled()?t('正在预览全部补面。','Previewing all fills.'):t('正在显示原模型。','Showing the original model.');
    }
    function leave(){
      if(index<0)return;
      index=-1;original=false;draw();
    }
    function loaded(isSource){
      // The scene loader disposes the old overlays together with its meshes.
      source=isSource;rendered=null;index=-1;original=false;draw();
    }
    function scan(model,spec,saved=save()){
      right=!!spec?.rightHandDrive;
      const next=spec?.grouping?V.model.doorEdgePlans?.(model,spec)||[]:[];
      plans=next.filter(p=>p?.positions?.length&&p.indices?.length>0&&p.indices.length%3===0&&
        /^door_[dp]side_[fr]$/.test(p.link)&&Object.hasOwn(edgeNames,p.edge));
      labels=plans.map(label);
      panel.hidden=toggle.disabled=!plans.length;
      toggle.checked=!!plans.length&&saved.closeDoorEdges===true;
      color.value=plans.length&&saved.doorEdgeColor||'#000000';
      material.value=plans.length&&saved.doorEdgeMaterial||'matte';
      linerColor=plans.length?V.model.doorEdgeLiningColor?.(model,plans):null;
      sample.hidden=!validColor(linerColor);
      if(!sample.hidden)sample.title=linerColor;
      const total=plans.reduce((n,p)=>n+p.indices.length/3,0);
      el('edge-count').textContent=t('可补门边','Door edges to fill')+' · '+gaps(plans.length)+' · '+triangles(total);
      location.innerHTML=labels.map((s,i)=>'<option value="'+i+'">'+V.ui.esc(s)+'</option>').join('');
      location.value='0';match(el('doorSide').value);index=-1;original=false;draw();
    }
    function inspect(before){
      if(locked()||!source||!plans.length||!viewer()?.doorEdges)return;
      index=Number(location.value);original=before;draw();
    }
    location.onchange=()=>inspect(false);
    focus.onclick=()=>{if(!locked())index>=0?leave():inspect(false)};
    compare.onclick=()=>inspect(!original);
    function restyle(){
      if(locked()||!plans.length)return;
      if(!enabled()||index>=0)inspect(false);else draw();
      change();
    }
    color.oninput=material.onchange=restyle;
    sample.onclick=()=>{
      if(locked()||sample.hidden)return;
      color.value=linerColor;restyle();
    };
    toggle.onchange=()=>{
      if(locked()||!plans.length)return;
      if(index>=0)original=!toggle.checked;
      draw();change();
    };
    return {scan,loaded,leave,match,settings,save,check,report,inspect:()=>inspect(false),summary:()=>({enabled:enabled(),labels})};
  };
})();
