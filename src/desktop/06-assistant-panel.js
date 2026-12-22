// Scoped, in-memory chat. No credentials, model outputs or thumbnails enter
// project archives, autosaves, garage records, URLs or clipboard configs.
(()=>{
 'use strict';
 const V=globalThis.VW,A=V.assistant;
 if(!A)return;
 const {tr:t,state:s}=A,D=V.desktop,W=V.workshopTools,{esc,icon}=V.ui;
 const get=()=>V.app?.current();
 const providers={
   openai:['OpenAI','gpt-5.4-mini','api.openai.com'],
   anthropic:['Anthropic · Claude','claude-sonnet-4-6','api.anthropic.com'],
   deepseek:['DeepSeek','deepseek-flash','api.deepseek.com'],
   xai:['xAI · Grok','grok-4.7','api.grok.com'],
   gemini:['Google · Gemini','gemini-3.8-flash','generativelanguage.googleapis.com'],
   compatible:[t('兼容接口或本地模型','Compatible or local model'),'','']
 };
 const labels={
   project:t('读取当前工程','Read project'),actions:t('查看可用操作','List operations'),parts:t('分件与材质','Parts and materials'),
   geometry:t('读取表面坐标','Read geometry'),groups:t('检查分组','Inspect groups'),references:t('匹配参考车','Rank reference cars'),
   rig:t('检查骨架和坐姿','Inspect rig and seating'),render:t('查看模型','Render vehicle'),edit:t('修改工程','Edit project'),
   history:t('更改撤销记录','Undo or redo'),build:t('制作并回读成品','Build and inspect'),inspect:t('检查成品','Inspect game files'),
   export:t('导出到本机','Export locally'),observe:t('分享本车试驾摘要','Share driving summary'),messages:t('外部消息','External messages'),
   show:t('打开工作区','Show workspace'),seat:t('调整乘员坐姿','Adjust seating'),track:t('调整前后轮距','Adjust track widths'),
   alignTrack:t('对齐轮胎外沿','Align tire edges'),donor:t('更换参考车','Change reference car'),split:t('拆分零件','Split part'),
   cut:t('拆分表面','Separate surfaces'),group:t('组合零件','Group parts'),ungroup:t('解除组合','Ungroup parts'),
   exhaust:t('调整排气','Adjust exhaust'),hinge:t('调整旋转轴','Adjust pivot'),sound:t('设置声浪','Change engine sound'),
   tuning:t('调整操控','Adjust handling'),plate:t('调整车牌','Adjust plates'),glass:t('调整车窗','Change window binding'),
   livery:t('调整涂装','Adjust livery'),uv:t('调整贴图坐标','Adjust texture mapping'),asset:t('选择本地素材','Choose a local file')
 };
 let root,tab='chat',seen=0;
 const q=sel=>root.querySelector(sel);
 const b=(id,label,glyph='',cls='')=>'<button type="button" data-ai="'+id+'" class="va-b '+cls+'">'+(glyph?icon(glyph,15):'')+label+'</button>';
 const section=(name,markup)=>'<section class="va-section"><h3>'+name+'</h3>'+markup+'</section>';
 const check=(id,label,on=false)=>'<label class="va-check"><input id="va-'+id+'" type="checkbox" '+(on?'checked':'')+'>'+label+'</label>';
 const field=(name,html)=>'<label class="va-field">'+name+html+'</label>';
 const options=values=>Object.entries(values).map(([k,v])=>'<option value="'+k+'">'+esc(v[0])+'</option>').join('');
 const ext=()=>q('#va-channel').value==='external';
 function markup(){
   return '<div class="va-heading"><div class="va-mark">'+icon('cable',19)+'</div><div><strong>'+t('AI 助手','AI assistant')+'</strong><small id="va-car"></small></div>'+
     b('close','','x','va-close')+'</div><div class="va-tabs">'+b('chat',t('对话','Chat'),'notebook-tabs')+
     b('connect',t('连接','Connect'),'settings-2')+'<span id="va-link"></span></div>'+
     '<div id="va-chat"><div class="va-controls"><select id="va-channel" aria-label="AI"></select>'+b('clear',t('清空','Clear'))+'</div>'+
     '<div id="va-log" role="log" aria-live="polite"></div><div id="va-compose">'+
     '<p id="va-thinking"></p><div class="va-input"><textarea rows="3" id="va-message" maxlength="4000"></textarea>'+
     '<div class="va-line"><div id="va-sharebox">'+check('share',t('工程摘要','Project context'),true)+check('image',t('附上视图','Attach view'))+'</div>'+
     b('send',t('发送','Send'),'arrow-right','va-primary')+b('stop',t('停止','Stop'),'x','va-primary')+'</div></div>'+
     '<small id="va-destination"></small></div></div>'+
     '<div id="va-connect" hidden>'+
     section(t('内置聊天','Built-in chat'),
     '<p>'+t('使用你自己的服务和额度。密钥仅在本次运行中使用。','Use your own provider and quota. Your API key stays in this session.')+'</p>'+
     field(t('服务商','Provider'),'<select id="va-provider">'+options(providers)+'</select>')+
     '<div id="va-custom">'+field(t('完整接口地址','Full endpoint URL'),'<input id="va-endpoint" autocomplete="off" maxlength="2048" placeholder="http://localhost:11434/v1/chat/completions">')+
     '<small>'+t('仅本机可用非加密连接。修改地址会清除密钥。','Only loopback permits HTTP. Changing the endpoint clears the key.')+'</small></div>'+
     field(t('模型名称','Model ID'),'<input id="va-model" maxlength="120" autocomplete="off" placeholder="model-id">')+
     field(t('个人密钥','API key'),'<input id="va-key" type="password" maxlength="2048" autocomplete="off" spellcheck="false" placeholder="API key">')+
     '<div class="va-line">'+b('forget',t('清除密钥','Forget key'))+b('use',t('返回对话','Back to chat'),'arrow-right','va-primary')+'</div>')+
     section(t('连接外部助手','External assistant')+' · MCP',
     '<p>'+t('在你自己的客户端里工作。开启后，本机同一账户的客户端可读取当前工程、几何和模型视图。离开工程自动断开。','Use your own client. While enabled, clients under your Windows account can read this project, geometry and renders. Leaving disconnects it.')+'</p>'+
     b('mcp','','','va-wide')+check('direct',t('允许直接修改当前工程','Allow direct edits to this project'))+
     '<small>'+t('默认逐次审阅。切换参考车、撤销、导出和读取试驾摘要仍需确认。安装由你操作。','Review each edit by default. Switching donors, undo, export and driving summaries still require approval. You control installation.')+'</small>'+
     field(t('客户端配置','Client configuration'),'<select id="va-client"><option value="codex">Codex · config.toml</option><option value="claude">Claude Code · .mcp.json</option><option value="gemini">Gemini CLI · settings.json</option><option value="json">MCP · JSON</option></select>')+
     '<textarea id="va-config" aria-label="'+t('公开模板','Public template')+'" rows="5" readonly spellcheck="false"></textarea>'+
     '<div class="va-buttons va-config-actions">'+b('copy',t('复制公开模板','Copy template'),'copy')+
     b('copy-local',t('复制本机配置','Copy local config'),'copy')+'</div>'+
     '<small>'+t('公开模板不含个人路径。本机配置会填入当前程序路径，可能包含用户名，请勿公开分享。','The public template omits personal paths. Local config includes the app path and may contain your username. Keep it private.')+'</small>'+
     '<small>'+t('将这一项合并到客户端配置，保留已有服务。开启连接后刷新客户端工具列表。一次连接一个客户端。','Merge this entry into your client settings, preserving other servers. Refresh the tools after enabling. One client at a time.')+'</small>')+'</div>'+
     '<div id="va-error" role="alert" hidden></div>';
 }
 function clientConfig(client,command){
   return client==='codex'?
     '[mcp_servers.oasis]\ncommand = '+JSON.stringify(command)+'\nargs = ["--mcp"]\ntool_timeout_sec = 180':
     JSON.stringify({mcpServers:{oasis:{command,args:['--mcp']}}},null,2);
 }
 function config(){
   q('#va-config').value=clientConfig(q('#va-client').value,'<OASIS_DIR>/PROJECT OASIS.exe');
 }
 // Keep the executable path out of the preview, even when clipboard access
 // fails or a user switches clients. The local option is an explicit action.
 async function copyConfig(local){
   const client=q('#va-client').value;
   let text=q('#va-config').value;
   if(local){
     const {command}=await D.call('mcp.info');
     if(!command||typeof command!=='string')throw Error(t('无法读取本机程序位置','Cannot locate this application'));
     if(root.hidden||tab!=='connect'||q('#va-client').value!==client)return;
     text=clientConfig(client,command);
   }
   let copied=false;
   const write=e=>{
     if(!e.clipboardData)return;
     e.preventDefault();e.clipboardData.setData('text/plain',text);copied=true;
   };
   document.addEventListener('copy',write);
   try{document.execCommand('copy')}finally{document.removeEventListener('copy',write)}
   if(!copied)await navigator.clipboard.writeText(text);
   V.ui.toast(local?t('已复制本机配置，请勿公开分享','Copied local config. Keep it private.'):t('已复制公开模板','Public template copied'));
 }
 function setupProvider(){
   s.provider=q('#va-provider').value;
   const [label,model]=providers[s.provider];
   q('#va-key').value='';q('#va-model').value=model;q('#va-custom').hidden=s.provider!=='compatible';
   q('#va-channel').innerHTML='<option value="api">'+esc(label)+'</option><option value="external">MCP · '+t('外部助手','External assistant')+'</option>';
   s.history=[];status();
 }
 function credentials(){
   const pick=id=>q('#va-'+id).value.trim();
   return {provider:s.provider,endpoint:s.provider==='compatible'?pick('endpoint'):'',model:pick('model'),key:pick('key'),
     share:q('#va-share').checked,image:q('#va-image').checked,external:ext()};
 }
 function error(text){
   if(!root)return;
   q('#va-error').hidden=!text;q('#va-error').textContent=text||'';
 }
 function welcome(){
   const box=q('#va-log');
   if(s.events.length||!get()){
     if(s.events.length)return;
     box.innerHTML='<div class="va-intro">'+icon('car',28)+'<h3>'+t('带上你的助手','Bring your own assistant')+'</h3><p>'+
       t('先配置个人服务，再打开工程与助手共同编辑。也可以只问制作方法。','Connect your own provider and open a project to edit together, or ask for advice.')+'</p>'+b('connect',t('设置连接','Set up a connection'),'settings-2')+'</div>';return;
   }
   box.innerHTML='<div class="va-intro">'+icon('scan-eye',29)+'<h3>'+t('从这辆车开始','Start with this car')+'</h3><p>'+
     t('描述想改的地方，或让助手先检查。编辑可在主界面调整和撤销。','Describe an edit or ask for a check. Adjust and undo changes in the editor.')+'</p>'+
     [t('检查头部空间和方向盘握位','Check headroom and reach'),t('检查车门支点，先不要修改','Check door pivots without editing'),t('对齐前后轮胎外沿','Align both axles to the original tires')].map(x=>b('prompt',x,'arrow-right','va-example')).join('')+'</div>';
 }
 function status(){
   if(!root)return;
   const c=get(),isMcp=ext(),active=s.connected,waiting=!!s.pending;
   const [label,,domain]=providers[s.provider];
   q('#va-car').textContent=c?.store.data.name||'PROJECT OASIS';
   q('#va-link').textContent=active?'MCP · '+t('已开启','On'):'';
   q('#va-missing')?.remove();
   q('[data-ai=mcp]').textContent=active?t('断开连接','Disconnect MCP'):c?t('开启本工程连接','Enable MCP for this project'):t('请先打开工程','Open a project first');
   q('[data-ai=mcp]').disabled=!c;
   q('#va-direct').disabled=!active||waiting;
   q('#va-direct').checked=s.direct;
   q('#va-sharebox').hidden=isMcp||!c;
   q('#va-thinking').hidden=!s.thinking;
   q('#va-thinking').textContent=t('正在分析…','Thinking…');
   q('[data-ai=send]').hidden=!!s.thinking;
   q('[data-ai=send]').disabled=waiting||A.busy||isMcp&&!active;
   q('[data-ai=stop]').hidden=!s.thinking;
   q('[data-ai=clear]').disabled=A.busy||waiting;
   q('#va-channel').disabled=A.busy||waiting;
   q('#va-connect').querySelectorAll('#va-provider,#va-model,#va-key,#va-endpoint').forEach(n=>n.disabled=A.busy);
   q('#va-message').placeholder=isMcp?'MCP · '+t('给外部助手留言','Leave a message for your client'):t('想调整哪里？','What would you like to change?');
   q('#va-destination').textContent=isMcp?(active?t('消息留在本机，外部助手调用 vishva_messages 时读取。','Local inbox. The client must call vishva_messages to read it.'):t('在连接页开启外部助手。','Enable MCP in Connect.')):
     (domain||label)+' · '+(c&&q('#va-share').checked?t('将发送对话、工程摘要和查询到的零件数据','Sends chat, project summary and queried part data'):t('仅发送对话','Sends chat only'))+
     (q('#va-image').checked?t('及当前视图',' plus current view'):'');
   for(const el of document.querySelectorAll('.ai-launch')){
     el.setAttribute('aria-expanded',String(!root.hidden));el.classList.toggle('va-on',active);el.classList.toggle('va-unread',root.hidden&&serial()>seen);
   }
   for(const el of root.querySelectorAll('[data-ai=undo]')){
     el.disabled=!c||!c.store.canUndo||el.dataset.rev!==W.revision(c)||waiting||!!s.thinking;
   }
 }
 const serial=()=>s.events.at(-1)?.id||0;
 function values(c,op){
   const b=c.store.data.build;
   if(op?.type==='seat'&&['driver','passenger'].includes(op.side)&&Array.isArray(op.offsetMm)&&op.offsetMm.length===3&&op.offsetMm.every(Number.isInteger)){
     const current=b.seatAnchors?.[op.side]||[0,0,0];
     return [t('向右','Right'),t('向前','Forward'),t('高度','Height')].map((name,i)=>({
       name,field:i,from:Math.round(current[i]*1000),limit:Math.round(1000*V.compiler.seatAnchors.limits[i])
     }));
   }
   if(op?.type==='track'){
     return ['front','rear'].filter(k=>Number.isInteger(op[k+'Mm'])).map(k=>({
       name:k==='front'?t('前轮','Front'):t('后轮','Rear'),field:k+'Mm',from:Math.round((b.track?.[k]||0)*1000),limit:300
     }));
   }
 }
 const target=op=>op.type==='seat'?op.offsetMm:op;
 function controls(e){
   const op=e.args.op;
   if(e.waiting&&op?.type==='asset'){
     return '<input type="file" id="va-asset" required accept="'+(op.kind==='sound'?'audio/*,.wav,.mp3,.ogg':op.kind==='livery'?'image/png,image/jpeg,image/webp':'image/png,image/jpeg')+'">';
   }
   if(!e.before?.length)return '';
   return '<div class="va-values">'+e.before.map(({name,field,from,limit})=>{
     const n=target(op)[field];
     return '<label>'+name+'<span>'+from+' →</span>'+(e.waiting?
       '<input type="number" required step="1" min="-'+limit+'" max="'+limit+'" data-ai-axis="'+field+'" value="'+n+'">':'<b>'+n+'</b>')+' mm</label>';
   }).join('')+'</div>';
 }
 function description(e){
   const a=e.args,o=a.op;
   if(e.label==='history')return a.direction==='undo'?t('撤销上一步','Undo last change'):t('重做上一步','Redo last change');
   if(e.label==='export')return a.format;
   if(e.label==='show')return a.page;
   if(e.label==='build')return e.summary?t('已核对','Verified')+' · '+e.summary.tiers.length+' '+t('层模型','model layers'):e.progress;
   if(e.label==='observe')return t('将向外部助手发送本车的坐姿、车门和灯光测量结果。','Shares this car’s seat, door and light measurements.');
   if(!o)return [a.query,a.view,a.source].filter(Boolean).join(' · ');
   if(o.type==='donor')return o.id+' · '+t('将重置原有的座椅、门轴和其他参考车定位。','Resets seats, hinges and other donor-specific calibration.');
   if(o.type==='asset')return (o.kind==='sound'?t('发动机声浪','Engine audio'):o.kind==='badge'?t('车标','Badge'):t('涂装','Livery'))+(o.id?' · '+o.id:'');
   if(o.type==='seat')return [o.side==='wheel'?t('方向盘','Steering wheel'):o.side==='passenger'?t('副驾','Passenger'):t('驾驶员','Driver'),
     o.mode==='animation'?t('独立乘员偏移','Occupant offset'):o.mode==='linked'?t('联动座椅','Move with seat'):'',o.action].filter(Boolean).join(' · ');
   if(e.before?.length)return '';
   if(o.type==='track')return [o.frontMm!=null?t('前轮','Front')+' '+o.frontMm+' mm':'',o.rearMm!=null?t('后轮','Rear')+' '+o.rearMm+' mm':''].filter(Boolean).join(' · ');
   return limited([o.key,o.id,o.name,o.target,Array.isArray(o.ids)?o.ids.join(', '):''].filter(Boolean).join(' · '));
 }
 const limited=s=>String(s??'').slice(0,220);
 function measurements(r){
   if(!r)return '';
   const lines=[],driver=r.cabin?.driver;
   if(Number.isInteger(r.total))lines.push(t('匹配','Matches')+' · '+r.total);
   if(r.trackMm)lines.push(t('前后轮距','Front / rear track')+' '+r.trackMm.join(' / ')+' mm');
   if(Number.isFinite(driver?.margin))lines.push(t('预计头顶余量','Estimated headroom')+' '+Math.round(1000*driver.margin)+' mm');
   if(Number.isFinite(driver?.gripError))lines.push(t('握位偏差','Reach error')+' '+Math.round(1000*driver.gripError)+' mm');
   if(r.warnings?.length)lines.push(t('需检查','Check')+' · '+r.warnings.length);
   return lines.length?'<p>'+lines.map(esc).join('<br>')+'</p>':'';
 }
 function card(e){
   const op=e.args.op,txt=description(e);
   const label=e.label==='edit'&&op?.type!=='build'&&Object.hasOwn(labels,op?.type)?labels[op.type]:labels[e.label];
   const badge=e.waiting?t('待确认','Review'):e.error?t('未执行','Failed'):e.busy?t('处理中','Working'):
     e.undo?t('已应用','Applied'):e.summary?.changed===false?t('无需修改','No change'):t('完成','Done');
   const info=e.summary?.tiers?e.summary:e.label==='messages'?null:op||Object.fromEntries(Object.entries(e.args).filter(([k])=>k!=='revision'));
   return '<div class="va-line"><b>'+esc(label)+'</b><span class="va-tag">'+badge+'</span></div>'+
     (txt?'<p>'+esc(txt)+'</p>':'')+(e.error?'<p class="va-red">'+esc(e.error)+'</p>':'')+
     (e.image?'<img alt="3D" src="'+esc(e.image)+'">':'')+
     controls(e)+measurements(e.summary)+
     (info&&Object.keys(info).length?'<details '+(e.waiting&&op&&!e.before?.length&&op.type!=='asset'?'open':'')+'><summary>'+t('查看详情','Details')+'</summary><pre>'+esc(JSON.stringify(info,null,2).slice(0,24000))+'</pre></details>':'')+
     (e.waiting?'<div class="va-buttons">'+b('reject',t('拒绝','Decline'))+b('approve',t('确认执行','Approve'),'check','va-primary')+'</div>':'')+
     (e.undo?'<button type="button" class="va-b" data-ai="undo" data-rev="'+esc(e.revision)+'">'+icon('undo-2',14)+t('撤销此次编辑','Undo edit')+'</button>':'')+
     (e.summary?.tiers?'<div class="va-buttons">'+b('proof',t('成品预览','Preview'),'box')+b('deliver',t('检查与安装','Review install'),'package')+'</div>':'');
 }
 function update(e){
   if(!root)mount();
   const box=q('#va-log');
   box.querySelector('.va-intro')?.remove();
   let row=q('#va-row-'+e.id);
   if(!row){row=document.createElement('div');row.id='va-row-'+e.id;box.append(row)}
   row.className='va-row va-'+e.type+(e.waiting?' va-wait':'');
   row.innerHTML='<small>'+esc(e.source||'OASIS')+'</small>'+(e.type==='operation'?card(e):'<div>'+esc(e.label)+'</div>');
   if(box.children.length>100)box.firstElementChild.remove();
   if(!root.hidden&&tab==='chat')seen=serial();
   box.scrollTop=box.scrollHeight;status();
 }
 function open(next='chat'){
   if(!root)mount();
   root.hidden=false;document.body.classList.add('va-open');error('');
   tab=next;
   q('#va-chat').hidden=tab!=='chat';q('#va-connect').hidden=tab!=='connect';
   for(const btn of root.querySelectorAll('.va-tabs button'))btn.setAttribute('aria-pressed',String(btn.dataset.ai===tab));
   if(tab==='chat'){seen=serial();welcome();q('#va-log').scrollTop=q('#va-log').scrollHeight}
   if(tab==='connect')config();
   status();
 }
 function close(){if(root){root.hidden=true;document.body.classList.remove('va-open');status()}}
 function clear(){
   s.history=[];s.inbox=[];s.events=[];q('#va-log').replaceChildren();welcome();
   q('#va-message').value='';q('#va-image').checked=false;
 }
 function leave(){
   if(!root)return;
   clear();close();q('#va-log').replaceChildren();q('#va-channel').value='api';
 }
 async function send(){
   const input=q('#va-message'),prompt=input.value.trim(),cfg=credentials();
   if(!prompt||A.busy)return;
   if(!cfg.external){
     if(!cfg.model||cfg.provider==='compatible'&&!cfg.endpoint||cfg.provider!=='compatible'&&!cfg.key){
       open('connect');error(t('请先填写模型和个人连接信息','Enter your model and connection settings first'));return;
     }
   }
   input.value='';q('#va-image').checked=false;
   try{await A.chat(prompt,cfg)}
   catch(e){if(!input.value)input.value=prompt;throw e}
 }
 async function act(el){
   const action=el.dataset.ai;
   error('');
   switch(action){
     case 'chat':case 'connect':return open(action);
     case 'close':return close();
     case 'clear':if(!A.busy)clear();return;
     case 'send':return send();
     case 'stop':return A.stop();
     case 'use':q('#va-channel').value='api';open();q('#va-message').focus();return;
     case 'forget':A.stop();q('#va-key').value='';s.history=[];return;
     case 'prompt':q('#va-message').value=el.textContent.trim();q('#va-message').focus();return;
     case 'mcp':
       el.disabled=true;
       try{
         if(s.connected){await A.disconnect();q('#va-channel').value='api'}
         else {await A.enable();q('#va-channel').value='external'}
       }finally{status()}
       return;
     case 'copy':case 'copy-local':
       el.disabled=true;
       try{await copyConfig(action==='copy-local')}finally{el.disabled=false}
       return;
     case 'approve':case 'reject':
       if('va-row-'+s.pending?.record.id!==el.closest('.va-row')?.id)return;
       if(action==='approve'){
         const inputs=[...el.closest('.va-row').querySelectorAll('input')];
         if(!inputs.every(i=>i.reportValidity()))return;
         const {record}=s.pending;
         for(const input of inputs)if(input.dataset.aiAxis!==undefined){
           const key=input.dataset.aiAxis,op=target(record.args.op);
           if(op[key]!==input.valueAsNumber){record.adjusted=true;op[key]=input.valueAsNumber}
         }
         s.pending.accept(q('#va-asset')?.files[0]);
       }else A.cancelReview();
       return;
     case 'undo':{
       const c=get();
       if(c&&!c.guide.pending&&!A.busy&&el.dataset.rev===W.revision(c)){
         await c.handle('undo');status();
       }
       return;
     }
     case 'proof':case 'deliver':{
       const c=get(),row=el.closest('.va-row'),prev=s.events.find(x=>'va-row-'+x.id===row.id);
       if(!c||!prev||prev.revision!==W.revision(c)||!W.candidate(c))throw Error(t('数据已变化，请重新生成成品','Changes detected. Rebuild first.'));
       if(action==='proof')return V.proof.prepare(c);
       close();return c.handle('make');
     }
   }
 }
 function mount(){
   root=document.createElement('section');root.id='vishva-ai';root.hidden=true;
   root.setAttribute('aria-label',t('AI 助手','AI assistant'));root.translate=false;
   root.innerHTML=markup();document.body.append(root);
   q('[data-ai=close]').setAttribute('aria-label',t('关闭','Close'));
   root.addEventListener('click',e=>{
     const el=e.target.closest('[data-ai]');
     if(el&&!el.disabled)act(el).catch(err=>error(err.message));
   });
   root.addEventListener('keydown',e=>{
     e.stopPropagation();
     if(e.key==='Escape'){e.preventDefault();close()}
     if(!e.isComposing&&e.target.id==='va-message'&&e.key==='Enter'&&!e.shiftKey){
       e.preventDefault();if(!q('[data-ai=send]').disabled)send().catch(err=>error(err.message));
     }
   });
   q('#va-endpoint').oninput=()=>{q('#va-key').value='';s.history=[]};
   q('#va-key').oninput=q('#va-model').oninput=()=>{s.history=[]};
   q('#va-provider').onchange=setupProvider;
   q('#va-client').onchange=config;
   q('#va-direct').onchange=e=>{s.direct=!!(s.connected&&e.target.checked);status()};
   q('#va-channel').onchange=q('#va-share').onchange=q('#va-image').onchange=status;
   setupProvider();
 }
 V.aiPanel={values,update,status,open,leave,toggle:()=>!root||root.hidden?open():close()};
})();
