// The source frame is shared with authoring tools and saved anchors. Always
// measure the surviving parts in that frame, even after hiding an extremity.
(()=>{
  'use strict';
  const axes=[0,1,2];
  const spans=b=>axes.map(i=>b[i+3]-b[i]);
  const minScale=.000001;

  // Infer a unit only if all three dimensions agree on a conventional vehicle.
  // In particular a long bus, an outlying vertex or a flat sheet must not be
  // shrunk on import just because the longest axis exceeds eight metres.
  function unit(bounds){
    const [x,y,z]=spans(bounds),length=Math.max(x,z),width=Math.min(x,z);
    if(!(length>=width*1.3&&length<=width*4.2&&y<=width*1.85))return;
    return [1,.01,.001,.1,10,100,1000].find(s=>
      length*s>=2.3&&length*s<=7.95&&width*s>=1.1&&width*s<=3.1&&y*s>=.75&&y*s<=3.9);
  }
  function issue(box){
    const d=spans(box);
    if(box.some(n=>Math.abs(n)>4))return d.some(n=>n>8)?'large':'offset';
    if(d.some(n=>n<=.1))return 'small';
    return '';
  }
  function measure(model,scale,edits={}){
    if(!(scale>0&&scale<=1000))return {issue:'scale'};
    const center=axes.map(i=>(model.bounds[i]+model.bounds[i+3])/2);
    // Axle edits are fixed distances in metres. Only source geometry scales.
    let fit=1000;
    function project(s){
      const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
      for(const part of model.parts){
        const e=edits[part.id];
        if(e?.hidden||e?.noPlate)continue;
        for(let j=0;j<6;j++){
          const i=j%3,p=part.bounds[j]-center[i],move=(e?.offset?.[i]||0)*scale;
          const point=Math.fround(p*s+move);
          box[j]=j<3?Math.min(box[j],point):Math.max(box[j],point);
          if(p&&s===scale)fit=Math.min(fit,(3.99-Math.sign(p)*move)/Math.abs(p));
        }
      }
      return box;
    }
    const box=project(scale),dimensions=spans(box),problem=issue(box);
    const offset=axes.some(i=>Math.abs(box[i]+box[i+3])>dimensions[i]*.5);
    const result={dimensions,issue:problem,offset};
    if(!problem||problem==='offset'||offset)return result;
    const preferred=unit(model.bounds);
    function offer(s,fit){
      if(!(s>=minScale&&s<=1000&&s!==scale))return false;
      const next=project(s);
      if(issue(next))return false;
      result.offer={scale:s,dimensions:spans(next),fit};
      return true;
    }
    if(!offer(preferred,false)&&problem==='large'&&fit<scale)offer(Math.floor(fit*1e9)/1e9,true);
    return result;
  }
  globalThis.VW.model.vehicleSize={unit,issue,measure,minScale};
})();
