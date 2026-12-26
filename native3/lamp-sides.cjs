'use strict';
// A wraparound turn signal can drive two native lamps. Only partition
// existing triangles and stations. Never project an extra light onto the car.
const {continuous}=require('./lamp-style.cjs');
const pairs=[['indicator_lf','indicator_lm',-1],['indicator_rf','indicator_rm',1]];
const minArea=40; // mm² per direction, excluding tiny bevels
function patch(fill,part){
  const {positions,normals,lampUV}=fill;
  const vertices=part.vertices,n=vertices.length;
  const copy=(source,width)=>{
    const values=new Float32Array(n*width);
    for(let i=0;i<n;i++)for(let k=0;k<width;k++)values[width*i+k]=source[width*vertices[i]+k];
    return values;
  };
  const out=continuous({...fill,points:part.points,positions:copy(positions,3),normals:copy(normals,3),
    lampUV:copy(lampUV,2),indices:Uint32Array.from(vertices,(_,i)=>i),faces:n/3,areaMm2:Math.round(part.area)});
  if(fill.visible){
    const flags=new Map(fill.points.map((p,i)=>[p,fill.visible[i]]));
    out.visible=out.points.map(p=>flags.get(p));
  }
  const {stations}=out;
  if(new Set(stations).size!==out.points.length)return;
  const interpolated=stations.some((v,i)=>i%3&&stations[i-1]!==v);
  return {fill:out,report:{faces:out.faces,areaMm2:out.areaMm2,stations:out.points.length,interpolated}};
}
function split(fill,sign){
  const {positions:p,indices,normals,lampUV,stations,points}=fill;
  if(points.length<4||!lampUV||indices.length<12)return;
  const part=()=>({vertices:[],area:0,points:[],support:new Float64Array(points.length)});
  const front=part(),side=part();
  let forward=0;
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
    const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
    const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u,length=Math.hypot(nx,ny,nz);
    // Require an outward-facing flank on the correct side, not a narrow
    // front-facing lens that merely extends far from the centreline.
    const outer=sign*nx>length*Math.SQRT1_2&&ny>=-.15*length&&
      sign*(p[a]+p[b]+p[c])>0&&sign*(normals[a]+normals[b]+normals[c])>0;
    const dest=outer?side:front,area=length*5e5;
    // Sloping front lenses can point partly up. Assess their horizontal
    // direction separately from the slope, excluding nearly horizontal lids.
    if(!outer&&ny>Math.abs(nx)&&ny>.35*length)forward+=area;
    dest.area+=area;
    for(let j=i;j<i+3;j++){
      const vertex=indices[j],k=vertex*3,index=stations[vertex],q=points[index];
      dest.vertices.push(vertex);
      // A station can influence distant vertices. Only its actual position
      // can anchor a new group. The geometry stores float32 coordinates.
      if((p[k]-q[0])**2+(p[k+1]-q[1])**2+(p[k+2]-q[2])**2<1e-12)
        dest.support[index]+=area;
    }
  }
  if(forward<minArea||side.area<minArea||Math.min(side.area,forward)<.05*(side.area+front.area))return;
  for(const [i,q] of points.entries()){
    if(!side.support[i]&&!front.support[i])return;
    // A corner on the seam belongs to one group, never both.
    (side.support[i]>front.support[i]?side:front).points.push(q);
  }
  if([front,side].some(b=>b.points.length<2||b.vertices.length<6))return;
  const primary=patch(fill,front),flank=patch(fill,side);
  if(primary&&flank)return {primary,flank};
}
function apply(lamps,extraJoints={}){
  if(lamps.style!=='surface'||lamps.controlMode==='single'||lamps.sideIndicators)return;
  const occupied=key=>Object.hasOwn(extraJoints??{},key);
  const changes=[];
  for(const [origin,name,sign] of pairs){
    if(occupied(origin)||occupied(name)||!lamps.parents[origin]||
       lamps.points[name]?.length||lamps.fills?.[name]||lamps.parents[name])return;
    const source=lamps.sources[origin],fill=lamps.fills?.[origin];
    const meta=source==='model'?lamps.strips?.[origin]:source==='area'?lamps.areas?.[origin]:null;
    if(!meta||!fill)return;
    const result=split(fill,sign);
    if(!result)return;
    changes.push({origin,name,meta,...result});
  }
  lamps.sideIndicators={};
  for(const {origin,name,meta,primary,flank} of changes){
    lamps.fills[origin]=primary.fill;lamps.points[origin]=primary.fill.points;
    Object.assign(meta,primary.report);
    lamps.fills[name]=flank.fill;lamps.points[name]=flank.fill.points;
    lamps.parents[name]=lamps.parents[origin];lamps.sources[name]='side';
    lamps.sideIndicators[name]={origin,...flank.report};
  }
}
module.exports={apply};
