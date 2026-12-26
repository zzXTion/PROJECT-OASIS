'use strict';
// Operates on a build-local copy in vehicle metres. The editor mesh, references
// in lampAreas and the triangle numbering in the saved GLB are never edited.
const assert=require('node:assert/strict');
const {model}=require('./workshop.cjs');
const label=p=>(p.name||'')+' '+(p.material||'');
const optical=/glass|lens|(?:^|[ _-])gls(?:[ _-]|$)|透镜|灯罩|灯玻璃/i;
const source=/emiss|lights?[_ -]?(?:source|mask)|lmask|emitter|led\b|发光|灯芯/i;
const fixture=/lamp|headlight|taillight|foglight|sidemarker|indicator|车灯|透镜|灯罩|灯芯|前灯|大灯|尾灯/i;
const windowName=/window|windshield|windsheild|windscreen|sunroof|玻璃窗|车窗|天窗|挡风/i;
const rearGlassName=/(?:^|[^a-z0-9])rear[ ._-]*glass(?:$|[^a-z0-9])/i;
const forbidden=/interior|dashboard|mirror|instrument|gauge|decal|sticker|badge|emblem|grille|platelight|仪表|后视镜|贴花|车标|牌照灯/i;
const protectedNode=/^(?:wheel_|steering|mirror_|window_|windscreen|plate_|seat_)/;
const key=(b,k)=>(b[k]+b[k+3])/2;
const span=(b,k)=>b[k+3]-b[k];
const solid=p=>!!(p.lampEmitter||Number.isInteger(p.lampTexture)||source.test(label(p)));
function blocked(p){
  return p.pane||p.mirrorLens||p.fixedGlass||p.auxiliaryDoor||p.edit?.glassBinding||
    protectedNode.test(p.link)||['车轮','车牌','车标','后视镜','内饰'].includes(p.role);
}
function extents({positions:v,indices:t}){
  const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(const i of t)for(let j=0;j<3;j++){
    const x=v[3*i+j];
    b[j]=Math.min(b[j],x);
    b[j+3]=Math.max(b[j+3],x);
  }
  return b;
}
// A front-facing projection is useful for headlamps but not for a wrap-around
// strip. Use all three dimensions here and prefer leaving an uncertain cover
// alone over adding a second sheet to the same lamp.
function nearCover(b,q){
  if(!q||Math.sign(key(b,1))!==Math.sign(key(q,1)))return false;
  const sign=key(b,1)<0?-1:1;
  const gap=(key(q,1)-key(b,1))*sign;
  if(gap>(span(b,1)+span(q,1))*.5+.35||gap<-(span(b,1)+span(q,1))*.5-.022)return false;
  return b[0]<=q[3]+.014&&q[0]<=b[3]+.014&&b[2]<=q[5]+.012&&q[2]<=b[5]+.012;
}
function optionsOf(input={}){
  const record=o=>o&&typeof o==='object'&&!Array.isArray(o);
  assert(record(input)&&Object.keys(input).every(k=>k==='mode'||k==='parts'),'无效的灯罩设置');
  const {mode='auto',parts={}}=input;
  assert(['auto','off','assist'].includes(mode)&&record(parts)&&Object.keys(parts).length<=30000,'无效的灯罩模式');
  for(const [id,kind] of Object.entries(parts)){
    assert(id.length&&id.length<=256&&!['__proto__','prototype','constructor'].includes(id)&&
      ['cover','core','housing','exclude'].includes(kind),'无效的灯罩分件设置');
  }
  return {mode,parts};
}
function islands(p){
  if(p.indices.length<=3||p.indices.length>300000||!(p.positions instanceof Float32Array))return [p];
  // A fresh object intentionally resets any editor-relative _sourceVertices.
  const sections=model.pieces({...p,vertices:p.positions.length/3});
  return sections?.length&&sections.length<=1024?sections:[p];
}
function coverBounds(p){
  const b=p.bounds;
  if(b[1]*b[4]>0&&b[0]*b[3]>0)return [b];
  return islands(p).map(q=>q.bounds);
}
// A generic transparent sheet needs positive evidence. Probe several face
// centres on the emitter and collect forward intersections with the candidate.
// This only decides whether to separate an entire island, never cuts a face.
function ahead(core,cover,threshold){
  const b=core.bounds,q=cover.bounds;
  if(!nearCover(b,q))return false;
  const dir=key(b,1)>0?1:-1;
  const v=core.positions,t=core.indices,w=cover.positions,s=cover.indices;
  const stride=3*Math.max(1,Math.ceil(t.length/(3*20)));
  let count=0,hits=0;
  for(let j=0;j<t.length;j+=stride){
    count++;
    const point=k=>(v[3*t[j]+k]+v[3*t[j+1]+k]+v[3*t[j+2]+k])/3;
    const x=point(0),y=point(1),z=point(2);
    if(x<q[0]||x>q[3]||z<q[2]||z>q[5])continue;
    for(let i=0;i<s.length;i+=3){
      const a=s[i]*3,b=s[i+1]*3,c=s[i+2]*3;
      const u=w[b]-w[a],v1=w[b+2]-w[a+2],u2=w[c]-w[a],v2=w[c+2]-w[a+2];
      const det=u*v2-u2*v1;
      if(Math.abs(det)<1e-12)continue;
      const dx=x-w[a],dz=z-w[a+2],r=(dx*v2-dz*u2)/det,h=(dz*u-dx*v1)/det;
      if(r< -1e-5||h< -1e-5||r+h>1.00001)continue;
      const gap=dir*(w[a+1]*(1-r-h)+w[b+1]*r+w[c+1]*h-y);
      if(gap>threshold&&gap<=.35){hits++;break}
    }
  }
  return count>0&&hits>=Math.ceil(count*.35);
}
// Group the original editor indices by *source*, before the physical damage
// pass can split a lens again. Every resulting cover will carry the same
// remainder, so either side can safely be drawn first in the test bench.
function remainder(p,labels,source){
  if(!source||source.indices.length===p.indices.length){
    return labels?p.indices.filter((v,i)=>!labels[Math.floor(i/3)]):undefined;
  }
  // Door classification can lift small pieces out of a shared primitive
  // before cover detection. Resolve its compact indices against the editor
  // vertices, preserving the winding and indices of every other triangle.
  if(!p._sourceVertices)return;
  const face=(v,i)=>[v[i],v[i+1],v[i+2]].sort((a,b)=>a-b).join('/');
  const cut=new Set(),original=p.indices.map(i=>p._sourceVertices[i]);
  for(let i=0;i<original.length;i+=3)if(!labels||labels[i/3])cut.add(face(original,i));
  const result=[],indices=source.indices;
  for(let i=0;i<indices.length;i+=3)if(!cut.has(face(indices,i)))
    result.push(indices[i],indices[i+1],indices[i+2]);
  return Uint32Array.from(result);
}
function separate(p,chosen,source){
  const selected=new Uint8Array(p.positions.length/3);
  for(const q of chosen)for(const v of q._sourceVertices)selected[v]=1;
  const labels=new Uint8Array(p.indices.length/3);
  for(let i=0;i<labels.length;i++)labels[i]=selected[p.indices[3*i]];
  const pair=model.partitionFaces({...p},labels,2);
  for(const q of pair){
    if(!p.lampUV)continue;
    if(p.lampUV===p.uv){q.lampUV=q.uv;continue}
    q.lampUV=new Float32Array(q.vertices*2);
    for(const [i,j] of q._sourceVertices.entries()){
      q.lampUV[i*2]=p.lampUV[j*2];q.lampUV[i*2+1]=p.lampUV[j*2+1];
    }
  }
  pair[1].id=p.id+'@cover';
  pair[1].coverRemainder=remainder(p,labels,source);
  return pair;
}
function assign(p,role,sourceId){
  p.coverRole=role;
  if(role==='exclude')return;
  p.role='车灯';p.paintable=false;
  if(role==='housing'){
    p.keep=true;p.lampHousing=true;
    // The structural shell retains its damage mount. A source emissive
    // texture must not nominate this part for automatic light fitting.
    p.lampEmitter=false;
    return;
  }
  if(role==='core'){
    p.lampCore=true;
    return;
  }
  p.keep=true;p.coverSourceId=sourceId;
  p.alphaMode='BLEND';
  if(!Number.isFinite(p.alpha)||p.alpha<=0||p.alpha>=1)p.alpha=.14;
  if(p.uv)p.lampUV=p.uv;
}
function prepare(parts,bounds,input,isLens,editor){
  const {mode,parts:overrides}=optionsOf(input);
  const originals=new Map((editor?.parts||[]).map(p=>[p.id,p]));
  const width=span(bounds,0),length=span(bounds,1),height=span(bounds,2);
  const rows=[],out=[],emitters=[],stored=new Map();
  const command=p=>Object.hasOwn(overrides,p.id)?overrides[p.id]:undefined;
  const pieces=p=>{
    if(!stored.has(p))stored.set(p,islands(p));
    return stored.get(p);
  };
  const end=b=>Math.abs(key(b,1)-key(bounds,1))>.23*length&&span(b,1)<.26*length&&span(b,2)<.45*height;
  const transparent=p=>p.alphaMode==='BLEND'&&p.alpha>0&&p.alpha<1;
  if(mode!=='off'||Object.keys(overrides).length)for(const p of parts){
    if(blocked(p)||forbidden.test(label(p))||command(p)&&command(p)!=='core')continue;
    if(command(p)!=='core'&&(p.role!=='车灯'||isLens(p,bounds)||!solid(p)&&p.alphaMode==='BLEND'))continue;
    if(!solid(p)&&/housing|plastic|rubber|chrome|metal|backfac|灯壳|支架/i.test(label(p)))continue;
    for(const q of pieces(p))if(end(q.bounds)&&emitters.length<2048)emitters.push({q,p});
  }
  let work=4000000;
  for(const p of parts){
    const manual=command(p),name=label(p),faces=p.indices.length/3;
    const row=(role,reason,coverFaces=0,split=false)=>rows.push({id:p.id,role,reason,faces,coverFaces,split});
    const original=originals.get(p.id);
    function whole(role,reason){
      assign(p,role,p.id);
      if(role==='cover')p.coverRemainder=remainder(p,null,original);
      row(role,reason,role==='cover'?faces:0,!!p.coverRemainder?.length);
      out.push(p);
    }
    if(manual==='exclude'){
      assign(p,manual,p.id);row(manual,'manual');out.push(p);continue;
    }
    if(blocked(p)){
      if(manual)row('exclude','protected');
      out.push(p);continue;
    }
    // Rear-window geometry can overlap tail emitters in projection. Use the
    // existing window-island checks for this naming variant in automatic fits.
    const window=windowName.test(name)||
      (!manual&&p.role==='玻璃'&&rearGlassName.test(name)&&!fixture.test(name));
    if(manual&&!window){
      whole(manual,'manual');continue;
    }
    if(mode==='off'&&!manual){
      if(isLens(p,bounds))assign(p,'exclude',p.id);
      p.skipCoverRecognition=true;
      out.push(p);continue;
    }
    if(!transparent(p)||forbidden.test(name)||p.role!=='车灯'&&p.role!=='玻璃'&&!optical.test(name)&&!fixture.test(name)){
      if(manual)row('exclude','protected');
      out.push(p);continue;
    }
    const known=isLens(p,bounds)||(!window&&optical.test(name)&&fixture.test(name)&&
      end(p.bounds)&&(!solid(p)||p.alpha<.9));
    if(known&&optical.test(name)){
      // Explicitly modelled inner optics, tinted rims and outer lenses stay
      // separate, even when their projected areas almost coincide.
      whole('cover','optical');continue;
    }
    const chunks=pieces(p),selected=[];
    const opticalGroup=!window&&p.role==='车灯'&&optical.test(name)&&(!solid(p)||p.alpha<.9);
    const canSplitEmitter=p.role==='车灯'&&!window&&!optical.test(name)&&p.alpha<.85&&chunks.length>1;
    for(const q of chunks){
      const b=q.bounds;
      if(!end(b))continue;
      if(window&&(span(b,0)>.42*width||span(b,2)>.21*height||
        Math.abs(key(b,1)-key(bounds,1))<.34*length||span(b,1)>.15*length))continue;
      if(opticalGroup){selected.push(q);continue}
      const match=(core,minDepth)=>{
        if(!nearCover(core.bounds,b)||work<=0)return false;
        work-=Math.min(20,core.indices.length/3)*(q.indices.length/3);
        return ahead(core,q,minDepth);
      };
      if(!solid(p)&&emitters.some(e=>e.p!==p&&match(e.q,.0001))||
         canSplitEmitter&&chunks.some(core=>core!==q&&end(core.bounds)&&match(core,.001))){
        selected.push(q);
      }
    }
    if(selected.length&&selected.length<chunks.length){
      const role=manual||'cover';
      const [rest,cover]=separate(p,selected,original);
      assign(cover,role,p.id);
      if(canSplitEmitter){
        rest.lampEmitter=true;
        // The remaining meshes can still be split by the damage pass.
        rest.coverRole='core';rest.lampCore=true;
      }
      out.push(rest,cover);
      row(role,'islands',role==='cover'?cover.indices.length/3:0,true);
    }else{
      if(known||selected.length&&(opticalGroup||!solid(p))){
        whole(manual||'cover',manual?'manual':known||opticalGroup?'optical':'overlap');
        continue;
      }else if(manual)row('exclude','protected');
      out.push(p);
    }
  }
  parts.length=0;
  for(const p of out)parts.push(p);
  return {mode,parts:rows,...(Object.keys(overrides).length?{overrides:{...overrides}}:{})};
}
module.exports={prepare,nearCover,extents,optionsOf,coverBounds};
