'use strict';
// Resolve the global seat and entry dictionaries separately from the CAR
// writer. A valid dictionary reference does not certify runtime animations.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {inflateSync}=require('node:zlib'),{createHash}=require('node:crypto');
const {meta}=require('./rig.cjs');
const hex=n=>n.toString(16).padStart(8,'0');
const align=n=>Math.ceil(n/16)*16;
// File offset, decoded length, expected SHA-256, page lengths, number of
// pools, primary pool, row width. No records from packs.rpf are embedded.
const archiveSize=4798213264;
const specs=[
  ['Layouts',145313792,207392,'b35bb55169af5f1714398495168565e5bd69c73b996a92b5f1b7e570d66f32e4',[18620,41669,65536,10777],9,2,160],
  ['SeatAnimations',145453056,123624,'408db69b3318039c30c4a79dd32a8cb4170584a015afe7b5ddfad1be591a3d79',[7293,32187],5,3,192],
  ['SeatInfo',145494016,83432,'a8a6fea13561937f99a9ef7059d85ea107f6589d017eedf6ed56681309e08f1e',[4466,12347],5,4,208],
  ['DoorAnimations',145178624,238880,'3bdff5a30dccb7323503a3468f027fc9313865bc09e9b3399fa08f051e1437be',[7152,6636,7509,37623],7,4,208],
  ['DoorInfo',145240064,105256,'671d42437889c6142d75ca72b8e8be2cb417478aaa253ab926443579102f2154',[8488,38392],4,1,88]
];
function parseTable(body,count,row,stride){
  assert.equal(body.toString('ascii',0,4),'PSIN');
  const pools=[null],tags=[null];let cursor=align(8+16*count);
  for(let j=0;j<count;j++){
    const size=body.readUInt32LE(12+16*j);
    tags.push(hex(body.readUInt32LE(8+16*j)));
    assert(cursor+size<=body.length);
    pools.push(body.subarray(cursor,cursor+size));cursor+=align(size);
  }
  assert.equal(cursor,body.readUInt32BE(4));
  const pool=pools[row],rows=new Map();
  assert.equal(pool.length%stride,0);
  for(let j=0;j<pool.length;j+=stride){
    const id=pool.readUInt32LE(j+8);
    assert(!rows.has(id));rows.set(id,pool.subarray(j,j+stride));
  }
  assert.equal(rows.size,pools[count].readUInt32LE(40));
  const sections={};
  while(cursor<body.length){
    const section=body.toString('ascii',cursor,cursor+4),size=body.readUInt32BE(cursor+4);
    assert(size>=8&&cursor+size<=body.length);
    sections[section]=body.subarray(cursor+8,cursor+size);cursor+=size;
  }
  return {rows,pools,tags,sections};
}
function loadTables(game){
  const catalog=fs.readFileSync(path.join(__dirname,'../desktop/GarageTransport.cs'),'utf8');
  const fd=fs.openSync(path.join(game,'packs.rpf'),'r');
  try{
    assert.equal(fs.fstatSync(fd).size,archiveSize,'需要 1.0.2.1 的本地乘员数据');
    const tables={};
    for(const [,name,start,n,digest,chunks,count,row,width] of catalog.matchAll(/static Table (\w+)\(Stream f\)\{\s*return new Table\(Read\(f,(\d+),(\d+),"([a-f0-9]{64})",([\d,]+)\),(\d+),(\d+),(\d+)\);/g)){
      let pos=Number(start),left=Number(n);
      assert.deepEqual(specs.find(s=>s[0]===name),[name,pos,left,digest,chunks.split(',').map(Number),Number(count),Number(row),Number(width)],
        '浏览器乘员表索引与桌面目录不一致 '+name);
      const body=Buffer.concat(chunks.split(',').map(Number).map(len=>{
        const data=Buffer.alloc(len),size=Math.min(65536,left);
        assert.equal(fs.readSync(fd,data,0,len,pos),len);pos+=align(len);left-=size;
        const block=len===size?data:inflateSync(data,{maxOutputLength:size});
        assert.equal(block.length,size);return block;
      }));
      assert.equal(left,0);assert.equal(createHash('sha256').update(body).digest('hex'),digest);
      tables[name]=parseTable(body,Number(count),Number(row),Number(width));
    }
    assert.equal(Object.keys(tables).length,5,'本机乘员表目录与开发版本不匹配');
    return tables;
  }finally{fs.closeSync(fd)}
}
async function inflatePage(bytes,size){
  if(globalThis.fflate?.unzlibSync){
    return globalThis.fflate.unzlibSync(bytes,{out:new Uint8Array(size+1)});
  }
  assert(typeof DecompressionStream==='function','浏览器缺少本地解压能力');
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const plain=new Uint8Array(size);let length=0;
  try{
    for(;;){
      const {value,done}=await reader.read();if(done)break;
      assert(length+value.byteLength<=size,'乘员记录解压超出索引范围');
      plain.set(value,length);length+=value.byteLength;
    }
  }finally{await reader.cancel().catch(()=>{})}
  return plain.subarray(0,length);
}
async function readTablesFile(file){
  assert(file?.size===archiveSize&&typeof file.slice==='function','请选择本机 1.0.2.1 的 packs.rpf');
  const tables={};
  for(const [name,start,length,digest,chunks,count,row,width] of specs){
    const body=Buffer.alloc(length);
    let from=start,at=0;
    for(const len of chunks){
      const size=Math.min(65536,length-at);
      assert(from+len<=file.size&&size>0,'乘员记录索引越界');
      const bytes=new Uint8Array(await file.slice(from,from+len).arrayBuffer());
      assert.equal(bytes.length,len,'乘员记录读取不完整 '+name);
      let block=bytes;
      if(len!==size){
        try{block=await inflatePage(bytes,size)}
        catch(e){throw Error('乘员记录解压失败 '+name+' · '+e.message)}
      }
      assert.equal(block.length,size,'乘员记录长度异常 '+name);
      body.set(block,at);from+=align(len);at+=size;
    }
    assert.equal(at,length);
    const calc=globalThis.VW.nativeCatalog?.digest||globalThis.VW.io?.digest;
    assert(calc||globalThis.crypto?.subtle,'无法核对本地乘员数据摘要');
    const actual=calc?await calc(body):Buffer.from(await globalThis.crypto.subtle.digest('SHA-256',body)).toString('hex');
    assert.equal(actual,digest,'乘员数据与原始版本不一致 '+name);
    tables[name]=parseTable(body,count,row,width);
  }
  return tables;
}
function list(table,row,field,block,width){
  const n=row.readUInt16LE(field+8),address=row.readBigUInt64LE(field);
  assert.equal(n,row.readUInt16LE(field+10));
  if(!n){assert.equal(address,0n);return []}
  const offset=Number(address>>20n);
  assert.equal(Number(address&0xfffffn),block);
  const bytes=table.pools[block];
  assert(offset+n*width<=bytes.length);
  return Array.from({length:n},(_,j)=>bytes.subarray(offset+j*width,offset+(j+1)*width));
}
function inspectLayout(tables,id){
  if(typeof id==='string'){
    assert(/^(?:0x)?[0-9a-f]{1,8}$/i.test(id));id=Number.parseInt(id,16);
  }
  const {Layouts:l,SeatAnimations:s,SeatInfo:si,DoorAnimations:e,DoorInfo:ei}=tables;
  const layout=l.rows.get(id);assert(layout,'未找到全局乘员布局');
  function binding(row,info,anims){
    const infoKey=row.readUInt32LE(0),animation=row.readUInt32LE(4),data=info.rows.get(infoKey);
    assert(data&&anims.rows.has(animation),'缺少座位、入口或动画数据');
    return {infoKey,animation,boneKey:data.readUInt32LE(16),linkedKey:data.readUInt32LE(24)};
  }
  const seats=list(l,layout,16,7,32).map(row=>binding(row,si,s));
  const entries=list(l,layout,32,1,24).map(row=>({
    ...binding(row,ei,e),seats:list(l,row,8,3,8).map(link=>link.readUInt32LE(4))
  }));
  return {id,seats,entries};
}
function checkLayout(layout,bones){
  const names=new Map();
  for(const b of bones){
    assert(!names.has(meta(b.name)),'重复的乘员关节键');names.set(meta(b.name),b);
  }
  const {id,seats,entries}=layout,issues=[],warnings=[],front=[],rear=[];
  // Global layouts often describe optional external poses such as
  // Trans_Ext_Bonnet. A zero bone key is not a missing driver-side door.
  // Only count real front and rear positions, not hood/trunk/running-board poses.
  const sides=['dside','pside'];
  const actualRear=sides.some(side=>['seat_','door_','handle_'].some(p=>names.has(meta(p+side+'_r'))));
  const nativeRear=sides.some(side=>seats.some(x=>x.boneKey===meta('seat_'+side+'_r')));
  const layoutSeatCount=seats.filter(x=>['seat_dside_f','seat_pside_f','seat_dside_r','seat_pside_r']
    .some(key=>x.boneKey===meta(key))).length;
  function checkPair(end,output){
    const start=issues.length;
    for(const side of sides){
      const stem=side+'_'+end,door='door_'+stem,seat='seat_'+stem,handle='handle_'+stem;
      const s=seats.filter(x=>x.boneKey===meta(seat)),e=entries.filter(x=>x.boneKey===meta(door));
      for(const name of [seat,door,handle])if(!names.has(meta(name)))issues.push('缺少关节 '+name);
      if(s.length!==1||e.length!==1){issues.push('布局中座位或门入口不唯一 '+stem);continue}
      if(!e[0].seats.includes(s[0].infoKey)||s[0].linkedKey!==meta(door))
        issues.push(door+' 与 '+seat+' 未相互关联');
      if(e[0].linkedKey!==meta(handle))issues.push(door+' 未关联 '+handle);
      const h=names.get(meta(handle)),leaf=names.get(meta(door));
      if(h&&bones[h.parent]?.name!==door)issues.push(handle+' 未直接挂接 '+door);
      if(leaf&&bones[leaf.parent]?.name!=='door_droop_'+stem)warnings.push(door+' 缺少同侧门支架');
      output.push({seat,door,handle,seatAnimation:hex(s[0].animation),entryAnimation:hex(e[0].animation)});
    }
    return issues.length===start;
  }
  const frontBindingsOk=checkPair('f',front);
  const rearBindingsOk=nativeRear||actualRear?checkPair('r',rear):null;
  if(actualRear!==nativeRear)issues.push('后排座位与当前动画布局不匹配');
  const coord=(name,i)=>{
    const joint=names.get(meta(name));
    return joint?.world?.[12+i]??joint?.position?.[i];
  };
  const x=coord('seat_dside_f',0);
  const driveSide=!Number.isFinite(x)||Math.abs(x)<.01?'unknown':x<0?'left':'right';
  if(driveSide!=='left')issues.push('未验证此驾驶侧的原生上下车动画 '+driveSide);
  if(driveSide!=='unknown'){
    for(const n of ['steeringwheel',...front.concat(rear).flatMap(x=>[x.seat,x.door,x.handle])]){
      const sign=n.includes('_pside_')?-Math.sign(x):Math.sign(x);
      if(!(coord(n,0)*sign>.01))issues.push('关节不在预期驾驶侧或缺少横向位置 '+n);
    }
    if(actualRear&&nativeRear)for(const side of sides){
      if(!(coord('seat_'+side+'_f',1)>coord('seat_'+side+'_r',1)))issues.push('后排座位前后顺序异常 '+side);
    }
  }
  return {layoutKey:hex(id),layoutPositions:layout.positionCount??seats.length,layoutEntries:layout.entryCount??entries.length,layoutSeatCount,driveSide,
    front,rear,issues,warnings,frontBindingsOk,rearBindingsOk,bindingsOk:issues.length===0,runtimeVerified:false};
}
function auditLayout(game,id,bones){
  return {...checkLayout(inspectLayout(loadTables(game),id),bones),globalTablesChecked:true};
}
async function auditLayoutFile(file,id,bones){
  const layout=inspectLayout(await readTablesFile(file),id);
  return {...checkLayout(layout,bones),globalTablesChecked:true};
}
// Only conventional interior positions are included. Numeric descriptors
// are independently compared against the five locally installed dictionaries
// by rig.test.cjs. This path requires no archive on a browser-only machine.
const shared={
  '8b20ea40':[6,14,[0xa6ac8804,0x54cb3e1e,0x0b8f325d],[0x38e8aa19,0x67896717,0xbe03ee75]],
  'd9d664fe':[2,6,[0x639d9bf4,0xc2d76e96,0xd4673335],[0xc980b528,0x9c2399b4,0x472aae2c]],
  '5633cf1b':[7,11,[0xd095d97e,0x68a96fbe,0x5e1630fd],[0x5144331c,0x5de8a1cb,0x5a030457],
    [0x07c09a56,0x19452631,0xb6ef2740],[0x246e3865,0x6112b147,0x051aa643]],
  '2c5c9847':[9,16,[0xee82b937,0xeea3652c,0xfb3c85dd],[0xf70d95ae,0xeb05134c,0x7b57b614],
    [0xb760f81b,0x183ca1c0,0x779a8c28],[0xcecd1283,0xf017d313,0x39513225]]
};
const anchors=[
  [0xd4d2e46a,0x6801c9cc,0x02114b65],[0xa5e7c55c,0x98303b0f,0x31c12f1e],
  [0x0db45630,0xe179bcee,0x97f4f736],[0x8c981385,0x41628d75,0x9988feb8]
];
function commonLayout(id){
  if(typeof id==='string'){
    assert(/^(?:0x)?[0-9a-f]{8}$/i.test(id));id=Number.parseInt(id,16);
  }
  assert(Number.isInteger(id)&&Object.hasOwn(shared,hex(id)),'未核验的共享乘员布局');
  const [positionCount,entryCount,...pairs]=shared[hex(id)],seats=[],entries=[];
  pairs.forEach(([infoKey,pose,enter],i)=>{
    const [seat,door,handle]=anchors[i];
    seats.push({infoKey,boneKey:seat,linkedKey:door,animation:pose});
    entries.push({boneKey:door,linkedKey:handle,animation:enter,seats:[infoKey]});
  });
  return {id,positionCount,entryCount,seats,entries};
}
function checkCommonLayout(id,bones){
  return {...checkLayout(commonLayout(id),bones),globalTablesChecked:false};
}
module.exports={loadTables,inspectLayout,checkLayout,auditLayout,auditLayoutFile,checkCommonLayout,commonLayout};
