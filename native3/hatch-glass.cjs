'use strict';
// Probe actual sections of the frame and pane in vehicle coordinates.
// Two nested boxes by themselves cannot distinguish a liftgate from a
// fixed rear window above a saloon boot. A solid backing is not a frame.
function section(parts,z,visit){
  for(const {positions:v,indices:t} of parts)for(let j=0;j<t.length;j+=3){
    let x,y;
    for(let k=0;k<3;k++){
      const a=3*t[j+k],b=3*t[j+(k+1)%3];
      if((v[a+2]>z)===(v[b+2]>z))continue;
      const u=(z-v[a+2])/(v[b+2]-v[a+2]);
      const q=v[a]+u*(v[b]-v[a]),r=v[a+1]+u*(v[b+1]-v[a+1]);
      if(x===undefined){x=q;y=r}
      else {visit(x,y,q,r);break}
    }
  }
}
function surrounded(parts,panes,z,tol){
  let left=Infinity,right=-Infinity,ly,ry;
  section(panes,z,(a,b,c,d)=>{
    if(a<left){left=a;ly=b}if(c<left){left=c;ly=d}
    if(a>right){right=a;ry=b}if(c>right){right=c;ry=d}
  });
  if(left>=-tol||right<=tol)return false;
  let l=false,r=false,blocked=false;
  const y=(ly+ry)/2;
  section(parts,z,(a,b,c,d)=>{
    if(Math.max(b,d)<y-2*tol||Math.min(b,d)>y+2*tol)return;
    if(Math.min(a,c)<right*.6&&Math.max(a,c)>left*.6)blocked=true;
    if(Math.abs(a-left)<tol&&Math.abs(b-ly)<tol||Math.abs(c-left)<tol&&Math.abs(d-ly)<tol)l=true;
    if(Math.abs(a-right)<tol&&Math.abs(b-ry)<tol||Math.abs(c-right)<tol&&Math.abs(d-ry)<tol)r=true;
  });
  return l&&r&&!blocked;
}
function liftgate(damage,panes,[width,length,height]){
  const boot=damage.children.find(c=>c.name==='boot');
  if(!boot||!panes?.length||panes.some(p=>p.fixedGlass||p.edit?.attach||p.edit?.glassBinding||p.edit?.windowMode))return;
  const frame=damage.parts.filter(p=>p.link==='boot'&&!p.panelSupport&&p.role!=='玻璃');
  if(!frame.length)return;
  const bounds=parts=>[0,1,2,3,4,5].map(k=>parts.reduce((x,p)=>k<3?Math.min(x,p.bounds[k]):Math.max(x,p.bounds[k]),k<3?Infinity:-Infinity));
  const b=bounds(frame),g=bounds(panes),dz=g[5]-g[2],tol=width*.045;
  if(dz<height*.1||g[4]>-.12*length||b[2]>g[2]-.1*height||b[5]<g[5]-.012*height||
      b[0]>g[0]+tol||b[3]<g[3]-tol||b[1]>g[1]+tol||b[4]<g[4]-tol)return;
  // Require both jambs to follow the glass at multiple heights. Near-vertical
  // back doors with no top frame are not assumed to be upward-opening.
  if([.2,.4,.6,.8].filter(t=>surrounded(frame,panes,g[2]+dz*t,tol)).length<3)return;
  let count=0,sy=0,sz=0;
  for(const {positions:v} of frame)for(let j=0;j<v.length;j+=3){
    if(v[j+2]<b[5]-.024*height||Math.abs(v[j])>.2*width)continue;
    sy+=v[j+1];sz+=v[j+2];count++;
  }
  // A single quad can bridge the aperture with both top vertices outside
  // the centre band. Sample the actual centreline crossing in that case.
  let peak=-Infinity;
  if(!count)for(const {positions:v,indices:t} of frame)for(let j=0;j<t.length;j+=3){
    for(let k=0;k<3;k++){
      const a=3*t[j+k],c=3*t[j+(k+1)%3];
      if((v[a]>0)===(v[c]>0))continue;
      const u=v[a]/(v[a]-v[c]),z=v[a+2]+u*(v[c+2]-v[a+2]);
      if(z<b[5]-.024*height||z<peak)continue;
      if(z>peak){peak=z;sy=sz=count=0}
      sy+=v[a+1]+u*(v[c+1]-v[a+1]);sz+=z;count++;
    }
  }
  if(!count)return;
  return [boot.position[0],sy/count,sz/count];
}
module.exports={liftgate};
