// RSC8 1.0.2.1 main drawable. Use the selected native material's own buffer
// descriptors, including its channel widths, for every generated draw.
(() => {
  'use strict';
  const V=globalThis.VW, mesh=V.compiler._drawable;
  const {check}=mesh;
  function choose(sources,part) {
    const effect=code=>sources.find(s=>s.draw.effect===code);
    const body=effect(0x4aa38282)||effect(0x476ac73a);
    const trim=effect(0x389206d1)||body;
    if(part.role==='玻璃') return effect(0xfa9cc069);
    if(part.role==='车灯'&&part.lampHousing)return part.lampLens?effect(0xfa9cc069):trim;
    if(part.role==='车灯') return effect(0x03b27476)||trim;
    if(['内饰','底盘','车轮','车牌','车标'].includes(part.role)) return trim;
    return body;
  }
  function digest(vb,ib,used) {
    const data=new Uint8Array(vb.length+ib.length);
    data.set(vb);data.set(ib,vb.length);
    let id=BigInt('0x'+V.vise.hashBytes(data));
    while(used.has(id)) id=BigInt.asUintN(64,id+1n);
    used.add(id);
    return id;
  }
  function geometry(r,sample,vb,ib,id) {
    const {ptr,clone,link,u32,dword,word,bytes,long,storage}=r;
    const base=sample.geom, oldV=ptr(base+8,80), oldH=ptr(base+64,16);
    const newV=storage(oldV,vb.bytes), newH=clone(oldH,16);
    const decl=clone(ptr(oldV+64,320),320);
    for(const lane of vb.lanes) dword(decl+lane.slot*4,lane.start);
    if(vb.expanded) {
      bytes[decl+208+20]=2;
      bytes[decl+260+20]=57;
    }
    const flags=(u32(decl+312)&1023)+(vb.expanded?4:0);
    long(decl+312,vb.count*1024+flags);
    link(newV+64,decl);
    link(newH,storage(ptr(oldH,80),ib.bytes));
    word(newH+8,ib.clusters);
    word(newH+10,ib.faces);
    dword(newH+12,ib.refs<<8 | 0x80 | (ib.faces>>>16));
    const geom=clone(base,80);
    link(geom+8,newV);
    link(geom+64,newH);
    long(geom+48,id);
    return geom;
  }
  function compatible(draw) {
    const f=draw.vb.fields;
    const same=(k,w,fmt)=>f[k]?.width===w && f[k]?.format===fmt;
    if(!(same(0,8,66)&&same(1,4,38)&&same(2,4,33)&&same(11,4,39)&&
         (same(8,1,0)||same(8,2,0))&&same(17,8,66))) return false;
    return Object.keys(f).map(Number).every(k=>{
      if([0,1,2,8,11,17].includes(k))return true;
      if([12,13].includes(k))return same(k,4,38);
      return [3,4,14,15].includes(k)&&(same(k,4,40)||same(k,8,66));
    });
  }
  function level(r,field,draws,boneCount) {
    const {ptr,u16,bytes}=r;
    const lod=ptr(field,16), group=ptr(ptr(lod,8),64);
    const count=u16(group+16), table=ptr(group+8,8*count);
    // +48 is the low byte of the palette size. +49 is an independent flags
    // byte (including on donors with <256 bones). Each geometry stores u16.
    check(count<=draws.length && bytes[group+48]===(boneCount&255) && (bytes[group+49]&48)===48,
      '底车的骨骼掩码版本不符。');
    const sources=draws.slice(0,count).map((draw,j)=>{
      const geom=ptr(table+j*8,80);
      check(u16(geom+44)===boneCount,'底车的绘制组和骨架数量不符。');
      return {draw,geom,slot:j};
    }).filter(({draw})=>compatible(draw));
    check(choose(sources,{role:'车身'}),'底车缺少支持刚性绑定的已知车漆材质。');
    check(choose(sources,{role:'玻璃'}),'底车缺少支持刚性绑定的已知玻璃材质。');
    for(const role of ['车身','玻璃','车灯','内饰']) {
      const {geom}=choose(sources,{role});
      const vb=ptr(geom+8,80), ib=ptr(ptr(geom+64,16),80);
      ptr(vb+40,32);ptr(ib+40,32);ptr(vb+64,320);
    }
    return {field,group,sources,entries:[]};
  }
  function model(r,lod,box) {
    const {alloc,clone,link,bytes,word,floats}=r;
    const count=lod.entries.length;
    const model=clone(lod.group,64), pointers=alloc(8*count), shaders=alloc(2*count);
    const masks=alloc(144*count), bounds=alloc(32*(1+count));
    floats(bounds,box);
    lod.entries.forEach(({geom,shader,bone,bounds:bb},i)=>{
      link(pointers+i*8,geom);
      word(shaders+i*2,shader);
      bytes[masks+144*i]=1;
      bytes[masks+144*i+(bone>>>3)]|=1<<(bone&7);
      floats(bounds+32*(1+i),bb);
    });
    link(model+8,pointers);link(model+24,bounds);link(model+32,shaders);link(model+40,masks);
    for(const k of [16,18,54]) word(model+k,count);
    const list=alloc(8), header=alloc(16);
    link(list,model);link(header,list);
    word(header+8,1);word(header+10,1);
    link(lod.field,header);
  }
  function streaming(r,root,levels) {
    const {bytes,ptr,alloc,link,word,dword,floats}=r;
    const table=ptr(root+176,80), sample=ptr(table,16);
    const count=levels[0].entries.length, total=count*levels.length;
    function row(rowIndex,n,size) {
      const descriptor=table+16*rowIndex, data=alloc(n*size);
      link(descriptor,data);
      word(descriptor+8,n);word(descriptor+10,n);dword(descriptor+12,0);
      return data;
    }
    const density=row(0,4*total,4);
    for(const [i,num,width] of [[1,levels.length,1],[2,levels.length,count],[3,total,1]]) {
      const list=row(i,num,4);
      for(let j=0;j<num;j++) {
        word(list+4*j,j*width);
        word(list+4*j+2,(j+1)*width);
      }
    }
    const boxes=row(4,total,80);
    for(let i=0;i<total;i++) {
      bytes.copyWithin(density+16*i,sample,sample+16);
      const entry=levels[Math.floor(i/count)].entries[i%count];
      floats(boxes+80*i,[...entry.bounds,1,0,0,0,0,1,0,0,0,0,1,0]);
    }
  }
  mesh.analyze=function analyze(input,donor) {
    const r=mesh.resource(input,donor);
    const {bytes,ptr,u32}=r;
    const root=ptr(24,192), seen=new Set();
    check(bytes[root+184]===3,'底车纹理流送表版本不符。');
    ptr(ptr(root+176,80),16);
    const levels=input.levels.map((draws,i)=>level(r,root+80+8*i,draws,donor?.count??295));
    if(u32(240)||u32(244)) check(u32(ptr(240,12))===0x56475748,'底车车窗记录不符。');
    return {r,root,levels,seen};
  };
  // The mirror finish shares the stock layered paint shader. Validate its
  // selector on a rear-facing surface near the same mirror in this exact LOD.
  // Some donors use blended joints here, even with a separate lens bone.
  // Keep a rigid geometry descriptor, never copy skin indices or weights.
  mesh.mirrorSelector=34;
  const materialLanes=[1,3,4,12,13,14,15];
  function mirrorSample(input,lod,draws,bones,bone){
    const node=bones[bone];
    if(!node)return;
    const mount=/^mirror(?:_[lr])?$/.test(node.name)?node:
      /mirror.*glass/.test(node.name)?bones[node.parent]:null;
    if(!mount)return;
    const center=mount.world.slice(12,15),{gpu}=input;
    let best;
    for(const draw of draws){
      if(draw.effect!==0x4aa38282&&draw.effect!==0x476ac73a)continue;
      const fields=draw.vb.fields,color=fields[1];
      if(color?.width!==4||color.format!==38||fields[2]?.format!==33)continue;
      const sample=lod.sources.find(s=>s.draw===draw)||lod.sources.find(s=>
        s.draw.effect===draw.effect&&materialLanes.every(n=>{
          const f=fields[n],g=s.draw.vb.fields[n];
          return f?.width===g?.width&&f?.format===g?.format;
        }));
      if(!sample)continue;
      let geo;
      for(let v=0;v<draw.vb.n;v++){
        if(gpu.getUint8(color.offset+v*4+3)!==mesh.mirrorSelector)continue;
        geo??=V.native._preview.geometry(gpu,draw.vb);
        const k=v*3,p=geo.positions;
        if(!geo.normals||geo.normals[k+2]<.55)continue;
        const distance=Math.hypot(p[k]-center[0],-p[k+2]-center[1],p[k+1]-center[2]);
        if(!(distance<.4)||best&&distance>=best.distance)continue;
        const values=materialLanes.filter(n=>fields[n]).map(ch=>{
          const f=fields[ch];
          return {ch,data:new Uint8Array(gpu.buffer,gpu.byteOffset+f.offset+v*f.width,f.width)};
        });
        best={distance,sample,values,shader:draw.shader,effect:draw.effect};
      }
    }
    return best;
  }
  function mirrorVertices(vb,mirror){
    for(const {ch,data} of mirror.values){
      const lane=vb.lanes.find(l=>l.ch===ch);
      check(lane?.width===data.length,'镜片材质通道不匹配。');
      for(let i=0;i<vb.count;i++)vb.bytes.set(data,lane.start+i*data.length);
    }
  }
  mesh.verifyMirror=function verifyMirror(gpu,draw,mirror){
    check(draw.effect===mirror.effect&&draw.shader===mirror.shader,'镜片材质引用与原车不一致。');
    for(const {ch,data} of mirror.values){
      const field=draw.vb.fields[ch];
      check(field?.width===data.length,'成品缺少镜片材质通道。');
      for(let v=0;v<draw.vb.n;v++)for(let j=0;j<data.length;j++)
        check(gpu.getUint8(field.offset+v*data.length+j)===data[j],'镜片材质回读失败。');
    }
  };
  // For an active foil include the whole inspection arc in the visibility
  // boxes. Geometry compression and collision bounds keep their rest pose.
  mesh.sweptWing=function(part,wing) {
    const rest=wing?.blade?mesh.sweptWing(part,wing.blade):part;
    const lo=rest.lo.slice(),hi=rest.hi.slice(),p=part.positions;
    if(!wing||part.bone<wing.joint.index||part.bone>=wing.joint.end)return {lo,hi};
    const {axis:a,pivot:t}=wing,angle=21*Math.PI/180;
    const sin=Math.sin(angle),cos=Math.cos(angle);
    for(let j=0;j<p.length;j+=3){
      const x=p[j]-t[0],y=p[j+1]-t[1],z=p[j+2]-t[2],h=x*a[0]+y*a[1]+z*a[2];
      const v=[a[1]*z-a[2]*y,a[2]*x-a[0]*z,a[0]*y-a[1]*x];
      for(let k=0;k<3;k++){
        const c=t[k]+h*a[k],u=p[j+k]-c,b=Math.abs(v[k]),r=Math.hypot(u,b);
        // c + u cos(t) + v sin(t) attains an extremum on the axis or at an endpoint.
        lo[k]=Math.min(lo[k],c+(-u>=r*cos?-r:u*cos-b*sin)-.001);
        hi[k]=Math.max(hi[k],c+(u>=r*cos?r:u*cos+b*sin)+.001);
      }
    }
    return {lo,hi};
  };
  mesh.open=function open(input,projection,donor,badge,onMirror,parts,wing) {
    const {r,root,levels,seen}=mesh.analyze(input,donor);
    const {long,floats}=r;
    if(badge)mesh.linkBadges(r,input,levels,badge);
    // A donor fracture record may only survive after remapping the draw list.
    if(parts&&mesh.linkGlass)mesh.linkGlass(r,input,levels,parts);
    else long(240,0);
    const lo=[4,4,4],hi=[-4,-4,-4];
    let bones;
    function add(part,ib) {
      const box=mesh.sweptWing(part,wing);
      for(let k=0;k<3;k++) {
        lo[k]=Math.min(lo[k],box.lo[k]);hi[k]=Math.max(hi[k],box.hi[k]);
      }
      const bounds=[...box.lo,0,...box.hi,0];
      for(const [layer,lod] of levels.entries()) {
        let mirror;
        if(part.mirrorLens){
          bones??=V.compiler.readRig(input.buffer).bones;
          lod.mirrors??=new Map();
          if(!lod.mirrors.has(part.bone)){
            const source=mirrorSample(input,lod,input.levels[layer],bones,part.bone);
            lod.mirrors.set(part.bone,source);
            if(!source)onMirror?.((bones[part.bone]?.name==='mirror'?'中央后视镜':'后视镜')+
              '在部分层级缺少匹配的镜面材质，已保留绑定并使用普通材质。请试车检查反射。');
          }
          mirror=lod.mirrors.get(part.bone);
        }
        const art=part.badgeUV?(part.cabinFinish?lod.cabin:lod.badge):null;
        const lamp=part.lampU&&V.compiler.lamps.sample(lod.sources,input.gpu,part,bones??=V.compiler.readRig(input.buffer).bones);
        const sample=art?.sample||lamp?.sample||mirror?.sample||part.glass?.[layer]?.sample||choose(lod.sources,part);
        check(sample,'当前模板缺少分件所需的原生材质。');
        const vb=mesh.vertices(part,input.gpu,sample.draw);
        mesh.glassVertices?.(vb,part,layer);
        if(part.badgeUV)mesh.badgeVertices(vb,part);
        else if(mirror)mirrorVertices(vb,mirror);
        else if(part.lampU)V.compiler.lamps.vertices(vb,part,lamp);
        else projection?.apply(vb,sample.draw,part);
        const linked=mesh.bindClusters(ib,vb,art?.effect??sample.draw.effect,part.bone);
        const id=digest(vb.bytes,linked.bytes,seen);
        const geom=geometry(r,sample,vb,linked,id);
        lod.entries.push({geom,bone:part.bone,shader:art?.shader??mirror?.shader??sample.draw.shader,bounds,mirror});
      }
    }
    function finish() {
      const center=hi.map((x,k)=>(x+lo[k])/2);
      const radius=Math.hypot(...center.map((x,k)=>hi[k]-x));
      check(radius>0,'没有可见的车身尺寸。');
      floats(root+32,[...center,radius]);floats(root+48,lo);floats(root+64,hi);
      for(const lod of levels) model(r,lod,[...lo,0,...hi,0]);
      streaming(r,root,levels);
      return r.pack();
    }
    return {add,finish,mirror:(layer,i)=>levels[layer].entries[i].mirror};
  };
})();
