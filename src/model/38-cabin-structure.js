// Recover a cabin inside a primitive shared with the outer body. The
// connected face sets come from the existing GLB index. All comparisons are
// in vehicle coordinates, with actual proportions restored for circularity.
(()=>{
  'use strict';
  const M=globalThis.VW.model;
  const overlap=(a,b,k)=>Math.min(a.b[k+3],b.b[k+3])-Math.max(a.b[k],b.b[k]);
  // A filled disc can have every vertex on its perimeter. Test projected
  // triangle interiors at multiple positions in the proposed opening too.
  const probes=Array.from({length:8},(_,k)=>[.42*Math.cos(k*Math.PI/4),.42*Math.sin(k*Math.PI/4)]);
  function covered(a,b,c){
    const u=b[0]-a[0],v=b[1]-a[1],s=c[0]-a[0],t=c[1]-a[1],det=u*t-v*s;
    if(Math.abs(det)<1e-10)return 0;
    let mask=0;
    for(let k=0;k<probes.length;k++){
      const x=probes[k][0]-a[0],z=probes[k][1]-a[1];
      const i=(x*t-z*s)/det,j=(z*u-x*v)/det;
      if(i>=-1e-7&&j>=-1e-7&&i+j<=1+1e-7)mask|=1<<k;
    }
    return mask;
  }
  // Check the hole as well as the rim. A disc, gauge, or roughly circular
  // bounding box doesn't provide this evidence. Ignore vertex duplication.
  function annulus(p,{point,dim}){
    const [w,d,h]=p.d.map((v,i)=>v*dim[i]);
    if(!point||w<.10*dim[0]||w>.32*dim[0]||h<.66*w||h>1.16*w||d>.72*w)return false;
    const bins=new Uint8Array(16);
    let total=0,hole=0,ring=0,mask=0,chords=0;
    for(let i=0;i<p.faces.length;i+=Math.ceil(p.faces.length/768)){
      const triangle=[];
      for(let j=0;j<3;j++){
        const v=point(p.part,p.part.indices[3*p.faces[i]+j]);
        const x=2*(v[0]-p.c[0])/p.d[0],z=2*(v[2]-p.c[2])/p.d[2],r=Math.hypot(x,z);
        triangle.push([x,z]);
        total++;
        if(r<.58)hole++;
        if(r>.74&&r<1.10){
          bins[Math.floor((Math.atan2(z,x)/Math.PI+1)*8)%16]=1;ring++;
        }
      }
      mask|=covered(...triangle);
      // Long fan triangles may be thinner than the spacing of the probes
      // on a dense mesh. Their chords still cross the central opening.
      for(let j=0;j<3;j++){
        const a=triangle[j],b=triangle[(j+1)%3];
        if(Math.hypot(a[0]+b[0],a[1]+b[1])<2*.58)chords++;
      }
    }
    const blocked=probes.reduce((n,_,k)=>n+((mask>>k)&1),0);
    return blocked<6&&total>0&&hole<.12*total&&chords<.12*total&&ring>.68*total&&bins.reduce((a,b)=>a+b)>=14;
  }
  // Seat pans have a back rising from their rear edge. Accept both bucket
  // seats and a single bench. A steering rim in front verifies the row.
  function chairs(items){
    const backs=items.filter(({d:[w,l,h]})=>w>.12&&h>.14&&l<.115&&l<h*.46);
    const pans=items.filter(({d:[w,l,h]})=>w>.12&&l>.055&&l<.21&&h>.012&&h<.21);
    if(backs.length*pans.length>65536)return [];
    const out=[];
    for(const pan of pans){
      const candidates=backs.filter(b=>b!==pan&&b.c[1]<pan.c[1]&&
        overlap(b,pan,0)>.68*Math.max(b.d[0],pan.d[0])&&
        Math.abs(b.c[1]-pan.b[1])<.045&&Math.abs(b.b[2]-pan.b[5])<.09&&
        b.b[5]>pan.b[5]+.11&&b.c[2]>pan.c[2]);
      if(candidates.length===1)out.push({pan,back:candidates[0]});
    }
    return out;
  }
  // A sloped rear screen is sometimes exported with one interior surround
  // in the same batch as the dashboard and seats. A rear shelf under it can
  // then stretch the whole batch outside the cabin. Require matching rails,
  // a second cabin component and an opaque, non-painted source. Never attach
  // a candidate on the outer side of the pane to the interior.
  function screenLining(items,options,assigned,details,spec,result){
    const panes=items.filter(i=>details.get(i)==='glass'&&i.c[1]<-.15&&i.c[2]>.09&&
      Math.abs(i.c[0])<.05&&i.d[0]>.36&&i.d[1]>.08&&i.d[1]<.32&&i.d[2]>.1);
    if(!panes.length||panes.length>4)return;
    const mixed=new Set(items.filter(i=>!assigned.has(i)&&details.get(i)==='body'&&
      Math.abs(i.c[0])<.32&&i.b[1]>-.2&&i.b[4]<.22&&i.d[2]<.49&&i.n>=12).map(i=>i.part));
    const candidates=items.filter(i=>mixed.has(i.part)&&details.get(i)==='body'&&!assigned.has(i)&&
      !spec.bindings?.[i.part.id]&&!options.panelLocked?.(i.part)&&!options.linerCuts?.has(i.part)&&
      i.part.role==='车身'&&!i.part.paintable&&i.part.alphaMode==='OPAQUE'&&
      !/roof|spoiler|wing|wiper|aerial|antenna|defrost|雨刷|天线|尾翼|车顶/i.test(i.part.name+' '+i.part.material));
    for(const g of panes){
      const under=i=>i.b[0]>=g.b[0]-.008&&i.b[3]<=g.b[3]+.008&&
        i.b[1]>=g.b[1]-.008&&i.b[4]<=g.b[4]+.008&&i.b[2]>=g.b[2]-.08&&i.b[5]<=g.b[5]+.008&&
        i.c[2]<=g.b[2]+g.d[2]*(i.c[1]-g.b[1])/g.d[1]+.012;
      const frame=candidates.filter(i=>under(i)&&i.d[0]>=.94*g.d[0]&&i.d[1]>=.90*g.d[1]&&
        i.d[2]>.48*g.d[2]&&i.b[5]<g.b[5]-.01&&Number.isInteger(i.part.materialIndex));
      if(frame.length!==1)continue;
      for(const i of candidates)if(i.part.materialIndex===frame[0].part.materialIndex&&under(i))
        result.set(i,'interior');
    }
  }
  function recover(items,options,assigned,details,spec){
    const result=new Map(),candidates=new Map();
    if(!options.point||!options.dim)return result;
    screenLining(items,options,assigned,details,spec,result);
    const estimate=details.estimatedSteering;
    // Explicit controls have priority over any competing geometric guess.
    if(!estimate&&items.some(p=>details.get(p)==='steering'))return result;
    for(const p of items){
      const src=p.part;
      if(assigned.has(p)||!['车身','其他'].includes(src.role)||src.alphaMode==='BLEND'||
         spec.bindings?.[src.id]||spec.paintParts&&Object.hasOwn(spec.paintParts,src.id)||
         options.linerCuts?.has(src)||!p.faces?.length||!src.indices)continue;
      const k=estimate?.prior.get(p)??details.get(p);
      if(k&&k!=='body')continue;
      if(!candidates.has(src))candidates.set(src,[]);
      candidates.get(src).push(p);
    }
    for(const list of candidates.values()){
      // Never classify a complete cabin by this rule unless a disjoint
      // exterior is present on the same source primitive.
      if(!list.some(({d})=>d[0]>.60&&d[1]>.52))continue;
      const middle=list.filter(({b,d})=>b[0]>-.405&&b[3]<.405&&b[1]>-.34&&b[4]<.31&&
        b[2]>-.32&&b[5]<.49&&d[1]<.30);
      const seats=chairs(middle);
      if(!seats.length||seats.length>12)continue;
      const inFront=p=>seats.some(({pan,back})=>p.c[0]>pan.b[0]-.03&&p.c[0]<pan.b[3]+.03&&
        p.c[1]>pan.c[1]&&p.c[1]<pan.b[4]+.19&&p.c[2]>pan.c[2]&&p.c[2]<back.b[5]+.11);
      // Recheck the older box heuristic only when the same unlabelled
      // primitive contains a shell, a seat row and the estimated control.
      // A rejected solid disc must not retain that provisional binding.
      if(estimate&&(!middle.includes(estimate.wheel)||!inFront(estimate.wheel)))continue;
      const steering=middle.filter(p=>inFront(p)&&annulus(p,options));
      if(estimate&&(steering.length!==1||steering[0]!==estimate.wheel)){
        for(const [item,key] of estimate.prior)details.set(item,key);
      }
      if(steering.length!==1)continue;
      const rim=steering[0],side=Math.sign(rim.c[0]);
      const inside=middle.filter(p=>p!==rim&&p.b[0]>=rim.b[0]-.004&&p.b[3]<=rim.b[3]+.004&&
        p.b[2]>=rim.b[2]-.008&&p.b[5]<=rim.b[5]+.008&&overlap(rim,p,1)>=0);
      const hub=inside.find(p=>Math.abs(p.c[0]-rim.c[0])<.1*rim.d[0]&&
        Math.abs(p.c[2]-rim.c[2])<.1*rim.d[2]&&p.d[0]<.64*rim.d[0]&&p.d[0]>.1*rim.d[0]);
      if(!hub)continue;
      // A verified rim can own separately authored controls. Repartition
      // only this mixed primitive, leaving the other control bindings alone.
      if(estimate&&estimate.wheel===rim)for(const [item,key] of estimate.prior){
        if(item.part===rim.part)details.set(item,key);
      }
      const supported=seats.filter(({pan})=>pan.c[1]<rim.c[1]&&rim.c[1]-pan.c[1]<.38);
      for(const {pan,back} of supported){
        result.set(pan,'interior');result.set(back,'interior');
      }
      // Do not attach a shaft to the rotating hub. Retain a stationary
      // interior group on the opposite side of a user-selected driving side.
      const active=!side||side===(options.rightHandDrive?1:-1);
      result.set(rim,active?'steering':'interior');
      for(const p of inside){
        const moving=p.b[1]>=rim.b[1]-.008&&p.b[4]<=rim.b[4]+.008;
        result.set(p,moving&&active?'steering':'interior');
      }
      for(const p of middle)if(!result.has(p)&&p.d[0]>.4&&p.d[1]<.15&&p.d[2]<.32&&
        p.b[0]<rim.c[0]&&p.b[3]>rim.c[0]&&p.c[1]>rim.c[1]&&p.b[1]<rim.b[4]+.10&&
        overlap(p,rim,2)>0&&p.c[2]<rim.b[5])result.set(p,'interior');
    }
    return result;
  }
  M.cabinStructure=recover;
})();
