'use strict';
// Standalone read-only survey of installed 1.0.2.1 high vehicle models and
// unencrypted texture pools. No meshes, UV point clouds or texture images
// are written. Only the aggregate report in local/qa-124/texture-study/.
// Requires Node 22+, Python 3 with Pillow and NumPy. Use VW_GAME and, if
// needed, VW_TEXTURE_PYTHON. Not required by the production converter.
//
// Layout references: project tools/build-lamp-library.cjs and local pool tests.
// https://github.com/Two-Play/openRAGE/blob/develop/crates/rage-formats/src/texture/alias.rs
// https://github.com/Two-Play/openRAGE/blob/develop/crates/rage-formats/src/texture/ttpf.rs
// https://github.com/Two-Play/openRAGE/blob/develop/crates/rage-formats/src/texture/ttpf/layout.rs
// This independent probe only needs whole 2D top levels. It checks the span
// against the location of the next resource and reads zlib or stored chunks.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {inflateSync}=require('node:zlib'),{spawnSync}=require('node:child_process');
const V=require('../native3/workshop.cjs'),F=V.native.fragment;
const {hash,withPack}=require('../native3/definitions-probe.cjs');
const {readTier,levelsFile}=require('./build-lamp-library.cjs');
const hex=v=>v.toString(16).padStart(8,'0');
const key64=(buf,p)=>buf.readBigUInt64LE(p).toString(16).padStart(16,'0');
const inc=(s,k,n=1)=>s[k]=(s[k]||0)+n;
const ordered=s=>Object.fromEntries(Object.entries(s).sort(([a],[b])=>a.localeCompare(b,'en')));
const inputs=['lyr0diffusetex','lyr1diffusetex','lyr0normaltex','lyr1normaltex'];
const expected={lyr0diffusetex:0,tintpalettetex:1,diffusetex:2,lyr1diffusetex:8,lyr0normaltex:13,lyr1normaltex:21};
const scalars={lyr0tint:16,lyr0uvset:20,lyr1tint:48,lyr1uvset:52,lyr0bumpiness:12,lyr1bumpiness:40};
const wanted=new Set([7,9,40,43,54,57,120]);
const round=n=>Math.round(n*10000)/10000;
function read(fd,pos,size){
  assert(Number.isSafeInteger(pos)&&pos>=0&&Number.isSafeInteger(size)&&size>0&&size<=32*1024*1024);
  const data=Buffer.alloc(size);
  assert.equal(fs.readSync(fd,data,0,size,pos),size);
  return data;
}
function joaat(name){
  let n=0;
  for(const x of Buffer.from(name.toLowerCase())){n=(n+x)>>>0;n=(n+(n<<10))>>>0;n^=n>>>6}
  n=(n+(n<<3))>>>0;n^=n>>>11;return (n+(n<<15))>>>0;
}
function table(game){
  // Local, plain, zlib EDUP pages in textures.rpf. No archive index required.
  const f=fs.openSync(path.join(game,'textures.rpf'),'r'),chunks=[];
  try{
    let start=191668224;
    for(let i=0;i<5;i++){
      const data=inflateSync(read(f,start,65536),{maxOutputLength:65536,info:true});
      assert.equal(data.buffer.length,65536);chunks.push(data.buffer);
      start+=Math.ceil(data.engine.bytesWritten/16)*16;
    }
  }finally{fs.closeSync(f)}
  const b=Buffer.concat(chunks);assert.equal(b.toString('ascii',0,4),'EDUP');
  const n=b.readUInt32LE(4),aliases=new Map;
  assert.equal(n,17431);
  for(let i=0;i<n;i++){
    const from=key64(b,8+16*i),to=key64(b,16+16*i);
    assert(i===0||from>key64(b,8+16*(i-1)));
    aliases.set(from,to);
  }
  assert.equal(aliases.size,n);
  const d=hash(JSON.stringify([...aliases].map(pair=>pair.map(x=>x.replace(/^0+(?=.)/,'')))));
  assert.equal(d,'2821d122f3b92070f71c7c3ae44e30f1ea43cba3a1d9ef12a2634b127848e102');
  return aliases;
}
function lookup(ab,index){
  const data=Buffer.from(ab,16),u=p=>data.readUInt32LE(p),ptr=p=>{
    const o=u(p)-0x50000000;assert(o>=0&&o<data.length&&!u(p+4));return o;
  };
  const s=ptr(ptr(ptr(ptr(24)+16)+16)+8*index);
  assert.equal(u(s),0x4aa38282);
  const info=ptr(s+32),constants=ptr(s+8),slots=ptr(s+16);
  assert.equal(data[info],1);assert.equal(data[info+1],23);assert.equal(data[info+4],98);
  assert.equal(ptr(constants),constants+8);
  const params=new Map;
  for(let j=0;j<data[info+4];j++)params.set(u(info+8+j*8),u(info+12+j*8));
  const controls={},textures={};
  for(const [name,idx] of Object.entries(expected)){
    assert.equal(params.get(joaat(name)),idx*4);
    const p=slots+8*idx;
    if(!u(p)){textures[name]=null;continue}
    const tag=ptr(ptr(p)+48),base=ptr(tag)-5;assert.equal(u(base),6);
    textures[name]=key64(data,tag+8)+':'+hex(u(base+8));
  }
  for(const [name,offset] of Object.entries(scalars)){
    const spec=params.get(joaat(name));assert.equal(spec&255,3);assert.equal(spec>>>8&511,offset);
    controls[name]=data.readFloatLE(constants+8+offset);
    assert(Number.isFinite(controls[name]));
  }
  return {textures,controls};
}
function catalogue(game,requested){
  const entries=new Map,coverage={files:0,rows:0,duplicates:0};
  for(const relative of ['data/ttdb','pack']){
    const root=path.join(game,relative);
    for(const name of fs.readdirSync(root,{recursive:true}).filter(n=>n.endsWith('.ttpf')).sort()){
      const file=path.join(root,name),f=fs.openSync(file,'r');
      try{
        const hdr=read(f,0,16);assert.equal(hdr.toString('ascii',0,4),'RDS5');
        const size=fs.fstatSync(f).size,n=hdr.readUInt32LE(4),raw=read(f,16,8*n);
        const tab=Array.from({length:n},(_,j)=>{
          const v=raw.readBigUInt64LE(j*8),pos=Number(v&0xffffffn)*256;
          return {pos,off:Number(v>>30n&0x3fffffn)*4096,codec:Number(v>>26n&15n),pad:Number(v>>52n)};
        });
        const end=tab.at(-1);assert.equal(end.pos,size);
        const dir=read(f,tab[0].pos,tab[1].pos-tab[0].pos);
        assert.equal(dir.toString('ascii',0,4),'ETPF');assert.equal(dir.readUInt32LE(4),0x27a);
        const count=dir.readUInt32LE(8);assert(16+24*count<=dir.length);
        coverage.files++;coverage.rows+=count;
        const startByIndex=Array.from({length:count},(_,j)=>dir.readUInt32LE(24+16*j)&0x1fffff);
        const starts=[...new Set(startByIndex)].filter(k=>k!==0&&k!==0x1fffff).sort((a,b)=>a-b);
        const stops=new Map(starts.map((p,j)=>[p,j===starts.length-1?end.off:starts[j+1]*4096]));
        for(let i=0;i<count;i++){
          const key=key64(dir,16+16*count+8*i);
          if(!requested.has(key))continue;
          const page=startByIndex[i];if(!stops.has(page))continue;
          if(entries.has(key)){coverage.duplicates++;continue}
          const a=dir.readUInt32LE(16+i*16),b=dir.readUInt32LE(20+i*16),start=page*4096;
          entries.set(key,{file,tab,start,stop:stops.get(page),w:(a&16383)+1,h:(a>>>14&16383)+1,
            fmt:b>>>3&127,dimension:b>>>21&3,depth:(b>>>10&2047)+1,tile:(b>>>24&15)?4096:65536,
            mips:(a>>>28)+(b&7)});
        }
      }finally{fs.closeSync(f)}
    }
  }
  return {entries,coverage};
}

