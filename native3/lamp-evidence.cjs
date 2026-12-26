'use strict';
// Secondary evidence for automatic lights in vehicle metres (+Y forward).
// An ID here identifies the optical support. Never light that entire mesh:
// it can contain both sides of the car, a clear cover, or unrelated trim.
const {model:M}=require('./workshop.cjs');
const {images,texel}=require('./lamp-context.cjs');
const {fit}=require('./lamp-aperture-fit.cjs');
const corners=['lf','rf','lr','rr'];
const span=(b,i)=>b[i+3]-b[i],mid=(b,i)=>(b[i+3]+b[i])*.5;
const {abs,min,max,hypot}=Math;
const glass=p=>p.coverRole==='cover'||p.role==='玻璃'||
  p.alphaMode==='BLEND'&&p.alpha>.035&&p.alpha<.99;
function excluded(p,context){
  const label=(context?.label(p)??[p.name,p.material].join(' ')).toLowerCase().replace(/[ _.\-]/g,'');
  // Dedicated secondary optics cannot substitute for a missing principal lamp.
  return /foglight|foglamp|sidemarker|indicator|turnsignal|turnlight|blinker|reverselight|reversinglight|backuplight|chmsl|platelight|转向灯|雾灯|倒车灯|牌照灯/.test(label)||
    p.coverRole==='exclude'||p.coverRole==='housing'||p.fixedGlass||p.pane||p.mirrorLens||
    p.auxiliaryDoor||p.edit?.glassBinding||p.skipCoverRecognition||p.alpha===0||
    /^(?:wheel_|caliper_|brakedisc_|steering|mirror_|window_|windscreen|plate_|seat_|door_|brakelight_m)/.test(p.link)||
    ['车轮','车牌','车标','内饰','后视镜','车门'].includes(p.role);
}
function boundsOf(p){
  if(p.bounds?.length===6)return p.bounds;
  const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(const i of p.indices)for(let j=0;j<3;j++){
    const x=p.positions[3*i+j];
    b[j]=min(b[j],x);b[j+3]=max(b[j+3],x);
  }
  return b;
}

function redEvidence(p,q,decode){
  const hex=/^#[0-9a-f]{6}$/i.test(p.color)?p.color:'#ffffff';
  const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  const red=(r,g,b)=>r>30&&r>1.55*g&&r>1.45*b;
  const image=decode(q);
  // A multiplier on an unavailable map cannot prove the local colour.
  if(!image)return !Number.isInteger(p.imageIndex)&&red(...rgb)?'tint':null;
  const {width,height,rgba}=image,{indices:t,uv}=q;
  let visible=0,hits=0;
  // Sample the island, not the whole sheet. A single texture can also
  // hold a white reverse window and an amber turn lamp.
  const step=3*max(1,Math.ceil(t.length/288));
  for(let i=0;i<t.length;i+=step){
    const u=j=>(uv[2*t[i]+j]+uv[2*t[i+1]+j]+uv[2*t[i+2]+j])/3;
    const x=texel(u(0),width,p.wrapS),y=texel(u(1),height,p.wrapT),k=4*(x+width*y);
    if(!(rgba[k+3]>20))continue;
    visible++;
    if(red(...rgb.map((v,j)=>rgba[k+j]*v/255)))hits++;
  }
  return visible&&hits>.5*visible?'texture':false;
}

