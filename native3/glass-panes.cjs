'use strict';
// Work in the same centred, +Y-forward metres as the rig. Do not infer a
// breakable surface from the glass shader alone (shared with lenses/decals).
const V=require('./workshop.cjs');
const assert=require('node:assert/strict');
const {types}=require('./effects.cjs');
const {reverseIndices}=require('./wheel-orientation.cjs');
const center=(b,k)=>(b[k]+b[k+3])/2;
function candidate(p,[width,length,height],cabin){
  const b=p.bounds,x=center(b,0),y=center(b,1),w=b[3]-b[0],l=b[4]-b[1],h=b[5]-b[2];
  if(h<.065*height||center(b,2)<.035*height||b[5]<.11*height)return;
  // A near-vertical hatch window can sit almost at the rear bumper.
  // Require a wide, high, transparent pane crossing the vehicle centre.
  const tail=y<-.4*length&&y>-.5*length&&w>.4*width&&h>.1*height&&l<.2*length&&
    Math.abs(x)<.06*width&&p.alphaMode==='BLEND'&&p.alpha>0&&p.alpha<1;
  if(w>.26*width&&b[0]<0&&b[3]>0&&Math.abs(x)<.14*width&&l<.37*length&&(Math.abs(y)<.41*length||tail)){
    if(p.link!=='chassis'&&!/^windscreen(_r)?$/.test(p.link))return;
    return y<0?'windscreen_r':'windscreen';
  }
  if(b[0]*b[3]<=0||Math.abs(x)<.20*width||w>.22*width||l<.05*length||l>.43*length||Math.abs(y)>.36*length)return;
  const rear=/_r$|^window_[lr]r$/.test(p.link)||(/glass[ _-]?(?:lr|rr|rl)|rear|后侧|后车窗/i.test(p.name))||
    (p.link==='chassis'&&y<-(cabin==='coupe'?.195:.10)*length);
  return 'window_'+(x<0?'l':'r')+(rear?'r':'f');
}
function facing(p,name){
  const front=name.startsWith('windscreen'),axis=front?1:0;
  const sign=front?(name==='windscreen'?1:-1):(name[7]==='l'?-1:1);
  const {indices:t,positions:v,normals:n}=p;
  const sides=new Uint8Array(t.length/3);
  let positive=0,negative=0,normal=0;
  for(let i=0;i<t.length;i+=3){
    const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
    function cross(k){
      const j=(k+1)%3,l=(k+2)%3;
      return (v[b+j]-v[a+j])*(v[c+l]-v[a+l])-(v[b+l]-v[a+l])*(v[c+j]-v[a+j]);
    }
    const area=sign*cross(axis)+(front?.6:.15)*cross(2);
    if(area<0){negative-=area;sides[i/3]=1}else positive+=area;
    normal+=Math.abs(area)*(sign*n[a+axis]+(front?.6:.15)*n[a+2]);
  }
  return {sides,positive,negative,normal};
}
function orient(p,name,side){
  const {positive,negative,normal}=facing(p,name);
  const indices=(positive<negative)!==!!side?reverseIndices(p.indices):p.indices;
  const normals=(normal<0)!==!!side?p.normals.map(x=>-x):p.normals;
  return {...p,link:name,pane:name,paneSide:side,indices,normals,paintable:false,doubleSided:false,keep:true};
}
function classify(parts,dimensions,cabin,warnings,verifiedSides=false){
  const groups=new Map(),out=[];
  for(const p of parts){
    const label=p.name+' '+p.material;
    if(p.auxiliaryDoor||p.fixedGlass||p.role!=='玻璃'||!/^(chassis|door_[dp]side_[fr]|window_[lr][fr]|windscreen(_r)?)$/.test(p.link)||
      /frame|seal|rubber|gasket|trim|mirror|light|lamp|lens|badge|emblem|blackglass|defrost|_edge|车灯|密封|窗框|车标|后视镜/i.test(label)){
      out.push(p);continue;
    }
    // Split only connected islands, in build memory. Several importers
    // supply one primitive for all windows plus tiny unrelated components.
    const islands=V.model.pieces({...p,vertices:p.positions.length/3});
    // A central divider can separate two halves of a single windscreen.
    // Keep the gap in its indexed raster, without treating each half as a door.
    const splitScreen=islands?.length===2&&candidate(p,dimensions,cabin)?.startsWith('windscreen')&&
      islands.every(q=>q.bounds[3]-q.bounds[0]>.12*dimensions[0]&&q.bounds[0]*q.bounds[3]>0&&
        Math.abs(center(q.bounds,1)-center(p.bounds,1))<.04);
    const pieces=!splitScreen&&islands?.length&&islands.length<=256?islands:[p];
    const candidates=pieces.map(q=>candidate(q,dimensions,cabin));
    if(!candidates.some(Boolean)){out.push(p);continue}
    for(const [i,q] of pieces.entries()){
      const name=candidates[i],item=pieces.length===1?p:{...q,id:p.id+'@'+i,originId:p.id};
      out.push(item);
      if(!name)continue;
      // A verified door has its own pane. A longer fixed quarter window
      // cannot displace it just because the cargo area has more glass.
      if(verifiedSides&&item.link==='chassis'&&name.startsWith('window_'))continue;
      const f=facing(item,name),area=Math.max(f.positive,f.negative);
      if(area<.012)continue;
      const pair=groups.get(name)||[null,null];
      const inner=/interior|inside|inner|glass[a-z]*int\b|内侧|内层/i.test(label);
      const outer=/exterior|outside|outer|外侧|外层/i.test(label);
      const side=inner||(!outer&&f.negative>f.positive)?1:0;
      // A solid pane or a two-sided primitive already has both surfaces.
      const both=Math.min(f.positive,f.negative)>.65*area;
      if(!pair[side]||area>pair[side].area)pair[side]={item,area,both};
      groups.set(name,pair);
    }
  }
  const panes=new Map(),mapping=new Map();
  for(const [name,pair] of groups){
    const faces=[];
    const closed=pair.find(p=>p?.both);
    if(closed){
      const {item}=closed;
      const split=V.model.partitionFaces(item,facing(item,name).sides,2);
      for(const [side,p] of split.entries())faces.push(orient({...p,id:item.id+'@face'+side,originId:item.originId||item.id},name,side));
      mapping.set(item,faces);
    }else{
      for(const [side,entry] of pair.entries())if(entry){
        const face=orient(entry.item,name,side);
        mapping.set(entry.item,[face]);faces.push(face);
      }
    }
    if(faces.length===1)warnings.push(name+' 只有单层，已补齐反向玻璃面。');
    panes.set(name,faces);
  }
  return {parts:out.flatMap(p=>mapping.get(p)||[p]),panes};
}
// Synthetic sheets are render-only. Do not count them as imported parts,
// fit duplicate collision or change the vehicle envelope/handling tables.
function complete(parts){
  const singles=new Map();
  for(const p of parts)if(p.pane)singles.set(p.pane,singles.has(p.pane)?null:p);
  const extra=[];
  for(const p of singles.values())if(p){
    const side=1-p.paneSide,positions=p.positions.map((x,i)=>x-.002*p.normals[i]);
    extra.push({...p,id:p.id+'@reverse',positions,normals:p.normals.map(x=>-x),
      indices:reverseIndices(p.indices),paneSide:side});
  }
  // One VGWC record addresses one exterior draw. Cap only the render copy
  // before the ordinary per-LOD pass so mesh.split never cuts a dense sheet.
  return parts.concat(extra).map(p=>p.pane&&p.indices.length>65535?
    V.compiler._reduce([p],21845,65535).sections[0]:p);
}
const doorLink=/^door_[dp]side_[fr]$/;
// In ungrouped builds only split the additional islands. The source model,
// stored face numbers and existing manual or legacy anchors stay intact.
function attachDoorExtras(parts,model,spec){
  const doors=new Set(parts.filter(p=>doorLink.test(p.link)&&p.role!=='玻璃').map(p=>p.link));
  if(!doors.size)return;
  const candidates=V.model.doorExtras(model,{...spec,includeDoorWindows:true});
  const sides=new Set();
  for(const rows of candidates.values())for(const row of rows)if(row.area!=='main')sides.add(row.key);
  if(!sides.size)return;
  const result=[];
  for(const p of parts){
    const items=candidates.get(p.id);
    if(!items?.length||p.edit?.attach!==undefined||p.edit?.glassBinding!==undefined||
      p.edit?.member!==undefined||p.edit?.windowMode!==undefined||
      (p.link!=='chassis'&&!doorLink.test(p.link))){
      result.push(p);continue;
    }
    const pinned=Object.hasOwn(spec.bindings??{},p.id);
    const rows=items.filter(row=>sides.has(row.key)).map(row=>({...row,link:V.model.groupLink(row.key,spec.rightHandDrive)}))
      .filter(row=>doors.has(row.link)&&(!pinned||p.link===row.link))
      .sort((a,b)=>Number(b.area==='main')-Number(a.area==='main'));
    if(!rows.length){result.push(p);continue}
    const n=p.indices.length/3;
    const rest=rows.reduce((n,r)=>n-r.faces.length,n);
    assert(rest>=0,'overlapping door components');
    if(rest)rows.unshift(null);
    const labels=new Uint8Array(n),seen=new Uint8Array(n);
    for(const [i,row] of rows.entries())if(row)for(const f of row.faces){
      assert(Number.isInteger(f)&&f>=0&&f<n&&!seen[f],'invalid auxiliary door face');
      labels[f]=i;seen[f]=1;
    }
    const split=rows.length===1?[p]:V.model.partitionFaces(p,labels,rows.length);
    for(const [i,q] of split.entries()){
      const row=rows[i];
      if(!row){result.push(q);continue}
      const aux=row.area!=='main';
      result.push({...q,...(i?{id:p.id+'@door'+i,originId:p.id}:{}),link:row.link,
        ...(aux?{auxiliaryDoor:true,doorRoof:row.area==='roof',keep:true}:{})});
    }
  }
  parts.length=0;
  for(const p of result)parts.push(p);
}

