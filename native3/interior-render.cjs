'use strict';
const assert=require('node:assert/strict');
const pane=require('./interior-pane.cjs');
const V=require('./workshop.cjs'),P=require('./interior-plan.cjs'),display=require('./interior-display.cjs');
const streams=[1,12,13,14,15],abi='d85ed935e93800c8';
function rule(key,level,layer,refs,keys){
  const value=P.reference(key).rules[level][layer].rule;
  assert(value.abi===abi&&value.effect===(layer||level==='base'?0x476ac73a:0x4aa38282));
  assert.deepEqual(value.render,[0,0,0xff01]);
  const slots=value.slots.slice();
  if(key.startsWith('r:')){
    for(const i of [13,21])slots[i]=[refs.normal.key.toString(16),refs.normal.token];
  }
  return {keys,slots,uniforms:value.uniforms};
}
function bounds(ref){
  const {left,top,side,size:[w,h]}=ref.patch;
  assert(side>16&&left>=0&&top>=0&&left+side<=w&&top+side<=h);
  return {centre:[(left+side/2)/w-1,(top+side/2)/h],span:[(side-16)/w,(side-16)/h]};
}
// Recover an unscaled UV frame from the atlas. Fit each connected component
// independently so a separated island cannot squash its neighbours. Mesh
// indices, positions, normals, hierarchy and joins are never modified.
function remap(part,a,ref){
  const {positions:p,ids,badgeUV:src}=part,n=p.length/3,uv=new Float64Array(2*n);
  const {centre,span}=bounds(ref),S=V.compiler.badgeTextures.SIZE;
  const parents=Int32Array.from({length:n},(_,i)=>i);
  function root(i){
    while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i]}
    return i;
  }
  for(const {id,first,end} of part.cabinRanges??[{id:part.id,first:0,end:ids.length}]){
    const t=a.tiles[id],box=t.box??[0,0,1,1];
    const vertices=new Set();
    for(let j=first;j<end;j+=3){
      const x=root(ids[j]);
      for(let k=0;k<3;k++){
        const i=ids[j+k];parents[root(i)]=x;vertices.add(i);
        for(let d=0;d<2;d++)uv[2*i+d]=(src[2*i+d]*S-(d?t.y:t.x))*(box[d+2]-box[d])/(d?t.height:t.width);
      }
    }
    const islands=new Map();
    for(const i of vertices){
      const k=root(i);
      if(!islands.has(k))islands.set(k,{indices:[],area:0,surface:0,axis:[0,0,0]});
      islands.get(k).indices.push(i);
    }
    let surface=0,area=0;
    for(let j=first;j<end;j+=3){
      const i=ids[j],b=ids[j+1],c=ids[j+2],island=islands.get(root(i));
      const x=p[b*3]-p[i*3],y=p[b*3+1]-p[i*3+1],z=p[b*3+2]-p[i*3+2];
      const u=p[c*3]-p[i*3],v=p[c*3+1]-p[i*3+1],w=p[c*3+2]-p[i*3+2];
      const normal=[y*w-z*v,z*u-x*w,x*v-y*u],weight=Math.hypot(...normal);
      const det=Math.abs((uv[b*2]-uv[i*2])*(uv[c*2+1]-uv[i*2+1])-(uv[c*2]-uv[i*2])*(uv[b*2+1]-uv[i*2+1]));
      for(let d=0;d<3;d++)island.axis[d]+=Math.abs(normal[d]);
      area+=weight;surface+=det;island.area+=weight;island.surface+=det;
    }
    for(const island of islands.values()){
      const {indices,axis}=island;
      let density=surface>0&&area>0?Math.sqrt(surface/area):1;
      // A swatch carries no chart. Use the largest projected face area.
      if(!(island.surface>1e-14)){
        const d=axis.indexOf(Math.max(...axis));density=1;
        for(const i of indices){
          uv[2*i]=p[i*3+(d+1)%3];uv[2*i+1]=p[i*3+(d+2)%3];
        }
      }
      const lo=[Infinity,Infinity],hi=[-Infinity,-Infinity];
      for(const i of indices)for(let d=0;d<2;d++){
        const q=uv[2*i+d];lo[d]=Math.min(lo[d],q);hi[d]=Math.max(hi[d],q);
      }
      const scale=Math.min(ref.src.uv4Density/density,...span.map((s,d)=>s/Math.max(hi[d]-lo[d],1e-10)));
      assert(scale>0&&Number.isFinite(scale),'invalid surface density');
      for(const i of indices)for(let d=0;d<2;d++){
        const j=i*2+d;
        uv[j]=Math.round((centre[d]+scale*(uv[j]-(lo[d]+hi[d])/2))*8192)/8192;
      }
    }
  }
  return uv;
}
function apply(vb,part,a,level,layer){
  const key=part.interiorKey,ref=P.reference(key),{ctrl}=ref.rules[level][layer];
  const native=key.startsWith('s:'),uv=native?remap(part,a,ref):part.badgeUV;
  V.compiler._drawable.badgeVertices(vb,{...part,badgeUV:uv,badgeTangents:undefined});
  const view=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.length);
  assert.equal(ctrl[0]>>>24,V.compiler._drawable.surfaceSelector(part));
  for(const {ch,start,width} of vb.lanes){
    const value=ctrl[streams.indexOf(ch)];
    if(value!=null){
      assert.equal(width,4);
      for(let i=0;i<vb.count;i++)view.setUint32(start+4*i,value,true);
    }else if(native&&ch===3&&!layer&&level!=='base'){
      for(let i=0;i<vb.count;i++)for(let k=0;k<2;k++)
        view.setInt16(start+4*i+2*k,Math.round(ref.src.uv[3][k][0]*8192),true);
    }
  }
}
function table(buffer){
  const b=new DataView(buffer,16),u=o=>b.getUint32(o,true),w=o=>b.getUint16(o,true);
  const ptr=o=>{const x=u(o)-0x50000000;assert(x>0&&x<b.byteLength&&!u(o+4),'invalid material address');return x};
  const sg=ptr(ptr(24)+16),list=ptr(sg+16);
  return {b,u,w,ptr,list,count:w(sg+24)};
}
function first(buffer,a,level){
  return table(buffer).count-(P.passes(a,level).length+a.cabinNative.tiers[level].length)*(level==='mid'?2:1);
}
function binding(buffer,a,level,layer,shader){
  const passes=P.passes(a,level);
  return passes.length?passes[shader-first(buffer,a,level)-layer*passes.length]:undefined;
}
const screenShader=(...args)=>binding(...args)===P.displayKey;
function verifyMaterial(buffer,index,expected){
  const {b,u,w,ptr,list}=table(buffer),sh=ptr(list+8*index);
  assert.equal(V.vise.hashBytes(new Uint8Array(buffer,16+ptr(sh+32),792)),abi);
  assert.equal(w(sh+58),576);
  assert.deepEqual([u(sh+24),w(sh+56),u(sh+60)],[0,0,0xff01]);
  const data=ptr(ptr(sh+8)),tex=ptr(sh+16);
  assert.equal(tex-data,352);
  for(const [i,x] of expected.uniforms.entries())assert.equal(u(data+4*i),x,'interior constant mismatch');
  for(const [i,slot] of expected.slots.entries()){
    const offset=tex+i*8;
    if(!slot){assert(!u(offset)&&!u(offset+4));continue}
    const tag=ptr(ptr(offset)+48),prefix=ptr(tag)-5;
    assert.equal(u(prefix),6);
    assert.deepEqual([b.getBigUint64(tag+8,true).toString(16).padStart(16,'0'),u(prefix+8)],slot,'interior sampler mismatch');
  }
}
function verify({buffer,levels,gpu},a,level,surfaces,refs){
  const passes=P.passes(a,level);if(!passes.length)return;
  const start=first(buffer,a,level);assert(start>=5&&surfaces);
  for(const [layer,draws] of levels.entries()){
    const used=new Set();
    for(const [i,key] of passes.entries()){
      const sh=start+layer*passes.length+i;
      if(key===P.displayKey)display.verifyMaterial(buffer,gpu.byteOffset,sh,refs,display.ruleFor(a));
      else if(pane.is(key))pane.verifyMaterial(buffer,gpu.byteOffset,sh,a,key);
      else verifyMaterial(buffer,sh,rule(key,level,layer,refs));
    }
    for(const d of draws){
      const r=d.shader-start;
      if(r<0||r>=levels.length*passes.length)continue;
      assert.equal(Math.floor(r/passes.length),layer,'wrong interior shader tier');
      const key=passes[r%passes.length];
      assert(!surfaces.has(d.index),'duplicate interior shader');used.add(key);
      if(key===P.displayKey){
        assert.equal(d.effect,display.effect);display.verifyDraw(gpu,d);surfaces.set(d.index,'display');continue;
      }
      if(pane.is(key)){
        pane.verifyDraw(gpu,d);surfaces.set(d.index,'interior-glass');continue;
      }
      const ref=P.reference(key),entry=ref.rules[level][layer],{ctrl}=entry,f=d.vb.fields;
      assert.equal(d.effect,entry.rule.effect);
      for(const [j,ch] of streams.entries()){
        if(ctrl[j]==null)continue;
        assert.equal(f[ch]?.width,4);
        for(let i=0;i<d.vb.n;i++)assert.equal(gpu.getUint32(f[ch].offset+4*i,true),ctrl[j],'interior control mismatch');
      }
      const {centre,span}=bounds(ref);
      for(let i=0;i<d.vb.n;i++)for(let k=0;k<2;k++){
        const j=4*i+2*k,v=gpu.getInt16(f[4].offset+j,true);
        if(key.startsWith('s:'))assert(Math.abs(v/8192-centre[k])<=span[k]/2+1/8192,'interior UV outside patch');
        const target=key.startsWith('s:')&&!layer&&level!=='base'?Math.round(ref.src.uv[3][k][0]*8192):v;
        assert.equal(gpu.getInt16(f[3].offset+j,true),target,'interior primary UV mismatch');
      }
      surfaces.set(d.index,V.cabin.fromSelector(ctrl[0]>>>24));
    }
    assert.equal(used.size,passes.length,'unused interior shader');
  }
}
module.exports={rule,apply,verify,binding,screenShader,remap};
