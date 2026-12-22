// The garage illustration is decorative. Only a parsed source can populate the preview.
(() => {
  'use strict';
  const V=globalThis.VW,{$,icon,esc,btn,tool}=V.ui;
  function drawing(){
    return `<svg class="drawing" viewBox="0 0 740 350" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="panel-line" x1="0" y1="0" x2="0.85" y2="0.9">
          <stop stop-color="#ffe1ce"/><stop offset=".45" stop-color="#ff875c"/><stop offset="1" stop-color="#672313"/>
        </linearGradient>
        <linearGradient id="paint-body" x1=".4" y1=".1" x2=".43" y2="1">
          <stop stop-color="#fd6335" stop-opacity=".7"/><stop offset=".35" stop-color="#a53b25"/>
          <stop offset=".5" stop-color="#71312a"/><stop offset="1" stop-color="#1d1719"/>
        </linearGradient>
        <linearGradient id="rear" x1=".5" x2=".5" y2="1">
          <stop stop-color="#ffd1ad"/><stop offset="1" stop-color="#c04420" stop-opacity=".24"/>
        </linearGradient>
        <g id="rim" fill="none">
          <circle r="58" fill="#0e1014" stroke="#5e5554"/>
          <circle r="51" stroke="#433a38" stroke-dasharray="3 4"/>
          <circle r="43" fill="#131417" stroke="url(#panel-line)" stroke-width="3"/>
          <circle r="37" stroke="#50352d"/>
          <circle r="30" stroke="#75564b" stroke-width="2" stroke-dasharray="2 5"/>
          <path d="M20 -20q11 20 0 40" stroke="#f64f21" stroke-width="8"/>
          <g stroke="#b07b63" stroke-width=".9" fill="#201f20">
            ${Array.from({length:10},(_,i)=>`<path transform="rotate(${i*36})" d="M-6 -4L-8 -23L-4 -41L-3 -28L1 -22L4 -4"/>`).join('')}
          </g>
          <circle r="10" fill="#201e1e" stroke="#925745"/><circle r="4" fill="#ff764a"/>
        </g>
      </defs>
      <g stroke="#c38875" stroke-width=".7" fill="none" opacity=".48">
        <path d="M56 300H706M16 241H718M47 127H693M163 38V332M565 38V332" stroke-dasharray="8 6"/>
        <path d="M151 52H175M553 52H577M33 241V127M24 127H42M24 241H42M710 297h-30M710 290v15M29 297h30M29 290v15"/>
        <circle cx="163" cy="241" r="76" stroke-dasharray="5 9"/><circle cx="565" cy="241" r="76" stroke-dasharray="5 9"/>
      </g>
      <ellipse cx="363" cy="298" rx="331" ry="9" fill="#07080b"/>
      <g stroke="url(#panel-line)" stroke-linejoin="round">
        <path fill="url(#paint-body)" stroke-width="2.5" d="M52 256L62 220Q94 196 143 189L226 170Q321 113 420 128Q459 130 538 159L663 174L678 184L672 198L686 219L668 266L634 272Q650 171 567 173Q488 173 498 272L231 278Q244 180 164 176Q81 172 97 274L39 266Z"/>
        <path fill="#17191c" d="M235 175Q345 111 434 139L471 158L423 172L256 179Z"/>
        <path fill="#262529" d="M241 174Q294 143 344 139L290 175Z"/>
        <path fill="url(#rear)" d="M56 231L98 208L86 228L68 241L62 241Z"/>
        <path fill="#fff1ce" d="M68 219L105 201L86 216L67 223Z"/>
        <path fill="#100f13" d="M235 263L367 241L475 187L432 247L391 263Z"/>
        <path fill="none" d="M370 243L338 252L237 267L256 179L417 174L428 187L393 227Z"/>
        <path fill="#141215" d="M258 165L264 158L283 159L283 166L270 169L268 177L260 178L263 167Z"/>
        <path fill="#301918" d="M480 162L587 155L667 157L665 161L547 167ZM607 166L642 165L651 173L635 172Z"/>
        <path fill="#ff552b" d="M590 174L673 182L669 190L612 182Z"/>
        <path fill="none" stroke-width="1.4" d="M81 243L60 254L93 255M119 189Q172 161 213 185L340 185L487 176L391 221L492 178L557 164L670 177M231 270L399 265L488 236L498 265M638 256L670 236L646 209L620 190L680 199"/>
      </g>
      <use href="#rim" x="163" y="241"/><use href="#rim" x="565" y="241"/>
      <path fill="none" stroke="#ff6f41" stroke-width="1.6" d="M47 267L93 276M233 277L399 275L495 268M631 270L671 266"/>
    </svg>`;
  }

  function render({name,file,model,canSwitch}){
    const view=$('#start-main');
    view.innerHTML=`<div class="car-confirm">
      <div class="choose-title">
        ${tool('home','重新选择文件夹','arrow-left')}
        <h1 translate="no">${esc(name)}</h1>
        ${canSwitch?btn('switch-car','换一辆','arrow-left-right','subtle'):btn('folder','换个文件夹','folder-open','subtle')}
      </div>
      <div class="confirm-body">
        <section class="source-view">
          <canvas id="car-preview" aria-label="${esc(name)} 源模型，可拖动旋转"></canvas>
          <div class="preview-label">${icon('box')} 源模型预览</div>
          <div class="preview-controls">${btn('reset-preview','重置视角','rotate-ccw','small')}<span>拖动旋转　滚轮缩放</span></div>
          <p id="preview-unavailable" role="alert" hidden>已读取模型，当前设备无法显示三维预览。请检查硬件加速，也可以继续制作。</p>
        </section>
        <section class="method">
          <h2>想怎么使用这辆车？</h2>
          <p>选择后可以继续调整模型。此步骤不会改动游戏。</p>
          ${V.api.all('route').map(r=>`<button class="route-link" data-do="route:${esc(r.id)}">
            <span class="route-symbol">${icon(r.icon,25)}</span>
            <span><strong>${r.id==='replace'?esc(r.label):(V.i18n.locale==='en'?'Add a vehicle · Independent build':'新增车辆 · 独立制作')}</strong><span>${r.id==='replace'?'下一步选择游戏里的原车。游戏中出现的这款车都会换成你的模型。':(V.i18n.locale==='en'?'Use your model to generate a skeleton, collision shapes and vehicle definition. No reference vehicle required.':'从模型生成骨架、碰撞和独立车型定义，无需参考车。')}</span></span>
            ${icon('chevron-right',19)}</button>`).join('')}
          ${btn('legacy-addon',V.i18n.locale==='en'?'Legacy workflow with reference car':'兼容模式 · 使用参考车制作','history','subtle')}
        </section>
      </div>
      <div class="source-info">${icon('file-check',16)} <span translate="no">${esc(file.name)}</span><span>${(file.size/V.io.MiB).toFixed(1)} MiB</span>
         <span>${model.parts.length} 个分件</span><span>${model.textureCount} 张纹理</span></div>
    </div>`;
    let viewer;
    try{
      viewer=V.viewer.create($('#car-preview'),()=>{});
      viewer.load(model);
      $('[data-do="reset-preview"]').onclick=()=>viewer.view('editor');
    }catch(error){
      console.warn(error);
      $('#preview-unavailable').hidden=false;
      $('.preview-controls').hidden=true;
      $('#car-preview').hidden=true;
    }
    return ()=>viewer?.dispose();
  }
  V.ui.selection={render,drawing};
})();
