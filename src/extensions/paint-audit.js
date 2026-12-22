// Reference extension. Remove this file and rebuild to omit the rule.
(() => {
  globalThis.VW.api.register('rule',{
    api:1,id:'paint-isolation',label:'喷漆隔离检查',
    run({project,model}){
      if(!model)return [];
      const materials=new Map();
      for(const part of model.parts){
        const edit=project.edits[part.id]||{};
        if(edit.hidden||!part.material)continue;
        const roles=materials.get(part.material)||new Set();
        roles.add(edit.role||part.role);materials.set(part.material,roles);
      }
      const mixed=[...materials].filter(([,roles])=>roles.has('车身')&&['内饰','玻璃','车标'].some(r=>roles.has(r)));
      return mixed.length?[{level:'warn',title:'车漆和固定部件可能共用材质',detail:mixed.slice(0,3).map(([name])=>name).join('、')+'。换色时核实车标、座舱和玻璃。'}]:[];
    }
  });
})();
