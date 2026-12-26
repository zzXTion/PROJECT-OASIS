'use strict';
// Rebuild with node tools/derive-cabin-recipes.cjs <game dir>, or --check and VW_GAME.
// The 147 indexed, independently checked high-detail fragments are the geometry census.
// Only its 98 matching stream dictionaries may contribute a palette recipe. Keep draws
// and those dictionaries joined by vehicle ID in memory, never by order or filename hints.
// The JSON contains no vehicle IDs, mesh data, UV coordinates, texture IDs or pixels.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {inflateSync}=require('node:zlib');
const V=require('../native3/workshop.cjs');
const {levelsFile,readTier}=require('./build-lamp-library.cjs');
const {withPack,hash,hx,hashId,parse,metaKey}=require('../native3/definitions-probe.cjs');
const {paint}=require('../native3/effects.json');
const output=path.join(__dirname,'../native3/cabin-recipes.json');
const atlas=V.compiler._drawable.badgeSelector;
const selectors=Object.values(V.cabin.finishes).map(t=>t.selector)
  // Include slot 11 as evidence. Its shared vehicle definition is reserved by lamps.
  .filter(Boolean).concat(atlas).sort((a,b)=>a-b);
const valid=new Set(selectors);
const effect=0x4aa38282;
// These companion opaque families use different vertex declarations. Their evidence
// stays separate. Texture positions below are checked against their parameter hashes.
const families=new Map([
  [effect,{layout:'d85ed935e93800c8',bindings:[0,8,13,21]}],
  [0x469ebe36,{layout:'e8d3d0ec98049c13',bindings:[15,7,12,21]}],
  [0x4d2b05e7,{layout:'d85ed935e93800c8',bindings:[0,8,13,21]}]
]);
const resources={
  paints:['f1379639',145768464,52984,'17c7b7c7fcb891ed047868922a30ae338a36657e19808f7276409f7095f94e0e'],
  surfaces:['9e4de959',148303888,11992,'cb69d0faf5a25a286e2272bba50ffb91f10c004245255497c12a0557c43e8057'],
  layers:['307f162c',148299792,3268,'8455c3542222e0c8e5c21eead34016c084cd3cc3bae59b795a190d6f9cd76c5b']
};
const key=(r,offset)=>hx(r.readUInt32LE(offset));
const compare=(a,b)=>a<b?-1:a>b?1:0;

// Validate the catalogue on its own. Never replace stream values by similarly named
// global defaults. Zero references are recorded explicitly and left unresolved.
function catalogues(game){
  const catalog={};
  const fd=fs.openSync(path.join(game,'packs.rpf'),'r');
  try{
    for(const [name,[tag,at,size,digest]] of Object.entries(resources)){
      const b=Buffer.alloc(size);
      assert.equal(fs.readSync(fd,b,0,size,at),size,'truncated '+name);
      const raw=inflateSync(b,{maxOutputLength:1<<20});
      assert.equal(hash(raw),digest,'unexpected '+name+' catalogue');
      const db=parse(raw),rows=db.block(tag).raw,width=db.type(tag).size;
      assert.equal(width,{paints:88,surfaces:72,layers:40}[name]);
      assert.equal(rows.length%width,0);
      if(name==='paints')assert(db.type(tag).fields.some(([k,o,t])=>
        k===metaKey('colour')&&o===20&&t==='00000015'));
      const map=catalog[name]=new Map();
      for(let offset=0;offset<rows.length;offset+=width){
        const r=rows.subarray(offset,offset+width),id=key(r,8);
        assert(!map.has(id),'ambiguous key in '+name);
        map.set(id,r);
      }
    }
  } finally {fs.closeSync(fd)}
  return catalog;
}
function record(db,s){
  const row=Buffer.concat([['3d9aef8b',12],['f5908771',36],['b5feb11f',6]].map(([tag,width])=>{
    const b=db.block(tag).raw;
    assert.equal(db.type(tag).size,width);
    assert.equal(b.length,width*256);
    return b.subarray(width*s,width*(s+1));
  }));
  assert.equal(row.length,54);
  assert(row[52]===0||row[52]===1);
  return {record:row.toString('hex'),paint:key(row,0),surface:key(row,12),
    layerPaint:key(row,24),first:key(row,28),second:key(row,32),interior:row[52]};
}

