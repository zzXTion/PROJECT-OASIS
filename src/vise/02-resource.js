// Read-only, bounded parser for the loose vehicle layouts verified on 1.0.2.1.
// A good header or a consistent skeleton does not certify driving or damage.
(() => {
  "use strict";
  const vise = globalThis.VW.vise;
  const fail = message => { throw new Error(message); };
  const expect = (value, message) => value || fail(message);
  const maxCpu = 32 * 1024 * 1024;
  function body(view, requested) {
    const length = view.byteLength;
    const u16 = i => view.getUint16(i, true);
    const u32 = i => view.getUint32(i, true);
    const ref = (at, size) => {
      const pos = u32(at) - 0x50000000;
      expect(!u32(at + 4) && pos >= 0 && pos + size <= length, "模型内部地址越界。请从源工程重新编译。");
      return pos;
    };
    function label(pos) {
      let out = "";
      while (pos < length && out.length <= 128) {
        const c = view.getUint8(pos++);
        if (!c) return out;
        expect(c >= 32 && c < 127, "内部名称编码异常。");
        out += String.fromCharCode(c);
      }
      fail("内部名称未结束。");
    }
    const fragment = ref(168, 1);
    const secondary = ref(ref(16, 32) + 24, 1);
    const draw = ref(24, 176);
    const name = label(fragment);
    expect(fragment === secondary && name === requested && label(ref(draw + 168, 1)) === name + ".#ft",
      "文件名和模型内部身份不一致。请重建车型引用，直接重命名文件不会改变内部身份。");

    const skeleton = ref(draw + 24, 112);
    const count = u16(skeleton + 108);
    expect(count > 0 && count <= 8192, "主骨架数量异常或超出当前支持范围。");
    const bones = ref(skeleton + 40, count * 80);
    const parents = ref(skeleton + 64, count * 2);
    for (const offset of [48, 56]) ref(skeleton + offset, count * 64);
    const nodes = [], sizes = new Uint32Array(count).fill(1);
    let conflicts = 0;
    for (let i = 0; i < count; i++) {
      const ptr = bones + 80 * i;
      const parent = u16(ptr + 70), begin = u16(ptr + 76), end = u16(ptr + 78);
      expect(parent === u16(parents + i * 2) && (i ? parent < i : parent === 65535),
        "骨骼 " + i + " 的父级缺失、顺序异常或与父级表不符。");
      expect(u16(ptr + 72) === i && begin < end && end <= count,
        "骨骼 " + i + " 的序号或子树范围不合法。");
      if (i !== begin) conflicts++;
      nodes.push({name:label(ref(ptr + 48, 1)), parent, begin, end});
    }
    for (let i = count - 1; i > 0; i--) {
      const node = nodes[i], parent = nodes[node.parent];
      expect(node.begin > parent.begin && node.end <= parent.end, "活动件的父子骨骼范围有冲突。");
      sizes[node.parent] += sizes[i];
    }
    const seen = new Set();
    for (const [i, node] of nodes.entries()) {
      expect(!seen.has(node.begin) && node.end - node.begin === sizes[i],
        "骨骼子树范围和实际父子关系不一致。");
      seen.add(node.begin);
    }
    const collisions = [];
    for (const [side, caption] of [["l","左"],["r","右"]]) {
      const mirror = nodes.find(n => n.name === "mirror_" + side);
      if (!mirror) continue;
      for (let i = mirror.begin; i < mirror.end; i++) {
        if (/^door_(dside|pside)_[fr]$/.test(nodes[i].name))
          collisions.push(caption + "镜的范围 " + mirror.begin + "–" + (mirror.end - 1) +
            " 包含车门 " + i + "，请独立测试损坏与同车维修。");
      }
    }
    let levels = 0, draws = 0;
    for (let slot = draw + 80; slot < draw + 112; slot += 8) {
      if (!u32(slot) && !u32(slot + 4)) continue;
      const layer = ref(slot, 16), n = u16(layer + 8);
      expect(n && n <= 1024 && n <= u16(layer + 10), "绘制层的模型数量异常。");
      const table = ref(layer, 8 * n);
      for (let j = 0; j < n; j++) {
        const part = ref(table + 8 * j, 64);
        const groups = u16(part + 16);
        expect(groups > 0 && groups <= u16(part + 18) && groups === u16(part + 54),
          "绘制组和材质槽数量不一致。");
        ref(part + 8, 8 * groups);
        ref(part + 32, 2 * groups);
        draws += groups;
      }
      levels++;
    }
    expect(levels, "没有可用的实际绘制层。");
    return {name, count, levels, draws, conflicts, collisions,
      skeletonKey:JSON.stringify(nodes.map(n => [n.name, n.parent]))};
  }

  async function probeResource(file) {
    const isBody = file.name.endsWith(".zft");
    expect(isBody || file.name.endsWith(".zmt"), "只支持小写 ZFT 与 ZMT 资源文件名。");
    const header = new DataView(await file.slice(0,16).arrayBuffer());
    expect(header.byteLength === 16 && header.getUint32(0) === 0x52534338,
      "缺少 RSC8 文件头。请使用已经编译的散装资源，源模型和解包裸数据无法直接装车。");
    const version = header.getUint32(4,true);
    const a = header.getUint32(8,true), b = header.getUint32(12,true);
    const cpu = a - (a & 15), gpu = b - (b & 15);
    expect(version === (isBody ? 0x1f62 : 0x1f03) &&
           ((a & 15) * 16 + (b & 15)) === (version & 255),
      "文件类型或版本与当前支持的 1.0.2.1 车辆资源不匹配。");
    expect(cpu >= 112 && cpu + gpu + 16 === file.size && (isBody ? gpu > 0 : gpu === 0),
      "资源段长度与实际文件不一致。请重导出完整的散装文件。");
    expect(cpu <= maxCpu, "资源的系统段超过 32 MiB，当前预检无法复核。");
    if (!isBody) {
      const marker = new DataView(await file.slice(32,36).arrayBuffer());
      expect(marker.getUint32(0,true) === 0x50524430, "车辆定义缺少预期的 PRD0 标记，请检查目标模板。");
      if (file.name.endsWith("_vehicleinfostr.zmt")) {
        const id=file.name.slice(0,-"_vehicleinfostr.zmt".length);
        const donor=await vise.definitionDonor(await file.arrayBuffer(),id);
        return {name:file.name.slice(0,-4),cpu,gpu,donor};
      } else if (file.name.endsWith("_handlinginfo.zmt")) {
        const bindingId = file.name.slice(0,-"_handlinginfo.zmt".length);
        const bindingKey = vise.metaKey(bindingId);
        const inspect = globalThis.VW.handling?.inspectBinding;
        expect(typeof inspect === "function", "缺少操控绑定检查模块，无法核对车型。请使用完整版本的工坊。");
        const info = await inspect(await file.arrayBuffer(),bindingId);
        expect(info?.modelId === bindingId && info.key === parseInt(bindingKey,16),
          "操控绑定编号与当前车型不一致。请为该车重新生成绑定。");
        return {name:file.name.slice(0,-4),cpu,gpu,bindingId,bindingKey};
      }
      return {name:file.name.slice(0,-4),cpu,gpu};
    }
    const data = new DataView(await file.slice(16,16+cpu).arrayBuffer());
    return {cpu,gpu,...body(data,file.name.slice(0,-4))};
  }
  vise.probeResource = probeResource;
})();
