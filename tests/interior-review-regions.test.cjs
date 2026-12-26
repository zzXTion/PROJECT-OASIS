'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');

function node(tag){
  return {tag,children:[],dataset:{},style:{},value:'',append(x){this.children.push(x)},
    replaceChildren(){this.children=[]},get childElementCount(){return this.children.length},
    setAttribute(k,v){this[k]=v}};
}
const text=n=>typeof n==='string'?n:[n.textContent,...n.children.map(text)].filter(Boolean).join(' ');
function render(s,locale='zh'){
  const VW={i18n:{locale},ui:{}};
  const env=vm.createContext({VW,document:{createElement:node}});
  for(const file of ['compiler/14-cabin.js','ui/09-cabin-review.js'])
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',file),'utf8'),env,{filename:file});
  const root=node('main');
  VW.ui.cabinReview(root,s);
  const review=root.children[0];
  if(!review)return null;
  const box=review.children.find(n=>n.className==='nv-cabin-scroll');
  const query=review.children.find(n=>n.tag==='input');
  assert.equal(box.childElementCount,0);
  review.open=true;review.ontoggle();
  const find=value=>{
    let stopped=false;
    query.value=value;query.oninput({stopPropagation(){stopped=true}});
    assert.equal(stopped,true);
    return text(box);
  };
  return {review,box,query,find};
}
const fixture=(id='n3p5')=>{
  const h={faces:12,rgb:[4,5,6],selectors:[7,40,43],zones:[
    {zone:2,selector:7,faces:1,binding:'atlas'},
    {zone:0,selector:40,faces:8,binding:'r:a'},
    {zone:1,selector:43,faces:3,binding:'atlas'}
  ]};
  const part={id,tile:[90,43],missing:[],samples:3,source:[5,12,4],atlas:[5,11,5],
    layers:{hi:h,mid:{faces:4,zones:[{zone:0,selector:40,faces:4,binding:'atlas'}]},
      base:{faces:2,zones:[{zone:0,selector:40,faces:2,binding:'s:a'}]}}};
  const zones=[
    {selector:40,alpha:'opaque',protected:false,faces:10,evidence:{kind:'leather',confidence:.93,detail:'perforated',roughness:.62,metallic:0}},
    {prior:9,selector:43,alpha:'opaque',protected:false,faces:3,skip:'authored-detail',
      evidence:{kind:'unknown',protected:true,confidence:.15,evidence:{risk:'unverified-metal',
        metalExplicit:false,mrWhiteFraction:.714,mrBackgroundWhite:.992}}},
    {selector:7,alpha:'blend',protected:true,faces:2,skip:'blend',coverage:{opaque:.52},
      evidence:{kind:'graphic',confidence:.96,keepGraphic:true}}
  ];
  const plan=[{selector:40,source:'donor_3',draw:5,score:.805,path:'stock-normal',material:'a'},
    {selector:43,path:'atlas',reason:'authored-detail'},{selector:7,path:'atlas',reason:'blend'}];
  return {assignments:[{id,name:'Panel'}],appearance:{
    cabinFidelity:{parts:[part]},cabinOwnership:[{id,reason:'door-lining',confidence:.95}],
    cabinMaterialStudy:{samples:[{id,available:true,roughness:.65,metallic:0,specular:.6,ior:1.5,dielectricF0:[.04,.04,.04]}],read:1,mixed:1,authored:0},
    interiorFeatures:[{id,selector:40,zones}],interior:{version:2,parts:[{id,path:'mixed',zones:plan}],tiers:{mid:{disabled:true}}}
  }};
};
test('Per-region checks use actual LOD indices including missing, mixed, and downgraded regions',()=>{
  const s=fixture(),copy=structuredClone(s);
  const {review,box,find,query}=render(s);
  const all=text(review);
  assert.match(all,/原车库 1 区（含源法线 1 区） · 模型图集 2 区/);
  assert.match(all,/车门内衬 95%/);
  assert.match(all,/镜面强度 0.600 · 折射率 1.500 · 非金属正入射反射率 4%\/4%\/4%/);
  assert.match(all,/3 个分区.*已保护 2.*降级 1/);
  assert.match(all,/高模 原车库＋源法线 1 区 · 模型图集 2 区/);
  assert.match(all,/高模 原车库＋源法线.*中模 模型图集 · 低模 原车库/);
  assert.match(all,/原车记录 donor_3 #5 · 匹配度 80.5%/);
  assert.match(all,/分区 2 · 材质待确认 · 置信度 15% · 已保护 · 高模 模型图集/);
  assert.match(all,/饰面槽 9 → 43.*中模 未写入 · 低模 未写入/);
  assert.match(all,/未指定金属度系数 · 金属通道近白采样占比 本区 71.4%，整图 99.2%/);
  assert.match(all,/分区 3.*半透明 · 不透明占比 52%/);
  assert.doesNotMatch(all,/undefined|NaN|unverified-metal|authored-detail/);
  const matched=find('皮革');
  assert.match(matched,/分区 1 · 皮革 · 穿孔 · 置信度 93%/);
  assert.doesNotMatch(matched,/分区 2|分区 3/);
  assert.equal(box.children[0].children.find(x=>x.tag==='details').open,true);
  assert.match(find('LEATHER'),/中模降级为图集/);
  assert.match(find('金属依据不足'),/分区 2/);
  assert.match(find('半透明'),/分区 3/);
  assert.doesNotMatch(find('保护'),/分区 1/);
  assert.match(find('车门内衬'),/分区 1.*分区 3/);
  assert.match(find('降级'),/中模降级/);
  assert.match(find('n3P5'),/Panel/);
  assert.match(find('unmatched'),/没有匹配分件/);
  assert.equal(query.dataset.osInput,'');
  let prevented=false,stopped=0;
  query.onkeydown({key:'Enter',preventDefault(){prevented=true},stopPropagation(){stopped++}});
  query.onchange({stopPropagation(){stopped++}});
  assert(prevented&&stopped===2);
  assert.deepEqual(s,copy);
});
test('A one-zone source reads parent bindings. A planned stock donor is never displayed as applied after fallback',()=>{
  const s=fixture(),a=s.appearance,z=a.interiorFeatures[0].zones[0];
  a.interiorFeatures[0].zones=[z];
  a.interior.parts=[{...a.interior.parts[0].zones[0],id:'n3p5'}];
  a.cabinFidelity.parts[0].layers={hi:{faces:8,selectors:[40]},base:{faces:0,selectors:[]}};
  const {box}=render(s),all=text(box);
  assert.match(all,/高模 模型图集.*低模 未写入/);
  assert.match(all,/高模降级为图集/);
  assert.doesNotMatch(all,/donor_3|中模|低模降级|未找到兼容/);
});
test('Manual edits and emissive bindings are independent of stock selection',()=>{
  const s=fixture(),a=s.appearance,id='n3p5';
  a.interiorFeatures=[{id,selector:57,skip:'manual'}];
  a.interior.parts=[{id,selector:57,path:'atlas',reason:'manual'}];
  a.interiorDisplay={gain:3,parts:[{id,mode:'emissive',lit:162}]};
  a.cabinFidelity.parts[0].layers={hi:{faces:4,selectors:[57],binding:'@display'}};
  const before=structuredClone(s),ui=render(s);
  const manual=ui.find('手动');
  assert.match(manual,/已保护 · 高模 独立发光屏幕/);
  assert.match(manual,/手动设置/);
  assert.match(manual,/独立发光 3× · 发光像素 162/);
  assert.doesNotMatch(manual,/降级/);
  assert.deepEqual(s,before);
});
test('Earlier reports retain colour, native records and identification without inventing confidence',()=>{
  const s=fixture(),a=s.appearance,id='n3p5';
  delete a.cabinOwnership;delete a.interiorFeatures;delete a.cabinMaterialStudy;
  a.cabinFidelity.parts[0].layers={hi:{faces:5,selectors:[40],binding:'s:a'}};
  a.interior={version:1,parts:[{id,selector:40,detail:'fine',source:'origin',draw:2}]};
  const all=text(render(s).box);
  assert.match(all,/皮革 · 细纹 · 高模 原车库/);
  assert.match(all,/原车记录 origin #2/);
  assert.doesNotMatch(all,/置信度|undefined|NaN/);
  delete a.interior;delete a.cabinFidelity.parts[0].layers.hi.binding;
  const old=text(render(s,'en').box);
  assert.match(old,/Leather.*Source atlas/);
  assert.match(old,/Source 5 12 4 Atlas 5 11 5/);
  assert.equal(render({}),null);
});
