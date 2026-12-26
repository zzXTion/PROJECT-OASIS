'use strict';
// Reconstruct the measured interior reference index from the installed game.
// This build-only reader stores material metadata, IDs and sampling statistics.
// No geometry, image payloads, per-vertex arrays or archive offsets are emitted.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const V=require('../native3/workshop.cjs'),F=V.native.fragment;
const {withPack,hashId,hx,metaKey,hash}=require('../native3/definitions-probe.cjs');
const {record,catalogues}=require('./derive-cabin-recipes.cjs');
const {levelsFile,readTier}=require('./build-lamp-library.cjs');
const {table,catalogue,top}=require('./cabin-texture-study.cjs');
const lamp=require('../native3/lamp-finishes.cjs');
const recipes=require('../native3/cabin-recipes.json');
const {paint}=require('../native3/effects.json');
const output=path.join(__dirname,'../native3/interior-library.json');
const FULL=0x4aa38282,LOW=0x476ac73a;
const families=[FULL,0x469ebe36,0x4d2b05e7];
const supported=new Set(['leather','plastic','fabric','carbon','metal','rubber'].map(name=>V.cabin.finishes[name].selector));
const shared=new Set(['carbon','metal','rubber'].map(name=>V.cabin.finishes[name].selector));
const CONTROL=['791610a0630895eb',0xf557773d],WHITE=['e2a94fec5fcbceb5',0xece40a20],DUMMY='5d7a3a87cc19967d';
const equal=(a,b)=>a&&b&&a[0]===b[0]&&a[1]===b[1];
// Reproduce the neutral fallback definition in definitions.cjs, then let
// the actual lamp writer stamp its two words. Compare the entire 54 bytes.
function lampRecipe(){
  const paints=Buffer.alloc(256*12),surfaces=Buffer.alloc(256*36);
  const selector=V.cabin.finishes.rubber.selector;
  const p=paints.subarray(12*selector,12*selector+12),s=surfaces.subarray(36*selector,36*selector+36);
  [0x2a13d29a,0xbbe2b9fd,0xe4df46d5].forEach((v,i)=>p.writeUInt32LE(v,4*i));
  [0x5bc39423,0x3c003c00,0x3c003c00,0x44d6c4d9,0x1086d3d7,0x1086d3d7,0x8f727655,0x8f727655,0]
    .forEach((v,i)=>s.writeUInt32LE(v,4*i));
  lamp.write(paints,surfaces,[selector]);
  const data=Buffer.concat([p,s,Buffer.alloc(6)]).toString('hex');
  const compatible=recipes.slots[selector].recipes.flatMap((q,i)=>q.record===data?[i]:[]);
  assert.deepEqual(compatible,[1],'lamp and material records differ');
  return compatible[0];
}
const integer=(x)=>Number.isSafeInteger(x)&&x>=0;
const round=x=>Number(x.toFixed(9));
const stockKeys=Buffer.alloc(paint.keys.length*4);
paint.keys.forEach((x,i)=>stockKeys.writeUInt32LE(x,4*i));
const layoutHash=V.vise.hashBytes(stockKeys);
assert.equal(layoutHash,'d85ed935e93800c8');

