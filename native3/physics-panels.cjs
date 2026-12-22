'use strict';
// Local solvers for generated panels. Native 2-D panels carry
// one particle halfway along each depth pair and one extra seam mesh. Door
// mirrors instead use a single 3-D cell and a constrained swivel attachment.
// The format stores rest-space Jacobians in BOTH participating grids.
const assert=require('node:assert/strict');
const rest=require('./physics-panel-rest.cjs');
const seq=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
const axes=[0,1,2],none=65535;
const dif=(b,a)=>b.map((x,k)=>x-a[k]);
const mid=(a,b)=>a.map((x,k)=>Math.fround((x+b[k])*.5));
const norm=v=>Math.hypot(...v);
const cross=(a,b)=>axes.map(k=>a[(k+1)%3]*b[(k+2)%3]-a[(k+2)%3]*b[(k+1)%3]);
const weighted=(pts,w)=>axes.map(k=>pts.reduce((s,q,j)=>s+q[k]*w[j],0));
function inverse([a,b,c]){
  const rows=[cross(b,c),cross(c,a),cross(a,b)],det=rows[0].reduce((v,x,k)=>v+x*a[k],0);
  assert(det>0&&Number.isFinite(det),'degenerate panel frame');
  return axes.map(i=>axes.map(j=>rows[j][i]/det));
}
// Stage a relocatable table tree with zero padding. During readback rebuild
// the expected rows from the *serialized* grid, independently checking each
// pointer via the owning damage table's non-overlap / bounds validator.
function block(size){
  const bytes=new Uint8Array(size),view=new DataView(bytes.buffer),links=[];
  const word=(p,n)=>{assert(Number.isInteger(n)&&n>=0&&n<=65535);view.setUint16(p,n,true)};
  const dword=(p,n)=>view.setUint32(p,n,true);
  const words=(p,v)=>v.forEach((x,i)=>word(p+2*i,x));
  const floats=(p,v)=>v.forEach((x,i)=>{assert(Number.isFinite(x));view.setFloat32(p+4*i,x,true)});
  function array(offset,count,stride,mode='table'){
    assert(count>0&&count<=65535);
    const entry=block(mode==='bits'?4*Math.ceil(count/32):count*stride);
    if(mode==='list'){
      dword(offset,count);dword(offset+4,count);offset+=8;
    }else words(offset+8,[mode==='bits'?Math.ceil(count/32):count,count]);
    links.push([offset,entry]);
    return entry;
  }
  function write(a,at){
    a.bytes.set(bytes,at);
    for(const [off,node] of links){
      const addr=a.alloc(node.bytes.length);
      a.link(at+off,addr);node.write(a,addr);
    }
  }
  function check(d,at,ptr){
    const copy=new Uint8Array(d.buffer,d.byteOffset+at,size).slice();
    for(const [off,node] of links){
      node.check(d,ptr(at+off,node.bytes.length),ptr);
      copy.fill(0,off,off+8);
    }
    assert(copy.every((v,i)=>v===bytes[i]),'local solver payload mismatch at '+at);
  }
  return {view,bytes,word,dword,words,floats,array,write,check};
}
function panelRows(d,root){
  const w=p=>d.getUint16(p,true),f=p=>d.getFloat32(p,true);
  const ref=p=>Number(d.getBigUint64(p,true)-0x50000000n);
  const zones=ref(root+48),points=ref(root+64),cells=ref(root+96),aux=ref(root+296);
  const groups=w(root+56),rows=[];
  function point(i){
    assert(i<w(root+72));
    return axes.map(k=>f(points+12*i+4*k));
  }
  function cage(i){
    assert(i<groups);
    const z=zones+22*i,start=w(z+6),n=w(z+4),first=w(z+10),m=w(z+8);
    assert(n>0&&n<=72&&m>0&&m<=30&&start+n<=w(root+72)&&first+m<=w(root+104));
    const vertices=seq(n,j=>point(start+j));
    const corners=seq(m,j=>seq(8,k=>w(cells+32*(first+j)+2*k)));
    assert(corners.every(c=>new Set(c).size===8&&c.every(x=>x>=start&&x<start+n)));
    const lo=axes.map(k=>Math.min(...vertices.map(v=>v[k])));
    const hi=axes.map(k=>Math.max(...vertices.map(v=>v[k])));
    return {group:i,first,corners,start,n,m,lo,hi};
  }
  const byBone=new Map();
  for(let i=1;i<groups;i++){
    const z=zones+22*i,flags=w(z)&~4,kind=w(z+2),size=w(z+4),total=w(z+8);
    let role;
    if(kind===2&&flags===1&&size===16&&total===3)role='bumper';
    if(kind===2&&flags===1&&size===18&&total===4)role='fender';
    if(kind===2&&flags===49&&size===50&&total===16)role='bonnet';
    if(kind===3&&flags===145&&size===8&&total===1)role='mirror';
    if(!role)continue;
    const bone=w(z+12),parent=w(z+14),g=cage(i);
    assert(parent<i&&bone>0&&bone<w(root+40));
    // A curved cell's two diagonal endpoints need not attain its extrema.
    assert.equal(w(root+216),w(root+104));
    for(const [j,ids] of g.corners.entries()){
      const bounds=ref(root+208)+32*(g.first+j),pts=ids.map(point);
      for(const k of axes){
        const values=pts.map(p=>p[k]);
        assert.equal(f(bounds+4*k),Math.min(...values),'wrong panel lower bound');
        assert.equal(f(bounds+16+4*k),Math.max(...values),'wrong panel upper bound');
      }
    }
    if(!byBone.size){
      const body=ref(32)+8;
      for(let j=0;j<w(52);j++)byBone.set(w(body+112*j+8),j);
    }
    const index=byBone.get(bone),part=ref(32)+8+112*index;
    assert(index!=null&&index>0);
    const begin=w(part+18),end=w(part+20);
    assert(begin<end&&end<=w(54));
    let mass=0;
    for(let j=begin;j<end;j++)mass+=f(ref(40)+80*j+44);
    assert(mass>0&&Number.isFinite(mass));
    const mirror=role==='mirror';
    if(mirror)assert(index<255,'mirror physical index exceeds native field');
    const parentCage=cage(parent);
    const row={role,bone,index,z,group:i,extended:aux+120*i,parent:parentCage,point,
      n:mirror?8:size/2,m:total,mass:mirror?30:Math.fround(mass),g,
      attachments:mirror?1:role==='bumper'?2:3};
    rows.push(row);
  }
  return rows;
}
// All generated supporting cages have regular, axis-aligned cells. Locate
// the global parent cell for a world-space rest anchor, including edge ties.
function bind(row,anchor){
  const {parent,point}=row;
  for(const [j,c] of parent.corners.entries()){
    const a=point(c[0]),h=dif(point(c[7]),a);
    assert(h.every(v=>v>0),'invalid parent bounds');
    const uv=dif(anchor,a).map((x,k)=>x/h[k]);
    if(uv.every(v=>v>=-1e-6&&v<=1+1e-6)){
      return {cell:parent.first+j,uv:uv.map(x=>Math.min(1,Math.max(0,x))),h};
    }
  }
  throw Error('panel attachment outside parent cage');
}
function project(row){
  const {point,g,role}=row,mirror=role==='mirror';
  if(mirror)return {points:g.corners[0].map(point),faces:[seq(8,i=>i)]};
  const pairs=[],ids=new Map(),points=[];
  // Winding of native face particles follows the outside perimeter. The
  // four-index shape records themselves are stored in tensor-product order.
  const faces=g.corners.map((corners,j)=>{
    const result=[];
    for(const k of [0,2,6,4]){
      const a=corners[k],b=corners[k+1];
      if(!ids.has(a)){
        ids.set(a,points.length);
        pairs.push({a,b,j});
        points.push(mid(point(a),point(b)));
      }
      const id=ids.get(a);assert.equal(pairs[id].b,b);
      result[k/2]=id;
    }
    return [result[0],result[2],result[1],result[3]];
  });
  assert.equal(points.length,row.n);
  const axis=point(pairs[0].a)[2]!==point(pairs[0].b)[2]?2:role==='bumper'?1:0;
  if(role==='bonnet')assert.equal(axis,2);
  let curved=false;
  for(const {a,b} of pairs){
    const lo=point(a),hi=point(b);
    assert(axes.every(k=>k===axis?hi[k]>lo[k]:hi[k]===lo[k]),'invalid panel depth pair');
    if(lo[axis]!==g.lo[axis]||hi[axis]!==g.hi[axis])curved=true;
  }
  const quads=faces.map(ids=>rest.quad(ids.map(k=>points[k])));
  assert(quads.every(q=>q.normal[axis]>0),'inverted panel face');
  return {points,faces,pairs,quads,axis,curved};
}
// Join each projected panel to the parent shell through a perimeter strip.
// A corner gets an extra quad, so the seam stays closed at all four turns.
function seam(row,{points,faces,axis},aux){
  const {g,parent,role}=row,vertices=points.slice(),patches=faces.slice(),edges=[];
  const nx=role==='bumper'?3:role==='fender'?2:4,ny=faces.length/nx;
  const side=(x,y,i,j)=>{
    const q=x*ny+y;
    edges.push({a:faces[q][i],b:faces[q][j],q});
  };
  for(let y=0;y<ny;y++)side(0,y,0,2);
  for(let x=0;x<nx;x++)side(x,ny-1,2,3);
  for(let y=ny-1;y>=0;y--)side(nx-1,y,3,1);
  for(let x=nx-1;x>=0;x--)side(x,0,1,0);
  const center=mid(g.lo,g.hi);
  const expanded=(id,v)=>{
    const p=points[id],index=vertices.length;
    vertices.push(p.map((x,k)=>Math.max(parent.lo[k],Math.min(parent.hi[k],x+v[k]))));
    return index;
  };
  const margin=Math.min(.06,Math.min(...dif(g.hi,g.lo))*.25);
  const out=edges.map(({a,b})=>{
    const m=mid(points[a],points[b]);
    return axes.map(k=>k!==axis&&points[a][k]===points[b][k]?Math.sign(m[k]-center[k])*margin:0);
  });
  const ed=aux.array(16,edges.length,8,'list');
  let prev=expanded(edges[0].a,out[0]);
  for(const [i,{a,b,q}] of edges.entries()){
    const next=(i+1)%edges.length;
    assert.equal(b,edges[next].a);
    ed.words(i*8,[a,b,q,patches.length]);
    let end=expanded(b,out[i]);
    patches.push([a,b,prev,end]);prev=end;
    if(out[i].some((x,k)=>x!==out[next][k])){
      const corner=expanded(b,out[i].map((x,k)=>x+out[next][k]));
      const turn=next?expanded(b,out[next]):points.length;
      patches.push([b,turn,prev,corner]);prev=turn;
    }
  }
  assert.equal(prev,points.length);
  const nodes=aux.array(0,vertices.length,8,'list');
  for(const [j,anchor] of vertices.entries()){
    const {cell,uv}=bind(row,anchor);
    nodes.words(8*j,[cell,...uv.map(x=>Math.round(x*none))]);
  }
  const facesTable=aux.array(64,patches.length,8,'list');
  patches.forEach((q,j)=>facesTable.words(8*j,q));
  const sidePositive=axis===2||center[axis]>=0;
  const sides=aux.array(32,patches.length,0,'bits');
  if(sidePositive)for(let i=0;i<patches.length;i++)sides.bytes[i>>3]|=1<<(i&7);
  // Native perimeter masks are specific to these three grid topologies and
  // assume the same counterclockwise edge sequence as the loop above.
  const masks={bumper:[12,0xeab],fender:[16,0x6c39],bonnet:[64,0x20083119,0x644c2008]};
  const [bits,...values]=masks[role];
  const boundary=aux.array(48,bits,0,'bits');
  values.forEach((v,j)=>boundary.dword(j*4,v));
  aux.dword(84,faces.length);
}
function surface(row,data,s,aux){
  const {points,faces,pairs,quads,curved}=data,bumper=row.role==='bumper';
  const tiles=s.array(48,faces.length,36),flat=s.array(112,faces.length,24);
  const neighbors=new Map(),bends=[];
  for(const [j,q] of faces.entries()){
    const area=2*quads[j].area;
    tiles.words(36*j,q);flat.words(24*j,q);
    tiles.floats(36*j+8,[area,bumper?999999.75:999999488,.030625,
      ...(bumper?[.3,.1,.5,10000]:[.05,.01,.5,0])]);
    flat.floats(24*j+8,[area,curved?quads[j].warp:0,bumper?2e-5:2e-8,0]);
    const [a,b,c,d]=q;
    // Consistent winding of the two exterior edges around a shared edge.
    for(const [i,k,m,n] of [[a,c,b,d],[d,b,c,a],[b,a,d,c],[c,d,a,b]]){
      const key=Math.min(i,k)*points.length+Math.max(i,k);
      if(neighbors.has(key)){
        const [x,y]=neighbors.get(key);
        bends.push([y,x,i,k,m,n]);
        neighbors.delete(key);
      }else neighbors.set(key,[m,n]);
    }
  }
  assert.equal(bends.length,row.role==='bumper'?2:row.role==='fender'?4:24);
  const bendsTable=s.array(128,bends.length,40);
  bends.forEach((ids,j)=>{
    const pts=ids.map(i=>points[i]),[a,,c,d,e]=pts;
    // Keep the original flat grid arithmetic for legacy package readback.
    const values=curved?rest.bend(pts):[2/norm(dif(a,e)),0];
    const compliance=(bumper?2e-5:2e-8)/norm(dif(c,d));
    bendsTable.words(j*40,ids);
    bendsTable.floats(j*40+12,[...values,compliance,0,...(bumper?[.1,.5,10000]:[.005,.5,5000])]);
  });
  const depth=s.array(304,pairs.length,32);
  pairs.forEach(({a,b,j},i)=>{
    const lo=row.point(a),hi=row.point(b);
    const offset=curved?rest.depth(quads[j].normal,lo,hi):[0,0,norm(dif(hi,lo))/2];
    depth.floats(i*32,[...offset,0]);
    depth.words(i*32+16,[i,j,a,b]);
  });
  seam(row,data,aux);
}
function mounts(row){
  // Local rest fractions and structural response of three basic attachment
  // layouts. The last fields are native attachment identifiers and flags.
  switch(row.role){
    case 'mirror':{
      const left=row.g.lo[0]+row.g.hi[0]<0;
      return [{j:0,uv:[left ? .8 : .2,.5,.5],key:left?0xaf5c2af5:0x92cd71d8,left,rot:.03}];
    }
    case 'bumper':return [
      {j:0,uv:[.25,.5],key:0x550bf7c8,shift:.0001,rot:.0001,flags:10},
      {j:2,uv:[.75,.5],key:0x89cfa887,shift:.0001,rot:.0001,flags:10}
    ];
    case 'fender':return [
      {j:3,uv:[.4,.5],key:0x1e318ee3,shift:.01,rot:.0001,force:50,limit:1000},
      {j:1,uv:[.3,.5],key:0x03efc21c,shift:.01,rot:.0001,limit:1500},
      {j:0,uv:[.5,.5],key:0x40c96fb3,shift:.01,rot:.0001,limit:1500}
    ];
    case 'bonnet':return [
      {j:0,uv:[.4,.2],key:0x6d59eb8c,shift:-1,rot:.0001,limit:20000},
      {j:12,uv:[.6,.2],key:0xa21aa3ac,shift:-1,rot:.0001,limit:20000},
      {j:7,uv:[.95,.7],key:0xd06206b8,shift:-1,rot:.0001}
    ];
  }
}
function attach(row,{points,faces,quads},s){
  const mirror=row.role==='mirror',layout=mounts(row);
  assert.equal(layout.length,row.attachments);
  const table=s.array(336,layout.length,336);
  layout.forEach(({j,uv,key,left,shift,rot,flags=0,force=100,limit=2000},index)=>{
    const at=index*336,ids=faces[j],pts=ids.map(i=>points[i]);
    const weights=mirror?seq(8,i=>uv.reduce((q,x,k)=>q*(i&(4>>k)?x:1-x),1)):
      seq(4,i=>uv.reduce((q,x,k)=>q*(i&(1<<k)?x:1-x),1));
    const anchor=weighted(pts,weights);
    const {cell,uv:target,h}=bind(row,anchor);
    table.words(at,[mirror?0x308:0x204,j]);
    table.words(at+8,ids);table.floats(at+24,weights);
    // 3-D uses the derivative along each cage axis. 2-D uses the face
    // derivatives at the actual attachment and their cross product.
    const basis=mirror?[4,2,1].map(k=>dif(pts[k],pts[0])):rest.derivatives(quads[j],uv);
    if(!mirror)basis.push(cross(basis[0],basis[1]));
    inverse(basis).forEach((v,k)=>table.floats(at+64+16*k,v));
    axes.forEach(k=>table.floats(at+128+16*k,[...axes.map(l=>l===k?1/h[k]:0),target[k]]));
    table.words(at+188,[row.parent.group,cell]);
    if(mirror){
      table.floats(at+192,[left?-.1:-.05,-.075,-.1]);
      table.floats(at+208,[left ? .05 : .1,.075,.05]);
      table.floats(at+276,[-Math.PI/6]);table.floats(at+292,[Math.PI/6]);
      table.floats(at+320,[.33,.66]);
    }else table.floats(at+224,Array(4).fill(shift));
    table.floats(at+240,Array(4).fill(rot));
    table.floats(at+304,[force,limit,-1,-1]);
    table.dword(at+328,key);table.dword(at+332,flags);
  });
}
function author(row,particleKey){
  const {role,mass,n,m,index,g}=row,mirror=role==='mirror';
  const s=block(360),aux=block(120),data=project(row),{points}=data;
  const particles=s.array(0,n,16);
  points.forEach((pt,j)=>particles.floats(j*16,[...pt,n/mass]));
  s.floats(196,[1e-6,1e6,1]);
  s.view.setBigUint64(232,particleKey(particles.bytes),true);
  s.floats(280,[mass]);
  if(mirror){
    const cell=s.array(80,1,44);
    cell.words(0,data.faces[0]);
    cell.floats(16,[dif(g.hi,g.lo).reduce((v,x)=>v*x,1),9999997,0,1,.01,2,10000]);
    s.dword(352,0xffff0000+256*index);
  }else{
    surface(row,data,s,aux);
    s.dword(248,0x01000000);
    s.dword(352,role==='bonnet'?0xffffff01:0xffffff00);
  }
  s.dword(356,role==='bumper'?0x5966ff:role==='fender'?0x4c66ff:0x5900ff);
  // Approximate the local contact distribution on the projected sheets with
  // evenly spaced samples. Stock packs up to 64 samples per panel. Mirrors
  // use one center sample and a signed left/right direction instead.
  const res={mirror:1,bumper:4,fender:3,bonnet:2}[role];
  const contacts=s.array(320,m*res*res,16);
  const axis=data.axis??0;
  const positive=axis===2||g.lo[axis]+g.hi[axis]>=0;
  const radius=Math.min(mirror?127:50,Math.max(1,Math.round((g.hi[axis]-g.lo[axis])*250)));
  const dir=axes.map(k=>k===axis?(positive?254:0):127);
  const coord=q=>Math.floor(255*(q+.5)/res);
  for(let j=0;j<m;j++)for(let x=0;x<res;x++)for(let y=0;y<res;y++){
    const offset=((j*res+x)*res+y)*16;
    let direction=dir,size=radius;
    if(data.curved){
      const u=coord(x)/255,v=coord(y)/255;
      const [dv,du]=rest.derivatives(data.quads[j],[u,v]);
      const normal=cross(du,dv),scale=(positive?127:-127)/norm(normal);
      direction=normal.map(v=>Math.round(127+v*scale));
      const c=g.corners[j],weights=[(1-u)*(1-v),u*(1-v),(1-u)*v,u*v];
      const span=weighted([0,4,2,6].map(i=>dif(row.point(c[i+1]),row.point(c[i]))),weights);
      size=Math.min(50,Math.max(1,Math.round(span[axis]*250)));
    }
    contacts.bytes.set([8*j+(mirror?3:2),0,coord(x),coord(y),mirror?127:0,size,
      128,128,mirror?128:positive?255:0,...direction],offset);
  }
  attach(row,data,s);
  return {s,aux};
}
function writePanels(a,start,rows,particleKey){
  for(const [i,row] of rows.entries()){
    const {s,aux}=author(row,particleKey);
    s.write(a,start+360*(i+1));
    aux.write(a,row.extended);
    a.word(row.z,a.view.getUint16(row.z,true)|4);
    a.word(row.z+16,i+1);
  }
}
function checkPanels(d,root,start,rows,ptr,particleKey){
  const w=p=>d.getUint16(p,true),ref=p=>Number(d.getBigUint64(p,true)-0x50000000n);
  const zones=ref(root+48),count=w(root+56),extra=ref(root+296);
  assert.equal(w(root+304),count);
  let i=0;
  for(let j=0;j<count;j++){
    const row=rows[i],zone=zones+22*j;
    if(row?.group===j){
      assert.equal(w(zone)&4,4,'missing local solver flag');
      assert.equal(w(zone+16),++i,'wrong local solver index');
      const {s,aux}=author(row,particleKey);
      s.check(d,start+360*i,ptr);
      aux.check(d,extra+120*j,ptr);
    }else{
      if(j>0)assert(!(w(zone)&4)&&w(zone+16)===none,'orphan solver link');
      for(let k=0;k<120;k+=4)assert.equal(d.getUint32(extra+120*j+k,true),0,'unexpected damage extension');
    }
  }
  assert.equal(i,rows.length);
}
module.exports={panelRows,writePanels,checkPanels};