// Only publish referenced material fields. +12 and +20 are independent paint fields.
// The four raw layer numbers are not asserted to be a glTF BRDF or a brightness law.
function referenced(slots,catalog){
  const paints={},surfaces={},layers={},nil='00000000';
  function color(id){
    if(id===nil||paints[id])return;
    const p=catalog.paints.get(id);
    assert(p,'unresolved colour reference '+id);
    paints[id]={rgb:'#'+p.subarray(20,23).toString('hex'),field12:p.readInt32LE(12)};
  }
  function layer(id){
    if(id===nil||layers[id])return;
    const r=catalog.layers.get(id);
    assert(r,'unresolved layer reference '+id);
    const values=Array.from({length:4},(_,i)=>r.readFloatLE(12+4*i));
    assert(values.every(Number.isFinite));
    layers[id]=values.map(x=>Number(x.toFixed(6)));
  }
  for(const slot of Object.values(slots))for(const r of slot.recipes){
    const s=catalog.surfaces.get(r.surface);
    assert(s,'unresolved surface reference '+r.surface);
    const defaults=surfaces[r.surface]={layerPaint:key(s,28),first:key(s,32),second:key(s,36)};
    color(r.paint);
    for(const pair of [r,defaults]){
      color(pair.layerPaint);layer(pair.first);layer(pair.second);
    }
  }
  return {paints,surfaces,layers};
}

// Check the full parameter layout before interpreting any slot numbers. A texture
// comparison includes both name words. No name, handle or resource reference escapes.
const expectedLayout=Buffer.alloc(paint.keys.length*4);
paint.keys.forEach((x,i)=>expectedLayout.writeUInt32LE(x,4*i));
const secondary=[124,128,180,208];
function shaderReader(buffer,gpu,family){
  const {layout,bindings}=families.get(family);
  const [base,overlay,bump,detail]=bindings;
  const b=Buffer.from(buffer,16,gpu.byteOffset-16),word=o=>b.readUInt32LE(o);
  const ptr=(o,n)=>{
    const p=word(o)-0x50000000;
    assert(!word(o+4)&&p>=0&&p%8===0&&p+n<=b.length,'invalid shader reference');
    return p;
  };
  const group=ptr(ptr(24,24)+16,32),n=b.readUInt16LE(group+24),table=ptr(group+16,n*8);
  return index=>{
    assert(index>=0&&index<n);
    const sh=ptr(table+index*8,64),info=ptr(sh+32,expectedLayout.length);
    assert.equal(word(sh),family);assert.equal(b.readUInt16LE(sh+58),576);
    const layoutBytes=b.subarray(info,info+expectedLayout.length);
    assert.equal(V.vise.hashBytes(layoutBytes),layout,'unexpected material schema');
    if(family===effect)assert(layoutBytes.equals(expectedLayout));
    const keys=new Map();
    for(let j=0;j<98;j++)keys.set(word(info+8+j*8),word(info+12+j*8));
    for(const [j,k] of [0x346394ea,0x7d4f12e2,0x84c69350,0x58b6e707].entries()){
      const desc=keys.get(k);assert(desc!==undefined&&(desc&3)===0&&(desc>>>2&255)===bindings[j]);
    }
    for(const [j,k] of [0x5c42cda8,0xc58720b3,0x98c98378,0x5f88dae9].entries()){
      const desc=keys.get(k);assert((desc&3)===3&&(desc>>>22&7)===1&&(desc>>>8&511)===secondary[j]);
    }
    const body=ptr(sh+8,576),slots=ptr(sh+16,23*8);
    assert.equal(slots,body+360);assert.equal(ptr(body,352),body+8);
    const controls=secondary.map(o=>b.readFloatLE(body+8+o));
    assert(controls.every(Number.isFinite));
    function texture(j){
      const at=slots+8*j;
      if(b.readBigUInt64LE(at)===0n)return null;
      const name=ptr(ptr(at,56)+48,16),prefix=word(name)-0x50000000-5;
      assert(!word(name+4)&&prefix>=0&&prefix%16===0&&prefix+16<=b.length&&
        b.readBigUInt64LE(prefix)===6n&&!word(prefix+12),'invalid texture descriptor');
      return b.readBigUInt64LE(name+8).toString(16)+':'+hx(word(prefix+8));
    }
    function relation(i,j){
      const a=texture(i),c=texture(j);
      return a===null||c===null?'unbound':a===c?'same':'different';
    }
    const whiteAt=j=>texture(j)==='e2a94fec5fcbceb5:ece40a20';
    const flat0White8=texture(base)==='791610a0630895eb:f557773d'&&whiteAt(overlay);
    // Logical 0/8 and 13/21 labels always refer to the same parameter hashes,
    // even on the separate family whose physical descriptor indices differ.
    const white=whiteAt(base)?(whiteAt(overlay)?'both':'0'):(whiteAt(overlay)?'8':'neither');
    return {color:relation(base,overlay),normal:relation(bump,detail),white,controls,flat0White8};
  };
}

