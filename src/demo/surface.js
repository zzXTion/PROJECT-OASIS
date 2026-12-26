// Old Node runners enumerate this directory. Only tests that actually read
// the former API need the fixture files. Browser builds omit this directory.
if(typeof module!=='undefined'&&module.exports){
  const api=(globalThis.VW??={}).demo??={};
  module.exports=(keys,load)=>{
    for(const key of keys)if(!Object.hasOwn(api,key))Object.defineProperty(api,key,{
      configurable:true,
      get(){load();return api[key]},
      set(value){Object.defineProperty(api,key,{value,writable:true,configurable:true,enumerable:true})}
    });
  };
  module.exports(['Builder','between','mix','tau'],()=>require('../../tests/demo-surface.cjs'));
}
