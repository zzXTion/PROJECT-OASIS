'use strict';
// Offline 1.0.2.1 geometry audit. No source vertices, UVs, lamp positions,
// shader programs, texture IDs or draw data enter the exported descriptors.
const V=require('../native3/workshop.cjs');
const {measure}=require('../native3/lamp-features.cjs');
const {cells}=require('../native3/lamp-cells.cjs');
const {min,max,hypot,round}=Math;
const quantize=(x,s=1000)=>round(x*s)/s||0;
const box=a=>a.map(v=>quantize(v,10000));
const caseName=/^(?:headlight|taillight|indicator|foglight|platelight)case(?:_[lr][fr]?\d*)?$/;
const at=(v,i)=>[v[3*i],v[3*i+1],v[3*i+2]];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function area(a,b,c){
  const [x,y,z]=sub(b,a),[u,v,w]=sub(c,a);
  return .5*hypot(y*w-z*v,z*u-x*w,x*v-y*u);
}
function segment2(p,a,b){
  const u=sub(p,a),v=sub(b,a);
  const t=min(1,max(0,dot(u,v)/(dot(v,v)||1)));
  return (u[0]-t*v[0])**2+(u[1]-t*v[1])**2+(u[2]-t*v[2])**2;
}
function distance2(p,a,b,c){
  const u=sub(b,a),v=sub(c,a),d=sub(p,a);
  const x=dot(u,u),y=dot(u,v),z=dot(v,v),s=dot(d,u),t=dot(d,v),det=x*z-y*y;
  if(det>1e-25){
    const l=(s*z-y*t)/det,r=(t*x-y*s)/det;
    if(l>=0&&r>=0&&l+r<=1)
      return (d[0]-l*u[0]-r*v[0])**2+(d[1]-l*u[1]-r*v[1])**2+(d[2]-l*u[2]-r*v[2])**2;
  }
  return min(segment2(p,a,b),segment2(p,b,c),segment2(p,c,a));
}
// Group stations by the nearest *actual triangle*. The centre of a ring
// can be in a neighbour's box, so neither box nor centroid is sufficient.
function stationGroups(mesh,regions,points){
  if(regions.length===1)return [points];
  if(!regions.length)return [];
  const best=points.map(()=>Infinity),owner=points.map(()=>-1);
  for(const [i,cell] of regions.entries()){
    const {center,size}=cell;
    const candidates=[];
    for(const [j,p] of points.entries()){
      let gap=0;
      for(let k=0;k<3;k++)gap+=max(0,Math.abs(p[k]-center[k])-size[k]/2)**2;
      if(gap<=best[j])candidates.push(j);
    }
    if(!candidates.length)continue;
    for(const f of cell.faces){
      const a=at(mesh.positions,mesh.indices[3*f]),b=at(mesh.positions,mesh.indices[3*f+1]),
        c=at(mesh.positions,mesh.indices[3*f+2]);
      for(const j of candidates){
        if(best[j]<1e-20)continue;
        const d=distance2(points[j],a,b,c);
        if(d<best[j]){best[j]=d;owner[j]=i}
      }
    }
  }
  const matched=regions.map(()=>[]);
  for(const [j,i] of owner.entries())matched[i].push(points[j]);
  return matched;
}
function relativeFocus(cell,points){
  if(!points.length)return null;
  return cell.size.map((s,i)=>{
    if(s<=1e-6)return .5;
    const mean=points.reduce((sum,p)=>sum+p[i],0)/points.length;
    return quantize(max(0,min(1,.5+(mean-cell.center[i])/s)),16);
  });
}
// index = dominant original shader slot in this car and detail level. It
// is a lookup key for the corresponding stock material audit, never an
// output slot. Slot shares and channel-1 selectors are surface area shares,
// not opacity, colour, light output or a calibration of visual brightness.
function attributes(mesh,faces){
  const slots=new Map(),codes=new Map(),materials=new Set();
  const add=(m,key,a)=>m.set(key,(m.get(key)||0)+a);
  let total=0;
  const count=faces?faces.length:mesh.indices.length/3;
  for(let j=0;j<count;j++){
    const f=faces?faces[j]:j;
    const a=at(mesh.positions,mesh.indices[3*f]),b=at(mesh.positions,mesh.indices[3*f+1]),
      c=at(mesh.positions,mesh.indices[3*f+2]);
    const s=area(a,b,c);
    if(s<=1e-14)continue;
    total+=s;
    const {index,material,selectors}=mesh.attributes[f];
    add(slots,index,s);materials.add(material);
    for(const selector of selectors)add(codes,selector,s/3);
  }
  const sort=map=>[...map.entries()].sort((a,b)=>b[1]-a[1]||a[0]-b[0]);
  const weighted=sort(slots).map(([index,value])=>({index,share:quantize(value/total,10000)}));
  return {index:weighted[0]?.index??null,slots:weighted,material:[...materials].sort().join('+'),
    selectors:Object.fromEntries(sort(codes).map(([code,value])=>[code,quantize(value/total,10000)]))};
}
function geometry(shape){
  return {center:box(shape.center),size:box(shape.size),mask:shape.mask,
    curve:shape.curve.map(x=>x===null?null:quantize(x)),area:quantize(shape.area,1e10),segments:shape.segments};
}
function shapeOf(mesh,plane){
  if(!mesh)return null;
  if(!mesh.shapes.has(plane)){
    const shape=measure(mesh.positions,mesh.indices,plane);
    mesh.shapes.set(plane,shape&&{...geometry(shape),owner:mesh.owner,...attributes(mesh)});
  }
  return mesh.shapes.get(plane);
}
function aligned(shape,emitter){
  if(!shape)return null;
  const gap=hypot(...shape.center.map((v,i)=>max(0,Math.abs(v-emitter.center[i])-
    (shape.size[i]+emitter.size[i])*.5)));
  // Some stock joint chains also own trim well away from their light.
  // Preserve its observations but never suggest it as an aligned shell.
  return gap>.08?{...shape,caution:'offset'}:shape;
}
// Only accept explicit case geometry from an ancestor case joint. Never
// use a wing, a bumper, a generic reflector or the lens itself as a shell.
// For lenses, follow the control's glass child (spelling varies across
// rigs), or the transparent geometry explicitly bound to the control.
function inventory(bones,groups){
  const cases=new Map(),covers=new Map(),shared=new Map(),parents=new Map();
  for(const b of bones)if(groups.has(b.name)){
    let parent=bones[b.parent];
    for(let i=0;parent&&i<12;i++){
      if(caseName.test(parent.name)){parents.set(b.name,parent.name);break}
      parent=bones[parent.parent];
    }
  }
  function collect(gpu,draw){
    const transparent=draw.effect===0x389206d1;
    if(!transparent&&draw.effect!==0x4aa38282)return;
    const f=draw.vb.fields,j=f[8],weights=f[6];
    if(!j||f[1]?.width!==4)return;
    const skin=weights?.width===4&&weights.format===38&&
      ((j.width===4&&j.format===37)||(j.width===8&&j.format===74));
    if(!skin&&![1,2].includes(j.width))return;
    // Many rigid cases share a draw with deformable body panels. Use a
    // skinned triangle only if all three vertices belong entirely to the
    // same single joint. Never infer ownership from a partial influence.
    function joint(i){
      const p=j.offset+i*j.width;
      if(skin){
        const w=weights.offset+4*i;
        for(let k=0;k<4;k++)if(gpu.getUint32(w,true)===(255*2**(8*k)))
          return j.width===4?gpu.getUint8(p+k):gpu.getUint16(p+2*k,true);
        return -1;
      }
      return j.width===1?gpu.getUint8(p):gpu.getUint16(p,true);
    }
    const selector=i=>gpu.getUint8(f[1].offset+4*i+3);
    const ix=V.native.fragment.indices(gpu,draw);
    const remap=new Map(),lookup=new Map();
    function target(bone){
      if(lookup.has(bone))return lookup.get(bone);
      const b=bones[bone],p=bones[b?.parent];
      const key=transparent&&b?.name.includes('glass')?p?.name:b?.name;
      const table=caseName.test(key)?(transparent?shared:cases):transparent&&groups.has(key)?covers:null;
      if(table&&!table.has(key))table.set(key,{owner:key,positions:[],indices:[],attributes:[],shapes:new Map()});
      const mesh=table?.get(key);
      lookup.set(bone,mesh);
      return mesh;
    }
    let vertices;
    for(let i=0;i<ix.length;i+=3){
      const a=ix[i],b=ix[i+1],c=ix[i+2],bone=joint(a),mesh=target(bone);
      if(!mesh||joint(b)!==bone||joint(c)!==bone)continue;
      vertices??=V.native._preview.geometry(gpu,draw.vb).positions;
      const tri=[a,b,c];
      mesh.attributes.push({index:draw.shader,material:transparent?'trim':'housing',selectors:tri.map(selector)});
      for(const v of tri){
        if(!remap.has(v)){
          remap.set(v,mesh.positions.length/3);
          mesh.positions.push(vertices[3*v],-vertices[3*v+2],vertices[3*v+1]);
        }
        mesh.indices.push(remap.get(v));
      }
    }
  }
  function describe(group,mesh,description){
    const {plane}=description,name=group.name,owner=parents.get(name);
    const housing=aligned(shapeOf(cases.get(owner),plane),description);
    const lens=aligned(shapeOf(covers.get(name),plane)??shapeOf(shared.get(owner),plane),description);
    const regions=mesh?cells(mesh.positions,mesh.indices,plane,{faces:true}):[];
    const stations=stationGroups(mesh,regions,group.points);
    const summary=regions.map((cell,i)=>{
      const span=hypot(...cell.size);
      // n is actual station support, including zero on a companion optical
      // layer. Density uses the same metric as the legacy group descriptor.
      const n=stations[i].length;
      return {...geometry(cell),projectedArea:quantize(cell.projectedArea,1e10),
        relative:box(cell.relative),fraction:box(cell.fraction),share:quantize(cell.share,10000),
        n,focus:relativeFocus(cell,stations[i]),density:span>1e-4?quantize(n/span,10):0,...attributes(mesh,cell.faces)};
    });
    return {cells:summary,housing,lens,...(mesh?attributes(mesh):{index:null,material:null,slots:[],selectors:{}})};
  }
  return {collect,describe};
}
module.exports={inventory,stationGroups,relativeFocus};
