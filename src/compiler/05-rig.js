// Read the rest pose of a loose RSC8 vehicle. Matrices act on row vectors.
// Only columns 0..2 are matrix values. Column 3 may carry native metadata.
(() => {
  "use strict";
  const V=globalThis.VW ||= {}, C=V.compiler ||= {};
  const need=(ok,why)=>{if(!ok)throw Error("底车骨架 · "+why)};
  const close=(v,w)=>Math.abs(v-w)<=0.00002;
  function multiply(a,b) {
    const out=new Array(16);
    for(let i=0;i<16;i++) {
      const row=i&12, col=i&3;
      out[i]=a[row]*b[col]+a[row+1]*b[col+4]+a[row+2]*b[col+8]+a[row+3]*b[col+12];
    }
    return out;
  }
  function rotation([x,y,z,w]) {
    need(close(x*x+y*y+z*z+w*w,1),"骨骼旋转无效。");
    return [
      1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w),0,
      2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w),0,
      2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y),0
    ];
  }
  function readRig(buffer) {
    need(buffer instanceof ArrayBuffer && buffer.byteLength>=32 && buffer.byteLength<=128*1024*1024,
      "请选择完整的散装 ZFT，单份不超过 128 MiB。");
    const head=new DataView(buffer,0,16);
    const cpu=head.getUint32(8,true), gpu=head.getUint32(12,true);
    need(head.getUint32(0)===0x52534338 && head.getUint32(4,true)===0x1f62 &&
      (cpu&15)===6 && (gpu&15)===2 && cpu>=128 && gpu>=128 &&
      cpu-6+gpu-2+16===buffer.byteLength,"只支持未压缩且长度正确的 1.0.2.1 车辆模型。");
    const data=new DataView(buffer,16,cpu-6);
    const u16=i=>data.getUint16(i,true), u32=i=>data.getUint32(i,true), f=i=>data.getFloat32(i,true);
    function ref(at,size,alignment=8) {
      const p=u32(at)-0x50000000;
      need(!u32(at+4)&&p>=0&&p%alignment===0&&p+size<=data.byteLength,"骨架表越界或未对齐。");
      return p;
    }
    function label(at) {
      let name="";
      while(at<data.byteLength && name.length<=128) {
        const c=data.getUint8(at++);
        if(!c && name.length) return name;
        need(c>=32&&c<127,"骨骼名称缺失或编码异常。");
        name+=String.fromCharCode(c);
      }
      throw Error("底车骨架 · 骨骼名称超长或被截断。");
    }
    const vec=(at,n)=>Array.from({length:n},(_,i)=>f(at+i*4));
    const matrix=at=>Array.from({length:16},(_,i)=>i%4===3 ? Number(i===15) : f(at+i*4));
    const draw=ref(24,112), sk=ref(draw+24,112), count=u16(sk+108);
    need(count>4&&count<=8192,"未找到受支持的车辆骨架。");
    const bounds=[...vec(draw+48,3),...vec(draw+64,3)];
    need(bounds.every(Number.isFinite) && [0,1,2].every(i=>bounds[i]<bounds[i+3]),"底车车身范围无效。");
    const table=ref(sk+40,count*80), inv=ref(sk+48,count*64), pose=ref(sk+56,count*64);
    const parents=ref(sk+64,count*2), bones=[], names=new Map(), subtree=new Uint16Array(count).fill(1);
    for(let index=0;index<count;index++) {
      const at=table+index*80, parent=data.getInt16(parents+index*2,true);
      const name=label(ref(at+48,1,1)), end=u16(at+78);
      need(!names.has(name),"存在重名骨骼 "+name+"。");
      need(parent===data.getInt16(at+70,true) && (index ? parent>=0 && parent<index : parent===-1),
        name+" 的父级和层级表不一致。");
      need(u16(at+72)===index && u16(at+76)===index && end>index && end<=count &&
        (!index||end<=bones[parent].end),name+" 的骨骼编号或子树范围错位。");
      const local=matrix(pose+64*index), inverse=matrix(inv+64*index);
      need(rotation(vec(at,4)).every((v,j)=>close(local[j],v)) &&
        vec(at+16,3).every((v,j)=>close(local[12+j],v)),name+" 的局部姿态不一致。");
      const world=index ? multiply(local,bones[parent].world) : local.slice();
      need(multiply(world,inverse).every((v,j)=>close(v,Number(j%5===0))),
        name+" 的逆绑定与父级姿态不符。");
      const bone={name,index,parent,end,local,world,inverse};
      bones.push(bone);
      names.set(name,bone);
    }
    for(let i=count-1;i>=0;i--) {
      const {parent,name,end}=bones[i];
      need(i+subtree[i]===end,name+" 的骨骼子树与层级表不一致。");
      if(i) subtree[parent]+=subtree[i];
    }
    need(bones[0].name==="chassis","需要以 chassis 为根的车辆。");
    const mounts={}, warnings=[];
    for(const key of ["lf","rf","lr","rr"]) {
      const node=names.get("wheel_"+key);
      need(node,"底车缺少 wheel_"+key+"。当前自动定位只支持四轮车。");
      mounts[key]=node.world.slice(12,15);
    }
    need(!bones.some(b=>/^wheel_[lr](?:m\d*|[fr]\d+)$/.test(b.name)),"暂不支持多轴底车。");
    const {lf,rf,lr,rr}=mounts;
    need(lf[0]<rf[0]&&lr[0]<rr[0]&&lf[1]>lr[1]&&rf[1]>rr[1]&&
      Object.values(mounts).every(v=>v.every((n,i)=>n>=bounds[i]-.5&&n<=bounds[i+3]+.5)),
      "底车轮位顺序或坐标异常。");
    return {count,bones,mounts,bounds,warnings};
  }
  C.readRig=readRig;
})();
