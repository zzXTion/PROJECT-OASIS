// Normalised distances are vehicle-relative. Signs match native3/vehicle.cjs.
(()=>{
  'use strict';
  const M=globalThis.VW.model;
  const axes={'+Z':[-1,3,2],'-Z':[1,-3,2],'+X':[3,1,2],'-X':[-3,-1,2]};
  function groupItems(model,{front='+Z',cabin='coupe',rightHandDrive=false,bindings}={}){
    const a=axes[front],b=model.bounds;
    if(!Array.isArray(a)||!['coupe','sedan','suv'].includes(cabin))throw Error('请先设置方向和比例。');
    const index=M.regions.index(model),islands=index.islands();
    if(!islands)throw Error('模型过于复杂，无法自动归类。请先简化模型。');
    const source=a.map(k=>Math.abs(k)-1),mid=source.map(j=>(b[j]+b[j+3])/2);
    const dim=source.map(j=>b[j+3]-b[j]);
    if(!dim.every(n=>Number.isFinite(n)&&n>0))throw Error('请先设置方向和比例。');
    const scales=dim.map((d,i)=>Math.sign(a[i])/d);
    const coords=(p,offset)=>source.map((j,i)=>(p[offset+j]-mid[i])*scales[i]);
    const point=(part,v)=>coords(part.positions,3*v);
    const item=(part,id,faces,box)=>{
      const lo=coords(box,0),hi=coords(box,3);
      return {id:String(id),part,faces,n:faces.length,b:lo.map((x,i)=>Math.min(x,hi[i])).concat(lo.map((x,i)=>Math.max(x,hi[i]))),
        c:lo.map((x,i)=>(x+hi[i])/2),d:lo.map((x,i)=>Math.abs(x-hi[i]))};
    };
    const items=islands.map(i=>item(i.part,i.id,i.faces,i.box));
    const emissive=new Set(model.parts.filter(p=>{
      const mat=model.document?.materials?.[p.materialIndex];
      return Array.isArray(mat?.emissiveFactor)&&mat.emissiveFactor.some(v=>v>0)&&
        mat.extensions?.KHR_materials_emissive_strength?.emissiveStrength!==0;
    }));
    const panelLocked=p=>!!(bindings&&(Object.hasOwn(bindings,p.id)||
      p.sourceId&&Object.hasOwn(bindings,p.sourceId)));
    return {items,options:{front,cabin,rightHandDrive,dim,point,index,item,emissive,panelLocked}};
  }
  M.groupItems=groupItems;
})();
