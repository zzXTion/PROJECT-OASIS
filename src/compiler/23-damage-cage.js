// The full damage table belongs to the base ZFT. The compact table selects the
// group used by a bone's mesh, which can differ from its hinge anchor group.
// Never infer the side of a door, or a cell ID, from a different vehicle.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,M=C._drawable,{check}=M;
 const axis=[0,1,2],NONE=65535;
 function cage(buffer,rig){
   const cpu=new DataView(buffer,16,new DataView(buffer).getUint32(8,true)-6);
   const u=i=>cpu.getUint32(i,true),w=i=>cpu.getUint16(i,true);
   function ref(at,n,align=8){
     const p=u(at)-0x50000000;
     check(!u(at+4)&&p>=0&&!(p%align)&&p+n<=cpu.byteLength,'车损表超出底车资源范围。');
     return p;
   }
   function table(at,width){
     const n=w(at+8);
     check(n&&w(at+10)>=n,'车损记录数不正确。');
     return {n,at:ref(at,n*width,width===22||width===8?2:4)};
   }
   const root=ref(160,112),compact=ref(232,48);
   const bones=table(root+32,48),map=table(compact+32,8);
   const regions=table(root+48,22),points=table(root+64,12),rows=table(root+96,32);
   check(bones.n===rig.count&&map.n===rig.count&&rows.n<=32768,'车损表与骨架不兼容。');
   const cells=new Array(rows.n),groups=[];
   for(let i=0;i<regions.n;i++){
     const g=regions.at+22*i,size=w(g+4),offset=w(g+6),n=w(g+8),first=w(g+10);
     check(n&&n<=128&&first+n<=rows.n&&offset+size<=points.n,'车损区域索引越界。');
     const group={first,cells:[]};
     for(let id=first;id<first+n;id++){
       check(!cells[id],'车损区域重叠。');
       const corners=[],nodes=[];
       for(let j=0;j<8;j++){
         const k=w(rows.at+32*id+2*j);
         check(k>=offset&&k<offset+size,'车损单元跨越其他区域。');
         nodes.push(k);
         const v=axis.map(a=>cpu.getFloat32(points.at+12*k+4*a,true));
         check(v.every(x=>Math.abs(x)<100),'车损单元坐标无效。');
         corners.push(v);
       }
       const lo=axis.map(k=>Math.min(...corners.map(p=>p[k])));
       const hi=axis.map(k=>Math.max(...corners.map(p=>p[k])));
       // Expand the trilinear basis once. Corner index is 4*x + 2*y + z.
       const coeff=axis.map(k=>{
         const [a,b,c,d,e,f,g,h]=corners.map(p=>p[k]);
         return [a,e-a,c-a,b-a,g-e-c+a,f-e-b+a,d-c-b+a,h-g-f-d+e+c+b-a];
       });
       cells[id]={id,lo,hi,coeff,corners,nodes};
       group.cells.push(cells[id]);
     }
     groups.push(group);
   }
   const byBone=rig.bones.map(({index,parent})=>{
     const a=bones.at+48*index,b=map.at+8*index,g=w(b),first=w(b+2);
     check(w(a+2)===(parent&NONE)&&w(b+6)===(parent&NONE),'车损关节父级与底车骨架不一致。');
     if(g===NONE&&first===NONE)return null;
     check(g<groups.length&&groups[g].first===first,'车损关节引用了其他区域。');
     return groups[g];
   });
   return {cells,byBone};
 }
 // Independent decode from the eight corners, without the inverse solver.
 function error(cell,x,y,z,s,t,u){
   s/=65535;t/=65535;u/=65535;
   for(let i=0;i<8;i++){
     const c=cell.corners[i],w=(i&4?s:1-s)*(i&2?t:1-t)*(i&1?u:1-u);
     x-=w*c[0];y-=w*c[1];z-=w*c[2];
   }
   return Math.hypot(x,y,z);
 }
 function evidence({gpu,draws},data,seen){
   for(const {vb} of draws){
     const f=vb.fields[8],w=vb.fields[17];
     if(![1,2].includes(f?.width)||w?.width!==8||w.format!==66)continue;
     let p;
     for(let i=0;i<vb.n;i++){
       const at=w.offset+8*i,cell=gpu.getUint16(at,true);
       if(cell>=32768)continue;
       const joint=f.width===2?gpu.getUint16(f.offset+2*i,true):gpu.getUint8(f.offset+i);
       const group=data.byBone[joint];
       check(group&&cell>=group.first&&cell<group.first+group.cells.length,'底车顶点与车损关节区域不一致。');
       const s=gpu.getUint16(at+2,true),t=gpu.getUint16(at+4,true),u=gpu.getUint16(at+6,true);
       if(seen.has(joint)&&seen.get(joint).has(cell)||!s||!t||!u||s===NONE||t===NONE||u===NONE)continue;
       p??=V.native._preview.geometry(gpu,vb).positions;
       // Clipped stock points on a cage boundary can intentionally lie away
       // from the shell. Only an interior sample can certify the cell.
       if(error(data.cells[cell],p[i*3],-p[3*i+2],p[3*i+1],s,t,u)>.0001)continue;
       if(!seen.has(joint))seen.set(joint,new Set());
       seen.get(joint).add(cell);
     }
   }
 }
 async function prepare(files){
   const list=Array.from(files),ids=new Set(),seen=new Map();
   check(list.length===3,'车损需要同一底车的三档文件。');
   const inputs=await Promise.all(list.map(async file=>V.native.fragment.layout(await file.arrayBuffer())));
   const bases=inputs.filter(i=>new DataView(i.buffer,16).getUint32(160,true));
   check(bases.length===1,'三档底车中没有唯一的基础车损表。');
   const rig=C.readRig(bases[0].buffer),data=cage(bases[0].buffer,rig);
   for(const input of inputs){
     const actual=C.readRig(input.buffer);
     check(actual.count===rig.count&&actual.bones.every((b,i)=>b.name===rig.bones[i].name&&
       b.parent===rig.bones[i].parent&&b.world.every((v,j)=>Math.abs(v-rig.bones[i].world[j])<.00002)),
       '三档车损骨架或初始位置不一致。');
     ids.add(V.native._preview.sourceId(input.buffer));
     evidence(input,data,seen);
   }
   check(ids.size===3&&seen.size,'未能核对底车的三档车损坐标。');
   // Cells with no interior vertices can still be valid (e.g. the central
   // volume of a body). Use the entire compact group only for witnessed bones.
   return {...data,rig,seen,ids};
 }
 Object.assign(M,{cage,cageError:error});
 C.damage={prepare};
})();
