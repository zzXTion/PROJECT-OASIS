'use strict';
// Render ownership only. All points, including the fitted bones, are in the
// assembled vehicle frame (+X right, +Y forward, +Z up). No mesh is relabelled.
const outside=/sunroof|moonroof|roof|winds(?:hield|creen)|wiper|window|glass|mirror|exterior|door(?:sill|jamb|hinge)|piston|engine|exhaust|radiator|bonnet|hood|trunk|bumper|fender|grille|wheelarch|spoiler|carpaint|bodypaint|天窗|车顶|玻璃|车窗|雨刷|后视镜|外饰|门槛|门框|铰链|活塞|机舱|引擎|发动机|排气|前盖|后盖|车漆|尾翼/i;
const valid=b=>b?.length===6&&b.every(Number.isFinite)&&b[0]<=b[3]&&b[1]<=b[4]&&b[2]<=b[5];
const doorKey=/^door_[lr][fr]$/,doorLink=/^door_[dp]side_[fr]$/;
const seatKey=/^seat_(?:l|r|rear)$/;

function frame(m){
  if(!valid(m?.bounds))return;
  const [x,y,z,X,Y,Z]=m.bounds,w=X-x,l=Y-y,h=Z-z;
  if(!(l>w&&w>0&&h>0))return;
  const cx=(x+X)/2,cy=(y+Y)/2;
  const seat=[m.seatFit?.dside,m.seatFit?.pside].find(p=>p?.anchor&&p.source!=='fallback')?.anchor;
  const rim=m.bones?.find(p=>p.name==='steeringwheel')?.position;
  const sy=seat?.[1]??m.seatFit?.dside?.anchor?.[1]??(rim?rim[1]-.085*l:cy);
  const sx=Math.abs((seat?.[0]??rim?.[0]??cx+.19*w)-cx);
  const dash=rim?.[1]??sy+.085*l;
  const rear=Math.max((m.wheels?.lr?.center?.[1]??y)-.04*l,sy-.32*l,cy-.35*l);
  const front=Math.min((m.wheels?.lf?.center?.[1]??Y)-.055*l,dash+.14*l,cy+.26*l);
  if(!(rear<sy&&sy<dash&&dash<front&&sx<.36*w))return;
  return {w,l,h,cx,z,sx,sy,dash,rear,front};
}

// Rasterise opaque side skins in YZ. A door lining must be measurably behind
// a second surface at the same height and longitudinal position. A wing mirror
// or a window cannot supply this evidence. Compare both sides independently.
function sideDepth(parts,f){
  const {cx,w,z,h,rear,front}=f,cols=64,rows=32;
  const grid=new Float32Array(2*cols*rows),owners=new Array(grid.length);
  const u=y=>(y-rear)*cols/(front-rear),v=t=>(t-z)*rows/h;
  const index=(x,i,j)=>(x<cx?cols*rows:0)+i+cols*j;
  for(const p of parts){
    const {bounds:box,positions:q,indices:t}=p;
    if(!valid(box)||!q||!t||!['车身','车门','其他'].includes(p.role)||p.pane||p.sourceLens||p.doorRoof||
       p.mirrorLens||p.lampHousing||p.nativeTire||(p.alphaMode&&p.alphaMode!=='OPAQUE')||p.alpha<.98||
       box[4]-box[1]<.12*f.l||box[5]-box[2]<.18*h||box[4]<rear||box[1]>front||
       Math.max(cx-box[0],box[3]-cx)<.36*w)continue;
    for(let k=0;k<t.length;k+=3){
      const a=3*t[k],b=3*t[k+1],c=3*t[k+2],x=q[a];
      if(Math.max(Math.abs(x-cx),Math.abs(q[b]-cx),Math.abs(q[c]-cx))<.30*w||
         (x-cx)*(q[b]-cx)<=0||(x-cx)*(q[c]-cx)<=0)continue;
      const i=u(q[a+1]),j=v(q[a+2]),r=u(q[b+1]),s=v(q[b+2]),m=u(q[c+1]),n=v(q[c+2]);
      const det=(r-i)*(n-j)-(s-j)*(m-i);
      if(Math.abs(det)<1e-8)continue;
      const left=Math.max(0,Math.ceil(Math.min(i,r,m)-.5)),right=Math.min(cols-1,Math.floor(Math.max(i,r,m)-.5));
      const bottom=Math.max(0,Math.ceil(Math.min(j,s,n)-.5)),top=Math.min(rows-1,Math.floor(Math.max(j,s,n)-.5));
      for(let row=bottom;row<=top;row++)for(let col=left;col<=right;col++){
        const d=((col+.5-i)*(n-j)-(row+.5-j)*(m-i))/det,e=((row+.5-j)*(r-i)-(col+.5-i)*(s-j))/det;
        if(d<0||e<0||d+e>1)continue;
        const at=index(x,col,row),depth=Math.abs(x-cx+d*(q[b]-x)+e*(q[c]-x));
        if(depth>grid[at]){grid[at]=depth;owners[at]=p.id;}
      }
    }
  }
  return (id,x,y,t)=>{
    const at=index(x,Math.floor(u(y)),Math.floor(v(t)));
    return owners[at]!==id&&grid[at]-Math.abs(x-cx)>.042*w;
  };
}

