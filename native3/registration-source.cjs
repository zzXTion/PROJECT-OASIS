'use strict';
// Desktop-only readers. Static web builds retain only the validated page
// offsets, lengths and digests in "index", never the source file reader.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{inflateSync}=require('node:zlib');
const sha=b=>createHash('sha256').update(b).digest('hex');
const align=n=>Math.ceil(n/16)*16;
function open(game,[filename,size,at,groups,total,digest,packedDigest]){
  const fd=fs.openSync(path.join(game,filename),'r');
  try{
    assert.equal(fs.fstatSync(fd).size,size);
    const length=groups.reduce((n,x)=>align(n)+Math.abs(x),0);
    const packed=Buffer.alloc(length);
    assert.equal(fs.readSync(fd,packed,0,length,at),length);assert.equal(sha(packed),packedDigest);
    let pos=0,remainder=total;
    const raw=Buffer.concat(groups.map(x=>{
      const buf=packed.subarray(pos,pos+Math.abs(x)),n=Math.min(65536,remainder);
      const part=x<0?buf:inflateSync(buf,{maxOutputLength:n});
      assert.equal(part.length,n);remainder-=n;pos+=align(buf.length);return part;
    }));
    assert.equal(remainder,0);assert.equal(sha(raw),digest);
    return raw;
  }finally{fs.closeSync(fd)}
}
const index={vehiclecontent:['packs.rpf',4798213264,199991296,[11164],30904,
    '5b62a70aaacac4c3200302cd9ffcf9c4620c8aa9e3e6507900b6e7d2c358c994',
    'a72b9b65e6772f0ad900e9af1b8c142356e96b679816f2feadb0f34cd66e9050']};
const src=fs.readFileSync(path.join(__dirname,'../desktop/GarageAddonIndex.cs'),'utf8');
for(const [,file,pos,size,packed,digest,pages] of src.matchAll(/\{"(vehicles_[\w-]+\.zmt)",new Source\((\d+)L,(\d+),"([a-f0-9]{64})","([a-f0-9]{64})",([-\d,]+)\)/g)){
  assert(!Object.hasOwn(index,file));
  index[file]=['levels.rpf',76155065056,+pos,pages.split(',').map(Number),+size,digest,packed];
}
assert.equal(Object.keys(index).length,21);
module.exports={index,open};
