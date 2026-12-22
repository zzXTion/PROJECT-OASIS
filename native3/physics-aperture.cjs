'use strict';
// Penalise only volume in front of actual side glass. A projection of the
// pane's bounding box would remove the pillars of triangular windows and
// would treat the door lining behind a pane as an obstruction.
function windowCost(pane){
  const [lo,hi]=pane.bounds,sign=pane.name.startsWith('window_l')?-1:1;
  const ny=96,nz=36,dy=(hi[1]-lo[1])/ny,dz=(hi[2]-lo[2])/nz;
  const y0=lo[1]+dy/2,z0=lo[2]+dz/2;
  if(dy<=0||dz<=0)return ()=>0;
  const depths=new Float64Array(ny*nz).fill(-Infinity);
  const exterior=pane.meshes.filter(p=>p.paneSide===0);
  for(const {positions:v,indices:t} of exterior.length?exterior:pane.meshes){
    for(let i=0;i<t.length;i+=3){
      const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
      const y=v[a+1],z=v[a+2],by=v[b+1]-y,bz=v[b+2]-z,cy=v[c+1]-y,cz=v[c+2]-z;
      const det=by*cz-bz*cy;
      if(Math.abs(det)<1e-12)continue;
      const ymin=Math.ceil((Math.min(y,v[b+1],v[c+1])-y0)/dy),ymax=Math.floor((Math.max(y,v[b+1],v[c+1])-y0)/dy);
      const zmin=Math.ceil((Math.min(z,v[b+2],v[c+2])-z0)/dz),zmax=Math.floor((Math.max(z,v[b+2],v[c+2])-z0)/dz);
      for(let j=ymin;j<=ymax;j++)for(let k=zmin;k<=zmax;k++){
        const u=y0+j*dy-y,w=z0+k*dz-z,p=(u*cz-w*cy)/det,q=(by*w-bz*u)/det;
        if(p<0||q<0||p+q>1)continue;
        const x=v[a]+p*(v[b]-v[a])+q*(v[c]-v[a]);
        depths[j*nz+k]=Math.max(depths[j*nz+k],sign*x);
      }
    }
  }
  // Score on the same cubic-metre scale as splitShell. Charge a door's
  // half-width (at least 8 cm) even for a thin cover at the surface, so
  // exposing more glass wins over merely thinning a solid block. This affects
  // the partition only: never discard or move any piece of the solid door.
  const bias=Math.max(.08,(pane.ownerParent.bounds[1][0]-pane.ownerParent.bounds[0][0])/2);
  return ([a,b])=>{
    const j0=Math.max(0,Math.ceil((a[1]-y0)/dy)),j1=Math.min(ny-1,Math.floor((b[1]-y0)/dy));
    const k0=Math.max(0,Math.ceil((a[2]-z0)/dz)),k1=Math.min(nz-1,Math.floor((b[2]-z0)/dz));
    const x=sign>0?b[0]:-a[0];
    let total=0;
    for(let j=j0;j<=j1;j++)for(let k=k0;k<=k1;k++){
      const depth=depths[j*nz+k];
      if(depth!==-Infinity&&x>=depth-.002)total+=bias+x-depth;
    }
    return total*dy*dz*24;
  };
}
module.exports={windowCost};