// Read both words of every reference, including null entries. Validate the
// complete field table before comparing the two paint layers and their normals.
function inspect(ab,gpu,shader,effect){
  const b=Buffer.from(ab,16,gpu.byteOffset-16),u=o=>b.readUInt32LE(o);
  const ptr=(o,size)=>{
    const n=u(o)-0x50000000;
    assert(n>0&&!u(o+4)&&n+size<=b.length,'out-of-bounds shader reference');return n;
  };
  const g=ptr(ptr(24,24)+16,32),count=b.readUInt16LE(g+24);
  assert(integer(shader)&&shader<count);
  const sh=ptr(ptr(g+16,8*count)+8*shader,64);
  assert.equal(u(sh),effect);
  const info=ptr(sh+32,792);
  assert(b.subarray(info,info+792).equals(stockKeys),'unsupported native material ABI');
  assert.equal(b.readUInt16LE(sh+58),576);
  const data=ptr(sh+8,576),uniforms=ptr(data,352),tex=ptr(sh+16,23*8);
  assert(uniforms===data+8&&tex===data+360);
  const slots=Array.from({length:23},(_,j)=>{
    const o=tex+8*j;if(b.readBigUInt64LE(o)===0n)return null;
    const tag=ptr(ptr(o,56)+48,16),prefix=ptr(tag,11)-5;
    assert(prefix>0&&prefix%16===0&&b.readBigUInt64LE(prefix)===6n&&!u(prefix+12));
    return [b.readBigUInt64LE(tag+8).toString(16).padStart(16,'0'),u(prefix+8)];
  });
  const render=[u(sh+24),b.readUInt16LE(sh+56),u(sh+60)];
  if(render[0]||render[1]||render[2]!==0xff01)return null;
  if(!equal(slots[0],CONTROL)||!(equal(slots[8],CONTROL)||equal(slots[8],WHITE))||
    !equal(slots[13],slots[21]))return null;
  return {effect,abi:layoutHash,slots,uniforms:Array.from({length:88},(_,j)=>u(uniforms+4*j)),render};
}

// A BC5 block stores two unsigned BC4 channels. Only the flatness decision
// survives. Accept an interpolant if even integer rounding both ways stays
// in {127,128}, so the clean region is safe on either hardware convention.
function flat(bytes,o){
  const a=bytes[o],b=bytes[o+1];
  if(a===b&&(a===127||a===128)&&bytes[o+2]===0&&bytes[o+3]===0&&bytes[o+4]===0&&
    bytes[o+5]===0&&bytes[o+6]===0&&bytes[o+7]===0)return true;
  const n=a>b?7:5;
  let mask=(a===127||a===128?1:0)|(b===127||b===128?2:0);
  for(let j=1;j<n;j++){
    const v=a*(n-j)+b*j;
    if(v>=127*n&&v<=128*n)mask|=1<<(j+1);
  }
  if(!mask)return false;
  for(let i=0;i<2;i++){
    let q=bytes.readUIntLE(o+2+3*i,3);
    for(let j=0;j<8;j++,q>>>=3)if(!(mask&(1<<(q&7))))return false;
  }
  return true;
}
// Maximal contiguous square of neutral, block-aligned texels, with row-major
// ties. Reserve at least eight pixels of gutter all around at sampling time.
function cleanPatch(e){
  if(!e||e.fmt!==83||e.w!==e.h||e.w%4!==0||e.w<64)return null;
  const {bytes}=top(e);if(!bytes)return null;
  return flatSquare(bytes,e.w);
}
function flatSquare(bytes,size){
  assert(integer(size)&&size>0&&size%4===0&&size*size===bytes.length);
  const width=size/4,dp=new Uint16Array(width+1);
  let side=0,left=0,topY=0;
  for(let y=1,o=0;y<=width;y++){
    let previous=0;
    for(let x=1;x<=width;x++,o+=16){
      const above=dp[x];
      dp[x]=flat(bytes,o)&&flat(bytes,o+8)?1+Math.min(previous,dp[x-1],above):0;
      if(dp[x]>side){side=dp[x];left=x-side;topY=y-side}
      previous=above;
    }
  }
  return side>=12?{size:[size,size],left:4*left,top:4*topY,side:4*side}:null;
}

