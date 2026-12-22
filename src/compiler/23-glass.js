// VGWH indexes collision slots, not bone IDs. Each VGWC points at one
// exterior sheet in the first model level. Reuse the native map only when
// that slot, the original joint stream and the new sheet all agree.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,M=C._drawable,{check}=M;
 const effect=0xfa9cc069,align=n=>Math.ceil(n/16)*16,lanes=[1,3,4,12,13,14,15];
 const excluded=/frame|defrost|edge|plastic|rubber|trim|seal|blackglass|包边|黑边|胶条|除霜/i;
 function records({buffer,gpu,levels}){
   const d=new DataView(buffer,16,gpu.byteOffset-16),w=i=>d.getUint16(i,true),u=i=>d.getUint32(i,true);
   function ptr(i,size){
     const p=u(i)-0x50000000;
     check(!u(i+4)&&p>=0&&p%8===0&&p+size<=d.byteLength,'玻璃或碰撞表越界。');
     return p;
   }
   if(!u(240)&&!u(244))return [];
   const g=ptr(240,12),n=w(g+6),bytes=u(g+8),slots=w(54),count=w(52);
   check(u(g)===0x56475748&&w(g+4)===112&&n<=slots&&slots<=4096&&count<=2048&&
     g+bytes<=d.byteLength&&bytes>=align(12+8*n),'玻璃破碎表无效。');
   const parts=ptr(32,8+112*count)+8,shapes=ptr(40,80*slots);
   const seen=new Set(),rows=[];
   for(let i=0;i<n;i++){
     const slot=u(g+12+8*i),offset=u(g+16+8*i),end=i===n-1?bytes:u(g+24+8*i),a=g+offset;
     check(slot<slots&&!seen.has(slot)&&offset>=align(12+8*n)&&offset%16===0&&end>=offset+112&&end<=bytes,
       '玻璃破碎记录与碰撞槽不匹配。');
     seen.add(slot);
     const k=shapes+80*slot,index=w(k+72),p=parts+112*index;
     check(w(k+74)===slot&&index<count&&w(p+18)<=slot&&slot<w(p+20),'玻璃碰撞体与骨架不匹配。');
     const bone=w(p+8),draw=w(a+70),size=u(a+76),width=w(a+72),height=w(a+74);
     check(u(a+64)===0x56475743&&w(a+68)===slot&&levels[0][draw]?.effect===effect&&
       align(112+size)===end-offset,'车窗引用了错误的绘制组或破碎记录。');
     if(!size||width<2||height<2)continue;
     check(size>2*height&&w(a+112)===0,'玻璃破碎图偏移无效。');
     for(let j=0;j<height;j++){
       const start=w(a+112+2*j);
       check(start<size-2*height&&(!j||start>w(a+110+2*j)),'玻璃破碎图扫描行越界。');
     }
     const raw=new Uint8Array(buffer,16+a,112+size);
     rows.push({slot,bone,draw,raw});
   }
   return rows;
 }
 const flags=(gpu,vb,v)=>gpu.getUint8(vb.fields[12].offset+4*v+3);
 function samples(input,levels,bone,slot,side){
   const {gpu}=input;
   const layers=[];
   for(const [layer,lod] of levels.entries()){
     let best;
     for(const sample of lod.sources){
       const {effect:fx,vb}=sample.draw,b=vb.fields[8],tag=vb.fields[12],color=vb.fields[1];
       if(fx!==effect||tag?.width!==4||color?.width!==4||!layer&&!side&&sample.slot!==slot)continue;
       const ids=[];
       for(let i=0;i<vb.n;i++){
         const id=b.width===1?gpu.getUint8(b.offset+i):gpu.getUint16(b.offset+i*2,true);
         if(id===bone&&flags(gpu,vb,i)===side&&gpu.getUint8(color.offset+i*4+3)===255)ids.push(i);
       }
       if(!ids.length||best&&ids.length<=best.ids.length)continue;
       best={sample,ids};
     }
     if(!best)return;
     const {positions:p,normals:n}=V.native._preview.geometry(gpu,best.sample.draw.vb);
     const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity],normal=[0,0,0];
     for(const i of best.ids){
       const j=3*i,a=[p[j],-p[j+2],p[j+1]],b=[n[j],-n[j+2],n[j+1]];
       for(let k=0;k<3;k++){
         lo[k]=Math.min(lo[k],a[k]);hi[k]=Math.max(hi[k],a[k]);normal[k]+=b[k];
       }
     }
     layers.push({...best,lo,hi,normal,p});
   }
   return layers;
 }
 function score(part,{lo,hi,normal}){
   const avg=[0,0,0];
   for(let i=0;i<part.normals.length;i++)avg[i%3]+=part.normals[i];
   const cosine=avg.reduce((s,v,k)=>s+v*normal[k],0)/(Math.hypot(...avg)*Math.hypot(...normal));
   if(!(cosine>.70))return Infinity;
   // Reject distant or joined panes. A roof insert or opposite window must
   // never borrow a collision volume just because its material says glass.
   let gap=0,sum=0;
   for(let k=0;k<3;k++){
     const e=hi[k]-lo[k],d=part.hi[k]-part.lo[k];
     if(e>.2&&(d<e*.60||d>e*1.4))return Infinity;
     const a=Math.abs(lo[k]-part.lo[k]),b=Math.abs(hi[k]-part.hi[k]);
     gap=Math.max(gap,a,b);sum+=a+b;
   }
   return gap<=.18?sum+.1*(1-cosine):Infinity;
 }
 function material(input,part,layer){
   const {sample,ids,p,lo,hi}=layer,gpu=input.gpu,src=sample.draw.vb.fields;
   const data=lanes.filter(ch=>src[ch]).map(ch=>{
     const {width,offset}=src[ch];
     const bytes=new Uint8Array(gpu.buffer,gpu.byteOffset+offset,width*sample.draw.vb.n);
     return {ch,width,bytes,out:new Uint8Array(width*part.positions.length/3)};
   });
   // Keep discrete side/colour words together. Project the UV streams
   // separately, so triangles cannot bridge the donor's opaque frit.
   const stride=Math.max(1,Math.ceil(ids.length/1024)),a=part.positions;
   const scale=lo.map((v,j)=>(hi[j]-v)/Math.max(.00001,part.hi[j]-part.lo[j]));
   for(let i=0;i<a.length;i+=3){
     const x=lo[0]+(a[i]-part.lo[0])*scale[0],y=lo[1]+(a[i+1]-part.lo[1])*scale[1],z=lo[2]+(a[i+2]-part.lo[2])*scale[2];
     let min=Infinity,best;
     for(let j=0;j<ids.length;j+=stride){
       const index=ids[j],k=index*3;
       const d=(p[k]-x)**2+(p[k+2]+y)**2+(p[k+1]-z)**2;
       if(d<min){min=d;best=index}
     }
     for(const {width,bytes,out} of data)out.set(bytes.subarray(best*width,(best+1)*width),i/3*width);
   }
   M.projectPane(input,part,layer,data);
   return {sample,values:data.map(({ch,width,out})=>({ch,width,out}))};
 }
 M.linkGlass=function(r,input,levels,parts){
   const {word,dword,alloc,link,bytes}=r;
   r.long(240,0);
   const candidates=parts.filter(p=>p.role==='玻璃'&&!p.lampU&&!p.paintable&&!p.badgeUV&&
     !excluded.test(p.material||''));
   if(!candidates.length)return;
   const rig=C.readRig(input.buffer),accepted=[];
   for(const record of records(input)){
     const {bone,draw}=record;
     if(!/^(window_|windscreen|sunroof)/i.test(rig.bones[bone]?.name))continue;
     const matches=candidates.filter(p=>p.bone===bone&&!p.glass);
     if(!matches.length)continue;
     for(const side of [0,1]){
       const layers=samples(input,levels,bone,draw,side);
       if(!layers){if(!side)break;continue}
       let best,min=Infinity;
       for(const p of matches){
         if(p.glass)continue;
         const d=score(p,layers[0]);
         if(d<min){best=p;min=d}
       }
       if(!best)break;
       best.glass=layers.map(l=>material(input,best,l));
       if(!side&&best.breakable){
         best.fracture=record;
         accepted.push({...record,index:parts.indexOf(best)});
       }
     }
   }
   if(!accepted.length)return;
   let offset=align(12+8*accepted.length);
   const size=accepted.reduce((n,r)=>n+align(r.raw.length),offset),g=alloc(size);
   link(240,g);dword(g,0x56475748);word(g+4,112);word(g+6,accepted.length);dword(g+8,size);
   for(const [i,{slot,index,raw}] of accepted.entries()){
     dword(g+12+8*i,slot);dword(g+16+8*i,offset);
     bytes.set(raw,g+offset);
     word(g+offset+70,index);
     offset+=align(raw.length);
   }
 };
 M.glassVertices=function(vb,part,layer){
   if(!part.glass)return;
   for(const {ch,width,out} of part.glass[layer].values){
     const lane=vb.lanes.find(l=>l.ch===ch);
     check(lane?.width===width&&out.length===width*vb.count,'玻璃材质布局不一致。');
     vb.bytes.set(out,lane.start);
   }
 };
 M.verifyGlass=function(input,parts){
   const maps=records(input);
   check(maps.length===parts.filter(p=>p.fracture).length,'成品玻璃破碎记录数量不符。');
   for(const {slot,bone,draw,raw} of maps){
     const p=parts[draw],f=p?.fracture;
     check(p?.bone===bone&&f?.slot===slot&&f.raw.length===raw.length&&
       raw.every((v,i)=>i===70||i===71||v===f.raw[i]),'成品玻璃破碎图或碰撞槽不一致。');
   }
   for(const [i,p] of parts.entries())if(p.glass){
     for(const [k,level] of input.levels.entries()){
       const draw=level[i],{values,sample}=p.glass[k];
       check(draw.effect===effect&&draw.shader===sample.draw.shader,'成品玻璃材质与底车不一致。');
       for(const {ch,width,out} of values){
         const field=draw.vb.fields[ch];
         check(field?.width===width&&out.every((v,j)=>input.gpu.getUint8(field.offset+j)===v),'成品玻璃表面与内外标记不一致。');
       }
     }
   }
   return maps.length;
 };
})();
