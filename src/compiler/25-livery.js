// The guide provides a fitted projection for all tiers. Keep the standalone
// low-level writer usable without an original car or calibration.
(() => {
  'use strict';
  const V=globalThis.VW, mesh=V.compiler._drawable;
  const body=new Set(['车身','车门','前盖','后盖','后视镜']);
  function eligible(draw,part) {
    if(!draw.channels.includes(14) || !body.has(part.role)) return false;
    // An explicit false (e.g. carbon trim assigned to the body) takes priority.
    return part.paintable===true || (part.paintable==null && part.role==='车身');
  }
  function coordinate(d) {
    // Keep the center linear. Roll oversized spoilers / mirrors gently into
    // the remaining space with a 1% texture gutter, avoiding a hard UV clamp.
    const a=Math.abs(d);
    const x=a<=.455?a:.455+.035*(1-Math.exp((.455-a)/.035));
    return .5+Math.sign(d)*x;
  }
  function project(part,wide) {
    const p=part.positions;
    const uv=new Float32Array(p.length/3*2);
    for(let j=0,i=0;j<p.length;j+=3,i+=2) {
      // Right maps right, nose maps up. Lower bodywork fans outward so that
      // upright panels occupy area, unlike a strict overhead projection.
      const spread=Math.tanh((p[j+2]-.23)*1.5);
      const u=coordinate(p[j]*(.393-.085*spread));
      const v=coordinate(-p[j+1]*(.17-.03*spread));
      uv[i]=wide?u:Math.round(u*8192)/8192;
      uv[i+1]=wide?v:Math.round(v*8192)/8192;
    }
    return uv;
  }
  V.compiler.liveryUV=project;
  mesh.livery=function livery(coating) {
    function mapped(part,wide){
      if(!coating)return project(part,wide);
      const uv=coating.uv(part);
      if(!wide)for(let j=0;j<uv.length;j++)uv[j]=Math.round(uv[j]*8192)/8192;
      return uv;
    }
    const stats={draws:0,triangles:0,vertices:0,collapsed:0};
    function apply(vb,draw,part) {
      if(!eligible(draw,part)) return;
      const lane=vb.lanes.find(l=>l.ch===14);
      const out=new DataView(vb.bytes.buffer,vb.bytes.byteOffset,vb.bytes.byteLength);
      const wide=lane.width===8;
      const uv=mapped(part,wide);
      for(let i=0;i<uv.length;i++) {
        if(wide) out.setFloat32(lane.start+4*i,uv[i],true);
        else out.setInt16(lane.start+2*i,uv[i]*8192,true);
      }
    }
    function verify(gpu,draw,part) {
      if(!eligible(draw,part)) return;
      const uv=V.native.fragment.readUV(gpu,draw,14);
      const expected=mapped(part,draw.vb.fields[14].width===8);
      mesh.check(uv.length===expected.length && uv.every((v,i)=>v===expected[i]),
        '车身投影的纹理坐标回读不符。');
      const ids=part.ids;
      stats.draws++;stats.vertices+=uv.length/2;stats.triangles+=ids.length/3;
      for(let i=0;i<ids.length;i+=3) {
        const a=2*ids[i], b=2*ids[i+1], c=2*ids[i+2];
        const area=(uv[b]-uv[a])*(uv[c+1]-uv[a+1])-(uv[c]-uv[a])*(uv[b+1]-uv[a+1]);
        if(area===0) stats.collapsed++;
      }
    }
    return {apply,verify,report:()=>({...stats})};
  };
})();
