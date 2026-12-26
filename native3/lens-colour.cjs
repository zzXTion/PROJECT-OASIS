'use strict';
const {model}=require('./workshop.cjs');
const linear=Float64Array.from({length:256},(_,i)=>{
  const x=i/255;
  return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
});

function pixel(x,wrap,n){
  if(wrap===33648)x=1-Math.abs(((x%2)+2)%2-1);
  else if(wrap!==33071)x-=Math.floor(x);
  return Math.max(0,Math.min(n-1,Math.floor(x*n)));
}

// The transparent pass accepts one RGBA value per cover. Sample the
// transformed base-colour UVs on this mesh only, even on a shared sheet.
function lensColour(part,image){
  const {positions:v,indices:t}=part,map=part.textures?.base;
  if(!image||!map?.uv||map.uv.length!==v.length/3*2)return;
  const {uv,wrapS,wrapT}=map,{width,height,rgba}=image;
  const rgb=[0,0,0];
  let area=0,visible=0;
  function sample(s,t,weight){
    const i=4*(pixel(s,wrapS,width)+width*pixel(t,wrapT,height));
    const a=weight*(rgba[i+3]/255);
    area+=weight;visible+=a;
    for(let k=0;k<3;k++)rgb[k]+=a*linear[rgba[i+k]];
  }
  for(let i=0;i<t.length;i+=3){
    const a=t[i],b=t[i+1],c=t[i+2];
    const x=v[3*b]-v[3*a],y=v[3*b+1]-v[3*a+1],z=v[3*b+2]-v[3*a+2];
    const dx=v[3*c]-v[3*a],dy=v[3*c+1]-v[3*a+1],dz=v[3*c+2]-v[3*a+2];
    const weight=Math.hypot(y*dz-z*dy,z*dx-x*dz,x*dy-y*dx);
    if(!weight)continue;
    // Centroids of four equal subtriangles avoid sampling a UV seam.
    const s=(uv[2*a]+uv[2*b]+uv[2*c])/3,r=(uv[2*a+1]+uv[2*b+1]+uv[2*c+1])/3;
    sample(s,r,weight);
    for(let j=i;j<i+3;j++)sample((s+uv[2*t[j]])/2,(r+uv[2*t[j]+1])/2,weight);
  }
  // Transparent pixels affect coverage but never darken the colour.
  // Without a visible sample retain the original material.
  if(!(visible>0))return;
  const factor=model._materials.linearColor(part.color);
  const color=model._materials.colorHex(rgb.map((v,k)=>v/visible*factor[k]));
  const alpha=part.alpha*(visible/area);
  if(model.lensTint.valid({color,opacity:alpha}))return {color,alpha};
}
module.exports={lensColour};
