// Procedural view through the concrete portal. Paint the fixed geometry once per
// size / lighting change, redraw only the lake while the room is visible.
(()=>{
 'use strict';
 const V=globalThis.VW;
 const palettes={
   dawn:  ['#574c72','#ef9392','#ffb366','#ffedbf','#cc7b70','#90586a','#543848','#443045','#f4a078','#ffc8a4'],
   noon:  ['#386995','#76b6d8','#c5e6e8','#ffffec','#93b4c6','#628598','#324f69','#33556c','#99d2e1','#d6effd'],
   sunset:['#6e392e','#d48361','#fc7534','#fff293','#b35b40','#813e32','#4d2928','#512c28','#fd8840','#ff9f5e'],
   dusk:  ['#0e1639','#484979','#c36f7d','#fff1dc','#684665','#443454','#261f39','#241e38','#c97978','#ff9764']
 };
 const clock=hour=>hour>=19||hour<5?'dusk':hour<9?'dawn':hour<16?'noon':'sunset';
 const read=(k,valid,fallback)=>{try{const n=localStorage.getItem('oasis.room.'+k);if(valid.includes(n))return n}catch{}return fallback};
 const phases=['auto',...Object.keys(palettes)],tiers=['compat','balanced','high','ultra'];
 const prefs={time:read('time',phases,'auto'),quality:read('quality',tiers,'high')};
 V.ui.room={
   clock,phases,tiers,prefs,phase:()=>prefs.time==='auto'?clock(new Date().getHours()):prefs.time,
   set(k,v){
     if(!(k==='time'?phases:k==='quality'?tiers:[]).includes(v))return;
     prefs[k]=v;try{localStorage.setItem('oasis.room.'+k,v)}catch{}
     window.dispatchEvent(new Event('oasis-room'));
   }
 };
 V.ui.horizon=(canvas,onTime)=>{
   const c=canvas.getContext('2d',{alpha:false}),still=document.createElement('canvas'),g=still.getContext('2d',{alpha:false});
   const floorLine=.585,lakeHeight=floorLine-.49;
   let W,H,R,C,Y,S,sy,p,phase,level,resizeFrame=0;
   let seed=73;
   const rand=()=>{seed=seed*16807%2147483647;return seed/2147483647};
   const circle=(x,y,r)=>{g.beginPath();g.arc(x,y,r,0,Math.PI*2)};
   const stops=(grad,colors)=>{colors.forEach(([k,color])=>grad.addColorStop(k,color));return grad};
   function wash(x,y,rx,ry,col){
     g.save();g.translate(x,y);g.scale(rx,ry);g.fillStyle=stops(g.createRadialGradient(0,0,0,0,0,1),col);
     g.fillRect(-1,-1,2,2);g.restore();
   }
   const ramp=(a,b,colors)=>stops(g.createLinearGradient(0,a,0,b),colors);
   function ridge(layer,fill){
     // Several spatial frequencies keep the far peaks softer than the shore.
     const values=Array.from({length:5},(_,i)=>Array.from({length:(10<<i)+2},()=>rand()-.5));
     g.beginPath();g.moveTo(0,.52*H);
     for(let x=0;x<=W;x++){
       const u=x/W;
       let h=0;
       for(let j=0;j<values.length;j++){
         const f=u*(10<<j),i=Math.floor(f),a=f-i;
         h+=(values[j][i]*(1-a)+values[j][i+1]*a)*.05*Math.pow(.55,j);
       }
       g.lineTo(x,H*(.422+layer*.029-Math.min(.13,Math.abs(u-.44)*(.388-layer*.037))+h+(rand()-.5)*.002));
     }
     g.lineTo(W,.52*H);g.closePath();g.fillStyle=ramp(.255*H,.5*H,[[0,fill],[1,p[7]]]);g.fill();
   }
   function grain(){
     const tile=document.createElement('canvas');tile.width=tile.height=256;
     const d=tile.getContext('2d'),im=d.createImageData(256,256);
     for(let j=0;j<im.data.length;j+=4){
       const v=(rand()+rand()+rand())*85;im.data[j]=im.data[j+1]=im.data[j+2]=v;im.data[j+3]=255;
     }
     d.putImageData(im,0,0);return g.createPattern(tile,'repeat');
   }
   function draw(){
     const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
     const ratio=Math.min(2,Math.max(devicePixelRatio,1.25),2400/w);
     W=canvas.width=still.width=Math.round(w*ratio);H=canvas.height=still.height=Math.round(h*ratio);
     seed=812;phase=V.ui.room.phase();level=prefs.quality;p=palettes[phase];onTime(phase,level);
     const night=phase==='dusk',day=phase==='noon';
     C=W*.57;R=Math.min(H*.389,W*.284);Y=.51*H;
     S=C-R*(day?.29:night?.36:phase==='dawn'?.3:.46);sy=Y-R*(day?.665:night?.57:phase==='dawn'?.41:.375);
     const noise=grain(),f=floorLine*H;
     g.fillStyle='#110c0a';g.fillRect(0,0,W,H);
     wash(C,Y,R*1.7,R*1.72,[[0,p[9]],[.59,p[9]+'54'],[.82,p[7]+'3d'],[1,'#08070800']]);
     g.save();g.beginPath();g.rect(0,0,W,f);g.clip();
     // Recessed arch with a warm grazing highlight.
     const ar=R*1.19;
     circle(C+.045*R,Y-.015*R,ar);
     g.fillStyle=stops(g.createLinearGradient(C-R,0,C+ar,0),[[0,'#1f1413'],[.58,'#281815'],[1,day?'#89796b':'#77422a']]);g.fill();
     g.save();g.clip();wash(C+R*1.05,Y-R*.12,R*.45,R*.88,[[0,p[9]],[.22,p[8]+'bd'],[1,'#20161300']]);
     for(let i=0;i<47;i++){
       const a=2*Math.PI*i/47,x=Math.cos(a),y=Math.sin(a);
       g.beginPath();g.moveTo(C+x*R,Y+y*R);g.lineTo(C+x*ar+R*.045,Y+y*ar-R*.015);
       g.lineWidth=i%3===0?1.6:.7;g.strokeStyle='#100b0a55';g.stroke();
       for(const r of [1.025,1.143]){circle(C+R*x*r+.02*R,Y+R*y*r,.0029*R);g.fillStyle='#08040380';g.fill()}
     }
     g.restore();
     g.globalCompositeOperation='overlay';g.globalAlpha=.23;g.fillStyle=noise;g.fillRect(0,0,W,H);g.restore();
     g.save();circle(C,Y,R);g.clip();
     g.fillStyle=ramp(Y-R,Y,[[0,p[0]],[.43,p[1]],[1,p[2]]]);g.fillRect(0,0,W,Y);
     if(night)for(let i=0;i<290;i++){g.fillStyle='rgba(230,240,255,'+rand()*.86+')';g.fillRect(C-R+rand()*R*2,Y-R+rand()*R*.62,1.35,1.35)}
     wash(S,sy,R*.8,R*.76,[[0,p[3]+(night?'80':'ed')],[.17,p[8]+(night?'33':'ad')],[1,p[8]+'00']]);
     for(let i=0;i<66;i++)wash(C+R*(rand()*2-1),Y-R*(.38+rand()*.57),R*(.04+rand()*.48),R*.009,[[0,'#ffe2ba0a'],[1,'#ffffff00']]);
     const sr=R*(night?.052:.102);
     circle(S,sy,sr);g.fillStyle=ramp(sy-sr,sy+sr,[[0,p[3]],[1,night||day?'#fff9df':'#ff8539']]);g.fill();
     for(let i=0;i<3;i++)ridge(i,p[4+i]);
     wash(S,sy,R*.56,R*.52,[[0,p[3]+'37'],[.46,p[2]+'2a'],[1,p[2]+'00']]);
     g.globalCompositeOperation='soft-light';g.globalAlpha=.19;g.fillStyle=noise;g.fillRect(0,0,W,Y);
     g.globalAlpha=1;g.globalCompositeOperation='source-over';
     g.fillStyle=ramp(H*.49,f,[[0,p[7]],[.42,p[6]],[1,'#211920']]);g.fillRect(0,.49*H,W,.2*H);
     wash(S,.52*H,R*.59,H*.22,[[0,p[9]+'99'],[1,p[8]+'00']]);
     g.save();g.beginPath();g.rect(0,.49*H,W,lakeHeight*H);g.clip();
     wash(S,.5*H,R*.125,H*.3,[[0,p[9]+'ee'],[.32,p[8]+'9a'],[1,p[8]+'00']]);
     for(let i=0;i<3900;i++){
       const y=.49+rand()*lakeHeight;
       g.fillStyle=i%2?'#150e182f':'#fff1d111';g.fillRect(C-R+rand()*R*2,y*H,rand()*R*.09,rand()*2);
     }
     g.restore();
     g.restore();
     circle(C,Y,R);g.lineWidth=R*.004;g.strokeStyle=p[9]+'86';g.stroke();
     g.fillStyle=ramp(f,H,[[0,day?'#493b32':'#39251c'],[.23,night?'#171521':'#211917'],[1,'#0b090a']]);g.fillRect(0,f,W,H-f);
     g.save();g.beginPath();g.rect(0,f,W,H-f);g.clip();
     wash(S,H*.72,R*1.3,.52*H,[[0,p[9]+'80'],[.68,p[7]+'22'],[1,'#08080a00']]);
     wash(S,H*.76,R*.235,.42*H,[[0,p[9]+'ef'],[.38,p[8]+'72'],[1,p[8]+'00']]);
     for(let i=0;i<6100;i++){
       const x=rand()*W,y=f+rand()*(H-f);
       g.fillStyle=rand()>.48?'#ffead709':'#06050311';g.fillRect(x,y,rand()*.031*W,rand()*1.7);
     }
     g.globalCompositeOperation='overlay';g.globalAlpha=.32;g.scale(3.2,.76);g.fillStyle=noise;g.fillRect(0,0,W,H*1.4);g.restore();
     g.fillStyle=stops(g.createLinearGradient(0,0,W*.52,0),[[0,'#080709ac'],[ .43,'#0b0809a3'],[.72,'#130b0b43'],[.86,'#08040900'],[1,'#08040900']]);g.fillRect(0,0,W,H);
     g.fillStyle=ramp(0,H,[[0,'#08060599'],[.21,'#08040700'],[.79,'#08060700'],[1,'#080609af']]);g.fillRect(0,0,W,H);
     c.drawImage(still,0,0);water(0);
   }
   function water(t){
     const y0=Math.floor(H*.49),h=Math.ceil(lakeHeight*H);
     c.drawImage(still,0,y0,W,h,0,y0,W,h);
     c.save();c.beginPath();c.arc(C,Y,R-1,0,Math.PI*2);c.clip();
     for(let j=0;j<1300;j++){
       const d=(j/1300)**1.48,x=j%3?Math.sin(j*311.3):.16*Math.sin(j*25.6),u=S+R*(x*.98+.029*Math.sin(j+t*1.3));
       const k=.5+.5*Math.cos(t*1.7+j*78);
       c.globalAlpha=(.056+.81*Math.exp(-(((u-S)/R)**2)/(.004+d*.025)))*(.21+k*.74);
       c.fillStyle=j%4===0?p[6]:j%3===0?p[3]:p[9];c.fillRect(u,y0+h*d,1+R*(.005+.028*k),.66+1.13*d);
     }c.restore();
   }
   let timer;
   const live=()=>V.ui.foreground.stage&&canvas.isConnected;
   const schedule=()=>{cancelAnimationFrame(resizeFrame);if(live())resizeFrame=requestAnimationFrame(draw)};
   const ro=new ResizeObserver(schedule);ro.observe(canvas);
   const update=()=>{if(live()&&(phase!==V.ui.room.phase()||level!==prefs.quality))draw()};
   const reduce=matchMedia('(prefers-reduced-motion: reduce)');
   function tick(){
     if(!live())return;
     update();
     if(!reduce.matches&&level!=='compat'&&!document.querySelector('dialog[open]'))water(performance.now()/1000);
   }
   function stop(){clearInterval(timer);cancelAnimationFrame(resizeFrame)}
   function resume(){
     stop();
     if(!live())return;
     draw();timer=setInterval(tick,100);
   }
   window.addEventListener('oasis-room',update);window.addEventListener('oasis-stage',resume);resume();
   return ()=>{stop();ro.disconnect();window.removeEventListener('oasis-room',update);window.removeEventListener('oasis-stage',resume)};
 };
})();
