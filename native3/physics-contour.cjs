'use strict';
// For a rectangular Y/Z patch solve a pair of X supporting planes. Every
// microcell encloses all its clipped triangle fragments. A linear constraint
// over this box reaches its maximum at an endpoint, including at the seam.
const axes=[0,1,2];
function contour({box,rows}){
  const [lo,hi]=box,width=hi[0]-lo[0];
  if(width<.025||rows.length<2)return box;
  let best=.0005,result=box;
  const half=width/2;
  for(const k of [1,2]){
    const depth=hi[k]-lo[k];
    if(depth<.025)continue;
    const sides=[];
    for(const sign of [-1,1]){
      const outer=sign>0?1:0;
      let saved=0,ends=[0,0];
      for(const near of [0,1])for(const overshoot of [0,.001,.004,.01]){
        if(overshoot>half*.2)continue;
        let shrink=Math.min(.86*half,1.5*depth-overshoot);
        for(const c of rows){
          const t=Math.min(1,Math.max(0,near?(hi[k]-c.box[0][k])/depth:(c.box[1][k]-lo[k])/depth));
          if(t<=1e-10)continue;
          const space=sign*(box[outer][0]-c.box[outer][0]);
          shrink=Math.min(shrink,(space+(1-t)*overshoot)/t);
          if(shrink-overshoot<=saved)break;
        }
        if(shrink-overshoot>saved){
          saved=shrink-overshoot;
          ends=near?[shrink,-overshoot]:[-overshoot,shrink];
        }
      }
      sides.push(ends.map(x=>box[outer][0]-sign*x));
    }
    const gain=width-(sides[1][0]+sides[1][1]-sides[0][0]-sides[0][1])/2;
    if(gain>best){
      best=gain;
      const lower=lo.slice(),upper=hi.slice();
      lower[0]=Math.min(...sides[0]);upper[0]=Math.max(...sides[1]);
      result=[lower,upper];result.profile={k,sides};
    }
  }
  return result;
}
// Radius correction rounds each end outwards on the same 16-bit lattice
// as the binary hull. A linear interpolation along one axis keeps both
// triangles in a side coplanar after quantization.
function taper(shape,profile){
  const {k,sides}=profile,{pos,ext}=shape;
  const scale=Math.fround(ext[0]/32767);
  const ends=sides.map((pair,i)=>pair.map(x=>Math.max(-32767,Math.min(32767,
    (i?Math.ceil:Math.floor)((x-pos[0])/scale)))));
  shape.taper={k,ends};
  const j=3-k;
  // Two-point Gauss integration is exact for these cubic mass moments.
  let volume=0;
  const mean=[0,0,0],square=[0,0,0];
  for(const t of [-Math.sqrt(1/3),Math.sqrt(1/3)]){
    const [l,h]=section(shape,t),weight=(h-l)*ext[k]*2*ext[j];
    volume+=weight;
    mean[0]+=weight*(l+h)*.5;mean[k]+=weight*ext[k]*t;
    square[0]+=weight*(l*l+l*h+h*h)/3;
    square[k]+=weight*(ext[k]*t)**2;square[j]+=weight*ext[j]**2/3;
  }
  shape.volume=volume;
  shape.centroid=mean.map(x=>x/volume);
  shape.com=shape.centroid.map((x,i)=>x+pos[i]);
  const variances=square.map((x,i)=>x/volume-shape.centroid[i]**2);
  shape.inertia=axes.map(i=>variances[(i+1)%3]+variances[(i+2)%3]);
}
function section(shape,t){
  const scale=Math.fround(shape.ext[0]/32767);
  return shape.taper.ends.map(([a,b])=>scale*((1-t)*a+(1+t)*b)*.5);
}
module.exports={contour,taper,section};
