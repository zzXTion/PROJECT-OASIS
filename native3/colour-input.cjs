'use strict';
const {crc32}=require('node:zlib');
const V=require('./workshop.cjs');
const MiB=1048576,MAX_BYTES=24*MiB,MAX_EDGE=4096,MAX_PIXELS=32*MiB;
const check=ok=>{if(!ok)throw Error('主色贴图格式无效或尺寸超限')};

// PNG IDATs form one zlib stream. fflate truncates a decoded stream to
// out.length, so allow one extra byte and require exactly the declared size.
function inflate(data,length){
  check(data.length>=8&&!(data[1]&32));
  const raw=globalThis.fflate.unzlibSync(data,{out:new Uint8Array(length+1)});
  check(raw.length===length);
  let a=1,b=0;
  for(let i=0;i<raw.length;){
    const end=Math.min(i+5552,raw.length);
    for(;i<end;i++){a+=raw[i];b+=a}
    a%=65521;b%=65521;
  }
  check(new DataView(data.buffer,data.byteOffset).getUint32(data.length-4)===b*65536+a);
  return raw;
}
function paeth(a,b,c){
  const x=Math.abs(b-c),y=Math.abs(a-c),z=Math.abs(a+b-2*c);
  return x<=y&&x<=z?a:y<=z?b:c;
}
function png(bytes,width,height){
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  const type=bytes[25],channels=type===6?4:type===2?3:type===4?2:1;
  check(d.getUint32(8)===13&&d.getUint32(12)===0x49484452&&
    bytes[24]===8&&[0,2,3,4,6].includes(type)&&!bytes[26]&&!bytes[27]&&!bytes[28]);
  let palette,alpha,end=false,afterData=false,total=0,chunks=0;
  const blocks=[];
  for(let p=8;p<bytes.length;){
    check(++chunks<=8192&&p+12<=bytes.length);
    const size=d.getUint32(p),tag=d.getUint32(p+4),start=p+8,next=start+size;
    check(next+4<=bytes.length&&crc32(bytes.subarray(p+4,next))===d.getUint32(next));
    if(tag!==0x49444154&&blocks.length)afterData=true;
    switch(tag){
      case 0x49484452:check(p===8);break; // IHDR
      case 0x504c5445: // PLTE
        check(type!==0&&type!==4&&!palette&&!alpha&&!blocks.length&&size>0&&size<=768&&size%3===0);
        palette=bytes.subarray(start,next);break;
      case 0x74524e53: // tRNS
        check(!alpha&&!blocks.length&&(type===3&&palette&&size>0&&size<=palette.length/3||
          type===0&&size===2&&!bytes[start]||type===2&&size===6&&!bytes[start]&&!bytes[start+2]&&!bytes[start+4]));
        alpha=bytes.subarray(start,next);break;
      case 0x49444154: // IDAT
        check(!afterData&&(type!==3||palette));
        blocks.push(bytes.subarray(start,next));total+=size;break;
      case 0x49454e44:check(!size&&next+4===bytes.length);end=true;break; // IEND
      default:check(tag&0x20000000); // Only ancillary chunks may be skipped.
    }
    p=next+4;
  }
  check(end&&total>0);
  let compressed=blocks[0];
  if(blocks.length>1){
    compressed=new Uint8Array(total);
    let pos=0;
    for(const b of blocks){compressed.set(b,pos);pos+=b.length}
  }
  const stride=1+channels*width,raw=inflate(compressed,height*stride);
  const rgba=new Uint8Array(4*width*height);
  let dst=0;
  for(let y=0;y<height;y++){
    const row=y*stride,filter=raw[row];
    check(filter<=4);
    if(filter)for(let j=row+1;j<row+stride;j++){
      const left=j>row+channels?raw[j-channels]:0,up=y?raw[j-stride]:0;
      const diag=y&&j>row+channels?raw[j-stride-channels]:0;
      raw[j]+=filter===1?left:filter===2?up:filter===3?(left+up)>>>1:paeth(left,up,diag);
    }
    if(type===6){
      rgba.set(raw.subarray(row+1,row+stride),dst);dst+=4*width;
    }else for(let j=row+1;j<row+stride;j+=channels){
      if(type===0||type===4){
        const gray=raw[j];
        rgba[dst++]=gray;rgba[dst++]=gray;rgba[dst++]=gray;
        rgba[dst++]=type===4?raw[j+1]:gray===alpha?.[1]?0:255;
      }else if(type===3){
        const index=raw[j],off=index*3;check(off<palette.length);
        rgba[dst++]=palette[off];rgba[dst++]=palette[off+1];rgba[dst++]=palette[off+2];
        rgba[dst++]=alpha?.[index]??255;
      }else{
        const r=raw[j],g=raw[j+1],b=raw[j+2];
        rgba[dst++]=r;rgba[dst++]=g;rgba[dst++]=b;
        rgba[dst++]=alpha&&r===alpha[1]&&g===alpha[3]&&b===alpha[5]?0:255;
      }
    }
  }
  return {width,height,rgba};
}

