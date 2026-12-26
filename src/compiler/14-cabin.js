// Only fitted cabin parts and the adjacent unpainted trim use this atlas.
// A shared material keeps its other uses on the painted body or badges.
(() => {
 'use strict';
 const V=globalThis.VW;
 // These are surface selectors on the opaque layered vehicle shader. The
 // roughness/metalness numbers approximate each finish in the local viewer.
 // Avoid the chrome (31), mirror (34) and exterior enamel (120) selectors.
 const finishes={
   auto:{label:'按源材质识别'},
   leather:{label:'皮革',selector:40,metalness:0,roughness:.64},
   fabric:{label:'织物与翻毛皮',selector:54,metalness:0,roughness:.91},
   plastic:{label:'哑光塑料',selector:43,metalness:.03,roughness:.7},
   rubber:{label:'橡胶',selector:11,metalness:0,roughness:.86},
   carbon:{label:'碳纤维',selector:7,metalness:.15,roughness:.62},
   metal:{label:'拉丝金属',selector:9,metalness:.72,roughness:.39},
   display:{label:'仪表与屏幕',selector:57,metalness:.09,roughness:.32}
 };
 // 46 was used for carbon by the first cabin exporter but can be
 // recoloured by a donor's seat presets. Keep old packages readable.
 const selectors=new Map([[46,'carbon']]);
 for(const [id,item] of Object.entries(finishes)){
   if(item.selector)selectors.set(item.selector,id);
   Object.freeze(item);
 }
 const rules=[
   ['display',/screen|gauge|digital|display|symbol|dial|仪表|屏幕|显示|表盘/],
   ['fabric',/fabric|cloth|nylon|suede|alcantara|carpet|stitch|seat[ _-]?belt|绒|织|毯|布|缝线|翻毛|安全带/],
   ['leather',/leather|nappa|皮革|真皮|仿皮/],
   ['carbon',/carbon|cfrp|碳纤/],
   ['rubber',/rubber|silicone|blackglass|橡胶|硅胶|黑边/],
   ['plastic',/plastic|vinyl|polymer|塑料|塑胶|树脂/],
   ['metal',/metal|alumin[iu]|steel|chrome|bronze|brass|copper|titanium|alloy|anodized|金属|拉丝|镀铬|铝|钢|铜|合金/]
 ];
 function label(part){
   // Render-only, supported by a separate panel geometry and texture audit.
   if(part.inferredDisplay)return 'display';
   for(const name of [part.material,part.name]){
     const match=rules.find(([,pattern])=>pattern.test(String(name||'').toLowerCase()));
     if(match?.[0]==='display'&&/bezel|frame|surround|housing|(?:^|[_ .-])edge|边框|饰框|外壳/i.test(name)&&
        !part.cabinGraphic&&!part.textures?.emission&&!part.cabinPbr?.emissiveFactor?.some(x=>x>0))return 'plastic';
     if(match)return match[0];
   }
 }
 function finish(part,edit){
   const manual=edit?.cabinFinish;
   if(manual&&manual!=='auto'){
     if(!Object.hasOwn(finishes,manual))throw Error('内饰材质选项无效。');
     return manual;
   }
   const named=label(part);
   if(named)return named;
   // glTF defaults both factors to one. A packed map modulates those factors,
   // so a factor of one alone is not evidence that the upholstery is metallic.
   // Mixed cockpit atlases often omit a metallic map and keep glTF's
   // default factor of 1. A named metal finish still takes precedence.
   if(/interior|cockpit|interieur|内饰|座舱/i.test(part.material||''))return 'plastic';
   if(!part.textures?.mr&&part.metalnessSpecified!==false&&part.metalness>=.58&&part.roughness<.95)return 'metal';
   // A printed legend may be a separate mesh on a wheel or seat. Its
   // substrate is not evidence that the print itself is upholstered.
   if(part.alphaMode==='MASK'&&/(?:^|[^a-z])(?:label|decal|legend|sticker|print)s?(?![a-z])|标签|贴纸|标识/i.test(part.material||''))return 'plastic';
   if(/seat|steer|座椅|方向盘/i.test(part.name))return 'leather';
   return 'plastic';
 }
 function trim(part,role=part.role){
   if(role==='玻璃')return /blackglass|rubber|plastic|trim|seal|包边|胶条|黑边|塑料/i.test(part.material||'');
   return (role==='车身'||role==='车门')&&
     /door[ _.-]?(?:jamb|sill)|门槛|门框/i.test(part.name||'')&&
     !/piston|hydraulic|活塞|液压/i.test(part.name||'')&&
     !/carpaint|bodypaint|车漆/i.test(part.material||'');
 }
 function eligible(part,edit){
   if(edit?.hidden||edit?.noPlate)return false;
   const role=V.members.role(part,edit);
   if(part.alphaMode==='BLEND')return role==='内饰'&&(part.alpha??1)>=.99&&
     !!part.textures?.base?.uv&&part.textures.base.imageIndex!=null;
   return role==='内饰'||part.alphaMode==='OPAQUE'&&trim(part,role)&&!(edit?.paintable??part.paintable);
 }
 V.cabin={finishes:Object.freeze(finishes),label,finish,eligible,trim,fromSelector:n=>selectors.get(n)};
})();
