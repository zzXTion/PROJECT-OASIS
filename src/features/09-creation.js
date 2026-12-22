// Creation modules are bundled with the app. Imported files only contain data.
(()=>{
  'use strict';
  const V=globalThis.VW;
  const planned=Object.freeze({
    vehicles:['车辆','Vehicles'],characters:['人物','Characters'],buildings:['建筑','Buildings'],
    maps:['地图','Maps'],clothing:['服装','Clothing'],weapons:['武器','Weapons'],
    environment:['环境','Environment'],gameplay:['玩法','Gameplay']
  });
  function list(){
    const live=V.api.all('creation');
    return [...new Set([...Object.keys(planned),...live.map(m=>m.id)])].map(id=>{
      const entry=live.find(m=>m.id===id);
      return {id,entry,label:entry?.title?.()||planned[id]?.[V.i18n?.locale==='en'?1:0]||entry?.label};
    });
  }
  const open=(id,file)=>V.api.get('creation',id).open(file);
  function project(id){
    const mod=V.api.get('creation',id);
    if(typeof mod.restore!=='function'||typeof mod.validateProject!=='function')
      throw Error(V.i18n?.locale==='en'?'This module cannot open saved projects.':'这个模块暂不支持打开作品。');
    return mod;
  }
  const match=file=>V.api.all('creation').find(m=>m.accepts(file));
  V.creation=Object.freeze({list,open,match,project});
  V.api.register('creation',{
    api:1,id:'vehicles',label:'车辆',icon:'car',
    accepts:file=>/\.glb$/i.test(file.name),
    open:file=>file?V.app.importSource(file):V.ui.pick('.glb',f=>open('vehicles',f)),
    preview:root=>V.ui.showroom(root),
    validateProject:async (src,p)=>p?.format==='vishva-settings/1'&&p.source===await V.io.digest(src.buffer)
      &&p.values&&typeof p.values==='object'&&(!p.splits||Array.isArray(p.splits)),
    restore:(source,settings)=>V.app.importSource(source,'addon',undefined,settings)
  });
})();
