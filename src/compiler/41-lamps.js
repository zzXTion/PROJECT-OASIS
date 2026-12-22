// Select real emitter vertices and keep the light catalog and every lit
// drawable layer on exactly the same per-control sampling grid.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler;
 const need=(ok,msg)=>{if(!ok)throw Error('车灯 · '+msg)};
 const distance=(p,i,q,j)=>(p[i]-q[j])**2+(p[i+1]-q[j+1])**2+(p[i+2]-q[j+2])**2;
 const subtract=(a,b)=>a.map((v,i)=>v-b[i]);
 function extent(sections){
   const lo=[Infinity,Infinity,Infinity],hi=lo.map(()=>-Infinity);
   for(const {positions:p,indices} of sections)for(const v of indices)for(let k=0;k<3;k++){
     lo[k]=Math.min(lo[k],p[3*v+k]);hi[k]=Math.max(hi[k],p[3*v+k]);
   }
   const range=subtract(hi,lo),span=Math.max(...range),axis=range.indexOf(span);
   return {lo,hi,range,span,axis,mid:lo.map((x,k)=>(x+hi[k])/2)};
 }
 const defaults={head:65,high:65,day:45,brake:40,center:100,tail:65,indicator:45,reverse:65,plate:65};
 function budget(group,box,density){
   const {name,stock}=group;
   if(density?.mode==='stock')return stock;
   const type=name.startsWith('headlight_hi')?'high':name.startsWith('headlight')?'head':
     name.startsWith('drlight')?'day':name==='brakelight_m'?'center':name.startsWith('brakelight')?'brake':
     name.startsWith('taillight')?'tail':name.startsWith('indicator')?'indicator':
     name.startsWith('reversinglight')?'reverse':'plate';
   const side=type==='brake'?density?.[name==='brakelight_l'?'brakeLeft':'brakeRight']:null;
   const rate=side??density?.[type]??defaults[type];
   need(Number.isFinite(rate)&&rate>=10&&rate<=150,'灯点密度应在 10% 到 150% 之间。');
   const spacing=type==='head'||type==='high'?.012:type==='brake'||type==='tail'?.007:.006;
   // A donor bulb does not imply that the new car also uses one bulb.
   // Keep compact lenses as single points, but resolve long LED assemblies.
   const reference=type==='plate'||stock===1&&box.span<.04?stock:Math.max(1,Math.round(box.span/spacing));
   return Math.min(256,Math.max(1,Math.round(reference*rate/100)));
 }
 // A thin continuous strip needs even spacing along its length. Intersect
 // each station plane with the actual indexed faces and split a hit face
 // into three triangles, retaining winding and interpolated normals.
 function strip(s,group,box){
   const {count,addresses,name}=group,{lo,axis,span,range}=box;
   if(count<4||span<.01||range.some((v,k)=>k!==axis&&v*1.8>span)||count*s.indices.length>5000000)return;
   const p=Array.from(s.positions),n=Array.from(s.normals),ix=Array.from(s.indices),points=[];
   const reverse=group.points.at(-1)[axis]<group.points[0][axis];
   const step=span/count;
   for(let j=0;j<count;j++){
     const x=lo[axis]+step*(j+.50001),low=[Infinity,Infinity,Infinity],high=low.map(()=>-Infinity),hits=[];
     for(let i=0;i<ix.length;i+=3){
       const cut=[];
       for(let k=0;k<3;k++){
         const a=ix[i+k]*3,b=ix[i+(k+1)%3]*3;
         const t=(x-p[a+axis])/(p[b+axis]-p[a+axis]);
         if(t>0&&t<1)cut.push({a,b,t,v:[0,1,2].map(c=>p[a+c]*(1-t)+p[b+c]*t)});
       }
       if(cut.length!==2)continue;
       for(const {v} of cut)for(let k=0;k<3;k++){
         low[k]=Math.min(low[k],v[k]);high[k]=Math.max(high[k],v[k]);
       }
       hits.push({i,a:cut[0],b:cut[1]});
     }
     const mid=low.map((x,k)=>(x+high[k])/2);
     let best=Infinity,pick;
     for(const {i,a,b} of hits){
       const edge=subtract(b.v,a.v),length=distance(a.v,0,b.v,0);
       if(length<1e-14)continue;
       const w=Math.max(.08,Math.min(.92,edge.reduce((t,v,k)=>t+v*(mid[k]-a.v[k]),0)/length));
       const point=a.v.map((v,k)=>v+w*edge[k]),d=distance(mid,0,point,0);
       if(d<best){best=d;pick={i,a,b,w,point}}
     }
     if(!pick)return; // disconnected geometry uses the general sampler
     const {i,a,b,w,point}=pick,v=p.length/3;
     const normal=(h,k)=>n[h.a+k]*(1-h.t)+n[h.b+k]*h.t;
     const nn=point.map((_,k)=>normal(a,k)*(1-w)+normal(b,k)*w),length=Math.hypot(...nn);
     if(length<1e-8)return;
     points.push(point.map(Math.fround));p.push(...points.at(-1));n.push(...nn.map(v=>v/length));
     const [r,t,u]=ix.slice(i,i+3);
     ix[i+2]=v;ix.push(t,u,v,u,r,v);
   }
   const lampU=new Int16Array(p.length/3);
   for(let i=0;i<lampU.length;i++){
     const station=Math.max(0,Math.min(count-1,Math.floor((p[i*3+axis]-lo[axis])/step)));
     lampU[i]=addresses[reverse?count-1-station:station];
   }
   if(reverse)points.reverse();
   return {points,pieces:[{id:s.id,lampName:name,lampU,positions:new Float32Array(p),normals:new Float32Array(n),indices:new Uint32Array(ix)}]};
 }
 function refine(section,count){
   const {positions,normals,indices}=section;
   const data={positions,normals,indices};
   // A seam may have several normals/UVs at one position. Counting raw
   // vertices can leave too few distinct stations for an indexed strip.
   const distinct=new Set();
   const key=(p,v)=>p[3*v]+','+p[3*v+1]+','+p[3*v+2];
   if(count>1)for(const v of indices){
     distinct.add(key(positions,v));
     if(distinct.size>=2*count)return data;
   }
   const p=Array.from(positions),n=Array.from(normals),ix=Array.from(indices);
   // A single bulb uses a real face centre near the centre of the piece.
   if(count===1){
     const mid=[0,0,0];
     for(let k=0;k<p.length;k++)mid[k%3]+=p[k]/(p.length/3);
     let best=Infinity,face=-1;
     for(let i=0;i<ix.length;i+=3){
       const c=mid.map((_,j)=>(p[ix[i]*3+j]+p[ix[i+1]*3+j]+p[ix[i+2]*3+j])/3);
       const d=distance(c,0,mid,0);
       if(d<best){best=d;face=i}
     }
     const [a,b,c]=ix.slice(face,face+3),index=p.length/3;
     insert([a,b,c]);
     ix[face+2]=index;ix.push(b,c,index,c,a,index);
   }else{
     while(distinct.size<2*count){
       let longest=0,face=-1,side;
       for(let i=0;i<ix.length;i+=3)for(let j=0;j<3;j++){
         const d=distance(p,3*ix[i+j],p,3*ix[i+(j+1)%3]);
         if(d>longest){longest=d;face=i;side=j}
       }
       need(face>=0&&longest>1e-14&&ix.length<indices.length+count*48,'已选灯面退化或重叠，请重新选择发光面。');
       const a=ix[face+side],b=ix[face+(side+1)%3],index=p.length/3;
       insert([a,b]);
       distinct.add(key(p,index));
       // Split both incident faces at an indexed edge to avoid T-junctions.
       for(let i=0,end=ix.length;i<end;i+=3)for(let j=0;j<3;j++){
         const u=ix[i+j],v=ix[i+(j+1)%3],c=ix[i+(j+2)%3];
         if(!(u===a&&v===b||u===b&&v===a))continue;
         ix[i]=u;ix[i+1]=index;ix[i+2]=c;ix.push(index,v,c);
         break;
       }
     }
   }
   function insert(ids){
     const start=p.length;
     for(let k=0;k<3;k++){
       p.push(Math.fround(ids.reduce((s,i)=>s+p[i*3+k],0)/ids.length));
       n.push(ids.reduce((s,i)=>s+n[i*3+k],0));
     }
     const size=Math.hypot(n[start],n[start+1],n[start+2]);
     for(let k=0;k<3;k++)n[start+k]=size>1e-8?n[start+k]/size:n[ids[0]*3+k];
   }
   return {positions:new Float32Array(p),normals:new Float32Array(n),indices:new Uint32Array(ix)};
 }
 // Farthest-point sampling avoids skipping detached islands. Every selected
 // station is a referenced vertex. The same vertices are used on both mid LODs.
 function distribute(group,sections,box){
   const {count,name,addresses}=group;
   need(count<=2048&&new Set(addresses).size===count,'灯点地址超过本版支持的精度。');
   const line=sections.length===1&&strip(sections[0],group,box);
   if(line)return line;
   const pieces=sections.map(s=>({...refine(s,Math.ceil(count/sections.length)),id:s.id,lampName:name}));
   const all=[],lo=[Infinity,Infinity,Infinity],hi=lo.map(()=>-Infinity);
   for(const p of pieces){
     p.lampU=new Int16Array(p.positions.length/3);
     const seen=new Uint8Array(p.lampU.length);
     for(const v of p.indices){
       if(seen[v])continue;
       seen[v]=1;
       all.push({p,v});
       for(let k=0;k<3;k++){
         const x=p.positions[3*v+k];
         lo[k]=Math.min(x,lo[k]);hi[k]=Math.max(x,hi[k]);
       }
     }
   }
   const range=subtract(hi,lo),axis=range.indexOf(Math.max(...range));
   const mid=lo.map((x,k)=>(x+hi[k])/2);
   const delta=subtract(group.points.at(-1),group.points[0]);
   const direction=Math.sign(delta[axis])||1;
   const stations=[],nearest=new Float64Array(all.length).fill(Infinity),owner=new Uint16Array(all.length);
   let chosen=0,best=Infinity;
   for(const [i,{p,v}] of all.entries()){
     const d=count===1?distance(p.positions,3*v,mid,0):direction*p.positions[3*v+axis];
     if(d<best){best=d;chosen=i}
   }
   for(let k=0;k<count;k++){
     const {p,v}=all[chosen];
     const point=Array.from(p.positions.subarray(3*v,3*v+3));
     stations.push({point,k});best=0;
     for(let i=0;i<all.length;i++){
       const entry=all[i],d=distance(entry.p.positions,3*entry.v,point,0);
       if(d<nearest[i]){nearest[i]=d;owner[i]=k}
       if(nearest[i]>best){best=nearest[i];chosen=i}
     }
     need(k+1===count||best>1e-16,'「'+name+'」有效灯面太小或重叠，无法分配全部灯点。');
   }
   stations.sort((a,b)=>direction*(a.point[axis]-b.point[axis]));
   const mapped=[];
   stations.forEach(({k},j)=>mapped[k]=addresses[j]);
   all.forEach(({p,v},i)=>p.lampU[v]=mapped[owner[i]]);
   return {pieces,points:stations.map(s=>s.point)};
 }
 const effects=[0x03b27476,0x476ac73a];
 const joint=(gpu,f,i)=>f.width===1?gpu.getUint8(f.offset+i):gpu.getUint16(f.offset+i*2,true);
 const cache=new WeakMap();
 function sample(sources,gpu,part,bones){
   // The second mid layer uses layered paint with light-specific selectors.
   // Use the original joint's own swatch when present, otherwise another
   // exterior emitter in that layer (some cars combine brake and tail draws).
   if(!cache.has(sources)){
     const byBone=new Map();
     let exterior;
     for(const effect of effects)for(const s of sources){
       const {vb}=s.draw,f=vb.fields;
       if(s.draw.effect!==effect||f[15]?.width!==4||f[15].format!==40||!f[13])continue;
       for(let i=0;i<vb.n;i++){
         const selector=gpu.getUint8(f[1].offset+4*i+3);
         if(![7,10,11].includes(selector)||gpu.getInt16(f[15].offset+4*i+2,true)!==8192)continue;
         const bone=joint(gpu,f[8],i);
         if(byBone.has(bone))continue;
         const lanes=[1,3,4,12,13,14,15].filter(k=>f[k]).map(k=>{
           const lane=f[k];
           return {ch:k,bytes:new Uint8Array(gpu.buffer,gpu.byteOffset+lane.offset+i*lane.width,lane.width)};
         });
         const entry={sample:s,lanes};
         byBone.set(bone,entry);
         if(selector===11)exterior??=entry;
       }
     }
     cache.set(sources,{byBone,exterior});
   }
   const {byBone,exterior}=cache.get(sources),name=part.lampName;
   const swatch=key=>byBone.get(bones?.find(b=>b.name===key)?.index);
   // A shared brake and tail draw is normal. Do not substitute a mirror
   // repeater's texture lanes when that side's red rear swatch exists.
   const matches=name.startsWith('brakelight_')?['taillight_'+name.at(-1),'brakelight_m','taillight_l','taillight_r']:
      name.startsWith('taillight_')?['brakelight_'+name.at(-1),'brakelight_m']:
      name.startsWith('indicator_')?['indicator_'+name[10]+'r','indicator_'+name[10]+'f','indicator_'+name[10]+'m','indicator_'+name[10]+'m1']:
      name.startsWith('platelight')?['platelight','platelight1']:
      name.startsWith('headlight')||name.startsWith('drlight')?['headlight_'+name.split('_').at(-1)[0]]:[];
   const result=byBone.get(part.bone)||matches.map(swatch).find(Boolean)||exterior;
   need(result,'参考车当前层缺少可核对的发光材质，请关闭灯点重排。');
   return result;
 }
 function vertices(vb,part,source){
   const data=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.byteLength);
   for(const {ch,bytes} of source.lanes){
     const lane=vb.lanes.find(l=>l.ch===ch);
     need(lane?.width===bytes.length,'灯面材质通道不匹配。');
     for(let i=0;i<vb.count;i++){
       const at=lane.start+i*lane.width;
       vb.bytes.set(bytes,at);
       if(ch===15)data.setInt16(at,part.lampU[i],true);
     }
   }
 }
 function checkModel(buffer,groups,damage){
   const {gpu,levels}=V.native.fragment.layout(buffer),rig=C.readRig(buffer);
   const targets=new Map(groups.map(g=>[rig.bones.find(b=>b.name===g.name)?.index,g]));
   need(targets.size===groups.length&&!targets.has(undefined),'成品缺少灯组关节。');
   for(const draws of levels){
     const matches=new Map(groups.map(g=>[g,new Map(g.addresses.map((u,i)=>[u,{point:g.points[i],gap:Infinity}]))]));
     for(const {vb,effect} of draws){
       const f=vb.fields;
       if(!f[8])continue;
       const bone=joint(gpu,f[8],0),group=targets.get(bone);
       if(!group||!effects.includes(effect))continue;
       need(f[15]?.width===4&&f[15].format===40&&f[1]?.width===4,'成品缺少灯面索引通道。');
       const positions=V.native._preview.geometry(gpu,vb).positions,points=matches.get(group);
       for(let i=0;i<vb.n;i++){
         const at=f[15].offset+i*4,entry=points.get(gpu.getInt16(at,true));
         need(entry&&gpu.getInt16(at+2,true)===8192&&joint(gpu,f[8],i)===bone&&
           [7,10,11].includes(gpu.getUint8(f[1].offset+4*i+3)),'成品灯面关节、材质选择或第 15 通道不符。');
         if(damage&&f[17]?.width===8){
           const record=damage.get(group.name);
           record.vertices++;
           if(gpu.getUint16(f[17].offset+i*8,true)<32768)record.bound++;
         }
         const p=entry.point;
         entry.gap=Math.min(entry.gap,Math.hypot(positions[3*i]-p[0],positions[3*i+1]-p[2],positions[3*i+2]+p[1]));
       }
     }
     for(const [g,map] of matches)for(const entry of map.values())
       need(entry.gap<.00008,'「'+g.name+'」灯点没有落在同一地址的发光面。');
   }
   return levels.length;
 }
 async function prepare(file,id,rig,hi,density,edits={},centerSplit=[],clean=false){
   const catalog=await V.native.lamps.load(file,id);
   const central=new Set(centerSplit);
   const targets=new Map(),geometry=new Map(),changes=new Map(),verified=new Set(),missing=new Set();
   const controls=[],frames=[],fixtures=new Map();
   for(const s of hi){
     if(s.role!=='车灯'||s.badgeUV||s.paintable)continue;
     const name=rig.bones[s.bone]?.name;
     if(!catalog.groups.has(name)){if(s.member)missing.add(s.member);continue}
     if(!targets.has(name))targets.set(name,[]);
     targets.get(name).push(s);
   }
   for(const [name,sections] of targets){
     const stock=catalog.groups.get(name),box=extent(sections);
     // Optional shared brake control. Leave the unlit gap between the side
     // and center out of the density calculation. Both receive real points,
     // with disjoint addresses in one native control, never duplicate faces.
     const groups=sections.some(s=>central.has(s.id))?
       [sections.filter(s=>!central.has(s.id)),sections.filter(s=>central.has(s.id))].filter(g=>g.length):[sections];
     const plans=groups.map(parts=>{
       const middle=central.has(parts[0].id),bounds=groups.length===1?box:extent(parts);
       const total=budget(middle?{...stock,name:'brakelight_m'}:stock,bounds,density);
       return {parts,bounds,total:middle?Math.max(total,Math.min(256,parts.length)):total};
     });
     const count=plans.reduce((sum,r)=>sum+r.total,0);
     const addresses=count===stock.count?stock.addresses:Array.from({length:count},(_,j)=>Math.round(Math.fround((j+.5)/count)*8192));
     const group={...stock,count,addresses},points=[],pieces=[];
     for(const {parts,bounds,total} of plans){
       const chunk=distribute({...group,count:total,addresses:addresses.slice(points.length,points.length+total)},parts,bounds);
       points.push(...chunk.points);pieces.push(...chunk.pieces);
     }
     changes.set(name,points);
     controls.push({...group,points});
     for(const p of pieces)geometry.set(p.id,p);
     // Follow only the emitter's own structural ancestor. Some headlights
     // sit below a casing with no deformation cells of its own.
     let b=rig.bones[sections[0].bone];
     for(let depth=0;b&&depth<6;depth++){
       if(/^(wing_[lr][fr]|bumper_[fr])$/.test(b.name)){
         frames.push({bone:b.index,mid:box.mid});break;
       }
       b=rig.bones[b.parent];
     }
   }
   for(const s of hi){
     if(s.role!=='车灯'||s.bone!==0||s.member!==undefined||s.damage===false||
         edits[s.id]?.attach!==undefined||s.badgeUV||s.paintable||!frames.length)continue;
     const {mid,span}=extent([s]);
     if(span>.65)continue;
     let limit=.26**2;
     for(const frame of frames){
       const d=distance(mid,0,frame.mid,0);
       if(d>=limit||mid[0]*frame.mid[0]<=0)continue;
       limit=d;fixtures.set(s.id,frame.bone);
     }
   }
   let layers=0;
   function apply(sections,level){
     let count=0;
     for(const s of sections){
       if(s.role!=='车灯')continue;
       const piece=geometry.get(s.id);
       if(piece&&level!=='base'){
         need(rig.bones[s.bone]?.name===piece.lampName&&!s.paintable&&!s.badgeUV,'不同精度下的灯组绑定不一致。');
         Object.assign(s,piece);count++;
       }else{
         s.lampHousing=true;
         if(fixtures.has(s.id))s.bone=fixtures.get(s.id);
       }
     }
     need(level==='base'||count===geometry.size,'减面后有发光面丢失，请保留已指定的灯件。');
     return sections.reduce((n,s)=>n+s.indices.length/3,0);
   }
   function verify(buffer,sections,level){
     if(level==='base'||!changes.size)return;
     layers+=checkModel(buffer,controls);
     verified.add(level);
   }
   async function finish(receipt,warnings){
     if(missing.size)warnings.add('参考车没有匹配的灯点槽，以下灯具保留绑定和普通表面。'+[...missing].join('、'));
     if(!changes.size){
       warnings.add('未找到已匹配的发光面，未生成灯点表。请在车灯步骤指定发光分件。');
       return null;
     }
     need(verified.has('hi')&&verified.has('mid'),'近景或中景的灯光尚未回读。');
     const unused=catalog.unused(changes);
     const result=await catalog.write(changes,clean);
     receipt.push('游戏灯点 · '+changes.size+' 组，'+controls.reduce((n,g)=>n+g.count,0)+' 点，'+layers+' 层发光面与第 15 通道已回读');
     if(unused.length){
       const labels=Object.entries(V.members.groups.lights);
       // The project format caps each receipt at 160 characters. Detail
       // editable groups here and count the auxiliary controls separately.
       const list=labels.filter(([,name])=>unused.includes(name)).map(([label])=>label).join('、');
       if(clean){
         receipt.push('已清除未连接的原车外灯点位 · '+unused.length+' 组');
         if(list)warnings.add('未接入新灯面的外灯不会保留原车灯点。缺少的功能请在车灯步骤指定发光面 · '+list);
       }else warnings.add('保留原车外灯点位，可能与新灯重叠 · '+unused.length+' 组'+(list?' · '+list:''));
     }
     if(fixtures.size)receipt.push('灯壳与透镜 · '+fixtures.size+' 件随邻近灯组的原车支撑件运动');
     warnings.add((density?.mode==='stock'?'沿用参考车灯点数量。':'已按灯面尺寸和密度调整灯点数量，未修改共享光晕参数。')+
       '缺少同名材质时借用同层外灯样本。请试车核对光束、光晕、灯色与远景切换。');
     return result;
   }
   return {apply,verify,finish};
 }
 async function inspect(file,id,entries,modelId=id){
   const name=V.native.lamps.filename(id);
   const stock=name&&C.lampIndex.catalogs[C.lampIndex.cars[id][0]][1];
   need(name&&file.name===name&&file.size>=stock&&file.size<=stock+16*16384+16*272,'灯点目录与目标车型不匹配。');
   const groups=await V.native.lamps.validate(await file.arrayBuffer(),id);
   need(groups.length,'灯点目录没有对应的车型改动。');
   for(const suffix of ['_mid.zft','_hi.zft']){
     const model=entries.get(modelId+suffix);
     need(model&&model.size<=128*1024*1024,'缺少近景或中景模型。');
     checkModel(await model.arrayBuffer(),groups);
   }
   return groups.length;
 }
 async function audit(file,id,hi){
   const entries=await V.native.lamps.audit(file,id);
   if(!file||!hi||!entries.some(e=>e.changed))return entries;
   const buffer=f=>f instanceof ArrayBuffer?f:f.arrayBuffer();
   const groups=await V.native.lamps.validate(await buffer(file),id);
   const table=new Map(groups.map(g=>[g.name,{vertices:0,bound:0}]));
   checkModel(await buffer(hi),groups,table);
   for(const row of entries){
     const stat=table.get(row.name);
     if(!stat)continue;
     const g=groups.find(g=>g.name===row.name),side=row.name.split('_').at(-1)[0];
     const sign=side==='l'?-1:side==='r'?1:0;
     if(sign&&g.points.every(x=>x[0]*sign<-.03))row.issue='灯面位于另一侧，请核对左右';
     else if(stat.bound<stat.vertices)row.issue=stat.bound?'仅部分灯面跟随形变':'关节刚性跟随，无灯面形变';
     Object.assign(row,stat);
   }
   return entries;
 }
 C.lamps={supports:id=>!!V.native.lamps.filename(id),filename:id=>V.native.lamps.filename(id),
   preview:(buffer,id)=>V.native.lamps.preview(buffer,id),audit,
   defaults:Object.freeze(defaults),prepare,sample,vertices,inspect};
})();
