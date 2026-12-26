'use strict';
// Audit vehicle display techniques in independently verified stock ZFTs.
// The result contains counts, parameter identities and no model or image data.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const V=require('../native3/workshop.cjs'),{levelsFile,readTier}=require('./build-lamp-library.cjs');
const surface=require('../native3/lamp-led.cjs');
function scan(ab,id,add){
  const {levels,gpu}=V.native.fragment.layout(ab),bones=V.compiler.readRig(ab).bones;
  const b=Buffer.from(ab,16,gpu.byteOffset-16),u=p=>b.readUInt32LE(p),w=p=>b.readUInt16LE(p);
  const ptr=o=>{const p=u(o)-0x50000000;assert(p>0&&p<b.length&&!u(o+4));return p};
  const draw=ptr(24),table=ptr(ptr(draw+16)+16);
  for(const [layer,draws] of levels.entries()){
    const lod=ptr(draw+80+layer*8);
    let index=0;
    for(let j=0;j<w(lod+8);j++){
      const group=ptr(ptr(lod)+8*j),n=w(group+16);
      for(let i=0;i<n;i++,index++){
        const d=draws[index];
        if(d.effect!==surface.effect)continue;
        const mask=ptr(group+40)+144*i;
        assert.equal(w(ptr(group+32)+2*i),d.shader);
        const names=bones.filter((bone,k)=>k&&b[mask+(k>>>3)]&1<<(k&7)).map(x=>x.name).sort();
        const sh=ptr(table+d.shader*8),info=ptr(sh+32),tex=ptr(sh+16),data=ptr(ptr(sh+8));
        const abi=V.vise.hashBytes(b.subarray(info,info+8*(1+w(info+4))));
        assert.equal(abi,surface.abi);
        const key=name=>{
          for(let k=0;k<w(info+4);k++)if(u(info+8+k*8)===name)return u(info+12+k*8);
          throw Error('missing display parameter');
        };
        function sample(name){
          const ref=key(name);assert(!(ref&3));
          const o=tex+8*(ref>>>2&255);
          return u(o)?b.readBigUInt64LE(ptr(ptr(o)+48)+8).toString(16):null;
        }
        const value=key(0x5eebed48);
        assert.equal(value&255,3);assert.equal(value>>>20,4);
        const at=(value>>>8)&4095;
        const gain=b.readFloatLE(data+at);
        const diffuse=sample(0xc8e8c282),emit=sample(0x8e0d63ee);
        const channels=Object.keys(d.vb.fields).join('/');
        const diff=surface.rule.uniforms.flatMap((v,j)=>u(data+4*j)!==v?[[4*j,u(data+4*j)]]:[]);
        const samples=surface.rule.slots.flatMap((v,j)=>{
          if(j===0||j===7)return [];
          const p=tex+8*j;let x=null;
          if(u(p)){const tag=ptr(ptr(p)+48);x=[b.readBigUInt64LE(tag+8).toString(16),u(ptr(tag)+3)]}
          return JSON.stringify(v)===JSON.stringify(x)?[]:[j];
        });
        let neutral=true;
        for(const a of [1,12]){
          const f=d.vb.fields[a];if(f?.width!==4){neutral=false;continue}
          for(let k=0;k<d.vb.n;k++)if(gpu.getUint32(f.offset+4*k,true)!==0xffffffff)neutral=false;
        }
        add({id,index,layer,owner:names.join('/')||'chassis',abi,channels,neutral,
          render:[u(sh+24),w(sh+56),w(sh+58),u(sh+60)],gain,at,diffuse,emit,diff,samples});
      }
    }
    assert.equal(index,draws.length);
  }
}
function survey(game){
  const file=levelsFile(game),ids=Object.keys(V.compiler.lampIndex.cars).sort(),rows=[],skipped=[];
  try{
    for (const id of ids){
      let ab;
      try{ab=readTier(file,id,2)}
      catch(e){
        // A stock index checksum mismatch is never accepted as evidence.
        if(!e.message.includes('block mismatch'))throw e;
        skipped.push(id);continue;
      }
      scan(ab,id,row=>rows.push(row));
    }
  }finally{file.close()}
  const cars=r=>new Set(r.map(q=>q.id)).size;
  const counts=(r,key)=>Object.fromEntries(Object.entries(Object.groupBy(r,key)).map(([k,a])=>[k,a.length]).sort((a,b)=>b[1]-a[1]));
  const summary={expected:ids.length,verified:ids.length-skipped.length,skipped,effect:surface.effect.toString(16),
    cars:cars(rows),draws:rows.length,owners:counts(rows,r=>r.owner),channelLayouts:counts(rows,r=>r.channels)};
  for(const n of ['interior','dials']){
    const r=rows.filter(row=>row.owner===n),equal=r.filter(x=>x.diffuse&&x.diffuse===x.emit).length;
    summary[n]={draws:r.length,cars:cars(r),equalSamplers:equal,allWhite:r.filter(x=>x.neutral).length,
      gains:counts(r,x=>x.gain),states:counts(r,x=>x.render),samplerDifferences:counts(r,x=>JSON.stringify(x.samples)),
      uniformDifferences:counts(r,x=>JSON.stringify(x.diff)),examples:r.slice(0,2)};
  }
  return summary;
}
if(require.main===module){
  const report=survey(process.env.VW_GAME);
  const out=path.resolve(__dirname,'../local/qa-125/display');
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'audit.json'),JSON.stringify(report,null,2)+'\n');
  const {interior,dials}=report;
  console.log(report.expected,report.verified,report.skipped,report.cars,report.draws);
  for (const r of [interior,dials])console.log(r.cars,r.draws,r.equalSamplers,r.allWhite,r.states,r.gains);
}
module.exports={scan,survey};
