'use strict';
// Read-only. Use the same local stock catalogue and checks as definitions-probe.
// Compare complete records instead of independently voting on each field.
const assert=require('node:assert/strict');
const {parse,withPack}=require('../native3/definitions-probe.cjs');
const V=require('../native3/workshop.cjs');
const {buildDefinitions}=require('../native3/definitions.cjs');
const slots=Object.values(V.cabin.finishes).map(x=>x.selector).filter(k=>k&&k!==11).sort((a,b)=>a-b);
const data=buildDefinitions({id:'cabin_audit',bounds:[-1,-2,-.5,1,2,.5],atlasSurface:true,cabinFinishes:slots});
function row(db,s){
  return Buffer.concat([['3d9aef8b',12],['f5908771',36],['b5feb11f',6]].map(([tag,n])=>{
    const b=db.block(tag).raw;
    assert.equal(b.length,n*256);
    return b.subarray(s*n,s*n+n);
  }));
}
function verify(game){
  const plan=parse(data.stream.subarray(16));
  return withPack((load,ids)=>{
    const cars=ids.map(id=>load('stream',id));
    return slots.map(selector=>{
      const target=row(plan,selector),pool=new Map();
      let candidates=0;
      for(const db of cars){
        const r=row(db,selector);
        if(r.readUInt32LE(0)!==target.readUInt32LE(0)||r.readUInt32LE(12)!==target.readUInt32LE(12))continue;
        const key=r.toString('hex');
        pool.set(key,(pool.get(key)||0)+1);candidates++;
      }
      const matched=pool.get(target.toString('hex'));
      assert(matched>0&&matched===Math.max(...pool.values()),'not a modal stock finish for selector '+selector);
      assert.notEqual(target.readUInt32LE(0),0x25db934e);
      const hex=i=>target.readUInt32LE(i).toString(16).padStart(8,'0');
      return {selector,finish:V.cabin.fromSelector(selector),cars:cars.length,candidates,matched,
        paint:hex(0),surface:hex(12),first:hex(28),second:hex(32),interior:target[52]};
    });
  },game);
}
if(require.main===module)console.table(verify(process.env.VW_GAME));
module.exports={verify};