// Signed depth of the nearest triangle in the XZ projection. The same
// probe is used for bowl curvature, pass-through optics and occlusion.
function hit(p,x,z,d,nearest){
  const {positions:v,indices:t}=p;
  let best=-Infinity;
  for(let i=0;i<t.length;i+=3){
    const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
    const u=v[b]-v[a],w=v[b+2]-v[a+2],s=v[c]-v[a],r=v[c+2]-v[a+2],det=u*r-s*w;
    if(abs(det)<1e-12)continue;
    const dx=x-v[a],dz=z-v[a+2],h=(dx*r-dz*s)/det,k=(dz*u-dx*w)/det;
    if(h< -1e-6||k< -1e-6||h+k>1.000001)continue;
    const depth=d*(v[a+1]+h*(v[b+1]-v[a+1])+k*(v[c+1]-v[a+1]));
    if(depth>best){
      best=depth;
      if(nearest)nearest.index=i;
    }
  }
  return best;
}
function projection(p,d,w,h){
  const {positions:v,indices:t}=p;
  let area=0,out=0,back=0;
  for(let i=0;i<t.length;i+=3){
    const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
    const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2];
    const u=v[c]-v[a],j=v[c+1]-v[a+1],k=v[c+2]-v[a+2];
    const dy=d*(z*u-x*k);
    area+=hypot(y*k-z*j,dy,x*j-y*u);
    if(dy>0)out+=dy;else back-=dy;
  }
  // Back faces can belong to the inner wall of a solid optical cover.
  return out>=.62*w*h&&out>=.65*back&&(out+back)>.21*area;
}
function bowl(s){
  const {piece,x,z,w,h,diameter}=s;
  const centre=hit(piece,x,z,1);
  if(!Number.isFinite(centre))return false;
  // Opposite samples cancel the slope of a tilted panel. A flat chrome
  // disc or convex trim cannot qualify merely by being round and shiny.
  let count=0;
  for(let j=0;j<4;j++){
    const dx=.36*w*Math.cos(j*Math.PI/4),dz=.36*h*Math.sin(j*Math.PI/4);
    const sag=.5*(hit(piece,x+dx,z+dz,1)+hit(piece,x-dx,z-dz,1))-centre;
    if(sag>.018*diameter&&sag<.55*diameter)count++;
  }
  return count>=3;
}
function contains(b,x,z){return b[0]<=x&&b[3]>=x&&b[2]<=z&&b[5]>=z}
function scene(parts,bounds,front,rear,context){
  const width=span(bounds,0),length=span(bounds,1),height=span(bounds,2),cx=mid(bounds,0),cy=mid(bounds,1);
  const records=[],lenses=[],reflectors=[];
  let work=900000;
  function inspect(p,cover){
    if(p.indices.length>min(work,240000)||p.positions.length>900000)return;
    work-=p.indices.length;
    const pieces=p.positions instanceof Float32Array&&p.indices.length>6?
      M.pieces({...p,vertices:p.positions.length/3}):null;
    if(pieces?.length>512)return;
    for(const piece of pieces?.length?pieces:[p]){
      const b=boundsOf(piece),x=mid(b,0),y=mid(b,1),z=mid(b,2),d=y>cy?1:-1;
      if(d>0?!front:(!rear||!cover))continue;
      const lateral=abs(x-cx)/width,vertical=(z-bounds[2])/height;
      if(lateral<.115||lateral>.465||abs(y-cy)<.255*length||vertical<.155||vertical>.81)continue;
      const w=span(b,0),h=span(b,2),diameter=Math.sqrt(w*h);
      if(w<.023*width||h<.018*height||w>.28*width||h>.25*height||
         span(b,1)>max(w,h)*1.3+.012*length||!projection(piece,d,w,h))continue;
      const row={p,piece,b,x,y,z,w,h,diameter,d,corner:(x<cx?'l':'r')+(d>0?'f':'r')};
      if(cover&&lenses.length<128)lenses.push(row);
      else if(!cover&&reflectors.length<128&&w/h>.58&&w/h<1.8&&piece.indices.length>=24&&span(b,1)>.018*diameter)
        reflectors.push(row);
    }
  }
  for(const p of parts){
    if(!p.indices?.length||!p.positions?.length)continue;
    const b=boundsOf(p);
    if(!(front&&b[4]>cy+.245*length||rear&&b[1]<cy-.245*length))continue;
    records.push({p,b});
  }
  // Process translucent candidates first so a large opaque shell cannot
  // spend all of the island budget. Broad-phase bounds discard the cabin.
  for(const {p} of records)if(glass(p)&&!excluded(p,context))inspect(p,true);
  if(front&&lenses.some(s=>s.d>0))for(const {p,b} of records){
    if(excluded(p,context)||glass(p)||!lenses.some(s=>s.d>0&&s.b[0]<=b[3]&&b[0]<=s.b[3]&&
      s.b[2]<=b[5]&&b[2]<=s.b[5]&&s.b[4]>b[1]&&s.b[1]-b[4]<.16*width))continue;
    if((p.roughness??0)>.68&&!p.lampEmitter&&!p.metalness)continue;
    inspect(p,false);
  }
  return {width,height,length,cx,lenses,reflectors,records};
}

