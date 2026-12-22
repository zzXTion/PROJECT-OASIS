// 1.0.2.1 PSIN visual records. All addresses are relative to a typed array.
// Original records stay present when a private point array is appended.
(() => {
 'use strict';
 const V=globalThis.VW;
 const need=(ok,msg)=>{if(!ok)throw Error('灯点表 · '+msg)};
 const lookup=id=>{
   const index=V.compiler?.lampIndex;
   return index&&Object.hasOwn(index.cars,id)?index.cars[id]:null;
 };
 const filename=id=>lookup(id)?'vehicles_'+lookup(id)[0]+'.zmt':null;
 // Additional exterior controls observed in stock skeletons. Interior, door,
 // boot and unknown controls retain their original records and samples.
 const exterior='auxlight_fs auxlight_fs1 auxlight_fs2 auxlight_ls brakelight_m1 brakelight_m2 brakelight_m3 brakelight_m4 brakelight_m5 brakelight_m6 drlight_lr drlight_mf drlight_mf1 drlight_mf2 drlight_mf3 drlight_mr drlight_mr1 drlight_rr foglight_lf foglight_lr foglight_m foglight_m1 foglight_mr foglight_rf foglight_rr headlight_m headlight_m1 indicator_lf1 indicator_lf2 indicator_lr1 indicator_rf1 indicator_rf2 indicator_rr1 indicator_side_lf indicator_side_rf marker_bs marker_bs1 marker_bs2 marker_bs3 marker_bs4 marker_fs marker_fs1 marker_fs2 marker_fs3 marker_fs4 marker_ls marker_ls1 marker_ls2 marker_ls3 marker_roof marker_roof1 marker_roof2 marker_roof3 marker_roof4 marker_rs marker_rs1 marker_rs2 marker_rs3 platelight_ls platelight_rs reversinglight_m reversinglight_m1 taillight_m taillight_m1 taillight_m2 taillight_m3'.split(' ');
 function stamp(bytes,seal=false){
   let h=seal?0x3fac7125:0;
   for(let i=0;i<bytes.length;i++){
     const v=seal&&i>=bytes.length-12&&i<bytes.length-4?0:bytes[i];
     h=Math.imul(h+(seal?v<<24>>24:v),1025);
     h^=h>>>6;
   }
   h=Math.imul(h,9);
   return Math.imul(h^(h>>>11),32769)>>>0;
 }
 function decode(buffer,id){
   const row=lookup(id);
   need(row,'该参考车没有可校验的外部灯组。');
   const [key,visual,,stamps]=row;
   const {names,catalogs}=V.compiler.lampIndex,stock=catalogs[key][1],size=buffer?.byteLength;
   need(buffer instanceof ArrayBuffer&&size>=stock&&size<=stock+16*16384+16*272,'目录大小与参考车不符。');
   const d=new DataView(buffer),raw=new Uint8Array(buffer);
   const u32=p=>d.getUint32(p,true),u16=p=>d.getUint16(p,true),f32=p=>d.getFloat32(p,true);
   const end=d.getUint32(4);
   need(u32(0)===0x4e495350&&end<=size-24&&u32(end)===0x4843534c&&
     u32(size-20)===0x534b4843&&d.getUint32(size-12)===size&&d.getUint32(size-8)===stamp(raw,true),
     '目录结构或校验值不符。');
   const blocks=[null];
   let pos=8;
   while(pos+16<=end&&d.getBigUint64(pos+8,true)===0xaaaaaaaaaaaaaaaan){
     need(blocks.length<=16&&u32(pos+4)>0,'目录数据段无效。');
     blocks.push({type:u32(pos),size:u32(pos+4)});pos+=16;
   }
   pos=(pos+15)&~15;
   for(const block of blocks.slice(1)){
     block.start=pos;
     need(pos+block.size<=end,'目录长度不符。');
     pos+=(block.size+15)&~15;
   }
   const visualBlock=blocks.find(b=>b?.type===0x35113883);
   need(pos===end&&visualBlock&&visual>=visualBlock.start&&visual+176<=visualBlock.start+visualBlock.size&&
     (visual-visualBlock.start)%176===0&&d.getBigUint64(visual+8,true)===BigInt('0x'+V.vise.hashId(id)),
     '目录内的车型记录与目标不符。');
   const ptr=(p,type,n)=>{
     const ref=d.getBigUint64(p,true),block=blocks[Number(ref&0xfffffn)],offset=Number(ref>>20n);
     need(block?.type===type&&offset%16===0&&offset+n<=block.size,'灯组引用越界。');
     return block.start+offset;
   };
   const total=u32(visual+112),banks=u32(visual+160);
   need(total>0&&total<=65535&&total===u32(visual+116)&&banks>0&&banks<=16,'灯组容量不符。');
   const points=ptr(visual+120,0x34,total*16),slots=ptr(visual+168,0x101,banks*272);
   const byKey=new Map([...names,...exterior].map(s=>[parseInt(V.vise.metaKey(s),16),s]));
   const known=new Map(stamps.map(row=>[names[row[0]],row]));
   const seen=new Uint8Array(total),groups=new Map(),all=[];
   let entries=0;
   for(let i=1;i<17*banks;i++){
     if(i%17===0)continue; // each bank starts with its 16-byte control header
     const p=slots+16*i,hash=u32(p);
     if(!hash)continue;
     entries++;
     const from=u16(p+8),count=u16(p+10),start=points+16*from;
     need(!u32(p+4)&&!u16(p+12)&&count>0&&from+count<=total,'灯组范围不符。');
     for(let j=0;j<count;j++)need(!seen[from+j]++,'灯组范围重叠。');
     all.push({slot:i,from,start,count,name:byKey.get(hash)});
     if(!known.has(byKey.get(hash)))continue;
     const name=byKey.get(hash),xyz=[],addresses=[];
     need(!groups.has(name),'同名灯组重复。');
     for(let j=0;j<count;j++){
       const a=start+16*j,u=f32(a+12),point=[f32(a),f32(a+4),f32(a+8)];
       need(Math.abs(u-(j+.5)/count)<1e-6&&point.every(x=>Math.abs(x)<=8),'灯点坐标或采样地址无效。');
       xyz.push(point);addresses.push(Math.round(u*8192));
     }
     const [label,original,hash0]=known.get(name);
     need(names[label]===name,'灯组名称与原车不符。');
     const changed=original!==count||hash0!==stamp(raw.subarray(start,start+count*16));
     groups.set(name,{name,start,count,points:xyz,addresses,changed,stock:original});
   }
   need((size>stock||groups.size===stamps.length)&&entries===u32(visual+164)&&seen.every(Boolean),'灯点覆盖范围不完整。');
   return {groups,raw,slots,points,total,entries,all:all.sort((a,b)=>a.from-b.from)};
 }
 function seal(raw){
   const d=new DataView(raw.buffer);
   d.setUint32(raw.length-12,raw.length);d.setUint32(raw.length-8,stamp(raw,true));
 }
 // Appending complete private arrays keeps every other vehicle's pointers
 // unchanged. The old arrays remain in place as the source of verification.
 function relocate(source,id,total,restore=false){
   const [key,,,,layout]=lookup(id),[visual,end,pi,ps,ss,po,so,count,banks]=layout;
   const base=V.compiler.lampIndex.catalogs[key][1],n=total*16,m=banks*272,split=end-ss;
   need(total>0&&total<=16384&&source.length===(restore?base+n+m:base),'私有灯点表长度不符。');
   const out=new Uint8Array(restore?base:base+n+m);
   out.set(source.subarray(0,split));
   out.set(source.subarray(restore?split+n:split,restore?end+n:end),restore?split:split+n);
   out.set(source.subarray(restore?end+n+m:end),restore?end:end+n+m);
   const d=new DataView(out.buffer),u=(p,v)=>d.setUint32(p,v,true);
   d.setUint32(4,restore?end:end+n+m);
   u(12+16*(pi-1),restore?ps:ps+n);u(12+16*pi,restore?ss:ss+m);
   u(visual+112,restore?count:total);u(visual+116,restore?count:total);
   if(restore){
     let used=0;
     for(let i=0;i<banks*17;i++)if(i%17&&d.getUint32(split+so+16*i,true))used++;
     u(visual+164,used);
   }
   d.setBigUint64(visual+120,BigInt((restore?po:ps)*1048576+pi),true);
   d.setBigUint64(visual+168,BigInt((restore?so:ss)*1048576+pi+1),true);
   return {out,split,slots:end+n,m};
 }
 function append(id,source,changes,clean){
   const kept=source.all.filter(g=>!clean||!g.name||changes.has(g.name));
   const total=kept.reduce((s,g)=>s+(changes.get(g.name)?.length??g.count),0);
   const {out,split,slots,m}=relocate(source.raw,id,total),d=new DataView(out.buffer);
   d.setUint32(lookup(id)[1]+164,kept.length,true);
   // A stock lookup bank has 16 tag bytes followed by 16 records. Fill
   // unused tags with 0x80 and pack survivors in the same bank and order.
   const positions=new Map();
   for(let bank=0;bank<m/272;bank++){
     const base=bank*272;
     out.fill(128,slots+base,slots+base+16);
     let j=0;
     for(const g of kept.filter(g=>Math.floor(g.slot/17)===bank).sort((a,b)=>a.slot-b.slot)){
       const at=source.slots+16*g.slot;
       out[slots+base+j]=source.raw[source.slots+base+g.slot%17-1];
       const slot=slots+base+16*(++j);
       out.set(source.raw.subarray(at,at+16),slot);
       positions.set(g,slot);
     }
   }
   let cursor=0;
   for(const g of kept){
     const data=changes.get(g.name),n=data?.length??g.count,slot=positions.get(g);
     d.setUint16(slot+8,cursor,true);d.setUint16(slot+10,n,true);
     if(!data)out.set(source.raw.subarray(g.start,g.start+16*n),split+16*cursor);
     else data.forEach((xyz,j)=>{
       need(xyz.length===3&&xyz.every(x=>Math.abs(x)<=4),'灯点超出车身刚性绑定范围。');
       const at=split+16*(cursor+j);
       xyz.forEach((x,k)=>d.setFloat32(at+4*k,x,true));
       d.setFloat32(at+12,(j+.5)/n,true);
     });
     cursor+=n;
   }
   seal(out);
   return out;
 }
 async function validate(buffer,id){
   const {groups,raw,total,entries}=decode(buffer,id);
   const stock=V.compiler.lampIndex.catalogs[lookup(id)[0]];
   const changed=[...groups.values()].filter(g=>g.changed);
   if(raw.length!==stock[1]){
     // Rebuild the pristine archive then re-encode just the declared XYZs.
     // Exact byte equality checks keyed ranges, U addresses, flags and padding.
     const {out}=relocate(raw,id,total,true);seal(out);
     need(await V.io.digest(out)===stock[3],'包含目标车型外的修改，请从原始目录重新制作。');
     need(changed.length&&changed.every(g=>g.count<=2048),'私有灯点数量无效。');
     const original=decode(out.buffer,id);
     const rebuilt=append(id,original,new Map(changed.map(g=>[g.name,g.points])),entries!==original.entries);
     need(rebuilt.length===raw.length&&raw.every((x,i)=>rebuilt[i]===x),'私有灯点范围或采样地址被修改。');
     return changed;
   }
   const masked=raw.slice();
   for(const {count,start} of groups.values())
     for(let i=0;i<count;i++)masked.fill(0,start+i*16,start+i*16+12);
   masked.fill(0,masked.length-8,masked.length-4);
   need(await V.io.digest(masked)===lookup(id)[2],'包含目标车型外的修改，请从原始目录重新制作。');
   return changed;
 }
 async function load(file,id){
   const row=lookup(id);
   need(row,'该参考车缺少外部灯组。');
   need(file?.name?.toLowerCase()==='levels.rpf'&&file.size===76155065056,'请选择 1.0.2.1 原始 levels.rpf。');
   const [offset,size,pages,sha]=V.compiler.lampIndex.catalogs[row[0]];
   const raw=new Uint8Array(size);
   let pos=0,at=offset;
   for(const n of pages){
     const page=file.slice(at,at+Math.abs(n)),limit=Math.min(pos+65536,size);
     if(n<0){
       raw.set(new Uint8Array(await page.arrayBuffer()),pos);pos-=n;
     }else{
       const reader=page.stream().pipeThrough(new DecompressionStream('deflate')).getReader();
       for(;;){
         const {done,value}=await reader.read();
         if(done)break;
         if(pos+value.length>limit){await reader.cancel();throw Error('灯点表分段超过原始长度。')}
         raw.set(value,pos);pos+=value.length;
       }
     }
     need(pos===limit,'无法完整读取灯光数据。');
     at+=(Math.abs(n)+15)&~15;
   }
   need(pos===size&&await V.io.digest(raw)===sha,'灯光目录与原车版本不符。');
   const source=decode(raw.buffer,id),{groups}=source;
   const unused=changes=>source.all.filter(g=>g.name&&!changes.has(g.name)).map(g=>g.name);
   return {groups,unused,async write(changes,clean=false){
     const resize=clean&&unused(changes).length>0||[...changes].some(([name,points])=>groups.get(name)?.count!==points.length);
     const out=resize?append(id,source,changes,clean):raw.slice(),d=new DataView(out.buffer);
     if(!resize)for(const [name,points] of changes){
       const group=groups.get(name);
       need(group?.count===points.length,'灯点数量与原始分组不符。');
       points.forEach((xyz,j)=>{
         need(xyz.length===3&&xyz.every(x=>Math.abs(x)<=4),'灯点超出车身刚性绑定范围。');
         xyz.forEach((x,k)=>d.setFloat32(group.start+16*j+k*4,x,true));
       });
     }
     if(!resize)seal(out);
     const result=await validate(out.buffer,id);
     need(result.length===changes.size&&result.every(g=>g.points.every((xyz,j)=>
       xyz.every((x,k)=>x===Math.fround(changes.get(g.name)[j][k])))),'灯点成品回读与灯面不符。');
     return new File([out],filename(id),{type:'application/octet-stream',lastModified:0});
   }};
 }
 function preview(buffer,id){
   return [...decode(buffer,id).groups.values()].filter(g=>g.changed).map(({name,points})=>({name,points}));
 }
 async function audit(file,id){
   const row=lookup(id);
   if(!row)return [];
   let groups;
   if(file){
     const buffer=file instanceof ArrayBuffer?file:await file.arrayBuffer();
     await validate(buffer,id);
     groups=decode(buffer,id).groups;
   }
   return row[3].map(([index,stock])=>{
     const name=V.compiler.lampIndex.names[index],g=groups?.get(name),changed=!!g?.changed;
     if(groups&&!g)return {name,stock,count:0,changed:false,removed:true,issue:''};
     return {name,stock,count:g?.count??stock,changed,issue:changed?'':'保留底车点位，未连接发光面'};
   });
 }
 V.native.lamps={load,preview,filename,validate,audit,get names(){return V.compiler.lampIndex.names}};
})();
