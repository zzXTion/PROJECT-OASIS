'use strict';
// Geometry referenced by the vehicle component header at byte 52. Its PRD0
// uses a direct ec238d86 root and an empty namespace list, not a dictionary.
const assert=require('node:assert/strict');
const {registerSchema,Dictionary,inspect,array,floats,w}=require('./definitions-prd.cjs');
registerSchema(require('./definitions-geometry-schema.cjs'));
const tags=['960fa692','789c82fa','7a8062ac','ec238d86','d4d0a753','00000033','2a27943c'];
const axes=[0,1,2],sum=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),scale=(a,t)=>a.map(x=>x*t);
const cross=([a,b,c],[u,v,w])=>[b*w-c*v,c*u-a*w,a*v-b*u];
const vector=(b,p,n=3)=>Array.from({length:n},(_,i)=>b.readFloatLE(p+4*i));
const xyz=(data,f)=>axes.map(k=>f(...data.map(v=>v[k])));
function box(verts){
  return [xyz(verts,Math.min).map(v=>v-.01),xyz(verts,Math.max).map(v=>v+.01)];
}
function meshFromHull(hull,bounds){
  const cells=inspect('hull',hull).byTag['c33a3557'];
  const [x0,y0,z0,x1,y1,z1]=bounds,dy=(y1-y0)/8,width=x1-x0,height=z1-z0;
  assert(dy>.01&&width>.1&&height>.1);
  const samples=Array.from({length:cells.length/24},(_,i)=>vector(cells,i*24,4));
  const vertices=[],faces=[];
  for(let j=0;j<9;j++){
    const y=y0+dy*j;
    const slice=samples.filter(a=>Math.abs(a[1]-y)<=.75*dy);
    // A sparse source may have a thin section, or skip a grid row entirely.
    // Use the nearest valid section, then a conservative minimum thickness.
    if(!slice.length)slice.push(samples.reduce((a,b)=>Math.abs(a[1]-y)<Math.abs(b[1]-y)?a:b));
    const low=Math.max(x0,Math.min(...slice.map(p=>p[0]))),high=Math.min(x1,Math.max(...slice.map(p=>p[0])));
    const bottom=Math.max(z0,Math.min(...slice.map(p=>p[2]))),top=Math.min(z1,Math.max(...slice.map(p=>p[2]+p[3])));
    const dx=Math.max(.16*width,high-low),dz=Math.max(.12*height,top-bottom);
    const left=Math.max(x0,Math.min(x1-dx,(low+high-dx)/2)),base=Math.max(z0,Math.min(z1-dz,(bottom+top-dz)/2));
    for(const [a,b] of [[.10,0],[.90,0],[1,.16],[1,.64],[.79,1],[.21,1],[0,.64],[0,.16]])
      vertices.push([left+dx*a,y,base+dz*b].map(Math.fround));
    if(j===0)continue;
    for(let i=0;i<8;i++){
      const a=(j-1)*8+i,b=(j-1)*8+(i+1)%8;
      faces.push([a,a+8,b],[b,a+8,b+8]);
    }
  }
  for(let i=1;i<7;i++)faces.push([0,i,i+1],[64,65+i,64+i]);
  return {vertices,faces};
}
function triangle(v,ids){
  const points=ids.map(i=>v[i]),[a,b,c]=points;
  const normal=scale(cross(sub(b,a),sub(c,a)),.5),area=Math.hypot(...normal);
  assert(area>0);
  return {ids,points,normal,area,center:scale(sum(a,sum(b,c)),1/3)};
}
function moments(tris){
  const area=tris.reduce((a,t)=>a+t.area,0);
  const center=scale(tris.map(t=>scale(t.center,t.area)).reduce(sum),1/area);
  const normal=tris.map(t=>t.normal).reduce(sum);
  const matrix=axes.map(i=>tris.map(t=>scale(t.normal,t.center[i]-center[i])).reduce(sum));
  const r=Math.max(...tris.flatMap(t=>t.points.map(v=>Math.hypot(...sub(v,center)))));
  return {centroid:[...center,4*r*r],moment:[...normal,normal[0],...matrix.flatMap(row=>[...row,0])]};
}
function spatialOrder(vertices,faces){
  const nodes=[],ordered=[];
  function split(list){
    const start=nodes.length,row=moments(list);
    nodes.push(row);
    if(list.length<=4){
      row.off=ordered.length;row.count=list.length;ordered.push(...list.map(t=>t.ids));
      return;
    }
    const [min,max]=box(list.map(t=>t.center)),d=sub(max,min),axis=d.indexOf(Math.max(...d));
    list.sort((a,b)=>a.center[axis]-b.center[axis]);
    split(list.slice(0,list.length>>1));split(list.slice(list.length>>1));
    row.count=0;row.off=nodes.length-start;
  }
  split(faces.map(ids=>triangle(vertices,ids)));
  return {nodes,ordered};
}
function geometry(hull,bounds){
  const {vertices,faces}=meshFromHull(hull,bounds),{nodes,ordered}=spatialOrder(vertices,faces);
  const d=new Dictionary('geometry'),n=nodes.length;
  const data=[16*n,64*n,4*n,48,6*faces.length,16*vertices.length,128].map((len,i)=>d.add(tags[i],len).b);
  const [centroids,matrix,tree,root,indices,points,group]=data;
  for(const [i,{off,count,centroid,moment}] of nodes.entries()){
    floats(centroids,i*16,centroid);floats(matrix,i*64,moment);
    w(tree,4*i,off);tree[4*i+2]=count;
  }
  vertices.forEach((v,i)=>floats(points,i*16,v));
  ordered.forEach((ids,i)=>ids.forEach((v,j)=>w(indices,i*6+2*j,v)));
  const [lo,hi]=box(vertices);
  floats(root,0,[...lo,lo[0],...hi,hi[0]]);array(root,32,1,7,true);
  const radius=(hi[0]-lo[0])/2;
  floats(group,96,[...lo,radius,...hi,radius]);
  for(const [p,count,slot] of [[16,n,1],[32,n,3],[48,n,2],[64,vertices.length,6],[80,faces.length,5]])
    array(group,p,count,slot,true);
  const bytes=d.finish(),report=inspectGeometry(bytes);
  return {bytes,report:{...report,source:'nine fitted hull sections',inGameVerified:false}};
}
function auditGeometry(byTag){
  const [centroids,matrix,tree,root,indices,points,group]=tags.map(t=>byTag[t]);
  const n=tree.length/4,m=points.length/16,triangles=indices.length/6;
  assert(n>0&&n<=1024&&m>0&&m<=1024&&triangles>0&&triangles<=2048);
  assert.equal(centroids.length,n*16);assert.equal(matrix.length,n*64);assert.equal(group.length,128);
  for(const [b,p,count,slot] of [[root,32,1,7],[group,16,n,1],[group,32,n,3],[group,48,n,2],[group,64,m,6],[group,80,triangles,5]]){
    assert.equal(b.readBigUInt64LE(p),BigInt(slot));
    assert.equal(b.readUInt16LE(p+8),count);assert.equal(b.readUInt16LE(p+10),count);
  }
  const vertices=Array.from({length:m},(_,i)=>vector(points,16*i)),[lo,hi]=box(vertices);
  let error=0;
  const near=(actual,expect,tol)=>actual.forEach((x,i)=>{
    const gap=Math.abs(x-expect[i]);assert(gap<=tol,'geometry envelope or moment mismatch '+gap);
    if(tol<.0001)error=Math.max(error,gap);
  });
  for(const [b,start] of [[root,0],[group,96]]){
    near(vector(b,start),lo,.0002);near(vector(b,start+16),hi,.0002);
  }
  const edges=new Set(),tris=[];
  for(let i=0;i<triangles;i++){
    const ids=axes.map(j=>indices.readUInt16LE(6*i+2*j));assert(ids.every(x=>x<m));
    for(const j of axes){
      const edge=ids[j]+','+ids[(j+1)%3];assert(!edges.has(edge),'duplicate directed edge');edges.add(edge);
    }
    tris.push(triangle(vertices,ids));
  }
  for(const edge of edges)assert(edges.has(edge.split(',').reverse().join(',')),'open triangle surface');
  let nextNode=0,nextFace=0,leaves=0;
  function walk(depth){
    assert(depth<32&&nextNode<n);
    const i=nextNode++,first=nextFace,off=tree.readUInt16LE(i*4),count=tree[4*i+2];
    assert.equal(tree[4*i+3],0);
    if(count){
      assert.equal(off,nextFace);assert(count<=4);nextFace+=count;assert(nextFace<=triangles);leaves++;
    }else{
      walk(depth+1);walk(depth+1);assert.equal(off,nextNode-i);
    }
    const {moment,centroid}=moments(tris.slice(first,nextFace));
    near(vector(centroids,16*i,4),centroid,.00006);near(vector(matrix,64*i,16),moment,.00006);
  }
  walk(0);assert.equal(nextNode,n);assert.equal(nextFace,triangles);
  assert(matrix.readFloatLE(16)>0,'volume orientation');
  return {vertices:m,triangles,nodes:n,leaves,closed:true,maxMomentError:error,volumeM3:matrix.readFloatLE(16)};
}
function inspectGeometry(bytes){
  const {byTag}=inspect('geometry',bytes);
  assert.equal(Object.keys(byTag).length,7);
  return auditGeometry(byTag);
}
module.exports={geometry,inspectGeometry,auditGeometry};
