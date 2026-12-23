// Extension API v1. Only reviewed, build-time modules run; project files are data.
(() => {
  'use strict';
  const VW = globalThis.VW ||= {};
  const registry = new Map();
  const contracts = {
    creation: ['accepts','open'], importer: ['read'], exporter: ['build'], rule: ['run'], route: ['required'],
    screen: ['render'], runtime: ['inspect','logs'], tuning: ['fields'], trial: ['label'], compiler: ['build','accepts']
  };
  function register(type, spec) {
    if (!Object.hasOwn(contracts,type) || !/^[a-z][a-z0-9-]{0,48}$/.test(spec.id) ||
        spec.api!==1 || !spec.label) throw Error('扩展未声明正确的版本、类型、标识或名称');
    const map=registry.get(type)||new Map();
    if (map.has(spec.id)) throw Error('重复扩展 '+type+'/'+spec.id);
    for (const k of contracts[type]) {
      const valid = k==='fields'?Array.isArray(spec[k]):k==='label'?!!spec[k]:typeof spec[k]==='function';
      if (!valid) throw Error('扩展 '+spec.id+' 缺少 '+k);
    }
    map.set(spec.id,Object.freeze({...spec})); registry.set(type,map);
  }
  function all(type) {return Array.from(registry.get(type)?.values()||[]).sort((a,b)=>(a.order||0)-(b.order||0))}
  function get(type,id) {
    const r=registry.get(type)?.get(id);
    if (!r) throw Error('未安装此模块 '+type+'/'+id);
    return r;
  }
  VW.api=Object.freeze({register,all,get,version:1});
  VW.version='0.16.14';
  VW.guideRevision=8;
})();
