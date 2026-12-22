// The stored clip is the final 24 kHz mono loop. Preview and playback use
// the same seam, so changing volume does not process the recording twice.
(()=>{
 'use strict';
 const V=globalThis.VW,rate=24000;
 async function read(file){
   if(!file.size||file.size>32*1024*1024)throw Error('请选择不超过 32 MB 的录音。');
   let decoded;
   try{
     const ctx=new OfflineAudioContext(1,1,rate);
     decoded=await ctx.decodeAudioData(await file.arrayBuffer());
   }catch{throw Error('无法读取录音。请尝试 WAV 或 MP3 文件。')}
   if(decoded.length<rate||decoded.length>180*rate)throw Error('录音长度应在 1 到 180 秒之间。');
   const samples=new Float32Array(decoded.length);
   for(let c=0;c<decoded.numberOfChannels;c++){
     const row=decoded.getChannelData(c);
     for(let i=0;i<row.length;i++)samples[i]+=row[i]/decoded.numberOfChannels;
   }
   return samples;
 }
 function trim(input,start,length){
   const from=Math.round(start*rate),size=Math.min(input.length-from,Math.round(length*rate));
   if(!Number.isInteger(from)||!Number.isInteger(size)||from<0||size<rate||size>rate*12)
     throw Error('请选择 1 到 12 秒的连续片段。');
   const samples=input.slice(from,from+size);
   let mean=0;
   for(const x of samples)mean+=x;
   mean/=size;
   let peak=0;
   for(let i=0;i<size;i++)peak=Math.max(peak,Math.abs(samples[i]-=mean));
   if(!(peak>.0001))throw Error('这段录音接近静音，请换一个片段。');
   const scale=Math.min(3,.95/peak);
   for(let i=0;i<size;i++)samples[i]*=scale;
   // Use only samples inside the user's selection. At the minimum duration
   // fade both ends independently so the stored clip is still a full second.
   const fade=Math.round(.04*rate);
   if(size<rate+fade){
     const n=Math.round(.01*rate);
     for(let i=0;i<n;i++){samples[i]*=i/n;samples[size-1-i]*=i/n}
     return samples;
   }
   for(let i=0;i<fade;i++){
     const t=i/fade;
     samples[size-fade+i]=samples[size-fade+i]*(1-t)+samples[i]*t;
   }
   return samples.subarray(fade);
 }
 function player(){
   let ctx,source,output;
   function tune(rpm,volume){
     if(!source)return;
     const t=Math.max(0,Math.min(1,(rpm-950)/6550));
     source.playbackRate.setTargetAtTime(.65+1.15*t,ctx.currentTime,.02);
     output.gain.setTargetAtTime((.26+.74*t)*volume/100,ctx.currentTime,.02);
   }
   function stop(){
     if(!source)return;
     source.stop();source.disconnect();output.disconnect();source=null;
   }
   function play(samples,rpm,volume){
     stop();
     ctx??=new AudioContext();
     if(ctx.state==='suspended')ctx.resume();
     const buf=ctx.createBuffer(1,samples.length,rate);
     buf.copyToChannel(samples,0);
     source=ctx.createBufferSource();source.buffer=buf;source.loop=true;
     output=ctx.createGain();output.gain.value=0;
     source.connect(output);output.connect(ctx.destination);
     tune(rpm,volume);source.start();
   }
   return {tune,play,stop,dispose(){stop();ctx?.close();ctx=null}};
 }
 const sourceName=file=>file.name.replace(/[\\/\u0000-\u001f\u007f]/g,'').trim().slice(-120)||'engine.wav';
 V.soundLoop={read,trim,player,rate,sourceName};
})();
