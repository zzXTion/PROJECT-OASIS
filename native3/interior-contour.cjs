'use strict';
// The vehicle surface pass has no per-fragment alpha test. Turn visible
// runs of the GLB mask into ribbons, then intersect the ribbons with the
// original triangles. The winding, normal, chart and per-face selector all
// come from the same source triangle. Never keep a whole leaf triangle
// based on one point of an intricate cutout.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const wrap=(x,n,mode)=>{
  if(mode===33071)return clamp(x,0,n-1);
  const q=((x%n)+n)%n;
  return mode===33648&&(Math.floor(x/n)&1)?n-1-q:q;
};
const LIMIT=1024*1024;
// Retain the native threshold even if the colour sheet was downscaled.
// Nonuniform vertex alpha and private grid charts are already composited
// in the baked coverage plane and must be tested there.
function plane(sheet,tile,mask,images,available){
  const src=images.get(sheet.imageIndex),box=tile.box;
  if(!src||!box||sheet.cabinGrid||sheet.cabinVertex&&!sheet.cabinVertex.uniform){
    if(mask.width*mask.height>available)return;
    return {w:mask.width,h:mask.height,alpha:mask.alpha,cut:mask.threshold*255,source:false};
  }
  const {width,height,rgba}=src;
  const w=Math.max(1,Math.round(width*(box[2]-box[0]))),h=Math.max(1,Math.round(height*(box[3]-box[1])));
  if(!Number.isFinite(w*h)||w>8192||h>8192||w*h>Math.min(LIMIT,available)){
    if(mask.width*mask.height>Math.min(LIMIT,available))return;
    return {w:mask.width,h:mask.height,alpha:mask.alpha,cut:mask.threshold*255,source:false};
  }
  const alpha=new Uint8Array(w*h),factor=sheet.cabinVertex?.uniform?.[3]??1;
  const axis=(n,side,k,mode)=>Int32Array.from({length:n},(_,i)=>
    wrap(Math.floor(side*(box[k]+(box[k+2]-box[k])*(i+.5)/n)),side,mode));
  const xs=axis(w,width,0,sheet.wrapS??sheet.textures?.base?.wrapS);
  const ys=axis(h,height,1,sheet.wrapT??sheet.textures?.base?.wrapT);
  for(let y=0,k=0;y<h;y++)for(let x=0;x<w;x++)
    alpha[k++]=Math.round(factor*rgba[4*(ys[y]*width+xs[x])+3]);
  return {w,h,alpha,cut:mask.threshold*255,source:true,box,uv:sheet.uv};
}
function ribbons({w,h,alpha,cut},limit,adaptive=false,transpose=false){
  // A letter can have holes. Extend a strip only when its overlap with
  // the previous row is one-to-one; otherwise restart at the junction.
  if(transpose)[w,h]=[h,w];
  const rects=[],done={},a=transpose?(x,y)=>alpha[x*h+y]:(x,y)=>alpha[y*w+x];
  function add(x0,x1,x2,x3,y0,y1){
    if(rects.length>=limit)throw done;
    rects.push({lo:Math.min(x0,x2),hi:Math.max(x1,x3),x0,x1,x2,x3,y0,y1});
  }
  function close(line){
    const {start,L,R}=line,n=L.length;
    if(n===1){add(L[0],R[0],L[0],R[0],start,start+1);return}
    // Fit both edges at once. A straight segment is valid as long as the
    // slope intervals permitted by all intermediate rows still intersect.
    // This takes linear time even for very long, irregular strokes.
    const left=[L[0],...L],right=[R[0],...R];
    left.push(L[n-1]);right.push(R[n-1]);
    const at=i=>i===0?0:i===n+1?n:i-.5;
    let i=0,l=left[0],r=right[0];
    while(i<=n){
      let a=-Infinity,b=Infinity,c=-Infinity,d=Infinity,j=i;
      for(let e=i+1;e<=n+1;e++){
        const dy=at(e)-at(i),L=left[e],R=right[e];
        const margin=adaptive?clamp((R-L)*.2,.45,4):.46;
        let lMin=Math.max(0,L-margin),lMax=L+margin,rMin=R-margin,rMax=Math.min(w,R+margin);
        // A line may move within a subpixel interval only if every texel
        // centre remains on the same side of the authored threshold.
        if(!adaptive){
          const x=Math.ceil(L-.5),y=Math.floor(R-.5)+1;
          lMin=Math.max(lMin,x-.499);lMax=Math.min(lMax,x+.499);
          rMin=Math.max(rMin,y-.499);rMax=Math.min(rMax,y+.499);
        }
        const A=Math.max(a,(lMin-l)/dy),B=Math.min(b,(lMax-l)/dy);
        const C=Math.max(c,(rMin-r)/dy),D=Math.min(d,(rMax-r)/dy);
        if(A>B||C>D)break;
        a=A;b=B;c=C;d=D;j=e;
      }
      if(j<=i)throw done;
      const dy=at(j)-at(i),nextL=clamp(left[j],l+a*dy,l+b*dy),nextR=clamp(right[j],r+c*dy,r+d*dy);
      if(nextL>nextR)throw done;
      add(l,r,nextL,nextR,start+at(i),start+at(j));
      l=nextL;r=nextR;i=j;
    }
  }
  try{
    let previous=[];
    for(let y=0;y<h;y++){
      const next=[];
      for(let x=0;x<w;){
        if(a(x,y)<cut){x++;continue}
        const x0=x++;
        while(x<w&&a(x,y)>=cut)x++;
        // Linearly interpolate the alpha test between adjacent texel centres.
        const lo=x0?x0-.5+(cut-a(x0-1,y))/(a(x0,y)-a(x0-1,y)):0;
        const hi=x===w?w:x-.5+(cut-a(x-1,y))/(a(x,y)-a(x-1,y));
        next.push({lo,hi,links:0});
      }
      let q=0;
      for(const p of next){
        while(q<previous.length&&previous[q].hi<=p.lo)q++;
        for(let i=q;i<previous.length&&previous[i].lo<p.hi;i++){
          p.links++;p.prev=previous[i];p.prev.used=(p.prev.used||0)+1;
        }
      }
      for(const p of next){
        if(p.links===1&&p.prev.used===1){p.line=p.prev.line;p.prev.pass=true}
        else p.line={start:y,L:[],R:[]};
        p.line.L.push(p.lo);p.line.R.push(p.hi);
        p.prev=null;
      }
      for(const p of previous)if(!p.pass)close(p.line);
      previous=next;
    }
    for(const p of previous)close(p.line);
  }catch(e){if(e===done)return;throw e}
  return rects;
}
function intersect(poly,distance){
  const out=[];
  let a=poly[poly.length-1],sa=distance(a);
  for(const b of poly){
    const sb=distance(b);
    if((sa>=0)!==(sb>=0)){
      const t=sa/(sa-sb);
      if(t>0&&t<1)out.push(a.map((v,i)=>v+t*(b[i]-v)));
    }
    if(sb>=0)out.push(b);
    a=b;sa=sb;
  }
  return out;
}
function cut(p,mask,source,limit,available,adaptive=false){
  const {indices:ix,positions:v,normals:n,cabinFaceSelectors:tags}=p;
  const {uv,width,height,left,top}=mask;
  const transpose=adaptive&&source.w>source.h;
  const w=transpose?source.h:source.w,h=transpose?source.w:source.h;
  if(!ix?.length||uv.length*3!==v.length*2||n.length!==v.length||tags&&tags.length*3!==ix.length)return;
  const rects=ribbons(source,Math.min(32000,limit*2),adaptive,transpose);
  if(!rects?.length)return;
  const points=[],normals=[],tex=[],indices=[],owners=[],seen=new Map();
  const box=source.box,raw=box&&source.uv?.length===uv.length&&box[2]>box[0]&&box[3]>box[1]?source.uv:null;
  function vertex(i){
    // The output chart clamps samples half a texel away from the edge.
    // Keep this filtering guard out of source-space silhouette decisions.
    const x=raw?clamp((raw[2*i]-box[0])/(box[2]-box[0]),0,1):(uv[2*i]*2048-left)/width;
    const y=raw?clamp((raw[2*i+1]-box[1])/(box[3]-box[1]),0,1):(uv[2*i+1]*2048-top)/height;
    return [(transpose?y:x)*w,(transpose?x:y)*h,
      v[3*i],v[3*i+1],v[3*i+2],n[3*i],n[3*i+1],n[3*i+2]];
  }
  function index(a){
    const key=a.map(x=>Math.round(x*1e7)).join(',');
    let i=seen.get(key);
    if(i===undefined){
      i=points.length/3;seen.set(key,i);points.push(a[2],a[3],a[4]);
      const len=Math.hypot(a[5],a[6],a[7]);
      if(len<1e-9)normals.push(0,0,1);
      else normals.push(a[5]/len,a[6]/len,a[7]/len);
      const s=transpose?a[1]/h:a[0]/w,t=transpose?a[0]/w:a[1]/h;
      tex.push((left+clamp(width*s,.5,width-.5))/2048,
        (top+clamp(height*t,.5,height-.5))/2048);
    }
    return i;
  }
  const band=Math.max(8,Math.ceil(h/32)),bins=Array.from({length:Math.ceil(h/band)},()=>[]);
  for(const r of rects)for(let j=Math.floor(r.y0/band);j<Math.ceil(r.y1/band);j++)bins[j].push(r);
  for(let t=0;t<ix.length;t+=3){
    const tri=[vertex(ix[t]),vertex(ix[t+1]),vertex(ix[t+2])];
    const [a,b,c]=tri,x0=Math.min(a[0],b[0],c[0]),x1=Math.max(a[0],b[0],c[0]),
      y0=Math.min(a[1],b[1],c[1]),y1=Math.max(a[1],b[1],c[1]);
    if(!Number.isFinite(x0+x1+y0+y1)||x0<0||x1>w||y0<0||y1>h)return;
    // Degenerate UVs can still be a valid surface using a constant sample.
    // Do not double count an entire edge if it lies on two ribbon boundaries.
    if(Math.abs((b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]))<1e-9){
      if(x1-x0>.01||y1-y0>.01)return;
      const X=clamp(Math.floor(x0),0,w-1),Y=clamp(Math.floor(y0),0,h-1);
      if(source.alpha[transpose?X*h+Y:Y*w+X]>=source.cut){
        indices.push(...tri.map(index));if(tags)owners.push(tags[t/3]);
      }
      continue;
    }
    const first=Math.floor(y0/band);
    for(let j=first;j<Math.ceil(y1/band);j++)for(const r of bins[j]){
      if(--available.tests<0)return;
      if(j!==first&&r.y0<j*band||r.y1<=y0||r.y0>=y1||r.lo>=x1||r.hi<=x0)continue;
      const step=r.y1-r.y0;
      let f=intersect(tri,z=>z[1]-r.y0);if(f.length<3)continue;
      f=intersect(f,z=>r.y1-z[1]);if(f.length<3)continue;
      f=intersect(f,z=>z[0]-r.x0-(r.x2-r.x0)*(z[1]-r.y0)/step);if(f.length<3)continue;
      f=intersect(f,z=>r.x1+(r.x3-r.x1)*(z[1]-r.y0)/step-z[0]);if(f.length<3)continue;
      for(let q=2;q<f.length;q++){
        const A=f[0],B=f[q-1],C=f[q];
        if(Math.abs((B[0]-A[0])*(C[1]-A[1])-(B[1]-A[1])*(C[0]-A[0]))<1e-6)continue;
        const i0=index(A),i1=index(B),i2=index(C);
        if(i0===i1||i1===i2||i0===i2)continue;
        indices.push(i0,i1,i2);if(tags)owners.push(tags[t/3]);
        if(indices.length>3*limit)return;
      }
    }
  }
  if(!indices.length||indices.length>3*limit)return;
  return {positions:Float32Array.from(points),normals:Float32Array.from(normals),
    badgeUV:Float32Array.from(tex),indices:Uint32Array.from(indices),vertexCount:points.length/3,
    ...(tags?{cabinFaceSelectors:Uint8Array.from(owners)}:{})};
}
module.exports={plane,ribbons,cut};
