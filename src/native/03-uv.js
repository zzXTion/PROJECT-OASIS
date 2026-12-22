// Transactional edits to existing UV streams. Keep the source buffer immutable.
// Apply one operation per draw and channel to visible indexed vertices only.
(() => {
  'use strict';
  const native = globalThis.VW.native;
  const {layout, check, indices, readUV} = native.fragment;
  function target(parsed, draw, channel) {
    check(Number.isInteger(draw) && parsed.draws[draw], '请选择已有的绘制组。');
    const group = parsed.draws[draw];
    const uv = readUV(parsed.gpu, group, channel);
    const ids = indices(parsed.gpu, group);
    check(ids.length, '空绘制组不能调整纹理。');
    return {uv, indices:ids, field:group.vb.fields[channel]};
  }

  native.uv = function uv(buffer, {draw, channel}) {
    const result = target(layout(buffer), draw, channel);
    return {uv:result.uv, indices:result.indices};
  };

  function stage(gpu, source, valueAt) {
    const {indices:ids, field, uv} = source;
    const used = new Uint8Array(uv.length/2);
    const fixed = field.width === 4;
    const width = field.width / 2;
    let changed = 0;
    for (const id of ids) {
      if (used[id]) continue;
      used[id] = 1;
      for (let axis = 0; axis < 2; axis++) {
        const index = id * 2 + axis;
        const value = valueAt(uv[index],axis,index);
        if (value === uv[index]) continue;
        check(Number.isFinite(value), '输入坐标无效。');
        const at = field.offset + index * width;
        if (fixed) {
          const packed = Math.round(value * 8192);
          check(packed >= -32768 && packed <= 32767, '位移超过当前模型的定点范围，请减小偏移。');
          gpu.setInt16(at,packed,true);
        } else {
          check(Number.isFinite(Math.fround(value)), '坐标无法以单精度保存。');
          gpu.setFloat32(at,value,true);
        }
        const actual = fixed ? gpu.getInt16(at,true)/8192 : gpu.getFloat32(at,true);
        if (actual !== uv[index]) changed++;
        uv[index] = actual;
      }
    }
    return changed;
  }

  function transact(buffer, edits, generate) {
    check(Array.isArray(edits) && edits.length > 0 && edits.length <= 4096, '请选择需要调整的纹理坐标。');
    const input = layout(buffer);
    const copy = buffer.slice(0);
    const gpu = new DataView(copy, input.gpu.byteOffset);
    const changes = new Map();
    let artwork;
    for (const edit of edits) {
      check(edit && typeof edit === 'object', '纹理调整记录无效。');
      const {draw,channel} = edit;
      const spec = target(input,draw,channel);
      // The advanced UV tool edits one channel. Atlas decals have matched
      // color/normal coordinates on 3+4, plus a tangent frame and a cutout.
      const binding=globalThis.VW.compiler?.badgeMaterials;
      if(channel===3&&binding&&input.draws[draw].vb.fields[4]){
        artwork??=binding.draws(buffer,input);
        check(!artwork.has(draw),'车标的底色与法线使用同一图案位置，无法单独移动底色。请到「车标」调整后重新制作。');
      }
      check(!changes.has(spec.field.offset), '同一绘制组的同一通道只能提交一次。');
      generate(input,gpu,spec,edit);
      changes.set(spec.field.offset,{draw,channel,...spec});
    }

    // Re-open the result. Compare every component including unused vertices.
    // Compare all bytes outside the approved spans with the input as well.
    const result = layout(copy);
    const a = new Uint8Array(buffer), b = new Uint8Array(copy);
    let cursor = 0;
    function unchanged(end) {
      for (; cursor < end; cursor++) check(a[cursor] === b[cursor], '发现预期外的模型变化，已取消输出。');
    }
    for (const [offset, spec] of [...changes].sort(([a],[b]) => a - b)) {
      const actual = target(result,spec.draw,spec.channel);
      check(actual.field.offset === offset && actual.uv.length === spec.uv.length &&
            actual.uv.every((v,i) => v === spec.uv[i]), '纹理坐标回读失败。');
      unchanged(gpu.byteOffset + offset);
      cursor += spec.uv.length * spec.field.width / 2;
    }
    unchanged(copy.byteLength);
    return copy;
  }

  native.adjustUV = function adjustUV(buffer, edits) {
    return transact(buffer,edits,(_input,gpu,spec,{du=0,dv=0}) => {
      check(Number.isFinite(du) && Number.isFinite(dv) && Math.abs(du) <= 1 && Math.abs(dv) <= 1,
            '单次 UV 偏移必须在 -1 到 1 之间。');
      const changed = stage(gpu,spec,(value,axis) => value + (axis === 0 ? du : dv));
      check(changed > 0, '本次位移小于纹理坐标精度，请调整偏移量。');
    });
  };
  native._uv = Object.freeze({transact,stage});
})();
