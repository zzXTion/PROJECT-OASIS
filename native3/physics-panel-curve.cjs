'use strict';
// Keep the two projected coordinates regular. Only the depth of each
// endpoint changes, so a trilinear damage binding has an exact inverse:
// two bilinear end surfaces followed by one linear depth interpolation.
const assert=require('node:assert/strict');
const unit=65535;
const weights=(u,v)=>[(1-u)*(1-v),u*(1-v),(1-u)*v,u*v];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3];
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
// Most fenders and bumpers are upright. A wide arch or a splitter can be
// predominantly horizontal instead. Require both projected triangle area
// and physical span to favour the alternate axis before rotating the grid.
function horizontal(o){
  if(o.damageRole!=='fender'&&o.damageRole!=='bumper')return false;
  const axis=o.damageRole==='fender'?0:1,[lo,hi]=o.bounds;
  if(hi[axis]-lo[axis]<1.5*(hi[2]-lo[2]))return false;
  const areas=[0,0,0];
  for(const {positions:v,indices} of o.meshes){
    for(let j=0;j<indices.length;j+=3){
      const a=3*indices[j],b=3*indices[j+1],c=3*indices[j+2];
      for(let k=0;k<3;k++){
        const p=(k+1)%3,q=(k+2)%3;
        areas[k]+=Math.abs((v[b+p]-v[a+p])*(v[c+q]-v[a+q])-(v[b+q]-v[a+q])*(v[c+p]-v[a+p]));
      }
    }
  }
  return areas[2]>1.3*Math.max(areas[0],areas[1]);
}
function depthUV(g,cell,uv,p,optional=false){
  const w=weights(uv[0]/unit,uv[1]/unit),pair=g.sheet.ends[cell-g.first];
  const lo=dot(w,pair[0]),hi=dot(w,pair[1]),d=p[g.sheet.axis];
  if(optional&&(d<lo||d>hi))return null;
  assert(hi>lo&&d>=lo-.0001&&d<=hi+.0001,'outside curved panel cage');
  return clamp(Math.round(unit*(d-lo)/(hi-lo)),0,unit);
}
// Each endpoint starts inset from the original box. For each sample find
// the smallest squared change to the four insets that contains it. Stop
// at the original box, redistributing any residual over the active nodes.
// Taking the minimum over samples preserves every previous constraint and
// makes the result independent of triangle traversal order.
function constrain(nodes,w,side,room){
  const v=nodes.map(n=>n.goal[side]);
  let excess=dot(v,w)-room;
  for(let pass=0;excess>1e-12&&pass<4;pass++){
    let sum=0;
    for(let i=0;i<4;i++)if(v[i]>0)sum+=w[i]*w[i];
    assert(sum>0);
    for(let i=0;i<4;i++)v[i]=Math.max(0,v[i]-w[i]*excess/sum);
    excess=dot(v,w)-room;
  }
  for(let i=0;i<4;i++)nodes[i].inset[side]=Math.min(nodes[i].inset[side],v[i]);
}
function fitPanel(g,o,cells,points,slots){
  if(!['bumper','fender','bonnet'].includes(o.damageRole))return;
  const [x,y,z]=g.axes??[1,2,3],a=x-1,b=Math.abs(y)-1,k=z-1;
  const nx=g.dims[a],ny=g.dims[b],lo=g.lo[k],hi=g.hi[k];
  assert(g.dims[k]===1&&(y>0||ny===1));
  const nodes=new Map(),tiles=[];
  for(let j=0;j<g.total;j++){
    const c=cells[g.first+j].corners;
    tiles.push([0,4,2,6].map(i=>{
      if(!nodes.has(c[i]))nodes.set(c[i],{low:points[c[i]],high:points[c[i+1]],sum:0,weight:0});
      return nodes.get(c[i]);
    }));
  }
  function visit(u,v,fn){
    const i=Math.min(nx-1,Math.floor(u)),j=Math.min(ny-1,Math.floor(v));
    fn(tiles[i*ny+j],weights(u-i,y>0?v-j:1-v));
  }
  function eachVertex(fn){
    for(const {positions:v,indices} of o.meshes){
      const seen=new Uint8Array(v.length/3);
      for(const i of indices)if(!seen[i]){
        seen[i]=1;
        fn([v[3*i],v[3*i+1],v[3*i+2]]);
      }
    }
  }
  const coord=(p,i)=>clamp((p[i]-g.lo[i])/g.steps[i],0,g.dims[i]);
  // Local high-weight samples locate the sheet. This avoids letting a
  // broad return flange pull the entire fender halfway across the chassis.
  eachVertex(p=>visit(coord(p,a),coord(p,b),(tile,w)=>{
    for(let i=0;i<4;i++){
      const weight=w[i]**4;
      tile[i].sum+=weight*p[k];tile[i].weight+=weight;
    }
  }));
  const half=Math.min(.02,(hi-lo)/2);
  for(const n of nodes.values()){
    const d=clamp(n.weight?n.sum/n.weight:(hi+lo)/2,lo+half,hi-half);
    n.goal=[Math.max(0,d-half-lo),Math.max(0,hi-d-half)];
    n.inset=n.goal.slice();
  }
  // Render-only linings can move by 8 mm, clipped 2.5 mm beyond the
  // source bounds (inside the 3 mm grid padding). Include projected cell
  // boundaries: bilinear extrema on each clipped rectangle are at corners.
  function range(p,i,r){
    const q=coord(p,i),d=r/g.steps[i],start=Math.max(0,q-d),end=Math.min(g.dims[i],q+d);
    const out=[start];
    for(let t=Math.floor(start)+1;t<end;t++)out.push(t);
    if(end>start)out.push(end);
    return out;
  }
  function include(p,r=0){
    const lower=Math.max(.0002,p[k]-lo-r-.00015),upper=Math.max(.0002,hi-p[k]-r-.00015);
    const vs=range(p,b,r);
    for(const u of range(p,a,r))for(const v of vs)visit(u,v,(tile,w)=>{
      constrain(tile,w,0,lower);constrain(tile,w,1,upper);
    });
  }
  eachVertex(p=>include(p,.008));
  include(o.position);
  for(const child of o.children)if(!child.plate)include(child.position);
  for(const s of slots)if(s.owner===o){
    for(const stream of [s.outer,s.inner])for(const v of stream??[])include(v.map((x,k)=>x+s.pos[k]));
  }
  // A deep return on a very narrow strip can make two adjacent faces fold
  // almost back on themselves. Limit each mid-surface slope to 45 degrees
  // by expanding both ends toward the original box. Coverage only grows.
  let scale=1;
  const height=n=>(n.inset[0]-n.inset[1])/2;
  for(const tile of tiles)for(const [i,j,k] of [[0,1,a],[2,3,a],[0,2,b],[1,3,b]]){
    const rise=Math.abs(height(tile[i])-height(tile[j]));
    if(rise>g.steps[k])scale=Math.min(scale,g.steps[k]/rise);
  }
  for(const n of nodes.values()){
    n.low[k]=Math.fround(lo+scale*n.inset[0]);n.high[k]=Math.fround(hi-scale*n.inset[1]);
    assert(n.high[k]>n.low[k],'inverted panel depth');
  }
  g.sheet={axis:k,ends:tiles.map(tile=>[tile.map(n=>n.low[k]),tile.map(n=>n.high[k])])};
}
module.exports={fitPanel,depthUV,horizontal};