function measure(draw,layout,ix,group){
  const {gpu}=layout,{fields}=draw.vb;
  const points=V.native._preview.geometry(gpu,draw.vb).positions;
  const u=fields[3],v=fields[4];
  const x=(f,i)=>gpu.getInt16(f.offset+i*4,true)/8192;
  const y=(f,i)=>gpu.getInt16(f.offset+i*4+2,true)/8192;
  const tag=i=>gpu.getUint8(fields[1].offset+4*i+3);
  for(let i=0;i<ix.length;i+=3){
    const a=ix[i],b=ix[i+1],c=ix[i+2],s=tag(a),r=group.get(s);
    if(!r||s!==tag(b)||s!==tag(c))continue;
    const p=points[3*b]-points[3*a],q=points[3*b+1]-points[3*a+1],t=points[3*b+2]-points[3*a+2];
    const d=points[3*c]-points[3*a],e=points[3*c+1]-points[3*a+1],h=points[3*c+2]-points[3*a+2];
    const area=Math.hypot(q*h-t*e,t*d-p*h,p*e-q*d)*.5;
    if(!(area>0))continue;
    const det=f=>Math.abs((x(f,b)-x(f,a))*(y(f,c)-y(f,a))-(x(f,c)-x(f,a))*(y(f,b)-y(f,a)))*.5;
    r.area+=area;r.triangles++;r.s3+=det(u);r.s4+=det(v);
  }
}
function census(layout,ab,level,allowed,usage,seen){
  const {gpu,levels}=layout;
  const shaders=new Map();
  return levels.map((list,j)=>{
    const expected=level===0||j?LOW:FULL;
    const out=[];
    for(const draw of list){
      const f=draw.vb.fields,k=families.indexOf(draw.effect);
      if((usage?k<0:draw.effect!==expected)||f[1]?.width!==4)continue;
      const ix=F.indices(gpu,draw),n=draw.vb.n;
      // Reduced-detail vertices can carry a packed wider primary coordinate.
      // Only the highest detail page supplies primary UV and measured scale.
      const primary=f[3]?.format===40&&f[3].width===4;
      const valid=draw.effect===expected&&f[12]?.width===4&&(primary||level!==2&&f[3]?.format===66&&f[3].width===8)&&[4,14,15].every(ch=>
        f[ch]?.format===40&&f[ch].width===4)&&(!f[13]||f[13].width===4);
      const tags=new Set(),counts=new Map(),done=new Uint8Array(n);
      const word=(ch,i)=>gpu.getUint32(f[ch].offset+i*4,true);
      const near=w=>Math.abs((w<<16)>>16)<=82&&Math.abs((w>>16)-8192)<=82;
      for(const i of ix){
        if(done[i])continue;
        done[i]=1;
        const c1=word(1,i),s=c1>>>24;
        tags.add(s);
        if(!valid||!allowed?.has(s))continue;
        let r=counts.get(s);
        if(!r){
          r={sample:null,used:0,aligned:0,area:0,triangles:0,s3:0,s4:0};
          counts.set(s,r);
        }
        r.used++;
        if(c1!==s*16777216||word(12,i)!==0x3f808000||!near(word(14,i))||!near(word(15,i)))continue;
        r.aligned++;
        if(!r.sample)r.sample={ctrl:[c1,word(12,i),f[13]?word(13,i):null,word(14,i),word(15,i)],
          uv:primary?[gpu.getInt16(f[3].offset+4*i,true)/8192,gpu.getInt16(f[3].offset+4*i+2,true)/8192]:null};
      }
      if(usage)for(const s of tags){
        usage[s]|=1<<k;
        seen[k]++;
      }
      if(!counts.size)continue;
      if(!shaders.has(draw.shader))shaders.set(draw.shader,inspect(ab,gpu,draw.shader,expected));
      const rule=shaders.get(draw.shader);
      if(!rule)continue;
      if(level===2)measure(draw,layout,ix,counts);
      for(const [s,r] of counts){
        if(!r.sample||r.aligned/r.used<(level===2?.95:.5))continue;
        // The shared selectors' paired samplers both contain control data.
        // Never reinterpret a white secondary input as this material family.
        if(level!==0&&equal(rule.slots[8],CONTROL)!==shared.has(s))continue;
        if(shared.has(s)){
          const scalar=offset=>new Float32Array(new Uint32Array([rule.uniforms[offset/4]]).buffer)[0];
          if(level!==0&&[124,128,180,208].some((offset,i)=>scalar(offset)!==[8,5,0,0][i]))continue;
          if(r.sample.ctrl[2]!=null&&r.sample.ctrl[2]!==0xffffffff)continue;
        }
        if(level===2&&(!(r.area>0)||!(r.s4>0)||r.triangles<2))continue;
        const item={selector:s,idx:draw.shader,witness:draw.index,rule,ctrl:r.sample.ctrl,uv:r.sample.uv,
          fraction:round(r.aligned/r.used),vertices:r.used};
        if(level===2){
          const density=round(Math.sqrt(r.s4/r.area));if(!(density>0&&density<=1))continue;
          Object.assign(item,{area:round(r.area),uv4Density:density,uv3Density:round(Math.sqrt(r.s3/r.area))});
        }
        out.push(item);
      }
    }
    return out;
  });
}
function pair(candidates,levels,id,unpaired){
  const layer=i=>{
    let ab;
    try{ab=readTier(levels,id,i)}
    catch(e){
      // Some reduced-detail pages in the legacy index are from other builds.
      // Reject the entire candidate, never consume unverified fragment data.
      if(e.code!=='ERR_ASSERTION'||!e.message.startsWith(id+' block mismatch'))throw e;
      unpaired.push([id,i]);return null;
    }
    return census(F.layout(ab),ab,i,new Set(candidates.map(q=>q.selector)));
  };
  const middle=layer(1),bottom=layer(0);
  if(!middle||!bottom)return [];
  const [mid,low]=middle,[base]=bottom;
  const result=[];
  for(const hi of candidates){
    const compatible=row=>row.selector===hi.selector&&JSON.stringify(row.rule.slots)===JSON.stringify(hi.rule.slots);
    const best=list=>list.filter(compatible).sort((a,b)=>b.fraction-a.fraction||b.vertices-a.vertices)[0];
    const first=best(mid),next=best(low);
    if(!first||!next)continue;
    // Do not transfer a local non-white mask to every vertex on a new mesh.
    const far=base.find(r=>r.selector===hi.selector&&r.ctrl[2]===0xffffffff&&equal(r.rule.slots[8],CONTROL)&&
      equal(r.rule.slots[13],['ad54f974b44dd962',2309893592]));
    result.push({id,hi,first,next,far:far||next,useLow:!far});
  }
  return result;
}

