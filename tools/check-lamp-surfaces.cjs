'use strict';
// Standalone audit of a completed zip. Run:
//   node tools/check-lamp-surfaces.cjs path/to/built.zip [--json]
// No installed profile, game, assembly, report metadata or extension writer is loaded.
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {unzipSync}=require('../vendor/fflate-0.8.2.js');
require('../src/native/01-fragment.js');
const {layout,indices}=globalThis.VW.native.fragment;
const hex=n=>n.toString(16).padStart(8,'0'),round=x=>Math.round(x*1e4)/1e4;
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const dynamic=0x03b27476,low=0x476ac73a,strip=0x29648098;


// 24/24/16-bit packed positions. Area is invariant under the axis
// permutation and translation, so use the three strides without offsets.
function positions(gpu,{n,fields:f,off}){
  assert(f[0].width===8&&f[0].format===66&&gpu.getUint32(off+108,true)<3,'position format');
  const steps=[0,1,2].map(i=>gpu.getFloat32(off+112+4*i,true));
  assert(steps.every(x=>Number.isFinite(x)&&x>0),'position scales');
  const p=new Float64Array(3*n);
  for(let i=0;i<n;i++){
    const ptr=f[0].offset+8*i,a=gpu.getUint32(ptr,true),b=gpu.getUint32(ptr+4,true);
    p[3*i]=(a>>>8)*steps[0];
    p[3*i+1]=((a&255)|((b&65535)<<8))*steps[1];
    p[3*i+2]=(b>>>16)*steps[2];
  }
  return p;
}
function measure(p,a,b,c){
  const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
  const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
  return 5e5*Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u);
}
function totals(gpu,levels,names){
  const out=new Map(),classes={};
  for(const [layer,draws] of levels.entries())for(const d of draws){
    // The ordinary body also uses the low-cost shader. The two exterior
    // selectors identify its light sections. Glass and static 5a are omitted.
    if(![dynamic,low,strip].includes(d.effect))continue;
    const f=d.vb.fields,j=f[8];
    assert(j&&[1,2].includes(j.width)&&f[1]?.width===4,'joint / colour channels');
    const joint=i=>j.width===1?gpu.getUint8(j.offset+i):gpu.getUint16(j.offset+2*i,true);
    const active=i=>d.effect===strip||[11,23].includes(gpu.getUint8(f[1].offset+4*i+3));
    const ids=indices(gpu,d);
    if(!ids.some(active))continue;
    const p=positions(gpu,d.vb);
    for(let k=0;k<ids.length;k+=3){
      const a=ids[k],b=ids[k+1],c=ids[k+2],use=active(a);
      assert(active(b)===use&&active(c)===use,'mixed lamp and body selectors within a triangle');
      if(!use)continue;
      const id=joint(a);
      assert(id<names.length&&joint(b)===id&&joint(c)===id,'mixed or out of range lamp bone');
      let row=out.get(id);
      if(!row)out.set(id,row={bone:id,name:names[id],faces:0,materials:{},byLayerMm2:levels.map(()=>0)});
      row.byLayerMm2[layer]+=measure(p,3*a,3*b,3*c);row.faces++;
      const material=hex(d.effect);
      row.materials[material]=(row.materials[material]||0)+1;
      const key=layer+'/'+hex(d.effect);classes[key]=(classes[key]??0)+1;
    }
  }
  for(const row of out.values()){
    row.measuredMm2=row.byLayerMm2.reduce((x,y)=>x+y,0);
    assert(Number.isFinite(row.measuredMm2)&&row.measuredMm2>0,'empty lamp geometry '+row.name);
    row.byLayerMm2=row.byLayerMm2.map(round);
  }
  return {out,classes};
}
function examine(bytes,tier){
  const ab=Uint8Array.from(bytes).buffer,{gpu,levels}=layout(ab);
  assert.equal(levels.length,tier==='mid'?2:1,'unexpected layer count');
  const cpu=Buffer.from(ab,16,gpu.byteOffset-16),u=p=>cpu.readUInt32LE(p),h=p=>cpu.readUInt16LE(p);
  function ptr(at,len){
    const p=u(at)-0x50000000;
    assert(!u(at+4)&&p>=0&&p%8===0&&p+len<=cpu.length,'bad reference at '+at);return p;
  }
  const sk=ptr(ptr(24,32)+24,120),nc=h(sk+108),bones=ptr(sk+40,80*nc);
  assert(nc>0&&nc<=1152&&h(sk+110)===nc,'bone count');
  const names=Array.from({length:nc},(_,i)=>{
    const p=u(bones+i*80+48)-0x50000000,q=cpu.indexOf(0,p);
    assert(p>=0&&q>p&&q-p<=150,'bone name');return cpu.toString('ascii',p,q);
  });
  const {out,classes}=totals(gpu,levels,names);
  const result={tier,sha256:sha(bytes),layers:levels.length,classes,table:null,count:0,
    expected:tier==='base'?0:out.size,measuredMm2:round([...out.values()].reduce((s,r)=>s+r.measuredMm2,0)),
    maxErrorMm2:0,rows:[...out.values()],errors:[]};
  try{
    if(!u(sk+80)&&!u(sk+84)){
      assert(!result.expected,'missing sk+80 area table, expected '+result.expected+' entries');return result;
    }
    assert(tier!=='base','unexpected area table in base');
    const t=ptr(sk+80,184),n=u(t+136),key=u(t+100);
    assert(t>=40&&(t+184)%16===0&&u(t-40)===0x40ccff40&&u(t-36)===1&&
      !cpu.readBigUInt64LE(t-32)&&!cpu.readBigUInt64LE(t-24)&&u(t-16)===1&&u(t-12)===1&&
      !cpu.readBigUInt64LE(t-8),'invalid lamp area owner descriptor');
    result.count=n;result.table=t;result.marker=hex(key);
    assert(n>0&&n<=nc&&t+184+8*n<=cpu.length,'area table count or bounds');
    assert.equal(n,result.expected,'lamp bone count does not match area table');
    assert.equal(ptr(t+88,184+8*n),t,'area table self reference');
    // The marker is opaque. Verify the remaining words, both array
    // declarations, their repeated counts, and every reserved byte.
    const expected={24:1,28:1,32:8,64:1,72:2,76:2,80:40,88:t+0x50000000,
      96:0xffff0001,104:0xdb82b1cc,120:0xdb82b1cc,124:0xffff0018,136:n,140:n,
      144:40,152:0xfae1878f,156:0xffff0017,168:n,172:n,176:8+4*n};
    for(let k=0;k<184;k+=4)if(k!==100)
      assert.equal(u(t+k),expected[k]??0,'area table header +'+k);
    const keys=t+144+u(t+144),areas=t+176+u(t+176),seen=new Set();
    for(let j=0;j<n;j++){
      const id=u(keys+4*j),area=cpu.readFloatLE(areas+4*j)*1e6,row=out.get(id);
      assert(row&&!seen.has(id),'unexpected or duplicate area bone '+id);
      seen.add(id);assert(Number.isFinite(area)&&area>0,'invalid area for '+row.name);
      const err=Math.abs(area-row.measuredMm2);
      result.maxErrorMm2=Math.max(result.maxErrorMm2,round(err));
      row.entry=j;row.storedMm2=round(area);row.errorMm2=round(err);
      // Allow for packed positions after the area was computed.
      if(err>Math.max(.15,row.measuredMm2*.001))
        result.errors.push(row.name+' measured '+round(row.measuredMm2)+' mm², stored '+round(area)+' mm²');
    }
    assert.equal(seen.size,out.size,'incomplete area table');
  }catch(e){result.errors.push(e.message)}
  finally{for(const row of result.rows)row.measuredMm2=round(row.measuredMm2)}
  return result;
}
function audit(file){
  const seen=new Set();let size=0;
  assert(fs.statSync(file).size<=512*1024*1024,'bundle too large');
  const all=unzipSync(fs.readFileSync(file),{filter:e=>{
    if(!/^models\/[a-z0-9_]{1,52}\.zft$/.test(e.name))return false;
    assert(!seen.has(e.name)&&seen.size<3&&e.originalSize>0&&e.originalSize<=128*1024*1024&&
      (size+=e.originalSize)<=384*1024*1024,'invalid or oversized model entry');
    seen.add(e.name);return true;
  }});
  const names=Object.keys(all),hi=names.filter(s=>s.endsWith('_hi.zft')&&all[s.slice(0,-7)+'.zft']);
  assert(names.length===3&&hi.length===1,'expected one base, mid and high model');
  const base=hi[0].slice(0,-7);
  const results=['hi','mid','base'].map(tier=>{
    const name=base+(tier==='base'?'':'_'+tier)+'.zft';
    try{return examine(all[name],tier)}catch(e){return {tier,errors:[e.message]}}
  });
  return {file,model:base.slice(7),pass:results.every(r=>!r.errors.length),results};
}
module.exports={audit,examine};
if(require.main===module)try{
  const args=process.argv.slice(2),json=args.includes('--json'),files=args.filter(s=>s!=='--json');
  assert(files.length===1,'usage: node tools/check-lamp-surfaces.cjs <built.zip> [--json]');
  const result=audit(files[0]);
  if(json)console.log(JSON.stringify(result,null,2));
  else{
    console.log(result.model+' '+(result.pass?'PASS':'FAIL')+' (surface areas in mm²)');
    console.table(result.results.map(({tier,layers,table,marker,count,expected,measuredMm2,maxErrorMm2,errors})=>
      ({tier,layers,table,marker,count,expected,measuredMm2,maxErrorMm2,errors:errors.length})));
    for(const r of result.results)for(const msg of r.errors)console.error(r.tier+': '+msg);
  }
  if(!result.pass)process.exitCode=1;
}catch(e){console.error(e.message);process.exitCode=1}
