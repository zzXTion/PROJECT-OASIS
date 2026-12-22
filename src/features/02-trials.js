// One schema for acceptance tasks, troubleshooting and portable reports.
(() => {
  const V=globalThis.VW;
  const tests=[
    ['replace','替换与还原','菜单和车流都显示新车，停用后恢复原车。','仍是原车或有旧部件','查实际挂载目录、其他覆盖包和三档文件。仅在改装后出错时，对照原车套件。','替换'],
    ['addon','注册与共存','重启后先单刷新车，再刷参考车。确认两辆车都能开。','菜单有名字，刷不出来','检查启动清单、车辆定义和本次注册。刷新索引不能代替重启。','新增'],
    ['body','精细模型与切档','从远处靠近再返回，对比车身、座舱、轮组。','方块车或远处变回原车','先核对三份模型、车身外壳和部件关联。高模就绪标志只能辅助判断。'],
    ['badge','车标与独立贴图','单刷观察彩色图案，换色后再次核对。','白标、浮雕或图案错误','参照 Roma 65。先确认可见面、图集、私有依赖登记及读取。数据已读取仍发白，再检查材质与基础 UV。'],
    ['lamps','车灯与光束','夜间逐组测试近远光、日行灯、刹车、倒车、左右转向和双闪。','残留亮点或照路反向','参照 Roma 67。区分灯面、灯点和照路光源。逐组关闭，叠加对照原车灯位，保留正常发光面。'],
    ['livery','游戏内涂装','先清空底车菜单图案，检查自定义涂装的门缝、开合和远近切换。','涂装错位或内饰染色','比较成品涂装和实车。接缝问题用棋盘格检查并局部校正。图案缺失时先确认完整车包和贴图组件已加载。'],
    ['enter','自然上下车','分别步行从左右开门，观察方向盘、座椅和人物动作。','进不去或坐姿错位','与同方式生成的原车对照，再检查门轴与座位。直接进车不能证明开门正常。'],
    ['glass','车窗与门板','开关侧窗，分别打破左右玻璃，观察门板与把手。','三角窗偏移或门板消失','检查关闭动作的驱动基准。玻璃还在而门消失时，另试只打对侧后视镜。'],
    ['boot','后盖与取物','开合后盖，实际比较开盖和闭盖时能否取物。','尾盖穿插或闭盖可取物','检查锁扣、撑杆、碰撞归属和实际物品转移。只看到界面提示不能判定。'],
    ['plate','号牌位置与随动','检查前后牌间隙、夜间照明和远近切换。分别核对号牌与灯具的安装位置。','号牌错位、重叠或跟错部件','返回定位车牌，分别检查前牌、后牌的安装面和跟随对象。牌照灯可在灯光步骤单独绑定。'],
    ['mirror','独立损坏与维修','只击落左镜，检查右门。用同一辆车维修，再换侧测试。','打左镜，右门消失','参照 Roma 73 / 75。先运行原生预检核对骨架遍历。对照镜片碎裂、悬挂和整镜脱落，骨骼复位不保证显示。'],
    ['drive','驾驶和车损','固定路线与初速测试刹车、转向、悬挂、轻擦和重撞。','压路肩重损或碰撞闪退','退回上一个可用版本，检查玻璃、车牌和脱落引用。不要用提高底盘掩盖错误绑定。'],
    ['reload','存档与重启','在隔离测试环境重启并读测试档，核实原车、其他模组和停用恢复。','其他环境显示不同','比较模型及纹理清单、加载顺序、版本和画质。模型摘要一致仍可能有纹理差异。']
  ];
  tests.forEach(([id,label,task,symptom,help,only],order)=>V.api.register('trial',{api:1,id,label,task,symptom,help,order,route:only?id:null}));
  V.trials=p=>{
    const list=V.api.all('trial').filter(t=>!t.route||t.route===p.route);
    if(p.sound)list.push({id:'sound',label:'发动机声浪',order:list.length,
      task:p.sound.kind==='custom'?'怠速、加速、松油门再下车，确认录音随车变化并停止。':'与声浪来源车对比怠速和加速声，再检查参考车。',
      symptom:'声浪错误或没有声音',help:p.sound.kind==='custom'?'请安装工坊菜单，从工坊启动并保持工坊运行。':'确认已更新车包并重启，试用有发动机的车型。'});
    if(!p.built?.receipt?.length||p.built.key!==V.buildKey(p))return list;
    const actions=p.built.receipt.filter(t=>t.startsWith('试车核对 · ')).map(t=>t.slice('试车核对 · '.length));
    return actions.length?list.map(t=>t.id==='plate'?{...t,task:actions.join('')+t.task}:t):list;
  };
  V.api.register('rule',{api:1,id:'source',label:'模型输入',run:({model,project:p})=>{
    if(!model)return [{level:'info',title:'未载入源模型',detail:'可以仅用已编译的原生文件做预检。'}];
    const visible=model.parts.filter(a=>!p.edits[a.id]?.hidden);
    const missing=['车门','车轮','玻璃','车标','车灯'].filter(k=>!visible.some(a=>(p.edits[a.id]?.role||a.role)===k));
    return [
      {level:'pass',title:'源模型已读取',detail:visible.length+' 个可见分件，'+model.textureCount+' 张纹理引用。'},
      ...(missing.length?[{level:'warn',title:'有未识别的部件',detail:missing.join('、')+'。请检查是否需要手动指定。'}]:[]),
      ...model.warnings.slice(0,8).map(detail=>({level:'warn',title:'模型提示',detail}))
    ];
  }});
})();
