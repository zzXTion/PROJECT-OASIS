// A translation of an existing rigid steeringwheel. Keep the column and the
// steering axis intact. Only a leaf with one dedicated bound can use this path.
(() => {
  'use strict';
  const C=globalThis.VW.compiler;
  const need=(ok,msg)=>{if(!ok)throw Error('方向盘支点 · '+msg+'。请检查支点或恢复原车支点。')};
  const point=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
  const near=(v,w)=>v.every((x,i)=>Math.abs(x-w[i])<.000003);
  const xyz=[0,1,2];
  // Both the saved pivot and the handle already include body and part offsets.
  function fromSource(frame,source){
    need(point(source),'工程坐标无效');
    const out=frame.axes.map((axis,i)=>frame.origin[i]+Math.sign(axis)*frame.scale[i]*source[Math.abs(axis)-1]);
    need(point(out),'车身坐标换算失败');
    return out;
  }
  // RSC8 row vectors. A direction ignores translation, a point adds it once.
  function transform(v,m,asPoint=true){
    return xyz.map(i=>v[0]*m[i]+v[1]*m[4+i]+v[2]*m[8+i]+(asPoint?m[12+i]:0));
  }
  function reader(buffer){
    const d=new DataView(buffer,16,new DataView(buffer).getUint32(8,true)-6);
    const u=i=>d.getUint32(i,true),w=i=>d.getUint16(i,true);
    function ref(i,n) {
      const at=u(i)-0x50000000;
      need(!u(i+4)&&at>=0&&at%8===0&&at+n<=d.byteLength,'原车物理或姿态表越界');
      return at;
    }
    const vec=i=>xyz.map(j=>d.getFloat32(i+4*j,true));
    const set=(i,v)=>v.forEach((x,j)=>d.setFloat32(i+4*j,x,true));
    return {d,u,w,ref,vec,set};
  }
  // Quantized BVH. Validate every subtree and one leaf per collision slot.
  // Replace only the moved leaf, recomputing the exact unions of its ancestors.
  function hierarchy(r,composite,slots,slot,shape,xf,{track=false,plate=false,assembly=false}={}){
    return checkHierarchy(r,composite,slots,slot,shape,xf,track,plate,assembly,
      assembly?(ok,msg)=>{if(!ok)throw Error('座椅碰撞 · '+msg+'。')}:need);
  }
  function checkHierarchy(r,composite,slots,slot,shape,xf,track,plate,assembly,need){
    const {ref,d,u,vec}=r;
    const tree=ref(composite+160,96),n=u(tree+88),start=ref(tree+80,16*n);
    need(n===2*slots-1&&n<=u(tree+92),'不支持该碰撞层级');
    const origin=vec(tree+32),step=vec(tree+64),lo=vec(shape+48),hi=vec(shape+32);
    need(point(origin)&&point(step)&&point(lo)&&point(hi)&&
      xyz.every(i=>step[i]>0&&hi[i]>lo[i]),'碰撞模型范围无效');
    const rotation=xyz.map(i=>vec(xf+16*i));
    const nodes=new Int16Array(d.buffer,d.byteOffset+start,8*n);
    const union=(j,a,b)=>(j<3?Math.min:Math.max)(a,b);
    function box(pos,axes=rotation){
      // Project the original local AABB onto each vehicle axis, then round
      // outwards. Never clamp an out-of-range edit to a different position.
      return Array.from({length:6},(_,j)=>{
        const i=j%3;
        let v=pos[i]-origin[i];
        for(let k=0;k<3;k++){
          const a=axes[k][i];
          v+=union(j,a*lo[k],a*hi[k]);
        }
        return v/step[i];
      });
    }
    const old=box(vec(xf+48)),slotsSeen=new Set();
    let leaf=-1;
    function walk(i,depth){
      need(i<n&&depth<64,'碰撞树结构无效');
      const at=8*i,end=nodes[at+6],number=nodes[at+7];
      need(xyz.every(j=>nodes[at+j]<=nodes[at+j+3]),'碰撞树范围无效');
      if(number){
        need(number===1&&end>=0&&end<slots&&!slotsSeen.has(end),'碰撞树叶节点错位');
        slotsSeen.add(end);
        if(end===slot)leaf=at;
        return i+1;
      }
      const left=i+1,right=walk(left,depth+1),next=walk(right,depth+1);
      need(next===i+end,'碰撞子树跨度不一致');
      for(let j=0;j<6;j++)
        need(nodes[at+j]===union(j,nodes[8*left+j],nodes[8*right+j]),'碰撞子树边界不一致');
      return next;
    }
    need(walk(0,0)===n&&leaf>=0&&slotsSeen.size===slots,assembly?'碰撞树缺少座椅':'碰撞树缺少方向盘');
    const distances=old.map((v,j)=>(v-nodes[leaf+j])*(j<3?1:-1));
    need(distances.every((distance,j)=>{
      // A newly quantized wheel track can add one outward step to an
      // otherwise unchanged X bound. Never relax an inward discrepancy.
      // Outward rounding from earlier wheel, plate or seat refits can add
      // one tick per pass to an untouched leaf. Keep the inward check.
      const limit=assembly?6.02:plate||track&&j%3===0?2.02:1.02;
      // Previously mounted plates may have a union of the stock and new
      // locations. Accept only an outward extension, anchored by the
      // opposite face of each axis, on the validated dedicated leaf.
      const union=plate&&distance*step[j%3]<.4&&Math.abs(distances[(j+3)%6])<limit;
      return distance> -1.02&&(distance<limit||union);
    }),'碰撞范围与原车物理数据不符');
    return (pos,axes)=>{
      const raw=box(pos,axes),expanded=[];
      // A translated assembly or plate can sit just outside the
      // donor's quantized range. Widen only the necessary axes and round
      // the untouched leaves outwards before rebuilding their unions.
      if((plate||assembly)&&xyz.some(j=>raw[j]<-32767||raw[3+j]>32767)){
        const low=vec(tree),high=vec(tree+16),scale=vec(tree+48);
        need(near(low,vec(composite+48))&&near(high,vec(composite+32))&&near(origin,vec(composite+64))&&
          xyz.every(j=>Math.abs(step[j]*scale[j]-1)<.00001&&
            Math.abs(high[j]-origin[j]-32767*step[j])<.00001&&Math.abs(low[j]-origin[j]+32767*step[j])<.00001),
          assembly?'碰撞树量化范围无效':'车牌碰撞量化范围不符');
        for(const j of xyz){
          const amount=Math.max(-raw[j],raw[j+3]);
          if(amount<=32767)continue;
          const prior=step[j],radius=prior*amount+.0002;
          low[j]=Math.fround(origin[j]-radius);high[j]=Math.fround(origin[j]+radius);
          step[j]=Math.fround(radius/32767);scale[j]=Math.fround(32767/radius);
          for(let i=0;i<n;i++)if(nodes[8*i+7]){
            const k=8*i+j;
            nodes[k]=Math.floor(nodes[k]*prior/step[j]);
            nodes[k+3]=Math.ceil(nodes[k+3]*prior/step[j]);
          }
          expanded.push(j);
        }
        for(const p of [composite+48,tree])r.set(p,low);
        for(const p of [composite+32,tree+16])r.set(p,high);
        r.set(composite+20,[Math.hypot(...high.map((x,j)=>x-origin[j]))]);
        r.set(tree+48,scale);r.set(tree+64,step);
      }
      const moved=box(pos,axes).map((x,j)=>j<3?Math.floor(x):Math.ceil(x));
      need(moved.every(x=>x>=-32768&&x<=32767),'支点超出底车碰撞范围');
      nodes.set(moved,leaf);
      for(let i=n-1;i>=0;i--){
        const at=i*8;
        if(nodes[at+7]||!expanded.length&&(at>=leaf||8*(i+nodes[at+6])<=leaf))continue;
        const left=at+8,right=left+(nodes[left+7]?1:nodes[left+6])*8;
        for(let j=0;j<6;j++)nodes[at+j]=union(j,nodes[left+j],nodes[right+j]);
      }
    };
  }
  function collision(r,bone,node){
    const {d,u,w,ref,vec}=r;
    const count=w(52),slots=w(54),parts=ref(32,8+112*count)+8;
    need(count>0&&count<=1024&&slots>0&&slots<=2048&&parts>=16&&u(parts-16)===count,'不支持该物理部件表');
    let owner=-1,slot=-1;
    for(let i=0;i<count;i++){
      const part=parts+i*112;
      if(w(part+8)!==node.index)continue;
      slot=w(part+18);
      need(owner===-1&&u(part)===u(bone+28)&&w(part+10)===0&&slot<slots&&w(part+20)===slot+1,
        '方向盘缺少独立碰撞体');
      owner=i;
    }
    need(owner>=0,'没有找到方向盘的物理部件');
    const comp=ref(ref(16,40)+32,168),links=ref(40,80*slots),link=links+80*slot;
    const shapes=ref(comp+112,8*slots),shape=ref(shapes+8*slot,112),table=ref(comp+120,64*slots);
    need(w(comp+152)===slots&&w(comp+154)===slots&&table===ref(comp+128,64*slots)&&
      w(link+72)===owner&&w(link+74)===slot&&ref(link+48,112)===shape&&
      d.getUint8(shape+16)===4&&w(shape+18)===slot,'碰撞体归属或结构不受支持');
    const xf=table+64*slot;
    for(let j=0;j<4;j++)need(near(vec(xf+16*j),node.world.slice(4*j)),'碰撞体和方向盘姿态不一致');
    return {xf,slot,updateTree:hierarchy(r,comp,slots,slot,shape,xf)};
  }
  function damage(r,rig,node,level){
    const {u,w,ref,vec}=r;
    if(level!=='base'){
      need((level==='hi'||level==='mid')&&!u(160)&&!u(164)&&!u(232)&&!u(236),'中近景含未支持的车损表');
      return null;
    }
    function row(field,width){
      const at=ref(field,48)+32;
      need(w(at+8)===rig.count&&w(at+10)===rig.count,'车损表数量不符');
      return ref(at,rig.count*width)+node.index*width;
    }
    const full=row(160,48),short=row(232,8);
    need(w(full)===512&&w(full+2)===node.parent&&w(short+6)===node.parent&&
      xyz.every(i=>w(full+4+i*2)===65535&&w(short+i*2)===65535),
      '方向盘关联形变单元或车损父级不一致');
    need(near(vec(full+16),node.world.slice(12)),'车损锚点和方向盘位置不一致');
    return full+16;
  }
  function inspect(buffer,level){
    const rig=C.readRig(buffer),node=rig.bones.find(b=>b.name==='steeringwheel');
    need(node&&node.end===node.index+1&&rig.bones[node.parent]?.name==='steeringcolumn',
      '当前底车缺少独立的方向盘末端关节');
    const r=reader(buffer),sk=r.ref(r.ref(24,112)+24,112);
    const bone=r.ref(sk+40,80*rig.count)+80*node.index;
    const pose=r.ref(sk+56,64*rig.count)+64*node.index;
    const inverse=r.ref(sk+48,64*rig.count)+64*node.index;
    const physical=collision(r,bone,node),anchor=damage(r,rig,node,level);
    return {rig,node,r,bone,pose,inverse,physical,anchor};
  }
  function write(buffer,level,pos,expectedIndex){
    need(point(pos)&&pos.every(x=>Math.abs(x)<=4),'支点位置超出车身有效范围');
    // Keep the caller's buffer intact even on late failure.
    const out=buffer.slice(0);
    const {rig,node,r,bone,pose,inverse,physical,anchor}=inspect(out,level);
    need(node.index===expectedIndex,'底车的方向盘编号与绘制绑定不符');
    const local=transform(pos,rig.bones[node.parent].inverse).map(Math.fround);
    const world=transform(local,rig.bones[node.parent].world).map(Math.fround);
    const inv=transform(world,node.inverse,false).map(x=>-x);
    // Only XYZ; the fourth word of a matrix row can hold native metadata.
    physical.updateTree(world);
    r.set(bone+16,local);
    r.set(pose+48,local);
    r.set(inverse+48,inv);
    r.set(physical.xf+48,world);
    if(anchor!==null)r.set(anchor,world);
    const check=inspect(out,level),after=check.node;
    need(near(pos,after.world.slice(12))&&near(after.world.slice(0,12),node.world)&&
      check.physical.slot===physical.slot&&check.rig.bones.every((b,i)=>
        i===node.index||b.world.every((x,j)=>x===rig.bones[i].world[j])),
      '成品回读与设置不符，已取消');
    return out;
  }
  C.steering={fromSource,write,hierarchy};
})();
