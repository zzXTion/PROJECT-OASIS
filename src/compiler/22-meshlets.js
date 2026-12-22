// Local triangle words carry 3 seven-bit indices and an eleven-bit cluster ID.
(() => {
  'use strict';
  const mesh=globalThis.VW.compiler._drawable;
  const {check}=mesh;

  function sphere(points,refs,start,end) {
    const lo=[4,4,4], hi=[-4,-4,-4];
    for (let i=start;i<end;i++) {
      for(let k=0;k<3;k++) {
        const n=points[3*refs[i]+k];
        lo[k]=Math.min(lo[k],n);
        hi[k]=Math.max(hi[k],n);
      }
    }
    // 12-bit UNORM over [-128,128]. Centre at the half-code, as on Roma.
    const q=lo.map((n,k)=>Math.round((n+hi[k])*4095/512+2047.5));
    const [x,y,z]=q.map(n=>(n-2047.5)*256/4095);
    let r2=0;
    for (let i=start;i<end;i++) {
      const j=3*refs[i];
      r2=Math.max(r2,(points[j]-x)**2+(points[j+1]-y)**2+(points[j+2]-z)**2);
    }
    // Include position quantisation error, then round *up* to binary16.
    const r=Math.sqrt(r2)+.075, exp=Math.floor(Math.log2(r));
    const half=(exp+14)*1024 + Math.ceil(r*2**(10-exp));
    return {xy:q[0]|q[1]<<12,z:q[2],half};
  }

  mesh.meshlets=function meshlets({positions,ids,bone}) {
    const words=new Uint32Array(ids.length/3), refs=new Uint16Array(ids.length);
    const blocks=[];
    const locals=new Map();
    let nr=0, base=0;
    function close(end) {
      const start=nr-locals.size;
      const {xy,z,half}=sphere(positions,refs,start,nr);
      blocks.push((locals.size-1) | (end-base-1)<<7 | half<<16, start | base<<16, xy,z);
      locals.clear();
      base=end;
    }
    function local(i) {
      if(!locals.has(i)) {
        locals.set(i,locals.size);
        refs[nr++]=i;
      }
      return locals.get(i);
    }
    for (let i=0;i<words.length;i++) {
      const a=ids[3*i],b=ids[3*i+1],c=ids[3*i+2];
      check(a!==b && b!==c && c!==a,'存在重复索引的退化面，请清理模型。');
      const extra=3-locals.has(a)-locals.has(b)-locals.has(c);
      if(i-base===128 || locals.size+extra>128) close(i);
      words[i]=local(a) | local(b)<<7 | local(c)<<14 | (blocks.length/4)<<21;
    }
    close(words.length);
    const clusters=blocks.length/4, faces=words.length;
    check(clusters<=2048 && nr<=65535 && faces<=65535,'局部网格数量超限。');
    const bytes=new Uint8Array((12+blocks.length*4+words.byteLength+nr*2+clusters*2+15)&~15);
    const view=new DataView(bytes.buffer);
    view.setUint32(0,(bone>255?0xc0020000:0xc0000000)|clusters,true);
    view.setUint32(4,faces,true);
    view.setUint32(8,nr,true);
    let at=12;
    for (const v of blocks) {view.setUint32(at,v,true);at+=4;}
    for (const v of words) {view.setUint32(at,v,true);at+=4;}
    for (let i=0;i<nr;i++) view.setUint16(at+2*i,refs[i],true);
    return {bytes,clusters,faces,refs:nr};
  };

  // Each layer can select a different donor declaration and effect. The
  // trailer is not a vertex attribute. Glass and trim use the full-draw
  // sentinel even when all vertices happen to share one physical joint.
  const hint=(effect,bone)=>[0xfa9cc069,0x389206d1,0x469ebe36].includes(effect)?65535:bone;
  mesh.bindClusters=function(ib,vb,effect,bone){
    const bytes=ib.bytes.slice(),view=new DataView(bytes.buffer);
    const width=vb.lanes.find(f=>f.ch===8).width;
    check(width===2||width===1&&bone<256,'关节宽度与网格不一致。');
    view.setUint32(0,(width===2?0xc0020000:0xc0000000)|ib.clusters,true);
    const start=12+16*ib.clusters+4*ib.faces+2*ib.refs;
    const joint=hint(effect,bone);
    for(let i=0;i<ib.clusters;i++)view.setUint16(start+2*i,joint,true);
    return {...ib,bytes};
  };
  mesh.verifyClusters=function(gpu,draw,bone){
    const {off,clusters,faces,refs}=draw.ib;
    const flags=draw.vb.fields[8].width===2?0xc0020000:0xc0000000;
    check(gpu.getUint32(off,true)===flags+clusters,'成品的网格关节格式不匹配。');
    const start=off+12+16*clusters+4*faces,end=start+2*refs;
    const p=globalThis.VW.native._preview.geometry(gpu,draw.vb).positions;
    const expected=hint(draw.effect,bone);
    for(let i=0;i<clusters;i++){
      check(gpu.getUint16(end+2*i,true)===expected,'网格分块的关节提示不一致。');
      const h=off+12+16*i,q=gpu.getUint32(h+8,true),half=gpu.getUint16(h+2,true);
      const [x,y,z]=[q&4095,(q>>>12)&4095,gpu.getUint16(h+12,true)&4095].map(a=>(a-2047.5)*256/4095);
      const r=(1+(half&1023)/1024)*2**((half>>>10)-15);
      const first=gpu.getUint16(h+4,true),count=1+(gpu.getUint8(h)&127);
      check(half<0x7c00&&first+count<=refs,'网格可见范围无效。');
      for(let j=first;j<first+count;j++){
        const k=3*gpu.getUint16(start+2*j,true);
        check(Math.hypot(p[k]-x,-p[k+2]-y,p[k+1]-z)<=r,'网格可见范围未覆盖所有顶点。');
      }
    }
  };
})();
