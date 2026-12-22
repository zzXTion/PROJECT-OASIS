(() => {
  const V=globalThis.VW, {register}=V.api;
  register('runtime',{api:1,id:'vise',label:'VISE 0.9.0',inspect:a=>V.vise.inspect(a),logs:a=>V.vise.logs(a)});
  register('importer',{api:1,id:'glb',label:'GLB 2.0',read:b=>V.model.parse(b)});
  register('importer',{api:1,id:'zft',label:'原生 ZFT',read:(buffer,level=0)=>{
    const report=V.native.preview(buffer,{level});
    return {report,model:V.model.parse(report.glb)};
  }});
  register('route',{api:1,id:'replace',label:'替换原车',icon:'arrow-left-right',
    summary:'保留原车身份，替换指定车型的外观。',target:'原车型内部名',hint:'thrax',
    note:'所有使用该槽位的原车都会受影响。若要保留原车，请使用添加路线。',required:id=>V.vise.required('replace',id)});
  register('route',{api:1,id:'addon',label:'添加新车',icon:'plus',
    summary:'使用独立车型身份，与原车同时存在。',target:'新增车型内部名',hint:'roma',
    note:'新车需要自己的车型定义及启动注册。模型和索引都不能代替车辆定义。',required:id=>V.vise.required('addon',id)});
  register('tuning',{api:1,id:'phoenix',label:'Phoenix · 五项操控',fields:[
    ['fMass','车重',1660,1200,2100,1,'影响碰撞和惯性表现'],
    ['fBrakeForce','制动力',.375,.1875,.75,.0005,'相同初速下比较制动距离'],
    ['fSteeringLock','最大转向角',.725,.35,.725,.001,'低速满舵比较转弯半径'],
    ['fEngineInertia','发动机惯量',.165,.165,1,.001,'比较转速变化和油门响应'],
    ['fSuspensionRaise','悬挂高度',.02,0,.05,.001,'检查离地间隙和轮拱穿插']
  ].map(([id,label,base,min,max,step,tip])=>({id,label,base,min,max,step,tip}))});
  V.tuneValues=p=>Object.fromEntries(V.api.get('tuning','phoenix').fields.map(f=>[f.id,p.tuning[f.id]??f.base]));
  V.validTarget=p=>{
    if(!V.vise.validId(p.id)||!p.name.trim() || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(p.id)) throw Error('请在「车型」填写车型名称和正确的英文内部名。');
    if(p.route==='addon'&&(p.id===p.donor||V.stock.has(p.id)||V.vise.reservedId?.(p.id)))throw Error('新增车辆不能使用原车或保留的内部名。');
    if(p.route==='addon'&&p.donor&&p.donor!=='phoenix'){
      if(!V.vise.supportsAddon(p.donor))throw Error('此参考车缺少经过完整验证的独立定义，请选择支持新增的底车。');
      if(p.build.independentHandling)throw Error('此底车新增车型沿用原车操控，请取消 Phoenix 独立绑定。');
    }
  };
})();
