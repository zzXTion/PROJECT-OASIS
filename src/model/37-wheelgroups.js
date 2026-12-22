// Find wheel envelopes in the longitudinal/vertical plane, then attach complete
// islands. A part or material can span all four wheels and the vehicle body.
(()=>{
  'use strict';
  const M=globalThis.VW.model;
  const corner=i=>(i.c[0]<0?'l':'r')+(i.c[1]>0?'f':'r');
  const label=p=>p.role==='车轮'||
    /wheel|t[iy]re|(?:^|[\s_-])rim(?:s|[ _-]|$)|caliper|rotor|轮毂|轮胎|车轮|卡钳|刹车盘/i.test(p.name);
  const fixed=p=>/steer|fender|wheel[ _-]?(?:arch|house|well)|control[ _-]?arm|suspension|mudguard|方向盘|翼子板|轮拱|悬挂|悬架/i.test(p.name);
  function bounds(rows){
    if(rows.length===1)return rows[0].b;
    const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
    for(const i of rows)for(let j=0;j<3;j++){
      b[j]=Math.min(b[j],i.b[j]);b[j+3]=Math.max(b[j+3],i.b[j+3]);
    }
    return b;
  }
  // The normalised vehicle axes have different scales. Test circularity in
  // source units. A box with square bounds, or a semicircular arch, fails the
  // radius or sector test. The angular test works on low-poly models as well.
  function circle(rows,{dim:[w,l,h],point}){
    const b=bounds(rows),dy=(b[4]-b[1])*l,dz=(b[5]-b[2])*h,r=(dy+dz)/4;
    const x=(b[0]+b[3])/2,y=(b[1]+b[4])/2,z=(b[2]+b[5])/2;
    if(Math.abs(x)<.22||Math.abs(y)<.13||z>.04||r<.085*w||r>.34*w||
      Math.abs(dy-dz)>.32*r||(b[3]-b[0])*w>1.8*r||(b[2]+.5)*h>.48*r)return;
    const bins=new Uint8Array(16);
    let count=0;
    for(const i of rows){
      const ix=i.part.indices;
      for(const face of i.faces)for(let k=0;k<3;k++){
        const p=point(i.part,ix[3*face+k]),u=(p[1]-y)*l/r,v=(p[2]-z)*h/r,q=u*u+v*v;
        if(q>1.19)return;
        if(q>.75&&count<16){
          const j=Math.round(Math.atan2(v,u)*8/Math.PI)&15;
          if(!bins[j]){bins[j]=1;count++;}
        }
      }
    }
    if(count<7)return;
    for(let j=0;j<16;j++)if(!bins[j]&&!bins[(j+1)&15]&&!bins[(j+2)&15])return;
    return {rows,b,x,y,z,r};
  }
  // Last resort for a tread split into many blocks within a body material.
  // Estimate the contact patch from the lowest pieces. A circle tangent to
  // that plane through a piece at (u,v) has radius (u²+v²)/(2v). Only use
  // peaks as proposals, and repeat the full angular and vertex tests.
  function fragmented(rows,[w,l,h],check){
    if(rows.length<8)return;
    let floor=Infinity,low=Infinity,high=-Infinity;
    for(const i of rows)floor=Math.min(floor,i.b[2]);
    for(const i of rows)if((i.b[2]-floor)*h<.012*w){
      low=Math.min(low,i.b[1]);high=Math.max(high,i.b[4]);
    }
    const y=(low+high)/2,buckets=new Map(),contact=[];
    for(const i of rows){
      const u=(i.c[1]-y)*l,v=(i.c[2]-floor)*h;
      if(v<.015*w){contact.push(i);continue;}
      const k=Math.round((u*u+v*v)/(2*v*w)*100);
      if(k<8||k>34)continue;
      if(!buckets.has(k))buckets.set(k,[]);
      buckets.get(k).push(i);
    }
    for(const [k,group] of [...buckets].sort((a,b)=>b[1].length-a[1].length).slice(0,3)){
      const ring=group.concat(contact,buckets.get(k-1)||[],buckets.get(k+1)||[]);
      if(ring.length>=7)check(ring);
    }
  }
  function candidates(items,options){
    const byPart=new Map(),rings=[];
    const check=rows=>{const ring=circle(rows,options);if(ring)rings.push(ring)};
    for(const i of items){
      check([i]);
      if(!byPart.has(i.part))byPart.set(i.part,[]);
      byPart.get(i.part).push(i);
    }
    // Aggregate only when no complete tyre is near the ground. A stray
    // detail sharing a material must not enlarge an already complete wheel.
    const grounded=()=>rings.some(p=>(p.b[2]+.5)*options.dim[2]<.12*p.r);
    if(!grounded())for(const rows of byPart.values())if(rows.length>1)check(rows);
    if(!grounded()&&byPart.size>1)check(items);
    if(!grounded())fragmented(items,options.dim,check);
    return rings.sort((a,b)=>b.r-a.r);
  }
  function attach(result,items,rings,hub,{dim:[w,l,h],point}){
    const {r,y,z}=hub;
    const sources=new Set();
    let lo=hub.b[0],hi=hub.b[3];
    // Coaxial rings establish the true section width even with a separate cap.
    for(const ring of rings){
      if(Math.hypot((ring.y-y)*l,(ring.z-z)*h)>.12*r||ring.r<.64*r||
        Math.abs(ring.x-hub.x)*w>.94*r||ring.r>1.04*r)continue;
      lo=Math.min(lo,ring.b[0]);hi=Math.max(hi,ring.b[3]);
      for(const i of ring.rows)sources.add(i.part);
    }
    const side=Math.sign(hub.x),middle=(lo+hi)/2,span=Math.max((hi-lo)/2,.17*r/w);
    function within(i){
      // A single verified low-poly tyre can extend beyond its box radius.
      if(hub.rows.length===1&&hub.rows[0]===i)return true;
      const b=i.b,known=label(i.part),group=sources.has(i.part);
      if(Math.abs(i.c[0]-middle)+i.d[0]/2>span+(known ? .18 : .11)*r/w)return false;
      // Unrelated suspension and chassis detail can lie inside the tyre.
      // Accept unlabelled details on the rim face or from a wheel source.
      if(!known&&!group&&side*(i.c[0]-middle)<.04*r/w)return false;
      const d=Math.max(y-b[1],b[4]-y)*l,e=Math.max(z-b[2],b[5]-z)*h;
      const limit=(known||group?1.035:1.005)*r;
      if(d>limit||e>limit)return false;
      if(d*d+e*e<=limit*limit)return true;
      for(const face of i.faces)for(let k=0;k<3;k++){
        const p=point(i.part,i.part.indices[3*face+k]);
        if(((p[1]-y)*l)**2+((p[2]-z)*h)**2>limit*limit)return false;
      }
      return true;
    }
    for(const i of items)if(within(i))result.set(i,'wheel_'+corner(i));
  }
  M.wheelGroups=function wheelGroups(items,options){
    const result=new Map(),groups={lf:[],rf:[],lr:[],rr:[]};
    for(const i of items){
      const b=i.b;
      if(b[0]*b[3]>0&&b[1]*b[4]>0&&Math.abs(i.c[0])>=.12&&Math.abs(i.c[1])>=.1&&!fixed(i.part))
        groups[corner(i)].push(i);
    }
    const [w,l,h]=options.dim;
    for(const axle of ['f','r']){
      const left=groups['l'+axle],right=groups['r'+axle];
      const a=candidates(left,options),b=candidates(right,options);
      // Use paired tyre circles, not isolated round badges or spare wheels.
      const matches=b.slice(0,32);
      for(const p of a.slice(0,32)){
        const q=matches.find(q=>Math.abs(p.r-q.r)<.18*p.r&&Math.abs(p.x+q.x)*w<.55*p.r&&
          Math.abs(p.y-q.y)*l<.24*p.r&&Math.abs(p.z-q.z)*h<.2*p.r);
        if(!q)continue;
        attach(result,left,a,p,options);attach(result,right,b,q,options);
        break;
      }
    }
    return result;
  };
})();
