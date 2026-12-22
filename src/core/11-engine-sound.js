// Sound belongs to the installed vehicle, independent of its donor and mesh.
// Keep the short mono loop in project history. Only checked WAV data travels
// in a share package, never the original path or the rest of a recording.
(()=>{
 'use strict';
 const V=globalThis.VW,rate=24000,max=rate*12;
 const fail=()=>{throw Error('声浪录音无效，请重新选择片段。')};
 const checkLength=n=>{if(!Number.isInteger(n)||n<rate||n>max)fail()};
 function encode(samples){
   checkLength(samples.length);
   const bytes=new Uint8Array(samples.length*2),view=new DataView(bytes.buffer);
   for(let i=0;i<samples.length;i++){
     const x=samples[i];
     if(!Number.isFinite(x))fail();
     view.setInt16(i*2,Math.min(32767,Math.max(-32768,Math.round(x*32768))),true);
   }
   return toBase64(bytes);
 }
 function toBase64(bytes){
   let text='';
   for(let i=0;i<bytes.length;i+=16384)text+=String.fromCharCode(...bytes.subarray(i,i+16384));
   return btoa(text);
 }
 function raw(pcm){
   if(typeof pcm!=='string'||pcm.length>max*8/3||pcm.length<rate*8/3||pcm.length%4)fail();
   let bytes;
   try{bytes=atob(pcm)}catch{fail()}
   checkLength(bytes.length/2);
   if(btoa(bytes)!==pcm)fail();
   return bytes;
 }
 function decode(pcm){
   const bytes=raw(pcm),samples=new Float32Array(bytes.length/2);
   for(let i=0;i<samples.length;i++){
     const v=bytes.charCodeAt(i*2)+(bytes.charCodeAt(i*2+1)<<8);
     samples[i]=(v<<16>>16)/32768;
   }
   return samples;
 }
 let lastChecked;
 function validate(s){
   if(s===undefined)return;
   if(s?.kind==='stock'){
     if(Object.keys(s).length!==2||typeof s.id!=='string'||V.vehicles.get(s.id)?.id!==s.id)
       throw Error('声浪来源车型无效，请重新选择。');
     return;
   }
   if(s?.kind!=='custom'||Object.keys(s).length!==4||typeof s.name!=='string'||
      !s.name.trim()||s.name.length>120||/[\x00-\x1f\x7f\\/]/.test(s.name)||
      !Number.isInteger(s.volume)||s.volume<1||s.volume>100||typeof s.pcm!=='string')fail();
   if(lastChecked!==s.pcm){raw(s.pcm);lastChecked=s.pcm}
 }
 function wav(pcm){
   const data=raw(pcm),bytes=new Uint8Array(44+data.length),v=new DataView(bytes.buffer);
   const label=(at,s)=>{for(let i=0;i<s.length;i++)bytes[at+i]=s.charCodeAt(i)};
   label(0,'RIFF');v.setUint32(4,36+data.length,true);label(8,'WAVEfmt ');v.setUint32(16,16,true);
   v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);
   v.setUint16(32,2,true);v.setUint16(34,16,true);label(36,'data');v.setUint32(40,data.length,true);
   label(44,data);
   return bytes;
 }
 function describe(p){
   const s=p.sound;
   return s?.kind==='stock'?V.vehicles.get(s.id).name:s?.kind==='custom'?s.name+' · '+s.volume+'%':'沿用默认声浪';
 }
 function installed(car){
   return car.soundVolume?'自定义声浪叠加 · '+car.soundVolume+'%':
     car.engineSound?V.vehicles.get(car.engineSound)?.name||car.engineSound:'';
 }
 // A garage share is a data-only package. Rehydrate the verified clip as
 // well as the native selection when editing it without a source project.
 async function readShare(entries){
   const m=JSON.parse(fflate.strFromU8(entries['workshop.json']));
   const key='bindings/engine.wav',clip=entries[key];
   let sound;
   if(clip){
     if(m.engineSound||clip.length<44+2*rate||clip.length>44+max*2||await V.io.digest(clip)!==m.hashes?.[key])fail();
     const pcm=toBase64(clip.subarray(44));
     if(wav(pcm).subarray(0,44).some((b,i)=>b!==clip[i]))fail();
     sound={kind:'custom',name:'engine.wav',pcm,volume:m.soundVolume};
   }else if(m.soundVolume)fail();
   else if(m.engineSound)sound={kind:'stock',id:m.engineSound};
   validate(sound);
   return sound;
 }
 async function write(p,entries,manifest){
   const s=p.sound;
   validate(s);
   if(!s)return;
   if(s.kind==='stock'){manifest.engineSound=s.id;return}
   const key='bindings/engine.wav';
   entries[key]=wav(s.pcm);
   manifest.hashes[key]=await V.io.digest(entries[key]);
   manifest.soundVolume=s.volume;
 }
 V.engineSound={rate,encode,decode,validate,describe,installed,write,readShare};
})();
