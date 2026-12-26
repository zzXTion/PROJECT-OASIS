'use strict';
// Fit in centred vehicle metres. For both sides u is positive outwards,
// y forwards and z up. Results are converted back to signed vehicle X.
const assert=require('node:assert/strict');
const {limits}=require('./rig.cjs');
const sides=[['leftDoor',-1],['rightDoor',1]];
const rearSides=[['leftRear',-1,'r'],['rightRear',1,'r']];
const name=(side,drive,row='f')=>'door_'+(side===drive?'dside':'pside')+'_'+row;
const min=(list,k)=>list.reduce((m,p)=>Math.min(m,p[k]),Infinity);
const max=(list,k)=>list.reduce((m,p)=>Math.max(m,p[k]),-Infinity);
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const mirror=([x,y,z],s)=>[x*s,y,z];
const mm=x=>Math.round(x*1000);
function points(parts,side,drive,row='f'){
  const link=name(side,drive,row),window='window_'+(side<0?'l':'r')+row,q=[];
  let skin=false;
  const sheets=[];
  for(const p of parts){
    if(p.link!==link&&p.link!==window)continue;
    const {positions:v,indices:t}=p;
    if(!v?.length||!t?.length)continue;
    // Material batches can retain unused vertices on the opposite side.
    // Never let a windscreen spanning the centreline set a door hinge.
    const seen=new Uint8Array(v.length/3),start=q.length;
    for(const i of t)if(!seen[i]){
      seen[i]=1;q.push([v[3*i]*side,v[3*i+1],v[3*i+2]]);
    }
    const used=q.slice(start);
    if(min(used,0)<-.005||max(used,0)<=0){q.length=start;continue}
    if(p.link===link&&p.role!=='玻璃')skin=true;
    sheets.push(p);
  }
  if(!skin||q.length<3)return;
  const y0=min(q,1),y1=max(q,1),z0=min(q,2),z1=max(q,2);
  return {q,sheets,y0,y1,z0,z1,length:y1-y0,height:z1-z0};
}
// A leading pillar or narrow window rail is not evidence of a roof door.
// Require a broad upward-facing surface extending well inside the side
// glazing. Use geometric area, independent of material names or winding.
function roofPanel(cloud,width,length,height,base){
  const {q,sheets,z1}=cloud;
  const floor=Math.max(base+.66*height,z1-.23*cloud.height);
  const roof=q.filter(p=>p[2]>=floor&&p[0]<width*.28);
  if(min(roof,0)>.19*width)return;
  let area=0,x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  for(const {positions:v,indices:t} of sheets){
    for(let i=0;i<t.length;i+=3){
      const a=t[i]*3,b=t[i+1]*3,c=t[i+2]*3;
      // A two-triangle roof can have just two vertices near the spine.
      // Include its full footprint as long as an edge reaches inwards.
      if(Math.min(Math.abs(v[a]),Math.abs(v[b]),Math.abs(v[c]))>.28*width||
        v[a+2]+v[b+2]+v[c+2]<floor*3)continue;
      const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2];
      const r=v[c]-v[a],s=v[c+1]-v[a+1],u=v[c+2]-v[a+2];
      const projected=Math.abs(x*s-y*r);
      if(projected<=Math.hypot(y*u-z*s,z*r-x*u))continue;
      for(const j of [a,b,c]){
        x0=Math.min(x0,Math.abs(v[j]));x1=Math.max(x1,Math.abs(v[j]));
        y0=Math.min(y0,v[j+1]);y1=Math.max(y1,v[j+1]);
      }
      area+=projected*.5;
    }
  }
  if(area>=.002*width*length&&x0<=.19*width&&x1-x0>=.055*width&&y1-y0>=.039*length)return roof;
}
function axis(cloud,roof,width,box,side,drop){
  const {q,y1,z0,z1,length,height}=cloud;
  const outer=.58*max(q,0);
  const front=q.filter(p=>p[1]>y1-.10*length&&p[2]>=z0+.32*height&&p[2]<z0+.85*height&&p[0]>outer);
  const lead=q.filter(p=>p[1]>y1-.03*length);
  // A sparse GLB may have only four corners on a panel.
  const sill=lead.filter(p=>p[2]<=z0+.83*height&&p[0]>outer);
  const lower=front.length?front:sill.length?sill:lead;
  const ax=min(lower,0)+.1*(max(lower,0)-min(lower,0));
  const ay=Math.min(4,box[4]+.04,y1+Math.min(.01,.01*length));
  const az=clamp(max(lead,2),z0+.38*height,z0+.75*height)-height*drop;
  const edge=roof||q.filter(p=>p[2]>=z1-.2*height);
  const inner=min(edge,0),bx=Math.max(.005,Math.min(inner,ax-.10*width));
  if(!(ax>bx+.02))return;
  const bz=Math.min(4,box[5]+.04,z1+Math.min(.012,.01*width));
  const tip=max(edge.filter(p=>p[0]<=inner+.04*width),1);
  let run=clamp(ay-tip-.01,.12*length,.82*length);
  // Orient the diagonal from the forward door post towards the roof seam.
  // For a right-hand sweep with axis (-w,-d,h), the initial outward and
  // upward speeds are h*(ay-y)-d*(z-az) and w*(ay-y)-d*(ax-x).
  // Shorten the run d until both point away from the fixed roof.
  if(roof)for(const [x,y,z] of roof){
    if(x<ax)run=Math.min(run,(ax-bx)*(ay-y)/(ax-x));
    if(z>az)run=Math.min(run,(bz-az)*(ay-y)/(z-az));
  }
  const by=ay-Math.max(.004,(run-.007)*(1-1.5*drop));
  if(Math.hypot(ax-bx,ay-by,az-bz)>=4)return;
  return {a:[ax*side,ay,az],b:[bx*side,by,bz]};
}
function fitAxis(cloud,roof,width,box,side,link){
  // A very high belt line can lift the door but pull it back across the
  // centre spine before full opening. Move down the post and bring the
  // upper axis forward only as far as the clearance test requires.
  for(const drop of [0,.075,.15,.225,.30]){
    const line=axis(cloud,roof,width,box,side,drop);
    if(!line)continue;
    const {a,b}=line,delta=b.map((x,i)=>x-a[i]),size=Math.hypot(...delta);
    const {min,max}=limits({name:link,position:a});
    const row={pivot:a,axis:delta.map(x=>x/size),limitsRad:[min[2],max[2]]};
    const swing=measure(cloud,side,row,true);
    if(swing.liftMm>0&&swing.outwardMm>0&&(swing.roofLiftMm??0)>=0&&(swing.roofClearanceMm??0)>=0)return line;
  }
}
function custom({a,b}){
  assert([a,b].every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)),'铰链轴长度异常');
  const type=Math.hypot(a[0]-b[0],a[1]-b[1])>Math.abs(a[2]-b[2])*.35?'butterfly':'side';
  return {type,source:'manual',a:a.slice(),b:b.slice()};
}
// The four-seat rig includes rear hinges even on a body with no rear
// openings. Require actual side-facing panel area on the door itself.
// A window mover, handle or a detached liner alone cannot make a door.
function rearFit({parts,box,dim,driveSign},side,pos,pins,estimated){
  const joint=name(side,driveSign,'r'),cloud=points(parts,side,driveSign,'r');
  if(!cloud)return;
  let area=0;
  for(const p of cloud.sheets){
    if(p.link!==joint||p.role==='玻璃'||p.role==='内饰')continue;
    const {positions:v,indices:t}=p;
    for(let j=0;j<t.length;j+=3){
      const a=3*t[j],b=3*t[j+1],c=3*t[j+2];
      area+=.5*Math.abs((v[b+1]-v[a+1])*(v[c+2]-v[a+2])-(v[c+1]-v[a+1])*(v[b+2]-v[a+2]));
    }
  }
  if(area<.003*dim[1]*dim[2]||cloud.length<.06*dim[1]||cloud.height<.07*dim[2])return;
  if(pins)return {...custom(pins),joint};
  const rise=Math.min(.4,Math.max(.04,box[5]-pos[2]));
  return {joint,type:'side',source:estimated?'fallback':'auto',a:pos.slice(),b:[pos[0],pos[1],pos[2]+rise]};
}
// Rear doors stay side-hinged by default, even in old projects with a
// butterfly preset for the front. Only an explicit per-door edit uses this.
function rearLift(m,side){
  const cloud=points(m.parts,side,m.driveSign,'r');
  if(!cloud)return;
  const roof=roofPanel(cloud,...m.dimensions,m.bounds[2]);
  return fitAxis(cloud,roof,m.dimensions[0],m.bounds,side,name(side,m.driveSign,'r'));
}
function fitDoors({parts,box,dim,driveSign=-1,manual={},mode='auto'}){
  assert(['auto','side','butterfly'].includes(mode),'请选择有效的车门开启方式。');
  const result={};
  for(const [key,side] of sides){
    const override=manual[key];
    if(override){
      result[key]=custom(override);
      continue;
    }
    const cloud=points(parts,side,driveSign);
    if(!cloud||cloud.length<.06*dim[1]||cloud.height<.07*dim[2]){
      result[key]={type:'side',source:'fallback'};continue;
    }
    const source=mode==='auto'?'auto':'forced';
    const roof=mode==='side'?null:roofPanel(cloud,...dim,box[2]);
    if(roof||mode==='butterfly'){
      const fit=fitAxis(cloud,roof,dim[0],box,side,name(side,driveSign));
      result[key]=fit?{type:'butterfly',source,...fit}:{type:'side',source:'fallback'};
    }else result[key]={type:'side',source};
  }
  return result;
}
// Use the axis and limits decoded from the compiled rig. Sample movement
// of actual panel vertices; the lateral margin describes the roof seam,
// not the distance to arbitrary collision shapes in a running game.
function verifySwing({doorFit,parts,driveSign=-1},motion){
  const result={};
  for(const [key,side,end] of [...sides,...rearSides]){
    const row=motion[name(side,driveSign,end)];
    if(!row?.follows||!doorFit?.[key])continue;
    const cloud=points(parts,side,driveSign,end);
    if(!cloud)continue;
    result[key]=measure(cloud,side,row,doorFit[key].type==='butterfly');
  }
  return result;
}
function measure(cloud,side,row,butterfly){
  const {q,y0,length,z0,z1,height}=cloud;
  const [a,b,c]=row.axis,pivot=row.pivot,radians=row.limitsRad[0]||row.limitsRad[1];
  function turn(p,t){
    const [x,y,z]=mirror(p,side).map((v,k)=>v-pivot[k]);
    const k=(x*a+y*b+z*c)*(1-Math.cos(t)),s=Math.sin(t),d=Math.cos(t);
    return [(x*d+(b*z-c*y)*s+a*k+pivot[0])*side,z*d+(a*y-b*x)*s+c*k+pivot[2]];
  }
  const rear=q.filter(p=>p[1]<=y0+.26*length);
  const cost=p=>Math.abs(p[2]-(z0+.4*height))+.3*(p[1]-y0)-.2*p[0];
  const handle=rear.reduce((u,v)=>cost(u)<cost(v)?u:v);
  const [x,z]=turn(handle,radians);
  const measured={liftMm:mm(z-handle[2]),outwardMm:mm(x-handle[0]),roofLiftMm:null,roofClearanceMm:null};
  if(butterfly){
    const roof=q.filter(p=>p[2]>z1-.23*height);
    const inner=min(roof,0),width=max(q,0);
    if(inner<.6*width){
      const edge=roof.filter(p=>p[0]<=inner+.05*width);
      const tail=edge.reduce((u,v)=>u[1]<v[1]?u:v);
      measured.roofLiftMm=mm(turn(tail,radians)[1]-tail[2]);
      let gap=Infinity;
      for(let i=1;i<=6;i++)for(const v of roof)
        gap=Math.min(gap,turn(v,radians*i/6)[0]-inner);
      measured.roofClearanceMm=mm(gap);
    }
  }
  return measured;
}
module.exports={fitDoors,rearFit,rearLift,verifySwing};