function scan(game){
  const ids=Object.keys(V.compiler.lampIndex.cars).sort(),file=levelsFile(game),records=[],rows=[],aux=[],candidates=[];
  const index=new Map(),raw=new Map(),seen=[0,0,0],counts={},unpaired=[];
  try{
    withPack((load,names)=>{
      const owners=new Set(names);
      assert.equal(owners.size,names.length);assert(names.every(id=>ids.includes(id)));
      for(const [i,id] of ids.entries()){
        const definitions=owners.has(id)?load('stream',id):null;
        if(definitions){
          assert.equal(definitions.block('f14244fd').raw.readBigUInt64LE(8),BigInt('0x'+hashId(id)));
          assert(definitions.type('b5feb11f').fields.some(([k,o,t])=>k===metaKey('isInterior')&&o===4&&t==='00000001'));
        }
        const slots=new Set(),usage=new Uint8Array(256),map=new Map(),other=new Map();
        if(definitions)for(let s=0;s<256;s++){
          const r=record(definitions,s);
          if(shared.has(s)){
            const recipe=recipes.slots[s].recipes.findIndex(q=>q.record===r.record);
            assert(!r.interior&&recipe>=0);
            raw.set(r.record,r);other.set(s,recipe);
            slots.add(s);continue;
          }
          if(!r.interior)continue;
          if(!index.has(r.record)){
            index.set(r.record,records.length);records.push(r.record);raw.set(r.record,r);
          }
          const ref=index.get(r.record);
          map.set(s,ref);if(supported.has(s))slots.add(s);
        }
        const buf=readTier(file,id,2);
        const [high]=census(F.layout(buf),buf,2,slots,usage,seen);
        for(const [s,ref] of map)rows.push([i,s,ref,usage[s]]);
        for(const [s,ref] of other)aux.push([i,s,ref,usage[s]]);
        for(const q of high)counts[q.selector]=(counts[q.selector]||0)+1;
        if(high.length)for(const x of pair(high,file,id,unpaired)){
          const s=x.hi.selector,rec=records[map.get(s)];
          const recipe=other.get(s)??recipes.slots[s].recipes.findIndex(r=>r.record===rec);
          assert(recipe>=0);
          candidates.push({...x,recipe});
        }
      }
    },game);
  }finally{file.close()}
  return {ids,records,rows,aux,raw,seen,counts,candidates,unpaired};
}
function materials(raw,game){
  const catalog=catalogues(game),paints={},field12={},layers={},surfaces={};
  const nil='00000000';
  for(const r of raw.values()){
    if(!surfaces[r.surface]){
      const p=catalog.surfaces.get(r.surface);assert(p);
      surfaces[r.surface]=[28,32,36].map(o=>hx(p.readUInt32LE(o)));
    }
    const [colour,layer1,layer2]=surfaces[r.surface];
    for(const key of [r.paint,r.layerPaint,colour])if(key!==nil&&!paints[key]){
      const p=catalog.paints.get(key);assert(p);
      paints[key]='#'+p.subarray(20,23).toString('hex');
      field12[key]=p.readInt32LE(12);
    }
    for(const key of [r.first,r.second,layer1,layer2])if(key!==nil&&!layers[key]){
      const p=catalog.layers.get(key);assert(p);
      layers[key]=Array.from({length:4},(_,i)=>round(p.readFloatLE(12+i*4)));
      assert(layers[key].every(Number.isFinite));
    }
  }
  return {paints,field12,layers,surfaces};
}
function build(game){
  const {ids,records,rows,aux,raw,seen,counts,candidates,unpaired}=scan(game);
  const lampCompatible=lampRecipe();
  const aliases=table(game),resolve=k=>aliases.get(k)||k;
  const requested=new Set(candidates.flatMap(x=>[x.hi,x.first,x.next,x.far].flatMap(q=>
    q.rule.slots.filter(v=>v&&v[0]!==DUMMY).map(v=>resolve(v[0])))));
  const {entries}=catalogue(game,requested),patches={},rules=[],pool=new Map(),sets=[];
  const ctl=entries.get(resolve(CONTROL[0])),white=entries.get(resolve(WHITE[0]));
  assert(ctl.w===4&&ctl.h===4&&ctl.fmt===98&&white.w===4&&white.h===4&&white.fmt===29);
  const data=top(ctl).bytes;
  assert(top(white).bytes.every(x=>x===255)&&data.length===16&&data[0]===32);
  // One BC7 mode-5 block with independent colour and alpha indices. Read
  // every texel so a changed dictionary cannot introduce coloured markings.
  let bit=8;
  function bits(n){
    let word=0;
    for(let i=0;i<n;i++,bit++)word|=((data[bit>>3]>>(bit&7))&1)<<i;
    return word;
  }
  const ends=Array.from({length:8},(_,i)=>{
    const x=bits(i<6?7:8);
    return i<6?(x<<1)|(x>>6):x;
  });
  const interp=Array.from({length:32},(_,j)=>[0,21,43,64][bits(j%16?2:1)]);
  for(let i=0;i<16;i++)for(let c=0;c<4;c++){
    const z=interp[(c===3?16:0)+i],value=(ends[2*c]*(64-z)+ends[2*c+1]*z+32)>>6;
    assert.equal(value,[128,128,0,255][c]);
  }
  const usable=item=>item.rule.slots.every(v=>!v||v[0]===DUMMY||entries.has(resolve(v[0])));
  function rule(q){
    const key=JSON.stringify(q.rule);
    if(!pool.has(key)){
      pool.set(key,rules.length);
      rules.push(q.rule);
    }
    return [pool.get(key),q.idx,q.witness,q.ctrl];
  }
  const normals=new Map();
  for(const c of candidates){
    const {id,hi,first,next,far,useLow,recipe}=c;
    if(![hi,first,next,far].every(usable))continue;
    const key=resolve(hi.rule.slots[13][0]);
    if(!normals.has(key))normals.set(key,cleanPatch(entries.get(key)));
    const p=normals.get(key);if(!p)continue;
    patches[key]=p;
    const set={owner:ids.indexOf(id),selector:hi.selector,recipe,area:hi.area,density:hi.uv4Density,
      primary:hi.uv,flat:hi.uv3Density===0,coverage:hi.fraction,patch:key,
      passes:[hi,first,next,far].map(rule),useLow};
    // The key is attached to a complete observed tuple, never a GLB identifier.
    set.key=hash(JSON.stringify([id,hi.selector,recipe,hi.idx,hi.witness,key])).slice(0,16);
    sets.push(set);
  }
  assert.equal(sets.length,new Set(sets.map(s=>s.key)).size);
  const stats={cars:ids.length,pairedCars:new Set(rows.map(r=>r[0])).size,rows:rows.length,
    selectors:new Set(rows.map(r=>r[1])).size,records:records.length,drawn:rows.filter(r=>r[3]).length,
    drawsByFamily:seen,highCandidates:counts,pairedCandidates:candidates.length,unpaired,
    presets:sets.length,rules:rules.length,patches:Object.keys(patches).length,
    bySelector:Object.fromEntries([...supported].map(s=>[s,sets.filter(v=>v.selector===s).length]))};
  stats.scanned=stats.pairedCars*256;
  stats.sharedRows=aux.length;
  stats.sharedDrawn=aux.filter(r=>r[3]).length;
  stats.lampCompatible=sets.filter(s=>s.selector===V.cabin.finishes.rubber.selector&&s.recipe===lampCompatible).length;
  const refs=materials(raw,game);
  for(const k of ['paints','layers','surfaces'])stats[k]=Object.keys(refs[k]).length;
  stats.fullBase=sets.filter(s=>!s.useLow).length;
  // Calibration is one empirically verified stock reference in the measured
  // dataset. The editor has no vehicle-specific branch or imported model IDs.
  const anchors=sets.filter(s=>s.selector===V.cabin.finishes.leather.selector&&s.recipe===0&&s.flat&&
    s.coverage===1&&!s.useLow);
  assert.equal(anchors.length,1,'ambiguous calibrated neutral leather reference');
  const calibrated=anchors[0];
  return {version:1,game:recipes.game,stats,families:families.map(hx),owners:ids,records,rows,aux,lampCompatible,
    ...refs,patches,rules,sets,calibration:calibrated.key};
}
if(require.main===module){
  const args=process.argv.slice(2),check=args.includes('--check'),dirs=args.filter(a=>a!=='--check');
  assert(dirs.length<=1&&dirs.every(d=>!d.startsWith('--')),'node tools/derive-interior-library.cjs [game dir] [--check]');
  const db=build(dirs[0]||process.env.VW_GAME),raw=JSON.stringify(db)+'\n';
  if(check)assert(hash(raw)===hash(fs.readFileSync(output)),'bundled interior library differs from local stock evidence');
  else fs.writeFileSync(output,raw);
  console.log(check?'Checked':'Generated',db.stats,'bytes',raw.length);
}
module.exports={build,scan,cleanPatch,flat,flatSquare,inspect};