// Weight by triangle area so that tessellated seams cannot outvote a broad
// exterior surface. The sign of the face normal is immaterial.
function measure(p,f,behind){
  const {positions:q,indices:t}=p,{cx,z,w,l,h,sx,sy,dash}=f;
  let total=0,core=0,seat=0,controls=0,side=0,hidden=0;
  for(let k=0;k<t.length;k+=3){
    const a=3*t[k],b=3*t[k+1],c=3*t[k+2];
    const i=q[b]-q[a],j=q[b+1]-q[a+1],r=q[b+2]-q[a+2];
    const u=q[c]-q[a],v=q[c+1]-q[a+1],s=q[c+2]-q[a+2];
    const nx=j*s-r*v,area=Math.hypot(nx,r*u-i*s,i*v-j*u);
    const x=q[a]+(i+u)/3,y=q[a+1]+(j+v)/3,height=q[a+2]+(r+s)/3;
    const ax=Math.abs(x-cx),level=(height-z)/h;
    total+=area;
    if(behind){
      side+=Math.abs(nx);
      if(level<.74&&ax<.385*w&&behind(p.id,x,y,height))hidden+=area;
      continue;
    }
    if(ax<.33*w&&y>sy-.24*l&&y<dash+.1*l&&level>.19&&level<.83)core+=area;
    if(ax<.33*w&&Math.abs(ax-sx)<.14*w&&y>sy-.145*l&&y<sy+.06*l&&level>.08&&level<.88)seat+=area;
    else if(ax<.29*w&&level>.32&&level<.76&&
       (y>dash-.06*l&&y<dash+.08*l||ax<.11*w&&y>sy-.12*l&&y<dash))controls+=area;
  }
  if(!(total>0&&Number.isFinite(total)))return;
  return {area:total/2,core:core/total,seat:seat/total,controls:controls/total,side:side/total,hidden:hidden/total};
}

