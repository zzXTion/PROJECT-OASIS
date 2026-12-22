(() => {
  "use strict";
  const api = globalThis.VW.model;
  const {check} = api._io;

  function validate(edit) {
    check(edit && typeof edit === "object" && !Array.isArray(edit), "无效的分件编辑记录。");
    if (edit.paintable != null) check(typeof edit.paintable === "boolean", "分件喷漆状态无效。");
    if (edit.role != null) check(api.roles.includes(edit.role), "未知的分件用途。");
    if (edit.hidden != null) check(typeof edit.hidden === "boolean", "分件显示状态无效。");
    if (edit.color != null) check(typeof edit.color === "string" && /^#[0-9a-f]{6}$/i.test(edit.color),
      "请输入六位十六进制颜色值。");
    if (edit.offset != null) check(Array.isArray(edit.offset) && edit.offset.length === 3 && edit.offset.every(Number.isFinite),
      "位移需要三个有限坐标值。");
    if (edit.tilt != null) check(Number.isFinite(edit.tilt.degrees) && [0,2].includes(edit.tilt.axis) &&
      Array.isArray(edit.tilt.pivot) && edit.tilt.pivot.length === 3 && edit.tilt.pivot.every(Number.isFinite), "倾角或支点无效。");
  }

  function tint(doc, prim, hex, materialMap) {
    const key = (prim.material ?? "default") + "/" + hex;
    if (!materialMap.has(key)) {
      const list = doc.materials ||= [];
      const src = list[prim.material] || {};
      const pbr = src.pbrMetallicRoughness || {};
      const baseColorFactor = api._materials.linearColor(hex).concat(pbr.baseColorFactor?.[3] ?? 1);
      materialMap.set(key, list.length);
      list.push({...src, pbrMetallicRoughness: {...pbr, baseColorFactor}});
    }
    return materialMap.get(key);
  }
  function exportGLB(model, edits = {}) {
    const source = model?._source;
    check(source, "请先打开 GLB 源文件。");
    const entries = edits instanceof Map ? edits : new Map(Object.entries(edits));
    const known = new Map(model.parts.map(p => [p.id, p]));
    const grouped = new Map();
    let removed = 0;
    for (const [id, edit] of entries) {
      const part = known.get(id);
      check(part, "编辑记录与当前模型不匹配，请重新选择源模型。");
      validate(edit);
      if (edit.hidden) removed++;
    }
    for (const part of model.parts) {
      const edit = entries.get(part.id) || {};
      if (!part.sourceId && !edit.hidden && !edit.color && !edit.role && edit.paintable==null &&
          !edit.tilt?.degrees && !edit.offset?.some(Boolean)) continue;
      const n = part.nodeIndex;
      if (!grouped.has(n)) grouped.set(n, new Map());
      const changes = grouped.get(n);
      if (!changes.has(part.primitiveIndex)) changes.set(part.primitiveIndex, []);
      changes.get(part.primitiveIndex).push({part,edit});
    }
    check(removed < model.parts.length, "车辆至少要保留一个可见分件。");
    if (!grouped.size) return source.file.slice().buffer;

    const doc = JSON.parse(JSON.stringify(source.doc));
    const read = api._io.accessorReader(source.doc, source.binary);
    const blocks = [source.binary];
    const materialMap = new Map();
    const references = new Map();
    for (const node of doc.nodes) {
      if (node.mesh != null) references.set(node.mesh, (references.get(node.mesh) || 0) + 1);
    }
    for (const [n, changes] of grouped) {
      const node = doc.nodes[n], mesh = doc.meshes[node.mesh];
      const updated = [];
      mesh.primitives.forEach((original, i) => {
        const pieces = changes.get(i);
        if (!pieces) { updated.push(original); return; }
        const cache = new Map();
        for (const {part, edit} of pieces) {
          if (edit.hidden) continue;
          const prim = {...original};
          if (edit.role || edit.paintable!=null) {
            const extras = original.extras;
            const prev = extras && typeof extras === "object" && !Array.isArray(extras)
              ? extras : extras != null ? {vwOriginalExtras: extras} : {};
            prim.extras = {...prev};
            if (edit.role) prim.extras.vwRole=edit.role;
            if (edit.paintable!=null) prim.extras.vwPaintable=edit.paintable;
          }
          if (edit.color) prim.material = tint(doc, prim, edit.color, materialMap);
          api._writeGeometry(prim, part, edit, doc, blocks, read, cache);
          updated.push(prim);
        }
      });
      if (!updated.length) delete node.mesh;
      else if (references.get(node.mesh) === 1) mesh.primitives = updated;
      else {
        node.mesh = doc.meshes.length;
        doc.meshes.push({...mesh, primitives: updated});
      }
    }
    return api._io.write(doc, blocks);
  }
  api.exportGLB = exportGLB;
})();
