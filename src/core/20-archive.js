// Project format: ZIP with a bounded, explicit set of data files. No executable resources.
(() => {
  'use strict';
  const V=globalThis.VW, MiB=1024*1024;
  function archive(entries){return fflate.zipSync(entries,{level:0})}
  const json=x=>fflate.strToU8(JSON.stringify(x,null,2));
  const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const safeName=n=>!/^vehiclehandling\.zmt$/i.test(n)&&(/^[a-z0-9_.-]{1,95}\.(zft|zmt|tsv|json)$/i.test(n)||/^[a-z0-9_]{1,48}\.(?:vibadge|(?:normal|color)\.dgtex)$/.test(n))&&!n.includes('..')&&!/^(con|prn|aux|nul|com\d|lpt\d)\./i.test(n);
  async function pack(ctx) {
    const p=V.project.validate(ctx.store.data), entries={}, hashes={};
    if(ctx.source)entries['source.glb']=new Uint8Array(ctx.source);
    for(const f of ctx.files) {
      if(!safeName(f.name))throw Error('无法在工程内保存 '+f.name);
      const path='assets/'+f.name;
      if(entries[path])throw Error('工程文件重名 '+f.name);
      entries[path]=new Uint8Array(await f.arrayBuffer());
    }
    for(const [k,b] of Object.entries(entries))hashes[k]=await digest(b);
    entries['project.json']=fflate.strToU8(JSON.stringify({format:'VI-Workshop',project:p,hashes},null,p.cuts?.length?0:2));
    if(entries['project.json'].length>8*MiB)throw Error('工程资料超过 8 MB，请减少精细切割次数。');
    return archive(entries);
  }
  async function unpack(buffer) {
    if(buffer.byteLength>420*MiB)throw Error('工程超过 420 MiB 上限。');
    let total=0;
    const seen=new Set();
    const bytes=fflate.unzipSync(new Uint8Array(buffer),{filter:f=>{
      const path=f.name;
      if(seen.has(path.toLowerCase())||seen.size>=40||!(path==='source.glb'||path==='project.json'||path.startsWith('assets/')&&safeName(path.slice(7))))
        throw Error('工程中有未支持或重复的文件 '+path);
      seen.add(path.toLowerCase());
      total+=f.originalSize;
      if(f.compression!==0||f.size!==f.originalSize||total>410*MiB||path==='project.json'&&f.size>8*MiB)throw Error('工程大小或存储格式错误');
      return true;
    }});
    if(!bytes['project.json'])throw Error('工程缺少 project.json。');
    const {format,project:p,hashes}=JSON.parse(fflate.strFromU8(bytes['project.json']),(k,v)=>{
      if(['__proto__','constructor','prototype'].includes(k)) throw Error('工程含无效字段');
      return v;
    });
    if(format!=='VI-Workshop'||!hashes)throw Error('无法识别此工程');
    V.project.validate(p);
    delete bytes['project.json'];
    const files=[];
    if(Object.keys(bytes).length!==Object.keys(hashes).length)throw Error('工程文件缺失');
    for(const [k,b] of Object.entries(bytes)){
      if(await digest(b)!==hashes[k])throw Error('文件校验失败 '+k);
      if(k!=='source.glb')files.push(new File([b],k.slice(7)));
    }
    const source=bytes['source.glb']?.slice().buffer;
    // A compiled add-on edited in another project may have matching file
    // hashes but reference a different donor. Only check current builds,
    // keeping unfinished drafts and historical Phoenix projects editable.
    if(p.route==='addon'&&p.built?.compiler==='stock-addon-v1'&&p.built.key===V.buildKey(p)){
      if(!V.vise.supportsAddon(p.donor)||p.donor==='phoenix')throw Error('新增车工程缺少匹配的参考车。');
      const report=await V.vise.inspect({route:p.route,id:p.id,donor:p.donor,files});
      if(!report.ok)throw Error('新增车工程校验失败。'+report.checks.filter(x=>x.level==='error').map(x=>x.detail).join(' / '));
    }
    if((hashes['source.glb']||'')!==p.sourceKey||(!source&&(Object.keys(p.edits).length||p.splits?.length||p.cuts?.length||p.sets?.length)))throw Error('源模型与工程不匹配');
    const model=source?V.members.expand(p,V.api.get('importer','glb').read(source)):null;
    if(model){
      const ids=new Set(model.parts.map(part=>part.id));
      for(const id of Object.keys(p.edits))if(!ids.has(id))throw Error('模型分件不匹配 '+id);
    }
    return {p,source,model,files};
  }
  V.io={archive,json,digest,safeName,pack,unpack,MiB};
})();
