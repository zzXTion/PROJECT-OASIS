// Guide progress is project metadata. Only real edits participate in buildKey.
(() => {
  'use strict';
  const V=globalThis.VW;
  const steps=Object.freeze(['fit','paint','badge','lights','motion','plate','damage','seat','drive','review']);
  const affected={
    fit:['lights','motion','plate','damage','seat'],
    paint:['badge'],
    motion:['plate','damage','seat']
  };
  function check(ok,why='制作进度无效，请检查工程文件。'){if(!ok)throw Error(why)}
  function validate(p){
    if(p.guide===undefined)return;
    const g=p.guide;
    const list=a=>Array.isArray(a)&&a.length<=steps.length&&new Set(a).size===a.length&&
      Array.from(a).every(id=>steps.includes(id));
    check(g&&typeof g==='object'&&!Array.isArray(g)&&steps.includes(g.step)&&
      list(g.done)&&list(g.recheck)&&!g.recheck.some(id=>g.done.includes(id)));
  }
  function normalize(p){
    validate(p);
    const g=p.guide||{step:steps[0],done:[],recheck:[]};
    return {step:g.step,done:steps.filter(id=>g.done.includes(id)),recheck:steps.filter(id=>g.recheck.includes(id))};
  }
  function choose(p,step){
    check(steps.includes(step));
    const g=normalize(p);
    g.step=step;
    return p.guide=g;
  }
  function confirm(p,step){
    const g=choose(p,step);
    g.done=steps.filter(id=>id===step||g.done.includes(id));
    g.recheck=g.recheck.filter(id=>id!==step);
    g.step=steps[steps.indexOf(step)+1]||step;
    return g;
  }
  function invalidate(p,step){
    check(steps.includes(step));
    const g=normalize(p),changed=new Set([step,...(affected[step]||[]),'review']);
    g.recheck=steps.filter(id=>g.recheck.includes(id)||(changed.has(id)&&g.done.includes(id)));
    g.done=g.done.filter(id=>!changed.has(id));
    return p.guide=g;
  }

  // Independent part tools can be used from *any* page. Invalidate the tasks
  // the changed parts belong to, even if the current page is unrelated.
  function changedParts(p,parts,ids){
    const steps=new Set(),affected=new Set(ids);
    for(const x of parts){
      if(!affected.has(x.id))continue;
      const e=p.edits[x.id],role=V.members.role(x,e);
      if(e?.member)steps.add(V.members.stepOf(e.member));
      if(e?.attach||/车门|前盖|后盖|尾翼|后视镜/.test(role)||/door|wing|spoiler|steering|hinge/i.test(x.name))steps.add('motion');
      if(/seat|steering|座椅|方向盘/i.test(x.name))steps.add('seat');
      if(V.model.isPaintable(x,{...e,role}))steps.add('paint');
      const key=({车牌:'plate',车标:'badge',车灯:'lights',玻璃:'damage',后视镜:'damage',车轮:'fit'})[role];
      if(key)steps.add(key);
    }
    if(!steps.size)steps.add('fit');
    for(const step of steps)invalidate(p,step);
  }

  // 'cars' holds small summaries. 'draft' holds the project text and deduplicated
  // binaries. The reverse index counts how many drafts still use each binary.
  const database='vi-vehicle-workshop-draft',store='draft',index='cars';
  const unavailable='此窗口无法使用本地草稿，请将工程另存为文件。';
  const corrupt='草稿缺失或已损坏，请打开之前保存的工程文件。';
  const hashes=new WeakMap(),shapes=new WeakMap();
  const sessions=new WeakMap(),resumed=new WeakMap();
  const copyKey=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
  const validKey=key=>typeof key==='string'&&/^[0-9a-f]{64}$/.test(key);
  function requireKey(key){check(validKey(key),'草稿编号无效，请重新选择。')}
  let queue=Promise.resolve();
  function enqueue(task){
    const result=queue.then(task);
    queue=result.catch(()=>{}); // One failed write must not stall later saves.
    return result;
  }
  function open(){
    return new Promise((resolve,reject)=>{
      let blocked=false;
      const req=globalThis.indexedDB.open(database,2);
      req.onupgradeneeded=()=>{
        if(!req.result.objectStoreNames.contains(store))req.result.createObjectStore(store);
        const cars=req.result.createObjectStore(index,{keyPath:'key'});
        cars.createIndex('updated','time');
        cars.createIndex('uses','hashes',{multiEntry:true});
      };
      req.onblocked=()=>{blocked=true;reject(Error(unavailable))};
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>blocked?req.result.close():resolve(req.result);
    });
  }
  // The manifest, additions and removal of old blobs commit together. Never
  // publish a newer step if its model failed to fit into the browser's quota.
  async function transaction(mode,run){
    let db;
    try{
      db=await open();
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction([store,index],mode);
        let output;
        const fail=e=>{reject(e);try{tx.abort()}catch{}};
        tx.onabort=()=>reject(tx.error||Error(unavailable));
        tx.oncomplete=()=>resolve(output);
        const read=(request,fn)=>{
          request.onsuccess=()=>{try{fn(request.result)}catch(e){fail(e)}};
        };
        try{run(tx.objectStore(store),tx.objectStore(index),read,x=>{output=x})}catch(e){fail(e)}
      });
    }catch(e){
      if(e?.name==='QuotaExceededError')throw Error('本地空间不足，草稿未更新。请另存工程文件。');
      if(e instanceof DOMException||e instanceof TypeError)throw Error(unavailable);
      throw e;
    }finally{db?.close()}
  }
  function checkFiles(sourceSize,files){
    const names=new Set();
    check(Number.isSafeInteger(sourceSize)&&sourceSize>0&&sourceSize<=210*V.io.MiB&&
      Array.isArray(files)&&files.length<=32,corrupt);
    let total=sourceSize;
    for(const {name,size} of files){
      check(typeof name==='string'&&V.io.safeName(name)&&!names.has(name.toLowerCase())&&
        Number.isSafeInteger(size)&&size>=0,corrupt);
      names.add(name.toLowerCase());
      total+=size;
    }
    check(total<=395*V.io.MiB,'工程太大，无法保存本地草稿。');
  }
  function parse(text){
    check(typeof text==='string'&&text.length<=8*V.io.MiB,corrupt);
    const p=JSON.parse(text,(key,value)=>{
      check(!['__proto__','constructor','prototype'].includes(key),corrupt);
      return value;
    });
    V.project.validate(p);
    validate(p);
    return p;
  }
  function summary({key,name,step,time,route,id}){
    check(validKey(key)&&typeof name==='string'&&name.length<=120&&steps.includes(step)&&
      Number.isSafeInteger(time)&&typeof id==='string'&&id.length<=48&&['replace','addon'].includes(route),corrupt);
    return {key,name,step,time,route,id};
  }
  const digestText=parts=>V.io.digest(new TextEncoder().encode(JSON.stringify(parts)));
  async function vehicleKey(p,source){
    if(!shapes.has(source)){
      // setTexture appends image data. Identify the original geometry, not the
      // newly appended pixels, and distinguish different cars named model.glb.
      const {doc,binary}=V.model._io.read(source);
      let end=0;
      for(const a of doc.accessors||[]){
        const view=doc.bufferViews[a.bufferView];
        if(view)end=Math.max(end,(view.byteOffset||0)+view.byteLength);
      }
      const bytes=await V.io.digest(binary.subarray(0,end));
      const pose=doc.nodes.map(n=>[n.name,n.children,n.matrix,n.translation,n.rotation,n.scale]);
      shapes.set(source,await digestText([bytes,pose]));
    }
    return digestText([p.route,p.id,p.donor,p.sourceName.toLowerCase(),shapes.get(source)]);
  }
  // Queue after replacing/removing the summary, in the same transaction. A
  // file can occur under multiple names in a draft or in different vehicles.
  function prune(db,cars,read,previous,keep){
    for(const hash of previous?.hashes||[]){
      check(validKey(hash),corrupt);
      if(!keep.has(hash))read(cars.index('uses').count(hash),count=>{if(!count)db.delete(hash)});
    }
  }
  async function binary(input){
    // The editor swaps in new source buffers on image edits. Never retain a
    // handle to a user-picked file whose contents may change on disk.
    if(!hashes.has(input)){
      const bytes=input instanceof Blob?await input.arrayBuffer():input;
      hashes.set(input,{hash:await V.io.digest(bytes),blob:new Blob([bytes])});
    }
    return hashes.get(input);
  }
  async function save(c){
    // Snapshot before yielding. The user may switch steps or vehicles while a
    // previous transaction is still flushing a large model.
    const text=JSON.stringify(c.store.data),source=c.source,files=[...(c.files||[])],loadedKey=c.draftKey;
    if(loadedKey!=null)requireKey(loadedKey);
    check(source instanceof ArrayBuffer||ArrayBuffer.isView(source),'请先选择要制作的车辆。');
    checkFiles(source.byteLength,files);
    const p=parse(text);
    return enqueue(async()=>{
      const model=await binary(source);
      check(model.hash===p.sourceKey,'模型与当前工程不匹配，未更新草稿。');
      const family=await vehicleKey(p,source);
      // Only the active target is owned by this editor. Switching A -> B -> A
      // cannot overwrite A with B's edits. Resuming a local draft is explicit.
      const active=sessions.get(c);
      const owned=active?active.family===family?active:null:
        loadedKey?{key:loadedKey,time:resumed.get(source)?.time}:null;
      const candidate=owned?.key||family;
      const assets=new Map([[model.hash,model.blob]]);
      const snapshot={text,size:model.blob.size,files:[]};
      for(const f of files){
        const {hash,blob}=await binary(f);
        snapshot.files.push({name:f.name,size:blob.size,hash});
        assets.set(hash,blob);
      }
      const saved=await transaction('readwrite',(db,cars,read,done)=>{
        let time;
        read(cars.index('updated').openCursor(null,'prev'),last=>{
          time=Math.max(Date.now(),(last?.value.time||0)+1);
        });
        function write(key,previous){
          const entry=summary({key,name:p.name,step:normalize(p).step,time,route:p.route,id:p.id});
          for(const [hash,blob] of assets){
            if(!previous?.hashes.includes(hash))
              read(db.getKey(hash),found=>{if(!found)db.add(blob,hash)});
          }
          db.put(snapshot,'project-'+key);
          const row={...entry,family,hashes:[...assets.keys()]};
          if(previous)cars.put(row);else cars.add(row);
          prune(db,cars,read,previous,assets);
          done(entry);
        }
        read(cars.get(candidate),previous=>{
          if(!previous)return write(candidate);
          if((previous.family||previous.key)!==family)return write(copyKey());
          if(owned&&(owned.time===undefined||owned.time===previous.time))return write(candidate,previous);
          read(db.get('project-'+candidate),old=>{
            const same=old?.text===snapshot.text&&old.size===snapshot.size&&
              JSON.stringify(old.files)===JSON.stringify(snapshot.files);
            if(same)write(candidate,previous);
            else write(copyKey());
          });
        });
      });
      sessions.set(c,{family,key:saved.key,time:saved.time});
      return saved;
    });
  }
  const list=()=>enqueue(()=>transaction('readonly',(_,cars,read,done)=>{
    read(cars.index('updated').getAll(),rows=>done(rows.reverse().map(summary)));
  }));
  const latest=()=>enqueue(()=>transaction('readonly',(_,cars,read,done)=>{
    read(cars.index('updated').openCursor(null,'prev'),last=>done(last?summary(last.value):null));
  }));
  async function remove(key){
    requireKey(key);
    return enqueue(()=>transaction('readwrite',(db,cars,read,done)=>{
      read(cars.get(key),previous=>{
        if(!previous)return done(false);
        cars.delete(key);
        db.delete('project-'+key);
        prune(db,cars,read,previous,new Set());
        done(true);
      });
    }));
  }
  function restore(key){
    return transaction('readonly',(db,cars,read,done)=>{
      function retrieve(entry){
        check(entry,'找不到这份草稿，请重新选择。');
        requireKey(entry.key);
        read(db.get('project-'+entry.key),row=>{
          check(row,corrupt);
          const p=parse(row.text);
          checkFiles(row.size,row.files);
          const assets=new Map();
          for(const {hash,size} of [{hash:p.sourceKey,size:row.size},...row.files]){
            check(validKey(hash)&&entry.hashes.includes(hash),corrupt);
            read(db.get(hash),blob=>{
              check(blob instanceof Blob&&blob.size===size,corrupt);
              assets.set(hash,blob);
            });
          }
          done({p,assets,list:row.files,storedKey:entry.key,family:entry.family||entry.key,time:entry.time});
        });
      }
      if(key===undefined)read(cars.index('updated').openCursor(null,'prev'),last=>retrieve(last?.value));
      else read(cars.get(key),retrieve);
    });
  }
  async function load(key){
    if(key!==undefined)requireKey(key);
    const {p,assets,list,storedKey,family,time}=await enqueue(()=>restore(key));
    const files=[];
    for(const {hash,name} of list){
      const blob=assets.get(hash);
      check(await V.io.digest(await blob.arrayBuffer())===hash,corrupt);
      const file=new File([blob],name);
      hashes.set(file,{hash,blob});
      files.push(file);
    }
    const blob=assets.get(p.sourceKey),source=await blob.arrayBuffer();
    check(await V.io.digest(source)===p.sourceKey,corrupt);
    check(await vehicleKey(p,source)===family,corrupt);
    const model=V.members.expand(p,V.api.get('importer','glb').read(source));
    const ids=new Set(model.parts.map(part=>part.id));
    check(Object.keys(p.edits).every(id=>ids.has(id)),corrupt);
    hashes.set(source,{hash:p.sourceKey,blob});
    resumed.set(source,{time});
    return {p,source,model,files,draftKey:storedKey};
  }
  V.guideData={steps,normalize,choose,confirm,invalidate,changedParts,validate,drafts:{save,latest,list,load,remove}};
})();
