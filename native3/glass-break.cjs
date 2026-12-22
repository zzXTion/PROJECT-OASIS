'use strict';
// Generate the window map entirely from the exterior indexed draw. The
// VGWH directory uses physical slots. VGWC stores a first-level draw index.
const check=require('node:assert/strict');
const align=n=>Math.ceil(n/16)*16;
const axes=[0,1,2],seq=(n,f)=>Array.from({length:n},(_,i)=>f(i));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>axes.map(k=>a[k]-b[k]),mul=(a,x)=>a.map(t=>t*x);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>mul(a,1/Math.hypot(...a));
const point=(v,i)=>[v[3*i],v[3*i+1],v[3*i+2]];
const project=(m,p)=>axes.map(k=>p[0]*m[k]+p[1]*m[k+4]+p[2]*m[k+8]+m[k+12]);

function paneProjection({pane,positions:v,ids,indices}){
  const ix=ids??indices;
  check(v?.length&&!(v.length%3)&&ix?.length&&!(ix.length%3),'invalid glass triangles');
  // Area-weighted plane. Orient triangles consistently even on a sheet
  // with mirrored winding or a duplicate reverse-facing patch.
  let reference,largest=0;
  const triangles=[];
  for(let i=0;i<ix.length;i+=3){
    const [a,b,c]=axes.map(k=>point(v,ix[i+k]));
    const n=cross(sub(b,a),sub(c,a)),area=dot(n,n);
    check(Number.isFinite(area),'invalid glass vertex');
    if(area>largest){reference=n;largest=area}
    triangles.push(n);
  }
  check(largest>0,'degenerate glass sheet');
  const normal=[0,0,0];
  for(const t of triangles){
    const sign=dot(reference,t)<0?-1:1;
    for(const k of axes)normal[k]+=sign*t[k];
  }
  let n=unit(normal);
  const forward=pane==='windscreen'?[1,0,0]:pane==='windscreen_r'?[-1,0,0]:[0,-1,0];
  let u=[-n[1],n[0],0];
  if(Math.hypot(...u)<1e-5){
    if(n[2]>0)n=mul(n,-1);
    u=sub(forward,mul(n,dot(forward,n)));
  }else if(dot(u,forward)<0){
    u=mul(u,-1);n=mul(n,-1);
  }
  u=unit(u);
  const basis=[u,cross(u,n),n],lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
  for(const i of ix){
    const p=point(v,i);
    for(const k of axes){
      const t=dot(p,basis[k]);
      lo[k]=Math.min(lo[k],t);hi[k]=Math.max(hi[k],t);
    }
  }
  // Roughly 40 samples per metre. Put extrema on texel centres. Limit
  // resolution to keep both horizontal byte indices and row offsets safe.
  const dims=[0,1].map(k=>{
    const span=hi[k]-lo[k];
    check(span>.0001,'degenerate glass projection');
    return Math.min(128,Math.ceil(span*40)+1);
  });
  const scales=[...dims.map((d,k)=>(d-1)/(hi[k]-lo[k])),1];
  const matrix=axes.flatMap(i=>[...axes.map(k=>basis[k][i]*scales[k]),0]);
  matrix.push(.5-lo[0]*scales[0],.5-lo[1]*scales[1],-(hi[2]+lo[2])/2,1);
  const packed=matrix.map(Math.fround);
  return {width:dims[0],height:dims[1],matrix:packed,project:p=>project(packed,p)};
}
// A texel represents a sample of a pane's edge field. Fill indexed
// triangles individually to retain inset corners and holes in the GLB.
// The 14 cm transition is a workshop approximation of the observed ramp.
const band=.14;
const sideWindow=name=>/^window_[lr][fr]$/.test(name);
// Only a tagged older bundle is read with its original edge-field rules.
// Both private registration and the stock replacement pass use this reader.
function glassProfile(tool){
  if(tool==='0.11.9')return true;
  if(/^0\.12\.[01]$/.test(tool))return '0.12.1';
  return /^0\.(?:(?:12|13|14|15)\.\d+|16\.[01])$/.test(tool)?'0.16.1':false;
}
function narrowSide(name,height,matrix){
  return sideWindow(name)&&
    (height-1)/Math.hypot(matrix[1],matrix[5],matrix[9])<=2*band;
}
// The crack UVs still use the unpadded projection. Only the VGWC field
// receives one guard sample around the pane, matching full-height native
// maps. A nearly horizontal or extremely wide pane can hit the X limit.
function breakProjection(item){
  const {width,height,matrix}=paneProjection(item);
  if(!narrowSide(item.pane,height,matrix))return {width,height,matrix};
  const padX=width<=126?1:0;
  matrix[12]=Math.fround(matrix[12]+padX);
  matrix[13]=Math.fround(matrix[13]+1);
  return {width:width+2*padX,height:height+2,matrix,narrow:true};
}
// Keep a closed profile on short, framed windows. A 0x20001 record in
// stock cars can cover just the bottom strip with negative projected Y
// above it. It cannot be treated as a full-height, open-topped chart.
function narrowField(grid,width,height){
  const pitch=width+2;
  // Count shared-edge steps to a gap. Measuring diagonally to a missing
  // corner would keep a third band on the sloped sill of a small window.
  // The guard is 1/4, the visible edge 2/4 and two steps in is full.
  const distance=grid.map(covered=>covered*3),values=new Uint8Array(width*height);
  for(let y=1;y<=height;y++)for(let x=1;x<=width;x++){
    const i=y*pitch+x;
    distance[i]=Math.min(distance[i],distance[i-1]+1,distance[i-pitch]+1);
  }
  for(let y=height;y>0;y--)for(let x=width;x>0;x--){
    const i=y*pitch+x;
    if(!grid[i])continue;
    distance[i]=Math.min(distance[i],distance[i+1]+1,distance[i+pitch]+1);
    values[(y-1)*width+x-1]=Math.round(255*(distance[i]+1)/4);
  }
  const peak=Math.max(...values);
  if(peak<255)for(let i=0;i<values.length;i++)values[i]=Math.round(values[i]*255/peak);
  // Extend only the first and last occupied run on each scanline. The
  // interior of a hole must stay empty even when it is one texel wide.
  function margins(count,length,step,stride){
    for(let i=0;i<count;i++){
      const start=i*stride;
      let lo=length,hi=-1;
      for(let j=0;j<length;j++)if(grid[pitch+1+start+j*step]){
        lo=Math.min(lo,j);hi=j;
      }
      if(hi<0)continue;
      const base=i*(stride===pitch?width:1),delta=step===pitch?width:1;
      if(lo>0)values[base+(lo-1)*delta]=64;
      if(hi+1<length)values[base+(hi+1)*delta]=64;
    }
  }
  margins(height,width,1,pitch);margins(width,height,pitch,1);
  return values;
}
// Two overlapping edge ramps can erase the interior of a sloping window
// even when its bounding rectangle is tall. Look for a complete texel cell:
// a single maximum does not survive interpolation across a hit footprint.
function hasInterior(values,width){
  for(let i=width+1;i<values.length;i++)if(i%width&&values[i]===255&&values[i-1]===255&&
    values[i-width]===255&&values[i-width-1]===255)return true;
  return false;
}
function raster({width,height,matrix,narrow},positions,ids,name,legacy=false){
  const pitch=width+2,grid=new Uint8Array(pitch*(height+2));
  const xy=seq(positions.length/3,i=>project(matrix,point(positions,i)).slice(0,2).map(x=>x-.5));
  const edge=([ax,ay],[bx,by],x,y)=>(bx-ax)*(y-ay)-(by-ay)*(x-ax);
  for(let t=0;t<ids.length;t+=3){
    const [a,b,c]=axes.map(k=>xy[ids[t+k]]),det=edge(a,b,...c);
    if(Math.abs(det)<1e-9)continue;
    const sign=Math.sign(det);
    const x0=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),x1=Math.min(width-1,Math.ceil(Math.max(a[0],b[0],c[0])));
    const y0=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),y1=Math.min(height-1,Math.ceil(Math.max(a[1],b[1],c[1])));
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      if(sign*edge(a,b,x,y)>=-.002&&sign*edge(b,c,x,y)>=-.002&&sign*edge(c,a,x,y)>=-.002)
        grid[(y+1)*pitch+x+1]=1;
    }
  }
  check(grid.some(Boolean),'empty glass projection');
  if(narrow)return {flags:0x20000,values:narrowField(grid,width,height)};
  const step=[0,1].map(k=>1/Math.hypot(matrix[k],matrix[k+4],matrix[k+8]));
  const closed=edgeField(grid,width,height,step,false);
  if(!legacy&&sideWindow(name)&&!hasInterior(closed,width)){
    // Use the short-window ramp on the actual indexed footprint. Keep the
    // original projection, crack UVs, holes, collision and closed rim flag.
    const values=narrowField(grid,width,height);
    return {flags:0x20000,values,adaptive:true};
  }
  // Read-only compatibility with 0.12.0 and 0.12.1. The boolean legacy
  // path for 0.11.9 always used the unpadded closed field.
  if(legacy!=='0.12.1'||!sideWindow(name)||(height-1)*step[1]>2*band||closed.includes(255))
    return {flags:0x20000,values:closed};
  // Continue the field up to the top of each occupied column. Leave holes
  // below its first covered texel and gaps between separate islands intact.
  // Neither the visible geometry nor the collision mesh is enlarged.
  for(let x=1;x<=width;x++){
    let y=1;
    while(y<=height&&!grid[y*pitch+x])y++;
    if(y<=height)while(--y>0)grid[y*pitch+x]=1;
  }
  const values=edgeField(grid,width,height,step,true);
  const peak=Math.max(...values.subarray(0,width));
  check(peak>0,'empty narrow glass field');
  // Very shallow sheets may fit less than one full ramp. Preserve the
  // relative edge falloff, including all zero samples, when normalizing.
  if(peak<255)for(let i=0;i<values.length;i++)values[i]=Math.min(255,Math.round(values[i]*255/peak));
  return {flags:0x20001,values};
}
function edgeField(grid,width,height,step,openTop){
  const pitch=width+2;
  // Distance to the closest uncovered texel. The outside border of the
  // grid supplies samples for a rectangular pane with four straight edges.
  const values=new Uint8Array(width*height),limit=band+Math.min(...step)*.5;
  const rx=Math.min(width,Math.ceil(limit/step[0])),ry=Math.min(height,Math.ceil(limit/step[1]));
  for(let y=1;y<=height;y++)for(let x=1;x<=width;x++){
    if(!grid[y*pitch+x])continue;
    let nearest=limit**2;
    for(let j=Math.max(openTop?1:0,y-ry);j<=Math.min(height+1,y+ry);j++){
      const dy=((j-y)*step[1])**2;
      if(dy>=nearest)continue;
      for(let i=Math.max(0,x-rx);i<=Math.min(width+1,x+rx);i++)
        if(!grid[j*pitch+i])nearest=Math.min(nearest,dy+((i-x)*step[0])**2);
    }
    values[(y-1)*width+x-1]=Math.round(255*(Math.sqrt(nearest)-limit+band)/band);
  }
  return values;
}

