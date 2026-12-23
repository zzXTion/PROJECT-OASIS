'use strict';
// The game selects the brake profile for the whole vehicle. The combined
// profile drives the tail joints directly, including when the beams are off.
// Keep original selections in the project so changing modes is reversible.
const assert=require('node:assert/strict');
const sides=['l','r'];
const distinct=points=>[...new Map(points.map(p=>[p.join('/'),p])).values()];
function plan(spec){
  const {rearLampMode:mode='combined',lamps={},lampAreas={},extraJoints={}}=spec;
  assert(mode==='combined'||mode==='separate','无效的尾灯模式');
  assert(lampAreas&&typeof lampAreas==='object'&&!Array.isArray(lampAreas),'无效的灯光选区');
  const separate={mode,shared:false,lamps,lampAreas};
  if(mode==='separate')return separate;
  const result={mode,shared:false,lamps:{...lamps},lampAreas:{...lampAreas},pins:{},automatic:[]};
  for(const side of sides){
    const tail='taillight_'+side,brake='brakelight_'+side;
    // One-sided overrides cannot be represented by a two-sided switch.
    // Honour disabled functions and custom joints instead of re-enabling them.
    if([tail,brake].some(k=>Object.hasOwn(extraJoints??{},k)))return separate;
    if(lamps[tail]?.length===0||lamps[brake]?.length===0){
      if(lamps[tail]?.length===0&&lamps[brake]?.length===0)continue;
      return separate;
    }
    result.shared=true;
    const areas=[],points=[];
    for(const key of [tail,brake]){
      if(Object.hasOwn(lampAreas,key)){
        const a=lampAreas[key];
        assert(!Object.hasOwn(lamps,key)&&Array.isArray(a?.patches)&&a.patches.length>=1&&a.patches.length<=12&&
          Number.isInteger(a.spacing)&&a.spacing>=8&&a.spacing<=80,'无效的尾灯选区');
        areas.push(a);
      }else if(lamps[key])points.push(...lamps[key]);
      delete result.lampAreas[key];delete result.lamps[key];
    }
    result.lamps[brake]=[];
    if(areas.length){
      // Intersect the complete patch once. Slicing the two halves separately
      // can pick a corner of a cropped triangle above the centre line.
      result.lampAreas[tail]={spacing:Math.min(...areas.map(a=>a.spacing)),patches:areas.flatMap(a=>a.patches)};
      if(points.length)result.pins[tail]=distinct(points);
    }else if(points.length)result.lamps[tail]=distinct(points);
    else result.automatic.push(side);
  }
  return result;
}
function join(a,b){
  const points=distinct([...a.points,...b.points]),index=new Map(points.map((q,i)=>[q.join('/'),i]));
  const stations=[a,b].flatMap(f=>f.stations.map(i=>index.get(f.points[i].join('/'))));
  const concat=key=>{
    const data=new Float32Array(a[key].length+b[key].length);
    data.set(a[key]);data.set(b[key],a[key].length);return data;
  };
  const indices=new Uint32Array(a.indices.length+b.indices.length);
  indices.set(a.indices);indices.set(b.indices.map(i=>i+a.positions.length/3),a.indices.length);
  return {points,positions:concat('positions'),normals:concat('normals'),lampUV:concat('lampUV'),indices,stations,
    faces:a.faces+b.faces,areaMm2:a.areaMm2+b.areaMm2};
}
function apply(lamps,plan,style){
  lamps.rearLampMode=plan.mode;
  if(!plan.shared)return;
  lamps.sharedBrake=true;
  const {bulbs}=require('./lamp-style.cjs');
  const pins=(key,points)=>bulbs(key,points,style,points.length>1000?1:3);
  for(const [tail,points] of Object.entries(plan.pins)){
    const fill=lamps.fills[tail];
    lamps.fills[tail]=join(fill,pins(tail,points));
    lamps.points[tail]=lamps.fills[tail].points;
    lamps.areas[tail].pins=points;
  }
  for(const side of plan.automatic){
    const t='taillight_'+side,b='brakelight_'+side;
    const a=lamps.fills?.[t],stop=lamps.fills?.[b];
    const same=lamps.surfaces[t]===lamps.surfaces[b];
    // A single strip can also have a loose auto-detected brake pin on its
    // rim. Reuse its fitted sheet once. Keep distinct dedicated emitters.
    if(stop||a){
      const left=a??(!same?pins(t,lamps.points[t]):null);
      const right=stop??(!same?pins(b,lamps.points[b]):null);
      const fill=same?a??stop:join(left,right);
      if(!a){
        lamps.surfaces[t]=lamps.surfaces[b];
        lamps.parents[t]=lamps.parents[b];
      }
      lamps.strips[t]??=lamps.strips[b];
      lamps.fills[t]=fill;lamps.points[t]=fill.points;
    }else if(!same&&lamps.sources[b]==='model'){
      lamps.points[t]=distinct([...lamps.points[t],...lamps.points[b]]);
    }
    lamps.points[b]=[];lamps.sources[b]='off';
    for(const table of [lamps.parents,lamps.surfaces,lamps.fills,lamps.strips,lamps.lenses])if(table)delete table[b];
  }
}
module.exports={plan,apply};