// Address order from the GFX10 4K_S/64K_D bit lanes for the formats below.
// Each letter consumes the next bit of the block's x or y coordinate. We only
// compute the top level when it is a standalone region of whole tiles.
const modes={
  4096:{4:'xxyyyxyxyx',8:'xyyxxyxyx',16:'yyxxyxyx'},
  65536:{4:'xxyyxyyxyxyxyx',8:'xyxxyyxyxyxyx',16:'xyxyyxyxyxyx'}
};
const formats={
  29:{element:4,block:1},72:{element:8,block:4},83:{element:16,block:4},98:{element:16,block:4}
};
const patterns=new Map;
function pattern(tile,element){
  const key=tile+'/'+element;
  if(patterns.has(key))return patterns.get(key);
  const axes=modes[tile][element],w=2**axes.split('x').slice(1).length,h=2**axes.split('y').slice(1).length;
  assert.equal(w*h*element,tile);
  const order=new Uint32Array(w*h);
  for(let i=0;i<order.length;i++){
    let x=i%w,y=Math.floor(i/w),j=0;
    for(let k=0;k<axes.length;k++){
      if(axes[k]==='x'){j|=(x&1)<<k;x>>>=1}
      else {j|=(y&1)<<k;y>>>=1}
    }
    order[i]=j*element;
  }
  assert.equal(new Set(order).size,order.length);
  const result={w,h,order};patterns.set(key,result);return result;
}

