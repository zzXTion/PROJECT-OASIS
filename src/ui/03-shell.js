(() => {
 const V=globalThis.VW,{icon,btn,tool,esc,$,modal}=V.ui;
 const brand=()=>`<div class="brand" translate="no" title="PROJECT OASIS · Mod Your Way · zzXTion">${V.ui.oasisBrand()}</div>`;
 function home(selection){return V.ui.oasisHome(selection)}
 function sourceHelp(){
   modal('选择车辆文件',`<h3>导入车辆文件夹</h3>
     <p>如果车模是压缩包，先解压。点「选择车辆文件夹」选解压后的文件夹，或者直接把文件夹拖到首页。可以包含多辆车，也可以包含子文件夹。</p>
     <p>选择文件夹后，工坊会列出找到的车辆。若只有一个 GLB 模型，将自动打开。</p>
     <h3>导入单个文件</h3>
     <p>模型文件（.glb）可以直接拖入。贴图单独存放时，请一起拖入 GLB 和贴图所在的文件夹。支持 PNG、JPEG 和 WebP。只有图片、网页、OBJ 或 FBX 时，需要先准备好 GLB 文件。</p>
     <p>之前保存的工程（.viwork）点「打开工程」继续编辑。${V.desktop?.available?'下载的车辆包（.viCAR）请点「导入车辆包」。':''}</p>
     ${btn('folder','选择车辆文件夹','folder-open','primary block')}`);
 }
 async function drafts(){
   const list=await V.guideData.drafts.list(),d=$('#dialog');
   const entries=list.map(t=>`<article class="draft-item"><div><b translate="no">${esc(t.name)}</b>
      <p>${t.route==='addon'?'添加新车':'替换 '+esc(V.vehicles.get(t.id)?.name||t.id)}　·　${esc(V.guideFit.classNames[t.step])}</p>
      <small>${new Date(t.time).toLocaleString()}</small></div>
      ${btn('resume-guide','继续制作','arrow-right','primary','data-key="'+t.key+'"')}
      ${btn('remove-draft','删除','','plain','data-key="'+t.key+'"')}</article>`).join('');
   if(d.open)d.close();
   modal('本机草稿',entries||'<p>还没有草稿，选车后会自动保存制作进度。</p>');
 }
 function tools(){
   const list=(action,label)=>`<div class="row">${V.api.all('route').map(r=>btn(action+':'+r.id,label+r.label,r.icon,'light')).join('')}</div>`;
   modal('更多工具',`<h3>已有游戏模型文件</h3>
     <p>新建空白工程，在「原生」页导入同一辆车的 ZFT 文件。</p>${list('new','')}
     <h3>练习工程</h3>
     <p><span translate="no">2025 Tushek AEON E</span></p>${btn('demo:addon','编辑样车','car','light')}
   `);
 }
 function editor(ctx) {
   const p=ctx.store.data,desktop=V.desktop?.available;
   $('#app').classList.remove('guiding');
   $('#app').innerHTML=`<header class="bar editing">${tool('home','返回首页','arrow-left')}${brand()}<div class="divider"></div>
     <div class="project-title"><b id="project-name"></b><span id="revision"></span><span id="guide-save"></span></div>
      <div class="bar-right">${V.assistant?.button()||''}${tool('help','使用指南','book-open')}${tool('undo','撤销 Ctrl+Z','undo-2')}${tool('redo','重做 Ctrl+Y','redo-2')}
       ${desktop?btn('desktop:garage','我的车库','car','light editor-garage'):''}
       ${btn('save','保存工程','save','light')}${btn('guide-start','引导制作','route','light')}${btn('walk:expert','更多工具','sliders-horizontal','light')}${btn('screen:export',desktop?'检查与安装':'导出',desktop?'package':'download','primary')}</div></header>
     <main class="workspace"><nav>${V.api.all('screen').filter(s=>s.id!=='export').map(s=>btn('screen:'+s.id,s.label,s.icon,'navitem')).join('')}
       <div class="nav-end">${btn('screen:export','导出','package','navitem')}</div></nav>
      <aside id="panel"></aside>
      <section class="stage"><canvas id="scene" aria-label="车辆三维预览"></canvas><div id="guide-hud"></div>
        <div class="viewport-bar"><div class="pill">${icon('box',15)}<span id="kind"></span></div>
         <div class="seg">${['透视','正面','侧面','俯视'].map((n,i)=>btn('view:'+['editor','front','side','top'][i],n,'','view')).join('')}</div></div>
        <div class="viewport-tools">${tool('toggle:grid','显示地面网格','grid-3x3')}${tool('toggle:wire','显示线框','boxes')}${tool('toggle:only','单独查看选中部件','focus')}${tool('view:focus','聚焦选中部件','scan-line')}${tool('view:editor','重置视角','rotate-ccw')}</div>
        <div id="empty"></div><div id="footnote"></div>
        <div class="viewport-bottom"><div id="view-stats"></div><span>拖动旋转　滚轮缩放　右键平移</span></div>
      </section>
      <aside id="inspector"></aside>
     </main><footer class="status"><span>${icon(V.api.get('route',p.route).icon,14)}${V.api.get('route',p.route).label}</span><span id="identifier"></span><span class="push"></span><span>${desktop?'Windows 版　·　本地编辑':'VISE 0.9.0　·　离线编辑'}</span></footer>`;
   try {ctx.viewer=V.viewer.create($('#scene'),id=>ctx.select(id,true))}
   catch(e){console.warn(e);ctx.viewer=null}
 }
 function guide(){
   if($('#app').classList.contains('guiding'))return modal('引导制作',`<h3>选择和定位</h3>
     <p>在顶部选择步骤，右侧切换部件。点选车上的零件查看选区。拖动空白处旋转，滚轮缩放，按住右键平移。蓝色十字标出从参考车读取的轮心或支点。</p>
     <h3>编辑分组</h3><p>橙色为当前组，蓝色为鼠标指向的零件。点选可增减成员，框选只选取可见表面。要分开左右共用的零件，选择「拆分」后点击零件。只有不相连的区域能分开。确认选择后可绑定整组。车内视角、独显与玻璃穿透只影响查看。</p>
     <h3>所有步骤都能改零件</h3><p>点左侧「选件」，可以暂时隐藏遮挡物、指定跟随对象，或「从成品移除」。点「恢复」可以找回。点「移动」后拖动选件或圆点，方向键微调，Esc 取消拖动，Ctrl+Z 撤销。用「第一人称」进入车内，WASD 移动，Q/E 升降。</p>
     <h3>让部件绕正确的轴转动</h3><p>在第 5 步先核对跟随的零件，再设置转轴。点铰链或支架上的两点确定轴线。只想改位置就选「只移支点」。点「应用转轴」后零件保持合上时的位置。制作后在「看成品模型 → 成品转轴」检查实际写入的转轴和跟随零件。展开角度用于检查，游戏负责控制动作。</p>
     <h3>保存和试车</h3><p>「确认并继续」记录当前步骤，跳过的项目可在最后一步补做。看到「已存至本机」后可从首页继续制作。按 Ctrl+S 另存工程。试车后在最后一步点选问题，返回对应位置修改。</p>`);
   modal('使用指南',`<h3>01　选车后再选择制作方式</h3><p>点「选择车辆文件夹」选整辆车的目录，或把文件夹拖到首页。多个模型可以分别预览。看到自己的车后，点「替换原车」选择要替换的车型，或点「新增车辆 · 独立制作」保留原车。文件选择器可能提示上传，工坊只在本机读取模型。已有游戏原生资源时请从首页打开「更多工具」。</p>
     <h3>02　新增车辆 · 独立制作</h3>
     <p>无需参考车。核对车头方向和比例，分别绑定四个轮位。生成后查看三档四层模型，导出独立车辆包。请保留源 GLB 和设置文件。</p>
     ${V.desktop?.setup?.profile?.directVise?'<p>安装后按原方式重启游戏，确认车辆是否加载。</p>':
       V.desktop?.available?'<p>桌面版默认在生成后加入车库，更新相同 ID 的独立车。关闭自动入库可仅生成模型。从车库启动游戏，按 F4 打开「新增载具」。</p>':''}
     <h3>替换原车与兼容模式</h3><p>导入带内嵌资源的静态 GLB 后，可以调整颜色、归属、位置和显隐，导出 GLB 或制作资料。「车型」支持分类选车。先选替换目标，再到「编译」选择本机 1.0.2.1 的 levels.rpf 读取相容车的三档模板。兼容模式可按尺寸与轮位挑选已验证的参考车。在向导中点击「拆组」，可直接在车上选面、切割和指定跟随关系。源贴图、指定颜色、灯光逻辑和车损仍需单独处理。</p>
     <p>已有游戏模型时，在「原生」中选择同一辆车的 ZFT，切换精度档，选取绘制组检查纹理坐标。可平移 UV 或导出同序模板再写回。重新编译会清除原生 UV 调整，请先保存一份工程。</p>
     <h3>03　检查与交付</h3><p>替换包需要三档同名 ZFT。兼容模式还需要匹配的 _vehicleinfostr.zmt。${V.desktop?.available?'选择右上角「检查与安装」查看可用操作。请先关闭游戏，检查目标启动配置和模组冲突，再确认安装。':'离线编辑版只导出文件。请在桌面版中检查 VISE 版本和模组冲突。'}</p>
     <p>独立制作使用本车的操控记录。保存方案不等于写入游戏。游戏内检查单能记录试车问题，切换工程前请下载 .viwork 文件。快捷键为 Ctrl+S 保存、Ctrl+Z 撤销、Ctrl+Y 重做。</p>
     <h3>04　隐私与版本</h3><p translate="no"><strong>PROJECT OASIS</strong> v${V.version} · by zzXTion</p><p>选车预览由本机游戏文件生成，缓存后可离线使用。文件在本机处理。工程会包含导入的车辆素材，分享前请确认分发权限。建议 Edge / Chrome，开启硬件加速。</p>
     <details><summary>第三方组件许可</summary><pre>${esc($('#licenses').content.textContent)}</pre></details>`);
 }
 V.shell={get brand(){return brand()},home,editor,guide,sourceHelp,tools,drafts};
})();
