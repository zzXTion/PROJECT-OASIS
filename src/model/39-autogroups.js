// Store partitions as runs of original face indices per primitive. A large
// assembly can span many materials. Material batches never become controls.
(()=>{
  'use strict';
  const M=globalThis.VW.model;
  const keys=['body','hood','trunk','door_lf','door_rf','door_lr','door_rr','wing','mirror_l','mirror_r','glass',
    'lamp_lf','lamp_rf','lamp_front','lamp_lr','lamp_rr','lamp_rear','lights','wheel_lf','wheel_rf','wheel_lr','wheel_rr',
    'steering','interior','seat_l','seat_r','seat_rear'];
  function check(ok){if(!ok)throw Error('大件归类记录无效，请重新归类。')}
  // Up to four extra sections per door and one mixed rotor per wheel.
  const maxSections=keys.length+4*keys.filter(k=>k.startsWith('door_')).length+
    keys.filter(k=>k.startsWith('wheel_')).length;
  function groupLink(key,right=false){
    check(keys.includes(key));
    if(key.startsWith('wheel_'))return key;
    if(key==='steering')return 'steeringwheel';
    if(key.startsWith('door_'))return 'door_'+(key[5]===(right?'r':'l')?'dside':'pside')+'_'+key[6];
    return 'chassis';
  }
  function lamp(item){
    const {b,c}=item;
    if(Math.abs(c[1])<.14)return 'lights';
    if(b[0]<=0&&b[3]>=0||Math.abs(c[0])<.025)return c[1]>0?'lamp_front':'lamp_rear';
    return 'lamp_'+(c[0]<0?'l':'r')+(c[1]>0?'f':'r');
  }
  function restoreGroups(original,splits,grouping){
    const base=M.splitParts(original,splits);
    if(!grouping)return base;
    const {version,front,cabin,rightHandDrive,cuts,groups,islands}=grouping;
    check((version===1||version===2)&&['+Z','-Z','+X','-X'].includes(front)&&['coupe','sedan','suv'].includes(cabin)&&
      typeof rightHandDrive==='boolean'&&Number.isSafeInteger(islands)&&islands>0&&islands<=60000&&
      Array.isArray(cuts)&&cuts.length<=base.parts.length&&Array.isArray(groups)&&groups.length&&groups.length<=keys.length);
    const todo=new Map(),parts=[];
    let crossings=0;
    let count=base.parts.length;
    for(const cut of cuts){
      check(cut&&typeof cut.id==='string'&&!todo.has(cut.id)&&Array.isArray(cut.spans)&&cut.spans.length>0&&
        cut.spans.length<maxSections&&(count+=cut.spans.length)<=30000);
      if(cut.liners!==undefined){
        check(version===2&&grouping.sideSeams===1&&Array.isArray(cut.liners)&&cut.liners.length>0&&
          (crossings+=cut.liners.length)<=32768);
      }
      todo.set(cut.id,cut);
    }
    check((version===2)===(crossings>0));
    for(const p of base.parts){
      const cut=todo.get(p.id);
      if(!cut){parts.push(p);continue}
      todo.delete(p.id);
      check(cut.n===p.triangles);
      const labels=new Uint8Array(cut.n);
      let used=0;
      for(const [i,runs] of cut.spans.entries()){
        check(Array.isArray(runs)&&runs.length&&runs.length%2===0&&runs.length<=2*cut.n);
        let prev=0;
        for(let j=0;j<runs.length;j+=2){
          const start=runs[j],len=runs[j+1];
          check(Number.isInteger(start)&&Number.isInteger(len)&&start>=prev&&len>0&&start+len<=cut.n&&(used+=len)<cut.n);
          prev=start+len;
          for(let k=start;k<prev;k++){check(!labels[k]);labels[k]=i+1}
        }
      }
      const n=cut.spans.length+1;
      parts.push(...(cut.liners?M.cuts.partitionLiners(p,labels,n,cut.liners):M.partitionFaces(p,labels,n)));
    }
    const ids=new Set(parts.map(p=>p.id)),seen=new Set();
    check(todo.size===0&&ids.size===count);
    for(const g of groups){
      check(g&&keys.includes(g.key)&&!seen.has(g.key)&&Array.isArray(g.ids)&&g.ids.length>0&&g.ids.length<=count);
      seen.add(g.key);
      for(const id of g.ids)check(ids.delete(id));
    }
    const marked=(list=[])=>{
      check(Array.isArray(list)&&list.length<=parts.length);
      const set=new Set(list);
      check(set.size===list.length);
      return set;
    };
    const auxiliary=marked(grouping.auxiliaryDoorIds),roof=marked(grouping.doorRoofIds);
    if(grouping.cabinSurfaceIds!==undefined){
      const surfaces=marked(grouping.cabinSurfaceIds);
      const split=new Set(cuts.flatMap(c=>[c.id,...c.spans.map((_,i)=>c.id+'g'+(i+1))]));
      const interior=new Set(groups.filter(g=>g.key==='interior'||g.key==='steering').flatMap(g=>g.ids));
      for(const p of parts)if(surfaces.delete(p.id)){
        check(split.has(p.id)&&!auxiliary.has(p.id));
        // Partitioned parts are fresh objects. A later manual regroup wins.
        if(interior.has(p.id)){p.role='内饰';p.paintable=false;}
      }
      check(!surfaces.size);
    }
    for(const [j,p] of parts.entries())if(auxiliary.delete(p.id)){
      // Preserve all non-enumerable source vertex maps; never annotate
      // a shared input primitive when a user undoes grouping.
      const item=Object.create(Object.getPrototypeOf(p),Object.getOwnPropertyDescriptors(p));
      item.auxiliaryDoor=true;
      if(roof.delete(p.id))item.doorRoof=true;
      parts[j]=item;
    }
    check(!auxiliary.size&&!roof.size);
    const vertices=parts.reduce((n,p)=>n+p.vertices,0);
    const triangles=parts.reduce((n,p)=>n+p.triangles,0);
    check(!ids.size&&vertices<=8000000&&triangles<=8000000);
    const result={...base,parts,vertices,triangles};
    Object.defineProperties(result,{_original:{value:original},_source:{value:original._source}});
    return result;
  }
  function groupModel(original,spec={}){
    const {splits=[],bindings:manual={},reverseFaces=[]}=spec;
    const base=M.splitParts(original,splits);
    const {items,options}=M.groupItems(base,spec);
    options.document=base.document;
    const {front,cabin,rightHandDrive}=options;
    if(options.dim[1]<=options.dim[0])throw Error('请先核对车头方向，再归类大件。');
    const assigned=M.wheelGroups(items,options),extras=new Map();
    const regular=M.panelGroups(items,options,assigned,extras);
    // A prior crease cut or an explicit assignment takes precedence. Do not
    // repartition a hand-bound source or reinterpret its child bindings.
    const recovered=!Object.keys(manual).length&&regular.length===items.length&&regular.every((p,j)=>p===items[j])
      ?M.sideSeamGroups?.(items,options,assigned,extras):null;
    const regions=recovered||regular;
    const details=M.bodyGroups(regions,options,assigned);
    const recoveredCabin=M.cabinStructure(regions,options,assigned,details,spec),cabinSurfaceIds=[];
    const byPart=new Map(),buckets=new Map(keys.map(k=>[k,[]]));
    const cuts=[],bindings={},reverse=new Set(reverseFaces),flips=[],auxiliaryDoorIds=[],doorRoofIds=[];
    for(const item of regions){
      let key=assigned.get(item)||recoveredCabin.get(item)||details.get(item)||'body';
      if(key==='lights')key=lamp(item);
      check(buckets.has(key));
      // One user-facing door can contain several distinct render parts:
      // main moving window, fixed roof insert, lower glazing and trim.
      if(extras.has(item))key+='/'+extras.get(item);
      else if(options.rotorIslands?.has(item)&&!Object.hasOwn(manual,item.part.id))key+='/rotor';
      if(!byPart.has(item.part))byPart.set(item.part,new Map());
      const pieces=byPart.get(item.part);
      if(!pieces.has(key))pieces.set(key,[]);
      pieces.get(key).push(item);
    }
    for(const p of base.parts){
      // Leave the largest section at its original ID and number the other
      // sections deterministically. No edited source triangle is duplicated.
      const sizes=new Map(Array.from(byPart.get(p),([key,q])=>[key,q.reduce((n,i)=>n+i.n,0)]));
      const order=Array.from(sizes.keys()).sort((a,b)=>sizes.get(b)-sizes.get(a)||
        keys.indexOf(a.split('/')[0])-keys.indexOf(b.split('/')[0])||(a<b?-1:a>b?1:0));
      for(const [i,section] of order.entries()){
        const [key,area]=section.split('/');
        const id=i?p.id+'g'+i:p.id;
        buckets.get(key).push(id);
        if(order.length>1&&byPart.get(p).get(section).some(item=>recoveredCabin.has(item)))cabinSurfaceIds.push(id);
        if(area&&key.startsWith('door_'))auxiliaryDoorIds.push(id);
        if(area==='roof')doorRoofIds.push(id);
        bindings[id]=manual[p.id]||groupLink(key,rightHandDrive);
        if(reverse.has(p.id))flips.push(id);
      }
      if(order.length<=1)continue;
      const mask=new Uint8Array(p.triangles),spans=order.slice(1).map(()=>[]);
      for(const [k,key] of order.entries())for(const item of byPart.get(p).get(key))
        for(const face of item.faces)mask[face]=k;
      for(let j=0;j<mask.length;){
        const start=j,k=mask[j++];
        while(j<mask.length&&mask[j]===k)j++;
        if(k)spans[k-1].push(start,j-start);
      }
      const cut={id:p.id,n:p.triangles,spans};
      const plan=recovered&&options.linerCuts?.get(p);
      if(plan?.length){
        cut.liners=plan.map(([f,a,b,...d])=>[f,order.indexOf(a),order.indexOf(b),...d]).sort((a,b)=>a[0]-b[0]);
      }
      cuts.push(cut);
    }
    const groups=Array.from(buckets,([key,ids])=>({key,ids})).filter(g=>g.ids.length);
    // Older readers must not silently render the reserved whole triangles.
    const version=cuts.some(c=>c.liners)?2:1;
    const grouping={version,front,cabin,rightHandDrive,cuts,groups,islands:items.length};
    if(recovered)grouping.sideSeams=1;
    if(cabinSurfaceIds.length)grouping.cabinSurfaceIds=cabinSurfaceIds;
    if(auxiliaryDoorIds.length)grouping.auxiliaryDoorIds=auxiliaryDoorIds;
    if(doorRoofIds.length)grouping.doorRoofIds=doorRoofIds;
    const model=restoreGroups(original,splits,grouping);
    return {model,grouping,bindings,reverseFaces:flips};
  }
  Object.assign(M,{groupModel,restoreGroups,groupLink});
})();
