'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),{crc32,deflateSync}=require('node:zlib');
const V=require('./workshop.cjs'),{bundle}=require('./browser.cjs');
const node=require('./colour-input.cjs');

function browser(){
  const sandbox=vm.createContext({VW:{model:V.model},fflate:globalThis.fflate,
    TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,DataView},{codeGeneration:{strings:false,wasm:false}});
  new vm.Script(bundle('./colour-input.cjs')).runInContext(sandbox);
  return sandbox.VW.native3engine;
}
function chunk(name,data=[]){
  const block=Buffer.alloc(12+data.length);
  block.writeUInt32BE(data.length);block.write(name,4);block.set(data,8);
  block.writeUInt32BE(crc32(block.subarray(4,-4)),block.length-4);
  return block;
}
function image({width=1,height=1,type=0,depth=1,palette,alpha,raw=[0,0],badAdler=false}={}){
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=depth;header[9]=type;
  const blocks=[Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header)];
  if(palette)blocks.push(chunk('PLTE',palette));
  if(alpha)blocks.push(chunk('tRNS',alpha));
  const compressed=deflateSync(Buffer.from(raw));
  if(badAdler)compressed[compressed.length-1]^=1;
  blocks.push(chunk('IDAT',compressed.subarray(0,1)),chunk('IDAT',compressed.subarray(1)),chunk('IEND'));
  return Buffer.concat(blocks);
}
function model(images){
  let byteOffset=0;
  const bufferViews=images.map(bytes=>{
    const view={byteOffset,byteLength:bytes.length};
    byteOffset+=bytes.length;
    return view;
  });
  return {document:{bufferViews,images:images.map((_,bufferView)=>({bufferView,mimeType:'image/png'}))},
    _source:{binary:Buffer.concat(images)}};
}
const requests=images=>images.map((_,imageIndex)=>({imageIndex}));
function fixture(depth,type){
  const levels=1<<depth,width=19,height=5,rgba=[],raw=[];
  const palette=Array.from({length:levels},(_,j)=>[255-j,4+j,7*j]);
  const indexed=[0,127,222].slice(0,levels-1);
  const key=levels/2;
  let last=[];
  for(let y=0;y<height;y++){
    // Set discarded bits rather than padding with zero. Predictions on
    // the following row must still use this complete final byte.
    let bits='';
    for(let x=0;x<width;x++){
      const value=(x+y*3)%levels;
      bits+=value.toString(2).padStart(depth,'0');
      const shade=value*255/(levels-1);
      if(type===3)rgba.push(...palette[value],indexed[value]??255);
      else rgba.push(shade,shade,shade,value===key?0:255);
    }
    const row=bits.padEnd(8*Math.ceil(bits.length/8),'1').match(/.{8}/g).map(word=>parseInt(word,2));
    raw.push(y);
    for(const [i,byte] of row.entries()){
      const left=row[i-1]??0,above=last[i]??0,corner=last[i-1]??0,estimate=left+above-corner;
      const near=[left,above,corner].reduce((u,v)=>Math.abs(v-estimate)<Math.abs(u-estimate)?v:u);
      raw.push((byte-[0,left,above,Math.floor((left+above)/2),near][y])&255);
    }
    last=row;
  }
  return {bytes:image({depth,type,width,height,raw,palette:type===3?palette.flat():null,
    alpha:type===3?indexed:[0,key]}),rgba:Uint8Array.from(rgba)};
}

for(const type of [0,3])test('Packed '+(type?'indexed':'grey')+' PNG decodes 1/2/4 bits, all filters and transparency in both runtimes',async()=>{
  const fixtures=[1,2,4].map(depth=>fixture(depth,type)),images=fixtures.map(f=>f.bytes);
  for(const codec of [node,browser()]){
    const audit={},maps=await codec.loadImages(model(images),requests(images),audit);
    assert.equal(maps.size,3);assert.equal(audit.failures.size,0);assert.equal(audit.resized,0);
    for(const [i,{rgba}] of fixtures.entries()){
      const value=maps.get(i);
      assert.deepEqual([value.width,value.height],[19,5]);
      assert.deepEqual(value.rgba,rgba);
    }
  }
});

test('Packed scanline, palette, transparency and work limits reject invalid PNGs before admitting later maps',async()=>{
  const badCrc=image();badCrc[32]^=1;
  const images=[
    badCrc,image({badAdler:true}),image({depth:1,type:2}),image({depth:2,type:6}),
    image({depth:4,type:4}),image({depth:3}),image({depth:2,alpha:[0,4]}),
    image({depth:4,alpha:[1,1]}),image({depth:1,raw:[0,0,0]}),image({width:9,raw:[0,0]}),
    image({type:3,depth:1,palette:[1,2,3,4,5,6,7,8,9]}),
    image({type:3,depth:2,palette:[1,2,3],alpha:[1,2]}),image({type:3,depth:4}),
    image({type:3,depth:4,palette:[1,2,3],raw:[0,16]}),image({width:4097}),image({height:4097}),
    image({width:3,type:3,depth:1,palette:[2,19,89],raw:[0,31]})
  ];
  const last=images.length-1;
  for(const codec of [node,browser()]){
    const audit={},maps=await codec.loadImages(model(images),requests(images),audit);
    assert.deepEqual([...maps.keys()],[last]);assert.equal(audit.failures.size,last);
    assert.equal(audit.failures.get(last-1),'size-limit');assert.equal(audit.failures.get(last-2),'size-limit');
    assert.deepEqual(maps.get(last).rgba,Uint8Array.of(2,19,89,255,2,19,89,255,2,19,89,255));
    assert.throws(()=>codec.png(images[last],2,1));
  }
});