function candidates(state,groups,decode){
  const {width,lenses,reflectors,records}=state,rows=[];
  let work=4500000;
  function visible(s,x,z,reflector,probe){
    const {piece,d}=s;
    const depth=hit(piece,x,z,d,probe);
    if(!Number.isFinite(depth))return;
    const inside=reflector?hit(reflector.piece,x,z,d):depth-.65*s.diameter;
    if(inside>=depth||!Number.isFinite(inside))return;
    let behind=false;
    for(const {p,b} of records){
      if(!contains(b,x,z)||p.alpha===0||d*b[d>0?4:1]<inside)continue;
      if((work-=p.indices.length)<0)return;
      const surface=hit(p,x,z,d);
      if(surface>depth+.0003){
        if(probe&&!glass(p))probe.blocked=true;
        return;
      }
      if(surface>inside+.0003&&!glass(p)){
        if(reflector)return;
        if(surface<depth-.0003)behind=true;
      }
    }
    // In front of the actual outer surface, including coincident layers.
    const y=d*(depth+.0015);
    if(abs(y)>4)return;
    return {q:[x,y,z],behind,depth};
  }
  function rearEntry(s,color){
    const centre={},entry=visible(s,s.x,s.z,null,centre);
    if(entry||!centre.blocked||!color)return entry;
    // A thin opaque rib can cross the centre of a red lens. Demand real,
    // backed, unobstructed red surface in at least three quadrants before
    // moving the control. A missing centre or unknown map is insufficient.
    function sample(dx,dz){
      if(work<=0)return;
      const probe={},q=visible(s,s.x+dx*s.w,s.z+dz*s.h,null,probe);
      if(!q?.behind)return;
      if(color==='texture'&&!redEvidence(s.p,{...s.piece,
        indices:s.piece.indices.slice(probe.index,probe.index+3)},decode))return;
      return q;
    }
    const clear=[];
    for(const dx of [-.14,.14])for(const dz of [-.14,.14]){
      const q=sample(dx,dz);
      if(q)clear.push(q);
    }
    if(clear.length<3)return;
    return sample(-.05,0)||sample(.05,0)||sample(0,-.05)||sample(0,.05)||clear[0];
  }
  for(const s of lenses){
    if(work<=0)break;
    if(s.d>0){
      for(const r of reflectors){
        if(r.corner!==s.corner||!contains(s.b,r.x,r.z)||r.w>s.w*1.2||r.h>s.h*1.3||
           s.y<=r.y||s.y-r.y>.15*width)continue;
        if(r.bowl===undefined)r.bowl=bowl(r);
        if(!r.bowl||work<=0)continue;
        const entry=visible(s,r.x,r.z);
        if(!entry||entry.depth<=r.b[4]-.005)continue;
        // The bulb holder may obscure a narrow stripe at the centre of
        // a real dish. Its surrounding aperture still has to be open.
        let clear=0;
        for(const dx of [-.18,.18])for(const dz of [-.18,.18])
          if(visible(s,r.x+dx*r.w,r.z+dz*r.h,r))clear++;
        if(clear<3)continue;
        rows.push({...r,...entry,lensId:s.p.id,lensPiece:s.piece,lensBounds:s.b,reason:'optics',strong:true});
      }
    }else{
      if(s.w/s.h<.45||s.w/s.h>3.5)continue;
      const color=redEvidence(s.p,s.piece,decode);
      if(color===false)continue;
      const entry=rearEntry(s,color);
      if(!entry)continue;
      const near=(groups[s.corner]||[]).some(e=>e.q&&(!e.byRole||e.byRole==='taillight'||e.byRole==='brakelight')&&
        hypot(s.x-e.q[0],s.y-e.q[1],s.z-e.q[2])<1.6*s.diameter);
      if(!color&&(!near||!entry.behind||!Number.isInteger(s.p.imageIndex)))continue;
      rows.push({...s,...entry,reason:'lens',color,near,strong:!!color&&entry.behind});
    }
  }
  return rows;
}

