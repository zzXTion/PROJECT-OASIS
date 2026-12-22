// A second pass over all finished draws, including copies after hinge and
// steering edits. Do not trust counts or rely on a successful CPU write.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,M=C._drawable,{check}=M;
 const receipts=new WeakMap();
 function inspect(input,parts,data,stats){
   const {buffer,gpu,levels}=input;
   const base=new DataView(buffer,16).getUint32(160,true);
   const {byBone,cells}=base?M.cage(buffer,data.rig):data;
   for(const level of levels){
     let active=0;
     check(level.length===parts.length,'成品车损绘制组数量不符。');
     for(const [i,draw] of level.entries()){
       const part=parts[i],{bone,bind}=part,{vb}=draw,joint=vb.fields[8],f=vb.fields[17];
       check([1,2].includes(joint?.width)&&f?.width===8&&vb.n===part.positions.length/3,'成品车损顶点或通道不符。');
       const group=byBone[bone],limit=M.edgeLimit(data.rig,part);
       const direct=M.damageLimit(data.rig.bones[bone].name,part);
       const neighbors=part.lampU&&part.lampName===data.rig.bones[bone].name?M.lampNeighbors(data,bone):[];
       const p=bind?V.native._preview.geometry(gpu,vb).positions:null;
       for(let v=0;v<vb.n;v++){
         const b=joint.width===2?gpu.getUint16(joint.offset+2*v,true):gpu.getUint8(joint.offset+v);
         const at=f.offset+8*v,id=gpu.getUint16(at,true);
         check(b===bone&&id===(bind?bind[4*v]:0x8000|b),'成品车损与关节不一致。');
         for(let k=0;k<3;k++){
           const expected=bind?bind[4*v+1+k]:Math.round((part.positions[3*v+k]/8+.5)*65535);
           check(gpu.getUint16(at+2+2*k,true)===expected,'成品车损坐标不一致。');
         }
         if(id>=32768){check(id===(0x8000|bone),'成品刚性关节不一致。');continue}
         check(limit&&group&&id>=group.first&&id<group.first+group.cells.length,'成品车损越过分件边界。');
         let max=limit;
         if((part.role==='车灯'||part.role==='玻璃')&&!data.seen.get(bone)?.has(id)){
           check(neighbors.some(c=>c.id===id),'成品灯具或玻璃借用了其他分件的车损单元。');
           max=M.neighborLimit;
         }
         const err=M.cageError(cells[id],p[3*v],-p[3*v+2],p[3*v+1],gpu.getUint16(at+2,true),
           gpu.getUint16(at+4,true),gpu.getUint16(at+6,true));
         check(err<=max+.000065,'成品车损坐标超出拟合范围。');
         if(err>direct+.000065){
           const ends=[2,4,6].some(k=>{const q=gpu.getUint16(at+k,true);return q===0||q===65535});
           check(ends,'成品车损坐标超出拟合范围。');
         }
         active++;
       }
       if(!bind)continue;
       const ix=V.native.fragment.indices(gpu,draw);
       for(let k=0;k<ix.length;k+=3){
         const mode=bind[ix[k]*4]>>>15;
         check(mode===(bind[ix[k+1]*4]>>>15)&&mode===(bind[ix[k+2]*4]>>>15),'同一三角面混入了刚性与变形顶点。');
       }
     }
     check(active===stats.assigned,'成品可变形顶点数量不符。');
   }
   const panes=M.verifyGlass?.(input,parts)||0;
   return {...stats,panes,glass:new Set(parts.filter(p=>p.role==='玻璃').map(p=>p.bone)).size};
 }
 function bind(data,input,parts){
   check(data.ids?.has(V.native._preview.sourceId(input.buffer)),'当前车损数据与底车不匹配。');
   const stats=M.fitDamage(data,parts);
   return {confirm(output,sections){
     const report=inspect(output,parts,data,stats);
     receipts.set(sections,{parts,data,stats});
     return report;
   }};
 }
 function verify(input,sections){
   const r=receipts.get(sections);
   if(!r)return false;
   inspect(input,r.parts,r.data,r.stats);
   return true;
 }
 Object.assign(C.damage,{bind,verify,forget:sections=>receipts.delete(sections)});
})();
