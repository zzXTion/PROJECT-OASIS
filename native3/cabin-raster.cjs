'use strict';
// Pixel centres and UVs are measured in the GLB's original top-down frame.
// Carry the original vertex indices alongside compacted/repeated render UVs.
const {linear}=require('./source-colours.cjs');
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const encode=v=>Math.round(clamp(v,0,1)<=.0031308?clamp(v,0,1)*3294.6:255*(1.055*clamp(v,0,1)**(1/2.4)-.055));
function coord(x,n,mode){
  if(mode===33071)return clamp(x,0,n-1);
  const q=((x%n)+n)%n;
  return mode===33648&&(Math.floor(x/n)&1)?n-1-q:q;
}
function bilinear(image,uv,s,t,ids,weights,rgb,out){
  let u=0,v=0;
  for(let j=0;j<3;j++){
    u+=uv[ids[j]*2]*weights[j];v+=uv[ids[j]*2+1]*weights[j];
  }
  const {width:w,height:h,rgba}=image;
  u=u*w-.5;v=v*h-.5;
  const x=Math.floor(u),y=Math.floor(v);
  out.fill(0);
  for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){
    const k=4*(coord(y+dy,h,t)*w+coord(x+dx,w,s));
    const a=(dy?v-y:1-v+y)*(dx?u-x:1-u+x);
    for(let c=0;c<4;c++)out[c]+=a*(rgb&&c<3?linear[rgba[k+c]]:rgba[k+c]);
  }
}
function fillEdges(dst,tile,coverage,alpha){
  // Four-neighbour dilation fills a narrow skirt outside a private UV
  // island. Never blend unrelated islands across a gap.
  const {x,y,width:w,height:h}=tile;
  for(let r=1;r<=2;r++)for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const q=i+j*w;
    if(coverage[q])continue;
    const ok=k=>coverage[k]>0&&coverage[k]<=r;
    const k=i&&ok(q-1)?q-1:i<w-1&&ok(q+1)?q+1:j&&ok(q-w)?q-w:j<h-1&&ok(q+w)?q+w:-1;
    if(k<0)continue;
    const to=4*((y+j)*2048+x+i),from=4*((y+Math.floor(k/w))*2048+x+k%w);
    for(let c=0;c<3;c++)dst[to+c]=dst[from+c];
    if(alpha)alpha[q]=alpha[k];
    coverage[q]=r+1;
  }
}
function extend(dst,tile){
  const {x,y,width:w,height:h}=tile;
  for(let j=-8;j<h+8;j++){
    for(let i=-8;i<w+8;i++){
      if(i>=0&&j>=0&&i<w&&j<h)continue;
      const to=4*((y+j)*2048+x+i),from=4*((y+clamp(j,0,h-1))*2048+x+clamp(i,0,w-1));
      for(let c=0;c<4;c++)dst[to+c]=dst[from+c];
    }
  }
}
// The operation can project another TEXCOORD set or interpolate COLOR_0.
// A cell chart uses the whole cell, including a skirt at the face edges.
function raster(p,tile,stats,prepare,write){
  const {width:w,height:h,box}=tile,coverage=new Uint8Array(w*h);
  const {uv,cabinGrid:grid,cabinChart:chart}=p,indices=chart?.indices??p.indices;
  const x=new Float64Array(3),y=new Float64Array(3),weights=new Float64Array(3);
  const ids=new Uint32Array(3),mapped=new Uint32Array(3);
  let hits=0;
  for(let k=0;k<indices.length;k+=3){
    for(let c=0;c<3;c++){
      const v=mapped[c]=indices[k+c];
      ids[c]=chart?.source[v]??v;
      x[c]=clamp(w*(uv[2*v]-box[0])/(box[2]-box[0]),.5,w-.5);
      y[c]=clamp(h*(uv[2*v+1]-box[1])/(box[3]-box[1]),.5,h-.5);
    }
    const det=(x[1]-x[0])*(y[2]-y[0])-(x[2]-x[0])*(y[1]-y[0]);
    if(!Number.isFinite(det)||Math.abs(det)<1e-12)continue;
    const l=grid?Math.ceil((k/3%grid.w)*w/grid.w-.5):Math.ceil(Math.min(...x)-.50001);
    const t=grid?Math.ceil(Math.floor(k/(3*grid.w))*h/grid.h-.5):Math.ceil(Math.min(...y)-.50001);
    const r=grid?Math.ceil((k/3%grid.w+1)*w/grid.w-.5)-1:Math.floor(Math.max(...x)-.49999);
    const b=grid?Math.ceil((Math.floor(k/(3*grid.w))+1)*h/grid.h-.5)-1:Math.floor(Math.max(...y)-.49999);
    stats.rasterCost+=(r-l+1)*(b-t+1);
    if(stats.rasterCost>64*1024*1024)return {error:'raster-budget',coverage,hits};
    if(prepare&&!prepare(ids,mapped))continue;
    for(let j=t;j<=b;j++)for(let i=l;i<=r;i++){
      const dx=i+.5-x[0],dy=j+.5-y[0];
      let u=(dx*(y[2]-y[0])-dy*(x[2]-x[0]))/det;
      let v=(dy*(x[1]-x[0])-dx*(y[1]-y[0]))/det;
      if(grid){
        u=clamp(u,0,1);v=clamp(v,0,1);
        if(u+v>1){const sum=u+v;u/=sum;v/=sum}
      }else if(u<-.00001||v<-.00001||u+v>1.00001)continue;
      const q=j*w+i;
      if(coverage[q])continue;
      coverage[q]=1;hits++;
      weights[0]=1-u-v;weights[1]=u;weights[2]=v;
      write(ids,weights,4*((tile.y+j)*2048+tile.x+i),q);
    }
  }
  return {coverage,hits,error:hits?null:'degenerate-chart'};
}
function vertexColor(color,item,stats){
  const {job:{p,grid,image,s,t,factor},alpha,tile}=item;
  const out=new Float64Array(4),c=p.cabinVertexColor;
  const {coverage,error}=raster(p,tile,stats,null,(ids,weights,k,q)=>{
    if(grid&&image)bilinear(image,p.cabinSourceUV,s,t,ids,weights,true,out);
    for(let i=0;i<4;i++){
      const v=weights[0]*c[4*ids[0]+i]+weights[1]*c[4*ids[1]+i]+weights[2]*c[4*ids[2]+i];
      if(i<3){
        const base=grid&&image?out[i]*factor[i]:linear[color[k+i]];
        color[k+i]=encode(base*v);
      }else if(alpha)alpha[q]=Math.round((grid&&image&&!p.cabinGraphic?out[3]:alpha[q])*v);
    }
  });
  if(!grid)fillEdges(color,tile,coverage,alpha);
  return error;
}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit=a=>{const n=Math.sqrt(dot(a,a));return n>1e-12?a.map(v=>v/n):null};
function basis(d,e,uv,[a,b,c]){
  const du=uv[2*b]-uv[2*a],dv=uv[2*b+1]-uv[2*a+1];
  const su=uv[2*c]-uv[2*a],sv=uv[2*c+1]-uv[2*a+1];
  const sign=Math.sign(du*sv-dv*su);
  if(!sign)return;
  const x=unit(d.map((v,j)=>sign*(v*sv-e[j]*dv)));
  if(!x)return;
  const z=d.map((v,j)=>sign*(e[j]*du-v*su));
  const y=unit(z.map((v,j)=>v-dot(z,x)*x[j]));
  if(y)return [x,y];
}
function projectNormal(normal,item,image,plan,stats){
  const {job:{p},tile}=item,positions=p.positions,src=p.textures.normal.uv;
  const out=new Float64Array(4);
  let xx,xy,yx,yy;
  function setup(ids,mapped){
    const edge=i=>[0,1,2].map(c=>positions[3*ids[i]+c]-positions[3*ids[0]+c]);
    const d=edge(1),e=edge(2);
    const a=basis(d,e,src,ids),b=basis(d,e,p.uv,mapped);
    if(!a||!b)return false;
    xx=dot(b[0],a[0]);xy=dot(b[0],a[1]);yx=dot(b[1],a[0]);yy=dot(b[1],a[1]);
    return true;
  }
  const {coverage,error}=raster(p,tile,stats,setup,(ids,weights,k)=>{
    bilinear(image,src,plan.s,plan.t,ids,weights,false,out);
    const r=(2*out[0]-255)*plan.scale,g=(2*out[1]-255)*plan.scale,z=2*out[2]-255;
    if(z<=0)return;
    const x=xx*r+xy*g,y=yx*r+yy*g,f=127/Math.sqrt(x*x+y*y+z*z);
    normal[k]=128+Math.round(f*x);normal[k+1]=128+Math.round(f*y);normal[k+2]=128+Math.round(f*z);
  });
  if(error){
    for(let y=tile.y;y<tile.y+tile.height;y++){
      const at=y*2048+tile.x;
      new Uint32Array(normal.buffer).fill(0xffff8080,at,at+tile.width);
    }
    return error;
  }
  fillEdges(normal,tile,coverage);
  extend(normal,tile);
}
module.exports={vertexColor,projectNormal,extend,encode};
