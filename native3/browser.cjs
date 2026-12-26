'use strict';
// Build-time, closed set of local CommonJS modules. The bundled script contains
// only static functions, a private export cache and data literals. No Node
// loader, generated code execution, file APIs or external script fetches.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8').replace(/\r\n/g,'\n');
const moduleName=/^\.\/[a-z0-9][a-z0-9-]*\.(?:cjs|json)$/;
function source(name) {
  assert(moduleName.test(name),'unsupported native module name '+name);
  // The page receives only File-like inputs and desktop-resolved aliases.
  if(name==='./registration-source.cjs')return 'module.exports={index:'+JSON.stringify(require('./registration-source.cjs').index)+'};';
  if(name==='./registration-alias.cjs'||name==='./handling-source.cjs')return 'module.exports={};';
  const text=read(name);
  if(name.endsWith('.json'))return 'module.exports='+JSON.stringify(JSON.parse(text))+';';
  let code=text.replace(/^if\s*\(\s*require\.main\s*===\s*module\s*\)\s*\{[\s\S]*?^\}\s*$/gm,'');
  // Archive extraction on the desktop starts with a file selected by path.
  // The in-page editor supplies bytes and selections directly to vehicle().
  if(name==='./vehicle.cjs'){
    code=code.replace(/^const fs=require\('node:fs'\),path=require\('node:path'\);$/m,'')
      .replace(/^function readInput\(input\)\{[\s\S]*?^\}$/m,
        "function readInput(){throw Error('网页制作需要传入本地模型内容。')}");
  }
  if(name==='./effects.cjs'){
    // The common shader layouts are already embedded as JSON. Inference
    // uses separate local samples and does not belong in the editor.
    code=code.replace(/^async function infer\(file,ids\)\{[\s\S]*?^\}$/m,'')
      .replace('module.exports={infer,emit,material,types}', 'module.exports={emit,material,types}');
  }
  if(name==='./rig-layout.cjs'){
    code=code.replace(/^const fs=require\('node:fs'\),path=require\('node:path'\),/m,'const ')
      .replace(/^const \{inflateSync\}=require\('node:zlib'\),\{createHash\}=require\('node:crypto'\);$/m,'')
      .replace(/^function loadTables\(game\)\{[\s\S]*?^\}$/m,
        "function loadTables(){throw Error('请在桌面环境核验原始乘员字典。')}");
  }
  assert(!/\b(?:process\.\w|__dirname\b|__filename\b|eval\s*\(|new\s+Function\s*\()/.test(code),'CLI or dynamic execution in '+name);
  return code;
}
function bundle(entry='./assemble.cjs'){
  assert(moduleName.test(entry)&&entry.endsWith('.cjs'));
  const modules=new Map();
  function include(name) {
    if(modules.has(name))return;
    if(name==='node:assert/strict'||name==='node:zlib'||name==='./workshop.cjs')return;
    if(/^\.\.\/src\/(?:compiler|vise|core|native|handling)\/[\w-]+\.js$/.test(name)){
      assert(fs.existsSync(path.join(__dirname,name)));
      modules.set(name,'module.exports=globalThis.VW;');
      return;
    }
    const code=source(name);
    modules.set(name,code);
    const literal=/\brequire\(\s*(['"])([^'"\n]+)\1\s*\)/g;
    for(const match of code.matchAll(literal))include(match[2]);
    assert(!/\brequire\s*\(/.test(code.replace(literal,'')),'dynamic native import in '+name);
  }
  include(entry);
  if(entry==='./assemble.cjs'){
    include('./garage-web.cjs');
    include('./oasis-replace.cjs');
  }
  const functions=[...modules].map(([name,code])=>
    JSON.stringify(name)+':function(require,module,exports){\n'+code+'\n}').join(',\n');
  return "(()=>{\n"+read('browser-runtime.cjs')+
    "\nconst factories={\n"+functions+"\n};\n"+
    "const cache=Object.create(null);\n"+
    "cache['node:assert/strict']=assert;cache['node:zlib']={crc32};cache['./workshop.cjs']=globalThis.VW;\n"+
    "function require(name){\n"+
    "  if(Object.hasOwn(cache,name))return cache[name];\n"+
    "  assert(Object.hasOwn(factories,name),'模块缺失 '+name);\n"+
    "  const module={exports:{}};cache[name]=module.exports;\n"+
    "  factories[name](require,module,module.exports);cache[name]=module.exports;return module.exports;\n"+
    "}\n"+
    "globalThis.VW.native3engine=require("+JSON.stringify(entry)+");\n"+
    (entry==='./assemble.cjs'?"globalThis.VW.stockPower=require('./stock-power.cjs');\n"+
      "globalThis.VW.native3engine.previewRegistration=require('./registration.cjs').previewRegistration;\n"+
      "globalThis.VW.native3engine.garageTables=require('./garage-web.cjs').garageTables;\n"+
      "globalThis.VW.native3engine.garagePaint=require('./definitions.cjs').garagePaint;\n"+
      "globalThis.VW.native3engine.lensTint=require('./lens-shader.cjs').read;\n"+
      "globalThis.VW.native3engine.pngCrc=crc32;\n"+
      "globalThis.VW.native3engine.readSourceColours=require('./colour-input.cjs').loadImages;\n"+
      "globalThis.VW.native3engine.oasisReplace=require('./oasis-replace.cjs').oasisReplace;\n":"")+
    "})();";
}
module.exports={bundle};