function detect(m,panels,spec={}){
  const f=frame(m);
  if(!f||!panels?.length)return [];
  const {w,l,h,cx,z,sy,dash,rear,front}=f;
  const groups=new Map(),roof=new Set(spec.grouping?.doorRoofIds);
  for(const g of spec.grouping?.groups||[])for(const id of g.ids)groups.set(id,g.key);
  const found=new Map(),doors=[],cards=[];
  let behind;
  for(const p of panels){
    const {id,positions,indices,bounds:b}=p,source=p.sourceLink?(p.sourceId??id):id;
    if(id==null||!['车身','其他','车门'].includes(p.role)||p.cabinFinish||p.nativePaint||p.paintable||p.nativeTire||
       p.sourceLens||p.mirrorLens||p.lampHousing||p.liveryInk||p.pane||p.doorRoof||roof.has(source)||
       p.alphaMode==='BLEND'||p.alpha<.98||spec.paintParts?.[source]||!valid(b)||!positions||!indices?.length)continue;
    const group=groups.get(source),link=spec.bindings?.[source]??p.link;
    const seat=seatKey.test(group),cabin=group==='interior'||group==='steering'||seat;
    if(group&&!cabin&&group!=='body'&&!doorKey.test(group))continue;
    // groupModel also fills bindings for automatic groups. The presence of
    // a binding alone is not evidence of a manual choice.
    if(group==='body'&&(p.role==='车门'||doorLink.test(link)||link==='steeringwheel'))continue;
    if([link,p.link,p.sourceLink].some(k=>k&&k!=='chassis'&&k!=='steeringwheel'&&!doorLink.test(k)))continue;
    if(outside.test((String(p.name||'')+' '+(p.material||'')).replace(/[ ._:-]+/g,'')))continue;
    const far=Math.max(cx-b[0],b[3]-cx),bottom=(b[2]-z)/h,top=(b[5]-z)/h;
    if(b[1]<rear||b[4]>front||far>.42*w||bottom<(seat ? .07 : .18)||top>.975||bottom>.81)continue;
    // Tall roof accessories can put an entire skylight below the height cut.
    if(bottom>.70&&top-bottom<.08&&b[3]-b[0]>.18*w&&b[4]-b[1]>.08*l)continue;
    const near=(b[0]-cx)*(b[3]-cx)>0?Math.min(Math.abs(b[0]-cx),Math.abs(b[3]-cx)):0;
    const door=doorKey.test(group)||doorLink.test(link)||(!seat&&(p.role==='车门'||near>.27*w));
    if(door){
      const sign=b[0]>cx?1:-1;
      if(near<.21*w||far>.40*w||bottom>.64||top>.80||b[4]-b[1]>.35*l||p.alphaMode==='MASK')continue;
      if(doorKey.test(group)&&((group[5]==='l')!==(sign<0)))continue;
      behind??=sideDepth(m.parts??panels,f);
      const stats=measure(p,f,behind);
      if(!stats||stats.hidden<.74)continue;
      const item={id,b,sign,group};
      doors.push(item);
      if(b[4]-b[1]>.12*l&&b[5]-b[2]>.19*h&&bottom<.50&&stats.side>.32&&stats.area>.018*w*h)
        cards.push(item);
      continue;
    }
    const stats=measure(p,f);
    if(!stats)continue;
    const {core,seat:nearSeat,controls}=stats;
    if(seat){
      if((group==='seat_l'&&b[3]>cx)||(group==='seat_r'&&b[0]<cx))continue;
      if(group==='seat_rear'?core<.65||b[4]>sy:nearSeat<.60)continue;
      found.set(id,{id,reason:'seat-group',confidence:.98});
    }else if(cabin&&core>.7&&nearSeat+controls>.35){
      found.set(id,{id,reason:'cabin-group',confidence:.97});
    }else if(core>.60&&nearSeat+controls>.25&&b[4]>sy-.15*l&&b[1]<dash+.065*l){
      found.set(id,{id,reason:nearSeat>controls?'seat-zone':'cockpit-zone',confidence:.93});
    }else if(b[0]<cx-.2*w&&b[3]>cx+.2*w&&far<.415*w&&bottom<.37&&top>.64&&
       b[1]<sy&&b[4]>dash&&core>.28&&nearSeat+controls>.10&&stats.area>.12*w*h){
      // One primitive may combine both seats, the dash, a floor and headliner.
      found.set(id,{id,reason:'cabin-shell',confidence:.90});
    }
  }
  // Do not recruit isolated door hardware. Small details need a corroborating
  // inner panel on their own side, with a matching footprint and depth.
  for(const {id,b,sign,group} of doors){
    const inside=cards.some(c=>c.sign===sign&&c.group===group&&b[1]>=c.b[1]-.02*l&&b[4]<=c.b[4]+.02*l&&
      b[2]>=c.b[2]-.05*h&&b[5]<=c.b[5]+.05*h);
    if(inside)found.set(id,{id,reason:'door-lining',confidence:.95});
  }
  return panels.filter(p=>found.has(p.id)).map(p=>found.get(p.id));
}
module.exports={detect};
