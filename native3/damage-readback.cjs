'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),mesh=V.compiler._drawable;
// A new local grid is useful only when the final indexed surface actually
// follows it. Inspect the serialized channels in each LOD against base cells.
function verify({levels,gpu},bones,parts,physics,groups,level){
  if(level==='base'){
    const s=physics.damageSolver;
    assert(s?.solver&&s.points===72&&s.cells===30&&s.bends===22,'incomplete chassis solver');
  }
  assert(Array.isArray(parts)&&parts.length===physics.damageParts.length,'damage part report mismatch');
  const byBone=new Map();
  for(const {name,role,parent,ids,triangles} of parts){
    const index=bones.findIndex(b=>b.name===name),row=physics.damageParts.find(p=>p.name===name);
    assert(index>0&&!byBone.has(index)&&row&&row.role===role&&row.parent===parent&&
      row.slots>0&&Array.isArray(ids)&&ids.length>0&&triangles>=ids.length,'invalid damage part '+name);
    if(level==='base'&&row.solver!=null){
      const panel=physics.damageSolver.panels?.[row.solver-1];
      assert(panel?.bone===index&&panel.role===role&&panel.attachments>0,'missing panel anchors '+name);
    }
    byBone.set(index,{name,triangles});
  }
  return levels.map(draws=>{
    const counts={};let maxErrorMm=0;
    // Untagged packages predate the chassis report. Keep their original
    // readback shape. New packages check the main body even on source
    // textures and on models without detachable panels or paint regions.
    const chassis=physics.damageTag?{name:'chassis',triangles:0,vertices:0,cells:0,maxErrorMm:0}:null;
    const touched=new Set();
    for(const draw of draws){
      const {vb}=draw,joint=vb.fields[8],bind=vb.fields[17],bone=gpu.getUint16(joint.offset,true);
      const part=bone===0?chassis:byBone.get(bone);
      if(!part)continue;
      assert(joint.width===2&&bind?.width===8&&groups,'missing base damage mapping');
      mesh.verifyClusters(gpu,draw,bone);
      const group=groups[bone],v=V.native._preview.geometry(gpu,vb).positions;
      const indices=V.native.fragment.indices(gpu,draw),seen=new Uint8Array(vb.n);
      if(!bone){
        assert(group?.first===0&&group.cells.length===30,'missing chassis deformation grid');
        chassis.triangles+=indices.length/3;
      }else counts[part.name]=(counts[part.name]||0)+indices.length/3;
      for(const i of indices){
        if(seen[i])continue;
        seen[i]=1;
        const at=bind.offset+8*i,cell=gpu.getUint16(at,true);
        assert(gpu.getUint16(joint.offset+2*i,true)===bone,'mixed panel joints');
        if(!group){assert.equal(cell,0x8000|bone,'foreign rigid attachment');continue}
        const record=group.cells[cell-group.first];
        assert(record,'foreign panel cell '+part.name);
        const error=mesh.cageError(record,v[3*i],-v[3*i+2],v[3*i+1],
          gpu.getUint16(at+2,true),gpu.getUint16(at+4,true),gpu.getUint16(at+6,true));
        assert(error<.00025,'panel coordinate mismatch '+part.name);
        if(!bone){
          touched.add(cell);chassis.vertices++;
          chassis.maxErrorMm=Math.max(chassis.maxErrorMm,error*1000);
        }else maxErrorMm=Math.max(maxErrorMm,error*1000);
      }
    }
    for(const p of byBone.values())assert(counts[p.name]>0,'missing visible panel '+p.name);
    if(chassis){
      chassis.cells=touched.size;
      assert(chassis.cells&&chassis.triangles>0,'missing visible chassis');
    }
    return {counts,maxErrorMm,...(chassis?{chassis}:{})};
  });
}
module.exports={verify};