// A door may contain an animated central side window plus multiple fixed
// panes. Verify the indexed GPU vertices of each additional part against
// its own LOD surface. Checking the door joint as a whole misses a static
// upper pane when the rest of that door opens normally.
function checkDoorExtras({gpu,levels},bones,sections,parts){
  const extra=parts.filter(p=>p.auxiliaryDoor&&doorLink.test(p.link));
  if(!extra.length)return;
  const byId=new Map(sections.map(p=>[p.id,p]));
  const rows=extra.map(p=>{
    const q=byId.get(p.id),glass=p.role==='玻璃';
    assert(q&&q.indices.length&&q.link===p.link&&bones[q.bone]?.name===p.link&&
      !q.pane&&glass===(q.role==='玻璃'),'missing or misbound door component '+p.id);
    return {q,glass,indices:new Set(q.indices)};
  });
  const kind=(bone,glass)=>2*bone+Number(glass);
  const keys=new Set(rows.map(({q,glass})=>kind(q.bone,glass)));
  const bin=t=>Math.floor(t*2000),code=(x,y,z)=>x+32768*y+1073741824*z;
  const eps=.00014;
  return levels.map(draws=>{
    const cells=new Map(Array.from(keys,k=>[k,new Map()]));
    for(const draw of draws){
      const {vb}=draw,joint=vb.fields[8],bone=gpu.getUint16(joint.offset,true);
      const grid=cells.get(kind(bone,draw.effect===types.glass));
      if(!grid)continue;
      const v=V.native._preview.geometry(gpu,vb).positions,used=new Uint8Array(vb.n);
      for(const i of V.native.fragment.indices(gpu,draw)){
        if(used[i])continue;
        used[i]=1;
        assert(gpu.getUint16(joint.offset+2*i,true)===bone,'mixed door assignment');
        const x=v[3*i],y=-v[3*i+2],z=v[3*i+1],key=code(bin(x),bin(y),bin(z));
        if(!grid.has(key))grid.set(key,[]);
        grid.get(key).push([x,y,z]);
      }
    }
    function has(grid,x,y,z){
      for(let i=bin(x-eps);i<=bin(x+eps);i++)for(let j=bin(y-eps);j<=bin(y+eps);j++)
        for(let k=bin(z-eps);k<=bin(z+eps);k++){
          if(grid.get(code(i,j,k))?.some(([a,b,c])=>Math.abs(x-a)<=eps&&Math.abs(y-b)<=eps&&Math.abs(z-c)<=eps))return true;
        }
      return false;
    }
    return rows.map(({q,glass,indices})=>{
      const grid=cells.get(kind(q.bone,glass)),v=q.positions;
      for(const i of indices)assert(has(grid,v[3*i],v[3*i+1],v[3*i+2]),'door component not found on assigned joint '+q.id);
      return {id:q.id,door:q.link,roof:!!q.doorRoof,glass,vertices:indices.size,triangles:q.indices.length/3};
    });
  });
}
module.exports={classify,complete,attachDoorExtras,checkDoorExtras};
