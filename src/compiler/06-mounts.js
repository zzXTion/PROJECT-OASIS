// Native track adjustment uses the wheel and its matching spacer. The axle,
// brake and suspension linkages stay on the donor's camber assembly. Only
// terminal exhaust sockets emit effects. Pipe meshes and break joints stay put.
(() => {
 'use strict';
 const C=globalThis.VW.compiler;
 const need=(ok,why)=>{if(!ok)throw Error('轮距与排气 · '+why+'。')};
 const keys=['lf','rf','lr','rr'];
 const emitter=/^exhaust(?:_\d+)?$/;
 const emitters=rig=>(rig?.bones||[]).filter(b=>emitter.test(b.name)&&b.end===b.index+1);
 const pos=b=>b.world.slice(12,15);
 // A tailpipe points along local -Y. Store angles in vehicle coordinates
 // so front-axis conventions and a rotated attachment parent cannot swap sides.
 function orientation(pair,point){
   need(Array.isArray(pair)&&pair.length===2&&Array.from(pair).every(Number.isFinite)&&
     Math.abs(pair[0])<=180&&Math.abs(pair[1])<=90,'排气方向无效');
   const [yaw,pitch]=pair.map(v=>v*Math.PI/180),{sin,cos}=Math;
   const right=[cos(yaw),sin(yaw),0],forward=[-sin(yaw)*cos(pitch),cos(yaw)*cos(pitch),-sin(pitch)];
   const {matrix,cross}=C.hinges.math;
   return matrix([right,forward,cross(right,forward)],point);
 }
 const direction=m=>m.slice(4,7).map(v=>-v);
 const angles=m=>[Math.atan2(-m[4],m[5]),Math.atan2(-m[6],Math.hypot(m[4],m[5]))].map(x=>Math.round(x*180/Math.PI));
 const valid=v=>Array.isArray(v)&&v.length===3&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<=4);
 function prepare(rig,frame,build={}){
   const track={},exhaust={},changes=[],rigid=new Set();
   for(const field of ['track','exhaust']){
     const obj=build[field];
     need(obj===undefined||obj&&typeof obj==='object'&&!Array.isArray(obj),'工程设置格式错误');
   }
   need(Object.keys(build.track||{}).every(k=>k==='front'||k==='rear'),'轮距轴名无效');
   for(const axle of ['front','rear']){
     const v=build.track?.[axle];
     need(v===undefined||Number.isFinite(v)&&Math.abs(v)<=.3,'前、后轮距总调整量应在 ±300 毫米内');
     track[axle]=v||0;
   }
   for(const key of keys){
     const dx=(key[0]==='l'?-.5:.5)*track[key[1]==='f'?'front':'rear'];
     if(!dx)continue;
     for(const prefix of ['wheel_','spacer_wheel_']){
       const node=rig.bones.find(b=>b.name===prefix+key);
       if(!node&&prefix==='spacer_wheel_')continue;
       need(node&&node.end===node.index+1&&
         (rig.bones[node.parent].name==='camber_'+key||prefix==='spacer_wheel_'&&rig.bones[node.parent].name==='spacer_sus_'+key),
         '无法核对轮毂末端关节 '+prefix+key);
       const point=pos(node);
       point[0]+=dx;
       need(valid(point)&&(key[0]==='l'?point[0]<0:point[0]>0),'轮心越过车身中心或超出范围');
       changes.push({node,point,wheel:prefix==='wheel_',dx});
     }
   }
   need(Object.keys(build.exhaustAngles||{}).every(k=>Object.hasOwn(build.exhaust||{},k)),'排气方向无效');
   for(const [name,source] of Object.entries(build.exhaust||{})){
     const node=emitters(rig).find(b=>b.name===name);
     need(node&&/^(?:exhaust_pipe_break(?:_\d+)?|chassis)$/.test(rig.bones[node.parent].name),
       '底车没有对应的排气发射点 '+name+'，请重新选点');
     const point=C.steering.fromSource(frame,source);
     need(valid(point)&&point.every((v,i)=>v>=rig.bounds[i]-.5&&v<=rig.bounds[i+3]+.5),'排气位置超出车身范围');
     exhaust[name]=point;
     const angle=build.exhaustAngles?.[name];
     changes.push({node,point,outlet:true,world:angle===undefined?null:orientation(angle,point)});
   }
   return {track,exhaust,changes,rigid,enabled:!!changes.length};
 }
 // Solve in the emitter's original deformation group only. A point outside
 // the group can use the donor format's rigid child mode, retaining the parent.
 function project(cell,point,seed){
   const words=C.hinges.locate(cell.corners,point,seed);
   if(words&&C._drawable.cageError(cell,...point,...words)<=.00005)return [cell.id,...words];
 }
 function damage(r,rig,level,changes,write,rigid){
   const {near,transform}=C.hinges.math,{ref,u,w,word,vec,set}=r;
   if(level!=='base'){
     need((level==='hi'||level==='mid')&&!u(160)&&!u(164)&&!u(232)&&!u(236),'中近景含未识别车损表');
     return;
   }
   function rows(field,stride){
     const at=ref(field,48)+32;
     need(w(at+8)===rig.count&&w(at+10)>=rig.count,'车损表长度异常');
     return ref(at,stride*rig.count,2);
   }
   const full=rows(160,48),compact=rows(232,8);
   let cage;
   for(const {node,point,outlet,world} of changes){
     const {index:i,parent,name}=node,a=full+48*i,b=compact+8*i,current=rig.bones[i];
     need(w(a+2)===parent&&w(b+6)===parent&&near(transform(vec(a+32,4),vec(a+16)),current.world,.00004),
       name+' 的车损父级或静止姿态不符');
     const flags=w(a),id=w(a+8),uvw=[10,12,14].map(j=>w(a+j));
     if(id===65535){
       need([512,514].includes(flags)&&[4,6].every(k=>w(a+k)===65535)&&
         [0,2,4].every(k=>w(b+k)===65535)&&uvw.every(x=>!x),name+' 的刚性记录无效');
       if(outlet)rigid.add(name);
     }else{
       need(outlet&&[1,3].includes(flags)&&w(a+4)===w(b),'未知的排气变形关节');
       cage??=C._drawable.cage(r.buffer,rig);
       const group=cage.byBone[i],cell=cage.cells[id];
       need(group?.cells.includes(cell)&&C._drawable.cageError(cell,...pos(current),...uvw)<.00008,
         name+' 原有车损锚点无法复原');
       if(write){
         const seed=uvw.map(x=>x/65535);
         let result=project(cell,point,seed);
         for(const c of group.cells)if(!result&&c!==cell)result=project(c,point,seed);
         if(!result){
           // 512 = rigid. The 2 flag is preserved on detachable descendants.
           word(a,512|(flags&2));word(a+4,65535);word(a+6,65535);
           for(const k of [0,2,4])word(b+k,65535);
           result=[65535,0,0,0];
           rigid.add(name);
         }
         result.forEach((v,j)=>word(a+8+j*2,v));
       }
     }
     if(write){
       set(a+16,point);
       if(world)set(a+32,C.hinges.math.quat(world,vec(a+32,4)));
     }
   }
 }
 // A wheel has a dedicated cylinder. Refit both its broad-phase leaf and all
 // ancestor unions. If it leaves the quantizer, widen only X and conservatively
 // re-encode every unchanged leaf in the new scale, with the same slot order.
 function refit(r,comp,slots,moves,write){
   const {d,ref,vec,set,u}=r;
   const tree=ref(comp+160,96),n=u(tree+88),first=ref(tree+80,16*n);
   need(n===2*slots-1&&n<=u(tree+92),'不支持此碰撞树结构');
   const origin=vec(tree+32),step=vec(tree+64),scale=vec(tree+48),lo=vec(tree),hi=vec(tree+16);
   const {near,xyz}=C.hinges.math;
   const extent=Math.hypot(...hi.map((x,i)=>x-origin[i]));
   need(near(lo,vec(comp+48))&&near(hi,vec(comp+32))&&near(origin,vec(comp+64))&&
     Math.abs(extent-vec(comp+20,1)[0])<.00001&&
     xyz.every(i=>step[i]>0&&Math.abs(step[i]*scale[i]-1)<.00001&&
       Math.abs(hi[i]-origin[i]-32767*step[i])<.00001&&Math.abs(lo[i]-origin[i]+32767*step[i])<.00001),
     '碰撞树量化范围无效');
   const nodes=new Int16Array(d.buffer,d.byteOffset+first,8*n);
   const leaves=new Map(),parents=[];
   const union=(j,a,b)=>(j<3?Math.min:Math.max)(a,b);
   function walk(i,depth){
     const a=8*i,span=nodes[a+6],count=nodes[a+7];
     need(i<n&&depth<64&&xyz.every(j=>nodes[a+j]<=nodes[a+j+3]),'碰撞树边界无效');
     if(count){
       need(count===1&&span>=0&&span<slots&&!leaves.has(span),'碰撞树叶节点重复或错位');
       leaves.set(span,a);
       return i+1;
     }
     const l=i+1,h=walk(l,depth+1),next=walk(h,depth+1);
     need(next===i+span,'碰撞子树跨度错误');
     for(let j=0;j<6;j++)need(nodes[a+j]===union(j,nodes[8*l+j],nodes[8*h+j]),'碰撞子树范围错误');
     parents.push([a,8*l,8*h]);
     return next;
   }
   need(walk(0,0)===n&&leaves.size===slots,'碰撞树缺失部件');
   let radius=32767*step[0];
   for(const [slot,box] of moves){
     const a=leaves.get(slot);
     for(let j=0;j<6;j++){
       const v=(box[j]-origin[j%3])/step[j%3];
       need(j<3?v>=nodes[a+j]-1.1:v<=nodes[a+j]+1.1,'车轮碰撞与原有边界不一致');
     }
     if(write){
       box[0]+=box.dx;box[3]+=box.dx;
       radius=Math.max(radius,origin[0]-box[0],box[3]-origin[0]);
     }
   }
   if(!write)return;
   const prior=step[0];
   if(radius>32767*prior){
     radius+=.0002;
     lo[0]=Math.fround(origin[0]-radius);hi[0]=Math.fround(origin[0]+radius);
     step[0]=Math.fround(radius/32767);
     for(const p of [comp+48,tree])set(p,[lo[0]]);
     for(const p of [comp+32,tree+16])set(p,[hi[0]]);
     set(comp+20,[Math.hypot(...hi.map((v,i)=>v-origin[i]))]);
     set(tree+48,[32767/radius]);set(tree+64,[step[0]]);
   }
   for(const [slot,a] of leaves){
     const box=moves.get(slot);
     if(!box&&prior===step[0])continue;
     for(const j of [0,3]){
       const at=a+j,v=box?box[j]-origin[0]:nodes[at]*prior;
       const q=(j?Math.ceil:Math.floor)(v/step[0]);
       need(q>=-32768&&q<=32767,'车轮超出碰撞量化范围');
       nodes[at]=q;
     }
   }
   for(const [a,l,h] of parents)for(const j of [0,3])nodes[a+j]=union(j,nodes[l+j],nodes[h+j]);
 }
 function physical(r,rig,changes,write){
   const {w,ref,u,d,mat,vec,set}=r,{near,mul,transform}=C.hinges.math;
   const n=w(52),slots=w(54);
   need(n>0&&n<=2048&&slots>0&&slots<=4096,'物理部件计数异常');
   const parts=ref(32,8+112*n)+8,links=ref(40,80*slots);
   const comp=ref(ref(16,40)+32,168),shapes=ref(comp+112,8*slots),table=ref(comp+120,64*slots);
   need(parts>=16&&u(parts-16)===n&&w(comp+152)===slots&&w(comp+154)===slots&&table===ref(comp+128,64*slots),
     '碰撞姿态表不匹配');
   const moves=new Map();
   for(const {node,wheel,dx} of changes){
     const {index,name}=node;
     let found=false;
     for(let i=0;i<n;i++){
       const part=parts+i*112;
       if(w(part+8)!==index)continue;
       const s=w(part+18),link=links+s*80;
       need(wheel&&!found&&s<slots&&w(part+20)===s+1&&u(part)===u(r.bones+index*80+28)&&
         w(link+72)===i&&w(link+74)===s&&!moves.has(s),name+' 对应物理部件不唯一');
       const sh=ref(shapes+s*8,112),xf=table+64*s,m=mat(xf);
       need(sh===ref(link+48,112)&&w(sh+18)===s&&d.getUint8(sh+16)===8&&
         near(mul(transform(vec(link,4),vec(link+16)),rig.bones[index].world),m,.00004),
         name+' 轮心与碰撞位置未对齐');
       const lo=vec(sh+48),hi=vec(sh+32);
       need(lo.every((v,j)=>v<hi[j]),'车轮碰撞盒无效');
       const box=Array.from({length:6},(_,j)=>{
         const axis=j%3,minmax=j<3?Math.min:Math.max;
         let v=m[12+axis];
         for(let k=0;k<3;k++){
           const x=m[4*k+axis];
           v+=minmax(x*lo[k],x*hi[k]);
         }
         return v;
       });
       if(write){
         set(xf+48,[m[12]+dx]);
         box.dx=vec(xf+48,1)[0]-m[12];
       }
       moves.set(s,box);
       found=true;
     }
     need(!wheel||found,'缺少独立车轮碰撞体 '+name);
   }
   if(moves.size)refit(r,comp,slots,moves,write);
 }
 function inspect(buffer,level,plan,write){
   const rig=C.readRig(buffer),r=C.hinges.reader(buffer,rig.count),rigid=new Set();
   const {near,inverse,apply}=C.hinges.math;
   for(const {node,point,world} of plan.changes){
     const {index:i,name,parent}=node,b=rig.bones[i];
     need(b?.name===name&&b.parent===parent&&b.end===i+1&&near((write||!world?node.world:world).slice(0,12),b.world.slice(0,12))&&
       near(pos(b),write?pos(node):point),name+' 的三档骨架或目标位置不一致');
   }
   physical(r,rig,plan.changes,write);
   damage(r,rig,level,plan.changes,write,rigid);
   if(write){
     for(const {node,point,world:pose} of plan.changes){
       const {index:i,parent}=node,local=apply(point,inverse(rig.bones[parent].world));
       if(pose){
         const {mul,quat}=C.hinges.math,at=r.bones+80*i;
         const relative=mul(pose,inverse(rig.bones[parent].world));
         r.set(at,quat(relative,r.vec(at,4)));
         r.set(at+16,local);
         r.writeMat(r.pose+64*i,relative);
         r.writeMat(r.inv+64*i,inverse(pose));
         continue;
       }
       const world=rig.bones[i].world.slice();
       world.splice(12,3,...point);
       // The fourth word of each native matrix row contains other metadata.
       r.set(r.bones+80*i+16,local);
       r.set(r.pose+64*i+48,local);
       r.set(r.inv+64*i+48,inverse(world).slice(12,15));
     }
   }
   return {rig,rigid};
 }
 function verify(buffer,level,plan){
   if(!plan?.enabled)return C.readRig(buffer);
   const {rig,rigid}=inspect(buffer,level,plan,false);
   if(level==='base')need(rigid.size===plan.rigid.size&&[...rigid].every(k=>plan.rigid.has(k)),'排气车损绑定与设置不符');
   return rig;
 }
 function write(buffer,level,plan){
   if(!plan?.enabled)return buffer;
   const out=buffer.slice(0),{rig,rigid}=inspect(out,level,plan,true);
   const after=verify(out,level,{...plan,rigid});
   const moved=new Set(plan.changes.map(c=>c.node.index));
   need(rig.bones.every((b,i)=>moved.has(i)||b.world.every((v,k)=>after.bones[i].world[k]===v)),
     '调整导致其他关节发生位移');
   if(level==='base')plan.rigid=rigid;
   return out;
 }
 C.mounts={emitters,prepare,write,verify,angles,direction,orientation};
})();