const counters=['draws','vertices','uvComparable','sameUV34','auxNear01','auxZero',
  'controlComparable','vertexControlSame','sameControlNear01','sameControlZero','sameControlNear01Flat0White8'];
function metrics(){
  return Object.fromEntries(counters.map(k=>[k,0]));
}
function patternKey(p){return [p.color,p.normal,p.white,...p.controls].join('/')}
function accumulate(row,measurements){
  for(const k of counters)row[k]+=measurements[k];
}
// A draw can reference several selectors. Count only actually indexed vertices,
// once within each draw. Missing channels do not constitute evidence of zero.
function sample(buffer,family=effect,layout=V.native.fragment.layout(buffer)){
  const {gpu,levels}=layout;
  assert.equal(levels.length,1,'unexpected high-detail layout');
  const read=shaderReader(buffer,gpu,family),cache=new Map(),groups=new Map();
  for(const draw of levels[0]){
    const f=draw.vb.fields;
    if(draw.effect!==family||f[1]?.width!==4)continue;
    const uvReady=[3,4,14,15].every(j=>(f[j]?.width===4&&f[j].format===40)||
      (f[j]?.width===8&&f[j].format===66));
    const controlReady=f[12]?.width===4,rows=[];
    function uv(j,i,axis){
      const a=f[j],p=a.offset+a.width*i+axis*a.width/2;
      return a.width===4?gpu.getInt16(p,true)/8192:gpu.getFloat32(p,true);
    }
    const seen=new Uint8Array(draw.vb.n);
    for(const i of V.native.fragment.indices(gpu,draw)){
      if(seen[i])continue;
      seen[i]=1;
      const control=gpu.getUint32(f[1].offset+i*4,true),s=control>>>24;
      if(!valid.has(s))continue;
      if(!rows[s]){
        if(!cache.has(draw.shader))cache.set(draw.shader,read(draw.shader));
        const p=cache.get(draw.shader),k=patternKey(p);
        if(!groups.has(s))groups.set(s,new Map());
        const cases=groups.get(s);
        if(!cases.has(k))cases.set(k,{color:p.color,normal:p.normal,white:p.white,controls:p.controls,...metrics()});
        rows[s]=cases.get(k);
        rows[s].draws++;
      }
      const row=rows[s];
      row.vertices++;
      const sameControl=controlReady&&!(control&0xffffff)&&gpu.getUint32(f[12].offset+i*4,true)===0x3f808000;
      if(controlReady)row.controlComparable++;
      if(sameControl)row.vertexControlSame++;
      if(!uvReady)continue;
      const u3=uv(3,i,0),v3=uv(3,i,1),u4=uv(4,i,0),v4=uv(4,i,1),
        u14=uv(14,i,0),v14=uv(14,i,1),u15=uv(15,i,0),v15=uv(15,i,1);
      assert([u3,v3,u4,v4,u14,v14,u15,v15].every(Number.isFinite));
      row.uvComparable++;
      if(Math.abs(u3-u4)<=1/8192&&Math.abs(v3-v4)<=1/8192)row.sameUV34++;
      if(Math.max(Math.abs(u14),Math.abs(v14-1),Math.abs(u15),Math.abs(v15-1))<=.01){
        row.auxNear01++;
        if(sameControl){
          row.sameControlNear01++;
          // A nominal white overlay can also be paired with other first inputs.
          // Keep the exact flat-control intersection within the same draw.
          if(cache.get(draw.shader).flat0White8)row.sameControlNear01Flat0White8++;
        }
      }
      if(!u14&&!v14&&!u15&&!v15){row.auxZero++;if(sameControl)row.sameControlZero++}
    }
  }
  return groups;
}

