// Static source → native rest space. Numbered sockets are used only by the
// legacy Phoenix path, never as fallbacks for a supplied rig.
(() => {
  "use strict";
  const V=globalThis.VW ||= {};
  const C=V.compiler ||= {};
  const phoenixMounts = {
    lf:[-.790439,1.368221,-.060724,223], rf:[.790438,1.368222,-.060724,258],
    lr:[-.762595,-1.361905,-.060495,188], rr:[.762863,-1.361905,-.060495,195]
  };
  const limits={hi:[280000,450000], mid:[98000,175000], base:[29000,54000]};
  // Each e.g. [-1,3,2] selects signed GLB axes for native X right, Y front, Z up.
  const axes={"+Z":[-1,3,2],"-Z":[1,-3,2],"+X":[3,1,2],"-X":[-3,-1,2]};
  const wheelName=/^(?:t[iy]re|rim|caliper|rotor|control[ _]arm|wheel)[ _-]?(?:lf|rf|lr|rr|fl|fr|rl)$/i;
  const follows={body:"车身",leftDoor:"左前门",rightDoor:"右前门",wing:"主动尾翼",
    frontLid:"前盖",rearLid:"后盖",steering:"方向盘",leftMirror:"左后视镜",rightMirror:"右后视镜",frontBumper:"前保险杠",rearBumper:"后保险杠"};
  // Compatibility for the legacy Phoenix path only. Every stock add-on
  // supplies its actual donor rig, including when a joint is absent.
  const phoenixSockets={
    body:{name:"chassis",index:0},leftDoor:{name:"door_dside_f",index:51},
    rightDoor:{name:"door_pside_f",index:61},frontLid:{name:"bonnet_mesh",index:13},
    rearLid:{name:"boot_mesh",index:17},steering:{name:"steeringwheel",index:135},
    leftMirror:{name:"mirror_l",index:54},rightMirror:{name:"mirror_r",index:66},
    frontBumper:{name:"bumper_f",index:25},rearBumper:{name:"bumper_r",index:41}
  };
  const check=(ok,why)=>{if(!ok)throw Error("车身适配 · "+why)};
  const center=(b,i)=>(b[i]+b[i+3])/2;
  const extent=(b,i)=>b[i+3]-b[i];
  const reorient=(box,axes)=>{
    const result=[];
    for(let i=0;i<3;i++){
      const src=Math.abs(axes[i])-1;
      result[i]=axes[i]>0?box[src]:-box[src+3];
      result[i+3]=axes[i]>0?box[src+3]:-box[src];
    }
    return result;
  };
  // Do not match front fenders (wingLFHigh), wing mirrors or a front aero blade.
  // Direction and location come from the original rest pose, never from a drag.
  function isWingPart(src,front,bounds) {
    if(!/^(?:(?:rear|active)[ _-]?)?(?:wing|spoiler|尾翼|主动尾翼)(?:[._ -]\d+)?$/i.test(src?.name?.trim()) ||
        !Object.hasOwn(axes,front)||!src.bounds||!bounds)return false;
    const axis=axes[front][1],i=Math.abs(axis)-1;
    return (center(src.bounds,i)-center(bounds,i))*Math.sign(axis)<-.25*extent(bounds,i);
  }
  // Housing, cap and lens can belong to the same node. Prefer explicit
  // user choices, then specific material names over the common mesh name.
  function mirrorLens(src,edit={}) {
    if(typeof edit.mirrorLens==="boolean")return edit.mirrorLens;
    const text=String(src.material||"").toLowerCase().replace(/[._ -]/g,"");
    if(/paint|carbon|plastic|trim|frame|case|housing|cover|mount|backface|bracket|底座|镜壳|支架/.test(text))return false;
    // Small BLEND glass inserts may be indicators on the housing.
    return /mirror(?:left|right|center|centre|glass|lens|reflect|[lr]glass)|glassmirror|镜片|镜面/.test(text)||
      /glass|reflect|镜片|镜面/i.test(src.name||"")||/^(?:m\d+)?(?:mirror|镜片)$/.test(text);
  }
  const mirrorMount=src=>/mirror[ _-]?(base|mount|bracket)|镜座|后视镜支架/i.test(src.name||"");
  function mirrorSocket(bones,side) {
    const base=bones?.find(b=>b.name==="mirror_"+side);
    if(!base)return;
    const valid=bones.filter(b=>b.parent===base.index&&
      ["mirrorglass_"+side,"mirror_"+side+"_glass","mirror_glass_"+side].includes(b.name));
    if(valid.length===1)return valid[0];
  }
  function targetRig(rig,warnings) {
    if(rig===undefined || rig===null) return {mounts:phoenixMounts,sockets:phoenixSockets,warnings};
    check(Array.isArray(rig.bones)&&rig.bones.length===rig.count&&rig.bones[0]?.name==="chassis"&&
      rig.bones.every((b,i)=>b.index===i&&b.world?.length===16&&b.world.every(Number.isFinite))&&
      rig.bounds?.length===6&&rig.bounds.every(Number.isFinite)&&[0,1,2].every(i=>extent(rig.bounds,i)>0),
      "底车骨架信息不完整，请重新读取底车。");
    const nodes=new Map(rig.bones.map(b=>[b.name,b])), mounts={};
    check(nodes.size===rig.count,"底车骨骼名称重复。");
    for(const k of Object.keys(phoenixMounts)) {
      const pivot=nodes.get("wheel_"+k), xyz=rig.mounts?.[k];
      check(pivot&&xyz?.length>=3&&[0,1,2].every(i=>Math.abs(xyz[i]-pivot.world[12+i])<1e-5),
        "底车四个轮位必须与轮骨骼一致。");
      mounts[k]=[xyz[0],xyz[1],xyz[2],pivot.index];
    }
    const middle=axis=>Object.values(mounts).reduce((s,p)=>s+p[axis],0)/4;
    const midX=middle(0), midY=middle(1);
    // A rear-engine car can have a front luggage compartment called "boot".
    // The latch is a better location signal than a hinge near the cabin.
    const lids={};
    for(const lid of ["bonnet","boot"]) {
      const node=nodes.get(lid+"_mesh")||nodes.get(lid);
      if(!node)continue;
      const point=nodes.get(lid+"_latch")||nodes.get(lid+"_lock")||node;
      const side=point.world[13]>midY?"front":"rear";
      if(!lids[side])lids[side]=node.name;
    }
    const driver=nodes.get("door_dside_f"), passenger=nodes.get("door_pside_f");
    const driverLeft=driver?driver.world[12]<(passenger?.world[12]??midX):
      !passenger||passenger.world[12]>midX;
    // A donor may have a static spoiler AND a moving wing. Bind to the wing
    // in active_aero's verified subtree, never to an unrelated static spoiler.
    const active=nodes.get("active_aero"),wing=nodes.get("wing");
    const movingWing=active&&wing&&wing.index>active.index&&wing.index<active.end?wing:active;
    const sockets={body:nodes.get("chassis"),leftDoor:driverLeft?driver:passenger,
      rightDoor:driverLeft?passenger:driver,wing:movingWing,
      frontLid:nodes.get(lids.front),rearLid:nodes.get(lids.rear),
      steering:nodes.get("steeringwheel"),leftMirror:nodes.get("mirror_l"),rightMirror:nodes.get("mirror_r"),
      frontBumper:nodes.get("bumper_f"),rearBumper:nodes.get("bumper_r")};
    function pick(role,...labels) {
      for(const label of labels) if(nodes.has(label))return nodes.get(label).index;
      const note="底车缺少对应的"+role+"骨骼，相关分件已固定在车身。请检查活动和损坏效果。";
      if(!warnings.includes(note))warnings.push(note);
      return 0;
    }
    return {mounts,bounds:rig.bounds,midX,midY,lids,pick,driverLeft,sockets,warnings};
  }
  function attachmentInfo(rig,key) {
    const socket=Object.hasOwn(follows,key)?targetRig(rig,[]).sockets[key]:null;
    return {supported:!!socket,name:socket?.name??"",index:socket?.index??null};
  }
  function plateOwner(rig,node){
    while(node&&/^(plate_[fr]|platelight\d*)$/.test(node.name))node=rig.bones[node.parent];
    if(!node)return;
    if(node.name==='chassis'||node.name==='bodyshell')return '车身';
    if(node.name==='bumper_r')return '后保险杠';
    if(node.name==='bumper_f')return '前保险杠';
    // A mid-engine donor can have a front "boot" and rear "bonnet".
    const sockets=targetRig(rig,[]).sockets;
    for(const key of ['frontLid','rearLid']){
      const lid=sockets[key];
      if(lid&&(node===lid||node.name===lid.name.replace(/_mesh$/,'')))return follows[key];
    }
  }
  function follow(key,target) {
    check(typeof key==="string"&&Object.hasOwn(follows,key),"未知的跟随部件。");
    const socket=target.sockets[key];
    if(socket)return socket.index;
    const note="参考车没有可用的"+follows[key]+"，相关分件已固定在车身。请重新选择跟随对象或参考车。";
    if(!target.warnings.includes(note))target.warnings.push(note);
    return 0;
  }
  function landmarks(parts,box,warnings,target) {
    const {mounts}=target;
    const wheels={};
    for(const p of parts) {
      if(!p.wheel) continue;
      const b=p.box, dz=extent(b,2),dy=extent(b,1);
      if (Math.min(dy,dz)<extent(box,1)*.055 || Math.max(dy,dz)>Math.min(dy,dz)*1.35 ||
        extent(b,0)>dz*1.42) continue;
      const key=(center(b,0)<center(box,0)?"l":"r")+(center(b,1)>center(box,1)?"f":"r");
      const score=Math.min(dz,dy)*(/tyre|tire|轮胎/i.test(p.src.name)?2:1);
      if (!wheels[key]||wheels[key].score<score) wheels[key]={score,center:[0,1,2].map(i=>center(b,i))};
    }
    const keys=Object.keys(mounts);
    if (keys.every(k=>wheels[k])) {
      const mean = (table,i,sign=()=>1)=>keys.reduce((s,k)=>s+table[k][i]*sign(k),0)/4;
      const src = Object.fromEntries(keys.map(k=>[k,wheels[k].center]));
      const side=k=>k[0]==="l"?-1:1, end=k=>k[1]==="f"?1:-1;
      const scaleY=mean(mounts,1,end)/mean(src,1,end);
      const scaleX=mean(mounts,0,side)/mean(src,0,side);
      if ([scaleX,scaleY].every(n=>Number.isFinite(n)&&n>0) && scaleX/scaleY>.55&&scaleX/scaleY<1.6) {
        const scale=[scaleX,scaleY,scaleY];
        const origin=scale.map((n,i)=>mean(mounts,i)-n*mean(src,i));
        return {method:"wheels",wheels:src,scale,origin};
      }
    }
    warnings.push("未找到四个可靠轮心，已根据车身长宽近似定位。请检查轴向、座位和轮拱。");
    check(extent(box,0)>0&&extent(box,1)>0,"无法确定车身长宽，请检查车头方向和模型比例。");
    const b=target.bounds;
    const y=(b?extent(b,1):4.91)/extent(box,1), x=(b?extent(b,0):1.845)/extent(box,0);
    return {method:"bounds",wheels:{},scale:[x,y,y],origin:[
      (b?center(b,0):0)-x*center(box,0),(b?center(b,1):0)-y*center(box,1),(b?b[2]:-.404)-y*box[2]]};
  }
  function bone(p,x,y,target) {
    const {mounts,pick,lids,midX=0,midY=0,driverLeft=true}=target;
    const glass=target.panes?.get(p.src.id);
    const left=glass==='left'||glass!=='right'&&x<midX, front=y>=midY, name=p.src.name, side=left?"l":"r";
    if(p.edit.attach!==undefined)return follow(p.edit.attach,target);
    if(p.edit.member!==undefined){
      if(!p.edit.member)return 0;
      const node=V.members.socket(p.edit.member,target.memberBones||[]);
      check(node,'参考车没有可用的「'+p.edit.member+'」绑定。请返回对应步骤，改选跟随对象或恢复分组。');
      return node.index;
    }
    if(p.wing)return follow("wing",target);
    if(p.wheel) return mounts[side+(front?"f":"r")][3];
    const slot=(fallback,role,...labels)=>pick?pick(role,...labels):fallback;
    if(p.edit.glassBinding!==undefined){
      const key=p.edit.glassBinding;
      check(p.role==='玻璃'&&Object.hasOwn(V.glass.socket,key),'请检查分件 '+p.src.id+' 的玻璃分类。');
      if(key==='body')return 0;
      if(p.edit.windowMode==='fixed'){
        const door=target.sockets[key+'Door'];
        check(door,'参考车缺少指定侧的车门，请改选玻璃归属。');
        return door.index;
      }
      const node=target.memberBones?.find(b=>b.name===V.glass.socket[key]);
      check(node,'参考车缺少指定的车窗节点，请更换参考车或重新绑定玻璃。');
      return node.index;
    }
    if(p.edit.windowMode==='body')return 0;
    if(p.edit.windowMode==='fixed')return follow(left?'leftDoor':'rightDoor',target);
    if(p.edit.windowMode==='moving'){
      const node=target.memberBones?.find(b=>b.name==='window_'+side+'f');
      check(node,'参考车没有此侧独立车窗，请改选随门固定。');
      return node.index;
    }
    const rear=/door(?:card|handle)?[ _-]?[lr]r|rear[ _-]?door|后[左右]?门/i.test(name);
    const door=(left===driverLeft?"dside_":"pside_")+(rear?"r":"f");
    if(p.role==="车门") {
      if(/handle|把手/i.test(name))return slot(left?53:65,"门把手","handle_"+door,"door_"+door);
      return slot(left?51:61,"车门","door_"+door);
    }
    if(p.role==="后视镜"){
      if(/rearview|中央/i.test(name))return slot(114,"中央后视镜","mirror");
      if(p.lens){
        const lens=mirrorSocket(target.memberBones,side);
        if(lens)return lens.index;
        const warning="未找到独立的"+(left?"左":"右")+"镜片节点，镜片随镜壳运动。";
        if(!target.warnings.includes(warning))target.warnings.push(warning);
      }else if(mirrorMount(p.src)){
        const shell=target.memberBones?.find(b=>b.name==="mirror_"+side);
        const mount=target.memberBones?.[shell?.parent];
        if(mount&&["mirror_"+side+"_parent","mirrorbase_"+side,"mirror_mount_"+side].includes(mount.name))
          return mount.index;
      }
      return slot(left?54:66,"侧后视镜","mirror_"+side);
    }
    if(p.role==="前盖") return slot(13,"前盖",lids?.front);
    if(p.role==="后盖") return slot(17,"后盖",lids?.rear);
    if(p.role==="车牌") return slot(front?40:8,"车牌",front?"plate_f":"plate_r");
    if(p.role==="玻璃"){
      if(glass==='body'||/lens|lamp|drl|light|透镜|灯罩/i.test(name))return 0;
      if(glass==='front'||glass==='rear')
        return slot(glass==='front'?275:276,'风挡',V.glass.socket[glass]);
      if(p.sideSockets)return slot(0,"后侧窗",...p.sideSockets);
      const edge=target.bounds?extent(target.bounds,0)*.245:.46;
      const sideWindow=glass==='left'||glass==='right'||/glass[lr]f|window_[lr]f|侧窗/i.test(name);
      if(sideWindow||Math.abs(x-midX)>edge){
        const longitudinal=target.bounds&&extent(target.bounds,1);
        // Exclude front/rear optics based on their rest position too.
        if(!sideWindow&&longitudinal&&Math.abs(y-midY)>.30*longitudinal)return 0;
        const socket="window_"+side+"f",middle="window_"+side+"m";
        const middleNode=target.memberBones?.find(b=>b.name===middle);
        const axis=target.memberBones?.find(b=>b.name===socket);
        const doorNode=target.sockets[left?'leftDoor':'rightDoor'];
        const fixed=/fixed|frame|pillar|seal|trim|blackglass|固定|框|立柱/i.test(name+' '+p.src.material);
        // Large joined canopy panes and their borders cannot follow the
        // stock roll-down motor without dragging the roof through the door.
        if(doorNode&&(!axis&&target.memberBones||fixed||target.canopies.some(b=>[0,1,2].every(i=>
          p.box[i]>=b[i]-target.sourceWidth*.02&&p.box[i+3]<=b[i+3]+target.sourceWidth*.02))))return doorNode.index;
        const height=target.fit.origin[2]+center(p.box,2)*target.fit.scale[2];
        if(middleNode&&axis&&middleNode.parent===doorNode?.index&&
           Math.abs(height-middleNode.world[14])+.05<Math.abs(height-axis.world[14]))return middleNode.index;
        return slot(left?59:69,"前侧窗",socket);
      }
      return slot(front?275:276,"风挡",front?"windscreen":"windscreen_r");
    }
    if(/steering[ _-]?wheel|方向盘/i.test(name))return slot(135,"方向盘","steeringwheel");
    if(/doorcard|门内衬/i.test(name))return slot(left?52:62,"门内衬","doorcard_"+door,"door_"+door);
    if(/bumperf|前保险杠|前唇/i.test(name))return slot(25,"前保险杠","bumper_f");
    if(/bumperr|后保险杠|后扩散器/i.test(name))return slot(41,"后保险杠","bumper_r");
    if(/trunkbadge|trunkemblem/i.test(name))return slot(17,"盖板车标",front?lids?.front:lids?.rear);
    return 0;
  }
  // Track is a total axle-width change, applied after fitting. It must not
  // scale the shell, change its origin or affect the reduction of any mesh.
  function trackDelta(track,key) {
    const amount=track?.[key[1]==='f'?'front':'rear']??0;
    check(Number.isFinite(amount)&&Math.abs(amount)<=.3,"前后轮距的调整量应在 ±300 毫米内。");
    return (key[0]==='l'?-.5:.5)*amount;
  }
  function corner(p,fit,target) {
    const at=j=>fit.origin[j]+center(p.box,j)*fit.scale[j];
    return (at(0)<(target.midX??0)?"l":"r")+(at(1)>=(target.midY??0)?"f":"r");
  }
  function wheelDelta(key,fit,target) {
    if(fit.method!=="wheels")return [0,0,0];
    return fit.origin.map((o,j)=>target.mounts[key][j]-o-fit.scale[j]*fit.wheels[key][j]);
  }
  function transform(p,fit,map,target,reference=false) {
    const {scale,origin}=fit,{src,edit,role}=p;
    const input=src.positions,ns=src.normals;
    const positions=new Float32Array(input.length), normals=new Float32Array(input.length);
    const axis=map.map(v=>Math.abs(v)-1),sign=map.map(Math.sign);
    const pivot=axis.map((a,i)=>origin[i]+center(p.box,i)*scale[i]);
    const attach=reference?0:bone(p,pivot[0],pivot[1],target);
    const delta=p.wheel?wheelDelta(corner(p,fit,target),fit,target):[0,0,0];
    for(let i=0;i<input.length;i+=3) {
      for(let j=0;j<3;j++) {
        const a=axis[j];
        positions[i+j]=origin[j]+delta[j]+input[i+a]*sign[j]*scale[j];
        normals[i+j]=ns[i+a]*sign[j]/scale[j];
      }
      const l=Math.sqrt(normals[i]**2+normals[i+1]**2+normals[i+2]**2);
      if (l>0) {normals[i]/=l;normals[i+1]/=l;normals[i+2]/=l;}
      else normals[i+2]=1;
    }
    const socket=p.lens&&target.memberBones?.[attach];
    return {id:src.id,name:src.name,material:src.material,color:edit.color||src.color,
      role,sourceRole:src.role,member:edit.member,damage:edit.damage,paintable:!p.lens&&V.model.isPaintable(src,{...edit,role}),
      mirrorLens:!!p.lens,mirrorSocket:socket&&/mirror.*glass/.test(socket.name)?socket.name:null,
      lampLens:role==='车灯'&&src.alphaMode==='BLEND'&&src.alpha>0&&src.alpha<.8,
      bone:attach,positions,normals,indices:src.indices};
  }
  // Reduction is a property of the source, not the last operation. Use an
  // unchanged primitive even if its islands have been reassigned or hidden.
  // Share the arrays of unaffected sections, including the common unsplit case.
  function referenceParts(model,raw,fit,map,target,includeWheels){
    const byId=new Map(raw.map(p=>[p.id,p])),out=[];
    // A partial extraction leaves the original ID on the unselected remainder.
    // Compute the budget from the uncut mesh without caching it as that remainder.
    const partial=new Set(model.parts.filter(x=>x.id===x.sourceId).map(x=>x.id));
    for(const src of (model._original||model).parts){
      const wheel=src.role==="车轮"||wheelName.test(src.name);
      if(wheel&&!includeWheels)continue;
      const part=partial.has(src.id)?null:byId.get(src.id);
      const ref=part||transform({src,role:src.role,wheel,box:reorient(src.bounds,map),edit:{}},fit,map,target,true);
      out.push(partial.has(src.id)?{...ref,id:src.id+'#uncut'}:ref);
    }
    return out;
  }
  // Rotate reduced geometry about the saved source-space mounting point. Use
  // inverse-transpose scaling for normals when the track and length scales differ.
  function tiltSection(section,tilt,fit,map){
    const {scale,origin}=fit;
    for(const normal of [false,true]){
      const data=normal?section.normals:section.positions;
      const source=new Float32Array(data.length);
      for(let n=0;n<data.length;n+=3)for(let i=0;i<3;i++){
        const a=map[i],v=normal?data[n+i]*scale[i]:(data[n+i]-origin[i])/scale[i];
        source[n+Math.abs(a)-1]=Math.sign(a)*v;
      }
      V.members.rotate(source,tilt,normal);
      for(let n=0;n<data.length;n+=3){
        for(let i=0;i<3;i++){
          const a=map[i],v=Math.sign(a)*source[n+Math.abs(a)-1];
          data[n+i]=normal?v/scale[i]:v*scale[i]+origin[i];
        }
        if(normal){
          const length=Math.hypot(data[n],data[n+1],data[n+2])||1;
          for(let j=0;j<3;j++)data[n+j]/=length;
        }
      }
    }
  }
  function prepare(model,edits,options) {
    const front=options.front??"+Z";
    check(Object.hasOwn(axes,front),"未知车头方向。");
    check(model?.parts?.length,"请选择可用的 GLB 车辆。");
    const map=axes[front],warnings=[...(options.rig?.warnings||[])];
    const target=targetRig(options.rig,warnings);
    target.memberBones=(options.rig||options.memberRig)?.bones;
    target.panes=V.glass?.resolve(model,{edits,build:{front}},options.rig||options.memberRig);
    const parts=model.parts.map(src=>{
      const edit=(edits instanceof Map?edits.get(src.id):edits[src.id])||{};
      const role=edit.member?V.members.role(src,edit):edit.role||src.role;
      return {src,role,edit,box:reorient(src.bounds,map),
        sideSockets:role==='玻璃'&&V.glass?.specialSockets(model,src,front,target.panes.get(src.id)),
        lens:role==="后视镜"&&edit.paintable!==true&&mirrorLens(src,edit),
        wing:(role==="车身"||role==="其他")&&isWingPart(src,front,model.bounds),
        wheel:role==="车轮"||(!edit.role&&!edit.member&&wheelName.test(src.name))};
    });
    const fit=landmarks(parts,reorient(model.bounds,map),warnings,target);
    target.fit=fit;target.sourceWidth=extent(reorient(model.bounds,map),0);
    // A one-piece external side pane can have several separate inner surfaces.
    // Match in vehicle coordinates so both layers follow the same door joint.
    const middle=center(reorient(model.bounds,map),0),w=target.sourceWidth;
    target.canopies=parts.filter(p=>p.role==='玻璃'&&!p.edit.hidden&&w>0&&
      extent(p.box,0)>w*.25&&extent(p.box,2)>w*.1&&
      (p.box[0]>=middle-w*.01||p.box[3]<=middle+w*.01)&&
      !/lens|lamp|drl|light|透镜|灯罩/i.test(p.src.name)).map(p=>p.box);
    return {front,map,parts,target,fit,warnings};
  }
  // Source offsets do not participate in calibration. These transforms are
  // also used to put real donor pivots back into the editor's source space.
  function fitFrame(model,edits={},options={}) {
    const {map,target,fit,warnings}=prepare(model,edits,options);
    const mounts=Object.fromEntries(Object.entries(target.mounts).map(([key,p])=>[key,p.slice(0,3)]));
    for(const [key,m] of Object.entries(mounts))m[0]+=trackDelta(options.track,key);
    return {...fit,axes:map.slice(),mounts,warnings};
  }
  // Preview the exact displacement of source wheel meshes in GLB units.
  // A local drag stays separate from this derived placement and is added once.
  function wheelPlacement(model,edits={},options={}) {
    const {parts,map,target,fit}=prepare(model,edits,options),result=new Map();
    for(const p of parts)if(p.wheel){
      const key=corner(p,fit,target),delta=wheelDelta(key,fit,target),offset=[];
      delta[0]+=trackDelta(options.track,key);
      map.forEach((axis,j)=>offset[Math.abs(axis)-1]=Math.sign(axis)*delta[j]/fit.scale[j]);
      result.set(p.src.id,offset);
    }
    return result;
  }
  function displacement(offset) {
    if(offset===undefined)return [0,0,0];
    check(Array.isArray(offset)&&offset.length===3&&offset.every(Number.isFinite),"分件偏移量无效。");
    return offset;
  }
  function fit(model,edits={},options={}) {
    const level=options.level??"hi", includeWheels=options.includeWheels===true;
    check(Object.hasOwn(limits,level),"未知精度层。");
    const {front,map,parts,target,fit,warnings}=prepare(model,edits,options);
    const body=displacement(options.bodyOffset);
    const visible=parts.filter(p=>!p.edit.hidden&&!p.edit.noPlate&&(includeWheels||!p.wheel));
    check(visible.length,"没有可编译的可见车身分件。");
    const raw=visible.map(p=>transform(p,fit,map,target));
    if(options.badgeParts)V.badges.apply(raw,options.badgeParts);
    const manual=e=>e.glassBinding!==undefined||e.windowMode!==undefined||e.damage!==undefined||e.cabinFinish!==undefined||e.mirrorLens!==undefined||e.member!==undefined||e.attach!==undefined||e.role!==undefined||
      e.paintable!==undefined||e.offset?.some(Boolean);
    if(options.keepEdits)for(const [i,p] of visible.entries())raw[i].keep=!!manual(p.edit)||!!options.keepIds?.has(p.src.id);
    for(const part of raw)if(part.mirrorLens)part.keep=true;
    const translations=new Map(),tilts=new Map();
    for(const p of visible) {
      if(p.edit.tilt?.degrees)tilts.set(p.src.id,p.edit.tilt);
      const offset=displacement(p.edit.offset);
      const move=map.map((axis,i)=>{
        const j=Math.abs(axis)-1;
        return (offset[j]+(p.wheel?0:body[j]))*Math.sign(axis)*fit.scale[i];
      });
      if(p.wheel)move[0]+=trackDelta(options.track,corner(p,fit,target));
      if(move.some(v=>v!==0))translations.set(p.src.id,move);
    }
    if(parts.some(p=>p.wheel)) warnings.push(includeWheels?
      "已包含源轮组，游戏仍可能生成原车轮胎。请检查是否重叠。":"沿用原车轮组，源轮胎和轮辋只作定位参考。");
    const [maxFaces,maxVertices]=limits[level];
    const reference=referenceParts(model,raw,fit,map,target,includeWheels);
    const faceCount=reference.reduce((t,p)=>t+p.indices.length/3,0);
    // Moderately detailed models still get distinct mid and distant levels.
    const fraction=level==="mid"?.58:level==="base"?.26:1;
    const budget=options.budget??Math.min(maxFaces, Math.max(10000,Math.ceil(faceCount*fraction)));
    check(Number.isSafeInteger(budget)&&budget>0&&budget<=maxFaces,"减面预算超出当前精度层上限。");
    const result=C._reduce(raw,budget,maxVertices,reference);
    const {sections,triangles,vertices}=result;
    const tier=({base:"基础档",mid:"中景",hi:"近景"})[level];
    if(result.sourceTriangles!==triangles) warnings.push(tier+"三角面由 "+
      result.sourceTriangles+" 降至 "+triangles+"，"+result.omittedSections+" 组细节未保留。请检查灯具、门缝和细小部件。");
    if(result.omittedSections) {
      const kept=new Set(sections.map(s=>s.id));
      const lost=visible.find(p=>(p.edit.member||options.keepEdits&&manual(p.edit)||options.keepIds?.has(p.src.id))&&!kept.has(p.src.id));
      check(!lost,tier+'减面时丢失了手动编辑的分件 '+lost?.src.id+'，未生成候选。请检查源模型。');
      const omitted=visible.filter(p=>!kept.has(p.src.id)&&(p.edit.attach||p.edit.offset));
      if(omitted.length)warnings.push(tier+"中有 "+omitted.length+" 个手动调整的分件在简化后未保留，请检查成品。");
    }
    const bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
    for (const section of sections){
      // Apply translations after reduction. A drag must not change cell
      // membership, triangle counts or a part's original left/right binding.
      if(tilts.has(section.id))tiltSection(section,tilts.get(section.id),fit,map);
      const pos=section.positions,move=translations.get(section.id);
      for(let j=0;j<pos.length;j++){
        if(move)pos[j]+=move[j%3];
        const i=j%3,x=pos[j];
        if(x<bounds[i])bounds[i]=x;
        if(x>bounds[i+3])bounds[i+3]=x;
      }
    }
    check(bounds.every(Number.isFinite),"没有有效三角面。");
    check(bounds.every(v=>Math.abs(v)<=4),"几何远离车身中心，请检查分件偏移、车头方向与比例。");
    return {...result,warnings,bounds,fit:{...fit,front,level,includeWheels}};
  }
  // Resolve the clicked surface using the same joint selection as fit().
  // The name alone cannot prove which door or lid will move in the game.
  function ownerPicker(model,edits,options){
    const rig=options.rig||options.memberRig;
    if(!rig)return ()=>null;
    const {parts,target,fit}=prepare(model,edits,options);
    const by=new Map(parts.map(x=>[x.src.id,x]));
    const owners=new Map(Object.entries(target.sockets).filter(([,b])=>b).map(([key,b])=>[b.index,key]));
    return (id,rawIndex=false)=>{
      const part=by.get(id);
      if(!part||part.wheel||part.edit.hidden||part.edit.noPlate)return null;
      const pt=[0,1].map(i=>fit.origin[i]+center(part.box,i)*fit.scale[i]);
      let index;
      try{index=bone(part,pt[0],pt[1],target)}catch{return null}
      if(rawIndex)return index;
      if(!index)return part.edit.attach==='body'?'body':null;
      // E.g. handles and trim may be children of a moving panel. Reaching
      // chassis alone is ambiguous and must not guess a rigid assignment.
      for(let n=0;n<rig.count&&index>0;n++){
        if(owners.has(index))return owners.get(index);
        index=rig.bones[index]?.parent;
      }
      return null;
    };
  }
  Object.assign(C,{fit,fitFrame,wheelPlacement,attachmentInfo,isWingPart,ownerPicker,plateOwner,mirrorLens,mirrorSocket,mirrorMount});
})();