// Reuse OASIS's existing, MIT-credited BC7 decoder from the offline stock
// menu. A pinned local module is instantiated privately with dimensions
// supplied by this survey; neither the module nor the application is patched.
// The signature is computed after LF normalization. Only numeric arguments
// reach the decoder. No data from a texture pool is interpreted as code.
function stockDecoder(){
  const source=fs.readFileSync(path.join(__dirname,'../src/features/06-stock-menu.js'),'utf8').replace(/\r\n/g,'\n');
  assert.equal(hash(source),'f05913ca0cf13654b6360585c3dac3e3ad21037f623986c0a8a0d7b4c159d2b1');
  return source;
}
function packed7factory(){
  const body=stockDecoder().replace('width=512,height=256,blocks=8192','width=config.w,height=config.h,blocks=config.w*config.h/16')
    .replace('const row=128>>xb','const row=(width/4)>>xb')
    .replace("layout('xyxyyxyxyxyx')",'layout(config.pattern)')
    .replace('V.stockMenu=Object.freeze({ids,render,pixels})','V.read=decodePacked');
  const instantiate=require('node:vm').compileFunction(body+'\nreturn globalThis.VW.read;',['config','globalThis']);
  return (payload,w,h,tile)=>{
    assert(w>0&&h>0&&w*h<=8192*4096);
    assert.equal(w%(tile===65536?256:64),0);assert.equal(h%(tile===65536?256:64),0);
    const rgba=Buffer.alloc(w*h*4);
    const decoder=instantiate({w,h,pattern:modes[tile][16]},{});
    decoder(payload,rgba);
    return rgba;
  };
}


