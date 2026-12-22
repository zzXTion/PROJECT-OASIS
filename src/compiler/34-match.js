// Compare the change of shape that fitting each chassis would require.
// Source distances stay in GLB units. Stock dimensions are in millimetres.
(() => {
  'use strict';
  const V=globalThis.VW, C=V.compiler;
  const positive=n=>Number.isFinite(n)&&n>0;
  function measure(model,p={}) {
    if(!model?.parts?.length || !model.bounds?.every(Number.isFinite)) return null;
    const frame=C.fitFrame(model,p.edits||{},{front:p.build?.front});
    const limits=frame.axes.map(axis=>{
      const i=Math.abs(axis)-1,b=model.bounds;
      return axis<0?[-b[i+3],-b[i]]:[b[i],b[i+3]];
    });
    const [width,length,height]=limits.map(([a,b])=>b-a);
    if(![width,length,height].every(positive)) return null;
    const dimensions=[length,width,height];
    if(frame.method==='wheels') {
      const {lf,rf,lr,rr}=frame.wheels;
      const front=(lf[1]+rf[1])/2, rear=(lr[1]+rr[1])/2;
      const wheels=[front-rear,rf[0]-lf[0],rr[0]-lr[0],limits[1][1]-front,rear-limits[1][0]];
      if(wheels.every(positive)) dimensions.push(...wheels);
    }
    return {method:dimensions.length===8?'wheels':'bounds',dimensions};
  }
  function difference(source,target) {
    const [length,width,height,base,front,rear,nose,tail]=source.dimensions;
    const [l,w,h,b,f,r,n,t]=target;
    // Mirror compiler landmarks: scale longitudinally and vertically by
    // wheelbase, laterally by mean track. Don't use the Phoenix fit scale.
    const anchored=source.method==='wheels';
    const y=anchored?b/base:l/length;
    const x=anchored?(f+r)/(front+rear):w/width;
    const stretch=x/y-1, rise=height*y/h-1;
    if(!anchored) return Math.hypot(stretch,rise)/Math.SQRT2;
    // Weighted RMS of relative differences. Weight both axle endpoints and
    // penalize lateral stretching even if all four wheels happen to align.
    // Express overhang errors relative to a quarter of the target length to
    // keep a tiny bumper or a very short overhang from dominating the fit.
    return Math.sqrt(.24*stretch**2 + .10*rise**2 +
      .13*(length*y/l-1)**2 + .14*(width*x/w-1)**2 +
      .10*((front*x/f-1)**2+(rear*x/r-1)**2) +
      .095*((4*(nose*y-n)/l)**2+(4*(tail*y-t)/l)**2));
  }
  function rank(model,p,inventory=V.vehicles.items) {
    let source=null;
    // The gallery remains usable for an incomplete project or an invalid
    // orientation. The fit step reports any underlying calibration errors.
    try { source=measure(model,p); } catch { }
    const inspect=source&&C.functionalIndex&&C.functionalSample?.(model,p);
    const rows=inventory.map(({id})=>{
      const available=p.route==='replace'?V.targetStatus(id).available:V.vise.supportsAddon(id);
      const d=Object.hasOwn(C.bodyIndex,id)?C.bodyIndex[id]:null;
      const dimensions=Array.isArray(d) && d.every(positive) &&
        (d.length===3 || d.length===8 && Math.abs(d[0]-d[3]-d[6]-d[7])<=3)?d:null;
      // Multi-axle and unpowered vehicles have trustworthy drawable bounds,
      // but they cannot take part in a four-wheel alignment comparison.
      const fourWheels=dimensions?.length===8;
      const bodyHeight=dimensions?.length===3||C.bodyFloor.includes(id);
      const error=source&&fourWheels?difference(source,dimensions):null;
      const bodyError=source&&dimensions&&!fourWheels?difference({...source,method:'bounds'},dimensions):null;
      const fit=available&&fourWheels&&inspect?inspect(id,source,dimensions):null;
      return {id,available,dimensions,fourWheels,bodyHeight,fit,bodyError:Number.isFinite(bodyError)?bodyError:null,error:Number.isFinite(error)?error:null};
    });
    rows.sort((a,b)=>Number(b.available)-Number(a.available) ||
      (b.dimensions?.length||0)-(a.dimensions?.length||0) ||
      (a.error??a.bodyError??Infinity)+(a.fit?.penalty||0)-((b.error??b.bodyError??Infinity)+(b.fit?.penalty||0)));
    const byId=new Map(rows.map((row,i)=>[row.id,{...row,order:i}]));
    const usable=rows.filter(r=>r.available);
    const total=rows.filter(r=>r.dimensions).length, full=rows.filter(r=>r.fourWheels).length;
    return {source,rows,byId,total,full,bodyOnly:total-full,
      available:usable.length,measured:usable.filter(r=>r.fourWheels).length};
  }
  C.match={measure,rank};
})();
