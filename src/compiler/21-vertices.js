// Vertex streams and the CPU mirror use different channel numbering.
(() => {
  'use strict';
  const mesh=globalThis.VW.compiler._drawable;
  const {check}=mesh;
  const slots={0:0,1:24,2:4,3:28,4:29,8:20,11:9,12:25,13:26,14:30,15:31,17:33};
  const quant10=x=>Math.max(0,Math.min(1023,Math.round(511.5*(x+1))));
  const align4=n=>(n+3)&~3;
  function frame(out,at,tan,n,k) {
    const x=n[k], y=n[k+1], z=n[k+2];
    const sum=Math.abs(x)+Math.abs(y)+Math.abs(z);
    check(sum>1e-12 && Number.isFinite(sum),'顶点法线无效，请重新计算法线。');
    // Octahedral normal and an orthogonal tangent for untextured surfaces.
    const u=z<0 ? Math.sign(x||1)*(1-Math.abs(y)/sum) : x/sum;
    const v=z<0 ? Math.sign(y||1)*(1-Math.abs(x)/sum) : y/sum;
    out.setUint32(at,0x80000000 | quant10(u) | quant10(v)<<10,true);
    if(tan===undefined)return;
    const tx=Math.abs(x)>Math.abs(z)?-y:0, ty=Math.abs(x)>Math.abs(z)?x:-z;
    const tz=Math.abs(x)>Math.abs(z)?0:y;
    const s=1/Math.sqrt(tx*tx+ty*ty+tz*tz);
    out.setUint32(tan,quant10(tx*s) | quant10(ty*s)<<10 | quant10(tz*s)<<20,true);
  }

  mesh.vertices=function vertices(part,gpu,source) {
    const {positions:p,normals,bone,lo,hi,paintable}=part;
    const {vb:{off,fields}}=source, count=p.length/3;
    const donor=new Uint8Array(gpu.buffer,gpu.byteOffset,gpu.byteLength);
    const lanes=[], offset={};
    let size=128;
    for(const [key,f] of Object.entries(fields).sort((a,b)=>a[1].offset-b[1].offset)) {
      const ch=Number(key),slot=slots[ch];
      check(slot!==undefined,'底车顶点通道未经验证。');
      const width=ch===8 && (bone>255||part.wideJoint)?2:f.width;
      lanes.push({ch,slot,width,start:size,format:f.format});
      offset[ch]=size;
      size=align4(size+count*width);
    }
    check(fields[0]?.width===8 && fields[2]?.format===33 && fields[2]?.width===4 &&
      ((part.diodeStrip===true||part.interiorKey==='@display')?!fields[11]:fields[11]?.format===39 && fields[11]?.width===4) &&
      [1,2].includes(fields[8]?.width) &&
      fields[17]?.width===8 && fields[1]?.width===4,'底车材质的顶点布局不匹配。');
    const bytes=new Uint8Array(size), out=new DataView(bytes.buffer);
    bytes.set(donor.subarray(off,off+128));
    for(const {ch,start,width,format} of lanes) {
      out.setUint32(ch*4,format | (start/2)<<8,true);
      if([0,2,8,11,17].includes(ch)) continue;
      // Use one valid sample from the corresponding local shader. No GLB
      // texture is installed, so arbitrary donor atlas addresses are unsafe.
      const base=fields[ch].offset;
      bytes.set(donor.subarray(base,base+width),start);
      if(ch===1) bytes[start+3]=paintable?0:255;
      for(let copied=1;copied<count;copied*=2)
        bytes.copyWithin(start+copied*width,start,start+Math.min(copied,count-copied)*width);
    }
    const ext=hi.map((x,k)=>x-lo[k]);
    const axis=ext.indexOf(Math.min(...ext));
    const order=[[2,1,0],[2,0,1],[0,1,2]][axis];
    const step=order.map((a,i)=>Math.fround(Math.max(1e-10,ext[a])/(i===2?65535:16777215)));
    out.setUint32(108,axis,true);
    out.setFloat32(124,4,true);
    for(let i=0;i<3;i++) {
      out.setFloat32(96+i*4,lo[order[i]],true);
      out.setFloat32(112+i*4,step[i],true);
    }
    const wide=fields[8].width===2||bone>255||!!part.wideJoint;
    const q=[0,0,0];
    for(let i=0;i<count;i++) {
      const k=3*i, pos=offset[0]+8*i, bind=offset[17]+8*i;
      out.setUint16(bind,part.bind?part.bind[i*4]:0x8000|bone,true);
      for(let j=0;j<3;j++) {
        const a=order[j];
        q[j]=Math.min(j===2?65535:16777215,Math.round((p[k+a]-lo[a])/step[j]));
        out.setUint16(bind+2+2*j,part.bind?part.bind[4*i+1+j]:Math.round((p[k+j]/8+.5)*65535),true);
      }
      out.setUint32(pos,q[0]<<8 | (q[1]&255),true);
      out.setUint32(pos+4,q[1]>>>8 | q[2]<<16,true);
      if(wide) out.setUint16(offset[8]+2*i,bone,true);
      else bytes[offset[8]+i]=bone;
      frame(out,offset[2]+i*4,offset[11]===undefined?undefined:offset[11]+i*4,normals,k);
    }
    return {bytes,lanes,count,expanded:fields[8].width===1 && wide};
  };
})();