// BC5 constants of the BCPack format. The pair ranks and endpoint values are
// from bcpack-rs by Ahmet Dedeler (https://github.com/Ahmet-Dedeler/bcpack-rs,
// data/bc5.json blob 5fb0a725be61370ddb9c858b7202fd5f21724973).
// SPDX-License-Identifier: MIT OR Apache-2.0. MIT terms in vendor/bcpack.LICENSE.
// This survey accepts streams with zero index-reference deltas only.
// Convert each pair directly to the standard six BC block bits.
function packed5factory(){
  const source=stockDecoder().replace('alphabet=[3,3,7,7,7,7,7,6,6,4,5,7,7,7,7,4]',
    'alphabet=[3,3,7,7,5,5,5,5,5,5,5,5]')
    .replace('pending=65535,needs=65535','pending=4095,needs=4095')
    .replace('blocks=8192','blocks=config.blocks')
    .replace('V.stockMenu=Object.freeze({ids,render,pixels})','V.read=decodeLanes');
  const rans=require('node:vm').compileFunction(source+'\nreturn globalThis.VW.read;',['config','globalThis']);
  const pairs=Uint8Array.from([0,9,36,27,54,63,4,32,8,18,1,3,24,45,2,16,49,14,28,57,35,33,15,6,48,30,38,51,19,52,41,25,26,37,29,5,12,55,44,20,11,43,13,62,34,47,39,40,46,60,61,7,53,56,31,59,21,42,17,22,10,50,23,58]);
  const initial=Buffer.from(
    '01ff00fefffefefd0000ffff0202fdfcfd01fbffd2d1cecd0005fd03080005fef600f4fefb06f80302a8fea304070204fc03'+
    'f6fd0302f8fcb84db149a75ca3580201fff6140012fe0159fe5720011dfeef01ecff5f0259fdcbcac5c4b84ab33a020dff0a'+
    'b75ba347fcfdf8fa0d01fdfa0c09f9f9ffbbf7ad0208fbf9a802a3fe211ce0dc0300fba5c84cb547b904affe450341fe03d5'+
    'fbad0809f9f10359fbfd47353b27f508ef03016cfb5b02f7fff20809fb03020efd011306fbeef805ecfb9d0790fe2e0208dc'+
    'fc0ff70903fffcd0392c33240a08f1ed36252a180402f2f8100903fb09fffaee300229fe03fcfde3034bfc01b744b32c4430'+
    '2d17560300fb5c0042f304eafbde0341fb14ff08f3020357fb46e700e3fd422e1c0a2c1d221300fef4f005fefcb7fe48f841'+
    '4e3f4435460b2afc1c0205fc0327fcff021bfd02051dfe150139fb0216fd03e90bf9f5e53c53364da89f9b9304dcfcd0cb04'+
    'c2fd2f0402fcf704e3fd332318059f52984a0590f98e24141706e7dfc2b9ec08d7fad706a7fd0528df03e7e3d4d00354fb2d'+
    '05c8ffc0cfcdb5b30e00f0f1410400fbe507b6ff022ef9210f0d0907012ef80ef4fbecf603ebfba50a08f0f80306fae9d047'+
    'be3a1d0e07f7f904a5fa02ecfbbe120df0eff805e7ef320916faf85eea4ffa11eb06081bf609edc6dab2f9f3f3ec1cfbfed4'+
    '0570f9feff02d6f913180205291d09fd0914fbf9fefdefdc364329360811f703fd04c7fc0a40fc2d010af0ef0457fa158605'+
    '8bfab453972f0301e9fb090591fa04fefa8f0572fa741c30f504db04d5feb0aca6a1565d41460b11f1f7fe04b5fa16ee0ae2'+
    '5b1943073d48c1b41105f0fb8ce58dd8bfbcb3b0fbf9c6c3f5a9e098988f908a056ff8336f05faf8fbd7eac37ce182bd060b'+
    'e7ef17280716fb20f111bf0297f61a6109554b0515fedcbac9a8fc0af4f94c502f32ec0fe30741041fe3293b1325b518a006'+
    '770272fd02d4f39525ff0eecf3fcdeebe602c7f82f3b010dee15d5041025eafdff0ee7f96c126306650426f92fce24c32104'+
    'f6fa05fde7eb0a66f8960614efeef8eae7d82717fbe896219115f9fccede0b13fcecf51de2081707efdf5c04a0fbcae5b4d2'+
    'f310e3f868286019f751dc3329eb07c11414f6f8fd57a0fb57f704cf1fc209a9fe14f2001d52093b7b0383ed2c2ec9c84d49'+
    'ccd646e132c93c2607f4fbddd3b10befe3c8f5fdabb2b5d1a6c02c28a9a2fa3cec2bacf09ade32fc049f0d11ef04255a02ff'+
    '46c22db10f05d9d024a4199ce1f4d5e9b532b0200209f0f8cc3db928ec26db161311c0c2e10590f64e4200fb050cf6fbff38'+
    'e217fe13dafedffbb8dbe4dea1a0c8bf9d96e056d64c2e5cd29d036bf8c34b550a130e15e6f6fefe9ad52c43a3d1fd01d6a2'+
    '3809f0c32ced1ede0157ab41633a9bca0409ec01','hex');
  assert.equal(initial.length,255*4);
  function spread(x){return (x&1)|((x&2)<<1)|((x&4)<<2)|((x&8)<<3)}
  function signed(x){return x&1?-(x+1)/2:x/2}
  return (raw,bytes)=>{
    const blocks=bytes/16;assert(Number.isInteger(blocks)&&blocks>0&&blocks<=262144);
    const lanes=rans({blocks},{})(raw);
    assert(lanes[1].every(x=>x===0),'BC5 index reference not supported');
    const expanded=Buffer.alloc(bytes),prior=Buffer.alloc(256*4);
    for(let i=0;i<blocks;i++){
      const pos=i*2;
      const ref=signed(spread(lanes[0][pos])|(spread(lanes[0][pos+1])<<1))&255;
      const row=(i%256)*4;
      for(let channel=0;channel<2;channel++){
        const start=16*i+8*channel;
        for(let k=0;k<2;k++){
          const j=channel*2+k;
          const base=ref===0?0:i<ref?initial[4*(ref-i-1)+j]:prior[((i-ref)%256)*4+j];
          prior[row+j]=base+signed(lanes[2+channel][pos+k]);
          expanded[start+k]=prior[row+j]^128;
        }
        for(let a=0;a<2;a++){
          const l=4+channel*4+a*2;
          const left=pairs[lanes[l][pos]]|(pairs[lanes[l][pos+1]]<<6);
          const right=pairs[lanes[l+1][pos]]|(pairs[lanes[l+1][pos+1]]<<6);
          expanded.writeUIntLE(left|(right<<12),start+2+3*a,3);
        }
      }
    }
    return expanded;
  };
}

