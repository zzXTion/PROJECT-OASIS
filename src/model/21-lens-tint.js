// The editor uses the original GLB axis. The compiler uses longitudinal Y.
(()=>{
  'use strict';
  const api=globalThis.VW.model;
  const protectedOwner=/^(?:wheel_|steering|mirror_|window_|windscreen|plate_)/;
  const glass=/glass|lens|(?:^|[ _-])gls(?:[ _-]|$)|透镜|灯罩|灯玻璃/i;
  const other=/interior|dashboard|windscreen|window|mirror|decal|sticker|platelight|仪表|后视镜|车窗|贴花|牌照灯/i;
  const lampOwner=/^(?:headlightcase_[lr]f|taillightcase_[lr]|brakelight_m)$/;
  function isLens(p,bounds,axis=1){
    if(p.role!=='车灯'||p.pane||p.lampLens||p.lampU||p.mirrorLens||protectedOwner.test(p.link)||
      p.alphaMode!=='BLEND'||!Number.isFinite(p.alpha)||p.alpha<=0||p.alpha>=1)return false;
    const label=p.name+' '+p.material;
    if(other.test(label))return false;
    // Emissive textures can have an almost opaque blended backing. A
    // genuinely tinted lens can also carry a small emissive factor.
    const optical=glass.test(label);
    if(p.lampEmitter||Number.isInteger(p.lampTexture??p.textures?.emission?.imageIndex)){
      if(!optical||p.alpha>=.9)return false;
    }
    if(!optical&&(p.alpha>=.8||/plastic|metal|housing|bracket|backfac|emiss|emit|led|lights?[_ -]?(?:source|mask)|lmask|灯壳|支架|发光|灯芯/i.test(label)))
      return false;
    if(lampOwner.test(p.link))return true;
    // Shared shells sometimes stay on the body or a hatch instead of a
    // separate lamp joint. Only recognise these near the vehicle ends.
    const b=p.bounds;
    if(!b||!bounds)return optical;
    const offset=Math.abs((b[axis]+b[axis+3]-bounds[axis]-bounds[axis+3])*.5);
    return offset>.18*(bounds[axis+3]-bounds[axis])&&(optical||/lamp|light|车灯/i.test(label));
  }
  function side(b,bounds,axis=1,sign=1){
    return sign*(b[axis]+b[axis+3]-bounds[axis]-bounds[axis+3])>=0?'front':'rear';
  }
  api.lensSide=(p,bounds,front)=>{
    const axis=front[1]==='Z'?2:0;
    if(p.bounds&&bounds&&isLens(p,bounds,axis))return side(p.bounds,bounds,axis,front[0]==='-'?-1:1);
  };
  function valid(t){
    return !!t&&typeof t.color==='string'&&/^#[0-9a-f]{6}$/i.test(t.color)&&
      Number.isFinite(t.opacity)&&Math.fround(t.opacity)>0&&Math.fround(t.opacity)<1;
  }
  api.lensTint={isLens,protectedOwner,side,valid};
})();
