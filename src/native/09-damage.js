// Rasterize only the nearest triangle along a fixed sight line. Interior detail
// cannot improve the reported shell coverage if it is behind an intact panel.
(() => {
 'use strict';
 const N=globalThis.VW.native;
 const axes={front:[0,1,2,-1],back:[0,1,2,1],left:[2,1,0,-1],right:[2,1,0,1],top:[2,0,1,1]};
 function coverage(model,view){
   const [x,y,z,sign]=axes[view],b=model.bounds;
   const w=288,scale=(w-1)/Math.max(.001,b[x+3]-b[x]),h=Math.min(512,Math.ceil((b[y+3]-b[y])*scale)+1);
   const depth=new Float32Array(w*h).fill(-Infinity),weight=new Float32Array(w*h);
   for(const {positions:p,indices:ix,compiled:c} of model.parts){
     if(!c||c.plateBox)continue;
     const flag=v=>c.bind&&c.bind[v*4]<0x8000?1:0;
     for(let j=0;j<ix.length;j+=3){
       const a=3*ix[j],l=3*ix[j+1],r=3*ix[j+2],X=(p[a+x]-b[x])*scale,Y=(p[a+y]-b[y])*scale;
       const ux=(p[l+x]-p[a+x])*scale,uy=(p[l+y]-p[a+y])*scale,vx=(p[r+x]-p[a+x])*scale,vy=(p[r+y]-p[a+y])*scale;
       const det=ux*vy-uy*vx;
       if(Math.abs(det)<1e-8)continue;
       const left=Math.max(0,Math.ceil(X+Math.min(0,ux,vx))),right=Math.min(w-1,X+Math.max(0,ux,vx));
       const bottom=Math.max(0,Math.ceil(Y+Math.min(0,uy,vy))),top=Math.min(h-1,Y+Math.max(0,uy,vy));
       for(let row=bottom;row<=top;row++)for(let col=left;col<=right;col++){
         const u=((col-X)*vy-(row-Y)*vx)/det,v=((row-Y)*ux-(col-X)*uy)/det;
         if(u<0||v<0||u+v>1)continue;
         const at=row*w+col,d=sign*((1-u-v)*p[a+z]+u*p[l+z]+v*p[r+z]);
         if(d<=depth[at])continue;
         depth[at]=d;
         weight[at]=(1-u-v)*flag(ix[j])+u*flag(ix[j+1])+v*flag(ix[j+2]);
       }
     }
   }
   let seen=0,mapped=0;
   for(let i=0;i<depth.length;i++)if(depth[i]!==-Infinity){seen++;mapped+=weight[i]}
   return seen?Math.round(1000*mapped/seen)/10:null;
 }
 // Move the actual cage corners with a smooth local falloff. Evaluate each
 // channel-17 trilinear binding, preserving the original rest offset and rigid vertices.
 function pressure(model,cells,view){
   const [,,axis,sign]=axes[view],b=model.bounds;
   const mid=[0,1,2].map(k=>(b[k]+b[k+3])/2);
   mid[axis]=b[axis+(sign>0?3:0)];
   const radius=Math.max(.35,.55*(b[3]-b[0]));
   const forces=cells.map(c=>c.corners.map(([x,y,z])=>{
     const d=((x-mid[0])**2+(z-mid[1])**2+(-y-mid[2])**2)/(radius*radius);
     return -sign*Math.exp(-2*d);
   }));
   const weights=new Map();
   for(const {id,compiled:c} of model.parts){
     if(!c?.bind||!c.affected)continue;
     const q=c.bind,delta=new Float32Array(c.n);
     for(let j=0;j<c.n;j++){
       const k=4*j,cell=q[k];
       if(cell>=0x8000)continue;
       if(!forces[cell])throw Error('成品形变区域与顶点绑定不一致。');
       const x=q[k+1]/65535,y=q[k+2]/65535,z=q[k+3]/65535;
       for(let i=0;i<8;i++)delta[j]+=forces[cell][i]*(i&4?x:1-x)*(i&2?y:1-y)*(i&1?z:1-z);
     }
     weights.set(id,delta);
   }
   return {axis,weights};
 }
 N.damagePreview={coverage,pressure};
})();
