'use strict';
// Experiment definitions shared by the editor, batch audit and tests. All
// samples go through the normal GLB compiler, including its full readback.
const assert=require('node:assert/strict');
const groups=Object.freeze([
  ['A',false,null,0], ['B',false,null,1], ['C',false,8,0], ['D',false,0,0],
  ['E',true,null,0], ['F',true,8,0], ['G',true,0,0],
  ['H',false], ['I',true], ['J',false,null,0], ['K',true,null,0],
  ['L',false,null,0], ['M',false,null,0], ['N',false,null,0], ['O',false],
  ['P',true,null,0], ['Q',true]
].map(([group,chart,white,auxY])=>Object.freeze({
  group,chart,white,auxY,adaptive:auxY===undefined,baseControl:'JK'.includes(group),
  transparentChart:'PQ'.includes(group),
  tint:Object.freeze(['LN'.includes(group)?0:1,'MN'.includes(group)?0:1])
})));
function available(summary){
  const a=summary?.appearance,n=a?.cabinNative;
  return !!(['1.2.4','1.2.5','1.1.0','1.1.1'].includes(summary?.tool)&&a?.mode==='source'&&n?.version===1&&n.group==='auto'&&
    n.profiles?.length&&a.cabinFidelity?.parts?.some(p=>p.layers?.hi?.faces>0));
}
function plan(run,codes){
  assert(typeof run==='string'&&/^[0-9a-f]{8}$/.test(run),'内饰实验批号无效');
  const selected=groups.filter(g=>Array.isArray(codes)&&codes.includes(g.group));
  assert(selected.length>0&&selected.length===codes.length,'请选择不重复的内饰实验组');
  return selected.map(({group})=>({
    group,id:'mat_'+run+'_'+group.toLowerCase(),displayName:'MAT '+group+' / '+run
  }));
}
function checkBuild(base,pack,row){
  assert(available(base.summary),'需要先生成原色图集和高模内饰');
  const {id,group}=row,{summary:s,files}=pack;
  const probe=groups.find(r=>r.group===group);
  const native=s.appearance?.cabinNative;
  assert(probe&&s.id===id&&s.id!==base.summary.id&&s.tool===base.summary.tool&&
    native?.version===1&&native.group===group&&native.chart===probe.chart&&native.profiles?.length&&
    (native.transparentChart??false)===probe.transparentChart,
    '内饰实验编号或方案不符');
  const expected=probe.adaptive?base.summary.appearance.cabinNative.profiles:null;
  assert.deepEqual(native.profiles.map(p=>p.selector),base.summary.appearance.cabinNative.profiles.map(p=>p.selector),
    '内饰实验的材质槽发生变化');
  for(const r of native.profiles){
    const spec=expected?expected.find(x=>x.selector===r.selector):probe;
    assert(spec&&r.white===spec.white&&r.auxY===spec.auxY&&r.baseControl===spec.baseControl,
      '内饰实验的贴图或辅助坐标不符');
    assert.deepEqual(r.tint,group==='O'?[1,1]:spec.tint,'内饰实验的分层染色参数不符');
    if(expected)for(const field of ['paint','surface','first','second'])
      assert.equal(r[field],spec[field],'内饰实验的自动配色发生变化');
  }
  const settings=x=>JSON.parse(new TextDecoder().decode(x['settings.json']));
  const {cabinProbe,...actual}=settings(files);
  assert.deepEqual(cabinProbe,{group},'实验设置未保存');
  assert.deepEqual(actual,{...settings(base.files),id},'实验组的源选项发生变化');
  for(const field of ['assignments','bounds','sourceTriangles','wheels','bones'])
    assert.deepEqual(s[field],base.summary[field],'内饰实验的分件、车轮或骨架不一致');
  return pack;
}
module.exports={groups,available,plan,checkBuild};
