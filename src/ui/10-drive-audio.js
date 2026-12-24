// Play only the chosen local recordings. Native audio is never persisted in a project.
(()=>{
  'use strict';
  const V=globalThis.VW,rate=24000;
  async function decode(track){
    const ctx=new OfflineAudioContext(1,1,rate);
    const bytes=V.desktop.from64(track.wav);
    const buffer=await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
    if(!buffer.length||buffer.duration>35||buffer.duration<.12)throw Error(V.i18n.locale==='en'?'Invalid preview recording.':'试听录音长度异常。');
    return buffer.getChannelData(0).slice();
  }
  // Cross-fade the ends of a local window before changing its playback rate.
  function windowed(samples,mid){
    const n=Math.min(samples.length,Math.round(rate*.52));
    const start=Math.max(0,Math.min(samples.length-n,Math.round(mid*samples.length-n/2)));
    const part=samples.slice(start,start+n),size=Math.min(Math.floor(n/5),Math.round(.065*rate));
    for(let i=0;i<size;i++){
      const t=i/size;
      part[n-size+i]=part[n-size+i]*(1-t)+part[i]*t;
    }
    return part.slice(size);
  }
  V.ui.driveAudio=()=>{
    const personal=V.soundLoop.player();
    let ctx,layers=[],recording;
    function unlock(){
      ctx??=new AudioContext();
      if(ctx.state==='suspended')ctx.resume().catch(()=>{});
    }
    async function prepare(data){
      const run=await decode(data.clips.find(item=>item.role==='run'));
      const idle=data.clips.find(item=>item.role==='idle');
      const steps=Math.min(14,Math.max(4,Math.floor(run.length/(rate*.6))));
      const samples=Array.from({length:steps},(_,i)=>windowed(run,.06+.86*i/(steps-1)));
      if(idle)samples.unshift(windowed(await decode(idle),.5));
      const peak=samples.reduce((p,row)=>row.reduce((v,x)=>Math.max(v,Math.abs(x)),p),0);
      if(!(peak>.0001))throw Error(V.i18n.locale==='en'?'No audible engine sample.':'未检测到可听的引擎录音。');
      return {layers:samples,gain:Math.min(3,.88/peak)};
    }
    function stop(){
      personal.stop();
      for(const {source,volume} of layers){source.stop();source.disconnect();volume.disconnect()}
      layers=[];recording=null;
    }
    function tune(rpm,amount){
      if(!recording)return;
      if(!layers.length){personal.tune(rpm,amount);return}
      const point=Math.max(0,Math.min(1,(rpm-950)/6550))*(layers.length-1);
      layers.forEach(({source,volume},i)=>{
        const gap=point-i,energy=Math.max(0,1-Math.abs(gap));
        volume.gain.setTargetAtTime(Math.sqrt(energy)*recording.gain*amount*.01,ctx.currentTime,.035);
        source.playbackRate.setTargetAtTime(1+Math.max(-.12,Math.min(.12,gap*.12)),ctx.currentTime,.028);
      });
    }
    function play(samples,rpm,amount){
      stop();recording=samples;
      if(!samples.layers){personal.play(samples,rpm,amount);return}
      unlock();
      for(const row of samples.layers){
        const buffer=ctx.createBuffer(1,row.length,rate);buffer.copyToChannel(row,0);
        const source=ctx.createBufferSource(),volume=ctx.createGain();
        source.loop=true;source.buffer=buffer;volume.gain.value=0;
        source.connect(volume);volume.connect(ctx.destination);
        layers.push({source,volume});source.start();
      }
      tune(rpm,amount);
    }
    return {play,stop,tune,prepare,unlock,dispose(){stop();personal.dispose();ctx?.close();ctx=null}};
  };
})();
