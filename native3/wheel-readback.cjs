'use strict';
const V=require('./workshop.cjs');
const corners=['lf','rf','lr','rr'];
const counts=()=>({outward:0,inward:0});
const empty=()=>({tread:counts(),sidewall:counts(),rim:counts()});

// A geometric diagnostic, not a rejection rule for imported art. Only sample
// triangles rigidly owned by one wheel, close to its outside surface. An
// unrecognised or separately streamed wheel has no observations in that LOD.
function readWheelFaces(buffer,bones,wheels,turns){
  const {gpu,levels}=V.native.fragment.layout(buffer);
  const byBone=[];
  for(const key of corners){
    const i=bones?.findIndex(b=>b.name==='wheel_'+key)??-1,w=wheels?.[key];
    const center=w?.center??bones?.[i]?.position;
    if(i<0||!Number.isFinite(w?.radius)||w.radius<=0||!center||center.length!==3||
       !center.every(Number.isFinite))continue;
    // The preview decoder applies the proper rotation (x,y,z) -> (x,z,-y)
    // after the GLB front axis was already normalised by vehicle().
    const [x,y,z]=center;
    byBone[i]={key,x,y:z,z:-y,side:Math.sign(x)||(key[0]==='l'?-1:1),
      radius:w.radius,offset:w.width>0?Math.min(.03,w.width/4):.03};
  }
  return levels.map(draws=>{
    const result=Object.fromEntries(corners.map(key=>[key,empty()]));
    for(const draw of draws){
      const {vb}=draw,joint=vb.fields[8];
      if(!joint||![1,2].includes(joint.width))continue;
      const read=joint.width===1?i=>gpu.getUint8(joint.offset+i):i=>gpu.getUint16(joint.offset+2*i,true);
      let first=0;
      while(first<vb.n&&!byBone[read(first)])first++;
      if(first===vb.n)continue;
      const indices=V.native.fragment.indices(gpu,draw);
      const {positions:p}=V.native._preview.geometry(gpu,vb,turns);
      for(let j=0;j<indices.length;j+=3){
        const index=read(indices[j]),wheel=byBone[index];
        if(!wheel||read(indices[j+1])!==index||read(indices[j+2])!==index)continue;
        const a=3*indices[j],b=3*indices[j+1],c=3*indices[j+2];
        // Use the actual winding. Inward-facing demo rings had matching
        // inward vertex normals and therefore passed a normal-only check.
        const ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2];
        const vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2];
        const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
        const norm=Math.hypot(nx,ny,nz);
        if(norm<1e-12)continue;
        const x=((p[a]+p[b]+p[c])/3-wheel.x)*wheel.side;
        const y=(p[a+1]+p[b+1]+p[c+1])/3-wheel.y;
        const z=(p[a+2]+p[b+2]+p[c+2])/3-wheel.z;
        const r=Math.hypot(y,z),ratio=r/wheel.radius,stats=result[wheel.key];
        if(ratio>.975){
          const radial=(y*ny+z*nz)/(r*norm);
          if(Math.abs(radial)>.8)stats.tread[radial>0?'outward':'inward']++;
        }
        const axial=nx*wheel.side/norm;
        if(x>wheel.offset&&Math.abs(axial)>.8&&ratio>.7){
          const band=ratio>.8?stats.sidewall:stats.rim;
          band[axial>0?'outward':'inward']++;
        }
      }
    }
    return result;
  });
}
module.exports={readWheelFaces};
