// Native RPF9 directory for three loose ZFT entries. The models stay loose:
// only the directory (including section 4) is supplied to texture lookups.
// Raw page descriptors refer to the three original RSC8 data segments as
// they would appear in a private container with 4096-byte entry alignment.
(() => {
  'use strict';
  const V=globalThis.VW ||= {}, C=V.compiler ||= {};
  const TABLE=80, LIMIT=4096, SIZES=[8,8,20,8];
  const TAGS=[0x73bcb72dce74f11fn,0x97c27d974803ffecn,0xba180afb232d1b4bn,0xe0c12d7a5d4884c5n];
  const align=(n,k)=>Math.ceil(n/k)*k;
  const key=x=>x.toString(16).padStart(16,'0');
  const id64=hex=>BigInt('0x'+hex);
  const stem=id=>'vehicles_'+id+'_private';
  const validName=x=>typeof x==='string'&&/^[a-f0-9]{16}$/.test(x);
  const need=(ok,why)=>{if(!ok)throw Error('车标依赖目录 · '+why+'。')};
  const columns=[0,24,48,108];
  const sizesValid=(cpu,gpu)=>cpu>6&&gpu>2&&(cpu&65535)===6&&(gpu&65535)===2&&cpu+gpu+8<=128*1024*1024;
  function bytes(input){
    if(input instanceof ArrayBuffer)return new Uint8Array(input);
    need(input instanceof Uint8Array,'需要目录字节');
    return input;
  }
  function layout(n){
    need(n>0&&n<=256,'三档合并后需要 1 到 256 个贴图编号');
    const span=align(10+n*8,16),desc=TABLE+span,index=desc+96,values=index+24;
    return {span,desc,index,values,lists:values+132};
  }
  function readCatalog(input,id){
    const raw=bytes(input),d=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
    const u=i=>d.getUint32(i,true),w=i=>d.getUint16(i,true),long=i=>d.getBigUint64(i,true);
    const empty=(start,end)=>!raw.subarray(start,end).some(Boolean);
    need(raw.length>=384&&raw.length<=LIMIT&&!(raw.length%16)&&u(0)===0x52504639&&u(4)===raw.length&&u(8)===raw.length,'目录标记或长度错误');
    const n=u(TABLE),{span,desc,index,values,lists}=layout(n);
    need(lists<=raw.length&&empty(12,16)&&w(24)===0x7a00&&w(26)===2&&u(28)===span&&u(32)===4&&
      u(36)===3&&u(40)===0xd5c19f6b&&w(44)===0x0f02&&w(46)===0&&u(48)===span&&empty(52,64),'目录布局不匹配');
    need(u(64)===4&&!u(68)&&u(72)===9&&u(76)===8+8*n&&u(84)===1&&w(88+8*n)===0x0301&&empty(90+8*n,desc),'本地字典位置错误');
    const dictionary=Array.from({length:n},(_,i)=>key(long(88+8*i)));
    need(dictionary.every((k,i)=>!i||k>dictionary[i-1]),'贴图编号重复或未排序');
    for(const [i,tag] of TAGS.entries()){
      const pos=desc+24*i;
      need(long(pos)===tag&&u(pos+8)===3&&u(pos+12)===columns[i]&&u(pos+16)===SIZES[i]&&!u(pos+20),'资源列结构不匹配');
    }
    const rows=[],seen=new Set();
    let end=lists,nextModel=LIMIT;
    for(let i=0;i<3;i++){
      for(let j=0;j<4;j++)need(w(index+8*i+2*j)===i,'资源行索引错误');
      const model=key(long(values+8*i)),cell=values+24+8*i,count=w(cell+4);
      need((!i||model>rows[i-1].model)&&count>0&&count<=n&&w(cell+6)===0x2000&&cell+u(cell)===end&&end+count<=raw.length,'车型编号或依赖列表无效');
      const keys=[];
      for(let j=0;j<count;j++){
        const ord=raw[end+j];
        need(ord<n&&(!j||ord>raw[end+j-1]),'贴图序号越界、重复或未排序');
        keys.push(dictionary[ord]);seen.add(ord);
      }
      end+=count;
      rows.push({model,keys,cell});
      const locator=values+48+i*20,cpu=u(locator),gpu=u(locator+4),size=u(locator+8)*16;
      const pages=values+108+8*i,at=align(end,8);
      need(sizesValid(cpu,gpu)&&u(locator+12)*16===nextModel&&u(locator+16)===3,'模型资源定位无效');
      need(pages+u(pages)===at&&u(pages+4)===0x02080002&&at+16<=raw.length&&empty(end,at),'资源分页无效');
      let checked=16;
      for(const [j,segment] of [cpu,gpu].entries()){
        const word=long(at+j*8),length=Number(word&0xfffffffn)*16;
        const stored=Number((word>>28n)&0x3fffffffn),pad=Number((word>>58n)&15n),codec=Number(word>>62n);
        need(length===(segment&~15)&&stored>pad&&!(stored%16)&&
          ((codec===0&&!pad&&stored===length)||(codec===3&&stored<=length+65536)),'资源页尺寸或编码错误');
        checked+=stored;
      }
      need(checked===size,'资源总长不符');
      nextModel=align(nextModel+size,LIMIT);
      end=at+16;
    }
    need(seen.size===n&&align(end,16)===raw.length&&empty(end,raw.length),'存在无引用的贴图编号或额外数据');
    if(id!==undefined){
      need(V.vise.validId(id)&&key(long(16))===V.vise.hashId(stem(id)),'目录属于其他车型');
      const expected=['','_mid','_hi'].map(s=>V.vise.hashId(id+s)).sort();
      need(rows.every((r,i)=>r.model===expected[i]),'目录与模型名称不符');
    }
    return rows;
  }
  async function catalog(id,files){
    need(V.vise.validId(id)&&Array.isArray(files),'需要有效车型和三档模型');
    const entries=[];
    for(const name of V.vise.required('replace',id)){
      const matches=files.filter(file=>file.name===name);
      need(matches.length===1&&matches[0].size>16&&matches[0].size<=128*1024*1024,'缺少、重复或过大的车型文件 '+name);
      const buffer=await matches[0].arrayBuffer(),d=new DataView(buffer);
      const cpu=d.getUint32(8,true),gpu=d.getUint32(12,true);
      need(d.getUint32(0,true)===0x38435352&&d.getUint32(4,true)===0x1f62&&sizesValid(cpu,gpu)&&
        cpu+gpu+8===buffer.byteLength,'模型资源头无效 '+name);
      const keys=C.badgeMaterials.keys(buffer);
      need(Array.isArray(keys)&&keys.length&&keys.length<=256&&keys.every((k,i)=>validName(k)&&(!i||k>keys[i-1])),'无法读取有序材质依赖 '+name);
      entries.push({model:V.vise.hashId(name.slice(0,-4)),keys,cpu,gpu});
    }
    entries.sort((a,b)=>a.model<b.model?-1:1);
    const dict=[...new Set(entries.flatMap(e=>e.keys))].sort();
    const n=dict.length,{span,desc,index,values,lists}=layout(n);
    const raw=new Uint8Array(LIMIT),d=new DataView(raw.buffer);
    const u=(i,x)=>d.setUint32(i,x,true),w=(i,x)=>d.setUint16(i,x,true),long=(i,x)=>d.setBigUint64(i,x,true);
    u(0,0x52504639);long(16,id64(V.vise.hashId(stem(id))));
    w(24,0x7a00);w(26,2);u(28,span);u(32,4);u(36,3);u(40,0xd5c19f6b);w(44,0x0f02);u(48,span);
    u(64,4);u(72,9);u(76,8+n*8);u(80,n);u(84,1);
    dict.forEach((k,i)=>long(88+8*i,id64(k)));w(88+8*n,0x0301);
    TAGS.forEach((tag,i)=>{
      const at=desc+24*i;
      long(at,tag);u(at+8,3);u(at+12,columns[i]);w(at+16,SIZES[i]);
    });
    let end=lists,nextModel=LIMIT;
    for(const [i,{model,keys,cpu,gpu}] of entries.entries()){
      for(let j=0;j<4;j++)w(index+8*i+2*j,i);
      const cell=values+24+8*i,locator=values+48+20*i,pages=values+108+8*i;
      long(values+8*i,id64(model));
      u(cell,end-cell);w(cell+4,keys.length);w(cell+6,0x2000);
      for(const k of keys)raw[end++]=dict.indexOf(k);
      end=align(end,8);
      const size=cpu+gpu+8;
      u(locator,cpu);u(locator+4,gpu);u(locator+8,size/16);u(locator+12,nextModel/16);u(locator+16,3);
      u(pages,end-pages);w(pages+4,2);w(pages+6,0x0208);
      for(const field of [cpu,gpu]){
        const bytes=BigInt(field&~15);
        long(end,(bytes>>4n)|(bytes<<28n));end+=8;
      }
      nextModel=align(nextModel+size,LIMIT);
    }
    end=align(end,16);u(4,end);u(8,end);
    const result=raw.slice(0,end),rows=readCatalog(result,id);
    need(rows.every((r,i)=>r.model===entries[i].model&&r.keys.join(',')===entries[i].keys.join(',')),'贴图依赖回读与模型不符');
    return result;
  }
  Object.assign(C.badgeTextures ||= {},{catalog,readCatalog});
})();
