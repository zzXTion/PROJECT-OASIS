// Render the packaged atlas against the actual per-LOD coordinates. The
// original GLB may have different indices, charts or omitted components.
(()=>{
  'use strict';
  const V=globalThis.VW;
  V.ui.paintFinishName=key=>(V.i18n.locale==='en'?
    {solid:'Solid',satin:'Satin',matte:'Matte',metallic:'Metallic'}:
    {solid:'普通漆',satin:'缎面漆',matte:'哑光漆',metallic:'金属漆'})[key];
  const sheets=new WeakMap();
  function atlas(result){
    if(sheets.has(result))return sheets.get(result);
    const T=V.compiler.badgeTextures,images={};
    for(const kind of ['color','normal']){
      const {rgba}=T.decode(result.files['badges/'+result.summary.id+'.'+kind+'.dgtex']);
      images[kind]=new ImageData(new Uint8ClampedArray(rgba.buffer,rgba.byteOffset,rgba.byteLength),T.SIZE,T.SIZE);
    }
    sheets.set(result,images);
    return images;
  }
  V.ui.buildPreview=(result,buffer,level)=>{
    const s=result.summary,a=s.appearance,layout=V.native.fragment.layout(buffer);
    const report=V.native.preview(buffer,{level,turns:V.native3engine.previewTurns(s)});
    const model=V.model.parse(report.glb),gpu=layout.gpu;
    const surfaces=a?.keys?V.compiler.badgeMaterials.surfaces(buffer,layout,a.keys):new Map();
    const extras=a?.keys?V.compiler.badgeMaterials.previewInteriors(buffer,layout,a.keys):new Map();
    const tintSlots=new Set((s.lamps?.sourceLenses??[]).map(c=>c.shader).filter(i=>i>=5));
    if(surfaces.size)model.badgeAtlas=atlas(result);
    for(const {index,partIndex} of report.draws){
      const p=model.parts[partIndex],d=layout.draws[index],lane=d.vb.fields[1];
      const extra=extras.get(index);
      if(extra?.pane){
        Object.assign(p,{role:'内饰',cabinFinish:extra.finish,cabinPane:true,color:extra.color,
          alpha:extra.opacity,alphaMode:'BLEND',metalness:0,roughness:.12,compiled:{index}});
      }else if(extra?.stock){
        const {metalness,roughness}=V.cabin.finishes[extra.finish];
        Object.assign(p,{role:'内饰',cabinFinish:extra.finish,cabinStock:true,color:'#414950',compiled:{index},metalness,roughness});
      }else if(surfaces.has(index)||extra?.screen){
        const cabin=extra?.finish??surfaces.get(index);
        if(extra?.screen){p.cabinScreen=true;p.screenGain=extra.gain}
        p.badgeNormalUV=V.native.fragment.readBadgeNormals(gpu,d);
        p.color='#ffffff';p.compiled={index};
        const finish=cabin?V.cabin.finishes[cabin]:{metalness:.16,roughness:.48};
        p.metalness=finish.metalness;p.roughness=finish.roughness;
        if(cabin){p.role='内饰';p.cabinFinish=cabin}
      }else if(d.effect===0xfa9cc069){
        Object.assign(p,{role:'玻璃',color:'#7892a1',alpha:.24,alphaMode:'BLEND',
          metalness:.08,roughness:.13,compiled:{index,glass:true}});
      }else if(d.effect===0x389206d1&&tintSlots.has(d.shader)){
        const cover=V.native3engine.lensTint(buffer,gpu.byteOffset,d.shader);
        Object.assign(p,{role:'车灯',color:cover.color,alpha:cover.opacity,alphaMode:'BLEND',
          metalness:.1,roughness:.14,compiled:{index,lens:true}});
      }else if(d.effect===0x389206d1&&d.shader>=5){
        // A generated optical cover shares the transparent effect but does
        // not contain the user-adjustable tint uniform layout.
        Object.assign(p,{role:'车灯',color:'#e7f6ff',alpha:.17,alphaMode:'BLEND',
          metalness:.24,roughness:.12,compiled:{index,tubeCover:true}});
      }else if(a?.palette&&[0x4aa38282,0x476ac73a].includes(d.effect)&&lane?.width===4&&gpu.getUint8(lane.offset+3)===0){
        Object.assign(p,{role:'车身',color:a.palette.rgb,compiled:{index,isPaint:true}},V.model.paintFinishes[a.bodyFinish]);
      }
    }
    return model;
  };
})();