function stats(){
  return {cars:0,usedCars:0,same08Cars:0,different08Cars:0,mixed08Cars:0,unbound08Cars:0,
    same1321Cars:0,different1321Cars:0,mixed1321Cars:0,unbound1321Cars:0,...metrics(),patterns:new Map()};
}
// Aggregate each car's groups exactly once. Cars with a mixture count in both
// the same and different columns, as well as the mixed intersection.
function update(total,groups){
  total.cars++;
  if(!groups?.size)return;
  total.usedCars++;
  const modes={color:new Set(),normal:new Set()};
  for(const [k,p] of groups){
    modes.color.add(p.color);modes.normal.add(p.normal);
    if(!total.patterns.has(k))total.patterns.set(k,{color:p.color,normal:p.normal,white:p.white,controls:p.controls,
      cars:0,...metrics()});
    const bucket=total.patterns.get(k);
    bucket.cars++;
    accumulate(bucket,p);accumulate(total,p);
  }
  for(const [key,id] of [['color','08'],['normal','1321']]){
    for(const m of modes[key])total[m+id+'Cars']++;
    if(modes[key].has('same')&&modes[key].has('different'))total['mixed'+id+'Cars']++;
  }
}
function freezeStats(x){
  x.patterns=[...x.patterns.values()].sort((a,b)=>b.cars-a.cars||b.vertices-a.vertices||
    compare(patternKey(a),patternKey(b)));
  return x;
}
function build(game){
  const ids=Object.keys(V.compiler.lampIndex.cars).sort(),file=levelsFile(game);
  try{
    return withPack((load,keys)=>{
      const paired=new Set(keys);
      assert.equal(paired.size,keys.length);
      assert(keys.every(k=>ids.includes(k)),'missing stream owner in high-detail index');
      const library=new Map();
      for(const [family,info] of families){
        const slots=Object.fromEntries(selectors.map(s=>[s,{
          finish:s===atlas?'exterior':V.cabin.fromSelector(s),...stats(),recipes:new Map()
        }]));
        library.set(family,{...info,slots});
      }
      for(const id of ids){
        const buffer=readTier(file,id,2),layout=V.native.fragment.layout(buffer);
        const db=paired.has(id)?load('stream',id):null;
        if(db){
          assert.equal(db.block('f14244fd').raw.readBigUInt64LE(8),BigInt('0x'+hashId(id)));
          assert(db.type('b5feb11f').fields.some(([k,o,t])=>k===metaKey('isInterior')&&o===4&&t==='00000001'));
        }
        for(const [family,{slots}] of library){
          const samples=sample(buffer,family,layout);
          for(const s of selectors){
            const slot=slots[s];
            update(slot,samples.get(s));
            if(!db)continue;
            const row=record(db,s);
            if(!slot.recipes.has(row.record))slot.recipes.set(row.record,{...row,...stats()});
            update(slot.recipes.get(row.record),samples.get(s));
          }
        }
      }
      for(const [family,{slots}] of library)for(const slot of Object.values(slots)){
        freezeStats(slot);
        slot.recipes=[...slot.recipes.values()].filter(x=>family===effect||x.usedCars).map(freezeStats).sort((a,b)=>
          b.usedCars-a.usedCars||b.cars-a.cars||compare(a.record,b.record));
      }
      const main=library.get(effect);library.delete(effect);
      const related=Object.fromEntries([...library].map(([k,v])=>[hx(k),v]));
      return {version:1,game:'1.0.2.1',cars:ids.length,pairedCars:keys.length,
        effect:hx(effect),controlOffsets:secondary,slots:main.slots,...referenced(main.slots,catalogues(game)),
        bindings:main.bindings,related};
    },game);
  } finally {file.close()}
}
if(require.main===module){
  const args=process.argv.slice(2),check=args.includes('--check'),paths=args.filter(a=>a!=='--check');
  assert(paths.length<=1&&paths.every(p=>!p.startsWith('--')),'Usage: derive-cabin-recipes.cjs [game folder] [--check]');
  const db=build(paths[0]||process.env.VW_GAME);
  if(check)assert.deepEqual(JSON.parse(fs.readFileSync(output,'utf8')),db,'rebuild differs from bundled recipes');
  else fs.writeFileSync(output,JSON.stringify(db)+'\n');
  console.log(check?'Checked':'Derived',db.cars,'high models,',db.pairedCars,'paired palettes,',
    Object.values(db.slots).reduce((n,s)=>n+s.recipes.length,0),'distinct complete rows');
}
module.exports={build,record,sample,update,stats,counters,catalogues};
