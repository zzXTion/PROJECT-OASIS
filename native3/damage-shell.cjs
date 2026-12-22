'use strict';
const assert=require('node:assert/strict');
const {compiler}=require('./workshop.cjs');
const {sample,coverage}=require('./panel-surface.cjs');
const {coordinates}=require('./source-colours.cjs');
const thicknessMm={bonnet:8,boot:8,bumper:7,fender:6,spoiler:5,mirror:3};
const axes=[0,1,2];

// Weld coincident UV and normal seams for boundary detection only. Neither
// the exterior's original vertex indices nor its shading are modified.
function topology({positions:v,indices:t,normals:n}){
  const points=[],normals=[],keys=new Map(),edges=new Map(),ids=new Uint32Array(v.length/3);
  for(let i=0;i<v.length;i+=3){
    const key=v[i]+','+v[i+1]+','+v[i+2];
    if(!keys.has(key)){
      keys.set(key,points.length);
      points.push([v[i],v[i+1],v[i+2]]);normals.push([0,0,0]);
    }
    const j=ids[i/3]=keys.get(key);
    for(const k of axes)normals[j][k]+=n[i+k];
  }
  const size=points.length;
  for(let i=0;i<t.length;i+=3)for(const k of axes){
    const a=ids[t[i+k]],b=ids[t[i+(k+1)%3]];
    if(a===b)continue;
    const key=Math.min(a,b)*size+Math.max(a,b);
    const count=(edges.get(key)||0)+(a<b?1:-1);
    if(count)edges.set(key,count);else edges.delete(key);
  }
  const boundary=[];
  for(const [key,count] of edges){
    const a=Math.floor(key/size),b=key%size;
    for(let j=0;j<Math.abs(count);j++)boundary.push(count>0?[a,b]:[b,a]);
  }
  const unit=normals.map(p=>{
    const l=Math.hypot(...p);
    return l>1e-8?p.map(x=>x/l):null;
  });
  for(let i=0;i<ids.length;i++)if(!unit[ids[i]]){
    const v=axes.map(k=>n[3*i+k]),length=Math.hypot(...v);
    unit[ids[i]]=length>1e-8?v.map(x=>x/length):[0,0,1];
  }
  return {points,unit,boundary,ids};
}
function prepare({parts,damageParts=[]}){
  const targets=new Map(),panels=[];
  for(const child of damageParts){
    const {name,role}=child;
    if(!Object.hasOwn(thicknessMm,role))continue;
    const items=parts.filter(p=>p.link===name&&!p.pane&&!p.mirrorLens&&!['玻璃','车灯','车标'].includes(p.role)&&
      (!p.alphaMode||p.alphaMode==='OPAQUE')&&(p.alpha==null||p.alpha>=.995));
    const bounds=[0,1,2,3,4,5].map(i=>(i<3?Math.min:Math.max)(...items.map(p=>p.bounds[i])));
    for(const p of items){
      if(p.panelSupport||/glass|decal|lens|window|贴花|玻璃|镜片/i.test(p.name+' '+p.material))continue;
      const s=sample(p);
      if(s.area<.003)continue;
      const backed=coverage(s,items);
      if(backed>=.18||!topology(p).boundary.length)continue;
      const row={name,id:p.id,backed,thicknessMm:thicknessMm[role]};
      panels.push(row);targets.set(p.id,{...row,bounds});
    }
  }
  return {targets,report:{panels}};
}
function inner(p,target,tile){
  const {points,unit,boundary,ids}=topology(p),{bounds,thicknessMm}=target;
  const size=points.length,vertices=size+boundary.length*4;
  const positions=new Float32Array(3*vertices),normals=new Float32Array(3*vertices);
  const indices=new Uint32Array(p.indices.length+6*boundary.length);
  // Stay inside the original damage cage, even for completely flat panels.
  for(const [i,q] of points.entries())for(const k of axes){
    const value=q[k]-unit[i][k]*thicknessMm/1000;
    positions[3*i+k]=Math.min(4,bounds[3+k]+.0025,Math.max(-4,bounds[k]-.0025,value));
    normals[3*i+k]=-unit[i][k];
  }
  for(let j=0;j<p.indices.length;j+=3){
    indices[j]=ids[p.indices[j]];
    indices[j+1]=ids[p.indices[j+2]];
    indices[j+2]=ids[p.indices[j+1]];
  }
  // Independent normals give the return lip a crisp edge. Its two outer
  // corners are exactly the source positions, without a second coat of paint.
  for(const [i,[a,b]] of boundary.entries()){
    const j=size+4*i;
    positions.set(points[b],3*j);positions.set(points[a],3*j+3);
    positions.set(positions.subarray(3*a,3*a+3),3*j+6);
    positions.set(positions.subarray(3*b,3*b+3),3*j+9);
    const [x,y,z]=axes.map(k=>points[a][k]-points[b][k]);
    const [u,v,w]=axes.map(k=>positions[3*a+k]-points[a][k]);
    const q=[y*w-z*v,z*u-x*w,x*v-y*u],length=Math.hypot(...q);
    const normal=length>1e-12?q.map(x=>x/length):unit[b];
    for(let k=0;k<4;k++)normals.set(normal,3*(j+k));
    indices.set([j,j+1,j+2,j,j+2,j+3],p.indices.length+6*i);
  }
  return {id:p.id+'@shell',name:'Panel lining',role:'车身',paintable:false,bone:p.bone,link:p.link,
    positions,normals,indices,...(tile?{sourceAtlas:true,badgeUV:coordinates({positions},tile)}:{})};
}
// Build the return edges *after* the exterior has been simplified. Decimating
// the two sheets together would weld them back into one at the base level.
function reduce(parts,plan,budget,limit){
  let ratio=1;
  for(let retry=0;retry<8;retry++){
    const lod=compiler._reduce(parts,Math.floor(budget*ratio),Math.floor(limit*ratio));
    const extra=[],shells={triangles:0,panels:[]};
    for(const p of lod.sections){
      const target=plan?.targets.get(p.id);
      if(!target)continue;
      const q=inner(p,target,plan.tile);
      const back=p.indices.length/3,edges=(q.indices.length-p.indices.length)/3;
      extra.push(q);
      shells.panels.push({name:p.link,id:p.id,back,edges,backed:coverage(sample(p,256),[q],.012)});
      shells.triangles+=edges+back;
      lod.vertices+=q.positions.length/3;
    }
    lod.triangles+=shells.triangles;
    if(lod.triangles<=budget&&lod.vertices<=limit)
      return {...lod,sections:lod.sections.concat(extra),shells};
    ratio*=.94*Math.min(budget/lod.triangles,limit/lod.vertices);
  }
  assert.fail('内衬与车身合计超过模型预算，请简化源模型。');
}
module.exports={prepare,reduce};
