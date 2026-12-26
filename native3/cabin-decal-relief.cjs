'use strict';
// A transparent pixel should not erase a dashboard's grain. Transfer
// verified baked normals from a contacting layer in its own tangent frame.
// This approximates static relief, not the two layers' lighting responses.
const {coordinates}=require('./source-colours.cjs');
const {frame}=require('./cabin-underlay.cjs');
const SIZE=2048;
const unit=v=>{
  const n=Math.hypot(...v);
  return n>1e-12?v.map(c=>c/n):null;
};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function basis(row,j){
  if(row.lastBasis?.j===j)return row.lastBasis;
  if(!row.tile?.box||!row.sheet)return null;
  const uv=row.uv??=coordinates(row.sheet,row.tile);
  const ix=row.sheet.cabinChart?.indices??row.p.indices;
  const a=ix[j]*2,b=ix[j+1]*2,c=ix[j+2]*2;
  const du=uv[b]-uv[a],dv=uv[b+1]-uv[a+1],eu=uv[c]-uv[a],ev=uv[c+1]-uv[a+1];
  const sign=Math.sign(du*ev-dv*eu),F=frame(row.p,j);
  if(!sign||!F)return null;
  const t=unit([F.ux*ev-F.vx*dv,F.uy*ev-F.vy*dv,F.uz*ev-F.vz*dv].map(v=>v*sign));
  if(!t)return null;
  const across=[F.vx*du-F.ux*eu,F.vy*du-F.uy*eu,F.vz*du-F.uz*eu].map(v=>v*sign);
  const proj=dot(t,across),u=unit(across.map((v,k)=>v-proj*t[k]));
  if(!u)return null;
  return row.lastBasis={j,t,u,n:[-F.dx,-F.dy,-F.dz],x:uv[a],y:uv[a+1],du,dv,eu,ev};
}
function begin(ctx,row,j,at,opacity){
  if(!ctx.relief)return;
  const base=basis(row,j);
  if(!base)return;
  const d=ctx.relief;
  return {base,x:(d[at]-128)*opacity,y:(d[at+1]-128)*opacity,z:(d[at+2]-128)*opacity,
    mapped:ctx.normalStatus[row.p.id]==='baked'};
}
function add(ctx,state,hit,amount){
  if(!state||!amount)return state;
  const {row,j,u,w}=hit;
  const status=ctx.normalStatus[row.p.id],ref=state.base;
  if(status==='no-map'||status==='zero-scale'){
    state.z+=127*amount;
    return state;
  }
  if(status!=='baked')return null;
  const src=basis(row,j);
  if(!src||dot(src.n,ref.n)<.98)return null;
  const x=SIZE*(src.x+src.du*u+src.eu*w),y=SIZE*(src.y+src.dv*u+src.ev*w);
  const at=4*(Math.floor(x)+SIZE*Math.floor(y)),d=ctx.relief;
  const r=d[at]-128,g=d[at+1]-128,z=d[at+2]-128;
  if(!(z>0))return null;
  const v=[0,1,2].map(i=>src.t[i]*r+src.u[i]*g+src.n[i]*z);
  state.x+=dot(v,ref.t)*amount;state.y+=dot(v,ref.u)*amount;state.z+=dot(v,ref.n)*amount;
  state.mapped=true;
  return state;
}
function encode(v){
  if(!v?.mapped||!(v.z>0))return null;
  const k=127/Math.hypot(v.x,v.y,v.z);
  return 128+Math.round(v.x*k)|(128+Math.round(v.y*k))<<8|(128+Math.round(v.z*k))<<16;
}
module.exports={begin,add,encode};