// Each native scanline has one or two inclusive byte runs. Blank rows
// consist solely of FF. Values omitted between two runs are fully solid.
function encodeRows(values,width,height){
  const offsets=[],data=[];
  for(let y=0;y<height;y++){
    offsets.push(data.length);
    const row=values.subarray(width*y,width*(y+1)),lo=row.findIndex(x=>x>0),hi=row.findLastIndex(x=>x>0);
    if(lo<0){data.push(255);continue}
    let start=-1,count=0;
    for(let i=lo+1;i<hi;i++){
      if(row[i]!==255)continue;
      const first=i;
      while(i<hi&&row[i]===255)i++;
      if(i-first>count){start=first;count=i-first}
    }
    if(count>1)data.push(lo,start-1,...row.subarray(lo,start),start+count,hi,...row.subarray(start+count,hi+1));
    else data.push(lo,hi,...row.subarray(lo,hi+1),255);
  }
  check(data.length<=65535,'glass row offset overflow');
  const bytes=new Uint8Array(2*height+data.length),view=new DataView(bytes.buffer);
  offsets.forEach((start,i)=>view.setUint16(2*i,start,true));
  bytes.set(data,2*height);
  return bytes;
}

function worldPositions(gpu,vb){
  const {positions}=require('./workshop.cjs').native._preview.geometry(gpu,vb);
  for(let i=0;i<positions.length;i+=3){
    const z=positions[i+1];positions[i+1]=-positions[i+2];positions[i+2]=z;
  }
  return positions;
}
function stagedPositions(a,draw,index,item){
  // Use the same source projection as UV generation, but rasterize the
  // final quantized vertices so registration can reproduce every sample.
  const u=p=>a.view.getUint32(p,true),ref=p=>u(p)-0x50000000;
  const group=ref(ref(ref(draw+80))),object=ref(ref(group+8)+8*index);
  const at=u(ref(object+8)+24)-0x60000000;
  const bytes=a.gpu.find(([offset])=>offset===at)?.[1];
  check(bytes,'missing staged glass vertices');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  check.equal(view.getUint32(0,true),0x4042,'unexpected glass position stream');
  return worldPositions(view,{off:0,n:item.positions.length/3,fields:{0:{offset:128,width:8,format:66}}});
}
function panes(bones,slots){
  const seen=new Set(),result=new Map();
  for(const row of slots){
    const {slot,bone,name}=row;
    check(Number.isInteger(slot)&&slot>=0&&slot<4096&&bone>0&&bones[bone]?.name===name&&
      !result.has(slot)&&!seen.has(bone),'invalid or duplicate glass slot');
    seen.add(bone);result.set(slot,row);
  }
  return result;
}
function writeGlass(a,cfg,items,glassSlots=[]){
  const {alloc,link,word,dword,floats,bytes}=a;
  const slots=panes(cfg.bones,glassSlots),records=[];
  check.equal(a.view.getBigUint64(240,true),0n,'glass directory already present');
  if(!slots.size)return [];
  let total=align(12+slots.size*8);
  for(const {name,bone,slot} of slots.values()){
    const draws=[];
    for(const [i,item] of items.entries())if(item.bone===bone&&item.pane===name&&item.paneSide===0)draws.push(i);
    check.equal(draws.length,1,'glass requires one exterior draw per bone');
    const draw=draws[0],item=items[draw],projection=breakProjection(item);
    const {width,height,matrix}=projection;
    const points=stagedPositions(a,cfg.draw,draw,item);
    const {flags,values,adaptive}=raster(projection,points,item.ids,name);
    const data=encodeRows(values,width,height);
    const row={name,bone,slot,draw,width,height,bytes:data.length};
    if(adaptive)row.interiorSamples=values.filter(x=>x===255).length;
    records.push({row,offset:total,matrix,data,flags});
    total+=align(112+data.length);
  }
  const g=alloc(total);
  link(240,g);dword(g,0x56475748);word(g+4,112);word(g+6,records.length);dword(g+8,total);
  for(const [i,{row,offset,matrix,data,flags}] of records.entries()){
    const at=g+offset;
    dword(g+12+8*i,row.slot);dword(g+16+8*i,offset);
    floats(at,matrix);dword(at+64,0x56475743);
    word(at+68,row.slot);word(at+70,row.draw);word(at+72,row.width);word(at+74,row.height);
    dword(at+76,data.length);
    floats(at+88,[-band/2,band/2]);dword(at+96,flags);floats(at+100,[1/band]);
    bytes.set(data,at+112);
  }
  return records.map(r=>r.row);
}
// Parse runs independently of the encoder. In particular a FF sample in
// a run is a valid intensity and must not be mistaken for the end marker.
function decodeRows(d,base,size,width,height){
  const out=new Uint8Array(width*height),start=base+2*height;
  const offset=i=>i===height?base+size:start+d.getUint16(base+2*i,true);
  check(size>2*height&&offset(0)===start,'invalid glass row table');
  for(let y=0;y<height;y++){
    let at=offset(y),last=-1;
    const end=offset(y+1);
    check(at<end&&end<=base+size,'invalid glass row range');
    for(let i=0;i<2;i++){
      check(at<end,'missing glass run');
      const lo=d.getUint8(at++);
      if(lo===255)break;
      check(at<end&&lo>last,'invalid glass run order');
      const hi=d.getUint8(at++);
      check(lo<=hi&&hi<width&&at+hi-lo+1<=end,'invalid glass run length');
      if(i)out.fill(255,y*width+last+1,y*width+lo);
      for(let x=lo;x<=hi;x++)out[y*width+x]=d.getUint8(at++);
      last=hi;
    }
    check.equal(at,end,'extra glass row data');
  }
  return out;
}
function verifyProjection({matrix:m,width,height},positions,name,legacy){
  const [u,v,n]=axes.map(i=>[m[i],m[i+4],m[i+8]]);
  check(m.every(Number.isFinite)&&m[3]===0&&m[7]===0&&m[11]===0&&m[15]===1&&
    Math.abs(Math.hypot(...n)-1)<1e-5&&Math.abs(dot(cross(unit(u),unit(v)),n)+1)<1e-5,
    'invalid glass projection basis');
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
  for(let i=0;i<positions.length/3;i++){
    const p=project(m,point(positions,i));
    for(const k of axes){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k])}
  }
  const pads=[0,1].map(k=>lo[k]>1?1:0);
  const narrow=(!legacy||legacy==='0.16.1')&&narrowSide(name,height-2*pads[1],m);
  check(pads[1]===Number(narrow)&&pads[0]===Number(narrow&&width-2*pads[0]<=126),
    'wrong glass projection margin');
  for(const [k,count] of [width,height].entries()){
    const tolerance=.002+.00012*Math.hypot(...(k?v:u));
    check(Math.abs(lo[k]-.5-pads[k])<tolerance&&Math.abs(hi[k]+.5+pads[k]-count)<tolerance,'glass projection outside pane');
  }
  check(Math.abs(lo[2]+hi[2])<.0003,'glass plane offset mismatch');
  return narrow;
}
function verifyGlass({buffer,gpu,levels},bones,glassSlots=[],legacy=false){
  const slots=panes(bones,glassSlots),d=new DataView(buffer,16,gpu.byteOffset-16);
  const w=i=>d.getUint16(i,true),u=i=>d.getUint32(i,true),f=i=>d.getFloat32(i,true);
  function ptr(i,n){
    const at=u(i)-0x50000000;
    check(u(i+4)===0&&at>=512&&at%8===0&&at+n<=d.byteLength,'glass pointer out of bounds');
    return at;
  }
  if(!slots.size){
    check(!u(240)&&!u(244),'unexpected glass directory');
    return [];
  }
  const g=ptr(240,12),count=w(g+6),total=u(g+8);
  check(u(g)===0x56475748&&w(g+4)===112&&count===slots.size&&count<=w(54)&&
    total>=align(12+8*count)&&g+total<=d.byteLength,'invalid glass directory');
  const parts=ptr(32,8+112*w(52))+8,links=ptr(40,80*w(54)),rows=[];
  let next=align(12+8*count);
  for(let i=0;i<count;i++){
    const slot=u(g+12+8*i),offset=u(g+16+8*i),at=g+offset;
    check(slot<w(54)&&slots.has(slot)&&offset===next&&offset+112<=total,'invalid glass slot or offset');
    const {name,bone,key,material}=slots.get(slot);
    slots.delete(slot);
    const link=links+slot*80,owner=w(link+72),part=parts+112*owner,h=ptr(link+48,304);
    check(owner<w(52)&&w(link+74)===slot&&w(part+8)===bone&&w(part+18)<=slot&&slot<w(part+20)&&
      w(h+16)===0x4304&&w(h+18)===slot&&u(h+24)===key&&u(ptr(h+240,8))===material,'wrong glass collision owner');
    const draw=w(at+70),width=w(at+72),height=w(at+74),bytes=u(at+76);
    next+=align(112+bytes);
    check(u(at+64)===0x56475743&&w(at+68)===slot&&width>=2&&width<=128&&height>=2&&height<=128&&
      next<=total&&bytes>2*height,'invalid glass record');
    check(!u(at+80)&&!u(at+84)&&f(at+88)===Math.fround(-band/2)&&f(at+92)===Math.fround(band/2)&&
      f(at+100)===Math.fround(1/band)&&!u(at+104)&&!u(at+108),'invalid glass field parameters');
    const exterior=levels[0][draw];
    check(exterior?.effect===0xfa9cc069,'wrong glass draw');
    const {vb}=exterior,joint=vb.fields[8],side=vb.fields[12],color=vb.fields[1];
    check(joint?.width===2&&side?.width===4&&color?.width===4,'missing glass vertex fields');
    for(let j=0;j<vb.n;j++){
      check(gpu.getUint16(joint.offset+2*j,true)===bone&&gpu.getUint8(side.offset+4*j+3)===0&&
        gpu.getUint8(color.offset+4*j+3)===255,'wrong glass exterior or bone');
    }
    const projection={matrix:seq(16,k=>f(at+4*k)),width,height};
    const positions=worldPositions(gpu,vb),ids=require('./workshop.cjs').native.fragment.indices(gpu,exterior);
    projection.narrow=verifyProjection(projection,positions,name,legacy);
    const values=decodeRows(d,at+112,bytes,width,height),expected=raster(projection,positions,ids,name,legacy);
    check(u(at+96)===expected.flags,'wrong glass edge profile');
    if(!legacy&&sideWindow(name))check(values.includes(255),'side glass has no full-strength interior');
    check(values.every((v,k)=>v===expected.values[k]),'glass field does not match indexed surface');
    for(let k=at+112+bytes;k<g+next;k++)check(!d.getUint8(k),'unexpected glass record padding');
    const row={name,bone,slot,draw,width,height,bytes};
    if(expected.adaptive)row.interiorSamples=values.filter(x=>x===255).length;
    rows.push(row);
  }
  check.equal(next,total,'glass directory length mismatch');
  return rows;
}
module.exports={paneProjection,writeGlass,verifyGlass,glassProfile};
