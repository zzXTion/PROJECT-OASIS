'use strict';
const assert=require('node:assert/strict');
const V=require('./workshop.cjs');
const diode=require('./diode-strip.cjs');

// Draws combine all atlas parts of a joint. Count indexed triangles, not
// loose vertices, and report shared UV swatches only once per joint.
const key=t=>[t.x,t.y,t.width,t.height].join('/');
function verifyEmblems({levels,gpu},bones,appearance,lamps,level){
  if(!appearance?.emblems?.length)return [];
  const passCount=require('./atlas-shader.cjs').passes(appearance,null,level).length;
  const {tiles,emblems}=appearance,groups=[],links=new Map(),uses=new Map();
  for(const t of Object.values(tiles))uses.set(key(t),(uses.get(key(t))||0)+1);
  for(const {id,link,faces} of emblems){
    const t=tiles[id];
    assert(t&&[t.x,t.y,t.width,t.height].every(Number.isSafeInteger)&&t.x>=0&&t.y>=0&&
      t.width>0&&t.height>0&&t.x+t.width<=2048&&t.y+t.height<=2048,'invalid emblem tile '+id);
    if(!links.has(link))links.set(link,new Map());
    const byTile=links.get(link),k=key(t);
    if(!byTile.has(k)){
      // Native UVs are packed as 1/8192, i.e. four units per atlas texel.
      const row={ids:[],link,sourceFaces:0,shared:uses.get(k)>1,index:groups.length,
        x:t.x*4,y:t.y*4,right:(t.x+t.width)*4,bottom:(t.y+t.height)*4};
      byTile.set(k,row);groups.push(row);
    }
    const row=byTile.get(k);
    row.ids.push(id);row.sourceFaces+=faces;
  }
  assert(levels.length,'missing emblem layers');
  return levels.map((draws,layer)=>{
    const counts=new Uint32Array(groups.length),atlasShader=diode.atlasStart(draws,lamps,level,appearance)+require('./interior-plan.cjs').extra(appearance,level)+layer*passCount;
    for(const draw of draws){
      // paint.checkDraws already verifies the shader, selector and rigid
      // ownership of every vertex, including the second pass in mid.
      if(draw.shader!==atlasShader)continue;
      const {fields,n}=draw.vb;
      const bone=gpu.getUint16(fields[8].offset,true),rows=links.get(bones[bone]?.name);
      if(!rows)continue;
      const uv=fields[3],normal=fields[4];
      assert(uv?.width===4&&normal?.width===4,'invalid emblem UV lanes');
      const refs=new Int32Array(n).fill(-1),targets=Array.from(rows.values());
      for(let i=0;i<n;i++){
        const word=gpu.getUint32(uv.offset+4*i,true),x=word&65535,y=word>>>16;
        for(const r of targets){
          if(x<r.x||x>r.right||y<r.y||y>r.bottom)continue;
          assert.equal(gpu.getUint32(normal.offset+4*i,true),word,'emblem normal UV mismatch');
          refs[i]=r.index;
          break;
        }
      }
      const ids=V.native.fragment.indices(gpu,draw);
      for(let j=0;j<ids.length;j+=3){
        const a=refs[ids[j]],b=refs[ids[j+1]],c=refs[ids[j+2]];
        assert(a===b&&a===c,'triangle crosses emblem tile boundary');
        if(a>=0)counts[a]++;
      }
    }
    return groups.map(({ids,link,sourceFaces,shared,index})=>{
      const faces=counts[index];
      assert(faces>0,'missing emblem draw '+link+' '+ids.join(','));
      // Other parts may have the same constant colour on the same joint.
      // Their faces cannot be distinguished using the GPU streams alone.
      assert(shared||faces<=sourceFaces,'excess emblem faces '+link);
      return {ids,link,faces,sourceFaces,shared,reduced:faces<sourceFaces};
    });
  });
}
module.exports={verifyEmblems};
