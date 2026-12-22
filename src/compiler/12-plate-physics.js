// A fragment has its own tree of physical parts. Direct children occupy
// one run, followed by the descendants of each child in turn. Hull numbers
// are independent. Keep the hulls, bounds tree, glass and masks in place.
(()=>{
 'use strict';
 const C=globalThis.VW.compiler;
 const none=65535;
 function check(ok){
   if(!ok)throw Error('车牌物理连接与原车不符，请检查所选安装面。');
 }
 function relink(r,rig,layout,level){
   const {order,parents,map,changed}=layout;
   const next=i=>map instanceof Map?map.get(i):map[i];
   const {w,u,ref,word,d}=r,n=w(52),slots=w(54);
   check(n>0&&n<=rig.count&&n<=2048&&slots>0&&slots<=4096);
   const parts=ref(32,8+112*n)+8,links=ref(40,80*slots);
   const comp=ref(ref(16,40)+32,168),shapes=ref(comp+112,8*slots);
   check(u(parts-16)===n&&w(comp+152)===slots&&w(comp+154)===slots);
   const byBone=new Map(),used=new Uint8Array(slots);
   const rows=Array.from({length:n},(_,i)=>{
     const p=parts+112*i,bone=w(p+8),parent=w(p+14),first=w(p+12),size=w(p+16);
     const start=w(p+18),end=w(p+20),leader=w(p+96);
     check(bone<rig.count&&!byBone.has(bone)&&order[next(bone)]===bone&&u(p)===u(r.bones+80*bone+28));
     check(i?parent<i:!bone&&parent===none);
     check((size?first>i&&first+size<=n:first===none)&&leader<n&&w(parts+112*leader+96)===leader);
     check(start<=end&&end<=slots&&w(p+22)===end&&w(p+24)===end);
     for(let s=start;s<end;s++){
       const link=links+80*s,shape=ref(shapes+8*s,20);
       check(!used[s]++&&w(link+72)===i&&w(link+74)===s&&ref(link+48,20)===shape&&w(shape+18)===s);
     }
     byBone.set(bone,i);
     return {i,bone,parent,first,size,start,end,leader,children:[]};
   });
   check(used.every(Boolean));
   const owner=bone=>{
     while(bone>=0&&!byBone.has(bone))bone=rig.bones[bone].parent;
     return byBone.get(bone);
   };
   for(const row of rows.slice(1)){
     const {parent,bone,i}=row,up=rows[parent];
     check(i>=up.first&&i<up.first+up.size&&parent===owner(rig.bones[bone].parent));
     const target=changed.get(bone)??rig.bones[bone].parent;
     check(parents[next(bone)]===next(target));
     row.to=owner(target);
     check(row.to!=null&&row.to!==i);
     rows[row.to].children.push(i);
   }
   for(const row of rows){
     for(let j=0;j<row.size;j++)check(rows[row.first+j].parent===row.i);
   }
   for(const [bone,target] of changed){
     const b=rig.bones[bone],row=rows[byBone.get(bone)];
     check(b&&/^plate_[fr]$/.test(b.name)&&b.end===bone+1&&rig.bones[target]&&!changed.has(target));
     // Some donors expose a numbered socket without a collision part.
     // The skeleton moves it directly. Never borrow the parent's hull.
     if(!row)continue;
     check(!row.size&&row.end===row.start+1);
     // A few donors group bumper and plate under a common physical
     // representative (+96). If the plate was that representative, retain
     // the remaining group on its original support before detaching it.
     for(const peer of rows)if(peer!==row&&peer.leader===row.i){
       check(rows[row.parent].leader===row.i||rows[row.parent].leader===row.parent);
       peer.leader=row.parent;
     }
     row.leader=row.i;
   }
   const sequence=[0],pending=[0];
   while(pending.length){
     const row=rows[pending.pop()],children=row.children;
     children.sort((a,b)=>next(rows[a].bone)-next(rows[b].bone));
     row.childStart=children.length?sequence.length:none;
     sequence.push(...children);
     for(let j=children.length-1;j>=0;j--)pending.push(children[j]);
   }
   check(sequence.length===n&&new Set(sequence).size===n);
   const dest=[];
   sequence.forEach((old,i)=>dest[old]=i);
   // Full deformation records link each deformable physical part to its
   // skeleton bone. Their subrecords index hulls, not physical parts.
   const damage=[];
   if(level==='base'){
     const root=ref(160,160),count=w(root+136),data=ref(root+128,count*12,2);
     check(count===w(root+138)&&count<=n);
     for(let j=0;j<count;j++){
       const at=data+12*j,row=rows[w(at+2)];
       check(row&&w(at+4)===row.bone&&!changed.has(row.bone));
       damage.push({at,row});
     }
   }else check(!u(160));
   const table=new Uint8Array(d.buffer,d.byteOffset+parts,n*112),original=table.slice();
   for(const row of rows){
     const {i,bone,to,children,start,end,leader,childStart}=row,id=dest[i],p=parts+112*id;
     table.set(original.subarray(112*i,112*(i+1)),112*id);
     word(p+8,next(bone));word(p+12,childStart);word(p+14,i?dest[to]:none);
     word(p+16,children.length);word(p+96,dest[leader]);
     for(let s=start;s<end;s++)word(links+80*s+72,id);
   }
   for(const {at,row} of damage){
     word(at+2,dest[row.i]);word(at+4,next(row.bone));
   }
   for(let i=0;i<n;i++){
     const p=parts+112*i,row=rows[sequence[i]];
     check(order[w(p+8)]===row.bone&&w(parts+112*w(p+96)+96)===w(p+96));
     for(let j=0;j<w(p+16);j++)check(w(parts+112*(w(p+12)+j)+14)===i);
     for(let s=w(p+18);s<w(p+20);s++)check(w(links+80*s+72)===i);
   }
   for(const {at} of damage)check(w(parts+112*w(at+2)+8)===w(at+4));
 }
 C.platePhysics={relink};
})();
