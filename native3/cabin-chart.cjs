'use strict';
// Fit repeated interior charts into a common tile. A UV period may only
// move with a whole triangle. In particular, 0.98..1.02 must never turn
// into a gradient through the middle of a dashboard or button texture.
const REPEAT=10497;
function compact(p,images){
  const {uv,indices,positions,normals}=p;
  if(!p.cabinFinish||!uv||!images.has(p.imageIndex)||!indices?.length||
    !positions||!normals||uv.length*3!==positions.length*2||indices.length>1500000)return p;
  const wrap=[p.wrapS??p.textures?.base?.wrapS??REPEAT,p.wrapT??p.textures?.base?.wrapT??REPEAT];
  const shifts=[],box=[0,0,1,1],axes=[false,false];
  for(let axis=0;axis<2;axis++){
    if(wrap[axis]!==REPEAT)continue;
    let lo=Infinity,hi=-Infinity,begin=0,end=1;
    for(let j=axis;j<uv.length;j+=2){
      lo=Math.min(lo,uv[j]);hi=Math.max(hi,uv[j]);
    }
    // Split components of the same sheet may already be inside the
    // nominal range on one axis. Let them use the same padded cell.
    if(lo>=0&&hi<=1){
      axes[axis]=true;box[axis]=-.125;box[axis+2]=1.125;
      continue;
    }
    const shift=new Float64Array(indices.length/3);
    for(let j=0;j<indices.length;j+=3){
      const a=uv[2*indices[j]+axis],b=uv[2*indices[j+1]+axis],c=uv[2*indices[j+2]+axis];
      const left=Math.min(a,b,c),right=Math.max(a,b,c);
      const origin=Math.floor((left+right)/2);
      shift[j/3]=origin;
      begin=Math.min(begin,left-origin);end=Math.max(end,right-origin);
    }
    // Use the same padded chart for split parts of a shared texture. The
    // padding is in whole eighths of a period to align power-of-two maps.
    if(begin>=-.125&&end<=1.125){begin=-.125;end=1.125}
    if(end-begin>=hi-lo)continue;
    box[axis]=begin;box[axis+2]=end;shifts[axis]=shift;axes[axis]=true;
  }
  if(!shifts.length)return p;
  const keys=new Map(),mapped=[],source=[],triangles=new Uint32Array(indices.length);
  for(let j=0;j<indices.length;j+=3){
    const u=shifts[0]?.[j/3]??0,v=shifts[1]?.[j/3]??0;
    for(let k=j;k<j+3;k++){
      const i=indices[k],key=i+'/'+u+'/'+v;
      let slot=keys.get(key);
      if(slot===undefined){
        // Bound render-only seam expansion even on pathological input.
        if(source.length>=uv.length/2+32768)return p;
        slot=source.length;keys.set(key,slot);source.push(i);
        mapped.push(uv[2*i]-u,uv[2*i+1]-v);
      }
      triangles[k]=slot;
    }
  }
  return {...p,uv:Float32Array.from(mapped),vertexCount:source.length,
    cabinChart:{source:Uint32Array.from(source),indices:triangles,box,axes}};
}

