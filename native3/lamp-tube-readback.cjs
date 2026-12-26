'use strict';
const assert=require('node:assert/strict'),V=require('./workshop.cjs');
const diode=require('./diode-strip.cjs');
const led=require('./lamp-led.cjs');
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const vertex=(v,i)=>[v[3*i],-v[3*i+2],v[3*i+1]];
function projection(a,b,c,axis){
  const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2];
  return 5e5*((y*w-z*v)*axis[0]+(z*u-x*w)*axis[1]+(x*v-y*u)*axis[2]);
}
function area(v,ids){
  let sum=0;
  for(let i=0;i<ids.length;i+=3){
    const a=vertex(v,ids[i]),b=vertex(v,ids[i+1]),c=vertex(v,ids[i+2]);
    const d=b.map((x,k)=>x-a[k]),e=c.map((x,k)=>x-a[k]);
    sum+=5e5*Math.hypot(d[1]*e[2]-d[2]*e[1],d[2]*e[0]-d[0]*e[2],d[0]*e[1]-d[1]*e[0]);
  }
  return sum;
}
// A paired annulus has no vertex on its medial curve. Recover the midpoint
// from two distinct wall vertices carrying the same catalogue address.
function error(points,target,paired){
  let best=Infinity;
  for(let i=0;i<points.length;i++){
    const p=points[i];
    if(!paired)best=Math.min(best,distance(p,target));
    else for(let j=0;j<i;j++){
      if(distance(p,points[j])<1e-5)continue;
      best=Math.min(best,distance(p.map((x,k)=>(x+points[j][k])*.5),target));
    }
  }
  return best;
}
// Stations split a wall edge even when the unmodified floor or the curved
// cover has no vertex there. Test the actual decoded triangle segments,
// including those at T junctions, instead of comparing vertex sets.
function edgeIndex(edges){
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const {a,b} of edges)for(let k=0;k<3;k++){
    lo[k]=Math.min(lo[k],a[k],b[k]);hi[k]=Math.max(hi[k],a[k],b[k]);
  }
  const box={lo,hi};
  if(edges.length<=16)return {...box,edges};
  const span=hi.map((v,k)=>v-lo[k]),k=span.indexOf(Math.max(...span)),mid=edges.length>>>1;
  edges.sort((p,q)=>p.a[k]+p.b[k]-q.a[k]-q.b[k]);
  return {...box,left:edgeIndex(edges.slice(0,mid)),right:edgeIndex(edges.slice(mid))};
}
function gap2(tree,p,best){
  for(let k=0;k<3;k++){
    const d=Math.max(0,tree.lo[k]-p[k],p[k]-tree.hi[k]);
    if(d*d>=best)return best;
  }
  if(!tree.edges)return gap2(tree.right,p,gap2(tree.left,p,best));
  for(const {a,b} of tree.edges){
    const x=p[0]-a[0],y=p[1]-a[1],z=p[2]-a[2];
    const u=b[0]-a[0],v=b[1]-a[1],w=b[2]-a[2],l=u*u+v*v+w*w;
    const t=l?Math.max(0,Math.min(1,(u*x+v*y+w*z)/l)):0;
    best=Math.min(best,(x-t*u)**2+(y-t*v)**2+(z-t*w)**2);
  }
  return best;
}
function rimGap(edges,points){
  const tree=edgeIndex(edges);
  let max=0;
  for(const p of points)max=Math.max(max,gap2(tree,p,1e-6));
  return Math.sqrt(max);
}
function contact(tube,gpu,f,pos,ids,floor,cover){
  const {surfaces,rims,r,name}=tube;
  if(floor||cover){
    const list=surfaces[cover?1:0];
    for(let i=0;i<ids.length;i+=3){
      const a=vertex(pos,ids[i]),b=vertex(pos,ids[i+1]),c=vertex(pos,ids[i+2]);
      list.push({a,b},{a:b,b:c},{a:c,b:a});
    }
    return;
  }
  const uv=id=>gpu.getUint32(f[3].offset+4*id,true);
  const seen=new Set();
  for(let i=0;i<ids.length;i+=3){
    if(r.openingAxis){
      const area=projection(vertex(pos,ids[i]),vertex(pos,ids[i+1]),vertex(pos,ids[i+2]),r.openingAxis);
      tube.projected+=area;
    }
    let err=Infinity;
    for(let j=0;j<3;j++){
      const a=ids[i+j],b=ids[i+(j+1)%3],u=uv(a),v=uv(b);
      if(!seen.has(a)){
        const h=u>>>16;
        const high=r.openingAxis?580:8192;
        assert(h===(r.openingAxis?415:0)||h===high,'invalid lamp wall height '+name);
        rims[h===high?1:0].push(vertex(pos,a));seen.add(a);
      }
      if((u&65535)===(v&65535)&&u!==v){
        const p=vertex(pos,a),q=vertex(pos,b);
        // Earlier 1.1.0 tubes have straight walls. On a splayed channel
        // depth is the axial separation, not the length of a slanted edge.
        const depth=r.openingAxis?Math.abs(r.openingAxis.reduce((s,x,k)=>s+x*(q[k]-p[k]),0)):distance(p,q);
        err=Math.min(err,Math.abs(depth-r.depthMm*.001));
      }
    }
    tube.depthError=Math.max(err,tube.depthError);
  }
}
// All draws of a tube are checked together because a large surface may
// span multiple vertex buffers. This works on a reopened report without
// any of the transient source meshes or the builder's draw list.
function inspect(gpu,draws,bones,lamps,targets,level,layer){
  const tubes=new Map(),consumed=new Set(),coverage={};
  let faces=0,lensFaces=0,textured=0;
  for(const [bone,map] of targets){
    const name=bones[bone].name,r=lamps.ribbon?.[name];
    if(r?.emitter!=='tube')continue;
    const points=lamps.points[name],meta=lamps.strips?.[name]??lamps.areas?.[name];
    assert(meta&&meta.stations===points.length&&r.mode==='strip','invalid lamp tube binding '+name);
    const stat=coverage[name]={faces:0,areaMm2:0,wallFaces:0,coverFaces:0,maxSpan:0};
    const pathOf=[];
    for(const path of r.paths){
      assert(path.start===pathOf.length&&Number.isInteger(path.count)&&path.count>=3&&
        path.start+path.count<=map.size,'invalid lamp tube ranges '+name);
      for(let i=0;i<path.count;i++)pathOf.push(path);
    }
    assert(pathOf.length===map.size,'incomplete lamp tube ranges '+name);
    tubes.set(bone,{map,name,r,meta,stat,points,pathOf,hits:points.map(()=>[]),links:new Set(),
      surfaces:[[],[]],rims:[[],[]],depthError:0,projected:0});
  }
  if(!tubes.size)return;
  const materials=diode.slotsIn(draws,lamps,level);
  const base=level?level==='base':!materials.dynamic&&!materials.led&&!draws.some(d=>d.effect===0x03b27476);
  const reduced=base||layer>0;
  for(const draw of draws){
    const {vb,shader,effect}=draw,f=vb.fields;
    const joint=gpu.getUint16(f[8].offset,true),cover=bones[joint]?.lampLens;
    const tube=tubes.get(cover?bones[joint].parent:joint);
    if(!tube)continue;
    const {map,name,stat,meta,pathOf,hits,links}=tube;
    consumed.add(draw);
    V.compiler._drawable.verifyClusters(gpu,draw,joint);
    const ids=V.native.fragment.indices(gpu,draw),n=ids.length/3;
    assert(f[8]?.width===2&&f[17]?.width===8&&f[3]?.width===4,'missing lamp tube channels '+name);
    const pos=V.native._preview.geometry(gpu,vb).positions;
    // On the base tier floor and wall both use shader 1. sections() places
    // the preserved floor first and emits the walls as a separate section.
    const controlled=tube.r.controlledFloor&&(base||!diode.separateFloor(tube.r));
    const floor=!cover&&(base||controlled?stat.faces<meta.faces:effect===diode.effect||effect===led.effect);
    contact(tube,gpu,f,pos,ids,floor,cover);
    if(cover){
      assert(bones[joint].name===lamps.lenses?.[name]&&shader===materials.cover&&effect===0x389206d1,
        'wrong lamp tube cover material '+name);
      stat.coverFaces+=n;lensFaces+=n;
    }else{
      faces+=n;
      assert(f[4]?.width===4&&f[4].format===40,'missing lamp tube UV '+name);
      if(floor){
        stat.material=effect.toString(16).padStart(8,'0');
        stat.faces+=n;stat.areaMm2+=area(pos,ids);
        assert(stat.faces<=meta.faces,'lamp tube floor overflow '+name);
      }else{
        stat.wallMaterial=effect.toString(16).padStart(8,'0');
        stat.wallFaces+=n;
      }
      if(floor&&!base&&!controlled){
        const lit=tube.r.ledFloor;
        assert(effect===(lit?led.effect:diode.effect)&&shader===(lit?materials.ledIndex:materials.dynamicIndex)&&
          !f[15]&&!f[13],'wrong lamp tube floor material '+name);
        if(lit){
          assert(lamps.drlSurface==='led'&&/^drlight_[lr]f$/.test(name),'unexpected emissive lamp floor');
          led.verifyDraw(gpu,vb);
        }
      }else{
        assert(effect===(reduced?0x476ac73a:0x03b27476)&&shader===(reduced?1:2)&&
          f[15]?.width===4&&f[15].format===40&&f[13]?.width===4,'wrong addressed lamp tube material '+name);
      }
    }
    const slots=[];
    for(const id of ids){
      assert.equal(gpu.getUint16(f[8].offset+2*id,true),joint,'wrong lamp tube joint '+name);
      if(cover)continue;
      const word=ch=>gpu.getUint32(f[ch].offset+4*id,true);
      if(word(3))textured++;
      if(floor&&!base&&!controlled){
        assert(tube.r.ledFloor?word(1)===0xffffffff&&word(12)===0xffffffff:diode.validMask(name,word(1),word(12)),
          'wrong lamp tube floor color mask '+name);
        continue;
      }
      if(floor&&controlled){
        const u=word(3)&65535,v=word(3)>>>16,x=word(4)&65535,y=word(4)>>>16;
        assert(lamps.drlSurface==='switched'&&!tube.r.ledFloor&&u>=2476&&u<=7688&&v>=449&&v<=552&&
          x>=512&&x<=514&&y>=7953&&y<=7958,'invalid switched lamp chart '+name);
      }else if(!floor&&tube.r.openingAxis){
        const s=word(3)&65535,t=word(4)&65535;
        assert(s>=123&&s<=8106&&Math.abs(t-6707-447*(s-123)/7983)<.54&&
          (word(4)>>>16)===((word(3)>>>16)===415?7521:7541)&&word(14)===0x20000000,
          'invalid lamp wall texture chart '+name);
      }else if(lamps.surfaceUV==='mapped')assert.equal(word(3),word(4),'mapped lamp tube UV changed '+name);
      const p=f[15].offset+4*id,u=gpu.getInt16(p,true),slot=Math.floor(u*map.size/8192);
      assert(map.has(u)&&gpu.getInt16(p+2,true)===8192&&word(1)===0x0b000000&&
        word(12)===0x3f808000&&word(13)>>>24===2,'invalid lamp tube address or selector '+name);
      slots.push(slot);
      if(!floor&&word(3)>>>16===(tube.r.openingAxis?415:0)){
        const q=vertex(pos,id),list=hits[slot];
        if(!list.some(p=>distance(p,q)<1e-6))list.push(q);
      }
    }
    for(let i=0;i<slots.length;i+=3){
      const lo=Math.min(slots[i],slots[i+1],slots[i+2]),hi=Math.max(slots[i],slots[i+1],slots[i+2]);
      assert(hi-lo<=1&&pathOf[lo]===pathOf[hi],'nonlocal lamp tube address '+name);
      if(!floor){
        stat.maxSpan=Math.max(stat.maxSpan,hi-lo);
        if(hi!==lo)links.add(lo);
      }
    }
  }
  for(const {name,stat,meta,r,points,pathOf,hits,links,surfaces,rims,depthError,projected} of tubes.values()){
    assert(stat.faces===meta.faces&&Math.abs(stat.areaMm2-meta.areaMm2)<=Math.max(3,.02*meta.areaMm2),
      'lamp tube floor area changed '+name);
    assert(stat.wallFaces===r.wallFaces&&stat.wallFaces>0&&stat.coverFaces===r.coverFaces&&
      !!stat.coverFaces===!!lamps.lenses?.[name],'incomplete lamp tube walls or cover '+name);
    // Each surface is independently compressed with up to 0.14 mm error.
    assert(depthError<.00028,'wrong lamp cavity depth '+name);
    if(r.openingAxis){
      assert(projected>0,'lamp walls invisible from opening '+name);
      stat.wallProjectionMm2=Math.round(projected*1000)/1000;
    }
    const rimError=Math.max(rimGap(surfaces[0],rims[0]),stat.coverFaces?rimGap(surfaces[1],rims[1]):0);
    assert(rimError<.00028,'open lamp cavity rim '+name);
    stat.maxDepthErrorMm=Math.round(1e6*depthError)/1000;
    stat.maxRimErrorMm=Math.round(1e6*rimError)/1000;
    let max=0;
    for(let i=0;i<points.length;i++){
      const path=pathOf[i];
      if(i+1<path.start+path.count)assert(links.has(i),'missing lamp tube interval '+name);
      const e=error(hits[i],points[i],path.kind==='middle');
      assert(e<=.00014,'missing lamp tube station '+name+' #'+i);
      max=Math.max(max,e);
    }
    stat.maxStationErrorMm=Math.round(max*1e6)/1000;
    stat.areaMm2=Math.round(stat.areaMm2);
    assert.equal(stat.maxSpan,r.maxSpan,'lamp tube span changed '+name);
  }
  return {consumed,coverage,faces,lensFaces,textured};
}
module.exports={inspect};