let packed7,packed5;
function top(e){
  if(!e)return {skip:'no-reference'};
  const {dimension,depth,tile,fmt,tab,stop,start,w,h,mips}=e;
  if(dimension!==1||depth!==1||!formats[fmt])return {skip:'unsupported-shape'};
  const {block,element}=formats[fmt],layout=pattern(tile,element);
  const width=Math.ceil(w/block),height=Math.ceil(h/block);
  const tileWidth=Math.ceil(width/layout.w),tileHeight=Math.ceil(height/layout.h);
  const size=tileWidth*tileHeight*tile;
  let span=0;
  for(let i=0;i<mips;i++){
    const x=Math.ceil(width/2**i),y=Math.ceil(height/2**i);
    if(mips>1&&x<=layout.w/2&&y<=layout.h&&mips-i<=(tile===4096?8:12)){
      if(i===0)return {skip:'mip-tail-only'};
      span+=tile;break;
    }
    span+=tile*Math.ceil(x/layout.w)*Math.ceil(y/layout.h);
  }
  if(stop-start!==span||size>32*1024*1024)return {skip:'layout-size'};
  let pos=stop-size;
  const out=Buffer.alloc(size);
  const f=fs.openSync(e.file,'r');
  try{
    for(let i=0;i<tab.length-1&&pos<stop;i++){
      const c=tab[i],next=tab[i+1];if(next.off<=pos)continue;
      assert(c.off<=pos&&c.pos+c.pad<next.pos&&c.off<next.off);
      let raw=read(f,c.pos,next.pos-c.pos-c.pad);
      if(c.codec===7&&fmt===98&&c.off===pos&&pos===stop-size&&next.off===stop){
        packed7??=packed7factory();
        return {bytes:packed7(raw,w,h,tile),fromPacked:true};
      }
      if(c.codec===5&&fmt===83){packed5??=packed5factory();raw=packed5(raw,next.off-c.off)}
      else if(![0,8].includes(c.codec))return {skip:'codec-'+c.codec};
      if(c.codec===8)raw=inflateSync(raw,{maxOutputLength:next.off-c.off});
      assert.equal(raw.length,next.off-c.off);
      const end=Math.min(next.off,stop);
      raw.copy(out,size+pos-stop,pos-c.off,end-c.off);pos=end;
    }
    assert.equal(pos,stop);
  }finally{fs.closeSync(f)}
  // Inverse tile permutation, with row padding removed.
  const cells=new Uint32Array(out.buffer,out.byteOffset,out.length/4),n=element/4;
  const linear=new Uint32Array(width*height*n);
  for(let y=0;y<height;y++){
    const yTile=Math.floor(y/layout.h)*tileWidth,yAt=y%layout.h*layout.w;
    for(let x=0;x<width;x++){
      const at=((yTile+Math.floor(x/layout.w))*tile+layout.order[yAt+x%layout.w])>>>2;
      const j=(y*width+x)*n;
      for(let k=0;k<n;k++)linear[j+k]=cells[at+k];
    }
  }
  return {bytes:Buffer.from(linear.buffer),bcpack5:tab.some((c,i)=>c.codec===5&&c.off<stop&&tab[i+1]?.off>stop-size)};
}
// The child returns statistics only. Pillow decodes the block formats;
// NumPy reduces pixel values. Never materialize original images on disk.
const script=String.raw`
from PIL import Image
import json,sys,numpy as np
def stats(rgb):
    if not len(rgb): return None
    lo=rgb.min(0)
    hi=rgb.max(0)
    vals={'pixels':len(rgb),'min':lo.tolist(),'max':hi.tolist(),'mean':rgb.mean(0).round(3).tolist()}
    if rgb.shape[1]==4:
        vals['alphaNonOpaque']=int(np.sum(rgb[:,3]<255))
        vals['alphaBelow254']=int(np.sum(rgb[:,3]<254))
        vals['redMatchesGreen']=int(np.sum(rgb[:,0]==rgb[:,1]))
        vals['blueBelowBoth']=int(np.sum(rgb[:,2]<np.minimum(rgb[:,0],rgb[:,1])))
        vals['blueZero']=int(np.sum(rgb[:,2]==0))
        vals['neutral']=int(np.sum(np.ptp(rgb[:,:3],axis=1)<=2))
    return vals
def analyse(item):
    w,h,fmt,size,sets=item
    payload=sys.stdin.buffer.read(size)
    assert len(payload)==size
    if fmt==29:
        im=Image.frombytes('RGBA',(w,h),payload)
    else:
        codec={72:1,83:5,98:7}[fmt]
        im=Image.frombytes('RGB' if fmt==83 else 'RGBA',(w,h),payload,'bcn',(codec,'BC'+str(codec)))
    pixels=np.asarray(im)
    if fmt==83: pixels=pixels[:,:,:2]
    result={'whole':stats(pixels.reshape(-1,pixels.shape[2])),'probes':{}}
    for label,points in sets.items():
        xy=np.asarray(points,dtype='uint32')
        col=(xy%8192)*w//8192
        row=(xy//8192)*h//8192
        result['probes'][label]=stats(pixels[row,col])
    return result
count=int(sys.stdin.buffer.readline())
out=[]
for i in range(count):
    out.append(analyse(json.loads(sys.stdin.buffer.readline())))
print(json.dumps(out,separators=(',',':')))
`;
function decode(entries,samples){
  const result={};let batch=[],sum=0;
  function flush(){
    if(!batch.length)return;
    const input=Buffer.concat([Buffer.from(batch.length+'\n'),...batch.flatMap(r=>[
      Buffer.from(JSON.stringify(r.params)+'\n'),r.bytes
    ])]);
    const child=spawnSync(process.env.VW_TEXTURE_PYTHON||'python',['-I','-B','-c',script],{input,maxBuffer:32*1024*1024,windowsHide:true});
    if(child.error)throw child.error;
    assert.equal(child.status,0,child.stderr.toString());
    const items=JSON.parse(child.stdout);assert.equal(items.length,batch.length);
    for(const [i,r] of batch.entries())Object.assign(result[r.key],items[i]);
    batch=[];sum=0;
  }
  for(const [key,probes] of samples){
    const e=entries.get(key),{bytes,skip,fromPacked,bcpack5}=top(e);
    const item=result[key]=e?{width:e.w,height:e.h,dxgi:e.fmt}:{};
    if(skip){item.skip=skip;continue}
    if(sum+bytes.length>24*1024*1024)flush();
    const sets=Object.fromEntries(Object.entries(probes).map(([k,s])=>[k,[...s]]));
    if(fromPacked)item.bcpack7=true;
    if(bcpack5)item.bcpack5=true;
    batch.push({key,params:[e.w,e.h,fromPacked?29:e.fmt,bytes.length,sets],bytes});sum+=bytes.length;
  }
  flush();return result;
}

