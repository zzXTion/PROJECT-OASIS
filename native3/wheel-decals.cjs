'use strict';
// A wheel node may own its rim, spokes and a tiny printed label. Require
// a distinct labelled primitive close to the hub or on a mounted caliper.
// In particular, never interpret a tyre sidewall as a wheel emblem.
const label=/(?:badge|decal|emblem|logo|sticker|label|insignia|贴花|贴纸|标志|徽标|车标|字样|标签)/i;
const rubber=/t[iy]re|tread|sidewall|轮胎|胎面|胎壁/i;
const ranges=new WeakMap();
function hasCutout(image,threshold){
  let range=ranges.get(image);
  if(!range){
    const {rgba}=image;
    let low=255,high=0;
    for(let i=3;i<rgba.length;i+=4){
      low=Math.min(low,rgba[i]);high=Math.max(high,rgba[i]);
      if(!low&&high===255)break;
    }
    ranges.set(image,range={low,high});
  }
  return range.low<threshold*255&&range.high>=threshold*255;
}
function sheet(p,wheels,images){
  if(p.role!=='车轮'||p.alphaMode!=='MASK'||p.nativeTire||p.coverCandidate||!p.uv||
     !p.indices.length||p.indices.length>3*128||!Number.isInteger(p.imageIndex)||
     p.textures?.base?.imageIndex!==p.imageIndex)return p;
  const match=/^(wheel|caliper)_([lr][fr])$/.exec(p.link);
  const wheel=match&&wheels?.[match[2]],name=(p.name||'').split(/[|/:>]/).at(-1)+' '+(p.material||'');
  if(!wheel||!label.test(name)||rubber.test(name)||!p.bounds)return p;
  const {center,radius}=wheel,[x,y,z,r,t,h]=p.bounds;
  const dy=Math.max(Math.abs(y-center[1]),Math.abs(t-center[1]));
  const dz=Math.max(Math.abs(z-center[2]),Math.abs(h-center[2]));
  // Limit depth and span independently. A larger masked mesh is structural
  // even when it shares the same image or a parent name with the badge.
  if(!(radius>0&&r-x<=.06*radius&&Math.hypot(t-y,h-z)<=.55*radius&&
      Math.hypot(dy,dz)<=(match[1]==='wheel'?.35:.85)*radius))return p;
  const threshold=(p.alphaCutoff??.5)/(p.alpha??1),image=images.get(p.imageIndex);
  if(!image||!(threshold>0&&threshold<=1)||!hasCutout(image,threshold))return p;
  return {...p,art:{threshold},wheelDecal:true};
}
module.exports={sheet};
