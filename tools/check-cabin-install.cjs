'use strict';
// Read a locally configured workshop mirror only. Presence, metadata,
// texture reads and draw expansion are separate from on-screen shading.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const V=require('../native3/workshop.cjs'),C=V.compiler;
const {parse,hash}=require('../native3/definitions-probe.cjs');
const {garagePaint}=require('../native3/definitions.cjs');
const read=fs.readFileSync,hex=n=>n.toString(16).padStart(8,'0');
function check(runner,id,{probe=false}={}){
  assert(/^[a-z0-9_]+$/.test(id),'Expected workshop vehicle ID');
  const dir=path.join(runner,'WorkshopVehicles/independent-v1'),raw=read(path.join(dir,'group.json'));
  assert.equal(hash(raw),read(path.join(dir,'receipt'),'utf8').trim(),'Unverified workshop group');
  const group=JSON.parse(raw);
  assert(group.Cars.some(c=>!c.Disabled&&c.Id===id),'No active vehicle with this ID');
  const paths=new Map(group.Files.map(f=>[path.resolve(runner,f.Path),f.After]));
  const addon=path.join(runner,'mods/stream/vi-workshop-independent/addon'),art=path.join(runner,'mods/textures/VI-Workshop');
  const logFile=path.join(runner,'vise.log'),log=fs.existsSync(logFile)?read(logFile,'utf8').toLowerCase().split(/\r?\n/):[];
  let latest=0,verified=0;
  function load(dir,file){
    const name=path.resolve(dir,file),expected=paths.get(name);
    assert(expected,'Not in manifest '+file);
    const data=read(name);
    assert.equal(hash(data),expected.toLowerCase(),'Installed bytes differ for '+file);
    latest=Math.max(latest,fs.statSync(name).mtimeMs);
    verified++;
    return data;
  }
  const candidates=fs.readdirSync(addon).filter(n=>/^vs[a-z0-9]+\.zmt$/.test(n)&&paths.has(path.resolve(addon,n)));
  const evidence=readback(id,{probe,addon,art,candidates,load,log});
  const logCurrent=log.length>0&&fs.statSync(logFile).mtimeMs>=latest;
  const loadEvidence=logCurrent&&evidence.paletteRegistered&&evidence.models.every(m=>m.expanded)&&
    evidence.textures.every(t=>t.readBytes===t.totalBytes);
  return {...evidence,verified,logCurrent,loadEvidence};
}
// Exercise the same byte-level material audit on in-memory compiler output.
// An offline build cannot provide evidence of installation or in-game use.
function offline({summary,files}){
  const id=summary.id,keys=summary.appearance.keys;
  const candidates=[id+'_vehicleinfostr.zmt'];
  function load(dir,file){
    const t=keys.indexOf(file.replace(/\.dgtex$/,''));
    if(t>=0)file=id+(t?'.normal':'.color')+'.dgtex';
    if(file===candidates[0])dir='definitions';
    const data=files[dir+'/'+file];
    assert(data,'Missing output '+dir+'/'+file);
    return Buffer.from(data.buffer,data.byteOffset,data.byteLength);
  }
  return {...readback(id,{probe:true,addon:'models',art:'badges',candidates,load,log:[]}),
    logCurrent:false,loadEvidence:false};
}
function readback(id,{probe,addon,art,candidates,load,log}){
  const rows=[];
  for(const file of candidates){
    const bytes=load(addon,file),d=parse(bytes.subarray(16));
    if(d.block('f14244fd')?.raw.readBigUInt64LE(8)===BigInt('0x'+V.vise.hashId(id)))rows.push({file,bytes,d});
  }
  assert.equal(rows.length,1,'Missing or ambiguous palette');
  const {file,bytes,d}=rows[0];
  garagePaint(bytes,id);
  const paints=d.block('3d9aef8b').raw,finishes=d.block('f5908771').raw,flags=d.block('b5feb11f').raw;
  const slots=new Set(),models=[];
  let keys,colour;
  for(const suffix of ['_hi','_mid','']){
    const model=id+suffix,bytes=load(addon,model+'.zft');
    const buf=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length);
    const actual=C.badgeMaterials.keys(buf).filter(k=>k.startsWith('ffff'));
    if(!keys)keys=actual;
    assert.deepEqual(actual,keys,'Atlas key mismatch across model tiers');
    assert.equal(keys.length,2,'Expected a source atlas pair');
    const layout=V.native.fragment.layout(buf),surfaces=C.badgeMaterials.surfaces(buf,layout,keys);
    for(const [i,finish] of surfaces)if(finish)
      slots.add(layout.gpu.getUint8(layout.draws[i].vb.fields[1].offset+3));
    const evidence={};
    if(probe){
      if(suffix==='_hi')colour=C.badgeTextures.decode(load(art,keys[0]+'.dgtex'));
      Object.assign(evidence,require('./cabin-lab-readback.cjs').inspectModel(layout,surfaces,keys,suffix==='_hi'?colour.rgba:null));
    }
    models.push({model,...evidence,expanded:log.some(l=>l.includes('stage=expanded model='+model+' ')&&
      l.includes('expanded=1')&&l.includes('mismatches=0'))});
  }
  const palette=[...slots].sort((a,b)=>a-b).map(slot=>({slot,paint:hex(paints.readUInt32LE(12*slot)),
    surface:hex(finishes.readUInt32LE(36*slot)),layers:[16,20].map(k=>hex(finishes.readUInt32LE(36*slot+k))),
    interior:flags[6*slot+4],...(probe?{digest:hash(Buffer.concat([
      paints.subarray(12*slot,12*slot+12),finishes.subarray(36*slot,36*slot+36),flags.subarray(6*slot,6*slot+6)
    ]))}:{})}));
  const directory=C.badgeTextures.readCatalog(load(art,id+'.vibadge'),id);
  assert(directory.length&&directory.every(r=>keys.every(k=>r.keys.includes(k))),'Atlas catalogue mismatch');
  const textures=keys.map((key,i)=>{
    const map=i===0&&colour?colour:C.badgeTextures.decode(load(art,key+'.dgtex'));
    assert.equal(map.key.toString(16),key);assert.equal(map.kind,i?'normal':'color');
    const segments=[];
    for(const line of log){
      const [a,b]=line.split('read '+key+': bytes ');
      if(!b)continue;
      const pair=b.match(/^(\d+)-(\d+) of its data/);
      if(pair)segments.push([+pair[1],+pair[2]]);
    }
    let end=0;
    for(const [a,b] of segments.sort((a,b)=>a[0]-b[0]))
      if(a<=end&&b>a&&b<=map.rgba.length)end=Math.max(end,b);
    const digest={};
    if(probe){
      digest.digest=hash(map.rgba);
      if(!i){
        const rgb=Buffer.alloc(map.rgba.length/4*3);
        for(let j=0,k=0;j<map.rgba.length;j+=4){
          rgb[k++]=map.rgba[j];rgb[k++]=map.rgba[j+1];rgb[k++]=map.rgba[j+2];
        }
        digest.rgbDigest=hash(rgb);
      }
    }
    return {kind:map.kind,key,readBytes:end,totalBytes:map.rgba.length,...digest};
  });
  const paletteRegistered=log.some(l=>l.includes('stream:registered_addon')&&l.includes(file+' '));
  return {id,file,palette,models,textures,paletteRegistered,shadingVerified:false};
}
if(require.main===module){
  const config=path.join(os.homedir(),'AppData/Local/VI-Vehicle-Workshop/workshop-profile-v1.json');
  const {runner}=JSON.parse(read(config));
  console.log(JSON.stringify(check(runner,process.argv[2]||'',{probe:process.argv.includes('--probe')}),null,2));
}
module.exports={check,offline};
