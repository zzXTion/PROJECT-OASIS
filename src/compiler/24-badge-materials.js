// Private atlas draws. Cabin and enamel can share the two image keys, but
// retain separate donor graphs, scalar settings and vertex surface selectors.
(() => {
  'use strict';
  const V=globalThis.VW,C=V.compiler,mesh=C._drawable;
  const {check}=mesh,base=0x50000000;
  const DUMMY={key:0x5d7a3a87cc19967dn,token:0x5c74c225};
  const BODY=new Set([0x4aa38282,0x476ac73a]); // full and reduced variants
  // Native texture parameter hashes for the two-layer vehicle material.
  const textures=new Map([[0xc8e8c282,'empty'],[0x346394ea,'color'],[0x7d4f12e2,'color'],
    [0x84c69350,'normal'],[0x58b6e707,'normal'],[0x7485dafb,'neutral'],[0xcc155f4b,'detail']]);
  // Single floats measured on the tested enamel material, keyed by parameter,
  // not by the car's shader number. Match the parameter type and offset too.
  // [offset, exterior enamel, interior trim]. The latter follows the stock
  // opaque cabin profile, also used at distance where no separate cabin exists.
  const scalars=new Map([[0x5c42cda8,[124,8,3.5]],[0xc58720b3,[128,5,2.5]],
    [0x98c98378,[180,-1,0]],[0x5f88dae9,[208,1,0]]]);
  const hex=k=>k.toString(16).padStart(16,'0');
  function normalize(badge){
    function value(v,n){
      if(typeof v==='string'&&new RegExp('^[a-f0-9]{'+n+'}$','i').test(v))v=BigInt('0x'+v);
      if(typeof v==='number'&&Number.isSafeInteger(v))v=BigInt(v);
      check(typeof v==='bigint'&&v>0n&&v<(1n<<BigInt(4*n))&&v!==DUMMY.key,'车标贴图标识无效。');
      return v;
    }
    const slot=x=>({key:value(x?.key,16),token:Number(value(x?.token,8))});
    const color=slot(badge?.color),normal=slot(badge?.normal);
    check(color.key!==normal.key&&color.token!==normal.token,'车标颜色和法线图标识重复。');
    return {color,normal,empty:DUMMY};
  }

  function inspect(buffer){
    check(buffer instanceof ArrayBuffer && buffer.byteLength>=144,'车标模型头不完整。');
    const h=new DataView(buffer,0,16),cpu=h.getUint32(8,true)&~15,gpu=h.getUint32(12,true)&~15;
    check(h.getUint32(0,true)===0x38435352&&h.getUint32(4,true)===0x1f62&&cpu>=128&&gpu>=128&&
      16+cpu+gpu===buffer.byteLength,'车标模型版本或长度异常。');
    const d=new DataView(buffer,16,cpu);
    const u=i=>d.getUint32(i,true),w=i=>d.getUint16(i,true),b=i=>d.getUint8(i),q=i=>d.getBigUint64(i,true);
    function ptr(i,n){
      const p=u(i)-base;
      check(u(i+4)===0&&p>=0&&!(p%8)&&p+n<=cpu,'车标材质记录超出范围。');
      return p;
    }
    const group=ptr(ptr(24,24)+16,32),count=w(group+24);
    check(count&&count<=2048&&count===w(group+26),'材质表长度异常。');
    const table=ptr(group+16,8*count),shaders=[];
    for(let i=0;i<count;i++){
      const sh=ptr(table+8*i,64),effect=u(sh),info=ptr(sh+32,8),n=b(info+1);
      const slots=n?ptr(sh+16,n*8):0,handles=new Map();
      for(let j=0;j<n;j++){
        const slot=slots+j*8;
        if(!q(slot))continue;
        const obj=ptr(slot,56),name=ptr(obj+48,16);
        // Usually adjacent. At a page boundary the 16-byte name prefix
        // can precede the handle by more than one record.
        const prefix=u(name)-base-5;
        check(!u(name+4)&&prefix>=0&&!(prefix%16)&&prefix+16<=cpu&&q(prefix)===6n&&u(prefix+12)===0,
          '不支持此车的贴图名称记录。');
        handles.set(j,{obj,name,prefix,key:q(name+8),token:u(prefix+8)});
      }
      shaders.push({sh,effect,info,slots,handles});
    }
    return {d,u,w,b,q,ptr,group,count,table,shaders};
  }
  function keys(buffer){
    const ids=new Set();
    for(const s of inspect(buffer).shaders)for(const {key} of s.handles.values())
      if(key!==DUMMY.key)ids.add(hex(key));
    return [...ids].sort();
  }
  function profile(reader,s,cabin){
    const {ptr,w,u,b,q}=reader,{sh,info,slots,handles}=s;
    const data=ptr(sh+8,576);
    check(BODY.has(s.effect)&&w(sh+58)===576&&slots===data+360&&ptr(data,8)===data+8&&
      b(info)===1&&b(info+1)===23&&b(info+4)===98&&
      !q(sh+24)&&!q(sh+40)&&!q(sh+48)&&!q(data+544)&&!q(data+552)&&!q(data+560)&&!q(data+568),
      '底车双层车标材质布局不匹配。');
    const bindings=new Map(),values=new Map(),seen=new Set();
    for(let i=0;i<98;i++){
      const k=u(info+i*8+8),v=u(info+i*8+12);
      if(textures.has(k)){
        const j=v>>>2&255;
        check(!(v&3)&&handles.has(j)&&!bindings.has(j)&&!seen.has(k),'车标贴图参数不完整。');
        bindings.set(j,textures.get(k));seen.add(k);
      }
      if(scalars.has(k)){
        const [off,enamel,trim]=scalars.get(k);
        check((v&3)===3&&(v>>>22&7)===1&&(v>>>8&511)===off,'车标材质参数类型不符。');
        values.set(8+off,cabin?trim:enamel);
      }
    }
    check(seen.size===textures.size&&values.size===scalars.size,'底车缺少可用的车标材质参数。');
    const neutral=[...bindings].find(([,label])=>label==='neutral')[0];
    return {data,bindings,values,detail:handles.get(neutral)};
  }
  function copyShader(r,reader,s,refs,cabin){
    const {clone,link,dword,long,floats}=r;
    const {data,bindings,values,detail}=profile(reader,s,cabin);
    const target=clone(s.sh,64),body=clone(data,576),slots=body+360;
    link(target+8,body);link(target+16,slots);
    link(target+32,clone(s.info,800));link(body,body+8);
    for(const [delta,value] of values)floats(body+delta,[value]);
    for(const [j,h] of s.handles){
      const obj=clone(h.obj,80),name=r.alloc(32)+16;
      r.bytes.copyWithin(name-16,h.prefix,h.prefix+16);
      r.bytes.copyWithin(name,h.name,h.name+16);
      link(slots+8*j,obj);link(obj+48,name);link(name,name-11);
      const kind=bindings.get(j),ref=kind==='detail'?detail:refs[kind];
      if(ref){dword(name-8,ref.token);long(name+8,ref.key)}
    }
    return target;
  }
  // Choose an opaque shader that actually dresses the donor's cockpit in
  // this level. A far level commonly folds the cabin into the body shader.
  function cabinSample(samples,gpu){
    let best=samples[0],score=0;
    for(const sample of samples){
      const {n,fields}=sample.draw.vb;
      let hits=0;
      for(let i=0;i<n;i++){
        const v=gpu.getUint8(fields[1].offset+i*4+3);
        if(v>=40&&v<=55)hits++;
      }
      if(hits>score){best=sample;score=hits}
    }
    return best;
  }
  const passes=(enamel,cabin)=>[...(enamel?['badge']:[]),...(cabin?['cabin']:[])];
  mesh.linkBadges=function linkBadges(r,input,levels,badge){
    const reader=inspect(input.buffer),refs=normalize(badge);
    const {count,table,group}=reader;
    for(const s of reader.shaders)for(const {key,token} of s.handles.values()){
      check(![refs.color,refs.normal].some(k=>key===k.key||token===k.token),
        '车标使用了底车已有的贴图标识，请重新选择原版底车。');
    }
    const kinds=passes(badge.enamel!==false,badge.cabin),total=count+levels.length*kinds.length;
    check(kinds.length&&total<=2048,'底车的材质槽不足。');
    const slots=r.alloc(total*8);
    r.bytes.copyWithin(slots,table,table+8*count);
    for(const [i,lod] of levels.entries()){
      const samples=lod.sources.filter(({draw})=>BODY.has(draw.effect)&&draw.vb.fields[3]&&draw.vb.fields[4]);
      check(samples.length,'底车缺少可用的双层贴图通道。');
      for(const [j,kind] of kinds.entries()){
        const cabin=kind==='cabin',sample=cabin?cabinSample(samples,input.gpu):samples[0];
        const shader=count+i*kinds.length+j;
        const cloned=copyShader(r,reader,reader.shaders[sample.draw.shader],refs,cabin);
        r.link(slots+shader*8,cloned);
        lod[kind]={shader,sample};
      }
    }
    r.link(group+16,slots);r.word(group+24,total);r.word(group+26,total);
  };
  // In the native layout the fourth byte selects a material surface.
  // 120 is the exterior enamel, separate from body/mirror paint selectors.
  mesh.badgeSelector=120;
  mesh.surfaceSelector=part=>{
    if(!part.cabinFinish)return mesh.badgeSelector;
    const selector=V.cabin.finishes[part.cabinFinish]?.selector;
    check(selector&&(part.role==='内饰'||V.cabin.trim(part))&&part.badgeUV&&!part.paintable,'内饰材质与分件分类不符。');
    return selector;
  };
  const quant=x=>Math.max(0,Math.min(1023,Math.round(511.5*(x+1))));
  function tangents({positions:p,normals:n,ids, badgeUV:uv}){
    const t=new Float64Array(p.length),b=new Float64Array(p.length);
    for(let j=0;j<ids.length;j+=3){
      const a=ids[j],x=ids[j+1],y=ids[j+2];
      const du=uv[2*x]-uv[2*a],dv=uv[2*x+1]-uv[2*a+1];
      const eu=uv[2*y]-uv[2*a],ev=uv[2*y+1]-uv[2*a+1];
      const sign=Math.sign(du*ev-dv*eu);
      for(let k=0;k<3;k++){
        const dx=p[3*x+k]-p[3*a+k],dy=p[3*y+k]-p[3*a+k];
        const along=(dx*ev-dy*dv)*sign,across=(dy*du-dx*eu)*sign;
        for(let v=j;v<j+3;v++){
          const i=3*ids[v]+k;t[i]+=along;b[i]+=across;
        }
      }
    }
    const result=new Uint32Array(p.length/3);
    for(let i=0;i<p.length;i+=3){
      const x=n[i],y=n[i+1],z=n[i+2],dot=x*t[i]+y*t[i+1]+z*t[i+2];
      let u=t[i]-x*dot,v=t[i+1]-y*dot,w=t[i+2]-z*dot;
      let length=Math.hypot(u,v,w);
      if(length<1e-10){
        if(Math.abs(x)>Math.abs(z)){u=-y;v=x;w=0}
        else{u=0;v=-z;w=y}
        length=Math.hypot(u,v,w);
      }
      check(length>0&&Number.isFinite(length),'车标切线无效。');
      const hand=(y*w-z*v)*b[i]+(z*u-x*w)*b[i+1]+(x*v-y*u)*b[i+2];
      result[i/3]=quant(u/length)|quant(v/length)<<10|quant(w/length)<<20|(hand<0?0xc0000000:0);
    }
    return result;
  }
  mesh.badgeVertices=function badgeVertices(vb,part){
    const d=new DataView(vb.bytes.buffer),uv=part.badgeUV,selector=mesh.surfaceSelector(part);
    part.badgeTangents??=tangents(part);
    for(const {ch,start,width} of vb.lanes){
      if(ch===3||ch===4){
        for(let i=0;i<uv.length;i++){
          if(width===4)d.setInt16(start+i*2,Math.round(uv[i]*8192),true);
          else d.setFloat32(start+i*4,uv[i],true);
        }
      }else if([1,11,12,13].includes(ch)){
        for(let i=0;i<vb.count;i++){
          const value=ch===1?selector<<24:ch===11?part.badgeTangents[i]:ch===12?0x3f808000:0;
          d.setUint32(start+4*i,value,true);
        }
      }
    }
  };
  function verifySurface(gpu,draw,part){
    const {n,fields}=draw.vb;
    check(n===part.badgeUV.length/2&&fields[1]?.width===4&&fields[11]?.width===4,'车标顶点数量或格式异常。');
    const tang=part.badgeTangents??=tangents(part),selector=mesh.surfaceSelector(part);
    for(let i=0;i<n;i++){
      check(gpu.getUint32(fields[1].offset+4*i,true)===(selector<<24)>>>0,part.cabinFinish?'内饰表面选择异常。':'车标表面选择异常。');
      check(gpu.getUint32(fields[11].offset+4*i,true)===tang[i],'车标法线贴图方向异常。');
    }
    for(const channel of [3,4]){
      const f=fields[channel];
      check(f&&(f.width===4&&f.format===40||f.width===8&&f.format===66),'车标缺少纹理坐标。');
      for(let i=0;i<part.badgeUV.length;i++){
        const u=part.badgeUV[i],match=f.width===4?
          gpu.getInt16(f.offset+i*2,true)===Math.round(u*8192):gpu.getFloat32(f.offset+i*4,true)===u;
        check(match,'车标纹理坐标未写入指定的图集区域。');
      }
    }
  }
  function verifyShader(reader,s,refs,cabin){
    const {bindings,values,data,detail}=profile(reader,s,cabin);
    for(const [off,value] of values)
      check(reader.d.getFloat32(data+off,true)===value,cabin?'成品的内饰材质参数异常。':'成品的车标材质参数异常。');
    for(const [j,kind] of bindings){
      const ref=kind==='detail'?detail:refs[kind],h=s.handles.get(j);
      if(ref)check(ref.key===h.key&&ref.token===h.token,'车标贴图标识与成品材质不符。');
    }
  }
  mesh.verifyBadgeParts=function verifyBadgeParts({buffer,levels,gpu},parts,badge){
    const kinds=passes(parts.some(p=>p.badgeUV&&!p.cabinFinish),parts.some(p=>p.cabinFinish));
    const reader=inspect(buffer),refs=normalize(badge),first=reader.count-levels.length*kinds.length;
    const stats={draws:0,vertices:0,layers:levels.length,selectors:[],shaders:[]};
    for(let i=0;i<first;i++)for(const h of reader.shaders[i].handles.values())
      check(h.key!==refs.color.key&&h.key!==refs.normal.key,'车标贴图影响了其他材质。');
    for(const [k,level] of levels.entries()){
      const start=first+k*kinds.length;
      check(level.length===parts.length&&first>0,'成品的图集绘制数量异常。');
      for(const [j,kind] of kinds.entries()){
        verifyShader(reader,reader.shaders[start+j],refs,kind==='cabin');
        stats.shaders.push(start+j);
      }
      for(const [i,draw] of level.entries()){
        if(!parts[i].badgeUV){check(draw.shader<first,'车标材质影响了其他零件。');continue}
        const shader=start+kinds.indexOf(parts[i].cabinFinish?'cabin':'badge');
        check(draw.shader===shader,'内饰或车标材质绑定错误。');
        verifySurface(gpu,draw,parts[i]);
        const selector=mesh.surfaceSelector(parts[i]);
        if(!stats.selectors.includes(selector))stats.selectors.push(selector);
        stats.draws++;stats.vertices+=draw.vb.n;
      }
    }
    check(stats.draws>0,'车标已丢失。');
    return stats;
  };
  function verify(buffer,sections,badge){
    const output=V.native.fragment.layout(buffer);
    return mesh.verifyBadgeParts(output,mesh.split(sections,output.levels.length,1152),badge);
  }
  // Reopen from ZFT alone, including packages without a source project.
  // One or both private materials can be present. Every level must own and
  // use the same set, and each draw must have one unambiguous selector.
  function surfaces(buffer,parsed,expected){
    const matches=new Map(),reader=inspect(buffer);
    const {levels,gpu}=parsed||V.native.fragment.layout(buffer);
    const slots=[];
    for(const [i,s] of reader.shaders.entries()){
      if(!BODY.has(s.effect))continue;
      const key=j=>s.handles.get(j)?.key;
      if(key(0)>0xffff56e7c92d3d03n&&key(13)>key(0)&&key(0)===key(8)&&key(13)===key(21))slots.push(i);
    }
    if(!expected&&!slots.length)return matches;
    const first=reader.count-slots.length,stride=slots.length/levels.length;
    check((stride===1||stride===2)&&first>0&&slots.every((id,i)=>id===first+i),'图集材质表与精度层不匹配。');
    const handles=reader.shaders[first].handles;
    const refs=normalize({color:handles.get(0),normal:handles.get(13)});
    if(expected)check(expected[0]===hex(refs.color.key)&&expected[1]===hex(refs.normal.key),'模型没有引用本车图集。');
    const kinds=[];
    for(const [i,level] of levels.entries()){
      const used=new Set();
      for(const draw of level){
        if(draw.shader<first)continue;
        const j=draw.shader-first-i*stride;
        check(j>=0&&j<stride,'精度层交叉引用图集材质。');
        const {n,fields}=draw.vb;
        check(n>0&&fields[1]?.width===4,'图集缺少表面选择器。');
        const selector=gpu.getUint8(fields[1].offset+3),finish=V.cabin?.fromSelector(selector);
        check(selector===mesh.badgeSelector||finish,'无法识别成品图集表面。');
        const cabin=!!finish;
        if(kinds[j]===undefined)kinds[j]=cabin;
        check(kinds[j]===cabin&&(stride===1||cabin===(j===1)),'内饰与车标材质混用。');
        for(let v=0;v<n;v++)check(gpu.getUint32(fields[1].offset+v*4,true)===(selector<<24)>>>0,'图集表面选择器不一致。');
        if(expected){
          const {readUV,readBadgeNormals}=V.native.fragment;
          const uv=readUV(gpu,draw,3),normal=readBadgeNormals(gpu,draw);
          const tolerance=fields[3].width===fields[4].width?0:.5/8192;
          check(uv.every((q,k)=>q>=0&&q<=1&&Math.abs(q-normal[k])<=tolerance),'图集底色和法线坐标不一致。');
        }
        if(!used.has(j)){
          verifyShader(reader,reader.shaders[draw.shader],refs,cabin);
          used.add(j);
        }
        matches.set(draw.index,finish||null);
      }
      check(used.size===stride,'当前精度层缺少图集绘制。');
    }
    return matches;
  }
  const draws=(buffer,parsed)=>new Set(surfaces(buffer,parsed).keys());
  C.badgeMaterials={keys,verify,draws,surfaces};
})();