function collect(ab,owner,catalog,aliases,state){
  const {gpu,levels}=F.layout(ab),rows=new Map;
  const addCandidate=(set,a,b)=>{
    if(set.size<256&&a>=0&&a<=1&&b>=0&&b<=1)set.add(Math.min(8191,Math.floor(a*8192))+8192*Math.min(8191,Math.floor(b*8192)));
  };
  const pick=t=>t.split(':')[0],resolve=t=>aliases.get(pick(t))||pick(t);
  for(const d of levels[0]){
    if(d.effect!==0x4aa38282)continue;
    const f=d.vb.fields;
    let row=rows.get(d.shader);
    if(!row){
      row={...lookup(ab,d.shader),selectors:new Set};rows.set(d.shader,row);
      for(const k of inputs){
        const t=row.textures[k];assert(t);
        const dest=resolve(t);if(!state.samples.has(dest))state.samples.set(dest,{});
      }
    }
    if(!f[1]||f[1].width!==4)continue;
    const uv=(j,v,axis)=>{
      const a=f[j];if(!a)return NaN;
      const p=a.offset+v*a.width+axis*a.width/2;
      if(a.width===4&&a.format===40)return gpu.getInt16(p,true)/8192;
      if(a.width===8&&a.format===66)return gpu.getFloat32(p,true);
      return NaN;
    };
    const points=new Map;
    for(const i of new Set(F.indices(gpu,d))){
      const s=gpu.getUint8(f[1].offset+4*i+3);if(!wanted.has(s))continue;
      row.selectors.add(s);
      const rec=state.uv[s]??={vertices:0,comparable34:0,aligned34:0,comparable1415:0,auxNear01:0,auxZero:0};
      const u=uv(3,i,0),v=uv(3,i,1),x=uv(4,i,0),y=uv(4,i,1);
      rec.vertices++;
      if([u,v,x,y].every(Number.isFinite)){
        rec.comparable34++;if(Math.max(Math.abs(u-x),Math.abs(v-y))<=1/8192)rec.aligned34++;
      }
      const aux=[uv(14,i,0),uv(14,i,1),uv(15,i,0),uv(15,i,1)];
      if(aux.every(Number.isFinite)){
        rec.comparable1415++;
        if(aux.every((a,n)=>Math.abs(a-(n&1))<=.01))rec.auxNear01++;
        if(aux.every(a=>a===0))rec.auxZero++;
      }
      if(!points.has(s))points.set(s,[new Set,new Set,new Set,new Set]);
      const point=points.get(s);
      addCandidate(point[0],u,v);addCandidate(point[1],x,y);
      const outside=(a,b)=>a<0||a>1||b<0||b>1;
      if(outside(u,v))addCandidate(point[2],u-Math.floor(u),v-Math.floor(v));
      if(outside(x,y))addCandidate(point[3],x-Math.floor(x),y-Math.floor(y));
    }
    for(const [s,sets] of points){
      for(const k of inputs){
        const record=state.samples.get(resolve(row.textures[k]));
        for(const [i,xy] of sets.entries())if(xy.size){
          const set=record[s+'-UV'+(3+i%2)+(i>=2?'-wrapped':'')]??=new Set;
          for(const p of xy){if(set.size>=1024)break;set.add(p)}
        }
      }
    }
  }
  for(const {textures:t,selectors,controls} of rows.values()){
    const observations=['all',...selectors];
    for(const s of observations){
      const r=state.groups[s]??={cars:new Set,shaders:0,controlDistribution:{},paletteBound:0,slotTextures:{},diffusePairs:{},resolutionsEqual:0,definitions:{}};
      r.cars.add(owner);r.shaders++;
      if(t.tintpalettetex)r.paletteBound++;
      if(t.diffusetex){
        const key=resolve(t.diffusetex);state.diffuseKeys.add(key);
        const counts=r.diffuseTex??={};inc(counts,key);
      }
      const sig=Object.values(controls).join('/');
      inc(r.controlDistribution,sig);
      const pair=resolve(t.lyr0diffusetex)+'/'+resolve(t.lyr1diffusetex);
      inc(r.diffusePairs,pair);
      if(resolve(t.lyr0diffusetex)===resolve(t.lyr1diffusetex))r.resolutionsEqual++;
      if(catalog&&s!=='all'){
        const config=[catalog.p.readUInt32LE(12*s),catalog.m.readUInt32LE(36*s),catalog.m.readUInt32LE(36*s+16),catalog.m.readUInt32LE(36*s+20)].map(hex).join('/');
        inc((r.definitions[config]??={}),pair);
        const digest=catalog.recordHash[s];
        const exact=(r.complete??={})[digest]??={config,cars:new Map,pairs:{},diffuseTex:{}};
        const sharing=resolve(t.lyr0diffusetex)===resolve(t.lyr1diffusetex)?1:2;
        exact.cars.set(owner,(exact.cars.get(owner)||0)|sharing);
        inc(exact.pairs,pair);
        inc(exact.diffuseTex,t.diffusetex?resolve(t.diffusetex):'unbound');
      }
      for(const slot of inputs){
        const records=r.slotTextures[slot]??={},name=t[slot];
        const item=records[name]??={resolved:resolve(name),cars:new Set,shaders:0};
        item.cars.add(owner);item.shaders++;
      }
    }
  }
}
function summarize(groups,pixels){
  for(const g of Object.values(groups)){
    g.cars=g.cars.size;g.formats={};g.pixelCoverage={};
    for(const [name,dict] of Object.entries(g.slotTextures)){
      const formats=g.formats[name]={},coverage=g.pixelCoverage[name]={shaders:0,decoded:0,uniformAlpha255:0};
      for(const item of Object.values(dict)){
        item.cars=item.cars.size;
        const p=pixels[item.resolved];inc(formats,p.dxgi||'unknown',item.shaders);
        inc(coverage,'shaders',item.shaders);
        if(p.whole){
          inc(coverage,'decoded',item.shaders);
          if(p.whole.alphaNonOpaque===0)inc(coverage,'uniformAlpha255',item.shaders);
        }
      }
      assert.equal(coverage.shaders,g.shaders);
    }
    for(const e of Object.values(g.complete||{})){
      e.carsByPairing={alwaysSame:0,alwaysDifferent:0,mixed:0};
      for(const mask of e.cars.values())inc(e.carsByPairing,['','alwaysSame','alwaysDifferent','mixed'][mask]);
      e.cars=e.cars.size;
      e.shaders=Object.values(e.pairs).reduce((x,y)=>x+y,0);
      assert.equal(Object.values(e.carsByPairing).reduce((x,y)=>x+y,0),e.cars);
      assert.equal(Object.values(e.diffuseTex).reduce((x,y)=>x+y,0),e.shaders);
    }
    g.diffusePairs=ordered(g.diffusePairs);
  }
}
function survey(game){
  assert(game,'VW_GAME must refer to the clean 1.0.2.1 directory');
  const aliases=table(game),ids=Object.keys(V.compiler.lampIndex.cars).sort();
  const pack=withPack((read,stock)=>Object.fromEntries(stock.map(id=>{
    const db=read('stream',id),p=db.block('3d9aef8b').raw,m=db.block('f5908771').raw,b=db.block('b5feb11f').raw;
    const recordHash={};
    for(const s of wanted)recordHash[s]=hash(Buffer.concat([
      p.subarray(12*s,12*(s+1)),m.subarray(36*s,36*(s+1)),b.subarray(6*s,6*(s+1))
    ]));
    return [id,{p,m,recordHash}];
  })),game);
  const file=levelsFile(game),state={groups:{},samples:new Map,uv:{},diffuseKeys:new Set};
  try{
    for(const id of ids)collect(readTier(file,id,2),id,pack[id],aliases,state);
  }finally{file.close()}
  const {entries,coverage}=catalogue(game,new Set([...state.samples.keys(),...state.diffuseKeys]));
  const extra=Object.fromEntries([...state.diffuseKeys].map(key=>[key,entries.get(key)?.fmt||'absent']));
  const resolved=[...state.samples.keys()].filter(k=>entries.has(k)).length;
  const pixels=decode(entries,state.samples);
  summarize(state.groups,pixels);
  const skipped=Object.values(pixels).filter(r=>r.skip).reduce((out,r)=>{inc(out,r.skip);return out},{});
  const summary={models:ids.length,definitions:ids.filter(x=>pack[x]).length,aliases:aliases.size,
    catalogue:coverage,textureKeys:state.samples.size,resolved,decoded:Object.values(pixels).filter(x=>x.whole).length,skipped,
    diffuseTexMetadata:{keys:state.diffuseKeys.size,resolved:Object.values(extra).filter(x=>x!=='absent').length,dxgi:ordered(extra)}};
  return {summary,methods:[
    'High LOD, first level. Count each vehicle/shader pair once per material selector in indexed geometry. A shader can appear under multiple selectors.',
    'slotTextures use name and token. resolved follows one EDUP lookup. diffusePairs compare resolved keys. Only the main textures.rpf alias table is read.',
    'definitions are main/surface/layer0/layer1 for the matched vehicle, grouped by resolved pair. complete uses the full 54 byte SHA-256. Counts are shader records, not faces or material area.',
    'complete.carsByPairing classifies vehicles where both layers always reference the same resolved key, always differ, or both cases occur in one vehicle.',
    'Separate DiffuseTex (index 2) is only checked against pool metadata. Decoding coverage concerns only the four named layer textures.',
    'Whole top mip, decoded code values; BC5 reports RG only. BCPack7 uses the project stock menu code. Unsupported payloads are counted as missing. No data inferred from file names.',
    'Each UV probe uses up to 256 distinct vertex coordinates per draw, capped at 1024 per texture and selector, quantized to 1/8192 and nearest texel. Wrapped probes test only out-of-range coordinates under repeat. Both UV3 and UV4 are candidate inputs; no assumed shader equation.',
    'A whole atlas can contain unrelated regions. These are texture facts and possible input samples, not rendered colors, lighting or a calibrated response.'
  ],offsets:scalars,slotNumbers:expected,controlOrder:Object.keys(scalars),groups:state.groups,uv:state.uv,pixels:ordered(pixels)};
}
if(require.main===module){
  const r=survey(process.env.VW_GAME);
  const dir=path.join(__dirname,'../local/qa-124/texture-study');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'stock.json'),JSON.stringify(r,null,2)+'\n');
  console.log(JSON.stringify(r.summary));
  for(const s of [43,120])console.log(s,r.groups[s].shaders,r.groups[s].formats);
}
module.exports={survey,table,catalogue,top};
