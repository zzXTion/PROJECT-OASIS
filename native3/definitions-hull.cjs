'use strict';
const assert=require('node:assert/strict');
const {Dictionary,q,u,f,floats,array}=require('./definitions-prd.cjs');
const norm=a=>{const l=Math.hypot(...a);return a.map(x=>x/l)};
const HULL='9db7742e',GRID='a8aa3845',CELL='c33a3557',PATCH='504d1013';
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
function sample(bounds,points) {
  assert(bounds?.length===6&&bounds.every(x=>Number.isFinite(x)&&Math.abs(x)<100),'six metre-space bounds required');
  const [x0,y0,z0,x1,y1,z1]=bounds;
  assert(x1>x0+.1&&y1>y0+.1&&z1>z0+.1,'invalid body extents');
  const step=Math.max(x1-x0,y1-y0)/31;
  const nx=Math.max(3,Math.min(32,Math.ceil((x1-x0)/step)+1)),ny=32;
  const x=(x0+x1-(nx-1)*step)/2, y=(y0+y1-(ny-1)*step)/2;
  const cloud=Array.from({length:ny},()=>Array(nx).fill(null));
  let samples=0,observedCells=0;
  for(const point of points||[]){
    assert(point?.length>=3&&Number.isFinite(point[0])&&Number.isFinite(point[1])&&Number.isFinite(point[2]),'invalid point');
    const [a,b,c]=point;
    if(a<x0-.001||a>x1+.001||b<y0-.001||b>y1+.001||c<z0-.001||c>z1+.001)continue;
    const i=clamp(Math.round((a-x)/step),0,nx-1),j=clamp(Math.round((b-y)/step),0,ny-1);
    if(!cloud[j][i]){cloud[j][i]=[c,c];observedCells++}
    const v=cloud[j][i];v[0]=Math.min(v[0],c);v[1]=Math.max(v[1],c);samples++;
  }
  const occupied=cloud.flat().filter(Boolean);
  if(points?.length)assert(samples&&occupied.length>=2,'supplied points do not match metre-space hull bounds');
  for(const row of cloud) {
    if(!samples){for(let i=0;i<nx;i++)row[i]=[z0,z1];continue}
    const low=row.findIndex(Boolean),high=row.findLastIndex(Boolean);
    for(let i=low+1;i<high;i++)if(!row[i]){
      let next=i+1;while(!row[next])next++;
      row[i]=row[i-1].map((v,k)=>v+(row[next][k]-v)/(next-i+1));
    }
  }
  // Sparse planar faces can skip entire grid lines. Interpolate only between
  // observed rows, leaving front/rear holes and exterior columns unoccupied.
  for(let j=1;j<ny-1;j++)if(!cloud[j].some(Boolean)&&cloud[j-1].some(Boolean)){
    let next=j+1;while(next<ny&&!cloud[next].some(Boolean))next++;
    if(next>=ny)break;
    cloud[j]=cloud[j-1].map((v,i)=>v&&cloud[next][i]
      ?v.map((z,k)=>z+(cloud[next][i][k]-z)/(next-j+1)):null);
  }
  const lut=Buffer.alloc(nx*ny*4,255),cells=[],patches=[];
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const cell=cloud[j][i];if(!cell)continue;
    const [bottom,top]=cell,px=x+i*step,py=y+j*step;
    u(lut,(j*nx+i)*4,cells.length);
    const record=Buffer.alloc(24);floats(record,0,[px,py,bottom,top-bottom]);cells.push(record);
    for(const k of [0,1]){
      const value=cell[k],sign=k===0?-1:1;
      const grad=(l,r)=>l&&r?(r[k]-l[k])/(2*step):r?(r[k]-value)/step:l?(value-l[k])/step:0;
      const dx=grad(cloud[j][i-1],cloud[j][i+1]),dy=grad(cloud[j-1]?.[i],cloud[j+1]?.[i]);
      const normal=norm([-dx*sign,-dy*sign,sign]);
      const patch=Buffer.alloc(48);
      // Experimental weighting, not physical mass or collision volume.
      floats(patch,0,[px,py,value,Math.min(.45,step*step/Math.abs(normal[2])),...normal,step*1.71875]);
      patches.push(patch);
    }
  }
  const grid=Buffer.alloc(40);f(grid,0,step);u(grid,8,nx);u(grid,12,ny);floats(grid,16,[x,y,z0]);u(grid,36,1);
  return {grid,lut,cells:Buffer.concat(cells),patches:Buffer.concat(patches),samples,observedCells};
}
function makeHull({owner,bounds,points}){
  const h=sample(bounds,points),d=new Dictionary('hull'),r=d.row(HULL);
  q(r,8,owner);
  for(const [at,tag,b,stride] of [[16,GRID,h.grid,40],[32,CELL,h.cells,24],[48,0x14,h.lut,4],[64,PATCH,h.patches,48]]){
    array(r,at,b.length/stride,d.add(tag,b).slot,true);
  }
  return {hull:d.finish(),samples:h.samples,observedCells:h.observedCells};
}
function checkHull(d,owner){
  const r=d.byTag[HULL];assert.equal(d.rows.length,1);assert.equal(d.rows[0].tag,HULL);assert.equal(r.readBigUInt64LE(8),owner);
  const g=d.list(r,16,true,GRID),cells=d.list(r,32,true,CELL),lut=d.list(r,48,true,'00000014'),p=d.list(r,64,true,PATCH);
  const n=cells.length/24,nx=g.readUInt32LE(8),ny=g.readUInt32LE(12),step=g.readFloatLE(0);
  assert(g.length===40&&nx>=3&&nx<=32&&ny===32&&step>0&&step<10);
  assert(lut.length===nx*ny*4&&n>0&&p.length===n*2*48);
  let count=0;
  for(let i=0;i<nx*ny;i++){
    const id=lut.readInt32LE(i*4);if(id===-1)continue;
    assert.equal(id,count++);assert(id<n);
    const start=id*24,x=cells.readFloatLE(start),y=cells.readFloatLE(start+4),z=cells.readFloatLE(start+8),height=cells.readFloatLE(start+12);
    const near=(a,b)=>Math.abs(a-b)<.00004;
    assert(near(g.readFloatLE(16)+step*(i%nx),x)&&near(g.readFloatLE(20)+step*Math.floor(i/nx),y));
    assert(Number.isFinite(z)&&Number.isFinite(height)&&height>=0);
    for(const k of [0,1]){
      const q=(id*2+k)*48;
      assert(near(p.readFloatLE(q),x)&&near(p.readFloatLE(q+4),y)&&near(p.readFloatLE(q+8),z+k*height));
      assert(near(Math.hypot(...[16,20,24].map(o=>p.readFloatLE(q+o))),1));
      assert(p.readFloatLE(q+24)*(2*k-1)>0&&near(p.readFloatLE(q+28),step*1.71875));
      assert(p.readFloatLE(q+12)>0&&p.readFloatLE(q+12)<.46);
    }
  }
  assert.equal(count,n);
  return {columns:nx,rows:ny,cells:n,patches:2*n,stepM:step};
}
module.exports={makeHull,checkHull};
