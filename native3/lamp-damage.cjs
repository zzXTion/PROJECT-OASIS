'use strict';
// A directly mounted strip can follow a body grid. A child of a detachable
// lamp case must instead inherit that case's transform, including its lens.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const panel=/^(?:bonnet|boot|bumper_[fr]|wing_[lr][fr]|mirror_[lr])$/;
const moving=/^(?:bonnet|boot|mirror_[lr])$/;
// Keep all channels of a selection on one moving panel. Only promote a
// chassis fallback if every patch has a single, unambiguous physical owner.
function mounts(lamps,damage){
  for(const [name,r] of Object.entries(lamps.ribbon??{})){
    if(r.emitter!=='tube'||lamps.parents[name]!=='chassis')continue;
    const ids=new Set(lamps.areas?.[name]?.selection.patches.flatMap(p=>p.parts.map(row=>row.id))??
      [lamps.surfaces[name]]);
    const links=new Set(),seen=new Set();
    if(ids.has(undefined))continue;
    for(const part of damage.parts)for(const key of [part.id,part.originId])if(ids.has(key)){
      seen.add(key);links.add(part.link);
    }
    const [parent]=links;
    if(seen.size!==ids.size||links.size!==1||!panel.test(parent)||!damage.children.some(p=>p.name===parent))continue;
    lamps.parents[name]=parent;
    for(const [k,v] of Object.entries(lamps.sideIndicators??{}))if(v.origin===name)lamps.parents[k]=parent;
  }
}
function attach(plan,grid,lamps,encode){
  for(const [name,r] of Object.entries(lamps?.ribbon??{})){
    const parent=lamps.parents[name];
    if(r.emitter!=='tube'||parent!=='chassis'&&!panel.test(parent))continue;
    const f=lamps.fills[name],parts=[f,f.tube.walls],list=[name];
    if(lamps.lenses?.[name]){parts.push(f.tube.cover);list.push(lamps.lenses[name])}
    const owners=list.map(k=>plan.owners.find(o=>o.name===k));
    assert(owners.every(o=>o&&o.meshes.length===0)&&plan.owners[owners[0].parent]?.name===parent&&
      (owners.length===1||owners[1].parent===owners[0].bone),'invalid lamp tube hierarchy');
    const body=grid.mapping[owners[0].parent];
    // Never expand the parent cage or clamp an exposed corner into it.
    // A projected strip outside the grid remains a rigid assembly.
    const fits=body&&owners.every(o=>encode(body,o.position,true))&&parts.every(({positions:p})=>{
      for(let i=0;i<p.length;i+=3)if(!encode(body,[p[i],p[i+1],p[i+2]],true))return false;
      return true;
    });
    for(const o of owners){
      o.rigid=!fits;
      o.tubeFlags=(fits?1:512)|(moving.test(parent)?2:0);
      if(!fits)continue;
      o.sharedTube=true;
      grid.mapping[o.bone]=body;
      grid.linkage[o.bone]=body;
    }
  }
}
// Resolve the actual compact mapping once from the base ZFT. Never trust a
// report to supply the cell coordinates or the identity of a rigid socket.
function verify({gpu,levels,buffer},bones,groups,lamps){
  const targets=new Map(),mesh=V.compiler._drawable;
  for(const [name,r] of Object.entries(lamps?.ribbon??{})){
    if(r.emitter!=='tube')continue;
    const index=bones.findIndex(b=>b.name===name),g=groups?.[index];
    assert(groups&&index>0&&(!g||g===groups[bones[index].parent]),'wrong tube deformation owner');
    targets.set(index,g);
    if(lamps.lenses?.[name]){
      const lens=bones.findIndex(b=>b.name===lamps.lenses[name]);
      assert(lens>0&&bones[lens].parent===index&&groups[lens]===g,'detached tube glazing');
      targets.set(lens,g);
    }
  }
  if(!targets.size)return;
  const reader=V.compiler.hinges.reader(buffer,bones.length);
  const {u,w,ref}=reader;
  if(u(160)){
    const anchors=ref(ref(160,336)+32,48*bones.length);
    const compact=ref(ref(232,208)+32,8*bones.length);
    for(const [id,group] of targets){
      const start=anchors+48*id,c=compact+8*id;
      const lamp=bones[id].lampLens?bones[id].parent:id;
      const expected=(group?1:512)|(moving.test(bones[bones[lamp].parent].name)?2:0);
      assert(w(start)===expected&&w(start+4)===w(c)&&w(start+6)===65535&&w(c+4)===65535&&
        (group?group.cells[w(start+8)-group.first]:w(start+8)===65535),'wrong tube damage anchor '+bones[id].name);
    }
  }
  for(const draws of levels)for(const draw of draws){
    const {vb}=draw,f=vb.fields,id=gpu.getUint16(f[8].offset,true);
    if(!targets.has(id))continue;
    const group=targets.get(id),pos=V.native._preview.geometry(gpu,vb).positions;
    const seen=new Uint8Array(vb.n);
    for(const i of V.native.fragment.indices(gpu,draw)){
      if(seen[i])continue;
      seen[i]=1;
      const at=f[17].offset+8*i,cell=gpu.getUint16(at,true);
      const s=gpu.getUint16(at+2,true),t=gpu.getUint16(at+4,true),z=gpu.getUint16(at+6,true);
      const x=pos[3*i],y=-pos[3*i+2],h=pos[3*i+1];
      if(!group){
        assert(cell===(0x8000|id)&&Math.hypot((s/65535-.5)*8-x,(t/65535-.5)*8-y,
          (z/65535-.5)*8-h)<.00026,'invalid rigid lamp tube binding');
      }else{
        const record=group.cells[cell-group.first];
        assert(record&&mesh.cageError(record,x,y,h,s,t,z)<.00025,'invalid body lamp tube binding');
      }
    }
  }
}
module.exports={mounts,attach,verify};
