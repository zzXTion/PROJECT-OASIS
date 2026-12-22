// Always serve exactly the existing offline web release on its own route.
import fs from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
const root=fileURLToPath(new URL('../', import.meta.url))
const local=p=>resolve(root,p)
const copy=(src,dst)=>{
  if (!fs.existsSync(local(src))) {
    if (fs.existsSync(local(dst))) return
    throw Error('缺少 '+src+'，请先在工坊目录运行 node build.cjs')
  }
  fs.copyFileSync(local(src),local(dst))
}
fs.mkdirSync(local('public/vehicles'),{recursive:true})
copy('../dist/PROJECT-OASIS.html','public/vehicles/index.html')
copy('../vendor/three-0.160.1.js','public/three.js')
copy('../vendor/three-0.160.1.LICENSE','public/three.LICENSE')
// React, React DOM and Scheduler use the same Meta MIT notice.
copy('node_modules/react/LICENSE','public/React-LICENSE.txt')
if (fs.existsSync(local('../src/ui/11-oasis-brand.js'))) {
  const VW={ui:{}}
  vm.runInNewContext(fs.readFileSync(local('../src/ui/11-oasis-brand.js'),'utf8'),{VW})
  const svg=VW.ui.oasisBrand()
  fs.writeFileSync(local('public/engine.svg'),VW.ui.oasisEngineBrand())
  fs.writeFileSync(local('public/logo.svg'),svg)
  fs.writeFileSync(local('public/mark.svg'),svg.replace('<svg ','<svg width="468" height="456" ').replace('891 228','234 228').split('<g ')[0]+'</svg>')
}
