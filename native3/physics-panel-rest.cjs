'use strict';
// Rest-space data for native 2-D sheets, in tensor-product vertex order.
const assert=require('node:assert/strict');
const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
const add=(a,b,t=1)=>a.map((x,k)=>x+t*b[k]);
const sub=(a,b)=>add(a,b,-1);
const avg=(a,b)=>a.map((x,k)=>(x+b[k])*.5);
const cross=(a,b)=>a.map((_,k)=>a[(k+1)%3]*b[(k+2)%3]-a[(k+2)%3]*b[(k+1)%3]);
const norm=v=>Math.hypot(...v);
const unit=v=>{const n=norm(v);assert(n>0);return v.map(x=>x/n)};
function quad([a,b,c,d]){
  const u0=sub(b,a),u1=sub(d,c),du=avg(u0,u1),dv=avg(sub(c,a),sub(d,b));
  const n=cross(du,dv),normal=unit(n),twist=sub(u1,u0);
  return {du,dv,normal,twist,area:norm(n),warp:-.5*dot(normal,twist)};
}
function derivatives({du,dv,twist},[u,v]){
  return [add(dv,twist,u-.5),add(du,twist,v-.5)];
}
// Project the two strips onto the plane normal to the common edge. The
// second value is signed tan(dihedral/2) / sqrt(2), not a bend angle.
function bend([a,b,c,d,e,f]){
  const edge=unit(sub(d,c)),mid=avg(c,d);
  const strip=v=>add(v,edge,-dot(v,edge));
  const u=strip(sub(mid,avg(a,b))),v=strip(sub(avg(e,f),mid));
  const p=norm(u),q=norm(v),scale=p*q+dot(u,v);
  assert(scale>0,'folded panel rest edge');
  return [2/(p+q),dot(cross(u,v),edge)/(Math.SQRT2*scale)];
}
// Native +304 expresses the half-depth in the orthonormal frame obtained
// by reflecting about (normal - Z). The tangential terms are nonzero on
// sloped panels even if the depth segment stays parallel to a world axis.
function depth(normal,lo,hi){
  const [x,y,z]=normal,v=sub(hi,lo).map(a=>a*.5);
  const t=x*x+y*y;
  if(!t)return [-v[0],z*v[1],z*v[2]];
  const b=(1+z)/t,u=[b*x*x-1,b*x*y,-x];
  return [dot(v,u),dot(v,cross(u,normal)),dot(v,normal)];
}
module.exports={quad,derivatives,bend,depth};
