'use strict';
// Development-only class statistics. No make, model name, individual vehicle
// row, or original address is selected as the output profile.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {readStock}=require('./handling-source.cjs');
const pools=[65,111,93,20,96,63,112,86];
function infer(st){
  const b=st.blocks.map(x=>Buffer.from(x));
  const ptr=(p,o)=>{const val=Number(b[p].readBigUInt64LE(o));return [val%1048576,Math.floor(val/1048576)]};
  const models=[];
  for(let i=0;i<st.count;i++){
    const at=i*72;if(b[79].readUInt32LE(at+16)!==8)continue;
    const [p,k]=ptr(79,at+24);if(p!==7)continue;
    const refs=Array.from({length:8},(_,i)=>ptr(7,k+8*i));
    if(refs.every(([p],j)=>p===pools[j])){
      const m=Object.fromEntries(refs);m[105]=ptr(96,m[96]+8)[1];m[13]=ptr(93,m[93]+16)[1];
      models.push(m);
    }
  }
  assert.equal(models.length,18);
  const records={};
  function add(name,pool,at,bytes,links={},filter=()=>true){
    const rows=models.filter(filter).map(m=>{
      const o=at(m);assert(o>=0&&o+bytes<=b[pool].length);
      return b[pool].subarray(o,o+bytes);
    });
    assert(rows.length>=3,name+' lacks independent samples');
    const words={};
    for(let j=0;j<bytes;j+=4){
      if(j in links||(j-4) in links)continue;
      const vals=rows.map(row=>row.readUInt32LE(j)),counts=new Map();
      for(const v of vals)counts.set(v,(counts.get(v)||0)+1);
      const sorted=[...counts].sort((a,b)=>b[1]-a[1]||a[0]-b[0]);
      let value=sorted[0][0];
      const numbers=rows.map(row=>row.readFloatLE(j)).sort((a,b)=>a-b);
      if(counts.size>1 && numbers.every(x=>x===0||(Math.abs(x)>=1e-7&&Math.abs(x)<1e6))){
        const tmp=Buffer.alloc(4);
        tmp.writeFloatLE((numbers[(numbers.length-1)>>1]+numbers[numbers.length>>1])/2);
        value=tmp.readUInt32LE(0);
      }else if(sorted[0][1]===1)value=0;
      if(value!==0)words[j]=value;
    }
    records[name]={pool,bytes,words,links};
  }
  const links={111:{184:'gears',200:'ratios'},93:{16:'engine',200:'mode'},96:{8:'axles',32:'surfaces'},63:{24:'pointMap'},86:{448:'traction',464:'options',504:'settings'}};
  for(const [i,pool] of pools.entries())add(String(pool),pool,m=>m[pool],[208,248,352,48,72,56,40,528][i],links[pool]);
  const child=(name,p,o,dest,size,links={},filter)=>add(name,dest,m=>{
    const [target,at]=ptr(p,m[p]+o);assert.equal(target,dest);return at;
  },size,links,filter);
  const length=(p,o,n)=>m=>b[p].readUInt16LE(m[p]+o)===n;
  child('gears',111,184,16,32,{},length(111,192,8));
  child('ratios',111,200,16,48,{},length(111,208,12));
  child('engine',93,16,13,48,{32:'curve'});
  child('curve',13,32,118,240,{},length(13,40,12));
  child('mode',93,200,88,8);
  child('axles',96,8,105,480,{32:'axleFront',272:'axleRear'},m=>length(105,24,4)(m)&&length(105,264,4)(m));
  child('axleFront',105,32,27,64,{},length(105,24,4));
  child('axleRear',105,272,27,64,{},length(105,264,4));
  // Each map has TWO buckets of 16 slots. Pool 47's first bucket is
  // entirely vacant, while the second owns five independent point lists.
  for(const [name,p,o,dest,width,items] of [
    ['surfaces',96,32,35,12,10],['traction',86,448,36,36,10],['pointMap',63,24,47,112,5]
  ]){
    const stride=16+16*width,links={};
    for(const m of models){
      assert.equal(b[p].readUInt32LE(m[p]+o-8),2);
      assert.equal(b[p].readUInt32LE(m[p]+o-4),items);
      const [pool,start]=ptr(p,m[p]+o);assert.equal(pool,dest);
      assert(start+2*stride<=b[pool].length);
      let used=0;
      for(let i=0;i<2;i++)for(let j=0;j<16;j++){
        const t=start+i*stride,tag=b[pool][t+j];
        if(tag===128)continue;
        const key=b[pool].readUInt32LE(t+16+j*width);
        assert.equal(key&255,128*i+tag);used++;
      }
      assert.equal(used,items);
    }
    if(dest===47)for(let j=0;j<5;j++)links[stride+16+width*j+24]='pointList'+j;
    child(name,p,o,dest,2*stride,links);
  }
  for(const [j,n] of [1,1,4,1,1].entries())add('pointList'+j,6,m=>{
    const [,start]=ptr(63,m[63]+24),field=start+1808+16+j*112+24;
    const [target,off]=ptr(47,field);
    assert.equal(target,6);assert.equal(b[47].readUInt32LE(field+8),n*65537);
    return off;
  },n*80);
  child('options',86,464,56,20,{},length(86,456,5));
  child('settings',86,504,8,104,{},length(86,512,2));
  Object.assign(records[111].words,{192:0x80008,208:0xc000c});
  records.engine.words[40]=0xc000c;delete records.engine.words[8];
  records[86].words[512]=0x20002;
  return records;
}
if(require.main===module){
  const profiles=infer(readStock(process.env.VW_GAME));
  fs.writeFileSync(path.join(__dirname,'profiles.json'),JSON.stringify(profiles));
  console.log(Object.keys(profiles).length,'component structures derived.');
}
module.exports={infer};