// Read dimensions before asking a browser codec to allocate any pixels.
function dimensions(bytes,type){
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  if(type==='image/png'&&d.getUint32(0)===0x89504e47&&d.getUint32(4)===0x0d0a1a0a&&
    d.getUint32(8)===13&&d.getUint32(12)===0x49484452)return [d.getUint32(16),d.getUint32(20)];
  if(type==='image/jpeg'&&d.getUint16(0)===0xffd8){
    let p=2;
    while(p+4<=bytes.length&&bytes[p++]===0xff){
      while(bytes[p]===0xff)p++;
      const marker=bytes[p++],size=d.getUint16(p);
      check(size>=2&&p+size<=bytes.length&&marker!==0xda);
      if([0xc0,0xc1,0xc2].includes(marker)&&size>=8)return [d.getUint16(p+5),d.getUint16(p+3)];
      p+=size;
    }
  }
  if(type==='image/webp'&&d.getUint32(0)===0x52494646&&d.getUint32(8)===0x57454250){
    const mode=d.getUint32(12);
    if(mode===0x56503820)return [d.getUint16(26,true)&16383,d.getUint16(28,true)&16383];
    if(mode===0x5650384c){
      const bits=d.getUint32(21,true);return [(bits&16383)+1,(bits>>>14&16383)+1];
    }
    if(mode===0x56503858&&!(bytes[20]&2)){
      const u24=p=>d.getUint16(p,true)+bytes[p+2]*65536;
      return [u24(24)+1,u24(27)+1];
    }
  }
  return [0,0];
}
async function browserImage(blob,width,height){
  const bitmap=await createImageBitmap(blob,{imageOrientation:'none'});
  try{
    check(bitmap.width===width&&bitmap.height===height);
    const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(width,height):
      Object.assign(document.createElement('canvas'),{width,height});
    const ctx=canvas.getContext('2d');
    ctx.drawImage(bitmap,0,0);
    const pixels=ctx.getImageData(0,0,width,height).data;
    return {width,height,rgba:new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength)};
  }finally{bitmap.close()}
}

async function loadImages(model,parts){
  const result=new Map(),seen=new Set();
  let pixels=MAX_PIXELS,remaining=128*MiB;
  for(const {imageIndex:i} of parts){
    if(!Number.isInteger(i)||i<0||seen.has(i))continue;
    if(seen.size>=256||!pixels||!remaining)break;
    seen.add(i);
    const spec=model.document.images?.[i];
    if(!spec)continue;
    const limit=Math.min(MAX_BYTES,remaining);
    if(spec.uri?spec.uri.length>4*Math.ceil(limit/3)+64:
      model.document.bufferViews?.[spec.bufferView]?.byteLength>limit)continue;
    try{
      const blob=V.model.image(model,i);
      if(!blob?.size||blob.size>limit)continue;
      remaining-=blob.size;
      const bytes=new Uint8Array(await blob.arrayBuffer());
      const [width,height]=dimensions(bytes,blob.type);
      if(!width||!height||width>MAX_EDGE||height>MAX_EDGE||width*height>pixels)continue;
      pixels-=width*height;
      if(blob.type==='image/png'&&bytes[24]===8&&[0,2,3,4,6].includes(bytes[25])&&!bytes[28]){
        result.set(i,png(bytes,width,height));
      }else if(typeof createImageBitmap==='function'){
        result.set(i,await browserImage(blob,width,height));
      }
    }catch{
      // A missing image leaves this material on its base colour.
    }
  }
  return result;
}
module.exports={loadImages};
