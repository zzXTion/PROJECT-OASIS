// Import only the requested UV stream. A matching file name, vertex count or
// origin tag alone must never authorize a transfer to a different topology.
(() => {
  'use strict';
  const app = globalThis.VW, native = app.native;
  const {check} = native.fragment;
  const {geometry, sourceId} = native._preview;
  const {transact, stage} = native._uv;
  const identity = [1,0,0,0, 0,1,0,0, 0,0,1,0];

  function select(doc, input, group, channel, external) {
    const meta = doc.extras?.vwFragment;
    const labeled = meta !== undefined;
    check(doc.nodes?.length && doc.meshes?.length && doc.scenes?.length === 1 &&
          !doc.animations?.length && !doc.skins?.length && !doc.extensionsRequired?.length,
          '请使用只有一个静态场景的无压缩 GLB。');
    if (labeled) {
      check(meta?.v === 1 && meta.source === sourceId(input.buffer) && meta.level === group.level,
            '模板来自其他模型、精度层或已过期的版本。请从当前 ZFT 重新导出。');
      check(meta.template === null ||
            (meta.template?.draw === group.index && meta.template.channel === channel),
            '模板所选的绘制组或纹理通道不匹配。');
    } else {
      check(external === true, '未找到工坊来源标记。如确认是同拓扑单件模型，请明确选择外部导入。');
      check(doc.nodes.every(node => node.extras?.nativeDraw === undefined &&
            node.extras?.nativeLevel === undefined), '模板的来源标记缺失，请重新导出。');
    }
    let match, count = 0;
    app.model._space.walk(doc, (_i, node, matrix) => {
      count++;
      if (labeled && node.extras?.nativeDraw !== group.index) return;
      check(!match && (!labeled || node.extras?.nativeLevel === group.level),
            '无法唯一定位目标绘制组。');
      check(identity.every((v,i) => matrix[i] === v), '网格含位移、缩放或旋转，请使用未改几何的模板。');
      const mesh = doc.meshes[node.mesh];
      check(mesh?.primitives?.length === 1, '每个网格必须只有一个绘制分区。');
      match = mesh.primitives[0];
    });
    if (!labeled || meta.template) {
      check(count === 1 && doc.meshes.length === 1, '外部文件和单件模板必须只有一个网格。');
    }
    check(match && (match.mode ?? 4) === 4 && match.indices != null && !match.targets?.length &&
          !match.extensions?.KHR_draco_mesh_compression, '未找到匹配的静态三角面绘制组。');
    const uvName = labeled && meta.template === null && channel === 14 ? '_VW_UV14' : 'TEXCOORD_0';
    return {match, uvName};
  }

  function readAttributes(input,spec,glb,edit) {
    const {draw,channel,allowExternal} = edit, group = input.draws[draw];
    const {doc,binary} = app.model._io.read(glb);
    const {match,uvName} = select(doc,input,group,channel,allowExternal);
    const read = app.model._io.accessorReader(doc,binary);
    const ref = (index,type,count,isIndex=false) => {
      const a = app.model._io.item(doc.accessors,index,type);
      check(a.count === count && !a.normalized && a.bufferView != null &&
            (isIndex || a.componentType === 5126), '顶点数量或数据格式不匹配。请保留原始顶点和浮点 UV。');
      return read(index,type,isIndex);
    };
    const faces = ref(match.indices,'SCALAR',spec.indices.length,true);
    check(faces.every((v,i) => v === spec.indices[i]), '面索引或排列顺序改变，不能写回原生模型。');
    const positions = ref(match.attributes?.POSITION,'VEC3',group.vb.n);
    const expected = geometry(input.gpu,group.vb).positions;
    check(positions.every((v,i) => v === expected[i]), '顶点位置或排列已改变，请只编辑纹理坐标。');
    const uvIndex = match.attributes[uvName];
    check(uvIndex != null, '模型缺少所选通道 ' + uvName + '，请重新导出单件 UV 模板。');
    const values = ref(uvIndex,'VEC2',group.vb.n);
    check(values.every((v,i) => Math.abs(v - spec.uv[i]) <= 1),
          '有顶点偏移超过一整幅纹理范围，未生成修改文件。');
    return values;
  }

  native.applyGLBUV = function applyGLBUV(buffer,glb,edit) {
    check(app.model?._io && app.model?._space, '缺少工坊 GLB 数据模块。');
    check(glb?.byteLength > 0 && glb.byteLength <= 128*1024*1024, '请选择不超过 128 MiB 的纹理模板。');
    return transact(buffer,[edit],(input,gpu,spec,selection) => {
      const values = readAttributes(input,spec,glb,selection);
      stage(gpu,spec,(_old,_axis,i) => values[i]);
    });
  };
})();
