(()=>{
 'use strict';
 const V=globalThis.VW,D=V.desktop,{esc,download}=V.ui;
 if(!D.available)return;
 const en=V.i18n.locale==='en',t=(zh,eng)=>en?eng:zh;
 const mm=x=>x==null?'—':x+' mm';
 const one=(label,value)=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
 // Keep historical near records readable. A key press alone does not identify
 // the vehicle selected by the game's entry task.
 function approaches(data){
   const seen=new Map();
   for(const line of data.lines||[]){
     const m=/^([a-f0-9]{16}) (\d+) P (near|press|enter|driver) ([a-f0-9]{8}|\?) (\?|-?\d{1,3}) (\?|-?\d{1,3})(?: (\?|0\.\d{3}|1\.000) (\?|0\.\d{3}|1\.000) (\?|-?\d{1,5},-?\d{1,5},-?\d{1,5}))?$/.exec(line);
     if(!m||!data.targets?.[m[1]])continue;
     const [,key,,stage,layout,lock,capacity,left,right,position]=m;
     const a=seen.get(key)||{key,car:data.targets[key],layout:'?'};
     a[stage]=true;
     if(layout!=='?')a.layout=layout;
     a.lock=lock;a.capacity=capacity;
     if(Number(capacity)<0)a.invalidCapacity=Number(capacity);
     if(left){
       a.ratios=[left,right].map(x=>x==='?'?null:Number(x));
       a.position=position==='?'?null:position.split(',').map(Number);
     }
     seen.set(key,a);
   }
   return seen;
 }
 function layoutLine(c,value){
   const layout=!value||value==='?'?'—':esc(value);
   const status=!c.layout?'':layout==='—'?t(' · 未读取',' · Not read'):c.layout===value?t(' · 匹配',' · Match'):t(' · 与成品不同',' · Mismatch');
   return one(t('运行布局','Live layout'),layout+status)+(c.layout?one(t('预期布局','Expected layout'),esc(c.layout)):'');
 }
 function stageLine(a,seated){
   const status=seated?t('已记录驾驶员入座','Driver seated'):!a?t('尚未记录到驾驶员入座。','No driver sample yet.'):
     a?.enter?t('正在尝试上车','Entry task observed'):a?.press?t('近车时按下上车键','Enter pressed nearby'):t('已靠近车辆','Vehicle nearby');
   const ratio=x=>x==null?'—':Math.round(x*100)+'%';
   return one(t('观察阶段','Observed stage'),status)+(a?one(t('门锁状态码 / 最大乘客数','Lock code / max passengers'),
     esc(a.lock)+' / '+esc(a.capacity)):'')+
     (a?.invalidCapacity<0?one(t('乘客容量异常','Invalid passenger capacity'),
       t('游戏返回负值，无法确认座位可用','The game returned a negative value. Seat availability is unconfirmed')+' ('+a.invalidCapacity+')'):'')+
     (a?.ratios?one(t('上车时车门开度 · 左 / 右','Door opening on attempt · L / R'),a.ratios.map(ratio).join(' / ')):'')+
     (a?.position?one(t('尝试上车时人物位置 · X / Y / Z','Player position on attempt · X / Y / Z'),a.position.join(' / ')+' mm'):'');
 }
 function bindingLine(c){
   const v=c.transport;
   if(!v?.slice(0,6).some(Boolean))return '';
   return one(t('独立乘员定位偏移 · X / Y / Z','Independent occupant offset · X / Y / Z'),
     t('驾驶位 ','Driver ')+v.slice(0,3).join(' / ')+' mm<br>'+t('乘客位 ','Passenger ')+v.slice(3,6).join(' / ')+' mm');
 }
 function postureLine({attempts,samples,first,latest,peakZ}){
   if(!latest)return '';
   const missing=t('未测得','Unavailable');
   const xyz=point=>point?point.join(' / ')+' mm':missing;
   const signed=x=>x==null?'—':(x>0?'+':'')+x;
   const references=['seat','left','right','wheel'];
   const heights=read=>references.map(key=>signed(read(key))).join(' / ')+' mm';
   return '<h4>'+t('驾驶员骨骼与方向盘','Driver bones and steering wheel')+' · X / Y / Z</h4><dl>'+
     one(t('角色模型','Character model'),latest.model||missing)+
     one(t('有效骨骼采样','Valid bone samples'),samples+' / '+attempts)+
     (first?one(t('本段首次采样高度 · 头骨 / 骨盆','First sampled heights · head bone / pelvis'),
       mm(first.headZ)+' / '+mm(first.pelvisZ))+
       one(t('同期支点高度 · 座底 / 靠背','Pivot heights at that time · base / backrest'),
       mm(first.baseZ)+' / '+mm(first.backZ)):'')+
     one(t('头骨','Head bone'),xyz(latest.head))+one(t('骨盆','Pelvis'),xyz(latest.pelvis))+
     one(t('方向盘支点','Steering pivot'),xyz(latest.wheel))+'</dl>'+
     (samples?'<small>'+t('以下依次使用驾驶位定位点、左门轴、右门轴和方向盘支点作为参照。',
       'References in order are the seat locator, left hinge, right hinge and steering pivot.')+'</small><dl>'+
       one(t('头骨相对高度','Relative head bone height'),heights(key=>latest.relative[key]?.[2]))+
       one(t('连续驾驶中最大高度变化','Largest height change per reference'),heights(key=>peakZ[key]?.delta))+'</dl>':'')+
     '<small>'+t('首次采样可能在行驶途中。其余坐标取最近一次驾驶采样。高度变化从同一次驾驶的首个有效样本算起，门轴仅在关门时比较。头骨位置无法确定头顶净空。',
       'The first available sample may be mid-drive. Other positions use the latest driving sample in vehicle coordinates. Height changes start at the first valid sample of each continuous drive. Hinges are compared with doors closed. The head bone cannot establish clearance above the head.')+'</small>';
 }
 function seatRailLine({seatRail,thresholdMm}){
   const {expected,latest,sustainedPeak,checks}=seatRail;
   if(!latest&&!expected)return '';
   const xyz=p=>p.map(x=>x>0?'+'+x:x).join(' / ')+' mm';
   const difference=r=>mm(r.distance)+' · '+xyz(r.delta);
   const missing=t('样本不足','Insufficient samples');
   const title='<h4>'+t('驾驶位定位点相对滑轨','Driver locator relative to rail')+' · X / Y / Z</h4>';
   const positions=one(t('成品位置','Exported position'),expected?xyz(expected):t('缺少成品基准','No exported reference'))+
     one(t('最近有效位置','Latest valid position'),latest?xyz(latest.offset):missing);
   if(!expected)return title+'<dl>'+positions+'</dl>';
   const peak=sustainedPeak?'<strong class="dw-tag amber">'+difference(sustainedPeak)+'</strong>':
     checks?t('未见持续偏差','No sustained deviation'):missing;
   return title+'<dl>'+positions+
     one(t('最近偏差','Latest deviation'),latest?difference(latest):missing)+
     one(t('持续偏差峰值','Peak sustained deviation'),peak)+'</dl><small>'+
     t('同一次驾驶中，连续两次相对成品的偏差均达到 ','Two consecutive deviations from the exported position of at least ')+mm(thresholdMm)+
     t(' 且方向相近时记录。定位点无法确认人物头部高度或是否发生碰撞。',
       ' in a similar direction on the same drive count as sustained. The locator cannot confirm head height or a collision.')+'</small>';
 }
 function shiftsLine({thresholdMm,events,checks}){
   const labels={base:t('座底相对滑轨','Seat base vs rail'),locator:t('定位点相对座底','Locator vs seat base'),
     left:t('左门轴相对支撑','Left hinge vs support'),right:t('右门轴相对支撑','Right hinge vs support')};
   const rows=Object.entries(labels).map(([part,label])=>{
     const hits=events.filter(e=>e.part===part);
     if(!hits.length)return one(label,checks[part]?t('未见持续跳变','No sustained jump'):t('样本不足','Insufficient samples'));
     const peak=hits.reduce((a,b)=>b.distance>a.distance?b:a);
     const delta=peak.delta.map(x=>x>0?'+'+x:x).join(' / ');
     const count=en?hits.length+(hits.length===1?' jump':' jumps'):hits.length+' 次';
     return one(label,'<strong class="dw-tag amber">'+count+' · '+t('最大 ','Max ')+mm(peak.distance)+'</strong> X / Y / Z '+delta+' mm');
   });
   return '<h4>'+t('近期驾驶中的相对位置跳变','Relative position jumps during recent driving')+' · ≥ '+mm(thresholdMm)+'</h4>'+
     '<dl>'+rows.join('')+'</dl><small>'+t('仅比较同一次驾驶中跳变前后各两次稳定采样。门轴仅在关门时比较。无法单凭位移确认撞击。',
       'Requires two steady samples before and after a jump on the same drive. Hinges are checked with the door closed. A shift alone does not prove impact.')+'</small>';
 }
 const door=f=>f?t('拟合 ','Fit ')+f.degrees+'° · '+t('轴心位移 ','pivot drift ')+mm(f.drift)+' · '+t('误差 ','residual ')+mm(f.error):t('等待开门','Awaiting motion');
 let latest;
 D.actions.exportObservation=()=>{
   if(latest)download({name:'OASIS-drive.json',bytes:new TextEncoder().encode(JSON.stringify(latest,null,2)).buffer});
 };
 D.observation=data=>{
   if(!data)return '';
   const records=V.observation.summarize(data),seen=approaches(data);
   const seated=new Set((data.lines||[]).filter(l=>/^[a-f0-9]{16} \d+ S (?:settle|drive) /.test(l)).map(l=>l.slice(0,16)));
   const waiting=(data.spawned||[]).filter(k=>data.targets?.[k]&&!seen.has(k)&&!records.some(r=>r.key===k));
   const nearby=[...seen.values()].filter(a=>!records.some(r=>r.key===a.key));
   latest={version:1,workshopVersion:V.version,units:'mm',samples:data,summary:records,approaches:[...seen.values()]};
   const note=data.noMenu?t('请先在独立配置安装或升级工坊菜单。','Install or update the workshop menu in your isolated profile.'):
     data.busy?t('正在等待读取本次日志。','Waiting for this drive log.'):
     data.stopped?t('观察已停止，已保留本次样本。','Observation stopped. Samples are still available.'):
     !data.ready?t('等待游戏载入观察脚本。','Waiting for the game to load the observer.'):
     !records.length?t('靠近车辆并按上车键。未记录到驾驶员入座时也可导出观察记录。','Approach the car and press Enter Vehicle. You can export observations even if entry fails.'):
     t('人物原点和相机均为车体相对高度。再驾驶参考车可比较人物高度。','Root and camera heights are vehicle-relative. Drive the donor too for a root-height comparison.');
   const cards=records.slice(0,12).map(r=>{
     const c=r.car;
     return '<section class="dw-measure"><h3 translate="no">'+esc(c.name||c.model)+'</h3><dl>'+
       stageLine(seen.get(r.key),seated.has(r.key))+layoutLine(c,r.layout)+one(t('定位点 / 座底','Locator / base'),mm(r.seat)+' / '+mm(r.base))+
       one(t('人物原点 / 相机','Player root / camera'),mm(r.root)+' / '+mm(r.cam))+
       (r.rootZero&&r.root==null&&!r.shifts.posture.latest?.head?one(t('坐高验证','Seated height'),t('人物原点为零向量，无法验证坐高','The player root is (0, 0, 0). Seated height cannot be verified.')):'')+
       (r.rootDelta!=null?one(t('人物原点与参考车之差','Root vs donor'),mm(r.rootDelta)):'')+
       (!c.stock?one(t('成品定位点','Exported locator'),mm(c.bones?.[2]?.[3]))+
         (r.seatDelta!=null?one(t('定位点高度偏差','Locator height difference'),mm(r.seatDelta)):'')+bindingLine(c)+
         one(t('左门','Left door'),door(r.left))+one(t('右门','Right door'),door(r.right))+
         one(t('前灯原点偏差 · 左 / 右','Light origin error · L / R'),(r.light||[null,null]).map(mm).join(' / ')):'')+'</dl>'+
       postureLine(r.shifts.posture)+seatRailLine(r.shifts)+shiftsLine(r.shifts)+'</section>';
   }).join('');
   return '<div class="dw-card dw-observe" translate="no"><div class="dw-between"><h2>'+t('运行时观察','Drive observations')+'</h2>'+
     (records.length||waiting.length||nearby.length?D.btn('exportObservation',t('导出观察记录','Export observations'),'download','soft'):'')+'</div><p>'+note+'</p>'+
     waiting.map(k=>'<p>'+esc(data.targets[k].name||data.targets[k].model)+' · '+t('已生成，尚未记录到驾驶员入座。','Spawn confirmed. No driver sample yet.')+'</p>').join('')+
     (data.total?'<p>'+t('车辆目录挂载记录 ','Vehicle catalog mount records ')+data.mounted.length+' / '+data.total+'</p>':'')+
     nearby.slice(0,12).map(a=>'<section class="dw-measure"><h3 translate="no">'+esc(a.car.name||a.car.model)+'</h3><p>'+
       t('尚未记录到驾驶员入座。','No driver sample yet.')+'</p><dl>'+stageLine(a,false)+layoutLine(a.car,a.layout)+bindingLine(a.car)+'</dl></section>').join('')+cards+
     (records.length?'<small>'+t('门角由实测轨迹拟合。人物原点不代表头顶高度，光束方向请对墙检查。','Door angles are fitted to observed motion. The player root does not measure head clearance. Check beam aim against a wall.')+'</small>':'')+'</div>';
 };
})();