// Decide whether the colour can be represented on an existing chart.
// Different linear colours at the same texture coordinate cannot share
// a texel. Keep their face order and source indices on private UV cells.
function vertexPlan(p,uv){
  const c=p.cabinVertexColor;
  if(!c||c.length!==4*p.positions?.length/3||!p.indices?.length)return;
  if(c.every((x,i)=>x===c[i%4]))return {uniform:Array.from(c.subarray(0,4))};
  if(!uv)return {grid:true};
  const byPoint=new Map();
  for(let i=0;i<uv.length;i+=2){
    const key=uv[i]+','+uv[i+1],v=byPoint.get(key);
    if(v===undefined)byPoint.set(key,i*2);
    else for(let j=0;j<4;j++)if(c[v+j]!==c[i*2+j])return {grid:true};
  }
  for(let i=0;i<p.indices.length;i+=3){
    const a=2*p.indices[i],b=2*p.indices[i+1],d=2*p.indices[i+2];
    if(Math.abs((uv[b]-uv[a])*(uv[d+1]-uv[a+1])-(uv[d]-uv[a])*(uv[b+1]-uv[a+1]))>1e-14)continue;
    for(let j=0;j<4;j++)if(c[2*a+j]!==c[2*b+j]||c[2*a+j]!==c[2*d+j])return {grid:true};
  }
  return {grid:false};
}
function prepare(p,images){
  if(!p.cabinFinish)return p;
  const base=!!(p.uv&&images.has(p.imageIndex));
  const aux=base?null:[p.textures?.normal,p.textures?.emission].find(m=>m?.uv?.length===2*p.positions?.length/3);
  const uv=base?p.uv:aux?.uv,vertices=vertexPlan(p,uv);
  const blend=!uv&&p.alphaMode==='BLEND'&&(p.cabinBaseFactor?.[3]??p.alpha??1)<1&&p.indices?.length;
  if(vertices?.grid||blend){
    const n=p.indices.length,w=Math.ceil(Math.sqrt(n/3)),h=Math.ceil(n/(3*w));
    const mapped=new Float32Array(2*n),indices=new Uint32Array(n);
    for(let j=0;j<n;j+=3){
      const x=(j/3)%w,y=Math.floor(j/(3*w));
      for(let k=0;k<3;k++){
        indices[j+k]=j+k;
        mapped[2*(j+k)]=(x+(k===1 ? .86 : .14))/w;
        mapped[2*(j+k)+1]=(y+(k===2 ? .86 : .14))/h;
      }
    }
    return {...p,cabinVertex:vertices,cabinGrid:{w,h},cabinSourceUV:base?p.uv:null,uv:mapped,
      vertexCount:n,cabinChart:{source:p.indices,indices,box:[0,0,1,1],axes:[true,true]}};
  }
  let sheet=p;
  if(aux)sheet={...p,uv:aux.uv,wrapS:aux.wrapS,wrapT:aux.wrapT,cabinAux:aux};
  // For varying colours the same UV in two different periods can carry
  // independent values, so never collapse these periods on top of each other.
  if(!vertices||vertices.uniform)sheet=compact(sheet,aux?{has:()=>true}:images);
  if(sheet.cabinChart)sheet.cabinSourceUV=uv;
  return vertices?{...sheet,cabinVertex:vertices}:sheet;
}

function render(p,sheet,uv){
  const chart=sheet.cabinChart;
  if(!chart){
    p.badgeUV=uv;p.paintable=false;p.sourceAtlas=true;
    return p;
  }
  const {source,indices}=chart;
  function expand(input){
    const data=new Float32Array(source.length*3);
    for(let i=0;i<source.length;i++){
      const j=3*source[i];
      data[3*i]=input[j];data[3*i+1]=input[j+1];data[3*i+2]=input[j+2];
    }
    return data;
  }
  return {...p,positions:expand(p.positions),normals:expand(p.normals),indices,uv:sheet.uv,
    vertexCount:source.length,badgeUV:uv,paintable:false,sourceAtlas:true};
}
// A valid, nearly black textured finish is not a missing map. Report
// actual RGB after tinting, once per shared tile. Flat swatches (including
// decode failures), intentional zero tints and cutout margins do not count.
function warnDark(sheets,tiles,color,warnings){
  const checked=new Set(),dark=[];
  for(const p of sheets){
    const tile=tiles[p.id];
    if(!p.cabinFinish||!tile?.box||p.art||p.color==='#000000'||checked.has(tile))continue;
    checked.add(tile);
    const {x,y,width,height}=tile;
    let peak=0;
    for(let j=y;j<y+height&&peak<=3;j++){
      for(let i=4*(j*2048+x),end=i+4*width;i<end&&peak<=3;i+=4){
        peak=Math.max(peak,color[i],color[i+1],color[i+2]);
      }
    }
    if(peak>0&&peak<=3)dark.push(p.id);
  }
  if(dark.length)warnings.push('有 '+dark.length+' 张内饰贴图与材质底色相乘后接近纯黑，可在「座舱」对比贴图原色。请检查分件 '+dark.slice(0,5).join('、')+(dark.length>5?' 等。':'。'));
}
module.exports={compact,prepare,render,warnDark};