// Rank paired modules, not vertex clouds. Coincident materials and a
// recessed backing behind the same aperture contribute a single site.
function paired(rows,state){
  const {cx,width}=state;
  const pool={lf:[],rf:[],lr:[],rr:[]};
  for(const r of rows.sort((a,b)=>Number(b.strong)-Number(a.strong)||b.diameter-a.diameter)){
    const list=pool[r.corner];
    if(list.length>=24||list.some(s=>hypot(s.x-r.x,s.z-r.z)<.32*max(s.diameter,r.diameter)))continue;
    list.push(r);
  }
  for(const key of corners){
    const other=pool[(key[0]==='l'?'r':'l')+key[1]];
    pool[key]=pool[key].filter(s=>other.some(o=>{
      const size=min(s.diameter,o.diameter);
      return size>.75*max(s.diameter,o.diameter)&&s.strong===o.strong&&
        hypot(s.x+o.x-2*cx,s.z-o.z)<max(width*.006,size*.17)&&abs(s.q[1]-o.q[1])<max(width*.01,size*.26);
    }));
  }
  return pool;
}
function result(list,state,decode){
  const best=list[0];
  if(!best)return;
  const neighbors=list.filter(p=>p.strong===best.strong&&p.diameter>=.75*best.diameter&&
    hypot(p.x-best.x,p.z-best.z)<2.8*best.diameter);
  const front=best.d>0;
  const strong=best.strong&&(front||best.near||neighbors.length>1||best.p.role==='车灯');
  const selected=front?[best]:neighbors.sort((a,b)=>b.z-a.z).slice(0,4);
  const sites=selected.map(p=>({
    id:p.p.id,link:p.p.link,q:p.q,diameter:p.diameter,...(p.lensId?{lensId:p.lensId}:{})
  }));
  const optic={...sites[0],confidence:strong?'high':'medium',reason:best.reason,sites,
    ...(best.color?{redEvidence:best.color}:{})};
  // Point-only previews and JSON reports need no tessellation or source data.
  let ready=false,value;
  return Object.defineProperty(optic,'fit',{get(){
    if(!ready){
      const red=(s,i)=>s.color==='tint'||s.color==='texture'&&
        !!redEvidence(s.p,{...s.piece,indices:s.piece.indices.slice(i,i+3)},decode);
      // Keep geometric centres for symmetry and pairing, but insert the
      // actual visible rear probe as the surface control whenever possible.
      const emitters=front?selected:selected.map(s=>({...s,x:s.q[0],z:s.q[2]}));
      value=fit(emitters,state.records,glass,red);
      ready=true;
    }
    return value;
  }});
}
function detect({parts,bounds,model},groups={},requested=corners,context){
  const want=new Set(requested),out={};
  const front=want.has('lf')||want.has('rf'),rear=want.has('lr')||want.has('rr');
  if(!front&&!rear||!parts?.length||!bounds||![0,1,2].every(i=>span(bounds,i)>0))return out;
  const state=scene(parts,bounds,front,rear,context);
  const decode=context?.decode??images(model),pool=paired(candidates(state,groups,decode),state);
  for(const key of corners)if(want.has(key)&&pool[key].length)out[key]=result(pool[key],state,decode);
  return out;
}
module.exports={detect};
