// Front entry calibration in vehicle coordinates. Catalog measured from the
// supported 1.0.2.1 layout -> entry animation -> matching model override.
// The desktop writer always reads the actual records from local packs.
(()=>{
 'use strict';
 const V=globalThis.VW,entries=new Map();
 for(const [names,x,y,z,rightX=x,rightY=y,base=null] of [
   ['akane aleutian allander asterope2 astron baller2 baller8 buffalo6 caracara4x4 cavalcade3 chavosxs contender declasse500 dorado dubsta futo granger granger3600lx gresleyxt greta hellion impaler5 intruder jubilee kamacho landstalker2 meritlx mesa montagne patriot3 pmp700 raiden reblagts reclaimer schafter3 stanier sugoi toros vstr willard xls yosemite',1010,-420,500],
   ['arcturus vectre',900,-600,420],
   ['banshee buccaneer carbonizzare cheetah2 comet7 cometretro coquette coquette2 coquette4 drafter emerus fr36 italirsx lasso mambagt neon paragon penumbraff tempesta thrax vitello wymankitcar zion2 zorrusso',1010,-420,700],
   ['bison4',1110,-250,-200],['boxville',990,394,268],
   ['burrito minivan shuttle speedo vivanite yougaxl',1179,-362,268],
   ['deviant dominator7 gauntlet4 gauntlet5 impaler6 manana phoenix schafters schutzen stallion sungrazer tulip tulip2 woodland',1010,-700,450,1010,-620],
   ['golfcarthotrod',850,300,0],['infernus2',1010,-150,700,1010,-150,[1010,-420,700]],
   ['iota',1463,-95,-465,1427],['picador walton',1010,-620,500],['riata',1010,-420,0,1010,-420,[1010,-420,500]],
   ['tractor2',1914,700,-997],['windsor2',1110,1000,350]
 ])for(const donor of names.split(' '))entries.set(donor,{leftDoor:[-x,y,z],rightDoor:[rightX,rightY,z],override:!!base,base});
 // A model-specific override belongs to its original model key. Cloned
 // cars use the entry animation's default vector, even with the same layout.
 function nativePoint(p,side){
   const row=entries.get(p.donor);
   if(!row?.[side]||p.route!=='addon')return null;
   const anchor=row.base?row.base.map((v,i)=>i===0&&side==='leftDoor'?-v:v):row[side];
   return anchor.map(n=>n/1000);
 }
 const limits=[350,500,300];
 function entry(p){
   const b=p.build;
   if(p.route!=='addon'||!entries.has(p.donor)||b.entryOffset===false)return null;
   if(b.entryOffset)return b.entryOffset;
   return entries.get(p.donor).override&&(b.hinges?.leftDoor||b.hinges?.rightDoor)?[0,0,0]:null;
 }
 function plan(p){
   if(p.route!=='addon')return null;
   const b=p.build,v=entry(p);
   const mm=k=>b.seatMode==='animation'&&b.seatAnchors?.[k]?b.seatAnchors[k].map(x=>Math.round(x*1000)):[0,0,0];
   const data=[...mm('driver'),...mm('passenger'),v?1:0,...(v||[0,0,0])];
   return data.some(Boolean)?data:null;
 }
 function point(p,key){
   const m=entry(p),anchor=entries.get(p.donor)?.[key];
   if(!m||!anchor)return null;
   return anchor.map((v,i)=>(v+m[i]*(i===0&&key==='leftDoor'?-1:1))/1000);
 }
 function reinstall(p){
   if(!p.built||!plan(p)||p.built.key===V.buildKey(p))return '';
   return '已保留独立坐姿和入口设置。请用新版重新制作并安装，随后进游戏检查上下车。';
 }
 // A validated, source-free share may be reopened to edit its native meshes.
 // Restore the independent offsets without applying a second seat transform.
 function restore(p,data){
   if(data==null)return;
   const bounds=[220,350,250,220,350,250,1,...limits];
   if(p.route!=='addon'||!entries.has(p.donor)||!Array.isArray(data)||data.length!==10||
     bounds.some((max,i)=>!Number.isInteger(data[i])||Math.abs(data[i])>max)||
     data[6]<0||!data[6]&&data.slice(7).some(Boolean))throw Error('人物进出位置超出范围。');
   const b=p.build;
   b.entryOffset=data[6]?data.slice(7):false;
   if(data.slice(0,6).some(Boolean)){
     b.seatMode='animation';
     const at=i=>data.slice(i,i+3).map(x=>x/1000);
     b.seatAnchors={driver:at(0),passenger:at(3)};
   }
 }
 V.behavior={entries,limits,entry,point,nativePoint,plan,restore,reinstall};
})();
