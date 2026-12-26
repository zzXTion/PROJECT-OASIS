'use strict';
// File-only diagnostic. Intersect each convex chassis bound with a vertical
// cylinder by projecting the inner hull to XY and adding its round margin.
// Directions are geometric minimum translations, not impulses or frame times.
const assert=require('node:assert/strict');
const {compiler}=require('./workshop.cjs');
const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i));
function polygon(points){
  const ordered=points.slice().sort(([x,y],[a,b])=>x-a||y-b);
  function chain(input){
    const out=[];
    for(const p of input){
      while(out.length>1){
        const a=out.at(-2),b=out.at(-1);
        if((b[0]-a[0])*(p[1]-a[1])>(b[1]-a[1])*(p[0]-a[0]))break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0,-1);
  }
  const poly=[...chain(ordered),...chain(ordered.reverse())];
  assert(poly.length>=3,'degenerate XY projection');
  return poly;
}
function chassis(buffer,includePanels=false){
  const rig=compiler.readRig(buffer),{d,w,u,ref,vec}=compiler.hinges.reader(buffer,rig.count);
  const composite=ref(ref(16,208)+32,176),count=w(54);
  const slots=ref(composite+112,count*8),world=ref(composite+120,count*64);
  const owners=ref(32,8+112*w(52))+8,links=ref(40,80*count);
  const shapes=[];
  for(let i=0;i<count;i++){
    const row=w(links+80*i+72),h=ref(slots+8*i,112);
    const bone=w(owners+112*row+8);
    if(bone!==0&&!(includePanels&&/^(?:bumper_[fr]|wing_[lr][fr]|bonnet|boot|spoiler|mirror_[lr]|headlightcase_[lr]f|taillightcase_[lr]|brakelight_m)$/.test(rig.bones[bone].name)))continue;
    if(w(h+16)!==0x4304)continue;
    const n=u(h+208),at=ref(h+120,n*6,2),scale=vec(h+144),base=vec(h+160);
    const [a,b,c,t]=seq(4,k=>vec(world+64*i+16*k));
    const points=seq(n,j=>{
      const [x,y,z]=base.map((v,k)=>v+d.getInt16(at+6*j+2*k,true)*scale[k]);
      return [0,1].map(k=>t[k]+x*a[k]+y*b[k]+z*c[k]);
    });
    shapes.push({id:i,primary:u(h+24)===0xaba78e68,poly:polygon(points),margin:d.getFloat32(h+44,true)});
  }
  return shapes;
}
// Return the Y component of the shortest translation that frees the pole.
// For a front impact positive Y corresponds to pushing the car backward.
function separation({poly,margin},x,y,radius){
  let inside=true,nearest=Infinity,delta=0;
  for(let i=0;i<poly.length;i++){
    const [a,b]=poly[i],[c,d]=poly[(i+1)%poly.length],u=c-a,v=d-b;
    if(u*(y-b)-v*(x-a)<0)inside=false;
    const t=Math.max(0,Math.min(1,((x-a)*u+(y-b)*v)/(u*u+v*v)));
    const dx=a+t*u-x,dy=b+t*v-y,dist=Math.hypot(dx,dy);
    if(dist<nearest){nearest=dist;delta=dist?dy/dist:-u/Math.hypot(u,v)}
  }
  const depth=radius+margin+(inside?nearest:-nearest);
  return depth>0?delta*depth*(inside?1:-1):0;
}
function sweep(shapes,{radius=.1,x=0,steps=450}={}){
  assert(radius>0&&Number.isFinite(radius)&&Number.isInteger(steps)&&steps>0);
  // Find the foremost point on this vertical line of the rounded polygon:
  // endpoint circles plus each edge offset by its outward normal.
  let first=-Infinity;
  for(const {poly,margin} of shapes){
    const r=margin+radius;
    for(let i=0;i<poly.length;i++){
      const [a,b]=poly[i],[c,d]=poly[(i+1)%poly.length],u=c-a,v=d-b;
      if(Math.abs(x-a)<=r)first=Math.max(first,b+Math.sqrt(Math.max(0,r*r-(x-a)**2)));
      if(u>=0)continue;
      const scale=r/Math.hypot(u,v),t=(x-a-v*scale)/u;
      if(t>=0&&t<=1)first=Math.max(first,b+v*t-u*scale);
    }
  }
  assert(Number.isFinite(first),'pole misses the vehicle');
  let opposing=0,reversed=0;
  for(let mm=1;mm<=steps;mm++){
    let forward=false,backward=false;
    for(const s of shapes){
      const y=separation(s,x,first-mm/1000,radius);
      if(y>1e-7)forward=true;
      if(y< -1e-7)backward=true;
    }
    if(backward)reversed++;
    if(forward&&backward)opposing++;
  }
  return {radius,x,frontMm:Math.round((first-radius)*1e4)/10,steps,opposing,reversed};
}
if(require.main===module){
  for(const file of process.argv.slice(2)){
    const bytes=require('node:fs').readFileSync(file);
    const all=chassis(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
    const primary=all.filter(s=>s.primary);
    console.log(JSON.stringify({file,slots:all.length,primary:primary.length?sweep(primary):null,
      samples:[.05,.1,.15].map(radius=>sweep(all,{radius}))}));
  }
}
module.exports={chassis,sweep};
